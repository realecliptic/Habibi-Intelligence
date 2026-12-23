import {
  BookOpen, Check, ChevronDown, ChevronLeft, ChevronRight, CircleHelp, Info, LogIn, LogOut, RefreshCw, Settings2, SquarePen, UserRound, X,
} from '../icons';
import { useContext, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { ProfileAvatar, signOut } from '../components/AccountSettings';
import { BrandMark } from '../components/BrandMark';
import { CalendarAgendaCards } from '../components/CalendarAgendaCards';
import { useLessons } from '../components/LessonWidget';
import { ProviderMark } from '../components/ModelPicker';
import { availableModes } from '../components/ResponseModePicker';
import type { MobileSettingsNavigationProps } from '../components/SettingsView';
import { useToolbarPopover } from '../components/useToolbarPopover';
import { useWeather } from '../components/WeatherWidget';
import { models, type Model, type ModelInfo, type ResponseMode } from '../design';
import { LEGAL_LINKS } from '../legal-links';
import type { WeatherPreferences } from '../weather-contract';
import { KEY_PROVIDERS, LANGUAGE_DETAILS, type GoogleProfile, type KeyProvider, type WorkspaceLanguageCode } from '../workspace-contract';
import { useCopy, WorkspaceLanguage } from '../workspace-language';
import { motionReduced } from './context';
import { LessonCards, WeatherCards } from './GlanceCards';
import { usePresence, usePressLight } from './motion';
import { suggestionsFor, type Suggestion } from './suggestions';
import { menuKeys, Sheet } from './Surfaces';
import { useSwipeBack } from './useSwipeBack';
import { useViewport } from './useViewport';
import './glass.css';
import './motion.css';
import './shell.css';
import './conversation.css';
import './surfaces.css';
import './glance.css';

export { Glyph } from './Glyph';

type PickerProps = {
  model: ModelInfo;
  available: readonly Model[];
  paused: readonly Model[];
  personalIntegrations?: boolean;
  onModel: (model: Model) => void;
  mode: ResponseMode;
  reasoningAvailable: boolean;
  compareAvailable: boolean;
  onMode: (mode: ResponseMode) => void;
};

type ProfileProps = { profile?: GoogleProfile; guest: boolean; openSettings: () => void };

type HeaderProps = {
  menuRef: RefObject<HTMLButtonElement | null>;
  menuOpen: boolean;
  openMenu: () => void;
  newChat: () => void;
  busy: boolean;
  /** Replaces the model menu, for settings and shared conversations. */
  title?: string;
  /** Replaces the sidebar button with a back button. */
  onBack?: () => void;
  /** Replaces the right-hand controls with a close button. */
  onClose?: () => void;
  picker: PickerProps;
  account: ProfileProps;
};

export function Header({ menuRef, menuOpen, openMenu, newChat, busy, title, onBack, onClose, picker, account }: HeaderProps) {
  const t = useCopy();
  useViewport();
  usePressLight();
  const header = useRef<HTMLElement>(null);
  useSwipeBack(header, onBack ?? onClose, openMenu);
  return <header className="app-header" ref={header}>
    <div className="app-toolbar">
      {onBack ? <button type="button" className="glass glass-interactive round-control" aria-label={t('All settings')} onClick={onBack}>
        <ChevronLeft size={21} className="back-glyph" aria-hidden="true" /></button>
        : <button ref={menuRef} type="button" className="glass glass-interactive round-control" aria-expanded={menuOpen}
          aria-label={t('Open navigation')} onClick={openMenu}><span className="menu-glyph" aria-hidden="true" /></button>}
      {title ? <h1 className="app-title">{title}</h1> : <ModelMenu {...picker} />}
      {onClose ? <button type="button" className="glass glass-interactive round-control" aria-label={t('Close settings')} onClick={onClose}>
        <X size={18} aria-hidden="true" /></button> : <>
        <button type="button" className="glass glass-interactive round-control" aria-label={t('New conversation')} disabled={busy}
          onClick={(event) => {
            if (event.isTrusted && !motionReduced()) navigator.vibrate?.(12);
            newChat();
          }}><SquarePen size={23} aria-hidden="true" /></button>
        <ProfileMenu {...account} />
      </>}
    </div>
  </header>;
}

/** Shorter than the browser menu's wording, so every row stays on one line of a phone. */
const modeSummaries: Record<ResponseMode, string> = {
  standard: 'Clear, measured replies',
  playful: 'Jokes and a little cringe',
  reasoning: 'Thinks longer on hard questions',
  compare: 'Products side by side, from the web',
};

function ModelMenu({ model, available, paused, personalIntegrations, onModel, mode, reasoningAvailable, compareAvailable, onMode }: PickerProps) {
  const t = useCopy();
  const { panelId, root, trigger, open, close, toggle, onBlur } = useToolbarPopover();
  const { mounted, closing } = usePresence(open);
  const menu = useRef<HTMLDivElement>(null);
  const modes = availableModes(mode, reasoningAvailable, compareAvailable);
  const name = model.label ?? model.name;
  useEffect(() => {
    if (open) menu.current?.querySelector<HTMLButtonElement>('button[aria-checked="true"]:not(:disabled)')?.focus({ preventScroll: true });
  }, [open]);

  const statusOf = (item: ModelInfo) => paused.includes(item.name) ? 'Paused'
    : personalIntegrations && KEY_PROVIDERS.includes(item.name as KeyProvider) ? 'API key required' : item.status;
  const ready = models.filter((item) => available.includes(item.name));
  const others = models.filter((item) => !available.includes(item.name));
  // When every remaining model needs the same thing, the heading says it once.
  const shared = others.length > 1 && others.every((item) => statusOf(item) === statusOf(others[0])) ? statusOf(others[0]) : undefined;

  const modelRow = (item: ModelInfo, status?: string) => <button type="button" role="menuitemradio" key={item.name} tabIndex={-1} className="choice-row"
    aria-checked={model.name === item.name} disabled={item.name === 'Claude' && !personalIntegrations}
    onClick={() => { onModel(item.name); close(); }}>
    <ProviderMark model={item} />
    <span className="choice-copy"><strong>{item.label ?? item.name}</strong><small>{item.vendor}</small></span>
    {status && <span className="choice-status">{t(status)}</span>}
    {model.name === item.name && <Check size={17} className="choice-check" aria-hidden="true" />}
  </button>;

  return <div className="model-control" ref={root} onBlur={onBlur}>
    <button type="button" className="model-title" ref={trigger} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? panelId : undefined}
      aria-label={`${t('Model and response mode')}: ${name}, ${t(modes.selected.label)}`} onClick={toggle}>
      <strong>{name}</strong><span>{t(modes.selected.label)}</span><ChevronDown size={13} aria-hidden="true" />
    </button>
    {open && <button type="button" className="popup-dismiss" tabIndex={-1} aria-label={t('Close')} onClick={close} />}
    {mounted && <div className="glass-surface floating-menu model-panel" id={panelId} role="menu" aria-label={t('Model and response mode')} ref={menu}
      data-closing={closing || undefined} inert={closing} onKeyDown={(event) => menuKeys(event, close)}>
      <div role="group" aria-label={t('Response mode')} className="choice-group">
        <div className="floating-menu-label" aria-hidden="true">{t('Response mode')}</div>
        {modes.available.map(({ value, label, Icon }) => {
          const checked = modes.selected.value === value;
          return <button type="button" role="menuitemradio" key={value} tabIndex={-1} className="choice-row" aria-checked={checked}
            onClick={() => { onMode(value); close(); }}>
            <Icon size={23} weight={checked ? 'fill' : undefined} aria-hidden="true" />
            <span className="choice-copy"><strong>{t(label)}</strong><small>{t(modeSummaries[value])}</small></span>
            {checked && <Check size={17} className="choice-check" aria-hidden="true" />}
          </button>;
        })}
      </div>
      {ready.length > 0 && <div role="group" aria-label={t('Model')} className="choice-group is-models">
        <div className="floating-menu-label" aria-hidden="true">{t('Model')}</div>
        {ready.map((item) => modelRow(item))}
      </div>}
      {others.length > 0 && <div role="group" aria-label={t(shared ?? (ready.length ? 'Not available here' : 'Models'))} className="choice-group is-models">
        <div className="floating-menu-label" aria-hidden="true">{t(shared ?? (ready.length ? 'Not available here' : 'Models'))}</div>
        {others.map((item) => modelRow(item, shared ? undefined : statusOf(item)))}
      </div>}
    </div>}
  </div>;
}

