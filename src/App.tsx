import { useEffect, useEffectEvent, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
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
import { models, type Message, type Model, type ResponseMode, type View } from './design';

import { ConversationSearch } from './components/ConversationSearch';
import { ConversationActions } from './components/ConversationActions';
import { ChatFolders } from './components/ChatFolders';
import { WeatherWidget } from './components/WeatherWidget';
import { LessonWidget } from './components/LessonWidget';
import { useAttachmentDraft } from './components/Attachments';
import { SharedChat } from './components/SharedChat';
import { ShareConversation } from './components/ShareConversation';
import { getWeatherPreferences, saveWeatherPreferences } from './weather-preferences';
import { getDraft, setDraft, useWorkspace, workspaceRequest } from './useWorkspace';
import { type AppearancePreferences, type ConversationSearchHit, type IncomingShare, type SaveProvider, type SharedTarget } from './workspace-contract';
import { defaultAppearance, getGuestAppearance, resolveAppearance, saveGuestAppearance } from './appearance';
import { copyFor, WorkspaceLanguage } from './workspace-language';

function formatTime(date: Date) {
  return [date.getHours(), date.getMinutes(), date.getSeconds()]
    .map((part) => String(part).padStart(2, '0'))
    .join(':');
}

export default function App() {
  const guest = /^\/guest\/?$/u.test(window.location.pathname);
  const [appearance, setAppearance] = useState(() => guest ? getGuestAppearance() : defaultAppearance);
  const t = copyFor(appearance.language);
  const [systemDark, setSystemDark] = useState(() => window.matchMedia('(prefers-color-scheme: dark)').matches);
  const dark = appearance.theme === 'system' ? systemDark : appearance.theme === 'dark';
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [modelOpen, setModelOpen] = useState(false);
  const [modeOpen, setModeOpen] = useState(false);
  const [responseMode, setResponseMode] = useState<ResponseMode>('standard');
  const [now, setNow] = useState(() => new Date());
  const currentTime = formatTime(now);
  const [weatherPreferences, setWeatherPreferences] = useState(getWeatherPreferences);
  useEffect(() => { saveWeatherPreferences(weatherPreferences); }, [weatherPreferences]);
  const [selectedModel, setSelectedModel] = useState<SaveProvider>('Gemma');
  const [temporaryProvider, setTemporaryProvider] = useState<SaveProvider>('Gemma');
  const [view, setView] = useState<View>('chat');
  const [searchOpen, setSearchOpen] = useState(false);
  const [foldersOpen, setFoldersOpen] = useState(false);
  const [historyScope, setHistoryScope] = useState('all');
  const [searchHit, setSearchHit] = useState<ConversationSearchHit>();
  const [settingsSection, setSettingsSection] = useState('appearance');
  const [guestMessages, setGuestMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [notice, setNotice] = useState('');
  const [incomingShares, setIncomingShares] = useState<IncomingShare[]>([]);
  const [ownedShares, setOwnedShares] = useState<string[]>([]);
  const [activeShare, setActiveShare] = useState<SharedTarget>();
  const [manageShare, setManageShare] = useState<string>();
  const shareTrigger = useRef<HTMLElement | null>(null);
  const workspace = useWorkspace(setNotice, guest);
  const { temporary } = workspace;
  const owner = workspace.account?.profile.id;
  useEffect(() => {
    if (owner) setInput(getDraft(owner));
  }, [owner]);
  const preferences = workspace.account?.preferences;
  const active = workspace.active;
  const sharing = workspace.account?.sharingSupported === true;
  const sharedTarget = activeShare ?? (sharing && active && owner && (active.shared || ownedShares.includes(active.id))
    ? { owner, id: active.id } : undefined);
  const attachments = useAttachmentDraft(input, JSON.stringify([owner, workspace.mode, view, temporary, active?.id, sharedTarget]));
  const chatTools = workspace.account?.conversationTools === true;
  const folders = workspace.account?.folders ?? [];
  const available = workspace.account?.availableProviders ?? [];
  const paused = workspace.account?.pausedProviders ?? [];

  useEffect(() => {
    if (!owner || !sharing) return;
    const controller = new AbortController();
    let pending = false;
    async function refresh() {
      if (pending || document.visibilityState === 'hidden') return;
      pending = true;
      try {
        const { conversations, owned } = await workspaceRequest<{ conversations: IncomingShare[]; owned: string[] }>('/sharing/incoming', 'GET', undefined, controller.signal);
        if (!controller.signal.aborted) { setIncomingShares(conversations); setOwnedShares(owned); }
      } catch { /* The next refresh can recover after an interruption. */ }
      finally { pending = false; }
    }
    void refresh();
    const timer = window.setInterval(refresh, 6000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [owner, sharing]);

  useEffect(() => {
    if (!preferences) return;
    setAppearance(resolveAppearance(preferences));
    setResponseMode(preferences.responseMode ?? 'standard');
    setSelectedModel(preferences.provider ?? 'Gemma');
  }, [preferences]);
  const [copied, setCopied] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const mobileMenuRef = useRef<HTMLButtonElement>(null);
  const mobileCloseRef = useRef<HTMLButtonElement>(null);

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
    const root = document.documentElement;
    root.dataset.theme = dark ? 'dark' : 'light';
    root.dataset.accent = appearance.accentColor;
    root.dataset.chatText = appearance.chatTextSize;
    root.toggleAttribute('data-reduce-motion', appearance.reduceMotion);
    root.toggleAttribute('data-high-contrast', appearance.highContrast);
    root.lang = appearance.language;
    if (guest) saveGuestAppearance(appearance);
  }, [appearance, dark, guest]);

  useEffect(() => {
    const scheme = window.matchMedia('(prefers-color-scheme: dark)');
    const updateAppearance = (event: MediaQueryListEvent) => setSystemDark(event.matches);
    setSystemDark(scheme.matches);
    scheme.addEventListener('change', updateAppearance);
    return () => scheme.removeEventListener('change', updateAppearance);
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const newConversationShortcut = useEffectEvent(() => { clearChat(); });

  useEffect(() => {
    const onShortcut = (event: globalThis.KeyboardEvent) => {
      if (searchOpen) return;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        newConversationShortcut();
      }
      if (event.key === 'Escape') {
        setModelOpen(false);
        setModeOpen(false);
        setMobileOpen(false);
      }
    };
    window.addEventListener('keydown', onShortcut);
    return () => window.removeEventListener('keydown', onShortcut);
  }, [searchOpen]);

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
    if (owner && !temporary) setDraft(owner, value);
  }

  function clearChat() {
    if (workspace.busy) return;
    attachments.clear();
    workspace.resetActive();
    setActiveShare(undefined);
    setGuestMessages([]);
    setHistoryScope('all');
    setView('chat');
    setMobileOpen(false);
    setModelOpen(false);
    setModeOpen(false);
    if (temporary && owner) setInput(getDraft(owner));
    else updateDraft('');
    window.setTimeout(() => inputRef.current?.focus(), 50);
  }

  function startTemporary() {
    if (workspace.busy) return;
    attachments.clear();
    workspace.resetActive(true);
    setActiveShare(undefined);
    setView('chat');
    setInput('');
    setMobileOpen(false);
    setModelOpen(false);
    setModeOpen(false);
    setTemporaryProvider(available.includes(selectedModel) ? selectedModel : available[0] ?? selectedModel);
    window.setTimeout(() => inputRef.current?.focus(), 50);
  }

  async function openSaved(id: string, hit?: ConversationSearchHit) {
    if (!await workspace.open(id)) return false;
    setActiveShare(undefined);
    if (temporary && owner) setInput(getDraft(owner));
    setSearchHit(hit);
    setView('chat');
    setMobileOpen(false);
    return true;
  }

  async function submit(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (workspace.busy) return;
    const text = input.trim();
    if (attachments.loading || text.length > attachments.remaining || (!text && !attachments.files.length)) return;
    if (workspace.mode !== 'guest') {
      if (workspace.mode !== 'ready') {
        setNotice(workspace.mode === 'expired' ? 'Sign in again to save this draft.' : 'Saved conversations are unavailable. Your draft is still here.');
        return;
      }
      await workspace.save(text, active?.provider ?? (temporary ? temporaryProvider : selectedModel), responseMode, () => { updateDraft(''); attachments.clear(); }, attachments.files);
      return;
    }
    setGuestMessages((current) => [...current, { role: 'user', text }]);
    updateDraft('');
    setNotice(t('Your guest message stays in this tab.'));
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
  }

  function updateAppearance(changes: Partial<AppearancePreferences>) {
    setAppearance((current) => ({ ...current, ...changes }));
    workspace.savePreference(changes);
  }

  function chooseModel(model: Model) {
    if (model === 'Claude' && !workspace.account?.personalIntegrations) return;
    if (workspace.busy) { setModelOpen(false); return; }
    if (temporary && active && active.provider !== model) {
      setNotice(t('Start a new temporary chat to change models.'));
      setModelOpen(false);
      return;
    }
    if (active && active.provider !== model) {
      workspace.resetActive();
    }
    if (temporary) setTemporaryProvider(model);
    else {
      setSelectedModel(model);
      workspace.savePreference({ provider: model });
    }
    setModelOpen(false);
    if (!available.includes(model)) setNotice(temporary ? t('This provider is unavailable.') : 'Messages can be saved while this provider is unavailable.');
  }

  function chooseResponseMode(mode: ResponseMode) {
    setResponseMode(mode);
    workspace.savePreference({ responseMode: mode });
    setModeOpen(false);
    setNotice(`${mode === 'playful' ? 'Playful' : 'Standard'} tone saved.`);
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

  const displayedModel = active?.provider ?? (temporary ? temporaryProvider : selectedModel);
  const canGenerate = available.includes(displayedModel);
  const currentModel = models.find((item) => item.name === displayedModel)!;
  const displayedMessages = active?.messages.filter(({ id }) => id !== workspace.replyDraft?.replace).map((message) => ({
    ...message, timestamp: new Date(message.timestamp).toLocaleString(appearance.language === 'pl' ? 'pl-PL' : [], { dateStyle: 'short', timeStyle: 'short' }),
  })) ?? guestMessages;
  const status = temporary ? t('Temporary chat. Messages clear when you leave this chat or refresh. AI requests still count towards usage limits.') : workspace.mode === 'guest' ? (
    <>Guest messages stay in this tab. <a href="/login">Sign in with Google</a> for saved chats and AI replies.</>
  ) : workspace.mode === 'unavailable' ? (
    <>Saved conversations are temporarily unavailable. <button className="workspace-action" onClick={workspace.retry}>Retry</button></>
  ) : workspace.mode === 'loading' ? t('Checking your workspace…')
    : canGenerate ? t(displayedModel === 'Gemma' ? 'Gemma 4 runs on Cloudflare Workers AI. Replies can contain mistakes.'
      : 'Replies use your API key and count towards your provider usage.')
    : paused.includes(displayedModel) ? 'This provider is paused. You can still save messages.'
      : displayedModel !== 'Gemma' && workspace.account?.personalIntegrations ? t('Connect an API key in Settings → Integrations to get replies from this provider.')
        : 'This model is unavailable. You can still save messages.';
  const composer = (
    <Composer
      input={input}
      setInput={updateDraft}
      submit={submit}
      onKeyDown={onKeyDown}
      inputRef={inputRef}
      loading={workspace.busy}
      onStop={workspace.replyDraft !== null ? workspace.stopReply : undefined}
      readOnly={workspace.busy}
      maxLength={attachments.remaining}
      attachments={workspace.account?.uploadsSupported && workspace.mode === 'ready' ? attachments : undefined}
      actionLabel={t(workspace.mode === 'ready' && !canGenerate && !temporary ? 'Save message' : 'Send message')}
    />
  );

  const ownedActions = active && !temporary && !activeShare ? <ConversationActions key={active.id} title={active.title} busy={workspace.busy}
    chat={active} folders={folders} organize={chatTools ? workspace.organize : undefined}
    summary={workspace.account?.summariesSupported ? { canGenerate: available.includes(active.provider) } : undefined}
    onShare={sharing ? () => { shareTrigger.current = document.activeElement as HTMLElement; setManageShare(active.id); } : undefined}
    rename={workspace.rename} remove={workspace.remove} /> : undefined;

  if (workspace.mode === 'expired') return (
    <main className="session-expired"><h1>Your session has ended</h1>
      <p>Sign in to open your workspace again.</p><a className="workspace-action" href="/login">Sign in</a></main>
  );
  const workspaceView = (
    <div className={`app-shell ${collapsed ? 'sidebar-collapsed' : ''} ${mobileOpen ? 'mobile-open' : ''}`}>
      <Sidebar
        view={view}
        activeId={temporary ? undefined : active?.id}
        profile={workspace.account?.profile}
        saved={workspace.account?.conversations ?? []}
        savedEnabled={workspace.mode === 'ready'}
        busy={workspace.busy}
        onOpenSaved={(id) => { void openSaved(id); }}
        collapsed={collapsed}
        onNewConversation={clearChat}
        onOpenSettings={() => { setSettingsSection('appearance'); setView('settings'); setMobileOpen(false); }}
        onToggleCollapsed={() => setCollapsed((value) => !value)}
        onCloseMobile={() => setMobileOpen(false)}
        mobileCloseRef={mobileCloseRef}
        onSearch={workspace.account?.conversationSearch ? () => setSearchOpen(true) : undefined}
        chatTools={chatTools} folders={folders} historyScope={historyScope} onHistoryScope={setHistoryScope}
        onNewTemporary={startTemporary} onFolders={() => { setMobileOpen(false); setFoldersOpen(true); }}
        shared={sharing ? incomingShares : undefined} activeShare={activeShare}
        onOpenShared={(chat) => {
          if (workspace.busy) return;
          workspace.resetActive();
          setActiveShare({ owner: chat.owner, id: chat.id });
          setView('chat'); setMobileOpen(false); setModelOpen(false); setModeOpen(false);
        }}
      />
      {mobileOpen && <button className="scrim" aria-label={t('Close navigation')} onClick={() => setMobileOpen(false)} />}

      <main className="main-panel" inert={mobileOpen}>
        <header className="topbar">
          <div className="topbar-left">
            <button ref={mobileMenuRef} className="icon-button mobile-menu" aria-label={t('Open navigation')} aria-expanded={mobileOpen} onClick={() => { setCollapsed(false); setMobileOpen(true); }}>
              <Menu size={19} />
            </button>
            <div className="breadcrumbs">
              <span>{t(guest ? 'Guest workspace' : view === 'settings' ? 'Workspace' : 'Conversations')}</span>
              {view === 'settings' && <><span className="crumb-slash">/</span><strong>{t('Settings')}</strong></>}
            </div>
          </div>
          <div className="topbar-actions">
            {!sharedTarget && <ResponseModePicker
              mode={responseMode}
              open={modeOpen}
              onToggle={() => { setModeOpen((value) => !value); setModelOpen(false); }}
              onClose={() => setModeOpen(false)}
              onSelect={chooseResponseMode}
            />}
            <div className={owner ? 'topbar-widgets has-lessons' : 'topbar-widgets'}>
              <time className="live-clock" aria-label={`${t('Local time')} ${currentTime}`} title={t('Local time')}>
                <Clock3 size={14} aria-hidden="true" />
                <span>{currentTime.slice(0, 5)}<span className="clock-seconds">{currentTime.slice(5)}</span></span>
              </time>
              {owner && <LessonWidget key={owner} now={now} onOpen={() => { setModeOpen(false); setModelOpen(false); }} />}
              <WeatherWidget key={`${weatherPreferences.location.latitude}/${weatherPreferences.location.longitude}`}
                preferences={weatherPreferences} onOpen={() => { setModeOpen(false); setModelOpen(false); }} />
            </div>
            {view === 'chat' && !sharedTarget && (
              <ModelPicker
                currentModel={currentModel}
                selectedModel={displayedModel}
                available={available}
                paused={paused}
                personalIntegrations={workspace.account?.personalIntegrations}
                open={modelOpen}
                onToggle={() => { setModelOpen((value) => !value); setModeOpen(false); }}
                onClose={() => setModelOpen(false)}
                onSelect={chooseModel}
              />
            )}
            <span className="topbar-divider" />
            <button
              className="icon-button theme-button"
              aria-label={t(dark ? 'Switch to light theme' : 'Switch to dark theme')}
              title={t(dark ? 'Switch to light theme' : 'Switch to dark theme')}
              onClick={() => updateAppearance({ theme: dark ? 'light' : 'dark' })}
            >
              {dark ? <Sun size={17} /> : <Moon size={17} />}
            </button>
            <a className="help-button" href="/help" target="_blank" rel="noopener" aria-label={t('Help (opens in a new tab)')}>
              <CircleHelp size={16} /><span>{t('Help')}</span>
            </a>
          </div>
        </header>

        {view === 'settings' ? (
          <SettingsView appearance={appearance} onAppearanceChange={updateAppearance} workspaceMode={workspace.mode} available={available}
            account={workspace.account} onImport={workspace.retry} activeSection={settingsSection} onSectionChange={setSettingsSection}
            onProviderState={workspace.updateProviders} weatherPreferences={weatherPreferences} onWeatherChange={setWeatherPreferences} />
        ) : sharedTarget ? (
          <SharedChat key={sharedTarget.owner + '/' + sharedTarget.id} target={sharedTarget} actions={ownedActions} onLeave={() => {
            setIncomingShares((current) => current.filter((chat) => chat.id !== sharedTarget.id || chat.owner !== sharedTarget.owner));
            clearChat();
          }} />
        ) : !temporary && !active && guestMessages.length === 0 ? (
          <WelcomeView composer={composer} setInput={updateDraft} inputRef={inputRef} workspaceStatus={status} />
        ) : (
          <ConversationView
            key={active?.id ?? (temporary ? 'temporary' : 'guest')}
            searchHit={searchHit?.id === active?.id ? searchHit : undefined}
            conversation={active?.title ?? (temporary ? t('Temporary chat') : guestMessages[0]?.text.slice(0, 38) ?? null)}
            messages={displayedMessages}
            saved={Boolean(active) && !temporary}
            temporary={temporary} archived={Boolean(active?.archived)} busy={workspace.busy}
            workspaceStatus={status}
            actions={ownedActions}
            onEdit={active && chatTools ? (id, text) => workspace.editMessage(id, text, responseMode) : undefined}
            onBranch={active && chatTools && !temporary ? async (id) => {
              if (!await workspace.branch(id)) return false;
              setSearchHit(undefined);
              setHistoryScope(active.folderId ?? 'all');
              setNotice(t('Branched conversation created.'));
              return true;
            } : undefined}
            onFeedback={active && chatTools ? workspace.rateReply : undefined}
            composer={composer}
            partialReply={workspace.replyDraft?.text ?? null}
            recovering={workspace.replyDraft?.recovering}
            onRegenerate={workspace.account?.regenerateReply && canGenerate && !workspace.busy &&
              active?.messages.at(-1)?.role === 'assistant' && active.messages.at(-2)?.role === 'user'
              ? () => workspace.regenerateReply(responseMode) : undefined}
            onContinue={active && canGenerate && !workspace.busy ? () => {
              void workspace.save('Continue your previous answer from where it stopped.', active.provider, responseMode, () => undefined);
            } : undefined}
            onRetry={canGenerate && !workspace.busy && active?.messages.at(-1)?.role === 'user'
              ? () => workspace.retryReply(responseMode) : undefined}
            copied={copied}
            copyMessage={copyMessage}
          />
        )}
        {notice && <StatusToast message={notice} onDismiss={() => setNotice('')} />}
      </main>
      {manageShare && <ShareConversation id={manageShare} key={manageShare}
        onShared={() => workspace.markShared(manageShare)}
        onClose={() => {
          setManageShare(undefined);
          if (shareTrigger.current?.isConnected) shareTrigger.current.focus();
          else document.querySelector<HTMLButtonElement>('.share-header-button')?.focus();
        }} />}
      {searchOpen && workspace.mode === 'ready' && <ConversationSearch
        recent={workspace.account?.conversations ?? []}
        onClose={() => setSearchOpen(false)}
        onOpen={(hit) => openSaved(hit.id, hit)}
      />}
      {foldersOpen && chatTools && <ChatFolders folders={folders} saved={workspace.account?.conversations ?? []}
        busy={workspace.busy} onClose={() => setFoldersOpen(false)} onOpen={(id) => {
          setHistoryScope(id);
          setFoldersOpen(false);
          if (window.matchMedia('(max-width: 800px)').matches) setMobileOpen(true);
        }} onSave={(folder, create) => workspace.changeFolder(create ? 'POST' : 'PATCH', folder.id, folder)}
        onRemove={async (id) => {
          if (!await workspace.changeFolder('DELETE', id)) return false;
          if (historyScope === id) setHistoryScope('all');
          return true;
        }} />}
    </div>
  );
  return <WorkspaceLanguage value={appearance.language}>{workspaceView}</WorkspaceLanguage>;
}
