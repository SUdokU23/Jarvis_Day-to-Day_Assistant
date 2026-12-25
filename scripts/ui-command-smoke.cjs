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
    if (args[0].startsWith('/news ')) {
      const ranks = [1, 2, 3, 4, 5];
      const extra = args[0].includes('AI') ? ' detail'.repeat(16) : '';
      return { success: true, data: { output: {
        kind: 'web', status: 'results', coverage: { publisher: 'TechCrunch', start: 0, end: 100 },
        sources: ranks.map(rank => ({ rank, title: 'Headline ' + rank + extra, published: 100 - rank })),
        segments: ranks.map(rank => ({ rank, text: 'Summary ' + rank + ' ' + 'detail '.repeat(15) + 'ends.' })),
      } } };
    }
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
  async function say(text, during, confident = true) {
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
  for (const [selector, phrase, dialog] of [
    ['.note-action', 'Open my notes.', '.note-dialog'],
    ['header .mail-action:not(.note-action)', 'Open Compose', '.mail-dialog'],
  ]) {
    await read(`$('${selector}').click()`);
    const snapshot = "$('dialog[open]').innerText + $('dialog[open] textarea').value";
    const expected = await read(snapshot);
    await close();
    await say(phrase);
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
  await say('Start a new chat');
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
  // Capture speech locally without using speakers, a model or the network.
  await read(`
    window.AudioContext = undefined;
    window.spoken = [];
    window.confirm = () => true;
    speechSynthesis.getVoices = () => [{ localService: true, lang: 'en-GB' }];
    window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
    speechSynthesis.speak = utterance => {
      spoken.push(utterance.text);
      window.finishSpeech = () => utterance.onend();
    };
    $('.speech-toggle').click();
    mode('command');
  `);
  await type('/news techcrunch');
  await until("$('[aria-label=\"Publisher news\"]')");
  assert.equal(await read('spoken.length'), 0);
  await read("[...document.querySelectorAll('button')].find(b => b.textContent === 'Replay reply').click()");
  await until('spoken.length === 1');
  assert.match(await read('spoken[0]'), /TechCrunch.*Headline 5/);
  await say('What did TechCrunch report today?');
  await until('spoken.length === 2');
  assert.equal(await read('spoken[1]'), await read('spoken[0]'));
  await read("edit('.composer textarea', 'Keep this draft')");
  await say('Tell me more about the third story.');
  assert.match(await read('spoken[2]'), /^Headline 3\. Summary 3/);
  await say('Read all five.');
  assert.match(await read('spoken[3]'), /Summary 1.*Summary 5/);
  await say('Read the headlines only.');
  assert.match(await read('spoken[4]'), /^first, Headline 1.*Headline 5/i);
  await say('Stop.');
  assert.equal(await read(draft), 'Keep this draft');
  assert.equal(await read("!!$('.speech-stop')"), false);
  await say('What did TechCrunch report on AI in the last 3 days?');
  await until('spoken.length === 6');
  assert.match(await read('spoken[5]'), /Headline 3/);
  await read('finishSpeech()');
  assert.match(await read('spoken[6]'), /two more stories, sir. Shall I continue/);
  await say('Yes, please');
  assert.match(await read('spoken[7]'), /^fourth, Headline 4.*fifth, Headline 5/);
  await read("[...document.querySelectorAll('button')].find(b => b.textContent === 'Replay reply').click()");
  await read('finishSpeech()');
  await read('finishSpeech()');
  await say('Yes, please.', null, false);
  assert.equal(await read('spoken[10]'), await read('spoken[7]'));
  assert.equal(await read(draft), 'Keep this draft');
  assert.equal(prompts.length, 5);
  await read("$('.new-chat').click()");
  await type('Read all five');
  await until("$('.request-error')");
  assert.equal(await read('spoken.length'), 11);
  assert.equal(prompts.length, 5);
  console.log('Passed button parity, draft protection, note isolation and command boundaries');
  app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });
