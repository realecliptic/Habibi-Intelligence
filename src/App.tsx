import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { CircleHelp, Clock3, Menu, Moon, Sun } from 'lucide-react';
import {
  Composer,
  ConversationView,
  ModelPicker,
  ResponseModePicker,
  SettingsView,
  Sidebar,
  StatusToast,
  WelcomeView,
} from './components';
import { models, responsePreviews, type Message, type Model, type ResponseMode, type ThemePreference, type View } from './design';

const DRAFT_STORAGE_KEY = 'hi-composer-draft-v1';

function formatTime(date: Date) {
  return [date.getHours(), date.getMinutes(), date.getSeconds()]
    .map((part) => String(part).padStart(2, '0'))
    .join(':');
}

export default function App() {
  const [themePreference, setThemePreference] = useState<ThemePreference>(() => {
    const saved = localStorage.getItem('hi-theme-v3') ?? localStorage.getItem('hi-theme-v2');
    return saved === 'light' || saved === 'dark' || saved === 'system' ? saved : 'system';
  });
  const [systemDark, setSystemDark] = useState(() => window.matchMedia('(prefers-color-scheme: dark)').matches);
  const dark = themePreference === 'system' ? systemDark : themePreference === 'dark';
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [modelOpen, setModelOpen] = useState(false);
  const [modeOpen, setModeOpen] = useState(false);
  const [responseMode, setResponseMode] = useState<ResponseMode>(() => {
    const saved = localStorage.getItem('hi-response-mode-v1');
    return saved === 'playful' ? 'playful' : 'standard';
  });
  const [currentTime, setCurrentTime] = useState(() => formatTime(new Date()));
  const [selectedModel, setSelectedModel] = useState<Model>('Gemini');
  const [view, setView] = useState<View>('chat');
  const [conversation, setConversation] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState(() => {
    try {
      return sessionStorage.getItem(DRAFT_STORAGE_KEY) ?? '';
    } catch {
      return '';
    }
  });
  const [notice, setNotice] = useState('');
  const [copied, setCopied] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const mobileMenuRef = useRef<HTMLButtonElement>(null);
  const mobileCloseRef = useRef<HTMLButtonElement>(null);
  const responsePreview = conversation === responsePreviews.loading ? 'loading'
    : conversation === responsePreviews.error ? 'error' : undefined;

  useEffect(() => {
    if (!mobileOpen) return;
    const mobile = window.matchMedia('(max-width: 800px)');
    const closeOnDesktop = (event: MediaQueryListEvent) => {
      if (!event.matches) setMobileOpen(false);
    };
    mobile.addEventListener('change', closeOnDesktop);
    mobileCloseRef.current?.focus();
    return () => {
      mobile.removeEventListener('change', closeOnDesktop);
      mobileMenuRef.current?.focus();
    };
  }, [mobileOpen]);

  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    localStorage.setItem('hi-theme-v3', themePreference);
  }, [dark, themePreference]);

  useEffect(() => {
    const appearance = window.matchMedia('(prefers-color-scheme: dark)');
    const updateAppearance = (event: MediaQueryListEvent) => setSystemDark(event.matches);
    setSystemDark(appearance.matches);
    appearance.addEventListener('change', updateAppearance);
    return () => appearance.removeEventListener('change', updateAppearance);
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setCurrentTime(formatTime(new Date())), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    localStorage.setItem('hi-response-mode-v1', responseMode);
  }, [responseMode]);

  useEffect(() => {
    const onShortcut = (event: globalThis.KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        newChat();
      }
      if (event.key === 'Escape') {
        setModelOpen(false);
        setModeOpen(false);
        setMobileOpen(false);
      }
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

  function updateDraft(value: string) {
    setInput(value);
    try {
      if (value) sessionStorage.setItem(DRAFT_STORAGE_KEY, value);
      else sessionStorage.removeItem(DRAFT_STORAGE_KEY);
    } catch {
      // The composer still works when browser storage is unavailable.
    }
  }

  function newChat() {
    setConversation(null);
    setMessages([]);
    setView('chat');
    setMobileOpen(false);
    setModelOpen(false);
    setModeOpen(false);
    updateDraft('');
    window.setTimeout(() => inputRef.current?.focus(), 50);
  }

  function openPreview(title: string) {
    const isCodeSample = title === 'A small JavaScript example';
    setConversation(title);
    setView('chat');
    setMobileOpen(false);
    if (title === responsePreviews.loading || title === responsePreviews.error) {
      setMessages([{ role: 'user', text: 'Help me plan a project.' }]);
      return;
    }
    setMessages([
      { role: 'user', text: title },
      {
        role: 'assistant',
        text: isCodeSample
          ? 'You can use the **remainder operator** to check whether a number divides evenly by two.'
          : 'This is a sample conversation preview. Provider connections are not active yet, so new messages will not be sent to an AI service.',
        code: isCodeSample ? 'function isEven(number) {\n  return number % 2 === 0;\n}\n\nisEven(8); // true' : undefined,
        timestamp: 'Sample · Today',
      },
    ]);
  }

  function submit(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (responsePreview === 'loading') return;
    const text = input.trim();
    if (!text) return;
    setConversation((current) => current ?? text.slice(0, 38));
    setMessages((current) => [...current, { role: 'user', text }]);
    updateDraft('');
    setNotice('Provider integrations are planned for a later stage. Your message was not sent.');
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      submit();
    }
  }

  function chooseModel(model: Model) {
    setSelectedModel(model);
    setModelOpen(false);
    setNotice(`${model} is ${model === 'Claude' ? 'coming soon' : 'planned'} and is not available yet.`);
  }

  function chooseResponseMode(mode: ResponseMode) {
    setResponseMode(mode);
    setModeOpen(false);
    setNotice(`${mode === 'playful' ? 'Playful' : 'Standard'} tone saved. It will apply when a provider is connected.`);
  }

  async function copyMessage(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setNotice('Clipboard access is not available in this browser.');
    }
  }

  const currentModel = models.find((item) => item.name === selectedModel)!;
  const composer = (
    <Composer
      input={input}
      setInput={updateDraft}
      submit={submit}
      onKeyDown={onKeyDown}
      inputRef={inputRef}
      loading={responsePreview === 'loading'}
    />
  );

  return (
    <div className={`app-shell ${collapsed ? 'sidebar-collapsed' : ''} ${mobileOpen ? 'mobile-open' : ''}`}>
      <Sidebar
        view={view}
        conversation={conversation}
        collapsed={collapsed}
        onNewConversation={newChat}
        onOpenPreview={openPreview}
        onOpenSettings={() => { setView('settings'); setMobileOpen(false); }}
        onToggleCollapsed={() => setCollapsed((value) => !value)}
        onCloseMobile={() => setMobileOpen(false)}
        mobileCloseRef={mobileCloseRef}
        onSearch={() => setNotice('Conversation search will be available in a later stage.')}
      />
      {mobileOpen && <button className="scrim" aria-label="Close navigation" onClick={() => setMobileOpen(false)} />}

      <main className="main-panel" inert={mobileOpen}>
        <header className="topbar">
          <div className="topbar-left">
            <button ref={mobileMenuRef} className="icon-button mobile-menu" aria-label="Open navigation" aria-expanded={mobileOpen} onClick={() => { setCollapsed(false); setMobileOpen(true); }}>
              <Menu size={19} />
            </button>
            <div className="breadcrumbs">
              <span>{view === 'settings' ? 'Workspace' : 'Conversations'}</span>
              {view === 'settings' && <><span className="crumb-slash">/</span><strong>Settings</strong></>}
            </div>
          </div>
          <div className="topbar-actions">
            <ResponseModePicker
              mode={responseMode}
              open={modeOpen}
              onToggle={() => { setModeOpen((value) => !value); setModelOpen(false); }}
              onClose={() => setModeOpen(false)}
              onSelect={chooseResponseMode}
            />
            <time className="live-clock" aria-label={`Local time ${currentTime}`} title="Local time">
              <Clock3 size={14} aria-hidden="true" />
              <span>{currentTime}</span>
            </time>
            {view === 'chat' && (
              <ModelPicker
                currentModel={currentModel}
                selectedModel={selectedModel}
                open={modelOpen}
                onToggle={() => { setModelOpen((value) => !value); setModeOpen(false); }}
                onClose={() => setModelOpen(false)}
                onSelect={chooseModel}
              />
            )}
            <span className="topbar-divider" />
            <button
              className="icon-button theme-button"
              aria-label={`Switch to ${dark ? 'light' : 'dark'} theme`}
              title={`Switch to ${dark ? 'light' : 'dark'} theme`}
              onClick={() => setThemePreference(dark ? 'light' : 'dark')}
            >
              {dark ? <Sun size={17} /> : <Moon size={17} />}
            </button>
            <button className="help-button" onClick={() => setNotice('Habibi Intelligence help is coming soon.')}>
              <CircleHelp size={16} /><span>Help</span>
            </button>
          </div>
        </header>

        {view === 'settings' ? (
          <SettingsView themePreference={themePreference} setThemePreference={setThemePreference} />
        ) : messages.length === 0 ? (
          <WelcomeView composer={composer} setInput={updateDraft} inputRef={inputRef} />
        ) : (
          <ConversationView
            conversation={conversation}
            messages={messages}
            composer={composer}
            responsePreview={responsePreview}
            copied={copied}
            copyMessage={copyMessage}
            onConversationOptions={() => setNotice('Conversation controls will be available in a later stage.')}
          />
        )}
        {notice && <StatusToast message={notice} onDismiss={() => setNotice('')} />}
      </main>
    </div>
  );
}
