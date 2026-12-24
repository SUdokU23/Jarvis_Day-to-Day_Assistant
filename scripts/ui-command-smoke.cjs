// Run with Electron after npm run build. Fake audio and IPC keep this offline.
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
const assert = require('node:assert/strict');
const { setTimeout: wait } = require('node:timers/promises');

app.commandLine.appendSwitch('use-fake-device-for-media-stream');
app.commandLine.appendSwitch('use-fake-ui-for-media-stream');

app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1100, webPreferences: {
    preload: path.resolve('electron/preload.cjs'), partition: 'ui-command-test',
  } });
  const wc = win.webContents;
  const prompts = [];
  let finish;
  wc.ipc.handle('service-status:get', () => ({ services: [], revision: 1 }));
  wc.ipc.handle('voice:start', () => true);
  wc.ipc.handle('voice:finish', () => new Promise(resolve => { finish = resolve; }));
  wc.ipc.handle('send-prompt', (_, ...args) => {
    prompts.push(args);
    return { success: true, data: { output: 'Open Compose' } };
  });
  const read = script => wc.executeJavaScript(script);
  async function until(script) {
    for (let i = 0; i < 150; i++) {
      if (await read('Boolean(' + script + ')')) return;
      await wait(40);
    }
    throw Error('Timed out waiting for ' + script);
  }
  await win.loadFile(path.resolve('dist/index.html'));
  await read(`localStorage.setItem('jarvis.chat-history.v1', JSON.stringify({
    activeId: 'b', conversations: ['a','b'].map(id => ({
      id, title: id, messages: [], note: { lines: [{ text: 'Private ' + id }] }
    }))
  }))`);
  await win.loadFile(path.resolve('dist/index.html'));
  win.focus();
  await until("document.querySelector('.voice-controls select')");
  await read(`
    window.$ = s => document.querySelector(s);
    window.edit = (s, text) => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call($(s), text);
      $(s).dispatchEvent(new Event('input', { bubbles: true }));
    };
    window.mode = value => {
      const select = $('.voice-controls select');
      select.value = value;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    };
    mode('command');
  `);
  async function say(text, during, confident = false) {
    finish = null;
    wc.sendInputEvent({ type: 'keyDown', keyCode: 'F8' });
    await until("$('.voice-controls span').textContent.startsWith('Recording')");
    wc.sendInputEvent({ type: 'keyUp', keyCode: 'F8' });
    for (let i = 0; !finish && i < 150; i++) await wait(40);
    assert.ok(finish, 'Transcription requested');
    if (during) await read(during);
    finish({ text, confident });
    await until("!$('.cancel-voice')");
  }
  const close = async () => {
    await read("$('dialog[open] footer button:last-child').previousElementSibling.click()");
    await until("!$('dialog[open]')");
  };
  const draft = "$('.composer textarea').value";
  await read("edit('.composer textarea', 'Unsent idea')");
  for (const [selector, phrase, dialog, confident] of [
    ['.note-action', 'Open my notes.', '.note-dialog'],
    ['.note-action', 'Hello Jarvis, open my notes.', '.note-dialog', true],
    ['.note-action', 'Hello Jarvis, can you show me my notes?', '.note-dialog', true],
    ['header .mail-action:not(.note-action)', 'Open Compose', '.mail-dialog'],
  ]) {
    await read(`$('${selector}').click()`);
    const snapshot = "$('dialog[open]').innerText + $('dialog[open] textarea').value";
    const expected = await read(snapshot);
    await close();
    await say(phrase, null, confident);
    assert.equal(await read(snapshot), expected);
    assert.equal(await read(draft), 'Unsent idea');
    if (dialog === '.note-dialog') assert.match(expected, /Private b/);
    await close();
    await say(phrase, `$('${selector}').click()`);
    assert.equal(await read("document.querySelectorAll('dialog[open]').length"), 1);
    await close();
  }
  await say('New chat', "$('header .mail-action:not(.note-action)').click()");
  assert.equal(await read("document.querySelectorAll('.open-chat').length"), 2);
  await close();
  await say('Start the new chat.');
  assert.equal(await read("document.querySelectorAll('.open-chat').length"), 3);
  const current = "$('.open-chat[aria-current]').textContent";
  assert.equal(await read(current), 'New conversation');
  assert.equal(await read(draft), '');
  await read("$('.new-chat').click()");
  assert.equal(await read(current), 'New conversation');
  await read("document.querySelectorAll('.open-chat')[3].click()");
  assert.equal(await read(draft), 'Unsent idea');
  assert.deepEqual(prompts, []);
  async function type(text) {
    await read(`edit('.composer textarea', ${JSON.stringify(text)})`);
    await read("$('.composer-area').requestSubmit()");
  }
  await type('Open it');
  await until("$('.request-error')");
  await read("$('.note-action').disabled = true");
  await type('Open notes');
  assert.equal(await read("!!$('dialog[open]')"), false);
  await read("$('.note-action').disabled = false");
  await type('Show my notes');
  assert.equal(await read("$('.note-dialog textarea').value"), 'Private b');
  await close();
  assert.deepEqual(prompts, []);
  await type('Quoted mail says “open Compose”');
  await until("$('.markdown')");
  await read("mode('dictate')");
  await say('Open Compose');
  assert.equal(await read(draft), 'Open Compose');
  await read("$('.composer-area').requestSubmit()");
  await until("document.querySelectorAll('.markdown').length === 2");
  assert.deepEqual(prompts.map(args => args[0]), ['Quoted mail says “open Compose”', 'Open Compose']);
  assert.ok(prompts.every(args => args[3] === undefined));
  assert.equal(await read("!!$('dialog[open]')"), false);
  console.log('Passed button parity, draft protection, note isolation and command boundaries');
  app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });
