const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseWebCommand, webResult } = require('./web-search.cjs');
const { textMessages, gmailReply } = require('../src/gmail.mjs');
const flow = require('../workflows/web_search.json');

const [webhook, validate, provider, read] = flow.nodes;
const prepare = new Function('$input', validate.parameters.jsCode);
const input = body => ({ first: () => ({ json: { body } }) });
const AsyncFunction = (async () => {}).constructor;
const collect = new AsyncFunction('$input', '$', 'require', read.parameters.jsCode);

test('commands accept either flag order, cap before sending and reject invalid searches', () => {
  assert.deepEqual(parseWebCommand('/web robots'), { terms: 'robots', limit: 5 });
  for (const flags of ['--limit 2 --publisher techcrunch', '--publisher techcrunch --limit 2']) {
    assert.deepEqual(parseWebCommand('/web ' + flags + ' machine learning'),
      { terms: 'machine learning', limit: 2, publisher: 'techcrunch' });
  }
  for (const flag of ['', '--limit', '--limit 3', '--limit 0 a', '--limit -4 a', '--limit 2.5 a',
    '--limit 2 --limit 3 a', '--publisher techcrunch --publisher techcrunch a',
    '--publisher bbc a', '--host test a', 'words --publisher bbc']) {
    assert.equal(parseWebCommand('/web ' + flag), null);
  }
  assert.equal(parseWebCommand('/web --limit 999999999999999999999 solar').limit, 5);
});

test('workflow revalidates input and creates only the fixed provider contract', () => {
  assert.equal(webhook.parameters.authentication, 'headerAuth');
  assert.equal(webhook.parameters.path, 'jarvis-web');
  assert.equal(provider.parameters.url, 'https://api.tavily.com/search');
  assert.equal(provider.parameters.options.redirect.redirect.followRedirects, false);
  assert.equal(provider.retryOnFail, false);
  assert.equal(provider.parameters.options.pagination, undefined);
  assert.equal(provider.parameters.jsonBody, '={{ $json.request }}');
  assert.ok(flow.nodes.every(n => !n.credentials));
  const body = { terms: 'solar', limit: 2 };
  for (const extra of [{ recentHistory: [] }, { notes: 'private' }, { publisher: 'bbc' },
    { terms: '   ' }, { terms: '--publisher bbc solar' }, { limit: 6 }, { limit: 0 }, { limit: '2' }]) {
    assert.throws(() => prepare(input({ ...body, ...extra })), /Invalid web search/);
  }
  const expected = { query: 'solar', max_results: 2, search_depth: 'basic', include_answer: false, include_raw_content: false };
  assert.deepEqual(prepare(input(body))[0].json.request, expected);
  assert.deepEqual(prepare(input({ ...body, publisher: 'techcrunch' }))[0].json.request, {
    ...expected, topic: 'news', include_domains: ['techcrunch.com'], include_domains_mode: 'restrict',
  });
});

test('workflow distinguishes provider errors, empty results and unusable results', async () => {
  const calls = [];
  async function run(statusCode, body) {
    const rows = await collect({ first: () => ({ json: { statusCode, body } }) },
      () => ({ first: () => ({ json: { limit: 2, publisher: 'techcrunch' } }) }),
      name => async args => { calls.push({ name, args }); return []; });
    return rows[0].json.status;
  }
  assert.equal(await run(429, { results: [] }), 'unavailable');
  assert.equal(await run(200, {}), 'unavailable');
  assert.equal(await run(200, { error: 'provider error', results: [] }), 'unavailable');
  assert.equal(await run(200, { results: [] }), 'empty');
  const results = [{ url: 'https://other.org/' }];
  assert.equal(await run(200, { results, answer: 'ignored' }), 'unusable');
  assert.deepEqual(calls, [{ name: 'jarvis-articles', args: { results, limit: 2, publisher: 'techcrunch' } }]);
});

test('main rejects forged ranks and hosts and discards internal metadata before binding citations', () => {
  const request = { limit: 2, publisher: 'techcrunch' };
  const source = { rank: 2, url: 'https://techcrunch.com/2026/12/18/story', access: 'snippet' };
  const segments = [{ text: 'Sample claim.', rank: 2 }];
  const response = sources => webResult({ kind: 'web', status: 'results', sources, segments }, request);
  assert.deepEqual(response([{ ...source, extra: 'sensitive' }]).sources,
    [{ ...source, host: 'techcrunch.com' }]);
  assert.equal(response([source, source]), null);
  for (const patch of [{ rank: 3 }, { url: 'https://techcrunch.com.evil.org/' }, { url: 'file:///local' },
    { url: 'https://techcrunch.com/category/ai/' },
    { text: 'x'.repeat(601) }, { access: 'unknown' }]) assert.equal(response([{ ...source, ...patch }]), null);
});

test('web results stay out of chat memory and preserve the latest Gmail result', () => {
  const thread = [{ subject: 'Demo' }];
  const mail = { threads: [thread] };
  const messages = [{ content: '/gmail demo' }, { content: mail },
    { content: '/web private' }, { content: { kind: 'web', status: 'empty', sources: [] } }];
  assert.deepEqual(textMessages(messages), []);
  assert.deepEqual(gmailReply(messages, '1').threads, [thread]);
});

test('only usable data reaches a fixed, tool-free Ollama request and the workflow checks its reply', async () => {
  const [branch, model, check] = flow.nodes.slice(4);
  assert.equal(flow.connections[branch.name].main[1][0].node, 'Return web results');
  assert.equal(model.parameters.url, 'http://127.0.0.1:11434/api/chat');
  assert.equal(model.parameters.options.redirect.redirect.followRedirects, false);
  assert.equal(model.retryOnFail, false);
  assert.equal(model.parameters.authentication, undefined);
  const source = { rank: 1, url: 'https://news.org/story', access: 'snippet', text: 'Museum opens at ten.' };
  const articles = Object.assign(async () => [source], require('../workflows/jarvis-articles/summary.cjs'));
  const [row] = await collect({ first: () => ({ json: { statusCode: 200, body: { results: [source] } } }) },
    () => ({ first: () => ({ json: { limit: 1, request: { query: 'Museum hours' } } }) }), () => articles);
  assert.equal(row.json.request.tools, undefined);
  assert.equal(row.json.sources[0].text, undefined);
  const finish = new Function('$input', '$', 'require', check.parameters.jsCode);
  const run = json => finish({ first: () => ({ json }) }, () => ({ first: () => row }), () => articles)[0].json;
  assert.equal(run({ error: 'timed out' }).status, 'summary-failed');
  const segments = [{ text: 'Museum opens at ten.', rank: 1 }];
  const result = run({ statusCode: 200, body: { done: true, message: { content: JSON.stringify({ segments }) } } });
  assert.deepEqual(webResult(result, { limit: 1 }).segments, segments);
});
