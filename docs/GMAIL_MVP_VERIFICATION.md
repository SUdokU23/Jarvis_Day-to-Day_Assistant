# Week 2 Gmail MVP verification

Use a dedicated Gmail test mailbox and an isolated Windows n8n profile. Follow
the [Gmail setup](GMAIL_SETUP.md) to publish both workflows, configure webhook
Header Auth, and select the test account's Google OAuth2 credential in both Gmail
nodes. Confirm that the granted Gmail scope is exactly
`https://www.googleapis.com/auth/gmail.readonly`. Both nodes should send only
`GET` requests to the Gmail threads endpoints.

Run the [automated Windows checks](SMOKE_TESTS.md#automated-checks) first. Then
launch the regular Electron app with `npm.cmd run dev`, with
`JARVIS_N8N_PORT` pointing to the test profile and
`JARVIS_N8N_WEBHOOK_SECRET_FILE` pointing to its token file. Wait for n8n
and Ollama to report Ready. The `--smoke-test` launch uses a fixture webhook.

## Live acceptance

Seed one thread titled **Jarvis OAuth smoke** with two synthetic messages.
Put a distinctive time in the first message and a different, distinctive room
in the second. Record the test sender and dates.

| Case | Action in Windows Electron | Expected result |
| --- | --- | --- |
| Lookup and summary | Ask Jarvis to find the test thread by subject and exact sender, then summarize it and include the source details. | The reply reflects both messages and includes subject, sender, and date when available. |
| Same-chat follow-up | Ask “Which room was it in?” in the original chat. | Jarvis uses the context of the previous lookup and gives the room from the thread. |
| Fresh-chat isolation | Create a new chat and ask “Which room was it in?” without mentioning the thread. | Jarvis asks for context and does not reveal the distinctive room or prior thread details. |
| No matches | Ask for a unique subject absent from the test mailbox. | Jarvis reports that no messages matched. |
| Disconnected Gmail | Revoke only the dedicated test account's OAuth grant, then repeat the exact lookup in a new chat. Reconnect and repeat afterward. | Jarvis reports Gmail unavailable after revocation. Lookup succeeds again after reconnecting. |
| Webhook deadline and recovery | In the isolated profile, temporarily insert an n8n Wait node for 130 seconds immediately before Respond to Webhook. Publish, submit a matching lookup, then remove the delay and republish. Retry after the delayed run ends. | At the desktop's 120-second deadline, thinking clears, an error appears, and the draft stays editable. The restored workflow answers on retry. |

The delay exercises Electron's upstream deadline through n8n. To check a Gmail
request timeout separately, point the search node in a disposable copy at a
local HTTP fixture that delays its response beyond the node's 15-second
timeout. Remove OAuth from that copy before sending any request to the
fixture. A timed-out search should produce the Gmail unavailable result.

Record each case's result, app revision, n8n and Ollama versions, and model.
Use synthetic excerpts for evidence and omit tokens and credential values.

## Initial verification

- The 20 Node tests, production build, and both Windows Electron smoke modes
  passed. The smoke checks use a loopback webhook and cover timeout, draft retention, retry,
  reply routing, conversation IDs, and thinking status cleanup.
- Workflow inspection confirmed that both exported Gmail HTTP nodes use GET
  and Gmail thread endpoints with Google OAuth2. The actual
  Google-granted scope still needs to be confirmed in the test profile.
- An isolated n8n 2.48.7 webhook with live Ollama `llama3.2` and a synthetic
  Gmail fixture returned the correct demo time, sender, and room, recalled the
  room in a follow-up, and reported no matching mail for an empty result. The
  initial summary omitted the exact date. The follow-up added an unsupported
  date filter, and an ambiguous sender request triggered a search before
  clarification. Those model behaviors remain open under #30.
- The fixture script stopped at its wording assertion for the empty result,
  even though the reply explicitly said no emails matched. The remaining
  fixture scenarios did not run in this pass.
- The live mailbox cases remain open. No dedicated Gmail test mailbox was
  connected for this pass.
