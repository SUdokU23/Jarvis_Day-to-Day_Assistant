import { useVoice } from './useVoice.jsx';
import { mailCommand } from '../mail-command.mjs';
import { useLayoutEffect, useRef, useState } from 'react';

function mailbox(header) {
  if (typeof header !== 'string') return '';
  const match = /^(?:[^<>,;@]*<([^<>,;\s]+)>|([^<>,;\s]+))$/.exec(header.trim());
  return match?.[1] ?? match?.[2] ?? '';
}

export default function GmailComposer({ playback, message = {}, initial, onClose }) {
  const dialog = useRef(null);
  const locked = useRef(false);
  const reply = message.threadId ? { threadId: message.threadId, messageId: message.messageId } : undefined;
  const [draft, setDraft] = useState(() => initial ?? {
    to: mailbox(message.replyTo || message.from), subject: message.subject ?? '', body: '',
  });
  const { to, subject, body } = draft;
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState({ error: draft.hint });
  const disabled = pending || Boolean(result.status);

  function edit(fields) {
    if (locked.current) return;
    setResult({});
    setDraft(current => ({ ...current, ...fields }));
  }

  const voice = useVoice({
    dialog, scope: draft, draft, playback, disabled, command: true,
    dictate: () => setResult({ error: 'Unclear command. Try again or type your edit.' }),
    submit(text) {
      if (locked.current) return;
      const change = mailCommand(text, draft, reply);
      if (change.review) return review();
      if (change.hint) return setResult({ error: change.hint });
      if (change.subject?.length > 200 || change.body?.length > 10000) {
        return setResult({ error: 'Edit too long. Shorten the subject or message.' });
      }
      edit(change);
    },
  });

  useLayoutEffect(() => {
    dialog.current.showModal();
  }, []);

  async function review() {
    if (locked.current) return;
    voice.cancel();
    locked.current = true;
    setPending(true);
    try {
      const outcome = await window.jarvis.reviewGmail({ id: crypto.randomUUID(), to, subject, body, reply });
      setResult(outcome);
      if (outcome.error) locked.current = false;
    } catch {
      setResult({ status: 'Delivery uncertain. Check Gmail Sent before composing again.' });
    } finally {
      setPending(false);
    }
  }

  return (
    <dialog ref={dialog} className="settings-dialog mail-dialog" aria-labelledby="mail-title"
      onCancel={event => { if (pending || voice.busy) event.preventDefault(); else onClose(); }}>
      <h2 id="mail-title">{reply ? 'Reply in Gmail' : 'Compose Gmail'}</h2>
      <fieldset disabled={disabled}>
        <label>To · separate addresses with commas
          <input value={to} onChange={event => edit({ to: event.target.value })} placeholder="name@example.com" />
        </label>
        <label>Subject{reply && ' · fixed for this thread'}
          <input value={subject} readOnly={Boolean(reply)} maxLength={200} onChange={event => edit({ subject: event.target.value })} />
        </label>
        <label>Message
          <textarea value={body} rows={7} maxLength={10000} onChange={event => edit({ body: event.target.value })} />
        </label>
      </fieldset>
      {!disabled && <div className="voice-controls">
        <button type="button" className="mic-control" aria-keyshortcuts="F8" {...voice.mic}>
          Hold to edit by voice (F8)
        </button>
        <span role="status">{voice.message || 'Try “Add that I’ll bring the menu.” Say “Send it” to review.'}</span>
        {voice.busy && <button className="cancel-voice" onClick={voice.cancel}>Cancel recording (Esc)</button>}
      </div>}
      <p role="status">{pending ? 'Waiting for confirmation or Gmail…' :
        result.status || result.error || 'Check the addresses and text. Sending requires a separate confirmation.'}</p>
      <footer>
        <button disabled={pending} onClick={onClose}>{result.status ? 'Close' : 'Cancel'}</button>
        {!result.status && <button className="mail-action" disabled={pending} onClick={review}>Review and confirm</button>}
      </footer>
    </dialog>
  );
}
