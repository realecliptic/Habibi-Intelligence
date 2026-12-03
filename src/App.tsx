import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import ReactMarkdown from 'react-markdown';
import {
  ArrowUp, Check, ChevronDown, ChevronsUpDown, CircleHelp, Copy,
  ExternalLink, FolderOpen, Menu, MessageSquare, Moon, MoreHorizontal,
  PanelLeftClose, PanelLeftOpen, Plus, Search, Settings2, ShieldCheck, Sparkles,
  Sun, X, Zap,
} from 'lucide-react';

type Model = 'Gemini' | 'ChatGPT' | 'Claude';
type Message = { role: 'user' | 'assistant'; text: string; code?: string; timestamp?: string };
type View = 'chat' | 'settings';

const models: { name: Model; vendor: string; status: string; mark: string; className: string }[] = [
  { name: 'Gemini', vendor: 'Google', status: 'Planned', mark: '✳', className: 'gemini' },
  { name: 'ChatGPT', vendor: 'OpenAI', status: 'Planned', mark: '◉', className: 'openai' },
  { name: 'Claude', vendor: 'Anthropic', status: 'Coming soon', mark: '✳', className: 'claude' },
];
const suggestions = [
  { icon: '✳', title: 'Explain a complex idea', prompt: 'Explain a complex idea in simple terms' },
  { icon: '⌘', title: 'Help me write', prompt: 'Help me write a clear and thoughtful email' },
  { icon: '↗', title: 'Explore an idea', prompt: 'Help me explore an idea I have' },
  { icon: '⌁', title: 'Plan something', prompt: 'Help me make a plan for the week ahead' },
];
const seedHistory = ['A better weekly routine', 'Understanding compound interest', 'A small JavaScript example', 'How does a solar panel work?'];

