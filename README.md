# Jarvis Day-to-Day Assistant

Windows desktop foundation using Electron, React, Vite, and Tailwind CSS v4.
Jarvis checks and manages local Ollama and n8n servers on Windows. The desktop
window opens while the services start and remains usable if either is unavailable.

## Setup

Install **Node.js 24 LTS** (includes npm) and Git. In this directory:

```powershell
npm install
npm run dev
```

Vite binds only to `127.0.0.1:5173` and fails if that port is occupied. The runner
awaits Vite's listening server and passes its resolved URL to Electron. Closing
the Electron window or pressing Ctrl+C shuts down the owned development processes.
React updates live; restart the command after editing main/preload code.

To load built assets without a running Vite server:

```powershell
npm run build
npm start
```

The build uses relative asset paths for Electron's `file:` URL. `npm start`
loads `dist/index.html`; `npm run dev` explicitly selects the dev server. Packaged
mode always selects built assets. Installer packaging is outside issue #1.

## Verification

```powershell
npm ci
npm run build
npm run smoke
npm run dev -- --smoke-test
node --test electron/sidecars.test.cjs
```

Both smoke commands launch real Electron with a hidden window and fail unless
React renders, Tailwind styles apply, the preload bridge works, and renderer
Node globals are absent with isolation/sandboxing enabled. They exit automatically.
For a visible check, run `npm run dev`, confirm the styled Jarvis welcome screen,
close it, and confirm port 5173 is released. Repeat with `npm start` after building.
See [verification evidence](docs/VERIFICATION.md).

If launching from a tool environment that sets `ELECTRON_RUN_AS_NODE`, remove it
from that terminal first (`Remove-Item Env:ELECTRON_RUN_AS_NODE` in PowerShell).
That Electron diagnostic flag runs the binary as Node instead of opening the app.

## Local voice setup on Windows

Voice is optional. From the project root, use Python 3.12 and an internet
connection for the initial install and English model download.

```powershell
py -3.12 -m venv .runtime/voice
.runtime/voice/Scripts/python.exe -m pip install faster-whisper==1.2.1 av==16.0.1
.runtime/voice/Scripts/python.exe -c "from faster_whisper.utils import download_model; download_model('tiny.en', output_dir='.runtime/whisper')"
```

For a larger English model, substitute `base.en` for `tiny.en` in the download
command on a fresh setup. Both run locally on the CPU.

