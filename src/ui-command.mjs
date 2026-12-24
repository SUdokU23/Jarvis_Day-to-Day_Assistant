// Match the entire direct submission. Never search surrounding text for instructions.
export function uiCommand(text) {
  const phrase = text.trim().toLowerCase().replace(/[ \t]+/g, ' ')
    .replace(/[.!?]$/, '')
    .replace(/^(?:(?:hello|hi|hey),? )?jarvis[,.!?]? /, '')
    .replace(/^(?:can|could|would) you /, '').replace(/^please /, '').replace(/,? please$/, '');
  if (/^(?:open |show )?(?:gmail compose|compose(?: gmail)?)$/.test(phrase)
    || /^(?:compose|write|draft) (?:an? )?(?:new )?e-?mail$/.test(phrase)
    || /^(?:open (?:a )?)?new email$/.test(phrase)) return 'compose';
  if (/^(?:open|show|view) (?:me )?(?:(?:my|the|this chat's|current chat) )?notes?$/.test(phrase)) return 'note';
  if (/^(?:(?:start|open|create) (?:(?:a|the) )?)?new (?:chat|conversation)$/.test(phrase)) return 'chat';
  if (/^(?:open|open (?:it|that|gmail|chat)|show me|start new)$/.test(phrase)
    || /^(?:open |show )?(?:my notes?|notes?|compose|new chat) (?:or|and) (?:my notes?|notes?|compose|new chat)$/.test(phrase)) return 'clarify';
  return null;
}
