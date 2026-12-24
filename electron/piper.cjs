const { spawn } = require('node:child_process');
const { existsSync } = require('node:fs');
const path = require('node:path');
const { createInterface } = require('node:readline');

function startWorker() {
  const runtime = path.join(__dirname, '../.runtime');
  const python = path.join(runtime, 'piper/Scripts/python.exe');
  const model = path.join(runtime, 'jarvis-voice/jarvis-high.onnx');
  if (![python, model, model + '.json'].every(existsSync)) return null;
  return spawn(python, ['-I', path.join(__dirname, 'speak.py')], {
    windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'],
  });
}

// Keep one model warm per window. Killing a cancelled job discards all pending frames.
function installPiper(contents, url, launch = startWorker) {
  let worker, pending, timer;
  function reset() {
    clearTimeout(timer);
    const child = worker;
    worker = null;
    child?.kill();
    pending?.resolve(false);
    pending = null;
  }
  function start() {
    const child = launch();
    if (!child) return false;
    worker = child;
    const failed = () => { if (worker === child) reset(); };
    child.on('error', failed);
    child.stdin.on('error', failed);
    child.on('close', failed);
    createInterface({ input: child.stdout }).on('line', line => {
      if (worker !== child || !pending) return;
      clearTimeout(timer);
      if (!line) {
        pending.resolve(pending.bytes > 0);
        pending = null;
        timer = setTimeout(reset, 300000);
        return;
      }
      const pcm = Buffer.from(line, 'base64');
      pending.bytes += pcm.length;
      if (!pcm.length || pcm.length % 2 || pending.bytes > 16 * 1024 * 1024) return reset();
      contents.send('piper:pcm', pending.id, pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.length));
      timer = setTimeout(reset, 30000);
    });
    return true;
  }
  const trusted = event => event.senderFrame === contents.mainFrame && event.senderFrame?.url === url;
  contents.ipc.handle('piper:speak', (event, id, text) => {
    if (!trusted(event) || !Number.isSafeInteger(id) || typeof text !== 'string'
        || !text.trim() || text.length > 2003) return false;
    if (pending) reset();
    if (!worker && !start()) return false;
    clearTimeout(timer);
    timer = setTimeout(reset, 30000);
    return new Promise(resolve => {
      pending = { id, resolve, bytes: 0 };
      worker.stdin.write(text.replace(/\s+/g, ' ') + '\n');
    });
  });
  contents.ipc.on('piper:stop', (event, id) => {
    if (trusted(event) && pending && pending.id === id) reset();
  });
  contents.on('did-start-navigation', reset);
  contents.on('render-process-gone', reset);
  contents.once('destroyed', reset);
}

module.exports = { installPiper };
