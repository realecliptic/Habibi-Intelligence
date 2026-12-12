import { ArrowRight, ChevronLeft, ChevronRight, CircleHelp, Menu, SquarePen } from 'lucide-react';
import { useEffect, type ReactNode, type RefObject } from 'react';
import { suggestions } from '../design';
import { useCopy } from '../workspace-language';
import type { MobileSettingsNavigationProps } from '../components/SettingsView';
import './workspace.css';

type HeaderProps = {
  menuRef: RefObject<HTMLButtonElement | null>;
  menuOpen: boolean;
  openMenu: () => void;
  newChat: () => void;
  busy: boolean;
  model: ReactNode;
  mode: ReactNode;
  widgets: ReactNode;
  title?: string;
};

export function Header({ menuRef, menuOpen, openMenu, newChat, busy, model, mode, widgets, title }: HeaderProps) {
  const t = useCopy();
  useEffect(() => {
    const root = document.documentElement;
    const viewport = window.visualViewport;
    let frame = 0;
    const sync = () => {
      if (!viewport || viewport.scale !== 1) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const coveredBottom = Math.max(0, Math.max(window.innerHeight, root.clientHeight) - viewport.height - viewport.offsetTop);
        const keyboard = coveredBottom > 110;
        root.style.setProperty('--hi-v2-viewport', `${Math.round(viewport.height)}px`);
        root.style.setProperty('--hi-v2-offset', `${Math.round(viewport.offsetTop)}px`);
        root.style.setProperty('--hi-v2-covered-bottom', `${keyboard ? Math.round(coveredBottom) : 0}px`);
        root.toggleAttribute('data-hi-v2-keyboard', keyboard);
      });
    };
    sync();
    viewport?.addEventListener('resize', sync);
    viewport?.addEventListener('scroll', sync);
    window.addEventListener('resize', sync);
    window.addEventListener('pageshow', sync);
    document.addEventListener('visibilitychange', sync);
    return () => {
      cancelAnimationFrame(frame);
      viewport?.removeEventListener('resize', sync);
      viewport?.removeEventListener('scroll', sync);
      window.removeEventListener('resize', sync);
      window.removeEventListener('pageshow', sync);
      document.removeEventListener('visibilitychange', sync);
      root.style.removeProperty('--hi-v2-viewport');
      root.style.removeProperty('--hi-v2-offset');
      root.style.removeProperty('--hi-v2-covered-bottom');
      root.removeAttribute('data-hi-v2-keyboard');
    };
  }, []);
  return <header className="hi-v2-header">
    <div className="hi-v2-toolbar">
      <button ref={menuRef} type="button" className="hi-v2-control" aria-expanded={menuOpen}
        aria-label={t('Open navigation')} onClick={openMenu}><Menu size={21} aria-hidden="true" /></button>
      <div className="hi-v2-header-centre">{title ? <strong>{title}</strong> : <>{model}{mode}</>}</div>
      <button type="button" className="hi-v2-control hi-v2-new" aria-label={t('New conversation')}
        disabled={busy} onClick={(event) => {
          if (event.isTrusted && !document.documentElement.hasAttribute('data-reduce-motion') &&
            !window.matchMedia('(prefers-reduced-motion: reduce)').matches) navigator.vibrate?.(12);
          newChat();
        }}><SquarePen size={20} aria-hidden="true" /></button>
    </div>
    {widgets}
  </header>;
}

type WelcomeProps = {
  composer: ReactNode;
  setInput: (value: string) => void;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  workspaceStatus: ReactNode;
  now: Date;
  name?: string;
};

export function Welcome({ composer, setInput, inputRef, workspaceStatus, now, name }: WelcomeProps) {
  const t = useCopy();
  const hour = now.getHours();
  const greeting = t(hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening');
  const firstName = name?.trim().split(/\s+/u)[0];
  return <section className="hi-v2-welcome" aria-label={t('Welcome')}>
    <div className="hi-v2-welcome-scroll">
      <div className="hi-v2-welcome-content">
        <img src="/habibi-intelligence-logo.png" width="54" height="54" alt="" />
        <h1>{firstName ? greeting + ', ' + firstName : greeting}</h1>
        <p>{t('What would you like to work through?')}</p>
        <div className="hi-v2-suggestions">
          {suggestions.map(({ icon: Icon, title, prompt }) => <button type="button" key={title}
            onClick={() => { setInput(t(prompt)); inputRef.current?.focus(); }}>
            <Icon size={17} aria-hidden="true" /><span>{t(title)}</span><ArrowRight size={15} aria-hidden="true" />
          </button>)}
        </div>
      </div>
    </div>
    <div className="hi-v2-welcome-composer">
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
  if (!overview) return <button className="hi-v2-settings-back" type="button" onClick={() => select('overview')}>
    <ChevronLeft size={19} aria-hidden="true" />{t('All settings')}
  </button>;
  return <nav className="hi-v2-settings-index" aria-label={t('Settings sections')}>
    {settingsGroups.map(({ label, ids }) => <section key={label}>
      <h2>{t(label)}</h2>
      <div className="hi-v2-settings-list">
        {ids.map((id) => {
          const section = sections.find((item) => item.id === id);
          if (!section) return null;
          const Icon = section.icon;
          return <button type="button" key={id} aria-controls={id} data-current={selected === id || undefined} onClick={() => select(id)}>
            <Icon size={18} aria-hidden="true" /><span>{t(section.label)}</span><ChevronRight size={16} aria-hidden="true" />
          </button>;
        })}
        {label === 'Support' && <a href="/help"><CircleHelp size={18} aria-hidden="true" /><span>{t('Help')}</span><ChevronRight size={16} aria-hidden="true" /></a>}
      </div>
    </section>)}
  </nav>;
}
