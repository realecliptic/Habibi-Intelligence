import {
  BookOpen, ChevronDown, ChevronLeft, ChevronRight, CircleHelp, Info, LogIn, LogOut, RefreshCw, Settings2, SquarePen, UserRound, X,
} from 'lucide-react';
import { useContext, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { ProfileAvatar, signOut } from '../components/AccountSettings';
import { BrandMark } from '../components/BrandMark';
import { LessonDetails, useLessons } from '../components/LessonWidget';
import { ModelOptions } from '../components/ModelPicker';
import { availableModes, ModeOptions } from '../components/ResponseModePicker';
import type { MobileSettingsNavigationProps } from '../components/SettingsView';
import { useToolbarPopover } from '../components/useToolbarPopover';
import { useWeather, WeatherDetails } from '../components/WeatherWidget';
import type { Model, ModelInfo, ResponseMode } from '../design';
import { LEGAL_LINKS } from '../legal-links';
import type { WeatherPreferences } from '../weather-contract';
import { LANGUAGE_DETAILS, type GoogleProfile } from '../workspace-contract';
import { useCopy, WorkspaceLanguage } from '../workspace-language';
import { motionReduced } from './context';
import { suggestionsFor, type Suggestion } from './suggestions';
import { menuKeys, Sheet } from './Surfaces';
import { useViewport } from './useViewport';
import './glass.css';
import './shell.css';
import './conversation.css';
import './surfaces.css';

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
  return <header className="app-header">
    <div className="app-toolbar">
      {onBack ? <button type="button" className="glass glass-interactive round-control" aria-label={t('All settings')} onClick={onBack}>
        <ChevronLeft size={24} strokeWidth={1.8} aria-hidden="true" /></button>
        : <button ref={menuRef} type="button" className="glass glass-interactive round-control" aria-expanded={menuOpen}
          aria-label={t('Open navigation')} onClick={openMenu}><span className="menu-glyph" aria-hidden="true" /></button>}
      {title ? <h1 className="app-title">{title}</h1> : <ModelMenu {...picker} />}
      {onClose ? <button type="button" className="glass glass-interactive round-control" aria-label={t('Close settings')} onClick={onClose}>
        <X size={21} strokeWidth={1.8} aria-hidden="true" /></button> : <>
        <button type="button" className="glass glass-interactive round-control" aria-label={t('New conversation')} disabled={busy}
          onClick={(event) => {
            if (event.isTrusted && !motionReduced()) navigator.vibrate?.(12);
            newChat();
          }}><SquarePen size={20} strokeWidth={1.8} aria-hidden="true" /></button>
        <ProfileMenu {...account} />
      </>}
    </div>
  </header>;
}

function ModelMenu({ model, available, paused, personalIntegrations, onModel, mode, reasoningAvailable, compareAvailable, onMode }: PickerProps) {
  const t = useCopy();
  const { panelId, root, trigger, open, close, toggle, onBlur } = useToolbarPopover();
  const menu = useRef<HTMLDivElement>(null);
  const modes = availableModes(mode, reasoningAvailable, compareAvailable);
  const name = model.label ?? model.name;
  useEffect(() => {
    if (open) menu.current?.querySelector<HTMLButtonElement>('button[aria-checked="true"]:not(:disabled)')?.focus({ preventScroll: true });
  }, [open]);
  return <div className="model-control" ref={root} onBlur={onBlur}>
    <button type="button" className="model-title" ref={trigger} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? panelId : undefined}
      aria-label={`${t('Model and response mode')}: ${name}, ${t(modes.selected.label)}`} onClick={toggle}>
      <strong>{name}</strong><span>{t(modes.selected.label)}</span><ChevronDown size={17} strokeWidth={1.8} aria-hidden="true" />
    </button>
    {open && <>
      <button type="button" className="popup-dismiss" tabIndex={-1} aria-label={t('Close')} onClick={close} />
      <div className="glass-surface floating-menu model-panel" id={panelId} role="menu" aria-label={t('Model and response mode')} ref={menu}
        onKeyDown={(event) => menuKeys(event, close)}>
        <div role="group" aria-label={t('Response mode')}>
          <div className="floating-menu-label" aria-hidden="true">{t('Response mode')}</div>
          <ModeOptions modes={modes.available} selected={modes.selected.value} onSelect={(value) => { onMode(value); close(); }} />
        </div>
        <ModelOptions selectedModel={model.name} available={available} paused={paused} personalIntegrations={personalIntegrations}
          onSelect={(value) => { onModel(value); close(); }} />
      </div>
    </>}
  </div>;
}

