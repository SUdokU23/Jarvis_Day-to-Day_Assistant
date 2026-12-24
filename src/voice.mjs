import { uiCommand } from './ui-command.mjs';

// Each hold owns its stream. Late permissions and transcripts must never reach another hold.
export function createVoice({ bridge, getStream, Recorder, status, dictate, submit }) {
  let active;
  function stopTracks(stream) {
    stream?.getTracks().forEach(track => track.stop());
  }

  function cancel(message = '') {
    const hold = active;
    if (!hold) return;
    active = null;
    clearTimeout(hold.timer);
    stopTracks(hold.stream);
    bridge?.cancelVoice();
    status(message, false);
  }

  async function start(source, command) {
    if (active) return;
    const hold = { source, command, chunks: [] };
    active = hold;
    status('Opening microphone…', true);
    hold.timer = setTimeout(() => cancel('Recording cancelled at 30 seconds.'), 30000);
    try {
      const allowed = await bridge.startVoice();
      if (active !== hold) return;
      if (!allowed) return cancel('Microphone unavailable. You can still type.');
      const stream = await getStream({ audio: true, video: false });
      if (active !== hold) return stopTracks(stream);
      hold.stream = stream;
      const recorder = new Recorder(stream, { mimeType: 'audio/webm;codecs=opus' });
      hold.recorder = recorder;
      const failed = () => {
        if (active === hold) cancel('Recording interrupted. Try again or type.');
      };
      stream.getAudioTracks()[0].onended = failed;
      recorder.onerror = failed;
      recorder.ondataavailable = event => {
        if (active === hold) hold.chunks.push(event.data);
      };
      recorder.onstop = () => {
        if (active !== hold) return;
        if (!hold.released) return failed();
        finish(hold);
      };
      recorder.start();
      status('Recording… Release to ' + (command ? 'send' : 'dictate'), true);
    } catch {
      if (active === hold) cancel('Check microphone access and your input device. You can still type.');
    }
  }

  function release(source) {
    const hold = active;
    if (!hold || hold.source !== source || hold.released) return;
    if (hold.recorder?.state !== 'recording') return cancel('Hold until recording starts.');
    hold.released = true;
    clearTimeout(hold.timer);
    hold.timer = setTimeout(() => cancel('Transcription timed out. Try again or type.'), 65000);
    status('Transcribing locally…', true);
    hold.recorder.stop();
    stopTracks(hold.stream);
    hold.stream = null;
  }

  async function finish(hold) {
    try {
      const audio = await new Blob(hold.chunks).arrayBuffer();
      hold.chunks.length = 0;
      if (active !== hold) return;
      const result = await bridge.finishVoice(audio);
      if (active !== hold) return;
      if (!result || result.error) return cancel(result?.error || 'Transcription failed. Try again or type.');
      const transcript = result.text?.trim();
      if (!transcript) return cancel('No speech detected.');
      clearTimeout(hold.timer);
      active = null;
      // Only interpret a publisher in the news question's publisher position.
      // Whisper can be confident about a sound-alike. Let the user decide.
      const soundAlike = /^(what did (?:the )?)(take crash|(?:take|that|the) crunch)(?= report\b)/i;
      const heard = soundAlike.exec(transcript)?.[2];
      if (heard) {
        status('Heard “' + heard + '”. Review the suggested “TechCrunch” before sending.', false);
        dictate(transcript.replace(soundAlike, '$1TechCrunch'));
        return;
      }
      const text = transcript.replace(/^(what did (?:the )?)tech[ -]crunch(?= report\b)/i, '$1TechCrunch');
      // Slash commands need the typed composer’s privacy notices and review.
      const localAction = hold.command && result.confident === false
        && ['compose', 'note', 'chat'].includes(uiCommand(text));
      if (hold.command && !text.startsWith('/') && (result.confident === true || localAction)) {
        status(text, false);
        submit(text);
      } else {
        status(hold.command ? 'Review the transcript before sending.' : '', false);
        dictate(text);
      }
    } catch {
      if (active === hold) cancel('Transcription failed. Try again or type.');
    }
  }

  return { start, release, cancel };
}