export default function App() {
  const [dark, setDark] = useState(() => localStorage.getItem('hi-theme') !== 'light');
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [modelOpen, setModelOpen] = useState(false);
  const [selectedModel, setSelectedModel] = useState<Model>('Gemini');
  const [view, setView] = useState<View>('chat');
  const [conversation, setConversation] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [notice, setNotice] = useState('');
  const [copied, setCopied] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    localStorage.setItem('hi-theme', dark ? 'dark' : 'light');
  }, [dark]);
  useEffect(() => {
    const onShortcut = (event: globalThis.KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); newChat(); }
    };
    window.addEventListener('keydown', onShortcut);
    return () => window.removeEventListener('keydown', onShortcut);
  }, []);
  useEffect(() => {
    const showNotice = (event: Event) => setNotice((event as CustomEvent<string>).detail);
    window.addEventListener('hi-notice', showNotice);
    return () => window.removeEventListener('hi-notice', showNotice);
  }, []);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(''), 4200);
    return () => window.clearTimeout(timer);
  }, [notice]);

  function newChat() {
    setConversation(null); setMessages([]); setView('chat'); setMobileOpen(false); setInput('');
    window.setTimeout(() => inputRef.current?.focus(), 50);
  }
  function openPreview(title: string) {
    setConversation(title); setView('chat'); setMobileOpen(false);
    setMessages([
      { role: 'user', text: title },
      { role: 'assistant', text: title === 'A small JavaScript example' ? 'You can use the **remainder operator** to check whether a number divides evenly by two.' : 'This is a sample conversation preview. Provider connections are not active yet, so new messages will not be sent to an AI service.', code: title === 'A small JavaScript example' ? 'function isEven(number) {\n  return number % 2 === 0;\n}\n\nisEven(8); // true' : undefined, timestamp: 'Sample · Today' },
    ]);
  }
  function submit(e?: FormEvent) {
    e?.preventDefault();
    const text = input.trim();
    if (!text) return;
    setConversation((current) => current ?? text.slice(0, 38));
    setMessages((current) => [...current, { role: 'user', text }]);
    setInput('');
    setNotice('Provider integrations are planned for a later stage. Your message was not sent.');
    if (inputRef.current) inputRef.current.style.height = 'auto';
  }
  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); }
  }
  function chooseModel(model: Model) {
    setSelectedModel(model); setModelOpen(false);
    setNotice(`${model} is ${model === 'Claude' ? 'coming soon' : 'planned'} and is not available yet.`);
  }
  function copyMessage(text: string) {
    void navigator.clipboard?.writeText(text).then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 1600); });
  }

  const currentModel = models.find((item) => item.name === selectedModel)!;
  return (
    <div className={`app-shell ${collapsed ? 'sidebar-collapsed' : ''} ${mobileOpen ? 'mobile-open' : ''}`}>
      <aside className="sidebar" aria-label="Main navigation">
        <div className="sidebar-top">
          <a className="brand" href="#home" onClick={(e) => { e.preventDefault(); newChat(); }} aria-label="Habibi Intelligence home">
            <span className="brand-icon"><Sparkles size={17} strokeWidth={1.8} /></span>
            <span className="brand-name">habibi<span> intelligence</span></span>
          </a>
          <button className="icon-button collapse-button" aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} onClick={() => setCollapsed(!collapsed)}>
            {collapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
          </button>
          <button className="icon-button mobile-close" aria-label="Close menu" onClick={() => setMobileOpen(false)}><X size={19} /></button>
        </div>
        <button className="new-chat" onClick={newChat}><Plus size={17} /><span>New conversation</span><kbd>⌘ K</kbd></button>
        <div className="sidebar-section-label"><span>Workspace</span><MoreHorizontal size={16} /></div>
        <nav className="side-nav">
          <button className={`nav-item ${view === 'chat' && !conversation ? 'selected' : ''}`} onClick={newChat}><MessageSquare size={17} /><span>Conversations</span></button>
          <button className={`nav-item ${view === 'settings' ? 'selected' : ''}`} onClick={() => { setView('settings'); setMobileOpen(false); }}><Settings2 size={17} /><span>Settings</span></button>
        </nav>
        <div className="history-heading"><span>Try a preview</span><button className="icon-button subtle" aria-label="Search conversations" onClick={() => setNotice('Conversation search will be available in a later stage.')}><Search size={15} /></button></div>
        <div className="history-list">
          {seedHistory.map((item, i) => <button className={`history-item ${conversation === item ? 'active' : ''}`} key={item} onClick={() => openPreview(item)}><MessageSquare size={15} /><span>{item}</span>{i === 0 && <span className="history-dot" />}</button>)}
        </div>
        <div className="sidebar-spacer" />
        <div className="sidebar-footnote"><ShieldCheck size={15} /><span>Your conversations stay yours.</span></div>
        <button className="account-button" onClick={() => { setView('settings'); setMobileOpen(false); }}>
          <span className="avatar">H</span><span className="account-copy"><strong>Habibi Land</strong><small>Personal workspace</small></span><MoreHorizontal size={17} />
        </button>
      </aside>
      {mobileOpen && <button className="scrim" aria-label="Close navigation" onClick={() => setMobileOpen(false)} />}

      <main className="main-panel">
        <header className="topbar">
          <div className="topbar-left">
            <button className="icon-button mobile-menu" aria-label="Open navigation" onClick={() => setMobileOpen(true)}><Menu size={20} /></button>
            <div className="breadcrumbs"><span>{view === 'settings' ? 'Workspace' : 'Chat'}</span>{view === 'settings' && <><span className="crumb-slash">/</span><strong>Settings</strong></>}</div>
          </div>
          <div className="topbar-actions">
            {view === 'chat' && <div className="model-wrap">
              <button className={`model-trigger ${modelOpen ? 'is-open' : ''}`} onClick={() => setModelOpen(!modelOpen)} aria-expanded={modelOpen} aria-haspopup="listbox">
                <span className={`provider-mark ${currentModel.className}`}>{currentModel.mark}</span><span>{selectedModel}</span><span className="model-status">{currentModel.status}</span><ChevronDown size={14} />
              </button>
              {modelOpen && <>
                <button className="popup-dismiss" aria-label="Close model selector" onClick={() => setModelOpen(false)} />
                <div className="model-menu" role="listbox" aria-label="Choose a model">
                  <div className="menu-eyebrow">Choose a provider <span>All models</span></div>
                  {models.map((model) => <button role="option" aria-selected={selectedModel === model.name} className="model-option" key={model.name} onClick={() => chooseModel(model.name)} disabled={model.name === 'Claude'}>
                    <span className={`provider-mark ${model.className}`}>{model.mark}</span><span className="model-option-name"><strong>{model.name}</strong><small>{model.vendor}</small></span><span className={`availability ${model.name === 'Claude' ? 'soon' : ''}`}>{model.status}</span>{selectedModel === model.name && <Check size={15} />}
                  </button>)}
                  <div className="menu-foot"><ShieldCheck size={14} /> Providers connect in a future stage</div>
                </div>
              </>}
            </div>}
            <span className="topbar-divider" />
            <button className="icon-button theme-button" aria-label={`Switch to ${dark ? 'light' : 'dark'} theme`} onClick={() => setDark(!dark)}>{dark ? <Sun size={17} /> : <Moon size={17} />}</button>
            <button className="help-button" onClick={() => setNotice('Habibi Intelligence help is coming soon.')}><CircleHelp size={16} /><span>Help</span></button>
          </div>
        </header>

        {view === 'settings' ? <SettingsView dark={dark} setDark={setDark} /> : messages.length === 0 ? <section className="welcome-view" aria-label="Welcome">
          <div className="welcome-content">
            <div className="welcome-orb"><Sparkles size={22} strokeWidth={1.6} /></div>
            <div className="eyebrow"><span className="eyebrow-line" />A clearer space to think<span className="eyebrow-line" /></div>
            <h1>Good ideas start<br />with a <em>conversation.</em></h1>
            <p className="welcome-subtitle">A thoughtful home for the AI tools you use.<br className="desktop-break" /> Ask, explore, and make something of an idea.</p>
            <div className="capability-note"><span className="pulse-dot" />Early preview <span className="note-divider" /> AI providers are not connected yet</div>
            <div className="suggestion-grid">
              {suggestions.map((item) => <button className="suggestion" key={item.title} onClick={() => { setInput(item.prompt); inputRef.current?.focus(); }}><span className="suggestion-icon">{item.icon}</span><span>{item.title}</span><ArrowUp size={14} className="suggestion-arrow" /></button>)}
            </div>
          </div>
          <Composer input={input} setInput={setInput} submit={submit} onKeyDown={onKeyDown} inputRef={inputRef} />
          <div className="disclaimer">Habibi Intelligence can make mistakes. Verify important information.</div>
        </section> : <section className="conversation-view">
          <div className="conversation-scroll">
            {conversation && <div className="conversation-title"><span className="preview-pill">Preview</span><h1>{conversation}</h1><button className="icon-button subtle" aria-label="Conversation options" onClick={() => setNotice('Conversation controls will be available in a later stage.')}><MoreHorizontal size={18} /></button></div>}
            <div className="messages">
              {messages.map((message, i) => <article className={`message message-${message.role}`} key={`${i}-${message.text}`}>
                {message.role === 'assistant' ? <div className="assistant-avatar"><Sparkles size={15} /></div> : null}
                <div className="message-body"><div className="message-label">{message.role === 'user' ? 'You' : 'Habibi Intelligence'}{message.timestamp && <span className="message-time">{message.timestamp}</span>}</div>{message.role === 'assistant' ? <div className="markdown-content"><ReactMarkdown>{message.text}</ReactMarkdown></div> : <p>{message.text}</p>}{message.code && <pre className="code-block"><span className="code-language">javascript</span><code>{message.code}</code></pre>}{message.role === 'assistant' && <div className="message-tools"><button onClick={() => copyMessage(message.code ?? message.text)}><Copy size={14} />{copied ? 'Copied' : 'Copy'}</button><span className="sample-caption">Sample preview</span></div>}</div>
              </article>)}
            </div>
          </div>
          <div className="conversation-composer-wrap"><Composer input={input} setInput={setInput} submit={submit} onKeyDown={onKeyDown} inputRef={inputRef} /><div className="disclaimer">Early preview · Messages are not sent to an AI provider</div></div>
        </section>}
        {notice && <div className="toast" role="status"><span className="toast-mark"><Zap size={15} /></span>{notice}<button aria-label="Dismiss message" onClick={() => setNotice('')}><X size={15} /></button></div>}
      </main>
    </div>
  );
}

