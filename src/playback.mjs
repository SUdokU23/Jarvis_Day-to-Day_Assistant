import { briefingPlan, continuationAnswer, newsBriefing } from './news-briefing.mjs';

const preference = 'jarvis.spoken-replies.v1';

export function enabledOnStart(host) {
  try { return host.localStorage.getItem(preference) === 'on'; }
  catch { return false; }
}

export function spokenText(text, limit = 420) {
  const clean = text
    .replace(/```[\s\S]*?(?:```|$)|<[^>]*>|!?\[\d+\]/g, ' ')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/(?:\b[a-z]+:\/\/|\bwww\.)\S+|\b(?:[\w-]+\.)+[a-z]{2,}\b\S*/gi, ' ')
    .replace(/[*_~`#>|\[\]]|^\s*[-+]\s/gm, ' ')
    .replace(/\s+/g, ' ').trim();
  if (clean.length <= limit) return clean;
  const part = clean.slice(0, limit);
  const end = part.search(/[.!?](?=\s|$)/);
  return end >= 0 ? part.slice(0, end + 1) : part.replace(/\s+\S*$/, '') + '...';
}

export function replySummary(output) {
  if (typeof output === 'string') return output;
  if (output.kind === 'web') {
    if (output.coverage) return newsBriefing(output);
    return output.segments?.map(segment => segment.text).join(' ') || 'No summary available.';
  }
  if (output.open) return output.threads.length ? 'Email opened.' : 'Email unavailable.';
  return output.threads.length + ' Gmail conversations found.';
}

export function createPlayback(host, update) {
  let current;
  let sequence = 0;
  let enabled = enabledOnStart(host);
  let listening = false;
  let pending;
  function stop(message = '') {
    pending = undefined;
    endPlayback(message);
  }
  function endPlayback(message = '') {
    if (current) {
      const previous = current;
      current = null;
      if (previous.cancelPiper) previous.cancelPiper();
      else host.speechSynthesis.cancel();
    }
    update({ enabled, playing: false, message });
  }
  function toggle() {
    enabled = !enabled;
    try { host.localStorage.setItem(preference, enabled ? 'on' : 'off'); }
    catch { return stop('Could not save your voice preference.'); }
    stop();
  }
  function play(text, limit, onComplete) {
    stop();
    if (!enabled || listening) return;
    const clean = spokenText(text, limit);
    if (!clean) return stop('No readable text.');
    if (host.jarvis?.speakPiper && host.AudioContext) return playPiper(clean, onComplete);
    playWindows(clean, onComplete);
  }
  async function playPiper(clean, onComplete) {
    const id = ++sequence;
    let context, end = 0, queued = 0, complete = false;
    const job = {
      cancelPiper() {
        host.jarvis.stopPiper(id);
        context?.close();
      },
    };
    current = job;
    update({ enabled, playing: true, message: 'Preparing voice…' });
    const finish = () => {
      if (current !== job || !complete || queued) return;
      endPlayback();
      onComplete?.();
    };
    try {
      context = new host.AudioContext();
      await context.resume();
      if (current !== job) return;
      const ok = await host.jarvis.speakPiper(id, clean, pcm => {
        if (current !== job) return;
        const samples = new Int16Array(pcm);
        const buffer = context.createBuffer(1, samples.length, 22050);
        buffer.copyToChannel(Float32Array.from(samples, sample => sample / 32768), 0);
        const source = context.createBufferSource();
        source.buffer = buffer;
        source.connect(context.destination);
        source.onended = () => { queued--; finish(); };
        const start = Math.max(end, context.currentTime);
        source.start(start);
        queued++;
        end = start + buffer.duration + 0.16;
        update({ enabled, playing: true, message: 'Jarvis · Piper' });
      });
      if (current !== job) return;
      if (ok && end) {
        complete = true;
        return finish();
      }
    } catch {
      // Fall back only if no audio started, to avoid repeating a partial reply.
    }
    if (current !== job) return;
    if (end) return stop('Playback interrupted.');
    endPlayback();
    playWindows(clean, onComplete);
  }
  function playWindows(clean, onComplete) {
    try {
      const synth = host.speechSynthesis;
      const local = synth.getVoices().filter(voice => voice.localService);
      const british = local.filter(item => /^en[-_]GB\b/i.test(item.lang));
      const voice = british.find(item => /\bGeorge\b/i.test(item.name))
        ?? british[0] ?? local.find(item => /^en\b/i.test(item.lang)) ?? local[0];
      if (!voice) return stop('No local voice available.');
      const utterance = new host.SpeechSynthesisUtterance(clean);
      utterance.voice = voice;
      utterance.lang = voice.lang;
      utterance.rate = 0.94;
      utterance.pitch = 0.95;
      const finish = message => {
        if (current !== utterance) return;
        current = null;
        update({ enabled, playing: false, message });
        if (message) pending = undefined;
        else onComplete?.();
      };
      utterance.onend = () => finish('');
      utterance.onerror = () => finish('Local playback failed.');
      current = utterance;
      update({ enabled, playing: true, message: 'Windows voice' });
      synth.speak(utterance);
    } catch {
      current = null;
      stop('Local playback unavailable.');
    }
  }
  function setListening(busy) {
    listening = busy;
    if (busy && current) endPlayback();
  }
  function playReply(output, mode) {
    if (output?.kind === 'web' && output.coverage) {
      // Five validated headlines or excerpts of at most 300 characters each.
      const { text, question, continuation } = briefingPlan(output, mode);
      play(text, 2000, () => {
        if (!continuation) return;
        // The stories have finished. F8 can interrupt the question without losing the offer.
        play(question);
        if (current) pending = { output, continuation };
      });
    } else play(replySummary(output));
  }
  // Only the next direct answer about this result can resume it.
  function answerBriefing(output, text) {
    const offer = pending;
    pending = undefined;
    if (!offer || offer.output !== output) return false;
    const answer = continuationAnswer(text);
    if (answer === 'continue') play(offer.continuation, 2000);
    if (answer === 'dismiss') stop();
    return Boolean(answer);
  }
  return { stop, toggle, play, playReply, setListening, answerBriefing };
}
