import { useState } from 'react';

const messages = {
  empty: 'No matches found.',
  unavailable: 'The search provider is unavailable. Try again later.',
  unusable: 'No usable evidence was found for this search.',
  'summary-failed': 'Jarvis could not produce a cited summary. Check the local Ollama model and try again.',
};

export default function WebResults({ result }) {
  const [failed, setFailed] = useState(false);
  async function open(source) {
    try {
      setFailed(!await window.jarvis.openCitation(result.resultId, source.citationId));
    } catch {
      setFailed(true);
    }
  }

  if (result.coverage) {
    const { publisher, start, end } = result.coverage;
    const local = time => new Date(time).toLocaleString();
    return (
      <section className="markdown" aria-label="Publisher news">
        <p><strong>{publisher}</strong> · {local(start)} – {local(end)} (local time)</p>
        <p>Partial coverage from search and available publisher feeds. Undated and headline-only stories are omitted.</p>
        {result.status !== 'results' ? <p>{result.status === 'empty'
          ? 'No matching dated excerpts found. The publisher may have more stories than these sources returned.' : messages[result.status]}</p> :
          result.sources.map((source, i) => (
            <p key={source.rank}>
              <button type="button" className="citation" onClick={() => open(source)}>
                [{source.rank}] {source.title}
              </button><br />
              <small>{local(source.published)}</small><br />
              {result.segments[i].text}
            </p>
          ))}
        {failed && <p role="alert">Could not open this source. Run the search again.</p>}
      </section>
    );
  }

  return (
    <section className="markdown" aria-label="Web search results">
      {result.status !== 'results' ? <p>{messages[result.status]}</p> : <>
        <p>{result.segments.map(({ rank, text }, index) => {
          const source = result.sources.find(item => item.rank === rank);
          return (
            <span key={index}>
              {text}{' '}
              <button type="button" className="citation" onClick={() => open(source)}
                aria-label={`Open source ${rank} from ${source.host} in your browser`}>[{rank}]</button>{' '}
            </span>
          );
        })}</p>
        <ul className="web-sources" aria-label="Source availability">
          {result.sources.filter(s => s.citationId || s.access !== 'article').map(({ rank, host, access }) => (
            <li key={rank}>[{rank}] {host}
              {access === 'snippet' && ' · Snippet only (article inaccessible)'}
              {access === 'unavailable' && ' · Article inaccessible, no usable snippet'}
            </li>
          ))}
        </ul>
        {failed && <p role="alert">Could not open this source. Run the search again.</p>}
      </>}
    </section>
  );
}
