const { contextBridge, ipcRenderer } = require('electron');

// Only a real push-to-talk gesture can open the permission window.
let voiceGesture = false;
function allowVoiceGesture(event) {
  if (!event.isTrusted) return;
  voiceGesture = event.type === 'keydown'
    ? event.key === 'F8' && !event.repeat
    : event.button === 0 && event.target.closest?.('.mic-control') != null;
  setTimeout(() => { voiceGesture = false; }, 0);
}
window.addEventListener('keydown', allowVoiceGesture, true);
window.addEventListener('pointerdown', allowVoiceGesture, true);

contextBridge.exposeInMainWorld('jarvis', Object.freeze({
  platform: process.platform,
  speakPiper: async (id, text, receive) => {
    const chunk = (_, key, pcm) => { if (key === id) receive(pcm); };
    ipcRenderer.on('piper:pcm', chunk);
    try { return await ipcRenderer.invoke('piper:speak', id, text); }
    finally { ipcRenderer.removeListener('piper:pcm', chunk); }
  },
  stopPiper: id => ipcRenderer.send('piper:stop', id),
  startVoice: () => {
    if (!voiceGesture) return false;
    voiceGesture = false;
    return ipcRenderer.invoke('voice:start');
  },
  cancelVoice: () => ipcRenderer.send('voice:cancel'),
  finishVoice: audio => ipcRenderer.invoke('voice:finish', audio),
  openCitation: (resultId, citationId) => ipcRenderer.invoke('web:open', resultId, citationId),
  releaseCitations: resultId => ipcRenderer.invoke('web:release', resultId),
  reviewGmail: (preview) => ipcRenderer.invoke('gmail:review', preview),
  sendPrompt: async (prompt, conversationId, recentHistory, backgroundNote) => {
    try {
      return await ipcRenderer.invoke('send-prompt', prompt, conversationId, recentHistory, backgroundNote);
    } catch {
      return {
        success: false,
        error: { code: 'IPC_FAILURE', message: 'Could not send the prompt to Jarvis.', retryable: false },
      };
    }
  },
  getServiceStatus: () => ipcRenderer.invoke('service-status:get'),
  onServiceStatus(callback) {
    if (typeof callback !== 'function') throw new TypeError('Expected a service status callback.');
    const listener = (_event, snapshot) => callback(snapshot);
    ipcRenderer.on('service-status:changed', listener);
    return () => ipcRenderer.removeListener('service-status:changed', listener);
  },
}));