function ProfileMenu({ profile, guest, openSettings }: ProfileProps) {
  const t = useCopy();
  const { panelId, root, trigger, open, close, toggle, onBlur } = useToolbarPopover();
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
      {profile ? <ProfileAvatar profile={profile} /> : <UserRound size={21} strokeWidth={1.8} aria-hidden="true" />}
    </button>
    {open && <>
      <button type="button" className="popup-dismiss" tabIndex={-1} aria-label={t('Close')} onClick={close} />
      <div className="glass-surface floating-menu profile-panel" id={panelId} role="menu" aria-label={t('Profile menu')}
        onKeyDown={(event) => menuKeys(event, close)}>
        <p className="profile-identity"><strong>{profile?.displayName ?? t(guest ? 'Guest workspace' : 'Checking your workspace…')}</strong>{profile && <small>{profile.email}</small>}</p>
        <button type="button" role="menuitem" onClick={() => { close(); openSettings(); }}><span>{t('Settings')}</span><Settings2 size={19} aria-hidden="true" /></button>
        <a role="menuitem" href="/help"><span>{t('Help')}</span><CircleHelp size={19} aria-hidden="true" /></a>
        <hr />
        {profile ? <>
          <button type="button" role="menuitem" disabled={busy} onClick={() => { void end('/login'); }}><span>{t('Switch Google Account')}</span><RefreshCw size={19} aria-hidden="true" /></button>
          <button type="button" role="menuitem" className="danger-action" disabled={busy} onClick={() => { void end('/'); }}><span>{t('Sign out')}</span><LogOut size={19} aria-hidden="true" /></button>
        </> : <a role="menuitem" href="/login"><span>{t('Sign in with Google')}</span><LogIn size={19} aria-hidden="true" /></a>}
        {guest && <form action="/guest/logout" method="post"><button type="submit" role="menuitem"><span>{t('Leave guest workspace')}</span><LogOut size={19} aria-hidden="true" /></button></form>}
        {error && <p role="alert">{error}</p>}
      </div>
    </>}
  </div>;
}

