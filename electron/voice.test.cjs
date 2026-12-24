const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { installVoice } = require('./voice.cjs');
const { createVoice } = require('../src/voice.mjs');

function fixture(result, getStream) {
  const events = [];
  const track = { stop: () => events.push('stop') };
  const stream = { getTracks: () => [track], getAudioTracks: () => [track] };
  const voice = createVoice({
    bridge: {
      startVoice: async () => true,
      cancelVoice: () => events.push('cancel'),
      finishVoice: async audio => {
        events.push(['process', audio.byteLength]);
        return result;
      },
    },
    Recorder: class {
      start() { this.state = 'recording'; }
      stop() {
        this.ondataavailable({ data: new Blob(['abc']) });
        this.onstop();
      }
    },
    getStream: getStream ?? (async () => stream),
    status: (text, busy) => { if (!busy && text) events.push(text); },
    dictate: text => events.push(['edit', text]),
    submit: text => events.push(['send', text]),
  });
  return { voice, events, stream };
}

const tick = () => new Promise(resolve => setImmediate(resolve));
for (const [command, result, action] of [
  [false, { text: 'agenda', confident: true }, 'edit'],
  [true, { text: 'agenda', confident: true }, 'send'],
  [true, { text: 'uncertain', confident: false }, 'edit'],
  [true, { text: 'Open Compose.', confident: false }, 'send'],
  [true, { text: 'Jarvis, can you open my notes?', confident: false }, 'send'],
  [true, { text: 'Start a new chat', confident: false }, 'send'],
  [false, { text: 'Open my notes.', confident: false }, 'edit'],
  [false, { text: 'Open Compose', confident: true }, 'edit'],
  [true, { text: 'Open it', confident: false }, 'edit'],
  [true, { text: 'Quoted mail: “open Compose”', confident: false }, 'edit'],
  [true, { text: 'Open Compose and send it', confident: false }, 'edit'],
  [true, { text: '/gmail open 1', confident: false }, 'edit'],
  [true, { text: '/web private', confident: true }, 'edit'],
  [true, {}, null],
  [true, { error: 'missing model' }, null],
  [true, null, null],
]) {
  test(`command=${command} ${JSON.stringify(result)} -> ${action}`, async () => {
    const { voice, events } = fixture(result);
    await voice.start('F8', command);
    voice.release(1);
    assert.deepEqual(events, []);
    voice.release('F8');
    voice.release('F8');
    await tick();
    assert.equal(events[0], 'stop');
    assert.deepEqual(events.filter(Array.isArray), [
      ['process', 3], ...(action ? [[action, result.text]] : []),
    ]);
  });
}

test('spoken TechCrunch questions preserve the topic and require review for sound-alikes', async () => {
  const { parseNews } = require('../workflows/jarvis-articles/news.cjs');
  for (const [phrase, confident, command, action] of [
    ['take crash', true, true, 'edit'],
    ['Take Crash', false, false, 'edit'],
    ['Tech Crunch', true, true, 'send'],
    ['tech crunch', false, true, 'edit'],
    ['TechCrunch', true, false, 'edit'],
  ]) {
    const { voice, events } = fixture({ text: 'What did ' + phrase + ' report on AI today?', confident });
    await voice.start('F8', command);
    voice.release('F8');
    await tick();
    const expected = 'What did TechCrunch report on AI today?';
    assert.deepEqual(events.filter(Array.isArray), [['process', 3], [action, expected]]);
    const request = parseNews('/news ' + expected);
    assert.equal(request.publisher, 'techcrunch');
    assert.equal(request.topic, 'AI');
  }
});

for (const heard of ['take crash', 'that crunch', 'take crunch', 'the Crunch']) {
  test(`“${heard}” stays editable even with high confidence`, async () => {
    const { voice, events } = fixture({ text: `What did ${heard} report today?`, confident: true });
    await voice.start(1, true);
    voice.release(1);
    await tick();
    assert.deepEqual(events.filter(Array.isArray), [['process', 3], ['edit', 'What did TechCrunch report today?']]);
    assert.ok(events[2].includes(heard));
  });
}

