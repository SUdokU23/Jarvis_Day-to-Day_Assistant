import { useLayoutEffect, useRef, useState } from 'react';
import { replySummary } from '../playback.mjs';
import { useVoice } from './useVoice.jsx';
import { ArrowUp, Mic } from 'lucide-react';

export default function ChatInput({ mailOpen, chatId, playback, audio, lastReply, onDictate, inputRef, draft, pending, error, onChange, onSubmit }) {
  const composing = useRef(false);
  const [command, setCommand] = useState(false);
  useLayoutEffect(() => { setCommand(false); }, [chatId]);
  const state = useVoice({
    scope: chatId, draft, command, disabled: pending || mailOpen, playback, submit: onSubmit,
    dictate: text => {
      onDictate();
      onChange([draft.trimEnd(), text].filter(Boolean).join(' '));
      inputRef.current.focus();
    },
  });
  const web = /^\s*\/(web|news)(?:\s|$)/i.test(draft);

  useLayoutEffect(() => {
    const input = inputRef.current;
    input.style.height = 'auto';
    input.style.height = `${input.scrollHeight}px`;
  }, [draft, inputRef]);

  return (
    <form className="composer-area" onSubmit={event => {
      event.preventDefault();
      state.cancel();
      onSubmit();
    }}>
      <div className="voice-controls">
        <select aria-label="Voice mode" disabled={state.busy || pending} value={command ? 'command' : 'dictate'}
          onChange={event => setCommand(event.target.value === 'command')}>
          <option value="dictate">Dictation · edit first</option>
          <option value="command">Command · send on release</option>
        </select>
        <span role="status">{state.message || 'Hold mic or F8'}</span>
        <button type="button" className="speech-toggle" aria-pressed={audio.enabled}
          onClick={playback.toggle}>{audio.enabled ? 'Mute replies' : 'Enable spoken replies'}</button>
        {audio.playing && <button type="button" className="speech-stop" onClick={() => playback.stop()}>Stop</button>}
        {audio.enabled && lastReply && !state.busy &&
          <button type="button" onClick={() => playback.play(replySummary(lastReply.content))}>
            {lastReply.privateContext ? 'Read private reply aloud' : 'Replay reply'}
          </button>}
        {audio.message && <span role="status">{audio.message}</span>}
        {state.busy && <button type="button" className="cancel-voice" onClick={() => state.cancel()}>Cancel (Esc)</button>}
      </div>
      {error && <p className="request-error" role="alert">{error}</p>}
      {web && <p className="web-privacy" id="web-privacy">
        Tavily receives your search terms. Local n8n may retain them. Leave out sensitive details.
      </p>}
      <div className="composer">
        <textarea
          ref={inputRef}
          rows={1}
          value={draft}
          aria-label="Message Jarvis"
          aria-describedby={web ? 'web-privacy' : undefined}
          placeholder="Message Jarvis"
          onChange={(event) => onChange(event.target.value)}
          onCompositionStart={() => { composing.current = true; }}
          onCompositionEnd={() => { composing.current = false; }}
          onBlur={() => { composing.current = false; }}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.shiftKey || composing.current || event.nativeEvent.isComposing) return;
            event.preventDefault();
            event.currentTarget.form.requestSubmit();
          }}
        />
        <button className="icon-button mic-control" type="button" disabled={pending}
          aria-label="Microphone (hold or press F8)" aria-keyshortcuts="F8"
          {...state.mic}>
          <Mic size={19} />
        </button>
        <button className="send-button" type="submit" disabled={!draft.trim() || pending} aria-label="Send message"><ArrowUp size={21} /></button>
      </div>
    </form>
  );
}
