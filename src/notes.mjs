export function wordCount(text) {
  return text.match(/\S+/gu)?.length ?? 0;
}

// Only consider short, explicit statements. Never pass replies or tool results here.
const markers = [
  ['Preference', /^(?:preference:|I (?:now )?prefer|my preference is)\s+/i],
  ['Decision', /^(?:decision:|(?:I|we)(?:'ve| have)? (?:now )?(?:decided|chose|choose|will use)|let['’]s use)\s+/i],
  ['Task', /^(?:task:|todo:|remind me to|(?:I|we) need to)\s+/i],
  ['Done', /^(?:done:|completed:)\s+/i],
];

function sensitive(text) {
  const labels = text.replace(/[_-]/g, ' ');
  return /https?:|www\.|@|[<>]|(?:^|\s)\/(?:gmail|news|web)\b|\b(?:from|subject|sent|to|cc|body):/i.test(text)
    || /\b(?:password|passcode|passphrase|passwd|secret|token|bearer|authorization|credential|pin|otp|key|cookie|login|private|apikey|credit card|account number|verification code|access code)s?\b/i.test(labels)
    || /\d{4}|[\w-]{24}|[\w-]{4,}=[^\s]|[a-z]\d\w*[a-z]\w*\d/i.test(text);
}

function fact(line) {
  for (const [kind, pattern] of markers) {
    if (!pattern.test(line)) continue;
    const value = line.replace(pattern, '').replace(/[.!]+$/, '').trim();
    if (!value) return null;
    // Named subjects can coexist. An unqualified change supersedes the last choice.
    const topic = value.match(/^(.{1,40}?)(?:\s+is\s+|\s*[:=]\s*|\s+to\s+use\s+)/i)?.[1];
    const key = kind === 'Task' || kind === 'Done' ? 'Task:' + value : kind + ':' + (topic ?? '');
    return { kind, key: key.toLowerCase(), text: kind + ': ' + value };
  }
  return null;
}

export function editNote(note, text) {
  const lines = [...new Set(text.split(/\r?\n/).map(line => line.trim()).filter(Boolean))];
  if (!lines.length || sensitive(text) || wordCount(text) > 150 || text.length > 2000) {
    throw new Error('Use 1–150 words without sensitive data, links or mail.');
  }
  return { lines: lines.map(line => note?.lines.find(item => item.text === line)
    ?? { text: line, pinned: true }) };
}

function applyFact(previous, next) {
  const lines = previous?.lines ?? [];
  if (lines.some(line => line.pinned && fact(line.text)?.key === next.key)) return previous;
  const others = lines.filter(line => line.pinned || fact(line.text)?.key !== next.key);
  if (next.kind !== 'Done' && !others.some(line => line.text === next.text)) {
    others.push({ text: next.text });
  }
  const fits = () => {
    const text = others.map(line => line.text).join('\n');
    return wordCount(text) <= 150 && text.length <= 2000;
  };
  while (!fits()) {
    const index = others.findIndex(line => !line.pinned);
    if (index < 0 || index === others.length - 1) throw new Error('No space for update');
    others.splice(index, 1);
  }
  return others.length ? { lines: others } : undefined;
}

export function refreshNote(previous, prompt) {
  try {
    if (prompt.length > 2000 || sensitive(prompt) || /[?\r\n]/.test(prompt)) return previous;
    const facts = prompt.split(/(?<=[.!])\s+/).map(fact);
    if (facts.some(item => !item)) return previous;
    return facts.reduce(applyFact, previous);
  } catch {
    return { ...previous, lines: previous?.lines ?? [], stale: true };
  }
}

export function completeExchange(chat, messages, originalNote) {
  const [user, reply] = messages;
  const tool = typeof reply.content !== 'string';
  return {
    ...chat,
    title: chat.messages.length ? chat.title : !tool ? user.content.slice(0, 60)
      : reply.content.kind === 'web' ? 'Web search' : 'Gmail',
    messages: [...chat.messages, ...messages],
    // An edit or deletion while the reply was pending wins over this update.
    note: tool || chat.note !== originalNote ? chat.note : refreshNote(chat.note, user.content),
  };
}
