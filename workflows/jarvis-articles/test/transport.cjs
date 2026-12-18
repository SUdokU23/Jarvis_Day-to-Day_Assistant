const https = require('node:https');
const assert = require('node:assert/strict');
const { createRetriever } = require('../retrieve.cjs');

module.exports = async function transport(port, cert) {
  const lookups = [];
  const targets = ['stall', 'outside', 'large', 'paywall', 'article'];
  const connections = [];
  const retrieve = createRetriever({
    resolver: () => ({
      resolve4(host) { lookups.push(host); return ['93.184.216.34']; },
      cancel() {},
    }),
    send(options, callback) {
      connections.push([options.hostname, options.servername, options.rejectUnauthorized]);
      return https.get({ ...options, hostname: '127.0.0.1', port, ca: cert }, callback);
    },
    budgetMs: 1500,
  });
  const start = Date.now();
  const results = await retrieve({
    publisher: 'techcrunch',
    results: targets.map(name => ({
      url: 'https://techcrunch.com/2026/12/18/' + name,
      content: name === 'paywall' ? '' : 'snippet ' + name,
    })),
  });
  const elapsed = Date.now() - start;
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.deepEqual(results.map(item => item.reason ?? item.text),
    ['timeout', 'redirect', 'size', 'http', 'First & only']);
  assert.deepEqual(results.map(item => item.access), ['snippet', 'snippet', 'snippet', 'unavailable', 'article']);
  assert.equal(results[3].statusCode, 403);
  assert.deepEqual(lookups, targets.map(() => 'techcrunch.com.'));
  assert.deepEqual(connections, targets.map(() => ['93.184.216.34', 'techcrunch.com', true]));
  assert.ok(elapsed >= 1400 && elapsed < 3000);
  return { elapsed, outcomes: results.map(r => r.reason ?? r.access) };
};
