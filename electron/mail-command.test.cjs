const { test } = require('node:test');
const assert = require('node:assert/strict');
const { composeDraft, mailCommand } = require('../src/mail-command.mjs');
const { prepare } = require('./gmail-send.cjs');

test('only direct compose instructions populate a draft', () => {
  const draft = composeDraft('Jarvis, please compose an email to alex@example.com about lunch and ask if noon works.');
  assert.equal(prepare(draft).detail, 'To: alex@example.com\nSubject: lunch\n\nNoon works?');
  assert.equal(composeDraft('Draft an email to alex@example.com saying Send it.').body, 'Send it.');
  assert.equal(composeDraft('Write an email to alex@example.com.').to, 'alex@example.com');
  for (const text of ['He said compose an email to alex@example.com', 'Open Compose', '/web draft an email about lunch']) {
    assert.equal(composeDraft(text), null);
  }
});

test('missing or ambiguous addresses leave To blank and block review', () => {
  for (const target of ['', ' to Alex', ' to alex at example dot com', ' to a@example.com or b@example.com', ' to a@example.com, b@example.com']) {
    const draft = composeDraft('Draft an email' + target + ' about lunch saying Hi');
    assert.equal(draft.to, '');
    assert.match(draft.hint, /exact email address/);
    assert.equal(draft.subject, 'lunch');
    assert.equal(draft.body, 'Hi');
    assert.ok(prepare(draft).error);
  }
});

test('edits return only the named field and speech cannot approve', () => {
  const draft = { body: 'Hello' };
  assert.deepEqual(mailCommand('Change recipient to alex@example.com.', draft), { to: 'alex@example.com' });
  assert.deepEqual(mailCommand('Set the message to Goodbye', draft), { body: 'Goodbye' });
  assert.deepEqual(mailCommand('Add that I agree.', draft), { body: 'Hello I agree.' });
  assert.ok(mailCommand('Change the subject to Another', draft, true).hint);
  assert.deepEqual(mailCommand('Send it!', draft), { review: true });
  for (const text of ['Change recipient to Alex', 'Approve', 'Yes', 'Send it and confirm', 'Cancel', 'Open Compose']) {
    assert.deepEqual(Object.keys(mailCommand(text, draft)), ['hint']);
  }
});
