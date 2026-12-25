import { useLayoutEffect, useRef, useState } from 'react';
import { createVoice } from '../voice.mjs';
import { ArrowUp, Mic } from 'lucide-react';

export default function ChatInput({ chatId, playback, audio, lastReply, onDictate, inputRef, draft, pending, error, onChange, onSubmit }) {
  const composing = useRef(false);
  const voice = useRef(null);
  const submit = useRef(onSubmit);
  // Use current note approvals and history even if they changed during transcription.
  useLayoutEffect(() => { submit.current = onSubmit; }, [onSubmit]);
  const [command, setCommand] = useState(false);
  const [state, setState] = useState({});
  useLayoutEffect(() => {
    setCommand(false);
    setState({});
  }, [chatId]);

  useLayoutEffect(() => {
    const capture = createVoice({
      bridge: window.jarvis,
      getStream: options => navigator.mediaDevices.getUserMedia(options),
      Recorder: window.MediaRecorder,
      status: (message, busy) => {
        playback.setListening(busy);
        setState({ message, busy });
      },
      dictate: text => {
        // A short, uncertain command can only answer the current local news offer.
        // Never submit an uncertain transcript to chat or interpret Dictation.
        if (command && !document.querySelector('dialog[open]')
          && playback.answerBriefing(lastReply?.content, text)) {
          setState({ message: text, busy: false });
          return;
        }
        onDictate();
        onChange([draft.trimEnd(), text].filter(Boolean).join(' '));
        inputRef.current.focus();
      },
      submit: text => submit.current(text),
    });
    voice.current = capture;
    const cancel = () => capture.cancel();
    const keyDown = event => {
      if (event.key === 'Escape') { cancel(); playback.stop(); }
      if (event.key !== 'F8' || !event.isTrusted || pending || event.isComposing
          || event.ctrlKey || event.altKey || event.metaKey || document.querySelector('dialog[open]')) return;
      event.preventDefault();
      if (!event.repeat) capture.start('F8', command);
    };
    const keyUp = event => {
      if (event.key === 'F8' && event.isTrusted) capture.release('F8');
    };
    window.addEventListener('keydown', keyDown);
    window.addEventListener('keyup', keyUp);
    window.addEventListener('blur', cancel);
    window.addEventListener('pagehide', cancel);
    return () => {
      cancel();
      window.removeEventListener('keydown', keyDown);
      window.removeEventListener('keyup', keyUp);
      window.removeEventListener('blur', cancel);
      window.removeEventListener('pagehide', cancel);
    };
  }, [chatId, draft, command, pending, inputRef, playback, lastReply]);
  const web = /^\s*\/(web|news)(?:\s|$)/i.test(draft);

  useLayoutEffect(() => {
    const input = inputRef.current;
    input.style.height = 'auto';
    input.style.height = `${input.scrollHeight}px`;
  }, [draft, inputRef]);

  return (
    <form className="composer-area" onSubmit={event => {
      event.preventDefault();
      voice.current.cancel();
      onSubmit();
    }}>
      <div className="voice-controls">
        <select aria-label="Voice mode" disabled={state.busy || pending} value={command ? 'command' : 'dictate'}
          onChange={event => setCommand(event.target.value === 'command')}>
          <option value="dictate">Dictation · edit first</option>
          <option value="command">Command · send speech on release</option>
        </select>
        <span role="status">{state.message || 'Hold mic or F8'}</span>
        <button type="button" className="speech-toggle" aria-pressed={audio.enabled}
          onClick={playback.toggle}>{audio.enabled ? 'Mute replies' : 'Enable spoken replies'}</button>
        {audio.playing && <button type="button" className="speech-stop" onClick={() => playback.stop()}>Stop</button>}
        {audio.enabled && lastReply && !state.busy &&
          <button type="button" onClick={() => playback.playReply(lastReply.content)}>
            {lastReply.privateContext ? 'Read private reply aloud' : 'Replay reply'}
          </button>}
        {audio.message && <span role="status">{audio.message}</span>}
        {state.busy && <button type="button" className="cancel-voice" onClick={() => voice.current.cancel()}>Cancel (Esc)</button>}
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
          onPointerDown={event => {
            if (!event.isTrusted || event.button !== 0 || !event.isPrimary) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            voice.current.start(event.pointerId, command);
          }}
          onPointerUp={event => { if (event.isTrusted) voice.current.release(event.pointerId); }}
          onPointerCancel={() => voice.current.cancel()}
          onContextMenu={event => event.preventDefault()}>
          <Mic size={19} />
        </button>
        <button className="send-button" type="submit" disabled={!draft.trim() || pending} aria-label="Send message"><ArrowUp size={21} /></button>
      </div>
    </form>
  );
}
