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

// Only plain text and display metadata reach the renderer. URLs stay outside the UI.
function webResult(value, request) {
  if (value?.kind !== 'web' || !Array.isArray(value.sources)) return null;
  const { status, sources } = value;
  if (!['results', 'empty', 'unavailable', 'unusable'].includes(status) ||
      sources.length > request.limit || (status === 'results') !== (sources.length > 0)) return null;
  const items = [];
  let previous = 0;
  for (const source of sources) {
    if (!source || typeof source.url !== 'string' || source.url.length > 4096) return null;
    const { rank, access, text } = source;
    const url = URL.parse(source.url);
    if (!url || url.protocol !== 'https:' || url.username || url.password || url.port ||
        (request.publisher && (url.hostname !== 'techcrunch.com' ||
          !/^\/\d{4}\/\d{2}\/\d{2}\/[a-z0-9-]+\/?$/.test(url.pathname))) ||
        !Number.isInteger(rank) || rank <= previous || rank > request.limit ||
        !['article', 'snippet', 'unavailable'].includes(access) ||
        typeof text !== 'string' || text.length > (access === 'article' ? 4000 : 600) ||
        (access === 'unavailable' ? text !== '' : !text.trim())) return null;
    previous = rank;
    items.push({ rank, host: url.hostname, access, text });
  }
  return { kind: 'web', status, sources: items };
}

module.exports = { parseWebCommand, webResult };
