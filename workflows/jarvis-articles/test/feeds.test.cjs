const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { Readable } = require('node:stream');
const { publisherFeed, parseRss } = require('../feeds.cjs');
const { prepare, parseNews } = require('../news.cjs');

const date = 'Fri, 18 Dec 2026 20:48:26 +0000';
const url = 'https://techcrunch.com/2026/12/18/new-lab/';
const item = (link, pubDate, description) => `<item><title>AI research &amp; development</title>
  <link>${link}</link><pubDate>${pubDate}</pubDate>
  <description><![CDATA[${description}]]></description></item>`;
const text = 'The institute opened a new research laboratory';
const xml = '<rss><channel>' + item(url, date, '<p>' + text + '</p>') +
  item(url + '?tracking=1', date, text) +
  item('https://www.telegraph.co.uk/news/2026/12/18/lab/', date, text) +
  item(url + 'old/', 'Thu, 17 Dec 2026 20:48:26 GMT', text) +
  item(url, '', text) + item(url, date, 'AI research & development') + '</channel></rss>';

test('RSS rescues an empty search while retaining dates, outlet, topic and evidence rules', () => {
  const request = parseNews('/news techcrunch AI', new Date('2026-12-19T03:28:15Z'));
  const feed = parseRss(xml);
  const batch = prepare([], request, feed);
  assert.equal(batch.stories.length, 1);
  assert.equal(batch.stories[0].url, url);
  assert.equal(batch.stories[0].published, Date.parse(date));
  assert.equal(batch.stories[0].title, 'AI research & development');
  assert.deepEqual(batch.stories[0].sentences, [text + '.']);
  assert.equal(prepare([feed[0]], request, feed).stories.length, 1);
  assert.equal(prepare([], { ...request, topic: 'football' }, feed).status, 'empty');
  for (const invalid of feed.slice(2)) assert.equal(prepare([], request, [invalid]).status, 'empty');
  assert.equal(parseRss('<html><body>Access denied</body></html>'), null);
});

test('feed requests are fixed, pinned and bounded, with no redirects or private addresses', async () => {
  const calls = [];
  const dns = { resolve4: async () => ['93.184.216.34'], cancel() {} };
  const read = (statusCode, body = xml, type = 'application/rss+xml') => publisherFeed('telegraph', {
    dns,
    send(options, callback) {
      calls.push(options);
      const response = Readable.from([Buffer.from(body)]);
      response.headers = { 'content-type': type, location: 'https://elsewhere.org/' };
      response.statusCode = statusCode;
      queueMicrotask(() => callback(response));
      return new EventEmitter();
    },
  });
  assert.equal((await read(200)).length, 6);
  assert.equal(calls[0].hostname, '93.184.216.34');
  assert.equal(calls[0].servername, 'www.telegraph.co.uk');
  assert.equal(calls[0].path, '/rss.xml');
  assert.equal(calls[0].headers.Authorization, undefined);
  assert.equal(await read(302), null);
  assert.equal(await read(403), null);
  assert.equal(await read(200, xml, 'text/html'), null);
  assert.equal(await read(200, 'x'.repeat(1024 * 1024 + 1)), null);
  dns.resolve4 = async () => ['127.0.0.1'];
  assert.equal(await read(200), null);
  assert.equal(calls.length, 5);
  assert.throws(() => publisherFeed('constructor'));
});
