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
  assert.ok(short.split(' There are ')[0].split(/\s+/).length <= 66);
  assert.match(short, /ends here\. There are three more stories, sir\. Shall I continue\?/);
  assert.doesNotMatch(short, /third/);
  assert.match(newsBriefing({ ...news, status: 'empty', sources: [] }), /No matching/);
});

test('only a completed briefing accepts one answer about that exact result', () => {
  const spoken = [];
  const player = createPlayback({
    localStorage: { getItem: () => 'on' },
    SpeechSynthesisUtterance: class { constructor(text) { this.text = text; } },
    speechSynthesis: {
      getVoices: () => [{ localService: true, lang: 'en-GB' }],
      speak: utterance => spoken.push(utterance), cancel() {},
    },
  }, () => {});
  const long = { ...news, sources: news.sources.map(s => ({ ...s, title: s.title + ' detail'.repeat(16) })) };
  const offer = () => {
    player.playReply(long);
    assert.match(spoken.at(-1).text, /Headline 3/);
    spoken.at(-1).onend();
    assert.match(spoken.at(-1).text, /two more stories/);
    spoken.at(-1).onend();
  };
  offer();
  player.setListening(true);
  player.setListening(false);
  assert.equal(player.answerBriefing(long, 'Yes, please.'), true);
  assert.match(spoken.at(-1).text, /^fourth, Headline 4.*fifth, Headline 5/);
  assert.equal(player.answerBriefing(long, 'Yes'), false);
  offer();
  const count = spoken.length;
  assert.equal(player.answerBriefing(long, 'No, thanks.'), true);
  assert.equal(spoken.length, count);
  offer();
  assert.equal(player.answerBriefing({ ...long }, 'Yes'), false);
  offer();
  assert.equal(player.answerBriefing(long, 'Yes, send the email'), false);
  assert.equal(player.answerBriefing(long, 'Yes'), false);
  offer();
  player.stop();
  assert.equal(player.answerBriefing(long, 'Yes'), false);
  player.playReply(long);
  player.stop();
  spoken.at(-1).onend();
  assert.equal(player.answerBriefing(long, 'Yes'), false);
  const four = { ...long, sources: long.sources.slice(0, 4) };
  assert.match(newsBriefing(four), /one more story/);
});

test('F8 during the Piper question keeps the offer after all headline audio ends', async () => {
  const chunks = [];
  const spoken = [];
  const host = {
    localStorage: { getItem: () => 'on' },
    AudioContext: class {
      currentTime = 0;
      resume() {}
      close() {}
      createBuffer() { return { duration: 1, copyToChannel() {} }; }
      createBufferSource() {
        const chunk = { connect() {}, start() {} };
        chunks.push(chunk);
        return chunk;
      }
    },
    jarvis: {
      speakPiper(id, text, receive) {
        spoken.push(text);
        receive(new ArrayBuffer(4));
        receive(new ArrayBuffer(4));
        return true;
      },
      stopPiper() {},
    },
  };
  const player = createPlayback(host, () => {});
  const long = { ...news, sources: news.sources.map(s => ({ ...s, title: s.title + ' detail'.repeat(16) })) };
  player.playReply(long);
  await new Promise(resolve => setImmediate(resolve));
  chunks[0].onended();
  assert.equal(player.answerBriefing(long, 'Yes'), false);
  chunks[1].onended();
  await new Promise(resolve => setImmediate(resolve));
  assert.match(spoken[1], /Shall I continue/);
  player.setListening(true);
  player.setListening(false);
  assert.equal(player.answerBriefing(long, 'Yes, please'), true);
  await new Promise(resolve => setImmediate(resolve));
  assert.match(spoken[2], /^fourth, Headline 4.*fifth, Headline 5/);
  chunks[2].onended();
  chunks[3].onended();
  assert.equal(player.answerBriefing(long, 'Yes'), false);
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
