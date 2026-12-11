const { readFileSync } = require('node:fs');
const { readN8nPort } = require('./n8n.cjs');
const { readResponse } = require('./prompt-bridge.cjs');

const uncertain = 'Delivery uncertain. Check Gmail Sent before composing again.';
const address = /^[a-z0-9!#$%&'*+/=?^_{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_{|}~-]+)*@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;

function prepare(input) {
  const { to, subject, body, reply } = input;
  const recipients = typeof to === 'string' ? to.split(',').map(s => s.trim()) : [];
  if (!recipients.length || recipients.length > 10 ||
      recipients.some(s => s.length > 254 || !address.test(s)) ||
      new Set(recipients.map(s => s.toLowerCase())).size !== recipients.length) {
    return { error: 'Enter 1 to 10 distinct email addresses, separated by commas. Resolve names or groups first.' };
  }
  if (typeof subject !== 'string' || subject.length > (reply ? 300 : 200) || (!reply && !subject.trim()) ||
      typeof body !== 'string' || !body.trim() || body.length > 10000 ||
      /[\x00-\x1f\x7f]/.test(subject) || /[\x00-\x08\x0b-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(subject + body)) {
    return { error: 'Check the subject and message for missing text, length or control characters.' };
  }
  if (reply && (typeof reply.threadId !== 'string' || !/^[a-f0-9]{1,32}$/i.test(reply.threadId) ||
      typeof reply.messageId !== 'string' || !/^<[^<>\s@]+@[^<>\s@]+>$/.test(reply.messageId) ||
      /[^\x21-\x7e]/.test(reply.messageId) || reply.messageId.length > 300)) {
    return { error: 'Missing or invalid reply information. Refresh the Gmail search.' };
  }

  // Fold encoded words without splitting UTF-8 characters.
  const words = [''];
  for (const char of subject) {
    if (Buffer.byteLength(words.at(-1) + char) > 42) words.push('');
    words[words.length - 1] += char;
  }
  const encoded = words.map(word => '=?UTF-8?B?' + Buffer.from(word).toString('base64') + '?=').join('\r\n ');
  const mime = [
    'To: ' + recipients.join(',\r\n '),
    'Subject: ' + (subject ? encoded : ''),
    ...(reply ? ['In-Reply-To: ' + reply.messageId, 'References: ' + reply.messageId] : []),
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    Buffer.from(body.replaceAll('\n', '\r\n')).toString('base64').match(/.{1,76}/g).join('\r\n'),
  ].join('\r\n');
  return {
    detail: 'To: ' + recipients.join(', ') + '\nSubject: ' + subject + '\n\n' + body,
    payload: { raw: Buffer.from(mime).toString('base64url'), threadId: reply?.threadId },
  };
}

function createGmailHandler(rendererUrl, confirm, { env = process.env, request = fetch } = {}) {
  const port = readN8nPort(env);
  let token;
  try {
    token = readFileSync(env.JARVIS_N8N_WEBHOOK_SECRET_FILE, 'utf8').trim();
  } catch {
    // Sending stays disabled without Header Auth.
  }
  const consumed = new Set();
  let busy = false;
  return async (event, input) => {
    if (!event.senderFrame || event.senderFrame !== event.sender.mainFrame ||
        event.senderFrame.url !== rendererUrl || typeof input?.id !== 'string' ||
        !/^[a-f0-9-]{36}$/i.test(input.id) || busy || consumed.has(input.id)) {
      return { status: 'Request blocked. Check Gmail Sent before composing again.' };
    }
    if (!port || !token || !/^[\x21-\x7e]{1,256}$/.test(token)) {
      return { error: 'Configure the n8n port and Jarvis webhook token, then restart Jarvis.' };
    }
    const preview = prepare(input);
    if (preview.error) return preview;
    consumed.add(input.id);
    busy = true;
    try {
      if (!await confirm(preview.detail, Boolean(input.reply))) return { error: 'Send canceled. Review again to send.' };
      const response = await request('http://127.0.0.1:' + port + '/webhook/jarvis-gmail-send', {
        method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(30000),
        headers: { 'Content-Type': 'application/json', 'X-Jarvis-Webhook-Token': token },
        body: JSON.stringify(preview.payload),
      });
      if ([401, 403].includes(response.status)) return { status: 'Check n8n Header Auth. Send unauthorized.' };
      if (response.ok) {
        const result = await readResponse(response.body);
        if (result?.status === 'sent' && typeof result.id === 'string' && result.id.trim()) {
          return { status: 'Sent. Gmail accepted the message.' };
        }
        if (result?.status === 'unauthorized') return { status: 'Send unauthorized. Reconnect Gmail send access in n8n.' };
        if (result?.status === 'rejected') return { status: 'Gmail rejected the message. Check the recipient and sending account.' };
      }
    } catch {
      // A broken connection can also mean a lost acknowledgment.
    } finally {
      busy = false;
    }
    return { status: uncertain };
  };
}

module.exports = { createGmailHandler, prepare };
