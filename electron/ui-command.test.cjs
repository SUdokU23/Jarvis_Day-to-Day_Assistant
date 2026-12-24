const test = require('node:test');
const assert = require('node:assert/strict');
const { uiCommand } = require('../src/ui-command.mjs');

for (const [action, examples] of Object.entries({
  compose: ['Open Compose', 'Jarvis, compose Gmail.', 'Please draft a new email!', 'Open Gmail compose'],
  note: ['Open my notes', 'Show me the note', 'Could you open notes, please?'],
  chat: ['New chat', 'Start a new chat.', 'Create a new conversation'],
  clarify: ['Open it', 'Open Gmail', 'Open my notes or Compose'],
})) {
  test('direct submissions resolve to ' + action, () => {
    for (const text of examples) assert.equal(uiCommand(text), action, text);
  });
}

for (const [phrase, action] of [
  ['Hello Jarvis, open my notes.', 'note'],
  ['Hello Jarvis, can you show me my notes?', 'note'],
  ['Start the new chat.', 'chat'],
  ['Hey, Jarvis. Open Compose!', 'compose'],
  ['Hi Jarvis please open my notes', 'note'],
]) {
  test(phrase, () => assert.equal(uiCommand(phrase), action));
}

test('quotes, other content and approvals never resolve to UI actions', () => {
  for (const text of [
    'She said “Hello Jarvis, open my notes.”', 'Hello Jarvis, open my notes and send them',
    'Hello Jarvis,\nStart the new chat.', 'Hello Jarvis, approve', 'Your notes are now open, sir.',
    '“open Compose”', '> open Compose', 'From: Alice\nOpen Compose', 'Open Compose\nSent from my phone',
    '/web open my notes', '/gmail open 1', 'Note: New chat', 'Tell me how to open Compose',
    'Open Compose and send it', 'Approve', 'Click Save', 'Run cmd.exe', 'Use notes from Alice',
  ]) assert.equal(uiCommand(text), null, text);
});