For optional offline neural replies, see [Piper setup](docs/VOICE.md#piper-on-windows).

Run Jarvis as usual. Hold **F8** in the focused window or hold the microphone
button. Wait for **Recording**, speak, then release. Press **Esc** to discard.
Changing chats, typing, losing focus or reaching 30 seconds cancels the hold.

- **Dictation** appends editable text to the draft. Press Enter to send.
- **Command** works for ordinary spoken questions as well as local commands.
  Releasing F8 or the microphone button never submits the typed draft.
  It sends a confident transcript once through the existing chat
  handler and preserves the typed draft. Uncertain speech and slash commands
  go into the draft for review. Each chat switch resets the mode to dictation.
  Recognition can make mistakes. Use dictation when wording matters.

Type a standalone command or say it in **Command** mode to use the same
controls as the buttons. Try “Open Compose”, “Open my notes” or “Start a
new chat”. Compose opens a blank Gmail draft. Notes opens only the active
conversation’s local note. Neither action sends mail or attaches notes.
Finish any open dialog first. Dictated drafts stay ordinary chat text,
even when you press Enter. Clear the draft before typing a new command.

For news, try “What did TechCrunch report today?” Jarvis recognizes “Tech
Crunch” in that question. If it hears “take crash”, “that crunch”, “the crunch”
or “take crunch” in place of the publisher, it suggests TechCrunch in the editable
draft. Review it and press Enter to reach the Tavily confirmation.

Audio stays in memory and goes to a local CPU worker. Sent transcripts follow
normal chat history and workflow retention. If recording fails, check Windows
microphone access for desktop apps and your default input device. Typing
works without the model or microphone. See [voice verification](docs/VOICE.md).

## Security and configuration

The renderer has `contextIsolation: true`, `nodeIntegration: false`, and
`sandbox: true`. Preload exposes platform metadata, prompt submission, voice controls and
service status under `window.jarvis`. Main validates the calling frame and its
renderer URL before handling requests.
Electron denies renderer navigation, redirects, popups, webviews, downloads,
and permissions except microphone audio during a push-to-talk gesture in the
focused Jarvis main frame. The development CSP permits inline scripts and styles for
Vite Fast Refresh and limits connections to the Vite origin and its HMR WebSocket.
The built HTML carries a CSP that blocks inline scripts, inline style elements,
and renderer network requests. The built app loads `dist/index.html` directly.

Jarvis reads runtime settings from its process environment. It does not load
`.env` files. See `.env.example` for the optional service settings.
`JARVIS_DEV_URL` is set internally by the development runner; it accepts only an
HTTP IPv4 loopback origin with an explicit port and is ignored in packaged mode.
Do not set it for `npm start`.
Do not commit local secrets or runtime data.

## Ollama on Windows

Install [Ollama for Windows](https://docs.ollama.com/windows). Jarvis probes
`http://127.0.0.1:11434/api/version` and reuses a running Ollama server.
When the endpoint refuses the connection, Jarvis starts `ollama serve` in a
Windows Job Object with `OLLAMA_HOST=127.0.0.1:11434`. It checks the standard
per-user install directory and then tries `ollama.exe` from PATH. Set
`JARVIS_OLLAMA_EXECUTABLE` in the launch environment for a custom installation.

Each health request has a two-second timeout, and startup has up to 60 seconds
to become healthy. Jarvis checks again every five seconds after startup and
reports recovery if Ollama becomes reachable. If managed startup times out,
Jarvis closes its process tree. Restart Jarvis to retry managed startup, or
start Ollama separately and Jarvis will detect it.

On quit, the Job Object closes the launcher and its descendants. Existing
Ollama instances remain running. Main-process logs include state changes,
launcher failure codes and output byte counts. Model readiness and sidebar
status are tracked separately. Sidebar integration is tracked in issue #5.

### Install and verify the local model

With Ollama running, open PowerShell and run:

```powershell
ollama pull llama3.2
ollama list
ollama run llama3.2 "Reply with a short greeting."
```

The default 3B model download is about 2 GB. Allow additional RAM or VRAM for
inference, which varies with context length and hardware. The `llama3.2:1b`
variant is about 1.3 GB. Pulling the model requires a network connection.
Once downloaded, the invocation runs locally without cloud API credentials.

Jarvis checks the local inventory at `/api/tags` and logs the configured
model's state separately from server health. `ready` means the model is listed,
`missing` means it needs to be pulled, and `check-failed` means the inventory
could not be read. Jarvis checks again on the next health cycle. Use the
invocation command above to verify generation on your hardware.

To use a different model, pull it, set `$env:JARVIS_OLLAMA_MODEL = 'llama3.2:1b'`
in the PowerShell session that launches Jarvis, and restart Jarvis. Use the
same identifier in the n8n Ollama model node when configuring the workflow.

## n8n on Windows

Install [n8n with npm](https://docs.n8n.io/hosting/installation/npm/) and make
`n8n.cmd` and a compatible `node.exe` available on PATH. Set
`JARVIS_N8N_EXECUTABLE` to an absolute path to the standard npm `n8n.cmd` shim
or an executable that accepts the `start` argument for a custom installation.
Set `JARVIS_N8N_PORT` to change the default port of 5678.

Jarvis calls `/healthz` and `/healthz/readiness` on IPv4 loopback before launching.
A server returning n8n's healthy responses is reused. An unrelated or unresponsive
listener blocks managed startup on that port. Start an external instance with
the standard health routes, or choose a free port and restart Jarvis.

Jarvis starts managed n8n on loopback with a persistent profile at
`<Electron userData>/n8n/.n8n`. n8n generates its encryption key there on first
launch. Open `http://127.0.0.1:5678` (or your chosen port) to complete n8n's
owner setup. Keep backups of the profile private. Jarvis waits up to 60 seconds
for managed startup, checks health every five seconds afterward, and closes only
its own process tree on quit. Main-process logs report safe lifecycle codes.

Keep external n8n and Ollama listeners on loopback too. Jarvis probes local
endpoints and cannot verify the interfaces an external instance listens on.
Keep the n8n owner login enabled and avoid forwarding the editor or webhook port.
Review the workflow's execution retention settings because n8n can store prompts
and replies in execution history.

The n8n editor login and production webhook authentication are configured
independently. The shared workflow imports without credentials. To require
webhook authentication, set the Webhook node's Authentication to **Header Auth**,
create a credential named for the header `X-Jarvis-Webhook-Token`, and publish
the workflow. Use a random token of 1–256 printable non-space ASCII characters.
Store the same value in a UTF-8 text file outside the checkout with Windows
permissions limited to your account. Set `JARVIS_N8N_WEBHOOK_SECRET_FILE` to
its absolute path in the environment that launches Jarvis, then restart Jarvis.
Only the main process reads the token. Keep credentials, token files, and
execution exports out of source control.
[n8n Webhook documentation](https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.webhook/)

## Publisher news preview

With spoken replies enabled, a voice search gives a short briefing in screen
order. It aims for about 20–30 seconds. When stories remain, you can
interrupt “Shall I continue?” with F8 and say “Yes, please” in Command mode
or type it to hear the remaining headlines. “No, thanks” dismisses the offer.
While that offer is pending, exact answers in Command mode work even at low
speech confidence. Switching chats, pressing Stop or making another request clears it.
Topic searches include the first summary when it fits. Typed searches stay
silent until you choose **Replay reply** or explicitly request playback.

In Command mode, say “Tell me more about the third story”, “Read all five”,
“Read the headlines only” or “Stop”. You can also type these requests.
“Read all” plays every available summary. A numbered request reads the
headline and its existing excerpt. These commands use the latest news result
in the current chat, without a new search or article download. Press Esc
or hold F8 to interrupt. News results are cleared on restart.

Ask “What did The Telegraph report on AI today?” and confirm the Tavily search,
or use `/news telegraph AI today` or `/news techcrunch` directly. The default is
the past 24 hours. Use today or yesterday for local calendar days, or append
a duration such as `past 6 hours` or `last 3 days` (maximum seven days).

Update both the web workflow and its jarvis-articles module using the setup below.
The same privacy and retention cautions apply. Each request combines one Basic
Tavily search (up to 20 dated results) with the selected publisher's public RSS
feed. The publisher receives a fixed feed request without your topic or credentials.
Jarvis filters both sources by the exact local window, dated article URL and
optional topic phrase in the title or opening words of a sentence. This reduces
incidental matches but can miss related stories. Jarvis shows up to five newest
matches with clickable headlines. Local Ollama can shorten one supporting
sentence per story. Jarvis checks the proposed wording against that story and
uses a complete source sentence if the edit fails validation. It can omit a
story when the evidence is insufficient. Check important claims against the
linked article. These checks cannot establish meaning or guarantee coverage.
News searches do not fetch full pages or switch outlets.

## Web search preview

Use `/web solar energy`, `/web --limit 2 solar energy` or
`/web --publisher techcrunch --limit 2 AI startups`. Put flags before the search
terms. Positive whole numbers above five are capped at five. TechCrunch is the
only supported publisher for `/web`. An unsupported filter stops the search locally.

The command sends your terms and filters to local n8n at `/webhook/jarvis-web`.
n8n sends the query to Tavily and requests eligible article pages. Do not put
sensitive information in search terms. The desktop omits the conversation ID,
timestamp and history. Web exchanges stay out of saved messages and subsequent
chat context. A web-first conversation uses the generic title **Web search**.
Local Ollama summarizes up to five sources in one to three sentences. Select
a numbered citation to open its source in your default browser. Source labels
identify snippet-only evidence and inaccessible articles. Check important claims
against the linked pages. Jarvis validates citation IDs, but the model can still
misinterpret a source.

**Local retention:** n8n 2.48.7 writes incoming webhook data to its database even
when saving completed executions is disabled. [The isolated privacy check](docs/SMOKE_TESTS.md#web-search-privacy)
found search terms and the webhook authentication header in rows marked for
deletion. Restrict access to the profile and backups. Never share the database
as a diagnostic attachment. Keep searches free of confidential information.

1. Use a dedicated loopback n8n instance with the [article module](docs/ARTICLE_RETRIEVAL.md#integration-contract)
   installed and allowed. The managed launcher does not enable this module.
2. Import [Jarvis Web Search](workflows/web_search.json). On **Jarvis web**, bind
   the local Header Auth credential for `X-Jarvis-Webhook-Token` described above.
3. On **Search Tavily**, bind a separate Header Auth credential for
   `Authorization` with value `Bearer <key>` restricted to `api.tavily.com`.
4. **Summarize locally** uses `llama3.2` at `http://127.0.0.1:11434/api/chat`.
   If you use another local model, set its name in that node's JSON body.
   The workflow does not inherit the desktop model setting. Restart the runner
   after updating the article module, then publish the workflow. Each accepted command
   makes one Basic search with no retry, pagination or replacement queries.

## Prompt IPC

`window.jarvis.sendPrompt(prompt, conversationId)` accepts a prompt string and an optional conversation UUID from the Jarvis window.
Electron trims it, checks the 10,000-character limit, and POSTs
`{prompt,timestamp,conversationId,recentHistory}` to `http://127.0.0.1:<port>/webhook/jarvis-prompt`. The app stores completed conversations locally and sends up to five recent exchanges from the active chat with a prompt. See [workflow setup and memory behavior](docs/N8N_WORKFLOW.md#conversation-memory).
The port uses the same `JARVIS_N8N_PORT` setting as the n8n supervisor.
The request has a 120-second deadline and a 1 MiB response limit.

The ordinary chat workflow should return a non-empty JSON string or a JSON object with a non-empty `output` string.
The bridge returns `{success:true,data:{output}}` or
`{success:false,error:{code,message,retryable}}`. Jarvis does not log prompt
contents or upstream response bodies.

Import [the shared n8n workflow](workflows/base_agent.json) into the n8n
instance listening on `JARVIS_N8N_PORT`. Follow the [workflow setup](docs/N8N_WORKFLOW.md)
to configure local Ollama and publish the production webhook. See the
[Windows smoke tests](docs/SMOKE_TESTS.md) for verification commands and results.

For Week 2 Gmail OAuth setup and the manual search and thread retrieval check,
follow [Connect a Gmail test account](docs/GMAIL_SETUP.md).

## Contribution workflow

Before starting any issue, recheck the live issue, run `git fetch origin`, switch to `main`, and always run
`git pull --ff-only origin main`. Create a new issue branch from that updated
`main`. Preserve local changes.
Implement and verify on the issue branch, then push it and open a draft pull
request targeting `main`. Merge only with authorization. Commit the npm lockfile
so `npm ci` reproduces dependency versions.

After confirming the PR merged, move its linked issue to **In Review** on the
Jarvis project board.

The [implementation plan](docs/IMPLEMENTATION_PLAN.md) tracks the remaining backlog.
