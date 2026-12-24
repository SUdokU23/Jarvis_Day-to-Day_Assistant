export default function GmailResults({ result, onReply, playback, audio }) {
  return (
    <div className="gmail">
      <p>{result.status}</p>
      {result.threads.map((thread, index) => {
        const last = thread.at(-1);
        return (
          <details key={index} open={result.open}>
            <summary>
              {!result.open && (index + 1) + '. '}{last.subject || '(No subject)'}
              <span>{last.from} {last.date}</span>
              <span>{last.snippet}</span>
            </summary>
            {thread.map((message, i) => (
              <section key={i}>
                <strong>{message.from}</strong> {message.date}
                <p>{message.subject}</p>
                <p>{message.body || (message.snippet ? 'Snippet only: ' + message.snippet : 'Message text unavailable.')}</p>
                {audio.enabled && (message.body || message.snippet) &&
                  <button className="mail-action" onClick={() => playback.play(message.body || message.snippet, 2000)}>
                    Read email aloud
                  </button>}
                {message.threadId && message.messageId
                  ? <button className="mail-action" onClick={() => onReply(message)}>Reply</button>
                  : <small>Reply unavailable. Check the Gmail Chat workflow and Message-ID.</small>}
              </section>
            ))}
          </details>
        );
      })}
      {!result.open && result.threads.length > 0 && <small>Select a thread or type /gmail open 1.</small>}
    </div>
  );
}