test('ordinary speech about crash reports is unchanged', async () => {
  for (const text of ['What did the crash report say?', 'Take crash reports seriously.',
    'What did Tech Crunch mean?', 'What did that crunch sound like?', 'What did that crash report say?']) {
    const { voice, events } = fixture({ text, confident: true });
    await voice.start(1, false);
    voice.release(1);
    await tick();
    assert.deepEqual(events.at(-1), ['edit', text]);
  }
});

test('cancel discards recording and late transcription after a chat change', async () => {
  const deferred = Promise.withResolvers();
  const { voice, events } = fixture(deferred.promise);
  await voice.start(1, true);
  voice.cancel();
  voice.release(1);
  assert.deepEqual(events, ['stop', 'cancel']);
  await voice.start(2, true);
  voice.release(2);
  await tick();
  voice.cancel();
  deferred.resolve({ text: 'agenda', confident: true });
  await tick();
  assert.deepEqual(events.filter(Array.isArray), [['process', 3]]);
});

test('release during permission prompt stops a late stream', async () => {
  const deferred = Promise.withResolvers();
  const { voice, stream, events } = fixture(null, () => deferred.promise);
  const started = voice.start(1, true);
  await tick();
  voice.release(1);
  deferred.resolve(stream);
  await started;
  assert.equal(events.at(-1), 'stop');
  assert.deepEqual(events.filter(Array.isArray), []);
});

for (const name of ['NotAllowedError', 'NotFoundError']) {
  test(name + ' releases permission and reports typing fallback', async () => {
    const { voice, events } = fixture(null, async () => { throw new DOMException('', name); });
    await voice.start(1, true);
    assert.equal(events[0], 'cancel');
    assert.match(events[1], /type/);
  });
}

test('microphone is limited to focused trusted frame and capture, blur aborts work', async () => {
  const url = 'file:///jarvis/index.html';
  const event = { senderFrame: { url } };
  const ipc = new EventEmitter();
  ipc.handle = (name, fn) => { ipc[name] = fn; };
  const contents = Object.assign(new EventEmitter(), {
    mainFrame: event.senderFrame, getURL: () => url, ipc,
  });
  const window = Object.assign(new EventEmitter(), { webContents: contents, isFocused: () => true });
  let check, request, signal;
  const deferred = Promise.withResolvers();
  installVoice({
    setPermissionCheckHandler: fn => { check = fn; },
    setPermissionRequestHandler: fn => { request = fn; },
  }, url, (_, abort) => { signal = abort; return deferred.promise; })(window);
  const details = { isMainFrame: true, requestingUrl: url, mediaType: 'audio' };
  const permitted = () => check(contents, 'media', url, details);
  assert.equal(permitted(), false);
  assert.equal(ipc['voice:start']({ senderFrame: { url } }), false);
  assert.equal(ipc['voice:start'](event), true);
  assert.equal(permitted(), true);
  assert.equal(check({}, 'media', url, details), false);
  assert.equal(check(contents, 'media', url, { ...details, isMainFrame: false }), false);
  assert.equal(check(contents, 'media', url, { ...details, mediaType: 'video' }), false);
  request(contents, 'media', value => assert.equal(value, false), { ...details, mediaTypes: ['audio', 'video'] });
  request(contents, 'media', value => assert.equal(value, true), { ...details, mediaTypes: ['audio'] });
  request(contents, 'media', value => assert.equal(value, false), { ...details, mediaTypes: ['audio'] });
  const result = ipc['voice:finish'](event, new ArrayBuffer(4));
  assert.equal(permitted(), false);
  window.emit('blur');
  assert.equal(signal.aborted, true);
  deferred.resolve({ text: 'stale' });
  assert.equal(await result, null);
});
