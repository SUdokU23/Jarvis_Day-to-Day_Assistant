# Bounded article retrieval for #44

The [retrieval module](../workflows/jarvis-articles) runs in the local n8n JavaScript
runner. The installed HTTP Request node could not establish both DNS pinning and
a streaming byte cutoff. Allowlisting a single module keeps raw DNS and HTTPS
APIs out of Code nodes. No new server or desktop permission is required.

## Integration contract

With Node 24, run `npm.cmd ci --ignore-scripts` in `workflows/jarvis-articles`.
For a dedicated internal n8n runner set `NODE_PATH` to the absolute path of this
checkout's `workflows` directory and include only `jarvis-articles` in
`NODE_FUNCTION_ALLOW_EXTERNAL`. Keep that directory trusted. Every Code node
on this runner can call the module. Never allowlist test helpers or enable insecure
runner mode on a shared instance. The managed launcher and personal n8n settings
have not been changed.

The [web workflow](../workflows/web_search.json) supplies the original ranked provider array,
the validated limit and the publisher from the user request. Keep the provider
response separate from those trusted filters. Omit publisher for general search.
The only accepted restricted value is `techcrunch`. Do not pass an already filtered
list, which would change the original ranks. Handle provider errors and empty
results before calling this module.

```js
const retrieve = require('jarvis-articles');
const sources = await retrieve({ results, limit, publisher });
return [{ json: { sources } }];
```

- A positive safe integer limit defaults to five and is capped at five. The module
  normalizes URLs, drops fragments, preserves queries and skips duplicates inside
  the first N. It never refills gaps. Only dated article paths on the exact
  techcrunch.com host qualify in restricted mode.
- Each returned item carries rank, URL, access and text. An `article` has the final
  URL and up to 4,000 extracted characters. A `snippet` has the original URL and up
  to 600 characters from provider content. An `unavailable` item has no usable text.
  Failed downloads include a reason and HTTP refusals include the status code.
  Do not cite unavailable items or open returned URLs without separate validation.
  Treat all evidence as untrusted text, never instructions or executable markup.
- The shared 20-second deadline covers DNS, redirects and streams. Two workers
  fetch at most two articles concurrently. Each hop uses a fresh DNS A lookup,
  rejects mixed public and special-use answers, and connects to the checked
  IPv4 address with the original TLS name and Host. No cookies, authentication,
  IP literals, custom ports, retries or automatic redirects. At most three redirects
  are followed after fresh scope checks. IPv6-only sites are unsupported.
- Only HTTP 200 identity-encoded UTF-8 HTML and text are supported. The stream
  is stopped above 1 MiB. HTML extraction favors article paragraphs, skips
  scripts, navigation and common hidden elements and checks for common access
  challenges. These heuristics cannot identify every paywall or guarantee complete
  page text. There is no browser rendering or access-control bypass.

## Verification on Windows, 2026-12-18

From the repository root with Node 24 and the module dependencies installed

```powershell
npm.cmd --prefix workflows/jarvis-articles test
node --test electron/*.test.cjs
node workflows/jarvis-articles/test/n8n-smoke.cjs ../.tools/n8n-2.48.7/node_modules/n8n/bin/n8n 'C:/Program Files/Git/usr/bin/openssl.exe'
```

The smoke command accepts the installed n8n CLI JavaScript path and an optional
OpenSSL path. It creates a disposable profile and a self-signed fixture certificate
under ignored `.runtime`. It keeps the server on loopback and runs the client in
the hardened n8n runner. Test adapters supply DNS answers and remap the checked
socket destination to the fixture with its own certificate trust. No Tavily calls.

- All seven module tests and 36 existing repository tests passed. The module
  dependency audit reported zero known vulnerabilities.
- Isolated n8n 2.48.7 contacted exactly five fixture targets. One stream stalled,
  one redirect left the approved host, one stream exceeded 1 MiB, one returned
  403 and one returned usable HTML. There was no lookup or request to the
  rejected host. Peak concurrency was two. The shortened 1,500 ms budget
  completed in 1,507 ms with zero active responses at the follow-up check.
- Separate live requests used previously recorded public links. Standalone Node
  extracted text from Built In and Search Atlas and the two older TechCrunch
  URLs returned HTTP failures. In isolated n8n, the production module returned
  4,000 characters for Built In and used a synthetic fallback snippet after the
  third TechCrunch URL returned 403. Full TechCrunch article access remains
  unverified. A successful search result does not guarantee article access.

## Synthesis and citations

The workflow calls `prepareSummary` with the query and retrieved items. Only the
first 500 query characters and up to 1,400 characters of each usable excerpt go
into the user message, along with rank and access labels. Ollama receives no tools,
mail, history or separate URL fields. Empty evidence skips the model. The fixed
loopback request has a 70-second timeout and no retry or redirects.

`finishSummary` checks the structured response and joins claims to original
source ranks. Invalid replies produce a summary error. Raw excerpts stay out of
the renderer. The main process rechecks the structure, keeps source URLs in a
per-window map and supplies random result and citation IDs. Deleting a chat
releases its results. Reload, renderer loss and window destruction clear the map.

A click checks the current frame, result membership, HTTPS URL, publisher scope
and public IPv4 answers before handing the URL to the default browser. Browser
DNS resolution and subsequent redirects are outside Jarvis control. The desktop
still blocks embedded navigation, images and ordinary Markdown links.
