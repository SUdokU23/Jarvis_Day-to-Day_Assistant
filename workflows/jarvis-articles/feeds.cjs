const { Parser } = require('htmlparser2');
const { readFeed } = require('./retrieve.cjs');

const feeds = {
  telegraph: 'https://www.telegraph.co.uk/rss.xml',
  techcrunch: 'https://techcrunch.com/feed/',
};

// Keep pubDate verbatim so the same explicit time-zone checks apply to both sources.
function parseRss(xml) {
  const items = [];
  let depth = 0;
  let item;
  let field;
  let rss = false;
  const parser = new Parser({
    onopentag(name) {
      if (++depth > 64) throw new Error('RSS nesting limit');
      if (depth === 1) rss = name === 'rss';
      if (depth === 3 && name === 'item' && items.length < 150) item = {};
      if (item && depth === 4 && ['title', 'link', 'pubDate', 'description'].includes(name)) {
        field = name;
        item[field] = '';
      }
    },
    ontext(text) {
      if (field && item[field].length < 4096) item[field] += text.slice(0, 4096);
    },
    onclosetag(name) {
      if (depth === 4) field = undefined;
      if (depth === 3 && name === 'item' && item) {
        const description = item.description?.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
        if (description && !/(?:\.\.\.|…)$/.test(description)) {
          items.push({ title: item.title, url: item.link?.trim(), published_date: item.pubDate?.trim(),
            content: /[.!?]$/.test(description) ? description : description + '.' });
        }
        item = undefined;
      }
      depth--;
    },
  }, { xmlMode: true });
  parser.end(xml);
  return rss ? items : null;
}

function publisherFeed(publisher, transport) {
  if (!Object.hasOwn(feeds, publisher)) throw new Error('Unknown publisher');
  return readFeed(new URL(feeds[publisher]), parseRss, transport);
}

module.exports = { publisherFeed, parseRss };
