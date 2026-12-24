// Run with Electron after building and setting up the local model.
const { app, BrowserWindow, session } = require('electron');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const assert = require('node:assert/strict');
const { setTimeout: wait } = require('node:timers/promises');
const { installVoice } = require('../electron/voice.cjs');

app.commandLine.appendSwitch('use-fake-device-for-media-stream');
app.commandLine.appendSwitch('use-file-for-fake-audio-capture',
  path.resolve('.runtime/agenda.wav') + '%noloop');

app.whenReady().then(async () => {
  const url = pathToFileURL(path.resolve('dist/index.html')).href;
  const partition = 'voice-smoke';
  const window = new BrowserWindow({ webPreferences: {
    preload: path.resolve('electron/preload.cjs'), partition, sandbox: true, contextIsolation: true,
  } });
  const contents = window.webContents;
  const piper = process.argv.includes('--piper');
  if (piper) require('../electron/piper.cjs').installPiper(contents, url);
  else contents.ipc.handle('piper:speak', () => false);
  const prompts = [];
  installVoice(session.fromPartition(partition), url)(window);
  contents.ipc.handle('service-status:get', () => ({ services: [], revision: 1 }));
  contents.ipc.handle('send-prompt', (_, prompt) => {
    prompts.push(prompt);
    return { success: true, data: { output: 'Fixture response' } };
  });
  await window.loadURL(url);
  window.focus();
  const read = script => contents.executeJavaScript(script);
  const status = () => read("document.querySelector('.voice-controls span')?.textContent");
  async function until(check) {
    const deadline = Date.now() + 20000;
    while (!await check()) {
      if (Date.now() > deadline) throw new Error('Timed out: ' + await status());
      await wait(50);
    }
  }
  await until(status);
  assert.equal(await read('window.jarvis.startVoice()'), false);
  assert.equal(await read("navigator.mediaDevices.getUserMedia({ audio: true }).then(() => true, () => false)"), false);
  for (const command of [false, true]) {
    if (command) await read(`{
      const speak = speechSynthesis.speak.bind(speechSynthesis);
      speechSynthesis.speak = utterance => {
        utterance.addEventListener('start', () => { window.startedLocal = utterance.voice.localService; });
        speak(utterance);
      };
      document.querySelector('.speech-toggle').click();
      const select = document.querySelector('.voice-controls select');
      select.value = 'command';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    }`);
    await wait(150);
    const point = await read(`(() => {
      const rect = document.querySelector('.mic-control').getBoundingClientRect();
      return { x: Math.round(rect.x + 10), y: Math.round(rect.y + 10) };
    })()`);
    const hold = down => contents.sendInputEvent(command
      ? { type: down ? 'mouseDown' : 'mouseUp', button: 'left', clickCount: 1, ...point }
      : { type: down ? 'keyDown' : 'keyUp', keyCode: 'F8' });
    hold(true);
    await until(async () => (await status()).startsWith('Recording'));
    await wait(2700);
    const start = Date.now();
    hold(false);
    await until(async () => !await read("document.querySelector('.cancel-voice') !== null"));
    const text = command ? await status() : await read("document.querySelector('textarea').value");
    console.log(command ? 'Command' : 'Dictation', Date.now() - start, 'ms', text);
    assert.match(text, /agenda today/i);
    assert.deepEqual(prompts, command ? [text] : []);
    assert.match(await read("document.querySelector('textarea').value"), /agenda today/i);
  }
  if (piper) {
    await until(async () => contents.isCurrentlyAudible() && await read(
      "document.querySelector('.voice-controls').textContent.includes('Piper') && !window.startedLocal"));
  } else {
    await until(() => read("window.startedLocal && speechSynthesis.speaking && !!document.querySelector('.speech-stop')"));
  }
  console.log('Command triggered', piper ? 'Piper' : 'Windows', 'playback');
  contents.sendInputEvent({ type: 'keyDown', keyCode: 'F8' });
  await until(async () => (await status()).startsWith('Recording'));
  assert.equal(await read("speechSynthesis.speaking"), false);
  await until(() => !contents.isCurrentlyAudible());
  await wait(2700);
  contents.sendInputEvent({ type: 'keyUp', keyCode: 'F8' });
  await until(async () => (await status()).startsWith('Transcribing'));
  await wait(150);
  await read("document.querySelector('aside .new-chat').click()");
  await wait(3500);
  assert.equal(prompts.length, 1);
  assert.equal(await read("document.querySelector('textarea').value"), '');
  assert.equal(await read("document.querySelector('.voice-controls select').value"), 'dictate');
  console.log('Chat switch discarded pending command');
  await read("document.querySelector('.speech-toggle').click()");
  await until(() => read("document.querySelector('.speech-toggle').getAttribute('aria-pressed') === 'false'"));
  await window.loadURL(url);
  await until(status);
  assert.equal(await read("document.querySelector('.speech-toggle').getAttribute('aria-pressed')"), 'false');
  assert.equal(await read('speechSynthesis.speaking'), false);
  console.log('Muted after reload');
  app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });
