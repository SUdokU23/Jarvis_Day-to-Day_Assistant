import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { AudioLines, Bot, LoaderCircle, MessageSquare, PanelLeft, Plus, Settings, Trash2, X } from 'lucide-react';
import Markdown from 'react-markdown';
import { createPlayback, enabledOnStart } from './playback.mjs';
import { newsCommand } from './news-briefing.mjs';
import ChatInput from './components/ChatInput.jsx';
import { uiCommand } from './ui-command.mjs';

import { gmailReply, textMessages } from './gmail.mjs';
import GmailResults from './components/GmailResults.jsx';
import GmailComposer from './components/GmailComposer.jsx';
import WebResults from './components/WebResults.jsx';
import { completeExchange } from './notes.mjs';
import NotePicker from './components/NotePicker.jsx';
import ConversationNote from './components/ConversationNote.jsx';

function createConversation() {
  return { id: crypto.randomUUID(), title: 'New conversation', messages: [] };
}

const historyKey = 'jarvis.chat-history.v1';

function loadHistory() {
  const initial = createConversation();
  try {
    const saved = JSON.parse(window.localStorage.getItem(historyKey));
    if (saved) {
      const { conversations, activeId } = saved;
      if (!Array.isArray(conversations)
        || !conversations.every((chat) => typeof chat?.id === 'string' && typeof chat.title === 'string'
          && Array.isArray(chat.messages) && chat.messages.every((message) =>
            typeof message?.id === 'string' && typeof message.content === 'string'
            && ['user', 'assistant'].includes(message.role)))
        || !conversations.some(({ id }) => id === activeId)) {
        return { conversations: [initial], activeId: initial.id, readFailed: true };
      }
      for (const chat of conversations) {
        if (chat.note != null && (!Array.isArray(chat.note.lines)
          || !chat.note.lines.every(line => typeof line?.text === 'string'))) {
          chat.note = { lines: [], stale: true };
        }
      }
      return { conversations, activeId };
    }
  } catch {
    return { conversations: [initial], activeId: initial.id, readFailed: true };
  }
  return { conversations: [initial], activeId: initial.id };
}

const localServices = [['n8n', 'n8n'], ['ollama', 'Ollama']];
const statusLabels = { starting: 'Starting', ready: 'Ready', failed: 'Failed', stopped: 'Stopped' };

function failureHint(service, code) {
  if (code === `${service}-not-found`) return 'Install the service or check its executable path.';
  if (code === 'invalid-port') return 'Check the configured n8n port.';
  if (code === 'endpoint-unhealthy' || code === 'port-in-use-or-unhealthy') return 'Check the local service and its port.';
  if (code === 'managed-start-requires-windows') return 'Start the service manually.';
  return 'Check the local service. The badge updates when it recovers.';
}

