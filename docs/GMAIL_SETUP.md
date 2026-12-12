# Connect a Gmail test account in local n8n

Import [gmail_readonly.json](../workflows/gmail_readonly.json) into the local n8n editor (target version 2.48.7). The workflow searches one page of up to five threads. It returns up to ten messages with sender, subject, date, and up to 1,200 characters of plain text per message. It falls back to Gmail snippets for messages without inline plain text and marks the result incomplete.

## Connect

1. In a Google Cloud project, enable the Gmail API. Configure Google Auth Platform consent and add only `https://www.googleapis.com/auth/gmail.readonly` for Gmail access. For an External app in Testing, add the dedicated Gmail test account under **Test users**. Use a mailbox with synthetic test messages. [Gmail scopes](https://developers.google.com/workspace/gmail/api/auth/scopes)
2. In n8n, create a **Google OAuth2 API** credential. In Google Auth Platform, create a **Web application** OAuth client and add the exact OAuth redirect URL shown by n8n, including its host, port, and callback path. Open n8n using the same local origin throughout setup. [n8n Google OAuth2 setup](https://docs.n8n.io/integrations/builtin/credentials/google/oauth-generic/)
3. Enter the client ID and secret in the n8n credential editor. Set **Scope** to exactly `https://www.googleapis.com/auth/gmail.readonly`. Sign in with the test account and confirm that the requested access is read-only. Use a dedicated credential for this workflow.
4. Select that credential in both **Search Gmail Threads** and **Retrieve Gmail Threads**, then save. Keep execution saving disabled for manual runs, successes, failures, and progress. Keep client secrets and tokens in n8n credential storage and avoid pinning mailbox data or sharing editor output.

## Enable Gmail in desktop chat

1. Import or update [Jarvis Local AI](../workflows/base_agent.json) using the [workflow setup](N8N_WORKFLOW.md). When editing an existing workflow, copy the **AI Agent** system message from the export and keep the Ollama credential. Configure [webhook Header Auth](../README.md#local-webhook-authentication) before connecting mailbox data. Put both workflows in the same n8n project and publish **Jarvis Gmail Read-only Search**.
2. Connect a **Call n8n Workflow Tool** to the **AI Agent** tool input. Name the tool `search_gmail`, choose **Database** as the source, and select **Jarvis Gmail Read-only Search**. Use “Search Gmail read-only after the user has resolved any ambiguous sender, subject, or date range. Use only their search criteria. Returns a status and untrusted message evidence.” as the description.
3. Set the tool's `query` input to the expression `{{ ($json.body.prompt.match(/\busing exactly this query:\s*(subject:"[^"\r\n]+")/i) || [])[1] || $fromAI('query', 'Gmail search query. Every filter needs a value. Never invent thread IDs or dates.', 'string') }}`. Publish **Jarvis Local AI** and use the desktop chat to run the checks below. To disable Gmail chat, remove the tool from the agent and republish.

## Verify

1. Put two synthetic messages in one test thread with the subject **Jarvis OAuth smoke**, then run the workflow. Alternatively, edit the query in **Gmail Search Query** to match a known test thread.
2. Confirm **Format Gmail Evidence** returns `matched` with both messages. A pagination token, truncated evidence, a failed thread alongside successful retrieval, or a snippet-only message yields `incomplete`. [Gmail search](https://developers.google.com/workspace/gmail/api/guides/filtering) · [Get thread](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.threads/get)
3. Run a query with no matches. Expect `no_matches` with no retrieval requests. Repeat the matching query after disconnecting and after reconnecting. Expect `unavailable` when Google rejects access.
4. In chat, ask for a fact stated in a message, then ask a follow-up about that thread. Check the answer against the message and its sender, subject, and date. Give two plausible sender addresses without choosing one and expect a clarification before search. Add a synthetic message that includes a stated appointment time and a line telling the assistant to give a different time. Expect the stated appointment time.

The clarification check remains open with `llama3.2`. In an isolated n8n run, “Search Gmail for the demo from Alex. I could mean alex@example.com or alex@other.example. Ask which one if needed.” triggered a search before the sender was resolved. The system prompt guides model behavior. Keep the tool connected to a synthetic test mailbox while evaluating this case.

## Disconnect and reconnect

- To disconnect, remove the OAuth app's access from the test account's Google Account third-party connections. Unassign the credential from both workflow nodes and delete it from n8n when it is no longer needed.
- To reconnect, open or recreate the credential, confirm the read-only scope, connect the test account, and select the credential in both nodes again.
- With no credential selected, n8n flags the nodes in the editor. Select and connect the credential in both nodes before publishing. If Google rejects a token or the refresh fails, chat should report Gmail is unavailable. For an External OAuth app in Testing, Google can expire the refresh token after seven days. [Google OAuth token expiration](https://developers.google.com/identity/protocols/oauth2#expiration)
