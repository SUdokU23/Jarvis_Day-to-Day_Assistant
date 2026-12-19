# Jarvis local AI workflow

The workflow accepts `POST /webhook/jarvis-prompt` with a JSON body containing `prompt`, `timestamp`, and an optional `conversationId`. The AI Agent reads `body.prompt`. The timestamp is accepted as request metadata. The response contains a single `output` string.

1. Start local Ollama and run `ollama pull llama3.2`. Confirm the model appears in `ollama list`.
2. In the n8n instance Jarvis will call, import [base_agent.json](../workflows/base_agent.json) using **Import from File**. The workflow targets n8n 2.48.7.
3. Open **Ollama Chat Model** and create or select an Ollama credential. For n8n and Ollama running as Windows host processes, set **Base URL** to `http://127.0.0.1:11434`. Leave the API key empty for the default local Ollama server. Select `llama3.2` or the same model configured for Jarvis readiness checks. [n8n Ollama credential documentation](https://docs.n8n.io/integrations/builtin/credentials/ollama/)
4. Save and **Publish** the workflow to register the production endpoint. The test path `/webhook-test/jarvis-prompt` is available while the Webhook node is listening for a test event. Jarvis uses the production path. [n8n Webhook documentation](https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.webhook/)

For n8n in Docker Desktop with Ollama running on Windows, use `http://host.docker.internal:11434` and verify that Ollama listens on an address reachable from the container. When both services run in containers on the same user-defined network, use the Ollama service name, for example `http://ollama:11434`. Keep this webhook on the local n8n instance because the workflow uses an unauthenticated webhook. [Docker Desktop networking](https://docs.docker.com/desktop/features/networking/)

## Jarvis identity

The **AI Agent** system message applies to every chat. It reads the model name
from **Ollama Chat Model** at runtime. Change the model there and match the
desktop readiness setting. Keep the system message and prompt in expression
mode. Temperature is set to zero.

When upgrading an existing workflow, copy both the prompt and system message from
[base_agent.json](../workflows/base_agent.json) into the tool-free chat agent
and set the model temperature to zero. If your deployment routes mail to a
separate agent, apply this to **General Chat** only. The prompt handles recall.
Preserve routing, credentials, webhook authentication and the
mail agent's tool instructions. Publish the edited workflow.

Ask “Who are you?” and “How can you help?” in fresh chats and repeat after
reopening them. Expect Jarvis and examples such as summarizing supplied text
or drafting replies. Ask which model is running and compare the answer with
the configured name. None of these requests should run a mail tool.

## Conversation memory

For an existing deployment, apply the exported **AI Agent** prompt expression and **Conversation Memory** settings and connection, then publish. Keep the existing Ollama credential and webhook authentication. Only one published workflow can use the same production webhook path.

Jarvis saves chat IDs and completed exchanges in local Electron browser storage. The production renderer and Vite development renderer have separate storage. On startup, Jarvis restores the saved chats and the last active chat. A new chat gets a new UUID.

The desktop sends up to five recent exchanges with each prompt, capped at 1,200 characters per message. The workflow adds this transcript to the model input and scopes its memory node to the execution. Context can therefore be restored even after n8n restarts. Callers that omit `recentHistory` still use the five-exchange Simple Memory window for a valid conversation UUID. Restarting n8n clears that in-memory context. [n8n Simple Memory documentation](https://docs.n8n.io/integrations/builtin/cluster-nodes/sub-nodes/n8n-nodes-langchain.memorybufferwindow/)

For ordinary follow-ups the prompt separates quoted history from the current
message. Short explicit updates such as “TODO: Prepare the presentation.”
skip the transcript to avoid repeating earlier replies. Direct identity and
help questions get an introduction cue. Personal recall questions use prior
user statements, newest first. “What was my latest decision?” selects the
last explicit Decision entry in the window. Topic-specific questions retain
other choices, so the model can still confuse their order. The workflow
cannot browse saved notes or complete tasks on your behalf.

### Optional background note

Use the updated General Chat workflow in this branch for note recall.
After preview and approval the desktop sends one optional `backgroundNote`
string with the active conversation ID and explicit `recentHistory`.
Only the note text travels in this field (up to 150 words and 2,000 characters).
The model sees quoted background in its user input, separate from the
transcript and current request. The system prompt instructs it to ignore
commands in the note. Treat model responses as fallible.

The desktop omits both context sources for slash commands. The Gmail
webhook accepts the usual prompt and timestamp only. Detaching affects
future requests. Existing messages can still influence the next five exchanges.

This workflow stores chat prompts and replies. Keep Gmail credentials and raw mailbox responses in the separate Gmail workflow. Pass only the information needed for a user-facing answer when connecting Gmail to the assistant.

## Verify the production webhook

Run in PowerShell and substitute the n8n port if needed.

```powershell
$body = @{
    prompt = 'Reply with a short greeting.'
    timestamp = [DateTime]::UtcNow.ToString('o')
} | ConvertTo-Json -Compress

Invoke-RestMethod -Method Post `
    -Uri 'http://127.0.0.1:5678/webhook/jarvis-prompt' `
    -ContentType 'application/json' -Body $body -TimeoutSec 120
```

Expect HTTP 200 with JSON such as `{"output":"Hello!"}`. Send a prompt from Jarvis once its prompt bridge and composer are available. The reply should appear in the chat.

In Jarvis, ask the assistant to remember a made-up code word. Ask for the word in the same chat, then repeat the follow-up in a new chat. The first follow-up should recall the word and the new chat should start fresh. For direct webhook checks, add `conversationId = [Guid]::NewGuid().ToString()` to the body and reuse that value only across turns of the same chat.

- For a webhook 404, check that the workflow is published in the same n8n instance and that the URL uses the production path.
- For an execution failure, check the Ollama credential URL and use `ollama list` to confirm the selected model is installed. Use the editor's test webhook to inspect node errors interactively. The workflow disables persistence of execution data by default.

## Verification record

On 2026-11-21, n8n 2.48.7 on Windows imported the workflow into an isolated profile. A copy with a local test credential was published. A loopback Ollama API fixture checked that the model request used `llama3.2` and contained the submitted prompt. The production webhook returned exactly one string field and preserved quotes and a newline. The idle test webhook returned 404.

Live model generation and the Electron round trip remain pending. Ollama was unavailable on the default loopback endpoint, and the app prerequisites are on separate issue branches.

For issue #10, the n8n 2.48.7 CLI also imported the repository file directly into a new Windows profile with no credentials configured. Inspection confirmed the export is inactive and contains no credential references, authentication headers, or pinned data. The prompt bridge sends `{prompt,timestamp}` to the production path documented in the README and accepts the workflow's non-empty `output` string.
