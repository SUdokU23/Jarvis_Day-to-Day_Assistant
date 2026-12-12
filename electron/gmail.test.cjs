const assert = require('node:assert/strict');
const { test } = require('node:test');
const { gmailReply, textMessages } = require('../src/gmail.mjs');

test('excludes Gmail queries and results from saved history and model context', () => {
  const before = [{ content: 'hello' }, { content: 'hi' }];
  const mail = [{ content: '/gmail private' }, { content: { threads: [] } }];
  const after = [{ content: 'next' }, { content: 'ok' }];
  assert.deepEqual(textMessages([...before, ...mail, ...after]), [...before, ...after]);
});
const flow = require('../workflows/gmail_chat.json');
const code = flow.nodes.find(node => node.name === 'Format Gmail').parameters.jsCode;
const run = new Function('$', '$input', code);

function search(result, items = [result]) {
  const [reply] = run(() => ({ first: () => ({ json: result }) }), {
    all: () => items.map(json => ({ json })),
  });
  return gmailReply([], undefined, reply.json.output);
}

test('preserves order, text and snippet fallback within one chat', () => {
  const text = '<img src=x> **untrusted**';
  const content = search({ threads: [{ id: 'abc' }] }, [{ messages: [
    { payload: { parts: [{ mimeType: 'text/plain', body: { data: Buffer.from(text).toString('base64url') } }] } },
    { snippet: 'second' },
  ] }]);
  assert.equal(content.status, 'Gmail results');
  const opened = gmailReply([{ content }], '1');
  assert.equal(opened.threads[0][0].body, text);
  assert.equal(opened.threads[0][1].body, '');
  assert.equal(opened.threads[0][1].snippet, 'second');
  assert.deepEqual(gmailReply([], '1').threads, []);
  assert.throws(() => gmailReply([], undefined, '{"status":"ok","threads":[[{}]]}'));
});

test('separates empty, disconnected and incomplete searches without upstream details', () => {
  assert.match(search({ resultSizeEstimate: 0 }).status, /No matching/);
  const revoked = search({ error: '401 secret' });
  assert.match(revoked.status, /disconnected/);
  assert.doesNotMatch(revoked.status, /secret/);
  assert.match(search({ threads: [{ id: 'abc' }] }, [{ error: 'timeout' }]).status, /Incomplete/);
  const capped = search({ threads: [{}] }, [{ messages: Array(11).fill({ snippet: 'test' }) }]);
  assert.equal(capped.threads[0].length, 10);
  assert.match(capped.status, /Incomplete/);
});