function ServiceStatus() {
  const [snapshot, setSnapshot] = useState(null);

  useEffect(() => {
    const bridge = window.jarvis;
    if (!bridge) return;
    let active = true;
    const accept = (next) => {
      if (active) setSnapshot((current) => !current || next.revision > current.revision ? next : current);
    };
    const unsubscribe = bridge.onServiceStatus(accept);
    bridge.getServiceStatus().then(accept, () => accept({ revision: -1, services: [] }));
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  return (
    <ul className="services" aria-label="Local service status" aria-live="polite">
      {localServices.map(([id, name]) => {
        const service = snapshot?.services.find(({ service }) => service === id);
        const label = statusLabels[service?.state] ?? (snapshot || !window.jarvis ? 'Unavailable' : 'Checking');
        return (
          <li key={id} data-service={id}>
            <span>{name}</span>
            <span className="badge" data-state={service?.state}>{label}</span>
            {service?.state === 'failed' && <small>{failureHint(id, service.code)}</small>}
          </li>
        );
      })}
    </ul>
  );
}

async function unavailablePrompt() {
  return { success: false, error: { message: 'The local prompt service is not configured yet.' } };
}

export default function App({ sendPrompt = unavailablePrompt }) {
  const [mail, setMail] = useState(null);
  const [savedHistory] = useState(loadHistory);
  const [conversations, setConversations] = useState(savedHistory.conversations);
  const [activeId, setActiveId] = useState(savedHistory.activeId);
  const [historyError, setHistoryError] = useState(savedHistory.readFailed
    ? 'Could not open saved chats. Chat history will stay in this session.' : '');
  const [approvals, setApprovals] = useState({});
  const [drafts, setDrafts] = useState({});
  const [requests, setRequests] = useState({});
  const [sidebarOpen, setSidebarOpen] = useState(() => !window.matchMedia('(max-width: 720px)').matches);
  const [sidebarWidth, setSidebarWidth] = useState(280);
  const [audio, setAudio] = useState(() => ({ enabled: enabledOnStart(window) }));
  const [playback] = useState(() => createPlayback(window, setAudio));
  const foregroundRequest = useRef(null);
  const dictated = useRef(new Set());
  useEffect(() => {
    window.speechSynthesis?.getVoices();
    const stop = () => playback.stop();
    window.addEventListener('pagehide', stop);
    return () => {
      window.removeEventListener('pagehide', stop);
      stop();
    };
  }, [playback]);
  const history = useRef(null);
  const composer = useRef(null);
  const composeButton = useRef(null);
  const noteButton = useRef(null);
  const newChatButton = useRef(null);
  const inFlight = useRef(new Set());
  const settings = useRef(null);
  const deleteDialog = useRef(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const menu = useRef(null);
  const dismiss = useRef(null);
  const resize = useRef(null);
  const sidebarId = useId();
  const active = conversations.find(({ id }) => id === activeId);
  // Bind approval to the exact note object. Replacements require a new preview.
  const source = conversations.find(chat => chat.id !== activeId && chat.note
    && approvals[activeId]?.has(chat.note));
  const draft = drafts[activeId] ?? '';
  const request = requests[activeId];

  useLayoutEffect(() => {
    if (savedHistory.readFailed) return;
    try {
      window.localStorage.setItem(historyKey, JSON.stringify({ conversations: conversations.map(chat => ({ ...chat, messages: textMessages(chat.messages) })), activeId }));
      setHistoryError('');
    } catch {
      setHistoryError('Could not save chat history on this device.');
    }
  }, [conversations, activeId, savedHistory]);

  useEffect(() => {
    const narrow = window.matchMedia('(max-width: 720px)');
    const syncSidebar = () => setSidebarOpen(!narrow.matches);
    narrow.addEventListener('change', syncSidebar);
    return () => narrow.removeEventListener('change', syncSidebar);
  }, []);

  useLayoutEffect(() => {
    history.current.scrollTop = history.current.scrollHeight;
  }, [activeId, active.messages, request]);

  function selectConversation(id) {
    foregroundRequest.current = null;
    playback.stop();
    setActiveId(id);
    if (window.matchMedia('(max-width: 720px)').matches) setSidebarOpen(false);
    composer.current.focus();
  }

  function newConversation() {
    const conversation = createConversation();
    setConversations((all) => [conversation, ...all]);
    selectConversation(conversation.id);
  }

  useLayoutEffect(() => {
    if (deleteTarget) deleteDialog.current.showModal();
  }, [deleteTarget]);

  function deleteConversation() {
    const { id } = deleteTarget;
    if (inFlight.current.has(id)) return;
    for (const { content } of conversations.find(chat => chat.id === id).messages) {
      if (content?.kind === 'web' && content.resultId) window.jarvis.releaseCitations(content.resultId);
    }
    const remaining = conversations.filter(chat => chat.id !== id);
    if (!remaining.length) remaining.push(createConversation());
    setConversations(remaining);
    dictated.current.delete(id);
    setApprovals(({ [id]: removed, ...rest }) => rest);
    setDrafts(({ [id]: removed, ...rest }) => rest);
    setRequests(({ [id]: removed, ...rest }) => rest);
    deleteDialog.current.close();
    if (activeId === id) selectConversation(remaining[0].id);
    else dismiss.current?.focus();
  }

  function toggleSidebar() {
    if (sidebarOpen) {
      setSidebarOpen(false);
      requestAnimationFrame(() => menu.current.focus());
    } else {
      setSidebarOpen(true);
      requestAnimationFrame(() => dismiss.current?.focus());
    }
  }

  function changeSidebarWidth(width) {
    setSidebarWidth(Math.min(380, Math.max(220, width)));
  }

  function appendExchange(id, requestId, prompt, output, privateContext) {
    const messages = [
      { id: requestId, role: 'user', content: prompt },
      { id: crypto.randomUUID(), role: 'assistant', content: output, privateContext },
    ];
    setConversations((all) => all.map((conversation) => {
      if (conversation.id !== id) return conversation;
      return completeExchange(conversation, messages, active.note);
    }));
  }

  async function submit(command) {
    const id = activeId;
    const prompt = (command ?? draft).trim();
    if (!prompt || inFlight.current.has(id)) return;

    const direct = Boolean(command) || !dictated.current.has(id);
    if (direct && !mail && !deleteTarget && !document.querySelector('dialog[open]')
      && playback.answerBriefing(active.messages.at(-1)?.content, prompt)) {
      setRequests(all => ({ ...all, [id]: null }));
      if (!command) setDrafts(all => ({ ...all, [id]: '' }));
      return;
    }
    const mode = direct && newsCommand(prompt);
    if (mode) {
      if (mail || deleteTarget || document.querySelector('dialog[open]')) return;
      const news = active.messages.findLast(({ role, content }) =>
        role === 'assistant' && content?.kind === 'web' && content.coverage)?.content;
      const error = mode === 'stop' ? null : !news ? 'Ask for news in this chat first.'
        : !audio.enabled ? 'Enable spoken replies to hear the briefing.' : null;
      setRequests(all => ({ ...all, [id]: error ? { error } : null }));
      if (error) return;
      if (mode === 'stop') playback.stop();
      else playback.playReply(news, mode);
      if (!command) setDrafts(all => ({ ...all, [id]: '' }));
      return;
    }

    const action = direct ? uiCommand(prompt) : null;
    if (action) {
      if (mail || deleteTarget || document.querySelector('dialog[open]')) return;
      const button = { compose: composeButton, note: noteButton, chat: newChatButton }[action]?.current;
      const error = action === 'clarify' ? 'Open Compose Gmail, this chat’s note, or a new chat?'
        : button?.matches(':disabled') ? 'That action is unavailable right now.' : null;
      setRequests(all => ({ ...all, [id]: error ? { error } : null }));
      if (error) return;
      if (!command) setDrafts(all => ({ ...all, [id]: '' }));
      // The sidebar can be collapsed, leaving New chat unmounted.
      if (action === 'chat' && !button) newConversation();
      else button?.click();
      return;
    }

    const question = /^what did (?:the )?(?:telegraph|techcrunch) report\b/i.test(prompt);
    if (question && !window.confirm('Search with Tavily? This sends the publisher and topic to Tavily.')) return;

    const requestId = crypto.randomUUID();
    const spoken = Boolean(command) || dictated.current.has(id);
    foregroundRequest.current = requestId;
    playback.stop();
    inFlight.current.add(id);
    setRequests((all) => ({ ...all, [id]: { pending: true, prompt } }));
    let error;
    try {
      const gmail = /^\/gmail(?:\s|$)/i.test(prompt);
      const web = question || /^\/(web|news)(?:\s|$)/i.test(prompt);
      const open = /^\/gmail\s+open\s+(\d+)$/i.exec(prompt);
      const context = gmail || web || prompt.startsWith('/') ? [] : textMessages(active.messages).slice(-10);
      const privateContext = !prompt.startsWith('/') && !web &&
        (Boolean(source) || context.some(message => message.privateContext));
      const recentHistory = context.map(({ role, content }) => ({
        role, content: content.slice(0, 1200),
      }));
      let result;
      if (open) result = { success: true };
      else if (web) result = await sendPrompt(question ? '/news ' + prompt : prompt);
      else result = await sendPrompt(prompt, id, prompt.startsWith('/') ? [] : recentHistory,
        prompt.startsWith('/') ? undefined : source?.note.lines.map(line => line.text).join('\n'));
      if (result.success) {
        const output = gmail ? gmailReply(active.messages, open?.[1], result.data?.output) : result.data.output;
        appendExchange(id, requestId, prompt, output, privateContext);
        if (!command) dictated.current.delete(id);
        if (foregroundRequest.current === requestId) {
          playback.stop();
          if (spoken && !privateContext) playback.playReply(output);
        }
        if (!command) setDrafts((all) => all[id] === draft ? { ...all, [id]: '' } : all);
      } else {
        error = result.error.message;
      }
    } catch {
      error = 'The request failed. Try again.';
    } finally {
      inFlight.current.delete(id);
      setRequests((all) => ({ ...all, [id]: error ? { error } : null }));
    }
  }

  return (
    <div className="shell" onKeyDown={(event) => {
      if (event.key === 'Escape' && !deleteTarget && !settings.current.open && sidebarOpen && window.matchMedia('(max-width: 720px)').matches) toggleSidebar();
    }} style={{ '--sidebar-width': `${sidebarWidth}px` }}>
      {sidebarOpen && (
        <aside className="sidebar" id={sidebarId} aria-label="Chat sidebar">
          <div className="sidebar-header">
            <span className="brand"><AudioLines size={22} aria-hidden="true" /> Jarvis</span>
            <button ref={dismiss} className="icon-button" type="button" onClick={toggleSidebar} aria-label="Hide sidebar"><PanelLeft size={19} /></button>
          </div>
          <button ref={newChatButton} className="new-chat" type="button" onClick={newConversation}><Plus size={18} /> New chat</button>
          <nav className="conversation-list" aria-label="Conversations">
            <h2>Conversations</h2>
            {conversations.map(({ id, title }) => (
              <div className="conversation-row" key={id}>
                <button className="open-chat" type="button" aria-current={id === activeId ? 'true' : undefined} onClick={() => selectConversation(id)}>
                  <MessageSquare size={16} aria-hidden="true" /><span>{title}</span>
                </button>
                <button className="delete-chat" type="button" aria-label={`Delete conversation: ${title}`}
                  title={requests[id]?.pending ? 'Wait for the reply before deleting' : 'Delete conversation'}
                  disabled={requests[id]?.pending} onClick={() => setDeleteTarget({ id, title })}>
                  <Trash2 size={16} aria-hidden="true" />
                </button>
              </div>
            ))}
          </nav>
          <div className="sidebar-footer">
            <ServiceStatus />
            <button className="settings-button" type="button" onClick={() => settings.current.showModal()}><Settings size={18} /> Settings</button>
          </div>
          <div
            className="sidebar-resize"
            role="separator"
            aria-label="Sidebar width"
            aria-orientation="vertical"
            aria-controls={sidebarId}
            aria-valuemin={220}
            aria-valuemax={380}
            aria-valuenow={sidebarWidth}
            tabIndex={0}
            onPointerDown={(event) => {
              if (event.button !== 0 || !event.isPrimary) return;
              resize.current = { x: event.clientX, width: sidebarWidth };
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerMove={(event) => {
              if (event.currentTarget.hasPointerCapture(event.pointerId) && resize.current) {
                changeSidebarWidth(resize.current.width + event.clientX - resize.current.x);
              }
            }}
            onLostPointerCapture={() => { resize.current = null; }}
            onKeyDown={(event) => {
              const widths = { ArrowLeft: sidebarWidth - 16, ArrowRight: sidebarWidth + 16, Home: 220, End: 380 };
              if (!Object.hasOwn(widths, event.key)) return;
              event.preventDefault();
              changeSidebarWidth(widths[event.key]);
            }}
          />
        </aside>
      )}
      <main className="chat">
        <header className="chat-header">
          <button ref={menu} className="icon-button sidebar-toggle" type="button" onClick={toggleSidebar} aria-label={sidebarOpen ? 'Hide sidebar' : 'Show sidebar'} aria-expanded={sidebarOpen} aria-controls={sidebarOpen ? sidebarId : undefined}>
            {sidebarOpen ? <X size={20} /> : <PanelLeft size={20} />}
          </button>
          <span>{active.title}</span>
          <ConversationNote key={active.id} buttonRef={noteButton} chat={active} playback={playback} audio={audio} onChange={note =>
            setConversations(all => all.map(chat => chat.id === activeId ? { ...chat, note } : chat))} />
          <button ref={composeButton} className="mail-action" onClick={() => setMail({})}>Compose Gmail</button>
        </header>
        {historyError && <p role="status">{historyError}</p>}
        <div ref={history} className="history" role="log" aria-label="Chat history" tabIndex={0}>
          <div className="messages">
            {active.messages.length === 0 && !request?.pending && (
              <section className="welcome">
                <div className="welcome-icon"><AudioLines size={31} aria-hidden="true" /></div>
                <h1>How can I help?</h1>
                <p>Ask Jarvis or search mail with /gmail subject:"Project update".</p>
                <p>Try <code>/news telegraph AI today</code> or <code>/news techcrunch</code> for the past 24 hours via Tavily.</p>
                <p>Search with Tavily using <code>/web --limit 2 solar energy</code> or <code>/web --publisher techcrunch AI</code>.</p>
              </section>
            )}
            {active.messages.map((message) => (
              <article key={message.id} className={`message ${message.role}`} aria-label={message.role === 'user' ? 'You' : 'Jarvis'}>
                {message.role === 'user' ? message.content : <>
                  <Bot size={20} aria-hidden="true" />
                  {message.content?.kind === 'web' ? <WebResults result={message.content} /> :
                    typeof message.content === 'object' ? <GmailResults audio={audio} playback={playback} result={message.content} onReply={setMail} /> :
                    <div className="markdown"><Markdown skipHtml disallowedElements={['a', 'img']} unwrapDisallowed>{message.content}</Markdown></div>}
                </>}
              </article>
            ))}
            {request?.pending && <article className="message user" aria-label="You">{request.prompt}</article>}
            <div role="status">
              {request?.pending && (
                <p className="pending"><LoaderCircle size={18} aria-hidden="true" /> Jarvis is thinking…</p>
              )}
            </div>
          </div>
        </div>
        <div>
          <NotePicker key={activeId} chats={conversations} activeId={activeId} source={source}
            onChange={note => setApprovals(all => ({ ...all, [activeId]: note && new WeakSet([note]) }))} />
          <ChatInput
            chatId={activeId}
            audio={audio}
            playback={playback}
            lastReply={active.messages.at(-1)}
            onDictate={() => dictated.current.add(activeId)}
            inputRef={composer}
            draft={draft}
            pending={request?.pending}
            error={request?.error}
            onChange={(value) => {
              if (!value.trim()) dictated.current.delete(activeId);
              setDrafts((all) => ({ ...all, [activeId]: value }));
            }}
            onSubmit={submit}
          />
        </div>
      </main>
      {mail && <GmailComposer message={mail} onClose={() => setMail(null)} />}
      <dialog ref={deleteDialog} className="settings-dialog delete-dialog" aria-labelledby="delete-title"
        aria-describedby="delete-description" onClose={() => setDeleteTarget(null)}>
        <h2 id="delete-title">Delete conversation?</h2>
        <p id="delete-description">Remove “{deleteTarget?.title}”, its note and its draft from Jarvis on this device? This can’t be undone.</p>
        <footer>
          <button type="button" onClick={() => deleteDialog.current.close()}>Cancel</button>
          <button type="button" className="confirm-delete" onClick={deleteConversation}>Delete</button>
        </footer>
      </dialog>
      <dialog ref={settings} className="settings-dialog" aria-labelledby="settings-title">
        <h2 id="settings-title">Settings</h2>
        <p>Local service settings will be available when the services are connected.</p>
        <form method="dialog"><button className="new-chat" type="submit">Close</button></form>
      </dialog>
    </div>
  );
}
