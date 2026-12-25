const ordinals = ['first', 'second', 'third', 'fourth', 'fifth'];
const numbers = ['one', 'two', 'three', 'four', 'five'];

export function newsCommand(text) {
  const phrase = text.trim().toLowerCase().replace(/[ \t]+/g, ' ')
    .replace(/[.!?]$/, '').replace(/^jarvis,? /, '').replace(/^please /, '').replace(/,? please$/, '');
  if (/^stop(?: reading| speaking)?$/.test(phrase)) return 'stop';
  if (/^read (?:the )?headlines(?: only)?$/.test(phrase)) return 'headlines';
  if (/^read (?:them )?all(?: (?:one|two|three|four|five|[1-5]))?(?: stories| summaries)?$/.test(phrase)) return 'all';
  const story = phrase.replace(/^(?:tell me (?:more )?about|read|expand on) /, '').replace(/^the /, '');
  const ordinal = /^(first|second|third|fourth|fifth|1st|2nd|3rd|4th|5th) (?:story|one)$/.exec(story);
  if (ordinal) return parseInt(ordinal[1], 10) || ordinals.indexOf(ordinal[1]) + 1;
  const number = /^story (?:number )?(one|two|three|four|five|[1-5])$/.exec(story);
  return number ? Number(number[1]) || numbers.indexOf(number[1]) + 1 : null;
}

function sentence(text) {
  return /[.!?]$/.test(text) ? text : text + '.';
}

export function continuationAnswer(text) {
  const phrase = text.trim().toLowerCase().replace(/[.!?]$/, '').replace(/^jarvis,? /, '');
  if (/^(?:yes|continue|go on|keep going|read the rest)(?:,? please)?$/.test(phrase)) return 'continue';
  if (/^no(?:,? (?:thanks|thank you))?$/.test(phrase)) return 'dismiss';
  return null;
}

// Use only the validated result in screen order. Never invent or splice claims.
export function newsBriefing(result, mode = 'brief') {
  const { text, question } = briefingPlan(result, mode);
  return question ? text + ' ' + question : text;
}

export function briefingPlan(result, mode = 'brief') {
  const { sources, segments, coverage } = result;
  const count = sources.length;
  if (!count) return { text: result.status === 'empty'
    ? 'No matching dated excerpts found, sir.' : 'I couldn’t prepare that briefing, sir.' };
  if (typeof mode === 'number') {
    const source = sources[mode - 1];
    if (!source) return { text: 'There is no story number ' + mode + ' in this briefing, sir.' };
    return { text: sentence(source.title) + ' ' + sentence(segments[mode - 1].text) };
  }
  const lines = [];
  if (mode === 'brief') {
    lines.push('Sir, ' + (count === 1 ? 'one story' : count + ' stories') + ' from ' + coverage.publisher + '.');
  }
  for (const [i, source] of sources.entries()) {
    const title = sentence(source.title);
    const detail = sentence(segments[i].text);
    const prefix = count === 1 ? '' : ordinals[i] + ', ';
    const summary = mode === 'all' ? detail : title;
    const line = prefix + summary;
    if (mode === 'brief') {
      // Target roughly 20–30 seconds. Leave complete stories for follow-up.
      const fits = next => [...lines, next].join(' ').split(/\s+/).length <= 66;
      if (!fits(line)) {
        const next = !i && fits(detail) ? 1 : i;
        if (next !== i) lines.push(detail);
        const left = count - next;
        if (!left) return { text: lines.join(' ') };
        const question = left === 1 ? 'There’s one more story, sir. Shall I continue?'
          : 'There are ' + numbers[left - 1] + ' more stories, sir. Shall I continue?';
        const remaining = sources.slice(next).map((item, index) =>
          ordinals[next + index] + ', ' + sentence(item.title));
        return { text: lines.join(' '), question, continuation: remaining.join(' ') };
      }
      if (!i && (coverage.focused || count === 1) && fits(line + ' ' + detail)) {
        lines.push(line, detail);
        continue;
      }
    }
    lines.push(line);
  }
  if (mode === 'brief' && count > 1) lines.push('Which story, sir?');
  return { text: lines.join(' ') };
}
