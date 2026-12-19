const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { Readable } = require('node:stream');
const { createRetriever } = require('../retrieve.cjs');

const link = path => ({ url: 'https://news.org/' + path, content: 'snippet ' + path });
function fixture(reply, resolve4 = () => ['93.184.216.34']) {
  const calls = [];
  const retrieve = createRetriever({
    resolver: () => ({ resolve4, cancel() {} }),
    send(options, callback) {
      calls.push(options);
      const req = new EventEmitter();
      const { status = 200, headers = {}, body = 'story' } = reply(options);
      const response = Readable.from([Buffer.from(body)]);
      response.statusCode = status;
      response.headers = { 'content-type': 'text/plain', ...headers };
      response.on('close', () => req.emit('close'));
      queueMicrotask(() => callback(response));
      return req;
    },
  });
  return { calls, retrieve };
}

test('caps the original ranking before access and preserves gaps, fragments and query distinctions', async () => {
  const results = Array.from({ length: 8 }, (_, i) => link(String(i + 1)));
  results[1].url = 'https://NEWS.org:443/1#fragment';
  results[3].url = 'https://news.org/1?q=yes';
  Object.defineProperty(results[5], 'url', { get() { throw new Error('rank six'); } });
  for (const limit of [undefined, 1, 2, 5, 9]) {
    const { retrieve, calls } = fixture(options => ({ body: options.path }));
    const rows = await retrieve({ results, limit });
    const small = limit <= 2;
    assert.deepEqual(rows.map(row => row.rank), small ? [1] : [1, 3, 4, 5]);
    assert.deepEqual(calls.map(c => c.path), small ? ['/1'] : ['/1', '/3', '/1?q=yes', '/5']);
    assert.ok(calls.every(c => c.hostname === '93.184.216.34' && c.servername === 'news.org'));
    assert.doesNotMatch(JSON.stringify(rows), /snippet 6|fragment/);
  }
});

test('rejects invalid limits, unknown publisher, local names, literals and wrong publisher before DNS', async () => {
  let lookups = 0;
  const { retrieve, calls } = fixture(() => ({}), () => { lookups++; return []; });
  for (const limit of [0, -1, 1.5, '2', null]) await assert.rejects(retrieve({ results: [], limit }));
  await assert.rejects(retrieve({ results: [link('1')], publisher: 'bbc' }));
  for (const url of ['https://localhost', 'https://intranet', 'https://router.local', 'https://0x7f000001',
    'https://[::1]', 'https://news.org:8443', 'https://user@news.org', 'http://news.org', 'file:///x']) {
    assert.deepEqual(await retrieve({ results: [{ url }] }), []);
  }
  const results = ['techcrunch.com.evil.org/2026/12/18/test', 'techcrunch.com/category/ai',
    'techcrunch.com/2026/12/18/a%2fb'].map(host => ({ url: 'https://' + host }));
  assert.deepEqual(await retrieve({ publisher: 'techcrunch', results }), []);
  assert.equal(lookups, 0);
  assert.equal(calls.length, 0);
});

test('mixed DNS replies fail closed even after a public first hop', async () => {
  for (const ip of ['127.0.0.1', '10.1.1.1', '100.64.0.1', '169.254.169.254', '172.16.0.1',
    '192.168.0.1', '192.0.2.1', '198.18.0.1', '203.0.113.1', '224.0.0.1', '::1', '168.63.129.16']) {
    let count = 0;
    const { retrieve, calls } = fixture(() => ({ status: 301, headers: { location: '/next' } }),
      () => ++count === 1 ? ['93.184.216.34'] : ['93.184.216.34', ip]);
    const [row] = await retrieve({ results: [link('start')] });
    assert.equal(row.reason, 'address');
    assert.equal(calls.length, 1);
  }
});

test('rechecks redirects, limits hops, rejects loops and retains the final URL', async () => {
  for (const [location, count] of [['http://news.org/path', 1], ['/start#again', 1], ['https://user@news.org', 1],
    ['https://news.org:1234', 1], ['//127.1/', 1], [undefined, 4]]) {
    const { retrieve, calls } = fixture(({ path }) => ({ status: 307, headers: { location: location ?? path + 'x' } }));
    const [row] = await retrieve({ results: [link('start')] });
    assert.equal(row.reason, 'redirect');
    assert.equal(calls.length, count);
  }
  const { retrieve } = fixture(({ path }) => path === '/start'
    ? { status: 302, headers: { location: 'https://new.org/story#top' } } : {});
  assert.deepEqual(await retrieve({ results: [link('start')] }),
    [{ rank: 1, access: 'article', text: 'story', url: 'https://new.org/story' }]);
});

test('strips non-article markup, decodes entities and caps usable text', async () => {
  const html = '<p>outside</p><article><p>Visible &amp; <strong>safe</strong><script>hidden</script></p>' +
    '<nav><p>junk</p></nav><p hidden>hidden</p><p style="display:none">ad</p><p>Next</p></article>';
  const { retrieve } = fixture(() => ({ body: html, headers: { 'content-type': 'text/html; charset=UTF-8' } }));
  assert.equal((await retrieve({ results: [link('html')] }))[0].text, 'Visible & safe Next');
  const exact = fixture(() => ({ body: 'x'.repeat(1024 * 1024) }));
  assert.equal((await exact.retrieve({ results: [link('exact')] }))[0].text.length, 4000);
});

test('falls back to bounded snippets or marks evidence unavailable without leaking failed bodies', async () => {
  for (const reply of [{ status: 403 }, { status: 429 }, { headers: { 'content-type': 'application/pdf' } },
    { headers: { 'content-encoding': 'gzip' } }, { headers: { 'content-length': '1048577' } },
    { body: 'Subscribe to continue reading' }, { body: Buffer.from([255]) }, { body: '  ' }]) {
    const { retrieve } = fixture(() => reply);
    const [first, second] = await retrieve({ results: [{ ...link('a'), content: 'x'.repeat(700) }, { url: link('b').url }] });
    assert.equal(first.access, 'snippet');
    assert.equal(first.text.length, 600);
    assert.equal(second.access, 'unavailable');
    assert.equal(second.text, '');
  }
});

test('one deadline cancels pending DNS and leaves queued entries uncontacted', async () => {
  const pending = [];
  const retrieve = createRetriever({
    budgetMs: 40,
    resolver: () => ({
      resolve4: () => new Promise((_, reject) => pending.push(reject)),
      cancel: () => pending.forEach(reject => reject(new Error('cancelled'))),
    }),
  });
  const rows = await retrieve({ results: ['1', '2', '3', '4', '5'].map(link) });
  assert.equal(pending.length, 2);
  assert.ok(rows.every(row => row.reason === 'timeout' && row.access === 'snippet'));
});
