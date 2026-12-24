const { readN8nPort } = require('./n8n.cjs');
const { readFileSync } = require('node:fs');
const { parseWebCommand, webResult } = require('./web-search.cjs');

const { parseNews } = require('../workflows/jarvis-articles/news.cjs');

const MAX_PROMPT_LENGTH = 10_000;
const MAX_RESPONSE_BYTES = 1024 * 1024;
const CONVERSATION_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function failure(code, message, retryable = false) {
  return { success: false, error: { code, message, retryable } };
}

async function readResponse(body) {
  if (!body) return null;
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const parts = [];
  let bytes = 0;
  for await (const chunk of body) {
    bytes += chunk.byteLength;
    if (bytes > MAX_RESPONSE_BYTES) return null;
    parts.push(decoder.decode(chunk, { stream: true }));
  }
  parts.push(decoder.decode());
  return JSON.parse(parts.join(''));
}

async function sendToN8n(url, body, timeoutMs, secret, web) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers = { 'Content-Type': 'application/json', Accept: 'application/json' };
    if (secret) headers['X-Jarvis-Webhook-Token'] = secret;
    const response = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      redirect: 'manual',
      signal: controller.signal,
    });
    if (response.status === 404) {
      return failure('WEBHOOK_NOT_FOUND', 'Activate the ' + url.split('/').pop() + ' workflow in n8n, then retry.', true);
    }
    if (response.status === 401 || response.status === 403) {
      return failure('WEBHOOK_AUTH_FAILED', 'Check the n8n Header Auth credential and the Jarvis webhook secret file.');
    }
    if (!response.ok) {
      return failure('WEBHOOK_HTTP_ERROR', `n8n returned HTTP ${response.status}. Check the webhook and workflow execution in n8n.`,
        response.status >= 500 || response.status === 429);
    }

    const result = await readResponse(response.body);
    if (web) {
      const validated = webResult(result, body);
      const output = validated?.status === 'results' ? web.bindLinks?.(validated) : validated;
      return output ? { success: true, data: { output } }
        : failure('INVALID_RESPONSE', 'The web search workflow returned an invalid response.');
    }
    const output = typeof result === 'string' ? result : result?.output;
    if (typeof output === 'string' && output.trim()) {
      return { success: true, data: { output } };
    }
    return failure('INVALID_RESPONSE', 'Configure the n8n webhook to return a non-empty JSON string or an object with a non-empty output string.');
  } catch (error) {
    if (controller.signal.aborted) {
      return failure('WEBHOOK_TIMEOUT', 'n8n took too long to respond. Check the workflow execution before retrying.', true);
    }
    if (error instanceof SyntaxError || error.code === 'ERR_ENCODING_INVALID_ENCODED_DATA') {
      return failure('INVALID_RESPONSE', 'Configure the n8n webhook to return valid UTF-8 JSON.');
    }
    return failure('N8N_UNAVAILABLE', 'Could not complete the request to local n8n. Check that n8n is running and try again.', true);
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

function createPromptHandler(rendererUrl, { env = process.env, timeoutMs = 120_000, citations } = {}) {
  const port = readN8nPort(env);
  const url = `http://127.0.0.1:${port}/webhook/jarvis-prompt`;
  const secretFile = env.JARVIS_N8N_WEBHOOK_SECRET_FILE;
  let secret;
  if (secretFile) {
    try {
      secret = readFileSync(secretFile, 'utf8').trim();
    } catch {
      secret = '';
    }
  }
  return (event, input, conversationId, recentHistory, backgroundNote) => {
    const frame = event.senderFrame;
    if (!frame || frame.parent !== null || frame.url !== rendererUrl) {
      return failure('UNTRUSTED_SENDER', 'This window cannot send prompts.');
    }
    const prompt = typeof input === 'string' ? input.trim() : '';
    if (!prompt || prompt.length > MAX_PROMPT_LENGTH) {
      return failure('INVALID_PROMPT', `Enter a prompt between 1 and ${MAX_PROMPT_LENGTH} characters.`);
    }
    if (conversationId !== undefined && (typeof conversationId !== 'string'
      || conversationId.length !== 36 || !CONVERSATION_ID_PATTERN.test(conversationId))) {
      return failure('INVALID_CONVERSATION_ID', 'Open a new conversation and try again.');
    }
    if (recentHistory !== undefined && (!Array.isArray(recentHistory) || recentHistory.length > 10
      || recentHistory.length % 2 !== 0 || recentHistory.some((message, index) =>
        message?.role !== (index % 2 === 0 ? 'user' : 'assistant')
        || typeof message.content !== 'string' || message.content.length > 1200))) {
      return failure('INVALID_CHAT_HISTORY', 'Open a new conversation and try again.');
    }
    if (port === null) {
      return failure('INVALID_N8N_PORT', 'Set JARVIS_N8N_PORT to a port from 1 to 65535 and restart Jarvis.');
    }
    if (secretFile && !/^[\x21-\x7e]{1,256}$/.test(secret)) {
      return failure('INVALID_WEBHOOK_SECRET', 'Set the Jarvis webhook secret file to a valid token and restart Jarvis.');
    }
    if (/^\/(web|news)(?:\s|$)/i.test(prompt)) {
      const news = /^\/news/i.test(prompt);
      const request = news ? parseNews(prompt) : parseWebCommand(prompt);
      if (news && !request) return failure('INVALID_NEWS', 'I couldn’t read the publisher or time range. Try “What did TechCrunch report on AI in the last three days?” or /news telegraph today. The limit is 7 days.');
      if (!request) return failure('INVALID_WEB_SEARCH',
        'Use /web [--publisher techcrunch] [--limit N] search terms. Enter a positive whole number for N.');
      if (!secret) return failure('INVALID_WEBHOOK_SECRET', 'Configure the Jarvis webhook token for web search.');
      return sendToN8n(url.replace('jarvis-prompt', 'jarvis-web'), request, timeoutMs, secret,
        { bindLinks: citations?.begin(request.publisher) });
    }
    const body = { prompt, timestamp: new Date().toISOString() };
    if (/^\/gmail(?:\s|$)/i.test(prompt)) {
      if (!secret) return failure('INVALID_WEBHOOK_SECRET', 'Configure the Jarvis webhook token for Gmail.');
      if (prompt.length === 6) return failure('INVALID_PROMPT', 'Enter a Gmail query after /gmail.');
      return sendToN8n(url.replace('jarvis-prompt', 'jarvis-gmail'), body, timeoutMs, secret);
    }
    // Tool commands must never inherit an attached note or chat transcript.
    if (prompt.startsWith('/')) {
      backgroundNote = undefined;
      recentHistory = [];
    }
    if (backgroundNote !== undefined && (!conversationId || !recentHistory
      || typeof backgroundNote !== 'string' || backgroundNote.length > 2000
      || !backgroundNote.trim() || backgroundNote.trim().split(/\s+/).length > 150)) {
      return failure('INVALID_NOTE', 'Detach the note and try again.');
    }
    const context = recentHistory?.map(({ role, content }) => ({ role, content }));
    return sendToN8n(url, { ...body, conversationId, recentHistory: context, backgroundNote }, timeoutMs, secret);
  };
}

module.exports = { createPromptHandler, readResponse };