function ProfileMenu({ profile, guest, openSettings }: ProfileProps) {
  const t = useCopy();
  const { panelId, root, trigger, open, close, toggle, onBlur } = useToolbarPopover();
  const { mounted, closing } = usePresence(open);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function end(next: string) {
    setBusy(true);
    setError('');
    try { await signOut(next); }
    catch (failure) { setError((failure as Error).message); setBusy(false); }
  }
  return <div className="profile-control" ref={root} onBlur={onBlur}>
    <button type="button" ref={trigger} className="glass glass-interactive round-control profile-trigger" aria-haspopup="menu" aria-expanded={open}
      aria-controls={open ? panelId : undefined} aria-label={t('Profile menu')} onClick={toggle}>
      {/* Nothing stands in while the account loads, so the wrong picture never appears first. */}
      {profile ? <ProfileAvatar profile={profile} /> : guest && <UserRound size={22} weight="fill" aria-hidden="true" />}
    </button>
    {open && <button type="button" className="popup-dismiss" tabIndex={-1} aria-label={t('Close')} onClick={close} />}
    {mounted && <>
      <div className="glass-surface floating-menu profile-panel" id={panelId} role="menu" aria-label={t('Profile menu')}
        data-closing={closing || undefined} inert={closing} onKeyDown={(event) => menuKeys(event, close)}>
        <p className="profile-identity"><strong>{profile?.displayName ?? t(guest ? 'Guest workspace' : 'Checking your workspace…')}</strong>{profile && <small>{profile.email}</small>}</p>
        <button type="button" role="menuitem" onClick={() => { close(); openSettings(); }}><span>{t('Settings')}</span><Settings2 size={21} aria-hidden="true" /></button>
        <a role="menuitem" href="/help"><span>{t('Help')}</span><CircleHelp size={21} aria-hidden="true" /></a>
        <hr />
        {profile ? <>
          <button type="button" role="menuitem" disabled={busy} onClick={() => { void end('/login'); }}><span>{t('Switch Google Account')}</span><RefreshCw size={21} aria-hidden="true" /></button>
          <button type="button" role="menuitem" className="danger-action" disabled={busy} onClick={() => { void end('/'); }}><span>{t('Sign out')}</span><LogOut size={21} aria-hidden="true" /></button>
        </> : <a role="menuitem" href="/login"><span>{t('Sign in with Google')}</span><LogIn size={21} aria-hidden="true" /></a>}
        {guest && <form action="/guest/logout" method="post"><button type="submit" role="menuitem"><span>{t('Leave guest workspace')}</span><LogOut size={21} aria-hidden="true" /></button></form>}
        {error && <p role="alert">{error}</p>}
      </div>
    </>}
  </div>;
}

