const test = require('node:test');
const assert = require('node:assert/strict');
const { completeExchange, editNote, refreshNote, wordCount } = require('../src/notes.mjs');

const content = note => note.lines.map(item => item.text).join('\n');
const exchange = (prompt, output = 'I prefer unsupported guesses') =>
  [{ role: 'user', content: prompt }, { role: 'assistant', content: output }];

test('decisions replace by subject after restart and retries are idempotent', () => {
  let note = refreshNote(undefined, 'We decided on blue.');
  note = refreshNote(JSON.parse(JSON.stringify(note)), 'We decided on red.');
  assert.equal(content(note), 'Decision: on red');
  assert.deepEqual(refreshNote(note, 'We decided on red.'), note);
  note = refreshNote(note, 'Decision: hosting is local');
  assert.equal(content(refreshNote(note, 'Decision: hosting is remote')), 'Decision: on red\nDecision: hosting is remote');
});

test('one exchange can record multiple explicit statements', () => {
  const note = refreshNote(undefined, 'I prefer tea. Decision: use green. TODO: review slides.');
  assert.equal(content(note), 'Preference: tea\nDecision: use green\nTask: review slides');
  assert.equal(refreshNote(note, 'Decision: blue. Here is a pasted article.'), note);
});

test('corrected lines survive refresh without contradicting the correction', () => {
  let note = editNote(refreshNote(undefined, 'I prefer tea'), 'Preference: coffee');
  note = refreshNote(note, 'I prefer tea');
  note = refreshNote(note, 'TODO: review slides');
  assert.equal(content(note), 'Preference: coffee\nTask: review slides');
  assert.equal(content(refreshNote(note, 'Done: review slides')), 'Preference: coffee');
});

test('failed update at capacity preserves the note and transcript, flags stale', () => {
  const note = editNote(undefined, 'word '.repeat(150));
  const result = completeExchange({ messages: [], note }, exchange('I prefer red'), note);
  assert.equal(result.messages.length, 2);
  assert.equal(result.note.stale, true);
  assert.equal(content(result.note), content(note));
  assert.throws(() => editNote(note, 'word '.repeat(151)));
  let rolling;
  for (let i = 0; i < 80; i++) rolling = refreshNote(rolling, 'Task: check item ' + i);
  assert.ok(wordCount(content(rolling)) <= 150);
  assert.match(content(rolling), /item 79$/);
});

test('deletion or correction while a reply is pending wins', async () => {
  const original = refreshNote(undefined, 'Decision: blue');
  for (const replacement of [undefined, editNote(original, 'Keep green')]) {
    const reply = Promise.withResolvers();
    let chat = { messages: [], note: original };
    const pending = reply.promise.then(messages => completeExchange(chat, messages, original));
    chat = { ...chat, note: replacement };
    reply.resolve(exchange('Decision: red'));
    assert.equal((await pending).note, replacement);
  }
});

test('assistant guesses, questions, tools and sensitive inputs stay out', () => {
  const chat = { messages: [] };
  for (const prompt of ['Hello', 'I prefer tea?', '/gmail x', '/web news', 'TODO: email a@b.com',
    'Decision: password is blue', 'Task: use sk-1234', 'I prefer https://example.com',
    'TODO: From: A\nSubject: sample', 'Task: use api_key: abc', 'I prefer using my passcode abc']) {
    assert.equal(completeExchange(chat, exchange(prompt)).note, undefined, prompt);
  }
  assert.equal(completeExchange(chat, exchange('I prefer tea', { threads: [] })).note, undefined);
  assert.throws(() => editNote(undefined, 'Bearer abc'));
});

test('web results keep search terms out of titles and notes', () => {
  const chat = completeExchange({ messages: [] }, exchange('I prefer tea', { kind: 'web' }));
  assert.equal(chat.title, 'Web search');
  assert.equal(chat.note, undefined);
});
