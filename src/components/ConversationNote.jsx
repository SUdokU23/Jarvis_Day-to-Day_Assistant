import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { editNote, wordCount } from '../notes.mjs';

export default function ConversationNote({ chat, buttonRef, onChange, audio, playback }) {
  const dialog = useRef(null);
  const [draft, setDraft] = useState(null);
  const [error, setError] = useState('');
  const [confirming, setConfirming] = useState(false);
  const { note } = chat;
  const text = note?.lines.map(line => line.text).join('\n') ?? '';
  const value = draft ?? text;

  function save() {
    try {
      onChange(editNote(note, value));
      dialog.current.close();
    } catch (reason) {
      setError(reason.message);
    }
  }

  return <>
    <button ref={buttonRef} className="mail-action note-action" onClick={() => dialog.current.showModal()}>
      {note?.stale ? 'Note (stale)' : 'Note'}
    </button>
    {createPortal(<dialog ref={dialog} className="settings-dialog note-dialog" aria-labelledby="note-title"
      onClose={() => { playback.stop(); setDraft(null); setError(''); setConfirming(false); }}>
      <h2 id="note-title">Local note</h2>
      <p>From {chat.title}</p>
      {note?.stale && <p role="status">Refresh failed. This note may be out of date.</p>}
      <p>Try “I prefer short answers”, “Decision: use blue” or “TODO: review slides” in chat.
        Edited lines stay until you change them. Keep secrets and mail out of notes.</p>
      <textarea aria-label="Conversation note" rows={7} maxLength={2000}
        value={value} onChange={event => { setDraft(event.target.value); setError(''); setConfirming(false); }} />
      <p>{wordCount(value)} / 150 words · Saved on this device only</p>
      {error && <p role="alert">{error}</p>}
      <footer>
        {audio.enabled && value.trim() && <button onClick={() => playback.play(value, 2000)}>Read note aloud</button>}
        {audio.playing && <button onClick={() => playback.stop()}>Stop</button>}
        {note && <button className="mail-action" onClick={() => {
          if (!confirming) return setConfirming(true);
          onChange(undefined);
          dialog.current.close();
        }}>{confirming ? 'Confirm deletion' : 'Delete note'}</button>}
        <button onClick={() => dialog.current.close()}>Close</button>
        <button className="mail-action" disabled={!value.trim() || value === text}
          onClick={save}>Save</button>
      </footer>
    </dialog>, document.body)}
  </>;
}
