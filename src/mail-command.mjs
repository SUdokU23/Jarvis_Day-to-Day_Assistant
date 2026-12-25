import { validAddress } from './mail-address.mjs';

const addressHint = 'What is the exact email address? Enter it in To or say “Change recipient to alex@example.com”.';

function phrase(text) {
  return text.trim().replace(/^(?:jarvis,? )?(?:(?:can|could|would) you )?(?:please )?/i, '');
}

// Only accept one explicit mailbox. Never pick an address out of surrounding words.
function recipient(text) {
  const value = text.trim().replace(/[.,]$/, '');
  return validAddress(value) ? value : '';
}

export function composeDraft(text) {
  const match = /^(?:compose|write|draft) (?:an? )?(?:new )?e-?mail ((?:to|about|saying|and ask)\b.*)$/i.exec(phrase(text));
  if (!match) return null;
  const content = /(?:^|,? +)(?:and +)?(ask(?: +if)?|say(?:ing)?|tell them) +(.+)$/i.exec(match[1]);
  const headers = match[1].slice(0, content?.index);
  const topic = /(?:^|,? +)about +(.+)$/i.exec(headers);
  const address = headers.slice(0, topic?.index);
  const to = /^to +/i.test(address) ? recipient(address.replace(/^to +/i, '')) : '';
  const subject = (topic?.[1] ?? '').trim().replace(/\.$/, '');
  let body = content?.[2] ?? '';
  if (/^ask/i.test(content?.[1])) {
    body = body.replace(/\.$/, '');
    body = (body[0]?.toUpperCase() ?? '') + body.slice(1) + (body.endsWith('?') ? '' : '?');
  }
  return { to, subject, body, hint: to ? '' : addressHint };
}

export function mailCommand(text, draft, reply) {
  const command = phrase(text);
  if (/^(?:send it|review(?: it)?)[.!?]?$/i.test(command)) return { review: true };
  const change = /^(?:change|set) (?:the )?(recipient|subject|body|message) to (.+)$/i.exec(command);
  if (change) {
    const field = change[1].toLowerCase();
    const value = change[2].trim();
    if (field === 'recipient') {
      const to = recipient(value);
      return to ? { to } : { hint: addressHint };
    }
    if (field === 'subject') {
      return reply ? { hint: 'The subject is fixed for this thread.' } : { subject: value.replace(/\.$/, '') };
    }
    return { body: value };
  }
  const add = /^(?:add|append) (?:that )?(.+)$/i.exec(command);
  if (add) return { body: draft.body + (draft.body && !/\s$/.test(draft.body) ? ' ' : '') + add[1] };
  return { hint: 'Draft unchanged. Try “Change the subject to Friday lunch” or “Add that I’ll bring the menu.” Only a manual confirmation can send mail.' };
}
