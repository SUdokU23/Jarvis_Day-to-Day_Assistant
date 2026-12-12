// Keep complete text exchanges only. Gmail searches and results stay in memory.
export function textMessages(messages) {
  const history = [];
  for (let i = 0; i + 1 < messages.length; i += 2) {
    if (typeof messages[i + 1].content === 'string') history.push(messages[i], messages[i + 1]);
  }
  return history;
}

export function gmailReply(messages, number, output) {
  if (number) {
    const latest = messages.findLast(({ content }) => content?.threads && !content.open);
    const thread = latest?.content.threads[Number(number) - 1];
    return thread
      ? { status: latest.content.status, threads: [thread], open: true }
      : { status: 'Choose a result from the latest Gmail search in this chat.', threads: [], open: true };
  }
  const { status, threads } = JSON.parse(output);
  if (typeof status !== 'string' || !Array.isArray(threads) ||
      !threads.every(thread => Array.isArray(thread) && thread.length &&
        thread.every(message => message && ['from', 'date', 'subject', 'snippet', 'body']
          .every(key => typeof message[key] === 'string')))) {
    throw new Error('Invalid Gmail response');
  }
  return { status, threads };
}
