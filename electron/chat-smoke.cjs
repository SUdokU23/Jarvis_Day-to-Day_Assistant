const assert = require('node:assert/strict');
const { once } = require('node:events');
const http = require('node:http');
const { mkdtemp, rm, writeFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { createPromptHandler } = require('./prompt-bridge.cjs');

async function createChatSmokeFixture({ restore = false } = {}) {
  const folder = await mkdtemp(join(tmpdir(), 'jarvis-chat-smoke-'));
  const tokenFile = join(folder, 'token');
  await writeFile(tokenFile, 'local-smoke');
  const requests = [];
  const searches = [];
  const mail = [];
  const opened = [];
  const reply = Promise.withResolvers();
  const failure = Promise.withResolvers();
  const server = http.createServer(async (request, response) => {
    if (request.url === '/webhook/jarvis-gmail' && request.headers['x-jarvis-webhook-token'] === 'local-smoke') {
      let raw = '';
      for await (const chunk of request) raw += chunk;
      mail.push(JSON.parse(raw));
      const message = { from: 'fixture', date: '', subject: 'private-mail', snippet: '', body: 'private-body' };
      response.end(JSON.stringify({ output: JSON.stringify({ status: 'Found one', threads: [[message]] }) }));
      return;
    }
    if (request.url === '/webhook/jarvis-web' && request.headers['x-jarvis-webhook-token'] === 'local-smoke') {
      let raw = '';
      for await (const chunk of request) raw += chunk;
      searches.push(JSON.parse(raw));
      response.end(JSON.stringify({ kind: 'web', status: 'results', sources: [{
        rank: 1, url: 'https://techcrunch.com/2026/12/18/sample', access: 'snippet',
      }], segments: [{ rank: 1, text: 'A private-evidence summary.' }] }));
      return;
    }
    if (request.method !== 'POST' || request.url !== '/webhook/jarvis-prompt') {
      response.writeHead(404).end();
      return;
    }
    try {
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      requests.push(JSON.parse(Buffer.concat(chunks)));
    } catch {
      response.writeHead(400).end();
      return;
    }
    if (!restore && requests.length === 1) return; // Let the client deadline expire.
    if (!restore && requests.length === 2) await reply.promise;
    if (!restore && requests.length === 4) {
      await failure.promise;
      response.writeHead(500).end();
      return;
    }
    response.setHeader('Content-Type', 'application/json');
    response.end(JSON.stringify({ output: 'Jarvis smoke fixture reply' }));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return {
    citationOptions: {
      resolve: async () => ['93.184.216.34'],
      openExternal: async url => { opened.push(url); },
    },
    handler: (rendererUrl, citations) => createPromptHandler(rendererUrl, {
      citations,
      env: { JARVIS_N8N_PORT: String(server.address().port), JARVIS_N8N_WEBHOOK_SECRET_FILE: tokenFile },
      timeoutMs: 1500,
    }),
    async checkRestored(contents) {
      const activeId = await contents.executeJavaScript(
        "JSON.parse(localStorage.getItem('jarvis.chat-history.v1')).activeId");
      const exchange = (prompt) => [
        { role: 'user', content: prompt.slice(0, 1200) },
        { role: 'assistant', content: 'Jarvis smoke fixture reply' },
      ];
      const history = [...exchange('Jarvis smoke fixture prompt'), ...exchange('Jarvis smoke fixture prompt')];
      async function submit(prompt, count) {
        await contents.executeJavaScript(`(async () => {
          const deadline = Date.now() + 5000;
          async function waitFor(predicate) {
            while (!predicate()) {
              if (Date.now() >= deadline) throw new Error('Restart follow-up timed out');
              await new Promise(resolve => setTimeout(resolve, 30));
            }
          }
          await waitFor(() => document.querySelectorAll('.message.assistant').length === ${count});
          const input = document.querySelector('textarea');
          Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(input, ${JSON.stringify(prompt)});
          input.dispatchEvent(new Event('input', { bubbles: true }));
          await waitFor(() => !document.querySelector('.send-button').disabled);
          input.form.requestSubmit();
          await waitFor(() => document.querySelectorAll('.message.assistant').length === ${count + 1});
        })()`);
        assert.equal(requests.at(-1).prompt, prompt);
      }
      for (let turn = 0; turn < 6; turn++) {
        const prompt = turn === 1 ? 'x'.repeat(1201) : turn === 5 ? 'I prefer tea.' : 'Follow-up ' + turn;
        await submit(prompt, turn + 2);
        assert.equal(requests.at(-1).conversationId, activeId);
        assert.deepEqual(requests.at(-1).recentHistory, history.slice(-10));
        history.push(...exchange(prompt));
      }
      await contents.executeJavaScript("document.querySelector('aside .new-chat').click()");
      await submit('Fresh chat', 0);
      assert.notEqual(requests.at(-1).conversationId, activeId);
      assert.deepEqual(requests.at(-1).recentHistory, []);
      assert.equal(requests.length, 7);
      assert.equal(requests.at(-1).backgroundNote, undefined);
      await contents.executeJavaScript(`(async () => {
        const picker = document.querySelector('.note-picker');
        picker.querySelector('button').click();
        const select = picker.querySelector('select');
        select.value = ${JSON.stringify(activeId)};
        select.dispatchEvent(new Event('change', { bubbles: true }));
        await new Promise(requestAnimationFrame);
        if (picker.querySelector('.note-preview')?.textContent !== 'Preference: tea') {
          throw new Error('Expected only the selected note in the preview');
        }
        picker.querySelector('footer button:last-child').click();
      })()`);
      await submit('Recall preference', 1);
      assert.equal(requests.at(-1).backgroundNote, 'Preference: tea');
      assert.deepEqual(requests.at(-1).recentHistory, exchange('Fresh chat'));
      await contents.executeJavaScript("document.querySelector('.note-picker > button:nth-child(2)').click()");
      await submit('After detach', 2);
      assert.equal(requests.at(-1).backgroundNote, undefined);
      await contents.executeJavaScript(`(async () => {
        const saved = () => JSON.parse(localStorage.getItem('jarvis.chat-history.v1'));
        const original = saved();
        const dialog = document.querySelector('.delete-dialog');
        async function remove(index, confirm) {
          document.querySelectorAll('.delete-chat')[index].click();
          await new Promise(requestAnimationFrame);
          if (!dialog.open || document.activeElement !== dialog.querySelector('button')) {
            throw new Error('Deletion must default to Cancel');
          }
          const closed = new Promise(resolve => dialog.addEventListener('close', resolve, { once: true }));
          dialog.querySelector(confirm ? '.confirm-delete' : 'button').click();
          await closed;
          await new Promise(requestAnimationFrame);
        }
        await remove(0, false);
        if (JSON.stringify(saved()) !== JSON.stringify(original)) throw new Error('Cancel changed history');
        await remove(1, true);
        if (saved().activeId !== original.activeId || saved().conversations.length !== 2
          || saved().conversations.some(chat => chat.id === original.conversations[1].id)) {
          throw new Error('Deleting an inactive chat changed the wrong conversation');
        }
        await remove(0, true);
        if (saved().activeId !== original.conversations[2].id || saved().conversations.length !== 1) {
          throw new Error('Did not switch to the remaining chat');
        }
        await remove(0, true);
        const fresh = saved();
        if (fresh.conversations.length !== 1 || fresh.conversations[0].messages.length
          || original.conversations.some(chat => chat.id === fresh.activeId)
          || fresh.activeId !== fresh.conversations[0].id) throw new Error('Expected one fresh chat');
      })()`);
    },
    async check(contents) {
      const runInComposer = (body) => contents.executeJavaScript(`(async () => {
        async function waitFor(predicate, description) {
          const deadline = Date.now() + 5000;
          while (!predicate()) {
            if (Date.now() >= deadline) throw new Error(description);
            await new Promise(resolve => setTimeout(resolve, 30));
          }
        }
        const input = document.querySelector('textarea');
        const prompt = 'Jarvis smoke fixture prompt';
        const replyText = 'Jarvis smoke fixture reply';
        const thinking = () => document.querySelector('[role=status] .pending');
        const animation = () => getComputedStyle(thinking().querySelector('svg')).animationName;
        const composer = input.closest('.composer');
        const geometry = () => JSON.stringify([composer.getBoundingClientRect(), getComputedStyle(composer).borderRadius]);
        const fill = () => {
          Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(input, prompt);
          input.dispatchEvent(new Event('input', { bubbles: true }));
        };
        ${body}
      })()`);
      const { idleGeometry, inputPoint } = await runInComposer(`
        document.querySelector('.history').focus();
        const { x, y } = input.getBoundingClientRect();
        return { idleGeometry: geometry(), inputPoint: { x: Math.ceil(x) + 10, y: Math.ceil(y) + 10 } };
      `);
      const checkFocus = (method) => runInComposer(`
        await waitFor(() => document.activeElement === input, '${method} did not focus the composer');
        if (geometry() !== ${JSON.stringify(idleGeometry)} || getComputedStyle(composer).outlineWidth !== '2px') {
          throw new Error('${method} focus changed composer geometry or lost its outline');
        }
      `);
      function tab() {
        contents.sendInputEvent({ type: 'keyDown', keyCode: 'Tab' });
        contents.sendInputEvent({ type: 'keyUp', keyCode: 'Tab' });
      }
      tab();
      await runInComposer(`await waitFor(() => document.activeElement === document.querySelector('.note-picker > button'),
        'Tab did not focus the note picker')`);
      tab();
      await runInComposer(`await waitFor(() => document.activeElement === document.querySelector('.voice-controls select'),
        'Tab did not focus voice mode')`);
      tab();
      await runInComposer(`await waitFor(() => document.activeElement === document.querySelector('.speech-toggle'),
        'Tab did not focus spoken replies')`);
      tab();
      await checkFocus('Tab');
      await runInComposer("document.querySelector('.history').focus()");
      contents.sendInputEvent({ type: 'mouseDown', button: 'left', clickCount: 1, ...inputPoint });
      contents.sendInputEvent({ type: 'mouseUp', button: 'left', clickCount: 1, ...inputPoint });
      await checkFocus('Click');
      const setMotion = (value) => contents.debugger.sendCommand('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-reduced-motion', value }],
      });
      contents.debugger.attach();
      try {
        await setMotion('no-preference');
        await runInComposer(`
          fill();
          await waitFor(() => !document.querySelector('.send-button').disabled, 'Composer did not accept the prompt');
          input.form.requestSubmit();
          input.form.requestSubmit();
          await waitFor(thinking, 'Submitting did not show a thinking status');
          if (animation() === 'none') throw new Error('Thinking status did not animate');
          await waitFor(() => document.querySelector('[role=alert]')?.textContent.includes('took too long')
            && !thinking(), 'Timeout did not clear loading or show an error');
          if (input.value !== prompt) throw new Error('Timeout lost the draft');
        `);
        await setMotion('reduce');
        await runInComposer(`
          input.form.requestSubmit();
          await waitFor(thinking, 'Retry did not enter loading state');
          if (animation() !== 'none') throw new Error('Thinking status ignored reduced motion');
          const origin = document.querySelector('.conversation-list [aria-current=true]');
          if (!origin.nextElementSibling.disabled) throw new Error('Pending conversation can be deleted');
          document.querySelector('.new-chat').click();
          await waitFor(() => input.value === '' && !thinking(), 'New conversation inherited the pending state');
          const other = document.querySelector('.conversation-list [aria-current=true]');
          origin.click();
          await waitFor(thinking, 'Originating conversation lost its pending state');
          other.click();
          await waitFor(() => !thinking(), 'Thinking status appeared in the wrong conversation');
        `);
      } finally {
        contents.debugger.detach();
      }
      reply.resolve();
      await runInComposer(`
        const findOrigin = () => [...document.querySelectorAll('.open-chat')]
          .find(button => button.textContent.trim() === prompt);
        await waitFor(findOrigin, 'Originating conversation did not receive its reply');
        const origin = findOrigin();
        if (document.querySelector('main').textContent.includes(replyText)) throw new Error('Reply appeared in the wrong conversation');
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(input, prompt);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        await waitFor(() => !document.querySelector('.send-button').disabled, 'New conversation did not accept the prompt');
        input.form.requestSubmit();
        await waitFor(() => document.querySelector('main').textContent.includes(replyText)
          && !document.querySelector('.pending'), 'New conversation did not receive its reply');
        origin.click();
        await waitFor(() => document.querySelector('main').textContent.includes(replyText)
          && !document.querySelector('.pending'), 'Retry reply did not render');
        if (input.value || document.querySelector('[role=alert]')) throw new Error('Retry did not clear the composer');
        fill();
        await waitFor(() => !document.querySelector('.send-button').disabled, 'Composer did not accept another prompt');
        input.form.requestSubmit();
        await waitFor(thinking, 'Third request did not show a thinking status');
      `);
      failure.resolve();
      await runInComposer(`
        await waitFor(() => document.querySelector('[role=alert]')?.textContent.includes('HTTP 500')
          && !thinking(), 'HTTP error did not clear the thinking status or show an error');
      `);
      assert.equal(requests.length, 4);
      assert.match(requests[0].conversationId, /^[0-9a-f-]{36}$/);
      assert.equal(requests[0].conversationId, requests[1].conversationId);
      assert.match(requests[2].conversationId, /^[0-9a-f-]{36}$/);
      assert.notEqual(requests[0].conversationId, requests[2].conversationId);
      assert.deepEqual(requests[2].recentHistory, []);
      assert.equal(requests[3].conversationId, requests[0].conversationId);
      assert.deepEqual(requests[3].recentHistory.map(({ role }) => role), ['user', 'assistant']);

      await runInComposer(`
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(input,
          '/web --limit 2 --publisher techcrunch private-query');
        input.dispatchEvent(new Event('input', { bubbles: true }));
        await waitFor(() => input.value.includes('private-query'), 'Web draft missing');
        await new Promise(requestAnimationFrame);
        input.form.requestSubmit();
        const web = () => document.querySelector('[aria-label="Web search results"]');
        await waitFor(() => web()?.textContent.includes('private-evidence'), 'Search did not render');
        if (web().querySelector('img, a') || !web().textContent.includes('Snippet only') ||
            /private-query|private-evidence/.test(localStorage.getItem('jarvis.chat-history.v1'))) {
          throw new Error('Unsafe or persisted web exchange');
        }
        if (await window.jarvis.openCitation('forged', 'https://example.org/')) throw new Error('Forged link opened');
        web().querySelector('.citation').click();
      `);
      const deadline = Date.now() + 3000;
      while (!opened.length && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 30));
      assert.deepEqual(opened, ['https://techcrunch.com/2026/12/18/sample']);
      assert.deepEqual(searches, [{ terms: 'private-query', limit: 2, publisher: 'techcrunch' }]);
      const loaded = once(contents, 'did-finish-load');
      contents.reload();
      await loaded;
      await runInComposer(`
        await waitFor(() => document.querySelectorAll('.open-chat').length === 2
          && document.querySelector('.message.assistant')?.textContent.includes(replyText),
          'Saved chats and active transcript did not restore after reload');
        fill();
        await waitFor(() => !document.querySelector('.send-button').disabled, 'Restored chat did not accept the prompt');
        input.form.requestSubmit();
        await waitFor(() => document.querySelectorAll('.message.assistant').length === 2,
          'Restored chat did not receive a follow-up reply');
      `);
      assert.equal(requests[4].conversationId, requests[0].conversationId);
      assert.deepEqual(requests[4].recentHistory, requests[3].recentHistory);
      await runInComposer(`
        const origin = document.querySelector('.open-chat[aria-current=true]');
        document.querySelector('aside .new-chat').click();
        await waitFor(() => !document.querySelector('.message'), 'New chat inherited prior messages');
        async function send(command) {
          const count = document.querySelectorAll('.message.assistant').length;
          Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(input, command);
          input.dispatchEvent(new Event('input', { bubbles: true }));
          await waitFor(() => !document.querySelector('.send-button').disabled, 'Command not ready');
          if (Boolean(document.querySelector('#web-privacy')) !== command.startsWith('/web')) {
            throw new Error('Search privacy notice did not match the command');
          }
          input.form.requestSubmit();
          await waitFor(() => document.querySelectorAll('.message.assistant').length === count + 1,
            'Missing session-only response');
        }
        await send('/web first-private-query');
        const temporary = document.querySelector('.open-chat[aria-current=true]');
        if (temporary.textContent.trim() !== 'Web search') throw new Error('Search terms exposed in title');
        await send('/gmail private-mail');
        await send('/web --limit 1 second-private-query');
        await send('/gmail open 1');
        if (!document.querySelector('.message.assistant:last-of-type details[open]')?.textContent.includes('private-body')) {
          throw new Error('Web search disrupted Gmail result selection');
        }
        const saved = localStorage.getItem('jarvis.chat-history.v1');
        if (['private-', '/gmail', '/web'].some(marker => saved.includes(marker))) {
          throw new Error('Private exchange persisted');
        }
        origin.click();
        await waitFor(() => origin.getAttribute('aria-current') === 'true', 'Chat switch failed');
        if (document.querySelector('.history').textContent.includes('private-')) throw new Error('Cross-chat disclosure');
        temporary.nextElementSibling.click();
        await waitFor(() => document.querySelector('.delete-dialog').open, 'Missing delete dialog');
        document.querySelector('.confirm-delete').click();
        await waitFor(() => !temporary.isConnected, 'Temporary chat was not deleted');
      `);
      assert.equal(mail.length, 1);
      assert.equal(mail[0].prompt, '/gmail private-mail');
      assert.deepEqual(searches.slice(1), [
        { terms: 'first-private-query', limit: 5 }, { terms: 'second-private-query', limit: 1 },
      ]);
      assert.equal(requests.length, 5);
      for (const { prompt, timestamp } of requests) {
        assert.equal(prompt, 'Jarvis smoke fixture prompt');
        assert.equal(new Date(timestamp).toISOString(), timestamp);
      }
    },
    async close() {
      reply.resolve();
      failure.resolve();
      await new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections();
      });
      await rm(folder, { recursive: true, force: true });
    },
  };
}

module.exports = { createChatSmokeFixture };
