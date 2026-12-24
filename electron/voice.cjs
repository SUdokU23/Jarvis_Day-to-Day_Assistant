const { spawn } = require('node:child_process');
const path = require('node:path');
const { existsSync } = require('node:fs');

function transcribe(audio, signal) {
  const runtime = path.join(__dirname, '../.runtime');
  const python = path.join(runtime, 'voice/Scripts/python.exe');
  if (!existsSync(python) || ['model.bin', 'tokenizer.json', 'config.json']
    .some(file => !existsSync(path.join(runtime, 'whisper', file)))) {
    return { error: 'Local speech model missing. See voice setup in the README.' };
  }
  return new Promise((resolve) => {
    const child = spawn(python, ['-I', path.join(__dirname, 'transcribe.py')], {
      windowsHide: true, signal, timeout: 60000, stdio: ['pipe', 'pipe', 'ignore'],
      env: { ...process.env, HF_HUB_OFFLINE: '1' },
    });
    let output = '';
    child.stdout.on('data', chunk => { output += chunk; });
    child.stdin.on('error', () => resolve(null));
    child.on('error', () => resolve(null));
    child.on('close', code => {
      if (code !== 0 || signal.aborted) return resolve(null);
      try { resolve(JSON.parse(output)); } catch { resolve(null); }
    });
    child.stdin.end(Buffer.from(audio));
  });
}

function installVoice(session, rendererUrl, run = transcribe) {
  const captures = new Map();
  function allowed(contents, permission, details) {
    return permission === 'media' && captures.has(contents) && details?.isMainFrame === true
      && contents.getURL() === rendererUrl && details.requestingUrl === rendererUrl;
  }
  session.setPermissionCheckHandler((contents, permission, origin, details) =>
    allowed(contents, permission, details) && details.mediaType === 'audio');
  session.setPermissionRequestHandler((contents, permission, callback, details) => {
    const capture = captures.get(contents);
    const grant = allowed(contents, permission, details) && !capture.granted
      && details.mediaTypes?.length === 1 && details.mediaTypes[0] === 'audio';
    if (grant) capture.granted = true;
    callback(grant);
  });

  return function attach(window) {
    const contents = window.webContents;
    let job;
    function cancel() {
      clearTimeout(captures.get(contents)?.timer);
      captures.delete(contents);
      job?.abort();
      job = undefined;
    }
    window.on('blur', cancel);
    contents.on('did-start-navigation', cancel);
    contents.on('render-process-gone', cancel);
    contents.once('destroyed', cancel);
    contents.ipc.handle('voice:start', event => {
      if (event.senderFrame !== contents.mainFrame || event.senderFrame?.url !== rendererUrl
          || !window.isFocused() || captures.has(contents) || job) return false;
      captures.set(contents, { timer: setTimeout(cancel, 35000), granted: false });
      return true;
    });
    contents.ipc.on('voice:cancel', cancel);
    contents.ipc.handle('voice:finish', async (event, audio) => {
      const capture = captures.get(contents);
      cancel();
      if (!capture?.granted || event.senderFrame !== contents.mainFrame || event.senderFrame?.url !== rendererUrl
          || !window.isFocused() || !(audio instanceof ArrayBuffer)
          || !audio.byteLength || audio.byteLength > 1024 * 1024) return null;
      const current = new AbortController();
      job = current;
      try {
        const result = await run(audio, current.signal);
        return current.signal.aborted ? null : result;
      } finally {
        if (job === current) job = undefined;
      }
    });
  };
}

module.exports = { installVoice, transcribe };
