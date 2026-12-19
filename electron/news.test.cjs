const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseNews, prepare, search, finish } = require('../workflows/jarvis-articles/news.cjs');
const { webResult } = require('./web-search.cjs');

const now = new Date(2025, 11, 19, 10);
const news = parseNews('/news What did The Telegraph report on AI today?', now);
const result = (id, offset = 0) => ({
  url: 'https://www.telegraph.co.uk/news/2026/12/19/story-' + id,
  title: 'AI project ' + id, published_date: new Date(+now - offset).toUTCString(),
  content: 'Researchers launched project ' + id + ' in London.',
});
const response = choices => ({ statusCode: 200, body: {
  done: true, done_reason: 'stop', message: { content: JSON.stringify(choices) },
} });

test('local calendar days, optional topics, rolling limits and restricted provider requests', () => {
  assert.deepEqual(news, { publisher: 'telegraph', topic: 'AI', start: +new Date(2025, 11, 19), end: +now });
  const all = parseNews('/news techcrunch', now);
  assert.equal(all.topic, '');
  assert.equal(all.start, +now - 86400000);
  assert.equal(parseNews('/news telegraph yesterday', now).end, news.start - 1);
  assert.equal(parseNews('/news techcrunch space past 6 hours', now).start, +now - 21600000);
  assert.equal(parseNews('/news telegraph last 8 days', now), null);
  assert.equal(parseNews('/news other', now), null);
  assert.deepEqual(search(news).request.include_domains, ['telegraph.co.uk']);
  assert.throws(() => search({ ...news, history: [] }));
  assert.throws(() => search({ ...news, publisher: 'constructor' }));
});

test('filter before inference, keep newest distinct stories and bind original headlines and dates', () => {
  const { stories, request } = prepare([
    result(1, 2000), result(2), { ...result(3), title: 'AI project 1', url: result(1).url + '?tracking=1' },
    { ...result(4), url: 'https://www.telegraph.co.uk.other.org/news/2026/12/19/fake' },
    result(5, 86400000), { ...result(6), published_date: undefined },
    { ...result(7), content: '' }, { ...result(8), title: 'Railway plans' },
    { ...result(9), content: result(9).title }, result(10, -1000),
  ], news);
  assert.deepEqual(stories.map(s => s.title), ['AI project 2', 'AI project 1']);
  assert.deepEqual(JSON.parse(request.messages[1].content).evidence,
    [[result(2).content], [result(3).content]]);
  const output = finish(response([0, 0]), stories);
  assert.equal(output.status, 'summary-failed');
  assert.equal(finish(response({ 0: 0, 1: 2 }), stories).status, 'summary-failed');
  const reply = finish(response({ 0: 0, 1: 0 }), stories);
  assert.equal(webResult(reply, news).sources[1].url, result(1).url);
  assert.equal(webResult(reply, news).coverage.start, news.start);
  assert.equal(webResult({ ...reply, segments: [
    { rank: 1, text: 'This looks like a sentence. This is another.' }, reply.segments[1],
  ] }, news), null);
  for (const patch of [{ published: news.start - 1 }, { access: 'article' }, { url: 'https://other.org/' }]) {
    assert.equal(webResult({ ...reply, sources: [{ ...reply.sources[0], ...patch }, reply.sources[1]] }, news), null);
  }
});

test('empty windows skip inference, cap after sorting and never substitute another publisher', () => {
  assert.equal(prepare([result(1, 86400000)], news).status, 'empty');
  const all = parseNews('/news techcrunch', now);
  assert.equal(prepare([result(1)], all).status, 'empty');
  const entries = Array.from({ length: 8 }, (_, i) => ({ ...result(i, (8 - i) * 1000),
    url: 'https://techcrunch.com/2026/12/19/sample-' + i }));
  assert.deepEqual(prepare(entries, all).stories.map(s => s.title),
    [7, 6, 5, 4, 3].map(i => entries[i].title));
});

test('24-hour searches narrow the provider window and retain a recent article below rank ten', () => {
  const day = parseNews('/news techcrunch', now);
  const { request } = search(day, +now);
  assert.equal(request.time_range, 'day');
  assert.equal(request.filter_by_published_date, true);
  assert.equal(request.max_results, 20);
  assert.equal(search(parseNews('/news techcrunch AI last 7 days', now)).request.time_range, 'week');
  const yesterday = parseNews('/news telegraph yesterday', now);
  const dates = search(yesterday, +now).request;
  assert.equal(dates.start_date, new Date(yesterday.start).toISOString().slice(0, 10));
  assert.equal(dates.end_date, new Date(yesterday.end + 86400000).toISOString().slice(0, 10));
  assert.equal(dates.time_range, undefined);
});

test('recent TechCrunch story survives earlier category results and uses standalone evidence', () => {
  const day = parseNews('/news techcrunch', now);
  const category = { ...result(0), url: 'https://techcrunch.com/category/security' };
  const entry = { ...result(1, 7 * 3600000), title: 'Anthropic expansion | TechCrunch',
    url: 'https://techcrunch.com/2025/12/18/anthropic-expansion/',
    content: 'On that front, her company launched a project. Anthropic opened a new research institute in London.' };
  const batch = prepare([...Array(10).fill(category), entry], day);
  assert.equal(batch.stories?.[0].title, 'Anthropic expansion');
  assert.deepEqual(batch.stories[0].sentences, ['Anthropic opened a new research institute in London.']);
});

test('workflow uses only the requested feed even on empty or failed searches', async () => {
  const flow = require('../workflows/web_search.json');
  const code = flow.nodes.find(node => node.name === 'Read articles').parameters.jsCode;
  const collect = new (async () => {}).constructor('$input', '$', 'require', code);
  const run = async (statusCode, results, feed) => {
    const [row] = await collect({ first: () => ({ json: { statusCode, body: { results } } }) }, () => ({ first: () => ({ json: { news } }) }), () => ({
      news: { prepare },
      publisherFeed: async publisher => {
        assert.equal(publisher, 'telegraph');
        return feed;
      },
    }));
    return row.json;
  };
  assert.equal((await run(200, [], [result(1)])).stories[0].title, 'AI project 1');
  assert.equal((await run(503, [], [result(2)])).stories[0].title, 'AI project 2');
  assert.equal((await run(503, [], null)).status, 'unavailable');
  assert.equal((await run(200, [result(3)], null)).stories[0].title, 'AI project 3');
  assert.equal((await run(200, [], null)).status, 'empty');
});
