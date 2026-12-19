// Launched by web-privacy-smoke with an isolated profile and fixture search service.
const { app, BrowserWindow, ipcMain } = require('electron');
const { resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const { createPromptHandler } = require('../electron/prompt-bridge.cjs');
const { createCitations } = require('../electron/citations.cjs');

const [, , profile, port, token] = process.argv;
app.setPath('userData', profile);
app.whenReady().then(async () => {
  const renderer = pathToFileURL(resolve('dist/index.html')).href;
  const win = new BrowserWindow({ show: false, webPreferences: {
    preload: resolve('electron/preload.cjs'), backgroundThrottling: false,
  } });
  const citations = createCitations(win.webContents, renderer, { openExternal: () => {} });
  ipcMain.handle('service-status:get', () => ({ revision: 1, services: [] }));
  ipcMain.handle('send-prompt', createPromptHandler(renderer, {
    env: { JARVIS_N8N_PORT: port, JARVIS_N8N_WEBHOOK_SECRET_FILE: token }, citations,
  }));
  await win.loadURL(renderer);
  await win.webContents.executeJavaScript(`(async () => {
    const wait = () => new Promise(resolve => setTimeout(resolve, 50));
    const deadline = Date.now() + 120000;
    const input = document.querySelector('textarea');
    window.confirm = message => message.includes('Tavily');
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(input,
      'What did The Telegraph report on AI today?');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await wait();
    input.form.requestSubmit();
    while (Date.now() < deadline) {
      const result = document.querySelector('[aria-label="Publisher news"]');
      if (result?.querySelector('button')?.textContent.includes('AI laboratory opens') &&
          result.textContent.includes('Partial coverage') && /local researchers|two floors/.test(result.textContent)) return;
      if (result || document.querySelector('[role=alert]')) throw Error(result?.textContent || document.querySelector('[role=alert]').textContent);
      await wait();
    }
    throw Error('News timed out');
  })()`);
  console.log('NEWS PASS');
  app.quit();
}).catch(error => {
  console.error(error.message);
  app.exit(1);
});
