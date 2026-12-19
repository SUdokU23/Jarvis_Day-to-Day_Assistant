import { useRef, useState } from 'react';

export default function NotePicker({ chats, activeId, source, onChange }) {
  const dialog = useRef(null);
  const [selected, setSelected] = useState('');
  const choices = chats.filter(chat => chat.id !== activeId && chat.note?.lines.length);
  const preview = choices.find(chat => chat.id === selected);

  return <div className="note-picker">
    <button className="mail-action" onClick={() => {
      setSelected(source?.id ?? '');
      dialog.current.showModal();
    }}>{source ? 'Using notes from ' + source.title : 'Use notes from…'}</button>
    {source && <button onClick={() => onChange(undefined)}>Detach</button>}
    <dialog ref={dialog} className="settings-dialog picker-dialog" aria-labelledby="picker-title">
      <h2 id="picker-title">Use notes from…</h2>
      {choices.length ? <select aria-label="Source chat" value={preview?.id ?? ''}
        onChange={event => setSelected(event.target.value)}>
        <option value="">Choose a conversation</option>
        {choices.map(chat => <option key={chat.id} value={chat.id}>{chat.title}</option>)}
      </select> : <p>Save a note in another conversation to use it here.</p>}
      {preview && <>
        {preview.note.stale && <p role="status">This note may be out of date.</p>}
        <p className="note-preview">{preview.note.lines.map(line => line.text).join('\n')}</p>
      </>}
      <p>Jarvis will use this note in future replies here until you detach it, change or delete
        the source note, or restart. Text already copied into this chat stays in its history.</p>
      <footer>
        <button onClick={() => dialog.current.close()}>Cancel</button>
        <button className="mail-action" disabled={!preview} onClick={() => {
          onChange(preview.note);
          dialog.current.close();
        }}>Use this note</button>
      </footer>
    </dialog>
  </div>;
}
