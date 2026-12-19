const { target } = require('../workflows/jarvis-articles/policy.cjs');
const { validSegments } = require('../workflows/jarvis-articles/summary.cjs');

function parseWebCommand(prompt) {
  let terms = prompt.slice(4).trim();
  let limit;
  let publisher;
  while (terms.startsWith('--')) {
    const flag = /^--(publisher|limit)\s+(\S+)(?:\s+|$)/.exec(terms);
    if (!flag) return null;
    const [, name, value] = flag;
    if (name === 'publisher') {
      if (publisher || value !== 'techcrunch') return null;
      publisher = value;
    } else {
      if (limit || !/^\d+$/.test(value) || Number(value) < 1) return null;
      limit = Math.min(5, Number(value));
    }
    terms = terms.slice(flag[0].length);
  }
  if (!terms || /(?:^|\s)--/.test(terms)) return null;
  return { terms, limit: limit ?? 5, ...(publisher && { publisher }) };
}

// This result stays in main until the window replaces URLs with scoped IDs.
function webResult(value, request) {
  if (value?.kind !== 'web' || !Array.isArray(value.sources)) return null;
  const { status, sources, segments } = value;
  if (status !== 'results') {
    if (!['empty', 'unavailable', 'unusable', 'summary-failed'].includes(status) || sources.length) return null;
    return { kind: 'web', status, sources: [] };
  }
  if (!sources.length || sources.length > request.limit) return null;
  const items = [];
  let previous = 0;
  for (const source of sources) {
    const url = target(source?.url, request.publisher);
    if (!url || source.text !== undefined) return null;
    const { rank, access } = source;
    if (!Number.isInteger(rank) || rank <= previous || rank > request.limit ||
        !['article', 'snippet', 'unavailable'].includes(access)) return null;
    previous = rank;
    items.push({ rank, host: url.hostname, access, url: url.href });
  }
  if (!validSegments(segments, items)) return null;
  return { kind: 'web', status, segments, sources: items };
}

module.exports = { parseWebCommand, webResult };
