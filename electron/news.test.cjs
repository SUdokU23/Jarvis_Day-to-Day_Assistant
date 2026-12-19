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
