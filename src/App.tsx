import { imageIntent, validFluxPrompt, FLUX_PROMPT_LIMIT } from './flux-contract';
import type { ReplyProblem } from './components/ReplyIssue';
import { startImageRun, type ImageRun } from './image-generation/progress';
import { WEB_SEARCH_PREFIX, webSearchIntent } from './web-search-contract';
import { fileInstruction, fileRequest } from './generated-file-contract';
import { useCallback, useEffect, useEffectEvent, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { IconSet, CircleHelp, Clock3, Menu, Moon, Sun } from './icons';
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

import { settingsNavigation, settingsParent } from './components/SettingsView';
import { ConversationSearch } from './components/ConversationSearch';
import { ConversationActions, type ConversationMenuTarget } from './components/ConversationActions';
import { ChatFolders } from './components/ChatFolders';
import { WeatherWidget } from './components/WeatherWidget';
import { LessonWidget } from './components/LessonWidget';
import { useAttachmentDraft } from './components/Attachments';
import { SharedChat } from './components/SharedChat';
import { ShareConversation } from './components/ShareConversation';
import { openLocation, useWeatherPlace } from './location';
import { getWeatherPreferences, saveWeatherPreferences } from './weather-preferences';
import { getDraft, setDraft, signInPath, useWorkspace, workspaceRequest, WorkspaceRequestError } from './useWorkspace';
import { LANGUAGE_DETAILS, RTL_LANGUAGES, type AppearancePreferences, type ConversationSearchHit, type IncomingShare, type SaveProvider, type SavedMessage, type SharedTarget } from './workspace-contract';
import { defaultAppearance, getGuestAppearance, resolveAppearance, saveGuestAppearance } from './appearance';
import { ReduceSensitive } from './components/SensitiveContent';
import { copyFor, useLanguagePack, WorkspaceLanguage } from './workspace-language';
import { useDeviceExperience } from './device-experience';
import { NotificationOnboarding } from './components/DevicePermissions';
import { notificationTarget } from './notification-contract';
import { useBackButton } from './mobile-ui-v3/useBackButton';
import { useMobileUI } from './mobile-ui-v3/useMobileUI';
import { MobileUI } from './mobile-ui-v3/context';

const MOBILE_NAV_QUERY = '(max-width: 800px), (max-width: 950px) and (max-height: 500px) and (hover: none) and (pointer: coarse)';

function formatTime(date: Date) {
  return [date.getHours(), date.getMinutes(), date.getSeconds()]
    .map((part) => String(part).padStart(2, '0'))
    .join(':');
}

export default function App() {
  const { mobile, pending: mobilePending } = useMobileUI();
  const [glanceSlot, setGlanceSlot] = useState<HTMLElement | null>(null);
  const guest = /^\/guest\/?$/u.test(window.location.pathname);
  const [appearance, setAppearance] = useState(() => guest ? getGuestAppearance() : defaultAppearance);
  const language = useLanguagePack(appearance.language);
  const t = copyFor(language);
  const [systemDark, setSystemDark] = useState(() => window.matchMedia('(prefers-color-scheme: dark)').matches);
  const dark = appearance.theme === 'system' ? systemDark : appearance.theme === 'dark';
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [modelOpen, setModelOpen] = useState(false);
  const [modeOpen, setModeOpen] = useState(false);
  const [responseMode, setResponseMode] = useState<ResponseMode>('standard');
  const [reduceSensitive, setReduceSensitive] = useState(true);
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
  const [calendarResult, setCalendarResult] = useState<string>();
  const [guestMessages, setGuestMessages] = useState<Message[]>([]);
  const [imageMode, setImageMode] = useState<'auto' | 'image' | 'text'>('auto');
  const [guestImageEnabled, setGuestImageEnabled] = useState(false);
  const [guestGenerating, setGuestGenerating] = useState(false);
  const [guestImageRun, setGuestImageRun] = useState<ImageRun>();
  const [guestImageProblem, setGuestImageProblem] = useState<ReplyProblem>();
  const guestImageRequest = useRef<AbortController>(undefined);
  const guestImageBusy = useRef(false);
  const [input, setInput] = useState('');
  const [notice, setNoticeState] = useState<{ text: string; reference?: string }>();
  const setNotice = useCallback((text: string, reference?: string) => setNoticeState(text ? { text, reference } : undefined), []);
  const [incomingShares, setIncomingShares] = useState<IncomingShare[]>([]);
  const [ownedShares, setOwnedShares] = useState<string[]>([]);
  const [activeShare, setActiveShare] = useState<SharedTarget>();
  const [manageShare, setManageShare] = useState<string>();
  const [chatMenu, setChatMenu] = useState<ConversationMenuTarget>();
  const shareTrigger = useRef<HTMLElement | null>(null);
  const workspace = useWorkspace(setNotice, guest);
  const { temporary } = workspace;
  const imageEnabled = workspace.mode === 'guest' ? guestImageEnabled : workspace.account?.imageGeneration === true;
  const requestedFile = workspace.mode === 'ready' ? fileRequest(input) : undefined;
  const imageSelected = imageEnabled && (imageMode === 'image' || (imageMode === 'auto' && !requestedFile && imageIntent(input) === 'generate'));
  useEffect(() => {
    if (workspace.mode !== 'guest') return;
    const controller = new AbortController();
    void fetch('/api/guest-image', { cache: 'no-store', signal: controller.signal }).then(async (response) => {
      if (response.ok) setGuestImageEnabled((await response.json()).enabled === true);
    }).catch(() => {});
    return () => controller.abort();
  }, [workspace.mode]);
  const owner = workspace.account?.profile.id;
  const weatherHere = useWeatherPlace(weatherPreferences, t('My location'));
  const places = workspace.account?.places;
  useEffect(() => openLocation(places ? owner : undefined), [owner, places]);
  useEffect(() => {
    if (owner) setInput(getDraft(owner));
  }, [owner]);
  const preferences = workspace.account?.preferences;
  const active = workspace.active;
  const sharing = workspace.account?.sharingSupported === true;
  const sharedTarget = activeShare ?? (sharing && active && owner && (active.shared || ownedShares.includes(active.id))
    ? { owner, id: active.id } : undefined);
  const viewedChat = view === 'chat' && (sharedTarget?.id ?? (!temporary && active?.id));
  const device = useDeviceExperience(owner, viewedChat ? '/workspace?conversation=' + viewedChat +
    (sharedTarget && sharedTarget.owner !== owner ? '&owner=' + sharedTarget.owner : '') : '/workspace');
  const [incomingLink, setIncomingLink] = useState(() => notificationTarget(window.location.pathname + window.location.search));
  const reconnect = useEffectEvent(() => { if (workspace.mode === 'unavailable') workspace.retry(); });
  useEffect(() => {
    const handle = () => reconnect();
    window.addEventListener('online', handle);
    return () => window.removeEventListener('online', handle);
  }, []);
  useEffect(() => {
    const receive = (event: MessageEvent) => {
      if (event.source !== navigator.serviceWorker.controller || event.data?.type !== 'hi-notification-open') return;
      setIncomingLink(notificationTarget(event.data.path));
    };
    navigator.serviceWorker?.addEventListener('message', receive);
    const clearBadge = () => { if (!document.hidden) void navigator.clearAppBadge?.().catch(() => {}); };
    clearBadge();
    document.addEventListener('visibilitychange', clearBadge);
    return () => {
      navigator.serviceWorker?.removeEventListener('message', receive);
      document.removeEventListener('visibilitychange', clearBadge);
    };
  }, []);
  const followLink = useEffectEvent((link: string) => {
    const params = new URL(link, window.location.origin).searchParams;
    const id = params.get('conversation');
    const sharedOwner = params.get('owner');
    const section = params.get('settings');
    if (section) {
      if (section === 'calendar') setCalendarResult(params.get('result') ?? undefined);
      setSettingsSection(section === 'security' && !workspace.account?.twoFactorSupported ? 'privacy' : section);
      setView('settings');
    } else if (id && sharedOwner && sharedOwner !== owner) {
      setActiveShare({ owner: sharedOwner, id });
      setView('chat');
    } else if (id) { void openSaved(id); }
  });
  useEffect(() => {
    if (!owner || !incomingLink || workspace.busy) return;
    followLink(incomingLink);
    setIncomingLink(undefined);
    if (window.location.search) history.replaceState(null, '', '/workspace');
  }, [owner, incomingLink, workspace.busy]);
  const attachments = useAttachmentDraft(input, JSON.stringify([owner, workspace.mode, view, temporary, active?.id, sharedTarget]));
  const chatTools = workspace.account?.conversationTools === true;
  const folders = workspace.account?.folders ?? [];
  const available = workspace.account?.availableProviders ?? [];
  const paused = workspace.account?.pausedProviders ?? [];
  const closeChatMenu = useCallback((restoreFocus = true) => {
    setChatMenu(undefined);
    if (restoreFocus) requestAnimationFrame(() => {
      if (chatMenu?.trigger.isConnected) chatMenu.trigger.focus({ preventScroll: true });
      else document.querySelector<HTMLButtonElement>('.new-chat:not(:disabled)')?.focus({ preventScroll: true });
    });
  }, [chatMenu]);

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
    setReduceSensitive(preferences.reduceSensitive !== false);
  }, [preferences]);
  const [copied, setCopied] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const mobileMenuRef = useRef<HTMLButtonElement>(null);
  const mobileCloseRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!mobileOpen) return;
    const narrow = window.matchMedia(MOBILE_NAV_QUERY);
    const closeOnDesktop = (event: MediaQueryListEvent) => {
      if (!mobile && !event.matches) setMobileOpen(false);
    };
    narrow.addEventListener('change', closeOnDesktop);
    mobileCloseRef.current?.focus();
    return () => {
      narrow.removeEventListener('change', closeOnDesktop);
      mobileMenuRef.current?.focus();
    };
  }, [mobileOpen, mobile]);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = dark ? 'dark' : 'light';
    root.lang = appearance.language;
    root.dir = RTL_LANGUAGES.has(appearance.language) ? 'rtl' : 'ltr';
    document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.setAttribute('content',
      mobile || mobilePending ? (dark ? '#000000' : '#ffffff') : (dark ? '#15101d' : '#f8f5fc'));
    root.dataset.accent = appearance.accentColor;
    root.dataset.chatText = appearance.chatTextSize;
    root.toggleAttribute('data-reduce-motion', appearance.reduceMotion);
    root.toggleAttribute('data-high-contrast', appearance.highContrast);
    if (guest) saveGuestAppearance(appearance);
  }, [appearance, dark, guest, mobile, mobilePending]);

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

  const settingsPage = view === 'settings' && settingsSection !== 'overview';
  useBackButton(!mobile ? undefined : mobileOpen ? `sidebar ${historyScope}` : view === 'settings' ? `settings ${settingsSection}` : undefined, () => {
    if (mobileOpen && historyScope !== 'all') setHistoryScope('all');
    else if (mobileOpen) setMobileOpen(false);
    else if (settingsPage) setSettingsSection(settingsParent(settingsSection) ?? 'overview');
    else setView('chat');
  });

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
    const timer = window.setTimeout(() => setNotice(''), notice.reference ? 10_000 : 4200);
    return () => window.clearTimeout(timer);
  }, [notice, setNotice]);

  function updateDraft(value: string) {
    setInput(value);
    if (owner && !temporary) setDraft(owner, value);
  }

  function clearChat() {
    if (workspace.busy || guestImageBusy.current) return;
    setImageMode('auto');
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
    if (workspace.busy || guestImageBusy.current) return;
    setImageMode('auto');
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

  async function guestImage(promptId: string, prompt: string, guess?: boolean) {
    if (guestImageBusy.current) return;
    guestImageBusy.current = true;
    setGuestGenerating(true);
    const controller = new AbortController();
    guestImageRequest.current = controller;
    const { run, end } = startImageRun(promptId);
    let arrived = false;
    setGuestImageRun(run);
    setGuestImageProblem(undefined);
    try {
      const response = await fetch('/api/guest-image', {
        method: 'POST', signal: controller.signal, headers: { 'X-HI-CSRF': '1', 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt, attemptId: crypto.randomUUID(), ...(guess && { guess }) }),
      });
      const data = await response.json();
      if (!response.ok) throw new WorkspaceRequestError(data.error === 'provider_rate_limited' ? 'image_rate_limited' : data.error);
      const reply: SavedMessage = data;
      arrived = true;
      setGuestMessages((current) => [...current, reply]);
    } catch (error) {
      const failure = error instanceof WorkspaceRequestError ? error : new WorkspaceRequestError('image_unavailable');
      setGuestImageProblem(controller.signal.aborted ? { promptId, code: 'stopped', message: 'Image creation stopped.' }
        : { promptId, code: failure.code, message: failure.message });
    } finally {
      end(arrived);
      setGuestImageRun(undefined);
      guestImageBusy.current = false;
      setGuestGenerating(false);
    }
  }

  async function sendImage(text: string, fromDraft: boolean) {
    if (workspace.busy || guestImageBusy.current) return;
    if (!imageEnabled || !validFluxPrompt(text) || (fromDraft && attachments.files.length)) {
      setNotice(new WorkspaceRequestError(!imageEnabled ? 'image_disabled' :
        fromDraft && attachments.files.length ? 'image_edit_unsupported' : 'image_prompt_invalid').message);
      return;
    }
    const saved = () => {
      if (fromDraft) { updateDraft(''); attachments.clear(); setImageMode('auto'); }
    };
    if (workspace.mode === 'guest') {
      const id = crypto.randomUUID();
      setGuestMessages((current) => [...current, { id, role: 'user', text, imagePrompt: true }]);
      saved();
      await guestImage(id, text);
    } else if (workspace.mode === 'ready') {
      await workspace.save(text, active?.provider ?? (temporary ? temporaryProvider : selectedModel), responseMode, saved, [], true);
    }
  }

  async function submit(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (!device.online || workspace.replyDraft?.restored) return;
    if (workspace.busy || guestImageBusy.current || attachments.loading) return;
    const text = input.trim();
    if (workspace.account?.webSearch && text === t(WEB_SEARCH_PREFIX)) {
      setNotice(t('Enter a public search query.'));
      return;
    }
    if (requestedFile && !requestedFile.prompt && !imageSelected) {
      setNotice(t('Describe the file you want to create.'));
      return;
    }
    if (!requestedFile && imageIntent(text) === 'edit') {
      setNotice(new WorkspaceRequestError('image_edit_unsupported').message);
      return;
    }
    if (imageSelected || (imageMode === 'auto' && !requestedFile && imageIntent(text) === 'generate')) {
      await sendImage(text, true);
      return;
    }
    if (text.length > attachments.remaining || (!text && !attachments.files.length)) return;
    if (workspace.mode !== 'guest') {
      if (workspace.mode !== 'ready') {
        setNotice(workspace.mode === 'expired' ? 'Sign in again to save this draft.' : 'Saved conversations are unavailable. Your draft is still here.');
        return;
      }
      await workspace.save(text, active?.provider ?? (temporary ? temporaryProvider : selectedModel), responseMode,
        () => { updateDraft(''); attachments.clear(); setImageMode('auto'); }, attachments.files);
      return;
    }
    setGuestMessages((current) => [...current, { role: 'user', text }]);
    updateDraft('');
    setImageMode('auto');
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

  async function changeReduceSensitive(value: boolean) {
    setReduceSensitive(value);
    // The backend decides, so the switch must not claim something the account didn't save.
    if (!await workspace.savePreference({ reduceSensitive: value })) setReduceSensitive(!value);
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
    setNotice(t('Response mode saved.'));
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
    ...message, timestamp: new Date(message.timestamp).toLocaleString(LANGUAGE_DETAILS[language].locale, { dateStyle: 'short', timeStyle: 'short' }),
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
      loading={workspace.busy || guestGenerating}
      onStop={guestGenerating ? () => guestImageRequest.current?.abort() : workspace.replyDraft !== null && (!workspace.replyDraft.restored || workspace.replyDraft.stoppable) ? workspace.stopReply : undefined}
      readOnly={workspace.busy || guestGenerating || !device.online || workspace.replyDraft?.restored === true}
      maxLength={imageSelected ? FLUX_PROMPT_LIMIT : attachments.remaining}
      imageTool={imageEnabled ? { active: imageSelected, toggle: (active) => setImageMode(active ? 'image' : 'text') } : undefined}
      onWebSearch={workspace.account?.webSearch && canGenerate && !active?.shared && !attachments.files.length ? () => {
        setImageMode('text');
        if (!webSearchIntent(input)?.explicit) updateDraft(`${t(WEB_SEARCH_PREFIX)} ${input.trimStart()}`);
        inputRef.current?.focus();
      } : undefined}
      onFileFormat={workspace.mode === 'ready' && workspace.account?.fileGeneration && canGenerate ? (format) => {
        setImageMode('text');
        updateDraft(fileInstruction(format, input));
        inputRef.current?.focus();
      } : undefined}
      attachments={workspace.account?.uploadsSupported && workspace.mode === 'ready' ? attachments : undefined}
      actionLabel={t(imageSelected ? 'Create image' : workspace.mode === 'ready' && !canGenerate && !temporary ? 'Save message'
        : requestedFile ? 'Create file' : 'Send message')}
    />
  );

  const menuId = chatMenu?.chat.id;
  const incomingMenu = chatMenu && 'role' in chatMenu.chat ? chatMenu.chat : undefined;
  const menuChat = incomingMenu ?? workspace.account?.conversations.find(({ id }) => id === menuId);

  if (workspace.mode === 'expired') return (
    <main className="session-expired"><h1>Your session has ended</h1>
      <p>Sign in to open your workspace again.</p><a className="workspace-action" href={signInPath()}>Sign in</a></main>
  );
  const modeAvailability = {
    reasoningAvailable: displayedModel === 'Gemma' && canGenerate && !guest,
    compareAvailable: workspace.mode === 'ready' && Boolean(workspace.account?.webSearch || responseMode === 'compare'),
  };
  const scene = view === 'settings' ? 'settings' : !sharedTarget && !temporary && !active && guestMessages.length === 0 ? 'welcome' : 'conversation';
  // The everyday notice shrinks to one line. Anything that needs attention keeps its full wording.
  const shownStatus = mobile && canGenerate && !temporary && workspace.mode === 'ready'
    ? <mobile.Disclosure model={currentModel}>{status}</mobile.Disclosure> : status;
  const openSettings = () => {
    setSettingsSection(mobile ? 'overview' : 'appearance');
    setView('settings');
    setMobileOpen(false);
  };
  const modePicker = (!sharedTarget && <ResponseModePicker
      mode={responseMode}
      {...modeAvailability}
      open={modeOpen}
      onToggle={() => { setModeOpen((value) => !value); setModelOpen(false); }}
      onClose={() => setModeOpen(false)}
      onSelect={chooseResponseMode}
    />);
  const widgets = (<div className={owner ? 'topbar-widgets has-lessons' : 'topbar-widgets'}>
      <time className="live-clock" aria-label={`${t('Local time')} ${currentTime}`} title={t('Local time')}>
        <Clock3 size={14} aria-hidden="true" />
        <span>{currentTime.slice(0, 5)}<span className="clock-seconds">{currentTime.slice(5)}</span></span>
      </time>
      {owner && <LessonWidget key={owner} now={now} calendar={workspace.account?.calendarSupported} onOpen={() => { setModeOpen(false); setModelOpen(false); }} />}
      <WeatherWidget key={`${weatherHere.location.latitude}/${weatherHere.location.longitude}`}
        preferences={weatherHere} onOpen={() => { setModeOpen(false); setModelOpen(false); }} />
    </div>);
  const modelPicker = (view === 'chat' && !sharedTarget && (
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
    ));
  const workspaceView = (
    <div className={`app-shell ${collapsed ? 'sidebar-collapsed' : ''} ${mobileOpen ? 'mobile-open' : ''} ${mobile ? 'mobile-ui' : ''}`}>
      <Sidebar
        view={view}
        activeId={temporary ? undefined : active?.id}
        profile={workspace.account?.profile}
        saved={workspace.account?.conversations ?? []}
        savedEnabled={workspace.mode === 'ready'}
        busy={workspace.busy}
        onOpenSaved={(id) => { void openSaved(id); }}
        menuChat={menuChat}
        onChatMenu={(target) => {
          if (!target.point && target.trigger === chatMenu?.trigger) closeChatMenu();
          else setChatMenu(target);
        }}
        collapsed={collapsed}
        onNewConversation={clearChat}
        onOpenSettings={openSettings}
        glanceSlot={mobile ? setGlanceSlot : undefined}
        guest={guest}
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
      {(mobileOpen || mobile) && <button className="scrim" aria-label={t('Close navigation')} inert={!mobileOpen} onClick={() => setMobileOpen(false)} />}

      <main className="main-panel" inert={mobileOpen}>
        {mobile ? <>
          <div className="ambient" data-scene={temporary && !active && scene === 'conversation' ? 'welcome' : scene} aria-hidden="true"><i /><i /><i /></div>
          <mobile.Header menuRef={mobileMenuRef} menuOpen={mobileOpen}
            openMenu={() => { setCollapsed(false); setMobileOpen(true); }}
            newChat={clearChat} busy={workspace.busy || guestGenerating}
            title={view === 'settings' ? t(settingsNavigation.find(({ id }) => id === settingsSection)?.label ?? 'Settings') : sharedTarget ? t('Shared conversation') : undefined}
            onBack={settingsPage ? () => setSettingsSection(settingsParent(settingsSection) ?? 'overview') : undefined}
            onClose={view === 'settings' ? () => setView('chat') : undefined}
            picker={{ model: currentModel, available, paused, personalIntegrations: workspace.account?.personalIntegrations, onModel: chooseModel,
              mode: responseMode, ...modeAvailability, onMode: chooseResponseMode }}
            account={{ profile: workspace.account?.profile, guest, openSettings }} />
          <mobile.Glance key={owner} now={now} lessons={Boolean(owner)} calendar={workspace.account?.calendarSupported} weatherPreferences={weatherHere} pill={scene === 'welcome'} slot={glanceSlot}
            onOpen={() => setMobileOpen(false)} />
        </> : <header className="topbar">
          <div className="topbar-left">
            <button ref={mobileMenuRef} className="icon-button mobile-menu" aria-label={t('Open navigation')} aria-expanded={mobileOpen} onClick={() => { setCollapsed(false); setMobileOpen(true); }}>
              <Menu size={19} />
            </button>
            <div className="breadcrumbs">
              <span>{t(guest ? 'Guest' : view === 'settings' ? 'Workspace' : 'Conversations')}</span>
              {view === 'settings' && <><span className="crumb-slash">/</span><strong>{t('Settings')}</strong></>}
            </div>
          </div>
          <div className="topbar-actions">
            {modePicker}
            {widgets}
            {modelPicker}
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
        </header>}
        {!device.online && <div className="device-offline-banner" role="status">You’re offline. AI tools need a connection. <a href="/pwa/offline">Open offline copies</a></div>}

        {view === 'settings' ? (
          <SettingsView onReduceSensitiveChange={(value) => void changeReduceSensitive(value)} appearance={appearance} onAppearanceChange={updateAppearance} workspaceMode={workspace.mode} available={available}
            account={workspace.account} onImport={workspace.retry} activeSection={settingsSection} onSectionChange={(section) => { setCalendarResult(undefined); setSettingsSection(section); }} calendarResult={calendarResult}
            onProviderState={workspace.updateProviders} weatherPreferences={weatherPreferences} onWeatherChange={setWeatherPreferences} device={device}
            mobileNavigation={mobile?.SettingsNavigation} />
        ) : sharedTarget ? (
          <SharedChat key={sharedTarget.owner + '/' + sharedTarget.id} target={sharedTarget} onLeave={() => {
            setIncomingShares((current) => current.filter((chat) => chat.id !== sharedTarget.id || chat.owner !== sharedTarget.owner));
            clearChat();
          }} />
        ) : !temporary && !active && guestMessages.length === 0 ? (
          mobile ? <mobile.Welcome composer={composer} workspaceStatus={shownStatus} now={now} images={imageEnabled}
            name={workspace.account?.profile.displayName !== workspace.account?.profile.email ? workspace.account?.profile.displayName : undefined}
            onSuggestion={({ prompt, image }) => {
              setImageMode(image ? 'image' : 'auto');
              updateDraft(t(prompt));
              inputRef.current?.focus();
            }} />
            : <WelcomeView composer={composer} setInput={updateDraft} inputRef={inputRef} workspaceStatus={status} />
        ) : (
          <ConversationView
            key={active?.id ?? (temporary ? 'temporary' : 'guest')}
            searchHit={searchHit?.id === active?.id ? searchHit : undefined}
            conversation={active?.title ?? (temporary ? t('Temporary chat') : guestMessages[0]?.text.slice(0, 38) ?? null)}
            messages={displayedMessages}
            saved={Boolean(active) && !temporary}
            temporary={temporary} archived={Boolean(active?.archived)} busy={workspace.busy || guestGenerating}
            workspaceStatus={shownStatus}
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
            searching={workspace.replyDraft?.searching}
            checkingCalendar={workspace.replyDraft?.calendar} findingPlaces={workspace.replyDraft?.places} locating={workspace.replyDraft?.locating} mapKey={places?.mapKey}
            filePending={workspace.replyDraft?.file}
            partialReply={workspace.replyDraft?.text ?? null}
            recovering={workspace.replyDraft?.recovering}
            imageRun={guestImageRun ?? workspace.replyDraft?.image}
            replyProblem={workspace.mode === 'guest' ? guestImageProblem : workspace.replyProblem}
            pendingNote={workspace.mode === 'guest' ? <>{t('Guests don’t get AI replies.')} <a href="/login">{t('Sign in with Google')}</a> {t('to chat with Gemma 4.')}</> : undefined}
            imageScope={owner && active && !temporary ? { owner, id: active.id } : undefined}
            onImageRegenerate={imageEnabled ? (prompt) => { void sendImage(prompt, false); } : undefined}
            onImageRevise={imageEnabled ? (prompt) => { updateDraft(prompt.slice(0, FLUX_PROMPT_LIMIT)); setImageMode('image'); inputRef.current?.focus(); } : undefined}
            onRegenerate={workspace.account?.regenerateReply && canGenerate && !workspace.busy &&
              active?.messages.at(-1)?.role === 'assistant' && !active.messages.at(-1)?.generatedImage && active.messages.at(-2)?.role === 'user'
              ? () => workspace.regenerateReply(responseMode) : undefined}
            onContinue={active && canGenerate && !workspace.busy ? () => {
              void workspace.save('Continue your previous answer from where it stopped.', active.provider, responseMode, () => undefined);
            } : undefined}
            onRetry={!workspace.busy && !workspace.replyDraft?.restored && !guestGenerating && displayedMessages.at(-1)?.role === 'user'
              && (displayedMessages.at(-1)?.imagePrompt ? imageEnabled : canGenerate && workspace.mode !== 'guest')
              ? (guess) => { if (workspace.mode === 'guest') void guestImage(guestMessages.at(-1)!.id!, guestMessages.at(-1)!.text, guess);
                else workspace.retryReply(responseMode, guess); } : undefined}
            copied={copied}
            copyMessage={copyMessage}
          />
        )}
        {notice && <StatusToast message={t(notice.text)} reference={notice.reference} onDismiss={() => setNotice('')} />}
      </main>
      {owner && <NotificationOnboarding device={device} />}
      {chatMenu && menuChat && <ConversationActions key={(incomingMenu?.owner ?? '') + '/' + menuChat.id}
        target={{ ...chatMenu, chat: menuChat }} busy={workspace.busy} folders={folders} onClose={closeChatMenu}
        rename={(title) => workspace.rename(menuChat.id, title)} remove={() => workspace.remove(menuChat.id)}
        organize={!incomingMenu && chatTools ? (changes) => workspace.organize(menuChat.id, changes) : undefined}
        summary={!incomingMenu && workspace.account?.summariesSupported ? { canGenerate: available.includes(menuChat.provider) } : undefined}
        onShare={!incomingMenu && sharing ? () => {
          shareTrigger.current = chatMenu.trigger;
          closeChatMenu(false);
          setManageShare(menuChat.id);
        } : undefined}
        onLeave={incomingMenu ? async () => {
          try {
            await workspaceRequest(`/sharing/${incomingMenu.owner}/${incomingMenu.id}/leave`, 'DELETE');
            setIncomingShares((current) => current.filter((chat) => chat.id !== incomingMenu.id || chat.owner !== incomingMenu.owner));
            if (activeShare?.id === incomingMenu.id && activeShare.owner === incomingMenu.owner) clearChat();
            return true;
          } catch (error) {
            if (error instanceof WorkspaceRequestError) setNotice(error.message, error.reference);
            else setNotice(t('The shared conversation could not be updated.'));
            return false;
          }
        } : undefined} />}
      {manageShare && <ShareConversation id={manageShare} key={manageShare}
        onShared={() => workspace.markShared(manageShare)}
        onClose={() => {
          setManageShare(undefined);
          if (shareTrigger.current?.isConnected) shareTrigger.current.focus();
          else document.querySelector<HTMLButtonElement>('.new-chat:not(:disabled)')?.focus();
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
          if (mobile || window.matchMedia(MOBILE_NAV_QUERY).matches) setMobileOpen(true);
        }} onSave={(folder, create) => workspace.changeFolder(create ? 'POST' : 'PATCH', folder.id, folder)}
        onRemove={async (id) => {
          if (!await workspace.changeFolder('DELETE', id)) return false;
          if (historyScope === id) setHistoryScope('all');
          return true;
        }} />}
    </div>
  );
  // Hold a blank screen in the theme colour while the installed app's own layout loads, so the browser layout never flashes first.
  if (mobilePending) return null;
  return <WorkspaceLanguage value={language}><MobileUI value={Boolean(mobile)}><IconSet value={mobile?.Glyph ?? null}><ReduceSensitive value={guest || reduceSensitive}>{workspaceView}</ReduceSensitive></IconSet></MobileUI></WorkspaceLanguage>;
}