type GlanceProps = {
  now: Date;
  lessons: boolean;
  calendar?: boolean;
  weatherPreferences: WeatherPreferences;
  /** The pill floats under the header on the welcome screen only. */
  pill: boolean;
  /** The sidebar row, which stays available during conversations. */
  slot: HTMLElement | null;
  onOpen: () => void;
};

/** The clock, the next lesson and the weather, behind one small pill and one sheet. */
export function Glance(props: GlanceProps) {
  return props.lessons ? <GlanceWithLessons {...props} /> : <GlanceView {...props} />;
}

function GlanceWithLessons(props: GlanceProps) {
  const lessons = useLessons(props.now);
  return <GlanceView {...props} schedule={lessons} />;
}

function GlanceView({ now, calendar, weatherPreferences, pill, slot, onOpen, schedule }: GlanceProps & { schedule?: ReturnType<typeof useLessons> }) {
  const t = useCopy();
  const locale = LANGUAGE_DETAILS[useContext(WorkspaceLanguage)].locale;
  const weather = useWeather(weatherPreferences);
  const [open, setOpen] = useState(false);
  const clock = [now.getHours(), now.getMinutes()].map((part) => String(part).padStart(2, '0')).join(':');
  const place = weatherPreferences.location.name;
  const lesson = schedule && (schedule.status || !schedule.lesson ? t('No class') : `${schedule.lesson.subject} · ${schedule.room}`);
  const show = () => { onOpen(); setOpen(true); };
  const label = [`${t('Local time')} ${clock}`, schedule?.label, `${place}: ${weather.temperature}${weather.current ? ', ' + weather.label : ''}`]
    .filter(Boolean).join('. ');
  const facts = <>
    {schedule && <span><BookOpen size={17} weight="duotone" aria-hidden="true" />{schedule.schedule ? lesson : schedule.heading}</span>}
    <span><weather.Icon size={18} weight="duotone" aria-hidden="true" /><bdi dir="ltr">{weather.temperature}</bdi></span>
  </>;
  return <>
    {pill && <button type="button" className="glance-pill" aria-haspopup="dialog" aria-label={label} onClick={show}>{facts}</button>}
    {slot && createPortal(<button type="button" className="glance-row" aria-haspopup="dialog" aria-label={label} onClick={show}>
      <time>{clock}</time>{facts}<ChevronRight size={14} aria-hidden="true" /></button>, slot)}
    {open && <Sheet className="glance-sheet" onClose={() => setOpen(false)} title={<><time>{clock}</time>
      <small>{now.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' })}</small></>}>
      {schedule && <LessonCards {...schedule} now={now} />}
      {calendar && <CalendarAgendaCards now={now} />}
      <WeatherCards {...weather} place={place} detail={weatherPreferences.location.detail} />
    </Sheet>}
  </>;
}

/** Keeps the provider and accuracy notice to one line, with the full wording one tap away. */
export function Disclosure({ model, children }: { model: ModelInfo; children: ReactNode }) {
  const t = useCopy();
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className="disclosure" aria-haspopup="dialog" onClick={() => setOpen(true)}>
      {t('AI can make mistakes')}<Info size={14} aria-hidden="true" /></button>
    {open && <Sheet title={t('About replies')} onClose={() => setOpen(false)}>
      <p className="disclosure-text">{children}</p>
      <dl className="disclosure-facts">
        <div><dt>{t('Model')}</dt><dd>{model.label ?? model.name}</dd></div>
        <div><dt>{t('Provider')}</dt><dd>{model.vendor}</dd></div>
      </dl>
      <nav className="disclosure-links" aria-label={t('Privacy')}>
        {LEGAL_LINKS.map(({ path, title }) => <a key={path} href={path}>{t(title)}<ChevronRight size={14} aria-hidden="true" /></a>)}
      </nav>
    </Sheet>}
  </>;
}

type WelcomeProps = {
  composer: ReactNode;
  workspaceStatus: ReactNode;
  now: Date;
  name?: string;
  images: boolean;
  onSuggestion: (suggestion: Suggestion) => void;
};

/** Between the greeting and the name, for languages that don’t use a Latin comma there. */
const nameSeparators: Partial<Record<WorkspaceLanguageCode, string>> = {
  ar: '، ', fa: '، ', ur: '، ', ja: '、', 'zh-Hans': '，', 'zh-Hant': '，', th: ' ',
};

export function Welcome({ composer, workspaceStatus, now, name, images, onSuggestion }: WelcomeProps) {
  const t = useCopy();
  const { panelId, root, trigger, open, close, toggle, onBlur } = useToolbarPopover();
  const { mounted, closing } = usePresence(open);
  const language = useContext(WorkspaceLanguage);
  const hour = now.getHours();
  const greeting = t(hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening');
  const firstName = name?.trim().split(/\s+/u)[0];
  const [first, ...rest] = suggestionsFor(now, images);
  const dock = useRef<HTMLDivElement>(null);
  const view = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!dock.current) return;
    const observer = new ResizeObserver(() => {
      view.current?.style.setProperty('--dock-height', `${dock.current?.offsetHeight ?? 0}px`);
    });
    observer.observe(dock.current);
    return () => observer.disconnect();
  }, []);
  return <section className="welcome" aria-label={t('Welcome')} ref={view}>
    <div className="welcome-stage">
      <div className="welcome-content">
        <BrandMark size={48} lively />
        <h1>{firstName ? <>{greeting}{nameSeparators[language] ?? ', '}<span>{firstName}</span></> : greeting}</h1>
        <div className="suggestion-pill glass glass-clear" ref={root} onBlur={onBlur}>
          <button type="button" className="suggestion-lead" onClick={() => onSuggestion(first)}>{t(first.title)}</button>
          <button type="button" className="suggestion-more" ref={trigger} aria-haspopup="menu" aria-expanded={open}
            aria-controls={open ? panelId : undefined} aria-label={t('More suggestions')} onClick={toggle}>
            <ChevronDown size={13} aria-hidden="true" /></button>
          {open && <button type="button" className="popup-dismiss" tabIndex={-1} aria-label={t('Close')} onClick={close} />}
          {mounted && <>
            <div className="glass-surface floating-menu suggestion-panel" id={panelId} role="menu" aria-label={t('More suggestions')}
              data-closing={closing || undefined} inert={closing} onKeyDown={(event) => menuKeys(event, close)}>
              {rest.map((item) => <button type="button" role="menuitem" key={item.id} onClick={() => { close(); onSuggestion(item); }}>
                <span>{t(item.title)}</span><item.icon size={21} aria-hidden="true" /></button>)}
            </div>
          </>}
        </div>
      </div>
    </div>
    <div className="welcome-dock" ref={dock}>
      {composer}
      <div className="disclaimer" role="status">{workspaceStatus}</div>
    </div>
  </section>;
}

