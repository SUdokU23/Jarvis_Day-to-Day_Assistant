const assert = require('node:assert/strict');
const { once } = require('node:events');
const { createServer } = require('node:http');
const { mkdtemp, rm, writeFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { createPromptHandler } = require('./prompt-bridge.cjs');

const rendererUrl = 'file:///jarvis/dist/index.html';
const sender = { senderFrame: { url: rendererUrl, parent: null } };

async function withWebhook(t, respond, options) {
  const server = createServer(respond);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.closeAllConnections();
    return new Promise((resolve) => server.close(resolve));
  });
  const env = { JARVIS_N8N_PORT: String(server.address().port), ...options?.env };
  return createPromptHandler(rendererUrl, { ...options, env });
}

test('validates the top-level renderer, input and n8n port before sending', () => {
  const handle = createPromptHandler(rendererUrl, { env: { JARVIS_N8N_PORT: '65536' } });
  for (const event of [{}, { senderFrame: { url: rendererUrl, parent: {} } },
    { senderFrame: { url: 'file:///other.html', parent: null } }]) {
    assert.equal(handle(event, 'Hello').error.code, 'UNTRUSTED_SENDER');
  }
  for (const input of [undefined, null, 42, { prompt: 'Hello' }, ' \n ', 'a'.repeat(10_001)]) {
    assert.equal(handle(sender, input).error.code, 'INVALID_PROMPT');
  }
  assert.equal(handle(sender, 'Hello').error.code, 'INVALID_N8N_PORT');
  for (const id of [null, 42, '', 'initial', 'https://example.com']) {
    assert.equal(handle(sender, 'Hello', id).error.code, 'INVALID_CONVERSATION_ID');
  }
  for (const history of [null, {}, [null], [null, null], Array(12).fill({}),
    [{ role: 'user', content: 'a'.repeat(1201) }, { role: 'assistant', content: 'Reply' }]]) {
    assert.equal(handle(sender, 'Hello', undefined, history).error.code, 'INVALID_CHAT_HISTORY');
  }
});

test('POSTs the trimmed prompt and a generated timestamp to the configured local port', async (t) => {
  const requests = [];
  const handle = await withWebhook(t, async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    requests.push({ method: request.method, url: request.url, body: JSON.parse(Buffer.concat(chunks)) });
    response.end(JSON.stringify({ output: '  Hello 👋\n', internal: 'ignored' }));
  });
  const prompt = 'x'.repeat(10_000);
  const started = Date.now();
  const conversationId = 'c0d0e7f2-4c7a-4c29-9ccc-cf81bc7e3178';
  assert.deepEqual(await handle(sender, ` \n${prompt} `, conversationId), {
    success: true, data: { output: '  Hello 👋\n' },
  });
  assert.equal(requests.length, 1);
  const [request] = requests;
  assert.equal(request.method, 'POST');
  assert.equal(request.url, '/webhook/jarvis-prompt');
  assert.deepEqual(Object.keys(request.body), ['prompt', 'timestamp', 'conversationId']);
  assert.equal(request.body.conversationId, conversationId);
  assert.equal(request.body.prompt, prompt);
  const timestamp = Date.parse(request.body.timestamp);
  assert.ok(timestamp >= started && timestamp <= Date.now());
});

test('returns actionable HTTP errors without forwarding redirects or upstream bodies', async (t) => {
  let status = 404;
  const paths = [];
  const handle = await withWebhook(t, (request, response) => {
    paths.push(request.url);
    response.writeHead(status, { Location: '/elsewhere' }).end('private response');
  });
  for (const [nextStatus, code, retryable] of [
    [404, 'WEBHOOK_NOT_FOUND', true], [503, 'WEBHOOK_HTTP_ERROR', true], [307, 'WEBHOOK_HTTP_ERROR', false],
  ]) {
    status = nextStatus;
    const result = await handle(sender, 'Hello');
    assert.equal(result.success, false);
    assert.equal(result.error.code, code);
    assert.equal(result.error.retryable, retryable);
    assert.doesNotMatch(result.error.message, /private response/);
  }
  assert.deepEqual(paths, Array(3).fill('/webhook/jarvis-prompt'));
});

test('rejects invalid JSON, malformed outputs and oversized responses', async (t) => {
  let body;
  const handle = await withWebhook(t, (_request, response) => response.end(body));
  for (const invalid of ['<html>', '[{"output":"Hi"}]', '{"output":" "}', '{"output":42}',
    JSON.stringify({ output: 'a'.repeat(1024 * 1024) })]) {
    body = invalid;
    assert.equal((await handle(sender, 'Hello')).error.code, 'INVALID_RESPONSE');
  }
});

