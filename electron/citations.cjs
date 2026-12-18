const { randomUUID } = require('node:crypto');
const { Resolver } = require('node:dns/promises');
const { target, publicAddresses } = require('../workflows/jarvis-articles/policy.cjs');

function resolveHost(host) {
  return new Resolver({ timeout: 3000, tries: 1 }).resolve4(host + '.');
}

function createCitations(contents, rendererUrl, { openExternal, resolve = resolveHost }) {
  let groups = new Map();
  const reset = () => { groups = new Map(); };
  contents.on('did-start-navigation', ({ isMainFrame, isSameDocument }) => {
    if (isMainFrame && !isSameDocument) reset();
  });
  contents.on('render-process-gone', reset);
  contents.once('destroyed', reset);

  function trusted(event) {
    return event.sender === contents && !contents.isDestroyed() &&
      event.senderFrame === contents.mainFrame && event.senderFrame?.url === rendererUrl;
  }

  return {
    begin(publisher) {
      // A reply from a previous document must never register on the new page.
      const current = groups;
      return output => {
        if (current !== groups || contents.isDestroyed()) return null;
        const resultId = randomUUID();
        const links = new Map();
        const sources = output.sources.map(({ url, ...source }) => {
          if (!output.segments.some(segment => segment.rank === source.rank)) return source;
          const citationId = randomUUID();
          links.set(citationId, { url, publisher });
          return { ...source, citationId };
        });
        groups.set(resultId, links);
        return { ...output, resultId, sources };
      };
    },
    release(event, resultId) {
      return trusted(event) && groups.delete(resultId);
    },
    async open(event, resultId, citationId) {
      if (!trusted(event)) return false;
      const link = groups.get(resultId)?.get(citationId);
      if (!link) return false;
      const url = target(link.url, link.publisher);
      if (!url) return false;
      try {
        const addresses = await resolve(url.hostname);
        if (!publicAddresses(addresses) || !trusted(event) ||
            groups.get(resultId)?.get(citationId) !== link) return false;
        await openExternal(url.href);
        return true;
      } catch {
        return false;
      }
    },
  };
}

module.exports = { createCitations };
