const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const { installPiper } = require('./piper.cjs');
const { createPlayback } = require('../src/playback.mjs');

test('Piper accepts only bounded local requests, reuses the worker and discards late audio', async () => {
  const mainFrame = { url: 'file:///jarvis/index.html' };
  const event = { senderFrame: mainFrame };
  const ipc = new EventEmitter();
  ipc.handle = (name, handler) => { ipc[name] = handler; };
  const sent = [], workers = [];
  const contents = Object.assign(new EventEmitter(), { mainFrame, ipc, send: (...args) => sent.push(args) });
  installPiper(contents, mainFrame.url, () => {
    const child = Object.assign(new EventEmitter(), {
      stdin: new PassThrough(), stdout: new PassThrough(), kill() { this.killed = true; },
    });
    workers.push(child);
    return child;
  });
  const speak = ipc['piper:speak'];
  assert.equal(speak({ senderFrame: { ...mainFrame } }, 1, 'Hello'), false);
  assert.equal(speak(event, 1, 'x'.repeat(2004)), false);
  assert.equal(workers.length, 0);
  const first = speak(event, 1, 'one\ntwo');
  const child = workers[0];
  assert.equal(child.stdin.read().toString(), 'one two\n');
  child.stdout.write('AQI=\nAwQ=\n\n');
  assert.equal(await first, true);
  assert.deepEqual(sent.map(([name, id, bytes]) => [name, id, ...new Uint8Array(bytes)]),
    [['piper:pcm', 1, 1, 2], ['piper:pcm', 1, 3, 4]]);
  const second = speak(event, 2, 'two');
  assert.equal(workers.length, 1);
  ipc.emit('piper:stop', event, 2);
  assert.equal(await second, false);
  assert.equal(child.killed, true);
  const third = speak(event, 3, 'three');
  child.stdout.write('AQI=\n\n');
  assert.equal(sent.length, 2);
  contents.emit('destroyed');
  assert.equal(await third, false);
});

test('cancelled synthesis never falls back to Windows or plays late frames', async () => {
  const job = Promise.withResolvers();
  let receive, closed = false, cancelled;
  const states = [];
  const host = {
    localStorage: { getItem: () => 'on' },
    AudioContext: class {
      async resume() {}
      close() { closed = true; }
      createBuffer() { assert.fail('Unexpected frame'); }
    },
    jarvis: {
      speakPiper(id, text, callback) { receive = callback; return job.promise; },
      stopPiper(id) { cancelled = id; },
    },
  };
  const player = createPlayback(host, state => states.push(state));
  const pending = player.play('Hello');
  await Promise.resolve();
  player.setListening(true);
  receive(new ArrayBuffer(4));
  job.resolve(false);
  await pending;
  assert.equal(closed, true);
  assert.equal(cancelled, 1);
  assert.deepEqual(states.at(-1), { playing: false, enabled: true, message: '' });
});
