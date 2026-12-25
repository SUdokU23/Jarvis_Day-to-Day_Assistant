const assert = require('node:assert/strict');
const { test } = require('node:test');
const { randomUUID } = require('node:crypto');
const { mkdtempSync, writeFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { createGmailHandler, prepare } = require('./gmail-send.cjs');
const { composeDraft } = require('../src/mail-command.mjs');
const flow = require('../workflows/gmail_send.json');

const frame = { url: 'file:///jarvis' };
const event = { senderFrame: frame, sender: { mainFrame: frame } };
const draft = { id: randomUUID(), to: 'a@example.org', subject: 'Demo', body: 'Hello' };

function handler(t, confirm, request) {
  const dir = mkdtempSync(join(tmpdir(), 'mail-test-'));
  t.after(() => rmSync(dir, { recursive: true }));
  const file = join(dir, 'token');
  writeFileSync(file, 'fixture');
  return createGmailHandler(frame.url, confirm, {
    env: { JARVIS_N8N_WEBHOOK_SECRET_FILE: file, JARVIS_N8N_PORT: '5678' }, request,
  });
}

test('rejects ambiguous addresses, duplicate recipients and header injection', () => {
  for (const to of ['', 'Alice', 'Alice <a@example.org>', 'a@example.org,A@example.org', 'a@example.org\nBcc: x@y.org']) {
    assert.match(prepare({ ...draft, to }).error, /addresses/);
  }
  assert.ok(prepare({ ...draft, subject: 'Hello\r\nBcc: x@y.org' }).error);
  assert.ok(prepare({ ...draft, reply: { threadId: 'ab', messageId: '<x@y>\r\nBcc: z' } }).error);
});

test('ambiguous dictated recipients never reach confirmation or delivery', async t => {
  let reviews = 0;
  let posts = 0;
  const send = handler(t, () => { reviews++; return true; }, () => { posts++; });
  const fields = composeDraft('Compose an email to Alex about lunch and ask if noon works.');
  const result = await send(event, { ...fields, id: randomUUID() });
  assert.match(result.error, /addresses/);
  assert.equal(reviews, 0);
  assert.equal(posts, 0);
});

test('formats a plain text reply with matching subject and parent headers', () => {
  const subject = 'Здравей'.repeat(8);
  const { payload } = prepare({ ...draft, subject, body: 'one\ntwo',
    reply: { threadId: 'abc123', messageId: '<parent@example.org>' } });
  assert.equal(payload.threadId, 'abc123');
  const [headers, text] = Buffer.from(payload.raw, 'base64url').toString().split('\r\n\r\n');
  assert.match(headers, /In-Reply-To: <parent@example.org>\r\nReferences: <parent@example.org>/);
  assert.equal([...headers.matchAll(/UTF-8\?B\?(.+?)\?=/g)].map(m => Buffer.from(m[1], 'base64').toString()).join(''), subject);
  assert.equal(Buffer.from(text, 'base64').toString(), 'one\r\ntwo');
});

test('only explicit confirmation sends a frozen preview once, including across concurrent calls', async t => {
  const reviews = [];
  const posts = [];
  const send = handler(t, detail => { reviews.push(detail); return reviews.length === 2; }, (url, init) => {
    posts.push({ url, init });
    return Response.json({ status: 'sent', id: 'abc' });
  });
  await send({ ...event, senderFrame: { ...frame } }, draft);
  await send(event, 'send now');
  assert.equal(reviews.length, 0);
  assert.match((await send(event, draft)).error, /canceled/);
  await send(event, draft);
  assert.equal(posts.length, 0);
  const edit = { ...draft, body: 'edited', id: randomUUID() };
  const pending = send(event, edit);
  edit.body = 'changed after review';
  await send(event, { ...draft, id: randomUUID() });
  assert.match((await pending).status, /^Sent/);
  await send(event, edit);
  assert.equal(reviews.length, 2);
  assert.match(reviews[1], /edited$/);
  assert.equal(posts.length, 1);
  const [{ url, init }] = posts;
  assert.equal(url, 'http://127.0.0.1:5678/webhook/jarvis-gmail-send');
  assert.equal(init.redirect, 'manual');
  assert.equal(init.headers['X-Jarvis-Webhook-Token'], 'fixture');
  const mime = Buffer.from(JSON.parse(init.body).raw, 'base64url').toString();
  assert.equal(Buffer.from(mime.split('\r\n\r\n')[1], 'base64').toString(), 'edited');
});

test('workflow requires Gmail acknowledgment, never retries or returns upstream details', async t => {
  const [hook, post, check] = flow.nodes;
  assert.equal(hook.parameters.authentication, 'headerAuth');
  assert.equal(post.retryOnFail, false);
  assert.equal(post.parameters.options.redirect.redirect.followRedirects, false);
  const run = new Function('$input', check.parameters.jsCode);
  for (const [result, expected] of [
    [{ statusCode: 200, body: { id: 'abc' } }, /^Sent/],
    [{ statusCode: 200, body: {} }, /uncertain/],
    [{ statusCode: 403 }, /unauthorized/],
    [{ statusCode: 400 }, /rejected/],
    [{ statusCode: 503, body: { id: 'abc' } }, /uncertain/],
    [{ error: 'invalid_grant secret' }, /unauthorized/],
    [null, /uncertain/],
  ]) {
    let calls = 0;
    const send = handler(t, () => true, () => {
      calls++;
      if (!result) throw new Error('lost response');
      return Response.json(run({ first: () => ({ json: result }) })[0].json);
    });
    const { status } = await send(event, draft);
    assert.match(status, expected);
    assert.doesNotMatch(status, /secret/);
    await send(event, draft);
    assert.equal(calls, 1);
  }
});
