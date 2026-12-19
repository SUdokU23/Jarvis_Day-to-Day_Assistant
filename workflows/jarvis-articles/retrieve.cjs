const { Resolver } = require('node:dns/promises');
const { target, publicAddresses } = require('./policy.cjs');
const https = require('node:https');
const { extract } = require('./text.cjs');

const MAX_BYTES = 1024 * 1024;

function select({ results, publisher, limit = 5 }) {
  if (!Array.isArray(results) || !Number.isSafeInteger(limit) || limit < 1 ||
      (publisher !== undefined && publisher !== 'techcrunch')) throw new TypeError('Invalid article request');
  const seen = new Set();
  const selected = [];
  for (const [index, result] of results.slice(0, Math.min(5, limit)).entries()) {
    const url = target(result?.url, publisher);
    if (!url || seen.has(url.href)) continue;
    seen.add(url.href);
    const snippet = typeof result.content === 'string' ? result.content.slice(0, 600).trim() : '';
    selected.push({ rank: index + 1, url: url.href, snippet });
  }
  return selected;
}

function request(url, address, signal, send, headers = { Accept: 'text/html, text/plain' }) {
  return new Promise((resolve, reject) => {
    // Connect directly to the vetted address. TLS and HTTP still use the original hostname.
    const req = send({
      hostname: address, servername: url.hostname, path: url.pathname + url.search,
      headers: { Host: url.hostname, ...headers, 'Accept-Encoding': 'identity' },
      agent: false, rejectUnauthorized: true,
    }, resolve);
    // Explicit destruction avoids Node's AbortError mutating a frozen Error prototype in n8n.
    const stop = () => req.destroy(new Error('Deadline exceeded'));
    signal.addEventListener('abort', stop, { once: true });
    req.once('close', () => signal.removeEventListener('abort', stop));
    req.on('error', reject);
    req.on('upgrade', (_response, socket) => {
      socket.destroy();
      reject(new Error('Unsupported protocol switch'));
    });
  });
}

async function readDocument(response, types, parse) {
  const headers = response.headers;
  const type = headers['content-type']?.split(';')[0].trim().toLowerCase();
  if (response.statusCode !== 200) return { reason: 'http', statusCode: response.statusCode };
  if (!types.includes(type) ||
      (headers['content-encoding'] && headers['content-encoding'] !== 'identity') ||
      headers['content-disposition']?.toLowerCase().includes('attachment')) return { reason: 'unsupported' };
  if (Number(headers['content-length']) > MAX_BYTES) return { reason: 'size' };
  const chunks = [];
  let bytes = 0;
  const complete = await new Promise((resolve, reject) => {
    response.on('error', reject);
    response.on('data', chunk => {
      bytes += chunk.length;
      if (bytes > MAX_BYTES) {
        response.destroy();
        resolve(false);
      } else {
        chunks.push(chunk);
      }
    });
    response.once('end', () => resolve(true));
    response.once('close', () => reject(new Error('Incomplete response')));
  });
  if (!complete) return { reason: 'size' };
  try {
    const source = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
    const text = parse(source, type);
    if (text) return { text };
  } catch {
    // Invalid UTF-8 and documents beyond parser limits cannot serve as article evidence.
  }
  return { reason: 'unreadable' };
}

async function download(item, publisher, dns, send, signal) {
  let url = new URL(item.url);
  const visited = new Set();
  for (;;) {
    signal.throwIfAborted();
    if (visited.has(url.href) || visited.size >= 4) return { reason: 'redirect' };
    visited.add(url.href);
    const addresses = await dns.resolve4(url.hostname + '.');
    signal.throwIfAborted();
    if (!publicAddresses(addresses)) {
      return { reason: 'address' };
    }
    const response = await request(url, addresses[0], signal, send);
    try {
      if (![301, 302, 303, 307, 308].includes(response.statusCode)) {
        const result = await readDocument(response, ['text/html', 'text/plain'], extract);
        return result.text ? { ...result, url: url.href } : result;
      }
      url = target(response.headers.location, publisher, url);
      if (!url) return { reason: 'redirect' };
    } finally {
      response.destroy();
    }
  }
}

function createRetriever({ resolver = () => new Resolver(), send = https.get, budgetMs = 20_000 } = {}) {
  return async function retrieve(input) {
    const publisher = input.publisher;
    const items = select({ results: input.results, publisher, limit: input.limit });
    const dns = resolver();
    const controller = new AbortController();
    const { signal } = controller;
    const timer = setTimeout(() => {
      controller.abort();
      dns.cancel();
    }, budgetMs);
    const output = [];
    let next = 0;
    async function worker() {
      while (next < items.length) {
        const index = next++;
        const item = items[index];
        let result;
        try {
          result = await download(item, publisher, dns, send, signal);
        } catch {
          result = { reason: 'network' };
        }
        if (signal.aborted) result = { reason: 'timeout' };
        output[index] = result.text
          ? { rank: item.rank, access: 'article', ...result }
          : { rank: item.rank, url: item.url, access: item.snippet ? 'snippet' : 'unavailable',
              ...result, text: item.snippet };
      }
    }
    try {
      await Promise.all([worker(), worker()]);
      return output;
    } finally {
      clearTimeout(timer);
    }
  };
}

const feedTypes = ['application/rss+xml', 'application/xml', 'text/xml'];

// Fixed publisher endpoints only. No redirects, cookies, credentials or user search terms.
async function readFeed(url, parse, { dns = new Resolver(), send = https.get, budgetMs = 5000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort();
    dns.cancel();
  }, budgetMs);
  let response;
  try {
    const addresses = await dns.resolve4(url.hostname + '.');
    if (!publicAddresses(addresses) || controller.signal.aborted) return null;
    response = await request(url, addresses[0], controller.signal, send, {
      Accept: feedTypes.join(', '), 'User-Agent': 'Jarvis/0.1 (RSS reader)',
    });
    const result = await readDocument(response, feedTypes, parse);
    return result.text ?? null;
  } catch {
    // A feed outage must not discard eligible search results.
    return null;
  } finally {
    clearTimeout(timer);
    response?.destroy();
  }
}

module.exports = { createRetriever, readFeed };
