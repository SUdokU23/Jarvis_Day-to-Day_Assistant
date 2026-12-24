const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createPlayback, enabledOnStart, replySummary, spokenText } = require('../src/playback.mjs');

function fixture() {
  const calls = [];
  const preferences = new Map();
  const host = {
    localStorage: {
      getItem: key => preferences.get(key),
      setItem: (key, value) => preferences.set(key, value),
    },
    speechSynthesis: {
      getVoices: () => [{ localService: false }, { localService: true, lang: 'en-US' }],
      speak: utterance => calls.push(utterance),
      cancel: () => calls.push('cancel'),
    },
    SpeechSynthesisUtterance: class {
      constructor(text) { this.text = text; }
    },
  };
  const states = [];
  return { calls, host, states, player: createPlayback(host, state => states.push(state)) };
}

test('speech is opt-in and mute survives restart', () => {
  const { player, host, calls } = fixture();
  player.play('Silent');
  player.toggle();
  assert.equal(enabledOnStart(host), true);
  player.play('First');
  player.toggle();
  assert.equal(enabledOnStart(host), false);
  createPlayback(host, () => {}).play('Silent');
  assert.equal(calls[0].voice.localService, true);
  assert.equal(calls[1], 'cancel');
  assert.equal(calls.length, 2);
});

test('replacement, microphone and stop interrupt without stale callbacks or queued replay', () => {
  const { player, calls, states } = fixture();
  player.toggle();
  player.play('One');
  player.play('Two');
  calls[0].onerror();
  assert.equal(states.at(-1).playing, true);
  player.setListening(true);
  player.play('No feedback');
  player.setListening(false);
  player.play('Three');
  player.stop();
  calls[4].onend();
  assert.deepEqual(calls.map(x => x.text ?? x), ['One', 'cancel', 'Two', 'cancel', 'Three', 'cancel']);
  assert.equal(states.at(-1).playing, false);
});

test('missing local voices never fall back to a network service', () => {
  const { player, host, calls, states } = fixture();
  player.toggle();
  host.speechSynthesis.getVoices = () => [{ localService: false }];
  player.play('Private');
  assert.match(states.at(-1).message, /No local voice/);
  delete host.speechSynthesis;
  player.play('Private');
  assert.match(states.at(-1).message, /unavailable/);
  assert.equal(calls.length, 0);
});

test('mail summaries omit private fields and web speech omits links, citations and markup', () => {
  const mail = { status: 'private', threads: [[{ body: 'private', snippet: 'private' }]] };
  assert.doesNotMatch(replySummary(mail), /private/);
  assert.equal(replySummary({ ...mail, open: true }), 'Email opened.');
  const web = { kind: 'web', segments: [{ text: '**Read** [here](https://test.com) [1] <br> www.test.com' }] };
  assert.equal(spokenText(replySummary(web)), 'Read here');
  assert.equal(spokenText('First. ' + 'extra '.repeat(100)), 'First.');
});
