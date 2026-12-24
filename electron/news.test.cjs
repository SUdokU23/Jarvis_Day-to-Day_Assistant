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
    [{ id: '0', title: result(2).title, sentences: [result(2).content] },
      { id: '1', title: result(1).title, sentences: [result(3).content, result(1).content] }]);
  const output = finish(response([0, 0]), stories);
  assert.equal(output.status, 'summary-failed');
  assert.equal(finish(response({ 0: 0, 1: 2 }), stories).status, 'summary-failed');
  const reply = finish(response({ 0: result(2).content, 1: result(3).content }), stories);
  assert.equal(webResult(reply, news).sources[1].url, result(1).url);
  assert.equal(webResult(reply, news).coverage.start, news.start);
  assert.equal(webResult({ ...reply, segments: [
    { rank: 1, text: 'This looks like a sentence. This is another.' }, reply.segments[1],
  ] }, news), null);
  for (const patch of [{ published: news.start - 1 }, { access: 'article' }, { url: 'https://other.org/' }]) {
    assert.equal(webResult({ ...reply, sources: [{ ...reply.sources[0], ...patch }, reply.sources[1]] }, news), null);
  }
});

test('Telegraph section articles still need dated, relevant excerpts', () => {
  const host = 'https://www.telegraph.co.uk';
  for (const path of ['/global-health/science-and-disease/new-laboratory-opens/',
    '/travel/destinations/europe/austria/vienna/articles/vienna-travel-guide/']) {
    const item = { ...result(1), url: host + path };
    const batch = prepare([], news, [item]);
    const output = finish(response({ 0: item.content }), batch.stories);
    assert.equal(webResult(output, news).sources[0].url, item.url);
    for (const patch of [{ published_date: '' }, { published_date: new Date(news.start - 1000).toUTCString() },
      { url: 'https://other.org' + path }, { url: host + '/global-health/science-and-disease/' },
      { content: item.title + '.' }, { title: 'Unrelated story' }]) {
      assert.equal(prepare([], news, [{ ...item, ...patch }]).status, 'empty');
    }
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

const general = parseNews('/news techcrunch', now);
function article(id, title, content) {
  return { ...result(id), url: 'https://techcrunch.com/2025/12/19/story-' + id, title, content };
}

test('reject fragments and context-dependent leads even without alternatives', () => {
  for (const text of ['In a $1 billion settlement with the U.S.', 'Their assumptions depend on rising sales.',
    'But a look inside the portfolio suggests its track record has held up.']) {
    assert.equal(prepare([article(1, 'Search deal', text)], general).status, 'empty', text);
  }
  const complete = 'The U.S. government announced a new research program.';
  assert.equal(prepare([article(1, 'Research funding', complete)], general).stories[0].text, complete);
});

test('prefer attributed reporting over contrary background, combine duplicate evidence and clean titles', () => {
  const title = 'Martin Casado on why we shouldn’t fear an AI security apocalypse';
  const background = article(1, title + ' - TechCrunch', 'We are currently in the midst of an AI cybersecurity apocalypse.');
  const attributed = article(1, title, 'Martin Casado says AI security threats do not scare him.');
  const { stories } = prepare([background], general, [attributed]);
  assert.equal(stories.length, 1);
  assert.equal(stories[0].title, title);
  assert.deepEqual(stories[0].sentences, [attributed.content]);
});

test('separate a company as subject from incidental comparisons and references', () => {
  const request = parseNews('/news techcrunch Anthropic last 7 days', now);
  const items = [
    article(1, 'Google releases a model', 'Google says its model outperforms rivals including Anthropic.'),
    article(2, 'Goodfire raises more funding', 'Both OpenAI and Anthropic have proposed embedded auditors.'),
    article(3, 'Claude adds voice controls', 'Anthropic is adding voice controls to Claude.'),
    article(4, 'Anthropic plans new research', 'Analysts expect research spending to increase.'),
  ];
  assert.deepEqual(prepare(items, request).stories.map(s => s.title), items.slice(2).map(s => s.title));
});

test('ground generated summaries in one story and preserve attribution, numbers and negation', () => {
  const full = 'Analysts say Anthropic could earn $1 billion in annual revenue this year.';
  const first = article(1, 'Anthropic revenue forecast', full);
  const second = article(2, 'AI security concerns', 'Martin Casado does not fear an AI security crisis.');
  const { stories, request } = prepare([first, second], general);
  assert.equal(request.format.properties[0].type, 'string');
  assert.doesNotMatch(JSON.stringify(request), /https:|techcrunch\.com/);
  const shortened = 'Analysts say Anthropic could earn $1 billion this year.';
  const answer = finish(response({ 0: shortened, 1: 'Martin Casado does fear an AI security crisis.' }), stories);
  assert.deepEqual(answer.segments.map(s => s.text), [shortened, second.content]);
  for (const bad of ['Analysts say Anthropic could earn $5 billion this year.',
    'Analysts say Anthropic earn $1 billion this year.', 'Anthropic could earn $1 billion in annual revenue.',
    'Analysts say Google could earn $1 billion this year.', second.content, 'See https://other.org/ now.']) {
    assert.equal(finish(response({ 0: bad, 1: '' }), stories).segments[0].text, full);
  }
  const skipped = finish(response({ 0: '', 1: second.content }), stories);
  assert.equal(skipped.sources[0].rank, 1);
  assert.equal(webResult(skipped, general).sources[0].url, second.url);
  assert.equal(finish(response({ 0: '', 1: '' }), stories).status, 'empty');
});

test('preserve complete sentences containing initials and ordinary negative headlines', () => {
  const content = 'In a settlement with the U.S. Department of Justice, Google agreed to pay fines.';
  const entry = article(1, 'What Google did not say — TechCrunch', content);
  const { stories } = prepare([entry], general);
  assert.deepEqual(stories[0].sentences, [content]);
  assert.equal(stories[0].title, 'What Google did not say');
});

test('use a complete feed takeaway when the search excerpt cuts off at U.S.', () => {
  const title = 'EFF calls on Google to let users turn off AI in Search';
  const cut = article(1, title + ' - TechCrunch', 'In a $1 billion settlement with the U.S.');
  const feed = article(1, title, 'The group released an extension that removes AI summaries from search results.');
  const { stories } = prepare([cut], general, [feed]);
  assert.deepEqual(stories[0].sentences, [feed.content]);
  const answer = finish(response({ 0: cut.content }), stories);
  assert.equal(webResult(answer, general).segments[0].text, feed.content);
  assert.equal(webResult({ ...answer, segments: [{ rank: 1, text: cut.content }] }, general), null);
});
