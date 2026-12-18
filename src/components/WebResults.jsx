const messages = {
  empty: 'No matches found.',
  unavailable: 'The search provider is unavailable. Try again later.',
  unusable: 'No usable sources matched the requested scope.',
};

export default function WebResults({ result }) {
  return (
    <section className="markdown" aria-label="Web search results">
      {result.status !== 'results' && <p>{messages[result.status]}</p>}
      {result.sources.map(({ rank, host, access, text }) => (
        <div key={rank}>
          <strong>{rank}. {host}</strong>
          {access === 'article' ? <p>{text}</p> : <>
            <p>Article inaccessible{access === 'snippet' ? ' · Snippet only' : ''}</p>
            {text && <p>{text}</p>}
          </>}
        </div>
      ))}
    </section>
  );
}
