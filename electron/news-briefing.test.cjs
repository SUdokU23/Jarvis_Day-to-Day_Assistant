const { test } = require('node:test');
const assert = require('node:assert/strict');
const { newsBriefing, newsCommand } = require('../src/news-briefing.mjs');
const { createPlayback, replySummary } = require('../src/playback.mjs');

const news = {
  kind: 'web', status: 'results', coverage: { publisher: 'TechCrunch' },
  sources: Array.from({ length: 5 }, (_, i) => ({ rank: i + 1, title: 'Headline ' + (i + 1) })),
  segments: Array.from({ length: 5 }, (_, i) => ({ rank: i + 1,
    text: 'Report ' + (i + 1) + ' includes ' + 'detail '.repeat(25) + 'from the publisher.' })),
};

test('briefing keeps screen order, adds detail for a topic and never cuts a headline', () => {
  const brief = replySummary(news);
  assert.match(brief, /5 stories from TechCrunch.*first, Headline 1.*fifth, Headline 5/i);
  assert.doesNotMatch(brief, /Report/);
  assert.match(newsBriefing({ ...news, coverage: { ...news.coverage, focused: true } }), /Report 1/);
  const long = { ...news, sources: news.sources.map(s => ({ ...s, title: 'Long headline '.repeat(12) + 'ends here' })) };
  const short = newsBriefing(long);
  assert.ok(short.split(/\s+/).length <= 66);
  assert.match(short, /ends here\. The full list/);
  assert.doesNotMatch(short, /third/);
  assert.match(newsBriefing({ ...news, status: 'empty', sources: [] }), /No matching/);
});

test('direct requests distinguish details, headlines, all summaries and stop', () => {
  for (const [phrase, expected] of [
    ['Tell me more about the third story.', 3], ['Jarvis, read story number 2', 2],
    ['The fifth one.', 5], ['Read all five.', 'all'], ['Read all 5', 'all'],
    ['Read the headlines only.', 'headlines'], ['Stop!', 'stop'],
    ['He said “read all five”', null], ['Stop and send', null], ['/web read all', null],
  ]) assert.equal(newsCommand(phrase), expected, phrase);
  assert.match(newsBriefing(news, 3), /^Headline 3\. Report 3/);
  assert.match(newsBriefing({ ...news, sources: news.sources.slice(0, 1) }, 3), /no story number 3/);
  assert.doesNotMatch(newsBriefing(news, 'headlines'), /Report/);
});

test('Windows reads past 420 characters only for news and can interrupt the briefing', () => {
  const spoken = [];
  const host = {
    localStorage: { getItem: () => 'on' },
    SpeechSynthesisUtterance: class { constructor(text) { this.text = text; } },
    speechSynthesis: {
      getVoices: () => [{ localService: true, lang: 'en-GB' }],
      speak: utterance => spoken.push(utterance.text),
      cancel: () => spoken.push('stop'),
    },
  };
  const player = createPlayback(host, () => {});
  player.playReply(news, 'all');
  player.setListening(true);
  assert.match(spoken[0], /Report 1.*Report 5.*from the publisher\.$/);
  assert.equal(spoken[1], 'stop');
  player.setListening(false);
  player.playReply('First sentence. ' + 'extra '.repeat(100));
  assert.equal(spoken[2], 'First sentence.');
});