function Composer({ input, setInput, submit, onKeyDown, inputRef }: {
  input: string; setInput: (value: string) => void; submit: (e?: FormEvent) => void;
  onKeyDown: (e: KeyboardEvent<HTMLTextAreaElement>) => void; inputRef: React.RefObject<HTMLTextAreaElement | null>;
}) {
  function resize(el: HTMLTextAreaElement) { el.style.height = 'auto'; el.style.height = `${Math.min(el.scrollHeight, 180)}px`; }
  return <form className="composer" onSubmit={submit}>
    <textarea ref={inputRef} rows={1} value={input} onChange={(e) => { setInput(e.target.value); resize(e.target); }} onKeyDown={onKeyDown} placeholder="Ask anything..." aria-label="Message Habibi Intelligence" />
    <div className="composer-bottom"><button type="button" className="attach-button" onClick={() => window.dispatchEvent(new CustomEvent('hi-notice', { detail: 'Attachments will be available in a later stage.' }))}><Plus size={17} /><span>Attach</span></button><div className="composer-hint">Shift + Enter for a new line</div><button className="send-button" type="submit" disabled={!input.trim()} aria-label="Send message"><ArrowUp size={17} /></button></div>
  </form>;
}

function SettingsView({ dark, setDark }: { dark: boolean; setDark: (value: boolean) => void }) {
  return <section className="settings-view">
    <div className="settings-heading"><div className="eyebrow settings-eyebrow">YOUR WORKSPACE</div><h1>Settings</h1><p>Make Habibi Intelligence feel like your own.</p></div>
    <div className="settings-layout"><nav className="settings-nav" aria-label="Settings sections"><a href="#appearance" className="current"><Sun size={16} />Appearance</a><a href="#account"><FolderOpen size={16} />Account</a><a href="#privacy"><ShieldCheck size={16} />Privacy</a><a href="#usage"><ChevronsUpDown size={16} />Usage</a><a href="#providers"><Sparkles size={16} />Providers</a><a href="#about"><CircleHelp size={16} />About</a></nav>
      <div className="settings-sections">
        <section className="settings-card" id="appearance"><div className="setting-title"><div><h2>Appearance</h2><p>Choose how the workspace looks on this device.</p></div><span className="setting-icon"><Sun size={17} /></span></div><div className="theme-choices"><button className={`theme-choice ${dark ? 'chosen' : ''}`} onClick={() => setDark(true)}><span className="theme-preview dark-preview"><i /><i /><i /></span><span>Dark</span>{dark && <Check size={15} />}</button><button className={`theme-choice ${!dark ? 'chosen' : ''}`} onClick={() => setDark(false)}><span className="theme-preview light-preview"><i /><i /><i /></span><span>Light</span>{!dark && <Check size={15} />}</button><button className="theme-choice" onClick={() => window.matchMedia('(prefers-color-scheme: dark)').matches ? setDark(true) : setDark(false)}><span className="theme-preview system-preview"><i /><i /><i /></span><span>System</span></button></div></section>
        <section className="settings-card" id="account"><div className="setting-title"><div><h2>Account</h2><p>Your account profile and workspace details.</p></div><span className="setting-icon"><FolderOpen size={17} /></span></div><div className="setting-row"><span className="avatar large">H</span><div className="setting-row-copy"><strong>Habibi Land</strong><small>Personal workspace</small></div><span className="coming-label">Coming later</span></div></section>
        <section className="settings-card" id="privacy"><div className="setting-title"><div><h2>Privacy</h2><p>How your information is handled.</p></div><span className="setting-icon"><ShieldCheck size={17} /></span></div><div className="privacy-note"><ShieldCheck size={17} /><p>Provider integrations are not active. Messages entered in this preview stay in this browser session and are not sent to an AI service.</p></div><div className="setting-row"><span className="setting-row-copy"><strong>Privacy information</strong><small>Full privacy controls will be available with account features.</small></span><span className="coming-label">In progress</span></div></section>
        <section className="settings-card" id="usage"><div className="setting-title"><div><h2>Usage</h2><p>Track activity across your providers.</p></div><span className="setting-icon"><ChevronsUpDown size={17} /></span></div><div className="empty-setting"><span className="empty-icon"><Zap size={16} /></span><span><strong>No usage yet</strong><small>Usage details will appear when providers are available.</small></span></div></section>
        <section className="settings-card" id="providers"><div className="setting-title"><div><h2>Providers</h2><p>Services available in Habibi Intelligence.</p></div><span className="setting-icon"><Sparkles size={17} /></span></div>{models.map((m) => <div className="provider-row" key={m.name}><span className={`provider-mark ${m.className}`}>{m.mark}</span><div className="setting-row-copy"><strong>{m.name}</strong><small>{m.vendor}</small></div><span className={`availability ${m.name === 'Claude' ? 'soon' : ''}`}>{m.status}</span></div>)}</section>
        <section className="settings-card about-card" id="about"><div className="setting-title"><div><h2>About Habibi Intelligence</h2><p>A considered space to work with AI, built for the Habibi Land community.</p></div><span className="setting-icon"><CircleHelp size={17} /></span></div><div className="about-footer"><span>Preview · Stage 1</span><a href="https://habibiland.org" target="_blank" rel="noreferrer">Habibi Land <ExternalLink size={13} /></a></div></section>
      </div>
    </div>
  </section>;
}
