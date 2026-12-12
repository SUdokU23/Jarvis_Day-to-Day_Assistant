# Connect a Gmail test account in local n8n

Import [gmail_readonly.json](../workflows/gmail_readonly.json) into the local n8n editor (target version 2.48.7). The workflow runs manually in the editor. It searches one page of up to five threads and retrieves the full messages for each returned thread. The desktop chat continues to use the Week 1 workflow.

## Connect

1. In a Google Cloud project, enable the Gmail API. Configure Google Auth Platform consent and add only `https://www.googleapis.com/auth/gmail.readonly` for Gmail access. For an External app in Testing, add the dedicated Gmail test account under **Test users**. Use a mailbox with synthetic test messages. [Gmail scopes](https://developers.google.com/workspace/gmail/api/auth/scopes)
2. In n8n, create a **Google OAuth2 API** credential. In Google Auth Platform, create a **Web application** OAuth client and add the exact OAuth redirect URL shown by n8n, including its host, port, and callback path. Open n8n using the same local origin throughout setup. [n8n Google OAuth2 setup](https://docs.n8n.io/integrations/builtin/credentials/google/oauth-generic/)
3. Enter the client ID and secret in the n8n credential editor. Set **Scope** to exactly `https://www.googleapis.com/auth/gmail.readonly`. Sign in with the test account and confirm that the requested access is read-only. Use a dedicated credential for this workflow.
4. Select that credential in both **Search Gmail Threads** and **Retrieve Gmail Threads**, then save. Keep execution saving disabled for manual runs, successes, failures, and progress. Keep client secrets and tokens in n8n credential storage and avoid pinning mailbox data or sharing editor output.

## Verify

1. Put two synthetic messages in one test thread with the subject **Jarvis OAuth smoke**, then run the workflow. Alternatively, edit the query in **Gmail Search Query** to match a known test thread.
2. Confirm **Search Gmail Threads** returns that thread ID and **Retrieve Gmail Threads** returns the same ID with both messages. A response containing `nextPageToken` indicates more results are available. This workflow retrieves only the first page. [Gmail search](https://developers.google.com/workspace/gmail/api/guides/filtering) · [Get thread](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.threads/get)
3. Run a query with no matches. Expect no thread IDs and no retrieval requests. Repeat the matching query after disconnecting and after reconnecting to verify both paths.

## Disconnect and reconnect

- To disconnect, remove the OAuth app's access from the test account's Google Account third-party connections. Unassign the credential from both workflow nodes and delete it from n8n when it is no longer needed.
- To reconnect, open or recreate the credential, confirm the read-only scope, connect the test account, and select the credential in both nodes again.
- With no credential selected, n8n flags the nodes in the editor. Select and connect the credential in both nodes before running. If Google rejects a token or the refresh fails, the workflow stops with a reconnect instruction. For an External OAuth app in Testing, Google can expire the refresh token after seven days. [Google OAuth token expiration](https://developers.google.com/identity/protocols/oauth2#expiration)

## Search and open threads in desktop chat

Import `workflows/gmail_chat.json` alongside Jarvis Local AI. This separate
workflow handles only the explicit Gmail command. Keep n8n on loopback.
On **Jarvis Prompt**, select the Header Auth credential for
`X-Jarvis-Webhook-Token` matching the file configured by
`JARVIS_N8N_WEBHOOK_SECRET_FILE`. On **Search Gmail Threads** and
**Retrieve Gmail Threads**, select the same Google OAuth2 API credential
with only `gmail.readonly`. Publish the workflow and restart Jarvis if the
token configuration changed.

Try these searches in Windows chat with a synthetic test thread.

- `/gmail subject:"Jarvis OAuth smoke"`
- `/gmail from:alice@example.org`
- `/gmail after:2026/12/01 before:2026/12/12`

Expand a result or enter `/gmail open 1` in the same chat. Check message
order, sender, date, subject and snippet against the test mailbox. A new
chat must ask for a search before opening a result. Opening uses the latest
search snapshot in that conversation. Repeat the search to refresh it.

Search returns up to five threads and the first ten messages per thread.
Jarvis shows the first plain-text part (up to 3,000 characters), falling
back to the snippet for HTML-only mail. It never renders email markup.
Check that a nonexistent subject reports no matches, a broad search with
more pages reports incomplete results, and rejected OAuth credentials
produce a reconnect message. Keep real mailbox data out of test reports.

## Compose and reply in Windows chat (#37)

1. Update and republish the existing **Gmail Chat** workflow from
   [gmail_chat.json](../workflows/gmail_chat.json). Keep its read-only
   credential. Refresh the search in Jarvis to load the reply metadata.
2. Import [gmail_send.json](../workflows/gmail_send.json) separately.
   Bind **Confirmed Gmail** to the Jarvis Header Auth credential. Keep
   `/webhook/jarvis-gmail-send` local. Anyone with this token and endpoint
   access can submit mail. Never expose it as an AI tool.
3. Use a separate Google OAuth2 API credential on **Send Gmail** with only
   `https://www.googleapis.com/auth/gmail.send`. Follow the OAuth client
   steps above with a separate client and the same dedicated test mailbox.
   Check the account before publishing. Keep retries and execution saving
   disabled. Unpublish the send workflow and revoke its grant to disconnect.

Select **Compose Gmail** or expand a message and select **Reply**.
Reply uses Reply-To when present, otherwise From. Resolve ambiguous names
by entering explicit addresses. Check all recipients, including any suggested
by incoming mail. Replies preserve the thread subject and use the selected
message as the parent. Missing Message-ID or clipped headers disable replies.
See Google's [thread requirements](https://developers.google.com/workspace/gmail/api/guides/threads)
and [message format](https://developers.google.com/workspace/gmail/api/guides/sending).

### Dedicated mailbox acceptance check

- Use only an approved test recipient. Try an empty recipient and a name.
  Verify that neither reaches confirmation. Cancel a valid preview and
  verify no message in Sent.
- Cancel the native confirmation, edit the body and review again. Confirm
  the new text once. Check that repeated clicks create one message in Sent
  and that only the edited version arrives.
- Reply to a synthetic received message. Verify the recipient and check
  that Gmail groups the reply with the original thread.
- Disconnect the test send credential and verify the authorization error.
  Simulate a lost acknowledgment with a fixture. Check Sent before any new
  attempt. Jarvis does not retry or deduplicate separately composed mail.
