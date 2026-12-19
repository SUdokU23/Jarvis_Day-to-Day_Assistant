const assert = require('node:assert/strict');
const { test } = require('node:test');
const { EventEmitter } = require('node:events');
const { createCitations } = require('./citations.cjs');
const { webResult } = require('./web-search.cjs');

const renderer = 'file:///jarvis/dist/index.html';
const url = 'https://techcrunch.com/2026/12/18/story';
const publisher = 'techcrunch';
const result = webResult({
  kind: 'web', status: 'results', segments: [{ text: 'A supported claim.', rank: 2 }],
  sources: [{ rank: 1, url: url + '-other', access: 'unavailable' }, { rank: 2, url, access: 'snippet' }],
}, { publisher, limit: 2 });

function fixture(resolve = async () => ['93.184.216.34']) {
  const contents = Object.assign(new EventEmitter(), { mainFrame: { url: renderer }, isDestroyed: () => false });
  const event = { sender: contents, senderFrame: contents.mainFrame };
  const opened = [];
  const registry = createCitations(contents, renderer, { resolve, openExternal: async link => opened.push(link) });
  const response = registry.begin(publisher)(result);
  const ids = [response.resultId, response.sources[1].citationId];
  return { contents, event, registry, response, ids, opened };
}

test('citation handles are opaque and bound to the exact window, frame and result', async () => {
  const { event, registry, response, ids, opened } = fixture();
  assert.ok(ids.every(id => typeof id === 'string'));
  assert.doesNotMatch(JSON.stringify(response), /https:|2026/);
  assert.equal(response.sources[0].citationId, undefined);
  const second = registry.begin(publisher)(result);
  const other = fixture();
  assert.equal(await registry.open(event, second.resultId, ids[1]), false);
  assert.equal(await registry.open(event, ids[0], url), false);
  assert.equal(await registry.open({ ...event, senderFrame: { url: renderer } }, ...ids), false);
  assert.equal(await registry.open(other.event, ...ids), false);
  assert.equal(await other.registry.open(other.event, ...ids), false);
  assert.equal(registry.release(other.event, ids[0]), false);
  assert.equal(await registry.open(event, ...ids), true);
  assert.deepEqual(opened, [url]);
  assert.deepEqual(other.opened, []);
});

test('release, reload, renderer loss and destruction invalidate links and pending operations', async () => {
  for (const action of ['release', 'did-start-navigation', 'render-process-gone', 'destroyed']) {
    const dns = Promise.withResolvers();
    const { registry, contents, event, ids, opened } = fixture(() => dns.promise);
    const pending = registry.open(event, ...ids);
    const bind = registry.begin(publisher);
    if (action === 'release') assert.equal(registry.release(event, ids[0]), true);
    else {
      contents.emit(action, { isMainFrame: true });
      assert.equal(bind(result), null);
    }
    dns.resolve(['93.184.216.34']);
    assert.equal(await pending, false);
    assert.equal(await registry.open(event, ...ids), false);
    assert.deepEqual(opened, []);
  }
});

test('clicks recheck public DNS answers and publisher scope', async () => {
  for (const addresses of [[], ['127.0.0.1'], ['93.184.216.34', '192.168.1.1']]) {
    const { event, registry, ids, opened } = fixture(async () => addresses);
    assert.equal(await registry.open(event, ...ids), false);
    assert.deepEqual(opened, []);
  }
  const { event, registry, opened } = fixture();
  const tampered = structuredClone(result);
  tampered.sources[1].url = 'https://other.org/story';
  const reply = registry.begin(publisher)(tampered);
  assert.equal(await registry.open(event, reply.resultId, reply.sources[1].citationId), false);
  assert.deepEqual(opened, []);
});
