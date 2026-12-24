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
    return output.segments?.map(segment => segment.text).join(' ') || 'No summary available.';
  }
  if (output.open) return output.threads.length ? 'Email opened.' : 'Email unavailable.';
  return output.threads.length + ' Gmail conversations found.';
}

export function createPlayback(host, update) {
  let current;
  let enabled = enabledOnStart(host);
  let listening = false;
  function stop(message = '') {
    if (current) {
      current = null;
      host.speechSynthesis.cancel();
    }
    update({ enabled, playing: false, message });
  }
  function toggle() {
    enabled = !enabled;
    try { host.localStorage.setItem(preference, enabled ? 'on' : 'off'); }
    catch { return stop('Could not save your voice preference.'); }
    stop();
  }
  function play(text, limit) {
    stop();
    if (!enabled || listening) return;
    const clean = spokenText(text, limit);
    if (!clean) return stop('No readable text.');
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
      };
      utterance.onend = () => finish('');
      utterance.onerror = () => finish('Local playback failed.');
      current = utterance;
      update({ enabled, playing: true, message: '' });
      synth.speak(utterance);
    } catch {
      current = null;
      stop('Local playback unavailable.');
    }
  }
  function setListening(busy) {
    listening = busy;
    if (busy) stop();
  }
  return { stop, toggle, play, setListening };
}
