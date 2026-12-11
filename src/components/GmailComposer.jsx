import { useLayoutEffect, useRef, useState } from 'react';

function mailbox(header) {
  if (typeof header !== 'string') return '';
  const match = /^(?:[^<>,;@]*<([^<>,;\s]+)>|([^<>,;\s]+))$/.exec(header.trim());
  return match?.[1] ?? match?.[2] ?? '';
}

export default function GmailComposer({ message, onClose }) {
  const dialog = useRef(null);
  const locked = useRef(false);
  const reply = message.threadId ? { threadId: message.threadId, messageId: message.messageId } : undefined;
  const [to, setTo] = useState(() => mailbox(message.replyTo || message.from));
  const [subject, setSubject] = useState(message.subject ?? '');
  const [body, setBody] = useState('');
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState({});

  useLayoutEffect(() => {
    dialog.current.showModal();
  }, []);

  async function review() {
    if (locked.current) return;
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
      onCancel={event => { if (pending) event.preventDefault(); else onClose(); }}>
      <h2 id="mail-title">{reply ? 'Reply in Gmail' : 'Compose Gmail'}</h2>
      <fieldset disabled={pending || Boolean(result.status)} onChange={() => setResult({})}>
        <label>To · separate addresses with commas
          <input value={to} onChange={event => setTo(event.target.value)} placeholder="name@example.com" />
        </label>
        <label>Subject{reply && ' · fixed for this thread'}
          <input value={subject} readOnly={Boolean(reply)} maxLength={200} onChange={event => setSubject(event.target.value)} />
        </label>
        <label>Message
          <textarea value={body} rows={7} maxLength={10000} onChange={event => setBody(event.target.value)} />
        </label>
      </fieldset>
      <p role="status">{pending ? 'Waiting for confirmation or Gmail…' :
        result.status || result.error || 'Check the addresses and text. Sending requires a separate confirmation.'}</p>
      <footer>
        <button disabled={pending} onClick={onClose}>{result.status ? 'Close' : 'Cancel'}</button>
        {!result.status && <button className="mail-action" disabled={pending} onClick={review}>Review and confirm</button>}
      </footer>
    </dialog>
  );
}