const settingsGroups = [
  { label: 'Personalisation', ids: ['appearance', 'language', 'accessibility', 'sensitive', 'weather', 'instructions', 'memory'] },
  { label: 'Account and privacy', ids: ['account', 'security', 'privacy', 'usage'] },
  { label: 'Workspace', ids: ['providers', 'integrations', 'administration', 'management'] },
  { label: 'Support', ids: ['whats-new', 'about'] },
] as const;

export function SettingsNavigation({ sections, selected, overview, select }: MobileSettingsNavigationProps) {
  const t = useCopy();
  // Going back slides the list in from the side it left. The first visit has nothing to come back from.
  const visited = useRef(false);
  useEffect(() => { if (!overview) visited.current = true; }, [overview]);
  // Each page's back button lives in the header.
  if (!overview) return null;
  return <nav className="settings-index" data-returning={visited.current || undefined} aria-label={t('Settings sections')}>
    {settingsGroups.map(({ label, ids }) => <section key={label}>
      <h2>{t(label)}</h2>
      <div className="settings-list">
        {ids.map((id) => {
          const section = sections.find((item) => item.id === id);
          if (!section) return null;
          const Icon = section.icon;
          return <button type="button" key={id} aria-controls={id} data-current={selected === id || undefined} onClick={() => select(id)}>
            <Icon size={22} aria-hidden="true" /><span>{t(section.label)}</span><ChevronRight size={14} aria-hidden="true" />
          </button>;
        })}
        {label === 'Support' && <a href="/help"><CircleHelp size={22} aria-hidden="true" /><span>{t('Help')}</span><ChevronRight size={14} aria-hidden="true" /></a>}
      </div>
    </section>)}
  </nav>;
}
