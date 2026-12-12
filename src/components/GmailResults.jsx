export default function GmailResults({ result }) {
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
              </section>
            ))}
          </details>
        );
      })}
      {!result.open && result.threads.length > 0 && <small>Select a thread or type /gmail open 1.</small>}
    </div>
  );
}
