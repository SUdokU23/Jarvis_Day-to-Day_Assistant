const { Parser } = require('htmlparser2');

const excluded = new Set([
  'head', 'script', 'style', 'noscript', 'template', 'svg', 'iframe', 'object',
  'nav', 'footer', 'aside', 'form', 'button', 'dialog', 'canvas', 'textarea',
]);

function paragraphs(source) {
  const article = [];
  const other = [];
  let depth = 0;
  let tags = 0;
  let hidden = 0;
  let insideArticle = 0;
  let paragraph = false;
  const parser = new Parser({
    onopentag(name, attrs) {
      if (++depth > 128 || ++tags > 20_000) throw new Error('Document too complex');
      if (hidden) return;
      if (excluded.has(name) || attrs.hidden !== undefined || attrs['aria-hidden'] === 'true' ||
          /display\s*:\s*none|visibility\s*:\s*hidden/i.test(attrs.style || '')) {
        hidden = depth;
      } else if (name === 'article') {
        insideArticle++;
      } else if (name === 'p') {
        paragraph = true;
        (insideArticle ? article : other).push(' ');
      }
    },
    ontext(text) {
      if (paragraph && !hidden) (insideArticle ? article : other).push(text);
    },
    onclosetag(name) {
      if (!hidden && name === 'article') insideArticle--;
      if (!hidden && name === 'p') paragraph = false;
      if (depth === hidden) hidden = 0;
      depth--;
    },
  });
  parser.end(source);
  return (article.length ? article : other).join('');
}

function extract(source, type) {
  const text = (type === 'text/html' ? paragraphs(source) : source).replace(/\s+/g, ' ').trim();
  if (/subscribe to (continue|read|unlock)|sign in to (continue|read)|verify (that )?you are human|access denied|enable javascript and cookies/i.test(text)) {
    return '';
  }
  return text.slice(0, 4000);
}

module.exports = { extract };