type GlanceProps = {
  now: Date;
  lessons: boolean;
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

function GlanceView({ now, weatherPreferences, pill, slot, onOpen, schedule }: GlanceProps & { schedule?: ReturnType<typeof useLessons> }) {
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
    {schedule && <span><BookOpen size={15} strokeWidth={1.8} aria-hidden="true" />{schedule.schedule ? lesson : schedule.heading}</span>}
    <span><weather.Icon size={16} strokeWidth={1.8} aria-hidden="true" />{weather.temperature}</span>
  </>;
  return <>
    {pill && <button type="button" className="glance-pill" aria-haspopup="dialog" aria-label={label} onClick={show}>{facts}</button>}
    {slot && createPortal(<button type="button" className="glance-row" aria-haspopup="dialog" aria-label={label} onClick={show}>
      <time>{clock}</time>{facts}<ChevronRight size={16} aria-hidden="true" /></button>, slot)}
    {open && <Sheet className="glance-sheet" onClose={() => setOpen(false)} title={<><time>{clock}</time>
      <small>{now.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' })}</small></>}>
      {schedule && <section aria-labelledby="glance-lessons"><h3 id="glance-lessons">{schedule.heading}</h3><LessonDetails {...schedule} /></section>}
      <section aria-labelledby="glance-weather"><h3 id="glance-weather">{t('Weather')} · {place}</h3><WeatherDetails {...weather} /></section>
    </Sheet>}
  </>;
}

/** Keeps the provider and accuracy notice to one line, with the full wording one tap away. */
export function Disclosure({ model, children }: { model: ModelInfo; children: ReactNode }) {
  const t = useCopy();
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className="disclosure" aria-haspopup="dialog" onClick={() => setOpen(true)}>
      {t('AI can make mistakes')}<Info size={12} aria-hidden="true" /></button>
    {open && <Sheet title={t('About replies')} onClose={() => setOpen(false)}>
      <p className="disclosure-text">{children}</p>
      <dl className="disclosure-facts">
        <div><dt>{t('Model')}</dt><dd>{model.label ?? model.name}</dd></div>
        <div><dt>{t('Provider')}</dt><dd>{model.vendor}</dd></div>
      </dl>
      <nav className="disclosure-links" aria-label={t('Privacy')}>
        {LEGAL_LINKS.map(({ path, title }) => <a key={path} href={path}>{t(title)}<ChevronRight size={16} aria-hidden="true" /></a>)}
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

export function Welcome({ composer, workspaceStatus, now, name, images, onSuggestion }: WelcomeProps) {
  const t = useCopy();
  const { panelId, root, trigger, open, close, toggle, onBlur } = useToolbarPopover();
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
        <BrandMark size={46} />
        <h1>{firstName ? <>{greeting}, <span>{firstName}</span></> : greeting}</h1>
        <div className="suggestion-pill glass" ref={root} onBlur={onBlur}>
          <button type="button" className="suggestion-lead" onClick={() => onSuggestion(first)}>{t(first.title)}</button>
          <button type="button" className="suggestion-more" ref={trigger} aria-haspopup="menu" aria-expanded={open}
            aria-controls={open ? panelId : undefined} aria-label={t('More suggestions')} onClick={toggle}>
            <ChevronDown size={16} strokeWidth={2} aria-hidden="true" /></button>
          {open && <>
            <button type="button" className="popup-dismiss" tabIndex={-1} aria-label={t('Close')} onClick={close} />
            <div className="glass-surface floating-menu suggestion-panel" id={panelId} role="menu" aria-label={t('More suggestions')}
              onKeyDown={(event) => menuKeys(event, close)}>
              {rest.map((item) => <button type="button" role="menuitem" key={item.id} onClick={() => { close(); onSuggestion(item); }}>
                <span>{t(item.title)}</span><item.icon size={19} strokeWidth={1.8} aria-hidden="true" /></button>)}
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
  { label: 'Personalization', ids: ['appearance', 'language', 'accessibility', 'weather', 'instructions', 'memory'] },
  { label: 'Account and privacy', ids: ['account', 'security', 'privacy', 'usage'] },
  { label: 'Workspace', ids: ['providers', 'integrations', 'administration', 'management'] },
  { label: 'Support', ids: ['whats-new', 'about'] },
] as const;

export function SettingsNavigation({ sections, selected, overview, select }: MobileSettingsNavigationProps) {
  const t = useCopy();
  // Each page's back button lives in the header.
  if (!overview) return null;
  return <nav className="settings-index" aria-label={t('Settings sections')}>
    {settingsGroups.map(({ label, ids }) => <section key={label}>
      <h2>{t(label)}</h2>
      <div className="settings-list">
        {ids.map((id) => {
          const section = sections.find((item) => item.id === id);
          if (!section) return null;
          const Icon = section.icon;
          return <button type="button" key={id} aria-controls={id} data-current={selected === id || undefined} onClick={() => select(id)}>
            <Icon size={20} strokeWidth={1.8} aria-hidden="true" /><span>{t(section.label)}</span><ChevronRight size={17} aria-hidden="true" />
          </button>;
        })}
        {label === 'Support' && <a href="/help"><CircleHelp size={20} strokeWidth={1.8} aria-hidden="true" /><span>{t('Help')}</span><ChevronRight size={17} aria-hidden="true" /></a>}
      </div>
    </section>)}
  </nav>;
}
