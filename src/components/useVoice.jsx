import { useLayoutEffect, useRef, useState } from 'react';
import { createVoice } from '../voice.mjs';

export function useVoice({ scope, draft, command, disabled, dialog, playback, dictate, submit }) {
  const voice = useRef(null);
  const recording = useRef(false);
  const callbacks = useRef();
  useLayoutEffect(() => { callbacks.current = { dictate, submit }; });
  const [state, setState] = useState({});
  // Keep the chat transcript visible while its request runs.
  useLayoutEffect(() => { setState({}); }, [scope]);

  useLayoutEffect(() => {
    const capture = createVoice({
      bridge: window.jarvis,
      getStream: options => navigator.mediaDevices.getUserMedia(options),
      Recorder: window.MediaRecorder,
      status: (message, busy) => {
        recording.current = busy;
        playback.setListening(busy);
        setState({ message, busy });
      },
      dictate: text => callbacks.current.dictate(text),
      submit: text => callbacks.current.submit(text),
      commandLabel: dialog ? 'apply draft command' : 'send',
    });
    voice.current = capture;
    const cancel = () => capture.cancel();
    const keyDown = event => {
      if (event.key === 'Escape' && recording.current) event.preventDefault();
      if (event.key === 'Escape') { cancel(); playback.stop(); }
      if (event.key !== 'F8' || !event.isTrusted || disabled || event.isComposing
          || event.ctrlKey || event.altKey || event.metaKey || document.querySelector('dialog[open]') !== (dialog?.current ?? null)) return;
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
  }, [scope, draft, command, disabled, dialog, playback]);
  return {
    ...state,
    cancel: () => voice.current.cancel(),
    mic: {
      onPointerDown(event) {
        if (!event.isTrusted || event.button !== 0 || !event.isPrimary || disabled) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        voice.current.start(event.pointerId, command);
      },
      onPointerUp(event) { if (event.isTrusted) voice.current.release(event.pointerId); },
      onPointerCancel: () => voice.current.cancel(),
      onContextMenu: event => event.preventDefault(),
    },
  };
}
