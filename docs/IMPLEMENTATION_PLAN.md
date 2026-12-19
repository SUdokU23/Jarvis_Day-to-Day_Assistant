# Jarvis backlog implementation plan

Prepared 2026-11-14, Europe/Sofia. Updated 2026-12-19. All six Week 4 PRs have merged. Week 3 chat history, deletion, Gmail viewing and confirmed sending have merged. Gmail follow-up verification remains open.

## Evidence and scope

Source board: [Jarvis project 3, Backlog view](https://github.com/users/SUdokU23/projects/3/views/1). The [original Week 1 snapshot](PROJECT_SNAPSHOT.json) contained 12 open Backlog issues (#1–#12). Priorities below are recorded in issue descriptions.

All 12 issue bodies, acceptance checklists, and dependencies were inspected through the connected GitHub issue search. The local repository was cloned empty. The workspace architecture specification describes a larger product; this plan implements the actual current backlog and records future scope separately.

Milestone outcome: `npm run dev` starts a Windows Electron app, displays n8n/Ollama health, sends a prompt securely through n8n to a local model, displays its reply, and exits without terminating external services or leaving owned child processes running.

## Technical approach and proposed structure

Use Electron main for trusted runtime/configuration, a narrow preload bridge, and React/Vite for rendering. Use Tailwind through the supported integration of the selected version; lock dependency versions after checking compatibility. Use host processes for n8n and Ollama initially, avoiding container hostname complexity. Verify current official Electron, Vite, Tailwind, n8n, and Ollama documentation during implementation before selecting versions, environment variables, workflow node versions, or packaging configuration.

Proposed files (not existing implementation):

```text
electron/main.js             application lifecycle and secure BrowserWindow
electron/preload.js          allowlisted contextBridge API
electron/config.js           validated trusted configuration
electron/sidecars.js         service ownership, health, startup, shutdown
electron/prompt-bridge.js    prompt validation and bounded n8n HTTP call
src/App.jsx                  conversation state and overall shell
src/components/Sidebar.jsx   conversations, settings entry, health badges
src/components/ChatInput.jsx expanding composer and send interaction
src/components/ChatHistory.jsx safe Markdown message rendering
src/styles.css               responsive theme and Tailwind entry
workflows/base_agent.json     sanitized importable n8n workflow
docs/SMOKE_TESTS.md           Windows verification procedure and evidence
README.md                    development/runtime/workflow setup
.env.example                 documented non-secret configuration examples
```

Suggested contracts to establish in #1/#6:

- `sendPrompt(prompt)` returns `{success:true,data:{output:string}}` or `{success:false,error:{code,message,retryable}}`; UI never receives raw stack traces.
- n8n production request: `POST /webhook/jarvis-prompt`, JSON `{prompt,timestamp}` with timestamp generated in main. Response: `{output:string}`.
- `getServiceStatus()` supplies a snapshot; `onServiceStatus(callback)` returns an unsubscribe function. Service status contains service ID, state, ownership, safe diagnostic code, and model readiness where relevant.
- Public service states: `starting`, `ready`, `failed`, `stopped`. Translate the `error` terminology in #3 into `failed` consistently; keep missing model distinct from unreachable server.
- Proposed defaults: 10,000-character prompt limit, 2-second health request timeout, 60-second startup deadline, 120-second generation deadline. These are planning choices to validate against local hardware, not existing requirements or measured performance.
- Runtime configuration is main-process owned: executable paths, loopback endpoints/ports, model name, deadlines, isolated n8n data directory. Renderer cannot choose arbitrary URLs, executable paths, IPC channels, or commands.

## Delivery sequence

| Stage | Issues | Deliverable / exit gate |
| --- | --- | --- |
| A | #1 | Secure desktop scaffold starts in development and loads a built renderer |
| B | #2, then #3 and #4 | Usable shell and reliable runtime ownership/health management |
| C | #5, #6, #8 | Live status, validated prompt bridge, distinct model readiness |
| D | #7, #9 | Prompt-to-local-model round trip with recoverable UI errors |
| E | #10, #12 | Reproducible workflow setup and completed security review |
| F | #11 | Windows integration evidence, cleanup checks, milestone sign-off |

Some tasks are independent once dependencies pass, but no parallel agents are assumed. Apply #12 safeguards from Stage A; final security validation precedes #11 sign-off. Although #9 only declares #4/#8 dependencies, validate its HTTP contract against #6. #11 explicitly depends on #5/#7/#9/#10; also require #12 for release readiness.

## Per-item implementation and acceptance plan

### W1-01 / [#1: Electron + React + Vite + Tailwind](https://github.com/SUdokU23/Jarvis_Day-to-Day_Assistant/issues/1)

Priority P0. Dependencies: none. Proposed size M.

1. Initialize package metadata, Electron main/preload, React renderer, Vite, supported Tailwind integration, and ignore rules. Preserve this planning document.
2. Provide install, dev, renderer build, and Electron start scripts. Start Electron only after Vite is ready, use one configured strict dev port, and clean up the dev runner on exit.
3. Configure `contextIsolation: true`, `nodeIntegration: false`, and sandbox compatibility from the start. Development uses the configured Vite origin; packaged mode loads built renderer assets with compatible asset paths.
4. Document prerequisites, scripts, runtime installation boundaries, and non-secret configuration in README/.env.example.

Verification: clean install; `npm run dev` opens the styled window; production renderer build succeeds and loads without a running Vite server; no port mismatch; renderer has no Node access. Record selected compatible versions and commit lockfile when implementation is committed.

### W1-02 / [#2: Responsive chat shell](https://github.com/SUdokU23/Jarvis_Day-to-Day_Assistant/issues/2)

Priority P1. Dependencies: #1. Proposed size M.

1. Build a resizable sidebar with conversation list, runtime badges, and settings entry; support a collapsed layout at narrow window widths.
2. Add scrollable history, distinct user/assistant messages, empty/loading/error presentations, keyboard focus, accessible labels, and expanding composer.
3. Use lucide-react icons and a Markdown renderer with raw HTML disabled and safe URL handling. Keep microphone visibly disabled with a coming-soon explanation.

Verification: manual wide/narrow/resized window checks; long messages and code blocks remain usable; keyboard navigation works; hostile Markdown cannot execute scripts or navigate to unsafe protocols. No speech feature is implied by the microphone placeholder.

### W1-03 / [#3: Managed Ollama lifecycle](https://github.com/SUdokU23/Jarvis_Day-to-Day_Assistant/issues/3)

Priority P0. Dependencies: #1. Proposed size L.

1. Implement a reusable service supervisor with explicit owned/external state. Probe `http://127.0.0.1:11434/api/version` before spawning; a healthy existing service is external.
2. Spawn the configured executable without a shell where feasible, with hidden Windows background windows. Handle spawn errors, unexpected exits, bounded retries, and request timeouts; capture safe diagnostics without prompts/secrets.
3. Publish state transitions and periodically detect crashes/recovery. Prevent duplicate starts and make shutdown idempotent.
4. Terminate only tracked owned processes/trees on quit, including startup-in-progress; never kill by image name or merely by occupied port.

Verification: supervisor tests for healthy external service, delayed readiness, absent executable, timeout, crash, recovery, and repeated shutdown; Windows manual process-tree test proves owned children exit and external Ollama survives. Server health is independent from model readiness (#8).

### W1-04 / [#4: Managed n8n lifecycle](https://github.com/SUdokU23/Jarvis_Day-to-Day_Assistant/issues/4)

Priority P0. Dependencies: #1. Proposed size L.

1. Reuse the supervisor with configured n8n executable/port and initial `/healthz` probe at `127.0.0.1:5678`.
2. Distinguish a healthy external n8n from an unrelated process occupying its port; report collisions without taking ownership.
3. Use an app-specific writable user-data directory and supported n8n configuration. Keep local credential encryption material out of source/logs. Verify current authentication, CLI and environment behavior rather than copying obsolete flags.
4. Implement bounded startup, crash diagnostics, and Windows owned-process-tree cleanup. Choose a supported Windows launcher strategy if n8n is distributed as a `.cmd` shim; never interpolate renderer input into a command line.

Verification: missing executable, occupied port, unhealthy startup, persistent isolated data, external-instance reuse, and owned/external shutdown tests. A healthy server does not imply that the production workflow is activated; report webhook failures separately.

### W1-05 / [#5: Live sidebar health](https://github.com/SUdokU23/Jarvis_Day-to-Day_Assistant/issues/5)

Priority P1. Dependencies: #2, #3, #4. Proposed size S.

1. Publish sanitized service events through main/preload and expose an initial snapshot request.
2. Subscribe before requesting the initial snapshot, with a revision or equivalent ordering guard so stale snapshots cannot overwrite newer events.
3. Render starting/ready/failed/stopped badges and actionable safe failure text. Clean up listeners on component unmount and reflect later recovery.

Verification: late subscription still shows correct status; crash/recovery updates badges; remount does not duplicate listeners; renderer receives neither raw IPC event objects nor privileged Electron APIs.

### W1-06 / [#6: Prompt IPC and n8n bridge](https://github.com/SUdokU23/Jarvis_Day-to-Day_Assistant/issues/6)

Priority P0. Dependencies: #1, #4. Proposed size M.

1. Register only the `send-prompt` handler; validate trusted sender, string type, trimmed non-empty content, and configured maximum length in main.
2. POST `{prompt,timestamp}` to the main-owned production webhook URL using an abortable timeout. Bound response handling and normalize the expected output.
3. Return a stable success/error envelope for validation, unavailable service, HTTP failure, timeout, invalid JSON, and malformed response. Log safe error metadata only.

Verification: boundary tests for invalid types/whitespace/length; mocked HTTP timeout/non-2xx/invalid payload; valid response normalization; untrusted sender and renderer-supplied URL cannot bypass controls. Use one normalization rule shared with #7 rather than inconsistent parsing in multiple layers.

### W1-07 / [#7: Composer and replies](https://github.com/SUdokU23/Jarvis_Day-to-Day_Assistant/issues/7)

Priority P1. Dependencies: #2, #6. Proposed size M.

1. Implement Enter-to-send, Shift+Enter newline, composition-event handling, and an immediate in-flight guard against duplicate sends.
2. Capture conversation and request IDs before awaiting the bridge; append replies to the originating conversation even if the user switches chats.
3. Reset loading in `finally`. Keep failed prompt text available for editing/retry without duplicating history entries; show actionable errors.
4. Render normalized output safely; handle supported string/object legacy payloads at the agreed normalization boundary, reject unsupported objects rather than rendering `[object Object]`.

Verification: duplicate-send, failure/retry, loading cleanup, conversation switch during request, multiline input, IME composition, and response-shape tests. Complete the actual live round trip after #9.

### W1-08 / [#8: Local model and readiness](https://github.com/SUdokU23/Jarvis_Day-to-Day_Assistant/issues/8)

Priority P0. Dependencies: #3. Proposed size S.

1. Document Ollama installation, `ollama pull llama3.2`, model listing, and a local invocation command; explain disk/memory needs after choosing the actual model variant.
2. Query the supported local model inventory API and check the configurable model identifier, accounting for canonical tags.
3. Distinguish server unavailable, model absent, and invocation failure; give model download instructions rather than silently initiating a large download.
4. Align configured model name with workflow setup so the UI cannot report readiness for one model while n8n uses another.

Verification: model-present/missing/unreachable cases; locally generated answer without cloud credentials; changing model configuration changes readiness and documented n8n selection. Do not assume a sub-second response on unknown hardware.

### W1-09 / [#9: n8n local AI workflow](https://github.com/SUdokU23/Jarvis_Day-to-Day_Assistant/issues/9)

Priority P0. Dependencies: #4, #8. Proposed size M.

1. Create POST Webhook `jarvis-prompt` → AI Agent with attached Ollama Chat Model → Respond to Webhook, using node versions supported by the selected n8n release.
2. Explicitly map `{{$json.body.prompt}}` to agent input, configure the local host/model, and map output to `{output:string}`. Keep this base workflow free of Gmail, browsing, filesystem and shell tools.
3. Use host loopback for the initial host-process topology. Document container-specific hostname differences as an alternative, not as the default.
4. Activate the production webhook and distinguish `/webhook/` from temporary `/webhook-test/`. Resolve any installed-version agent requirements before declaring the workflow importable.

Verification: direct POST with `{prompt,timestamp}` produces JSON output; missing model/unavailable Ollama fails intelligibly; full Electron path works; inactive/test-only workflows are diagnosed rather than mistaken for n8n server failure.

### W1-10 / [#10: Reusable workflow and documentation](https://github.com/SUdokU23/Jarvis_Day-to-Day_Assistant/issues/10)

Priority P1. Dependencies: #9. Proposed size S.

1. Export `workflows/base_agent.json` with compatible node schema and no credentials, tokens, execution history, pinned private data, or machine-specific secrets.
2. Document installation, import, credential setup if required by the selected node, model selection, activation, exact local endpoints, example request/response, and troubleshooting.
3. Explain how a reused external n8n instance is configured manually and how it differs from app-owned runtime data.

Verification: import into a clean, isolated n8n profile; configure local model; activate and run a direct POST followed by an app prompt. Inspect exported JSON for secrets and check contract matches #6/#9.

### W1-11 / [#11: Windows integration and shutdown verification](https://github.com/SUdokU23/Jarvis_Day-to-Day_Assistant/issues/11)

Priority P0. Dependencies: #5, #7, #9, #10; final gate also requires #12. Proposed size M.

1. Write `docs/SMOKE_TESTS.md` with prerequisites, exact commands, environment versions, expected outcomes, actual results, and cleanup observations.
2. Verify `npm run dev`, owned startup, ready badges, full renderer → IPC → n8n → Ollama → n8n → renderer path, and clean quit.
3. Exercise missing executable, failed service, missing model, inactive workflow, invalid response, and webhook timeout; confirm recoverable errors preserve user input.
4. Run owned-only, external-only, and mixed-ownership scenarios. Inspect Windows process trees before/after exit, including immediate quit during startup; prove independent services survive.
5. Add focused automated supervisor, bridge, and conversation race tests plus a deterministic integration fixture where useful. Keep real n8n/Ollama tests explicitly separate from mocks.

Acceptance evidence: every issue checklist mapped to passing evidence; no claim that an unrun Windows/hardware integration check passed. Record blockers and exact reproduction if local prerequisites prevent any case.

### W1-12 / [#12: Security and configuration hardening](https://github.com/SUdokU23/Jarvis_Day-to-Day_Assistant/issues/12)

Priority P0. Dependencies: #1, #6. Proposed size M.

1. Restrict navigation, window opening, privileged IPC senders, and exposed preload methods. Validate every privileged input and deny unexpected origins/channels.
2. Enforce context isolation, disabled Node integration, compatible sandboxing, safe Markdown/link behavior, and separate development/production CSP suitable for each loading mode.
3. Load built assets in packaged mode; bind managed services to loopback where supported and validate configured hosts. Document n8n authentication and workflow administration separately from the app's no-login UX.
4. Keep runtime secrets in local protected runtime storage, redact logs, ignore local data/config/secrets, and review workflow exports. Select any local webhook authentication supported by the installed version without exposing its secret to the renderer.
5. Verify supported configuration and feature availability in official version-matched docs. Do not disable n8n security using obsolete or unverified environment flags.

Verification: rejected navigation/window opening/unsafe URLs/untrusted IPC; inspected dev/prod CSP and BrowserWindow options; configured loopback bindings; no secret or prompt content in source/default logs; production renderer starts without Vite. Perform safeguards early and final audit before #11.

Implemented on `fix/12-electron-security` from updated `main` (`0f9c658`) with the pending #11 baseline through `1cc160b`. Both Windows Electron smoke commands passed with sandbox enabled and confirmed inline script policy, popup denial, and the preload allowlist. All 19 Node tests and the production build passed. Bridge tests covered sender and input validation, token forwarding to loopback, and safe authentication errors. Review confirmed the navigation and redirect handlers, managed loopback bindings, and credential-free workflow export. The token check used a loopback fixture. Publishing an authenticated workflow in a real n8n instance and installer validation remain unverified.

## Completion tracking and estimates

All 12 Week 1 GitHub issues (#1–#12) were verified closed on 2026-11-28. Issue #12 was already closed before this request. Live verification gaps remain as documented below.

GitHub confirmed the combined Week 1 PR [#25](https://github.com/SUdokU23/Jarvis_Day-to-Day_Assistant/pull/25) merged into `main` as `1640fa1` on 2026-11-21. GitHub shows all superseded PRs #13 through #24 as closed. Moving linked issues #1 through #12 to In Review is pending project board access. The merge records code delivery. The live n8n-to-Ollama webhook check passed, and full Electron round-trip verification remains open in the recorded evidence.

See [Windows smoke tests](SMOKE_TESTS.md) for completed checks and remaining live verification.

For each implemented issue, record its files/commit, checks run and outcomes, unresolved limitations, and any approved change in scope here or in linked verification records. After confirming a PR has merged, move its linked issue to In Review on the project board. A finished milestone requires all 12 issue acceptance checklists and a working clean-profile setup, not merely mocked tests or a successful renderer build.

## Week 2 backlog

Gmail assistance is Jarvis's first product use case. Gmail integration is required. The proposed first release covers read-only message search, thread summaries, and follow-up questions. Sending, drafts, and mailbox changes are deferred.

| Task | Priority | Dependencies | Acceptance check |
| --- | --- | --- | --- |
| [W2-01 Connect Gmail in n8n (#28)](https://github.com/SUdokU23/Jarvis_Day-to-Day_Assistant/issues/28) | P0 | #9, #12 | A real test account can search and retrieve threads with read-only OAuth. Disconnect and reconnect are documented. |
| [W2-02 Configure n8n conversation memory (#26)](https://github.com/SUdokU23/Jarvis_Day-to-Day_Assistant/issues/26) | P1 | #6, #7, #9 | Follow-ups retain bounded context within one chat. A second chat starts fresh. |
| [W2-03 Improve Gmail assistant prompts (#30)](https://github.com/SUdokU23/Jarvis_Day-to-Day_Assistant/issues/30) | P1 | #28, #26 | Summaries use retrieved mail, ambiguous requests get clarification, and missing access and no matches produce distinct responses. |
| [W2-04 Polish composer focus and thinking state (#29)](https://github.com/SUdokU23/Jarvis_Day-to-Day_Assistant/issues/29) | P1 | #2, #7 | Corner radius matches in idle and focus states. The animation follows the pending chat request and respects reduced motion. |
| [W2-05 Verify the Gmail assistant MVP (#27)](https://github.com/SUdokU23/Jarvis_Day-to-Day_Assistant/issues/27) | P0 | #28, #26, #30, #29 | Windows Electron completes a live Gmail search, summary, and follow-up through n8n and Ollama. Verify no matches, disconnected Gmail, and timeout. |

Issue #28 has a manual [Gmail verification workflow](../workflows/gmail_readonly.json) and [OAuth setup guide](GMAIL_SETUP.md) on `feat/28-gmail-readonly`. n8n 2.48.7 imported the workflow into a clean Windows profile, and all 20 existing desktop tests passed.

W2-02 (#26) was included in merged PR #32 alongside #38. All 20 Node tests, the production build, and both Windows Electron smoke modes passed. Isolated n8n 2.48.7 checks confirmed the five-exchange window, legacy caller isolation, and clearing memory on restart. Live Ollama `llama3.2` recalled a code word in the same chat and returned `NONE` in a fresh chat through the isolated webhook. See the Week 3 desktop retest below.

W2-03 started on `feat/30-gmail-assistant-prompts` from updated `main` (`1640fa1`) with both open prerequisite changes. Initial implementation `3d4c0db` is in [draft PR #33](https://github.com/SUdokU23/Jarvis_Day-to-Day_Assistant/pull/33). All 20 desktop tests, the production build, and both Windows Electron smoke modes passed. Isolated n8n 2.48.7 with live Ollama and synthetic mail confirmed a grounded lookup and distinct empty and unavailable replies. Clarification before search, follow-up query quality, and consistent reporting of snippet-only evidence remain open. See the follow-up blocker below.

W2-04 is implemented in `6ea8a27` on `feat/29-composer-thinking` from updated `main` (`1640fa1`), with [merged PR #34](https://github.com/SUdokU23/Jarvis_Day-to-Day_Assistant/pull/34). All 20 Node tests, the production build, and both Windows Electron smoke modes passed. The loopback fixture verified click and Tab focus geometry, reduced motion, switching chats during a request, and thinking status cleanup on success, HTTP error, and timeout. Manual screen-reader output remains unverified.

W2-05 started on `feat/27-gmail-mvp-verification` from updated `main`
(`1640fa1`) with the open Week 2 prerequisites applied. The integrated
Windows smoke checks passed in both launch modes. The issue branch includes
`docs/GMAIL_MVP_VERIFICATION.md` with evidence and the remaining live
test-mailbox cases. [Draft PR #35](https://github.com/SUdokU23/Jarvis_Day-to-Day_Assistant/pull/35)
targets main.

On 2026-12-05, the Gmail search workflow was published and confirmed active in
the Personal project on local n8n port 5678. Live checks confirmed the read-only
OAuth grant, an empty subject search, and retrieval of one inbox message with
incomplete evidence. Full desktop chat acceptance remains open.

On 2026-12-05, the user confirmed testing for PRs #31 and #34. GitHub
confirmed both merges into `main` and closure of issues #28 and #29. Moving
both issues to **In Review** on Project 3 is pending board access.

PR #32 merged and closed #38. PR #33 was closed without merging. PR #35 still conflicts with main. The exact-subject and empty-filter changes passed four focused checks and are in PR #35 at 53af439.

## Week 3 backlog

| Task | Priority | Dependencies | Acceptance check |
| --- | --- | --- | --- |
| [W3-01 View Gmail messages and threads in Jarvis chat (#36)](https://github.com/SUdokU23/Jarvis_Day-to-Day_Assistant/issues/36) | P0 | #28, #27, #30 | Search and open matching threads in Windows chat through local n8n with read-only OAuth. |
| [W3-02 Compose and send Gmail messages from Jarvis chat (#37)](https://github.com/SUdokU23/Jarvis_Day-to-Day_Assistant/issues/37) | P0 | #28, #36 | Preview, confirm, send, and verify a new message or reply with separately authorized Gmail send access. |
| [W3-03 Persist local Jarvis chat history (#38)](https://github.com/SUdokU23/Jarvis_Day-to-Day_Assistant/issues/38) | P1 | #26 | Restore saved chats and messages after restarting Windows Electron. Continue a restored chat with bounded context and keep new chats isolated. |

On December 12, PRs #32, #41, #39 and #40 merged in that order. Project 3 updates are pending board access.

W3-01 [#36](https://github.com/SUdokU23/Jarvis_Day-to-Day_Assistant/issues/36)
merged in PR #39. Explicit Gmail searches and
local thread opening bypass model recall. On 2026-12-11, the Windows desktop retrieved a single-message synthetic
thread through the published n8n workflow and Gmail. Expansion, same-chat
`/gmail open 1` and fresh-chat isolation passed. A separate webhook search
returned no matches as expected. On 2026-12-11, the user confirmed that
expanding a separate live two-message thread and using `/gmail open 1`
both showed the original before the reply. Natural-language follow-up
remains separate under #30 and #27.

W3-02 (#37) received user sign-off for review on 2026-12-12 in the workspace.
[PR #40](https://github.com/SUdokU23/Jarvis_Day-to-Day_Assistant/pull/40) merged after #39. See [Gmail setup](GMAIL_SETUP.md#compose-and-reply-in-windows-chat-37). The combined branch passed 29 Node tests, the production build, Windows smoke testing and a simulated Gmail UI check.
On 2026-12-11, 28 tests, the build, both Windows smoke modes, simulated
Electron UI and isolated n8n checks passed. On 2026-12-12 the user shared
a live Jarvis search showing the self-addressed test message and Reply
button. A second search showed the original and reply in one thread in
chronological order. Live reply threading passed. The user reported no
message after cancellation. Confirm the Sent folder was checked. The user
confirmed the live subject-edit test passed on 2026-12-12. Jarvis found the
message under its revised subject. Inbox delivery was not checked separately.
Duplicate confirmation and authorization failures were tested with fixtures.

W3-03 (#38) restores completed text exchanges and sends up to five recent exchanges to the model. Gmail search results and their queries stay in memory only.

Manual checks on 2026-12-12 confirmed transcript restoration,
new-chat isolation and Gmail composer cancellation in the combined preview.
The live Jarvis Local AI workflow now separates general chat from Gmail and
reads recent desktop history. Authenticated webhook executions 85–88 passed
recall and isolation without Gmail tool use. After publication the user confirmed
that Jarvis recalled purple in the same desktop chat without mentioning Gmail.
Syncing the live routing changes to the repository export remains open.

The user confirmed completion of desktop testing for conversation deletion
on 2026-12-12. [PR #41](https://github.com/SUdokU23/Jarvis_Day-to-Day_Assistant/pull/41)
merged after #32.

The sidebar trash button removes one conversation and its draft from local
Jarvis history after confirmation. A pending reply disables deletion for
that chat. Removing the last chat creates a new conversation. Gmail and n8n
execution records are unaffected.

### Gmail follow-up retest for [#30](https://github.com/SUdokU23/Jarvis_Day-to-Day_Assistant/issues/30)
The exact-subject lookup and no-match tests passed. An earlier follow-up
generated an empty `subject:` filter despite active conversation memory.
On 2026-12-12 the user verified the lookup, summary and correct room
follow-up in two separate chats. Before the second lookup, the new chat
correctly reported no demo information without revealing the room.
The repeated recall and isolation checks passed on the local setup.
The transcripts do not identify which change fixed the observed behavior.
Disconnected Gmail and live timeout recovery remain unverified for #27.

## Week 4 merge verification (2026-12-19)

GitHub confirmed #48, #52, #51, #53, #49 and #50 merged in that order. Main at 591c56a matched the tested tree. All 87 tests, the production build and both Windows Electron smoke modes passed. The smoke tests used fixture webhooks. The user confirmed live Week 4 acceptance. Integration checks covered note isolation for web and news and private search titles.

GitHub closed #43, #46 and #47. Issues #44 and #45 remain open. Project 3 access was unavailable. Check #43 through #47 and move only Backlog items to In Review, then verify. PR #35 retains the Gmail work from closed PR #33 in commit 3d4c0db. Resolve its conflicts and verify disconnect and timeout recovery before completing #27.

## Week 4 acceptance criteria

These criteria were set on December 12. The verification record above and the implementation notes below describe what shipped.

| Ticket | Priority | Size | Depends on |
| --- | --- | --- | --- |
| [W4-01 Give Jarvis a consistent identity (#43)](https://github.com/SUdokU23/Jarvis_Day-to-Day_Assistant/issues/43) | P0 | S | Current prompt workflow |
| [W4-02 Search and summarize up to five results (#44)](https://github.com/SUdokU23/Jarvis_Day-to-Day_Assistant/issues/44) | P0 | L | Free provider feasibility check below |
| [W4-03 Summarize recent news from one publisher (#45)](https://github.com/SUdokU23/Jarvis_Day-to-Day_Assistant/issues/45) | P1 | M | W4-02 retrieval and citations |
| [W4-04 Save compact conversation notes locally (#46)](https://github.com/SUdokU23/Jarvis_Day-to-Day_Assistant/issues/46) | P1 | M | Merged #38 and deletion in PR #41 |
| [W4-05 Continue a new chat from selected notes (#47)](https://github.com/SUdokU23/Jarvis_Day-to-Day_Assistant/issues/47) | P1 | S | W4-04 and W4-01 |

### W4-01 Give Jarvis a consistent identity

- Add a shared system instruction at the model boundary. Keep the original user request intact. Describe Jarvis as a concise, practical day-to-day assistant who names sources, admits uncertainty and asks before sending mail. Supply only currently available capabilities.
- Ask “Who are you?” and “How can you help?” in a fresh chat and a restored chat. Both identify Jarvis and give accurate examples without invoking tools. A direct question about the underlying model gets an accurate answer when known. Changing the configured model leaves the identity instruction intact.

### W4-02 Search and summarize up to five results

See the [original search design](W4-02.md), [provider results](SEARCH_TRIAL.md) and [retrieval evidence](ARTICLE_RETRIEVAL.md). TechCrunch passed the restricted search trial. The publisher candidates below reflect the original plan.

- First demonstrate that a free search provider can return ranked links and support a publisher restriction within one request. Record sample results and limitations. If that fails, evaluate a publisher feed for W4-03 separately and flag general search as blocked.
- For an explicit web request, send only the search terms and requested filters through n8n. Default to five results. Honor smaller positive limits and cap larger requests at five. Inspect only the first N ranked entries, with no pagination or replacement queries. Deduplicate before fetching articles.
- Support general search and an approved-publisher mode. Start with The New York Times and The Telegraph as candidates. Validate the publisher host before fetching and on redirects. Never widen a restricted search silently. Treat retrieved text as evidence only, with no authority to run tools or access Gmail.
- Return one short synthesis with inline links. Identify snippet-only evidence and inaccessible articles. Distinguish no matches from provider failure. Test eight ranked entries with a unique claim in sixth place. No request or claim may use that entry. Repeat with N set to two, duplicates, an off-domain redirect and a timeout.

### W4-03 Summarize recent news from one publisher

- For “What did The Telegraph report on AI today?”, apply the publisher, optional topic and requested time window before summarizing. Default to the past 24 hours. Interpret “today” using the user's local calendar day.
- Return up to five distinct stories, newest first, each with a headline, publication time, link and one-sentence takeaway. Label the coverage window. Exclude undated stories from time-limited results. Never infer full article details from a headline or bypass a paywall.
- Test mixed publishers, duplicate coverage, a previous-day story, an unavailable article and an empty window. Report partial coverage clearly and never fill gaps from another outlet.

### W4-04 Save compact conversation notes locally

- Refresh one local note per conversation after each completed exchange so switching chats or quitting requires no explicit end action. Keep up to 150 words covering confirmed preferences, decisions and open tasks. Exclude secrets, raw mail, fetched page text and unsupported assistant guesses.
- Show the note with its source chat and allow review, correction and deletion. Preserve user corrections on refresh. A failed refresh leaves the transcript intact and marks older notes as stale.
- Verify after relaunch that a changed decision replaces the old one and retries create no duplicates. Deleting the source chat removes its note. A pending refresh cannot recreate a deleted note.

### W4-05 Continue a new chat from selected notes

- Offer “Use notes from…” in a new chat. Preview the selected note and identify its source. Pass only the approved note as background context, separate from system instructions and the active chat's five recent exchanges. Keep it out of external search queries.
- Save a preference in chat A and restart. A fresh chat B should have no knowledge of it. After selecting A's note, B can recall it. Detaching or deleting the note prevents future injection. Explain that text already copied into B's transcript remains there.

### Week 4 verification scope

For Windows Electron checks with local n8n and the configured model, record live publisher availability separately from controlled ranking and failure tests. Include ordinary chat, same-chat recall, fresh-chat isolation and Gmail confirmation. Track remaining Gmail and memory checks under #26 and #27.

## Week 4 publisher news

W4-03 [#45](https://github.com/SUdokU23/Jarvis_Day-to-Day_Assistant/issues/45)
started 2026-12-19 from refreshed main 23af34f. Branch feat/45-publisher-news
fast-forwarded to the #49 dependency c9a9fd7 before implementation. PR #50 merged after #49.

Implemented the confirmed question and /news flow for The Telegraph and TechCrunch.
See README for window and evidence limits. Build, 50 desktop and 13 module tests
passed. Fixtures cover mixed hosts, duplicate URLs and headlines, missing evidence,
previous-day and undated results, empty windows, sorting and citation validation.
Isolated n8n privacy checks passed with 12 fixture searches and eight model calls.
Soft-deleted rows still retained synthetic webhook data.

Windows Electron with isolated n8n and live local llama3.2 passed the Telegraph
question with simulated confirmation and a fixture provider. After building, run
`node scripts/web-privacy-smoke.cjs ../.tools/n8n-2.48.7/node_modules/n8n/bin/n8n node_modules/electron/dist/electron.exe`
with ELECTRON_RUN_AS_NODE unset. Omit the Electron argument for the privacy suite.

Live availability on 2026-12-19 was limited. Public homepage GETs returned HTTP
402 for The Telegraph and 403 for TechCrunch. This does not establish Tavily
coverage. Those probes did not use Tavily.

On 2026-12-19 Windows Electron submitted two approved Basic Tavily searches
through isolated local n8n with the #45 workflow, simulated confirmation and
the configured llama3.2 endpoint. Each provider request restricted the domain
and searched the past week. Jarvis applied the exact local window before inference.

| Query | Europe/Sofia window | Live HTTP 200 results | Desktop |
| --- | --- | --- | --- |
| The Telegraph AI | Dec 19 midnight to 05:19:14 | Zero results | Partial coverage, no dated excerpts, zero links |
| TechCrunch latest news | Dec 18 05:19:21 to Dec 19 05:19:21 | One category page, /category/security, Dec 17 13:45 UTC | Excluded as outside the window and not an article, zero links |

Both empty states passed. Neither response establishes that the publisher
posted nothing. Neither reached Ollama. A live qualifying story and rendered
citation remain unverified. The personal workflow was unchanged.

### #45 coverage follow-up, 2026-12-19

Manual testing found that a broad 24-hour TechCrunch search returned nothing
while a seven-day AI search surfaced a recent Anthropic article. The original
workflow requested ten candidates for the entire week, regardless of the window.
Regression tests reproduced the week filter and dropped rank eleven.

The fix asks for up to 20 dated results with a day, week or UTC date range,
then applies exact local bounds to those results and the same publisher's RSS.
Fixed feeds use pinned public IPv4, TLS, a five-second deadline, a 1 MiB ceiling
and no redirects. Both sources use the same headline, date, topic and evidence
checks. Prefer standalone excerpts and deduplicate before choosing five stories.

Windows Electron, isolated n8n and live llama3.2 with an empty fixture search
and live RSS rendered five linked TechCrunch stories in 24 hours and one linked
Telegraph story yesterday. A separate feed check found the reported Anthropic
story first for TechCrunch yesterday. No new Tavily searches were made.
Live provider support for the revised filters remains unverified. Feed freshness
and topic coverage vary. A specific article can fall outside the newest five.

### #45 summary follow-up, 2026-12-19

Manual results included a sentence cut at “U.S.”, context-dependent openings,
contrary background for the Casado story, incidental Anthropic mentions and
inconsistent publisher suffixes. Regression tests reproduced these cases.

Combine up to three eligible sentences for each normalized URL. Prefer RSS
at equal publication times. Require a topic match in the headline or lead,
drop dependent openings, join initialisms and remove publisher suffixes.
Ollama now receives the title and attributed evidence for each story ID. It
can shorten a sentence or omit an unsupported story. Check word order,
quantities, names, negations and common qualifiers before displaying a rewrite.
Keep source URLs and times outside the model. Revalidate and renumber results
after omissions. A rejected rewrite falls back to the same story's evidence.
These are conservative English heuristics. They may discard valid sentences
or retain a misleading one. They do not prove semantic agreement.

The local llama3.2 replay used the pasted excerpts with synthetic article URLs,
not the original provider responses. The targeted Anthropic results excluded
the incidental Google and Goodfire matches. Casado's view survived the replay.
Some model drafts mixed stories or ended mid-sentence and triggered fallback.
Build, 59 desktop and 15 module tests passed. With live RSS and an empty
Tavily fixture, Windows Electron, isolated n8n and llama3.2 displayed five
TechCrunch links and one Telegraph link. The EFF takeaway described the
extension without truncation. No new Tavily searches.

## Week 4 search

W4-02 [#44](https://github.com/SUdokU23/Jarvis_Day-to-Day_Assistant/issues/44) started on
`feat/44-web-search` from refreshed main `23af34f`. The [provider trial](SEARCH_TRIAL.md)
ran against controlled responses in isolated n8n and live Tavily on 2026-12-18.
General ranking and a separate TechCrunch news query passed the provider check.
Only dated article paths on techcrunch.com qualified. The four original publishers
remain unavailable. [Bounded article retrieval](ARTICLE_RETRIEVAL.md) passed
the five-target isolated n8n test on 2026-12-18. Live Built In extraction worked.
TechCrunch refused full article access and requires snippet fallback when available.

On 2026-12-19, [web command routing](../README.md#web-search-preview) reached
the authenticated n8n workflow on the #44 branch. The desktop sends only terms,
limit and optional publisher. Results render as session-only plain text.
Isolated n8n 2.48.7 used fixture credentials, a loopback provider and controlled
DNS to exercise snippet fallback. Eight entries yielded five or two results.
Provider requests contained the expected filters and no Jarvis token or chat
context. Empty and HTTP 429 replies produced distinct states. A bad token
and an extra history field both stopped before search. The latter returned
HTTP 500 from n8n validation. No live Tavily call or personal deployment.

All 42 desktop tests, seven article tests, the production build and both
Windows Electron smoke modes passed. Electron logged cache access warnings.
The fixture checked inert snippets, saved-history exclusion and ordinary chat
after reload. Time-windowed news belongs to #45.

On 2026-12-19, [step 3](ARTICLE_RETRIEVAL.md#synthesis-and-citations) added
structured Ollama summaries and numbered citations. Isolated n8n with a fixture
provider, controlled DNS and live llama3.2 returned the expected opening time
and admission fee with ranks 1 and 2. A separate live Ollama check preserved
nonconsecutive ranks 1 and 3. No new Tavily searches or personal deployment.

All 46 desktop tests and 11 article tests passed. The production build, both
Windows Electron smoke modes in fresh profiles and the five-target n8n HTTPS
fixture passed. Electron checked the exact destination with a mock browser
opener. Tests cover invalid model replies, inaccessible ranks, wrong frames,
cross-window and expired links and cancellation during DNS.

Step 4 on 2026-12-19 covered [privacy and failure handling](SMOKE_TESTS.md#web-search-privacy).
Invalid input now returns a static HTTP 400. Provider and model errors fail closed.
47 desktop tests, 11 module tests, build, both Windows smoke modes, restart and
isolated n8n checks passed. The desktop excludes web exchanges from history,
but n8n 2.48.7 retained the incoming token and query in soft-deleted execution
rows. The composer warns about query retention. Protect the n8n profile and
backups. Step 4 used no personal deployment or Tavily calls.

Step 5 passed [live Windows checks](SMOKE_TESTS.md#live-web-search-on-windows)
on 2026-12-19. Published the separate web workflow on local n8n. Two Tavily
Basic searches exercised general and restricted results with local llama3.2.
Chrome opened a citation. Restart, chat isolation and simulated Gmail cancellation
passed. Summaries repeated the first source. Issue #44 remained open after PR #49 merged.

On 2026-12-19 the #44 follow-up prompted for distinct facts and filtered
repeated sentences after validating every citation. Two new regression tests
failed before the fix. All 13 module tests, 47 desktop tests and the build
passed afterward. Replaying the reported AI example as three excerpts with
local llama3.2 kept one definition and one detail at ranks 1 and 3. The local
n8n module was updated and readiness returned 200. No new provider request
was made. Differently worded paraphrases may still repeat an idea.

## Week 4 identity

[W4-01 #43](https://github.com/SUdokU23/Jarvis_Day-to-Day_Assistant/issues/43)
on `feat/43-jarvis-identity` adds a shared system message to the tool-free
agent in `workflows/base_agent.json`. It reads the configured model name
without changing the user message, transcript or Gmail routes.
See [workflow setup](N8N_WORKFLOW.md#jarvis-identity) for upgrade steps.

The production build and 30 Node tests passed. The new identity check fails
on the original export because the system message is absent. Gmail routing
and send confirmation passed with fixtures. No live mail was sent.

On 2026-12-18 a hidden Windows Electron window used the built renderer,
preload and prompt bridge with isolated n8n 2.48.7 and live Ollama
`llama3.2`. Both questions identified Jarvis in fresh chats and after
reloading saved history. Help gave summary and drafting examples. Jarvis
named the model correctly and answered 12 + 5 correctly, though it repeated
its introduction. A second workflow with a test model name changed only
the name in the captured instruction. No second model was installed.
The existing personal n8n workflow was left unchanged.

### W4-01 follow-up · Current chat request (2026-12-19)

Branch `fix/43-current-turn` starts at refreshed main `23af34f` and includes
the identity prerequisite from PR #48 (`a4b2fe8`). PR #52 merged after #48.
The [chat workflow](N8N_WORKFLOW.md#jarvis-identity) now handles standalone
updates separately from quoted follow-up context. The changes apply to the
tool-free agent only.

The original Windows Electron replay against local n8n reproduced the
MongoDB correction in response to “TODO: Prepare the presentation.” Both
new prompt regression tests failed against the earlier export. All 33 Node
tests passed after the fix, including an additional decision recall test.
Isolated n8n 2.48.7 with llama3.2 at temperature zero passed the six reported
turns, latest decision, identity, help, model and code word checks.
“What was my latest decision?” returned Redis. A topic-specific variant
asking for the latest database decision produced older choices in trials.
The prompt keeps the full set of user statements for topic questions because
the most recent choice may concern a different subject.

After backing up both versions, updated only the General Chat prompt and
system message on the local workflow. Compared the published export with
the expected nodes, connections and settings. The live authenticated webhook
passed the same 12 checks through the built #46 renderer, preload and bridge
in a temporary Windows Electron profile, including code word recall after
reload. No service restart or live mailbox operation was needed.

## Broader architecture follow-up

- Local faster-whisper recording/transcription, microphone permissions, hardware benchmarks, and model distribution.
- Two-step summary export to `.docx` or `.txt`, safe destination handling, and controlled Notepad launch.
- Installer, runtime/model distribution strategy, update/uninstall behavior, and production packaging validation.
- Settings persistence and retention policy if required. Local chat persistence is tracked in #38.

These need their own issues and acceptance criteria before being treated as committed implementation scope. The architecture mentions `/webhook/prompt`; current #6/#9 explicitly specify `/webhook/jarvis-prompt`, which this milestone uses.

## Week 4 · W4-04 · Local conversation notes (#46)

Implemented on `feat/46-conversation-notes` from refreshed main `23af34f`.
The renderer saves a single optional note in each existing chat history entry.
After a successful text exchange it considers only the new user statement.
There is no second model call, transcript backfill or automatic cross-chat injection.
Open **Note** in the chat header to review, copy, correct or delete it.
Deleting a note clears it until a future qualifying exchange. Deleting the
chat removes both. A pending reply respects intervening edits and deletion.

Try “I prefer short answers. Decision: color is blue. TODO: review slides.”
Then send “Decision: color is green” and “Done: review slides”.
Unqualified decisions and preferences each have one slot. Use named subjects
to retain several. Edited lines stay pinned. Older automatic lines drop off
at 150 words or 2,000 characters. If pinned lines leave insufficient room,
the previous note is marked stale and the exchange still saves.

Extraction recognizes explicit English forms in `src/notes.mjs`. It skips
questions, multiline pastes, unrecognized sentences and common sensitive
patterns. Tool replies and assistant text never enter extraction. Filters
can miss unlabeled secrets or reject benign phrases. Avoid entering sensitive
data. Notes share the local transcript's storage and deletion limitations.

Verification on Windows, 2026-12-19

- Production build and 35 Node tests passed, including six note tests.
- A temporary hidden Electron 45.3.2 harness used the built UI, sandboxed
  preload, real prompt bridge, local authenticated n8n and Ollama llama3.2.
  Send blue, green and green again. Relaunch with the same temporary profile
  and verify just one green decision. Correct it to gold and add a task.
  Fill all 150 words manually and verify another task marks the note stale
  with all ten messages intact. Delete the note while waiting for a reply,
  verify twelve messages and no note, then add a decision and delete the chat.
  All passed. The harness omitted service status IPC. The regular built and
  development smoke tests cover the badges separately.

## Week 4 · W4-05 · Continue from selected notes (#47)

Created `feat/47-selected-notes` from freshly pulled main `23af34f`.
PR #53 merged after its prerequisites #51, #48 and #52.

In a new or existing chat, choose **Use notes from…**, select another
conversation, review its note and choose **Use this note**. Approval lasts
for this chat and this version of the source note in the current session.
Detach, replacing or deleting the note, deleting its chat or restarting
ends approval. A reply already requested can still arrive. The transcript
retains any text copied into it.

Windows verification on 2026-12-19 used a temporary Electron profile and an
isolated n8n 2.48.7 workflow with local llama3.2. Save “I prefer marigold tea.”
in A and restart Electron. Ask “What is my preferred tea?” in A, fresh B,
B with A approved and fresh C. Replies recalled marigold only in A and
approved B. IPC inspection confirmed no note on subsequent sends after
detach and after reattaching and deleting A's note. Personal n8n unchanged.
After integration, loopback tests verified that web and news requests omit approved notes, chat history and conversation IDs.

## Resume instructions

Read workspace `AGENTS.md` and `MEMORY.md`, then recheck the live issue and any prerequisite PRs. For each issue, fetch origin, switch to `main`, and run `git pull --ff-only origin main`. Branch from that updated `main`, implement and verify, then push and open a draft PR targeting `main`. Preserve the root architecture specification. Do not begin Gmail/search/voice/export work by inferring it from placeholders. Keep main/preload security and owned/external runtime separation intact throughout.