test('times out while waiting for headers or for a stalled response body', async (t) => {
  let flushHeaders = false;
  let requests = 0;
  const handle = await withWebhook(t, (_request, response) => {
    requests++;
    if (flushHeaders) response.write('{"output":');
  }, { timeoutMs: 200 });
  assert.equal((await handle(sender, 'Hello')).error.code, 'WEBHOOK_TIMEOUT');
  flushHeaders = true;
  assert.equal((await handle(sender, 'Hello')).error.code, 'WEBHOOK_TIMEOUT');
  assert.equal(requests, 2);
});

test('returns a safe error when the local connection drops', async (t) => {
  const handle = await withWebhook(t, (request) => request.socket.destroy());
  const result = await handle(sender, 'Hello');
  assert.equal(result.error.code, 'N8N_UNAVAILABLE');
  assert.equal(result.error.retryable, true);
});

test('normalizes JSON string replies without changing their formatting', async (t) => {
  const output = '  **Hello**\n';
  const handle = await withWebhook(t, (_request, response) => response.end(JSON.stringify(output)));
  assert.deepEqual(await handle(sender, 'Hello'), { success: true, data: { output } });
});

test('sends the main-owned webhook token and returns a redacted authentication error', async (t) => {
  const folder = await mkdtemp(path.join(tmpdir(), 'jarvis-token-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const file = path.join(folder, 'token');
  await writeFile(file, 'fixture-token\n');
  const received = [];
  const handle = await withWebhook(t, (request, response) => {
    received.push(request.headers['x-jarvis-webhook-token']);
    response.writeHead(403).end('fixture-token');
  }, { env: { JARVIS_N8N_WEBHOOK_SECRET_FILE: file } });
  const result = await handle(sender, 'Hello');
  assert.deepEqual(received, ['fixture-token']);
  assert.equal(result.error.code, 'WEBHOOK_AUTH_FAILED');
  assert.doesNotMatch(result.error.message, /fixture-token/);
});

test('rejects an unreadable configured token file before contacting n8n', () => {
  const handle = createPromptHandler(rendererUrl, {
    env: { JARVIS_N8N_WEBHOOK_SECRET_FILE: `${__filename}.missing` },
  });
  assert.equal(handle(sender, 'Hello').error.code, 'INVALID_WEBHOOK_SECRET');
});

test('routes Gmail only to the authenticated Gmail webhook', async (t) => {
  const folder = await mkdtemp(path.join(tmpdir(), 'jarvis-mail-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const file = path.join(folder, 'token');
  await writeFile(file, 'fixture-token');
  const handle = await withWebhook(t, async (request, response) => {
    assert.equal(request.url, '/webhook/jarvis-gmail');
    let body = '';
    for await (const chunk of request) body += chunk;
    assert.deepEqual(Object.keys(JSON.parse(body)).sort(), ['prompt', 'timestamp']);
    assert.equal(request.headers['x-jarvis-webhook-token'], 'fixture-token');
    response.end(JSON.stringify({ output: 'fixture' }));
  }, { env: { JARVIS_N8N_WEBHOOK_SECRET_FILE: file } });
  assert.equal(handle(sender, '/gmail').error.code, 'INVALID_PROMPT');
  const history = [{ role: 'user', content: 'private' }, { role: 'assistant', content: 'ok' }];
  assert.equal((await handle(sender, '/gmail from:test@example.org',
    '12345678-1234-4234-8234-123456789abc', history, 'private note')).data.output, 'fixture');
  const unauthenticated = createPromptHandler(rendererUrl, { env: {} });
  assert.equal(unauthenticated(sender, '/gmail newer_than:1d').error.code, 'INVALID_WEBHOOK_SECRET');
});

test('isolates web commands and never retries a failed search as chat', async (t) => {
  const folder = await mkdtemp(path.join(tmpdir(), 'jarvis-web-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const file = path.join(folder, 'token');
  await writeFile(file, 'fixture-token');
  const calls = [];
  const handle = await withWebhook(t, async (request, response) => {
    let raw = '';
    for await (const chunk of request) raw += chunk;
    const body = JSON.parse(raw);
    calls.push({ path: request.url, token: request.headers['x-jarvis-webhook-token'], body });
    if (body.terms === 'missing') return response.writeHead(404).end();
    if (body.terms === 'redirect') return response.writeHead(302, { Location: '/webhook/jarvis-prompt' }).end();
    if (body.terms === 'wrong') return response.end(JSON.stringify({ output: 'ordinary chat' }));
    response.end(JSON.stringify({ kind: 'web', status: 'empty', sources: [] }));
  }, { env: { JARVIS_N8N_WEBHOOK_SECRET_FILE: file } });
  const history = [{ role: 'user', content: 'private notes' }, { role: 'assistant', content: 'gmail data' }];
  const id = '12345678-1234-4234-8234-123456789abc';
  for (const command of ['/web', '/web --publisher nyt test', '/web --limit 0 a', '/web --unknown test']) {
    assert.equal((await handle(sender, command)).error.code, 'INVALID_WEB_SEARCH');
  }
  assert.equal(createPromptHandler(rendererUrl, { env: {} })(sender, '/web demo').error.code, 'INVALID_WEBHOOK_SECRET');
  const result = await handle(sender, '/WEB --publisher techcrunch --limit 2 demo', id, history, 'Preference: tea');
  assert.deepEqual(result.data.output, { kind: 'web', status: 'empty', sources: [] });
  assert.deepEqual(calls, [{ path: '/webhook/jarvis-web', token: 'fixture-token',
    body: { terms: 'demo', limit: 2, publisher: 'techcrunch' } }]);
  assert.equal((await handle(sender, '/web missing')).error.code, 'WEBHOOK_NOT_FOUND');
  assert.equal((await handle(sender, '/web redirect')).error.code, 'WEBHOOK_HTTP_ERROR');
  assert.equal((await handle(sender, '/web wrong')).error.code, 'INVALID_RESPONSE');
  assert.deepEqual(calls.slice(1).map(call => call.body), ['missing', 'redirect', 'wrong'].map(terms => ({ terms, limit: 5 })));
  await handle(sender, '/news techcrunch', id, history, 'Preference: tea');
  assert.equal(calls.length, 5);
  const spoken = await handle(sender, '/news What did TechCrunch report on AI in the last three days.', id, history, 'Preference: tea');
  assert.equal(spoken.success, true);
  assert.equal(calls.length, 6);
  const { end } = calls.at(-1).body;
  assert.deepEqual(calls.at(-1).body, { publisher: 'techcrunch', topic: 'AI', start: end - 72 * 3600000, end });
  for (const key of ['backgroundNote', 'recentHistory', 'conversationId']) {
    assert.ok(!Object.hasOwn(calls.at(-1).body, key));
  }
  assert.ok(calls.every(call => call.path === '/webhook/jarvis-web'));
});

test('web authentication, timeout and malformed replies expose no upstream details or fallback calls', async t => {
  const folder = await mkdtemp(path.join(tmpdir(), 'jarvis-web-failures-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const file = path.join(folder, 'token');
  await writeFile(file, 'fixture-token');
  const calls = [];
  const handle = await withWebhook(t, async (request, response) => {
    let raw = '';
    for await (const chunk of request) raw += chunk;
    calls.push(request.url);
    const { terms } = JSON.parse(raw);
    if (terms === 'auth') return response.writeHead(401).end('fixture-token');
    if (terms === 'stalled') return response.write('{"private-detail":');
    if (terms === 'oversized') return response.end('x'.repeat(1024 * 1024 + 1));
    response.end('private-detail');
  }, { env: { JARVIS_N8N_WEBHOOK_SECRET_FILE: file }, timeoutMs: 500 });
  for (const [terms, code] of [['auth', 'WEBHOOK_AUTH_FAILED'], ['stalled', 'WEBHOOK_TIMEOUT'],
    ['oversized', 'INVALID_RESPONSE'], ['malformed', 'INVALID_RESPONSE']]) {
    const reply = await handle(sender, '/web ' + terms);
    assert.equal(reply.error.code, code);
    assert.doesNotMatch(JSON.stringify(reply), /fixture-token|private-detail/);
  }
  assert.deepEqual(calls, Array(4).fill('/webhook/jarvis-web'));
});

test('only local chat receives a bounded note alongside five intact exchanges', async t => {
  const bodies = [];
  const handle = await withWebhook(t, async (request, response) => {
    let body = '';
    for await (const chunk of request) body += chunk;
    bodies.push(JSON.parse(body));
    response.end(JSON.stringify({ output: 'ok' }));
  });
  const id = '12345678-1234-4234-8234-123456789abc';
  const history = Array.from({ length: 10 }, (_, i) => ({
    role: i % 2 ? 'assistant' : 'user', content: 'message ' + i,
  }));
  for (const invalid of [null, {}, ' ', 'x'.repeat(2001), 'a '.repeat(151)]) {
    assert.equal(handle(sender, 'Hello', id, history, invalid).error.code, 'INVALID_NOTE');
  }
  for (const prompt of ['Hello', '/other command']) {
    assert.ok((await handle(sender, prompt, id, history, 'Preference: tea')).success);
  }
  assert.equal(bodies[0].backgroundNote, 'Preference: tea');
  assert.deepEqual(bodies[0].recentHistory, history);
  assert.equal(bodies[0].prompt, 'Hello');
  for (const body of bodies.slice(1)) {
    assert.ok(!Object.hasOwn(body, 'backgroundNote'));
    assert.deepEqual(body.recentHistory, []);
  }
});
