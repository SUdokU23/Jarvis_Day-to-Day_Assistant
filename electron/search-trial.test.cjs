const assert = require('node:assert/strict');
const { test } = require('node:test');
const flow = require('../workflows/search_trial.json');

const [, prepare, search, inspect] = flow.nodes;
const trials = new Function(prepare.parameters.jsCode)().map(item => item.json);
const run = new Function('require', '$', '$json', inspect.parameters.jsCode);

function report(publisher, results, limit = 5, statusCode = 200) {
  const trial = structuredClone(trials.find(t => t.publisher === publisher));
  trial.request.max_results = limit;
  return run(require, () => ({ item: { json: trial } }), { statusCode, body: { results } }).json;
}

test('manual probe uses a fixed public topic and separate restricted requests', () => {
  assert.equal(flow.active, false);
  assert.equal(flow.nodes[0].type, 'n8n-nodes-base.manualTrigger');
  assert.equal(search.parameters.url, 'https://api.tavily.com/search');
  assert.equal(search.parameters.jsonBody, '={{ $json.request }}');
  assert.equal(search.retryOnFail, false);
  assert.equal(search.parameters.options.redirect.redirect.followRedirects, false);
  assert.equal(search.parameters.options.pagination, undefined);
  assert.equal(search.credentials, undefined);
  const scopes = { nyt: ['nytimes.com'], telegraph: ['telegraph.co.uk'],
    bbc: ['bbc.com', 'bbc.co.uk'], reuters: ['reuters.com'], techcrunch: ['techcrunch.com'] };
  assert.deepEqual(trials.map(t => t.publisher), Object.keys(scopes));
  for (const { publisher, request } of trials) {
    const domains = scopes[publisher];
    assert.deepEqual(request, {
      query: 'artificial intelligence', max_results: 5, search_depth: 'basic',
      include_answer: false, include_raw_content: false, include_usage: true,
      topic: 'news', include_domains: domains, include_domains_mode: 'restrict',
    });
  }
});

test('slices before inspecting or deduplicating, retaining original ranks without refill', () => {
  const rows = Array.from({ length: 8 }, (_, i) => ({
    url: 'https://techcrunch.com/2026/12/18/story-' + (i + 1), content: 'claim-' + (i + 1),
  }));
  rows[1].url = 'https://TECHCRUNCH.com:443/2026/12/18/story-1#duplicate';
  const full = report('techcrunch', rows);
  assert.deepEqual(full.samples.map(s => s.rank), [1, 3, 4, 5]);
  assert.doesNotMatch(JSON.stringify(full), /claim-6/);
  let inspected = false;
  Object.defineProperty(rows[2], 'url', { get() { inspected = true; return 'https://example.org/3'; } });
  const small = report('techcrunch', rows, 2);
  assert.equal(inspected, false);
  assert.deepEqual(small.samples.map(s => s.rank), [1]);
  assert.equal(small.status, 'insufficient');
  assert.doesNotMatch(JSON.stringify(small), /claim-3/);
});

test('preserves TechCrunch article ranks and skips indexes without refilling', () => {
  const paths = ['2023/08/04/ai', '2017/08/01/ai/', 'category/artificial-intelligence',
    'category/artificial-intelligence/page/2', '2026/11/24/agents', '2026/12/01/six'];
  const result = report('techcrunch', paths.map(path => ({ url: 'https://techcrunch.com/' + path })));
  assert.deepEqual(result.samples.map(s => s.rank), [1, 2, 5]);
  assert.deepEqual(result.skippedRanks, [3, 4]);
  assert.equal(result.status, 'review');
  assert.equal(report('techcrunch', [{ url: 'https://www.techcrunch.com/2026/12/18/test' }]).status,
    'invalid-results');
});

test('BBC topic listings cannot qualify as a second article', () => {
  const result = report('bbc', [{ url: 'https://www.bbc.com/news/business-42559967' },
    { url: 'https://www.bbc.co.uk/news/topics/ce1qrvleleqt?page=25' }]);
  assert.equal(result.status, 'insufficient');
  assert.deepEqual(result.skippedRanks, [2]);
});

test('rejects off-domain links, credentials, wrong paths and ports without widening', () => {
  const urls = ['www.bbc.com/news/1', 'bbc.com.attacker.org/news/2', 'bbc.co.uk/sport/3',
    'user@bbc.com/news/4', 'bbc.com:8443/news/5', 'bbc.com/news/6'];
  const result = report('bbc', urls.map(host => ({ url: 'https://' + host })));
  assert.equal(result.status, 'invalid-results');
  assert.deepEqual(result.rejections, [
    { rank: 2, reason: 'host' }, { rank: 3, reason: 'news-path' },
    { rank: 4, reason: 'userinfo' }, { rank: 5, reason: 'port' },
  ]);
  assert.doesNotMatch(JSON.stringify(result), /attacker|user@/);
  assert.deepEqual(result.samples.map(s => s.rank), [1]);
});

test('reports malformed and non-HTTPS links without disclosing rejected URLs', () => {
  const result = report('nyt', [null, { url: 'http://nytimes.com/private' }]);
  assert.deepEqual(result.rejections, [{ rank: 1, reason: 'malformed' }, { rank: 2, reason: 'protocol' }]);
  assert.doesNotMatch(JSON.stringify(result), /private/);
});

test('separates no matches, failed requests and samples requiring human review', () => {
  assert.equal(report('nyt', []).status, 'empty');
  assert.equal(report('nyt', [], 5, 429).status, 'unavailable');
  assert.equal(report('nyt', null).status, 'unavailable');
  assert.equal(report('nyt', [null]).status, 'invalid-results');
  assert.equal(report('nyt', ['a', 'b'].map(id => ({ url: 'https://www.nytimes.com/' + id }))).status, 'review');
});
