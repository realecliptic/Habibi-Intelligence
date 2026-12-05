import {
  Activity, Check, CircleHelp, ExternalLink, FolderOpen,
  ShieldCheck, Sparkles, Sun,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { models, type ThemePreference } from '../design';
import { LEGAL_LINKS } from '../legal-links';
import { type WorkspaceMode } from '../useWorkspace';
import { ProviderMark } from './ModelPicker';
import type { SaveProvider, WorkspaceAccount } from '../workspace-contract';
import { AccountSettings, AccountPrivacy } from './AccountSettings';
import { AccountManagement } from './AccountManagement';
import { WorkspaceUsage } from './WorkspaceUsage';

const settingsNavigation = [
  { id: 'appearance', label: 'Appearance', icon: Sun },
  { id: 'account', label: 'Account', icon: FolderOpen },
  { id: 'privacy', label: 'Privacy', icon: ShieldCheck },
  { id: 'usage', label: 'Usage', icon: Activity },
  { id: 'management', label: 'Access', icon: ShieldCheck },
  { id: 'providers', label: 'Providers', icon: Sparkles },
  { id: 'about', label: 'About', icon: CircleHelp },
];

type SettingsViewProps = {
  themePreference: ThemePreference;
  workspaceMode: WorkspaceMode;
  available: readonly SaveProvider[];
  account: WorkspaceAccount | null;
  onImport: () => void;
  setThemePreference: (value: ThemePreference) => void;
};

export function SettingsView({ themePreference, setThemePreference, workspaceMode, available, account, onImport }: SettingsViewProps) {
  const [activeSection, setActiveSection] = useState('appearance');
  const admin = account?.role === 'admin';

  useEffect(() => {
    const root = document.querySelector('.settings-view');
    if (!root || !('IntersectionObserver' in window)) return;
    const observer = new IntersectionObserver((entries) => {
      const visible = entries
        .filter((entry) => entry.isIntersecting)
        .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
      if (visible) setActiveSection(visible.target.id);
    }, { root, rootMargin: '-8% 0px -72% 0px', threshold: 0 });
    root.querySelectorAll<HTMLElement>('.settings-section[id]').forEach((section) => observer.observe(section));
    return () => observer.disconnect();
  }, [admin]);

  return (
    <section className="settings-view">
      <div className="settings-heading">
        <div className="eyebrow settings-eyebrow">Workspace preferences</div>
        <h1>Settings</h1>
        <p>Make Habibi Intelligence feel like your own.</p>
      </div>

      <div className="settings-layout">
        <nav className="settings-nav" aria-label="Settings sections">
          {settingsNavigation.filter(({ id }) => id !== 'management' || admin).map(({ id, label, icon: Icon }) => (
            <a href={`#${id}`} className={activeSection === id ? 'current' : ''} aria-current={activeSection === id ? 'location' : undefined} key={id}>
              <Icon size={16} />{label}
            </a>
          ))}
        </nav>

        <div className="settings-sections">
          <section className="settings-section" id="appearance">
            <div className="setting-title">
              <div><h2>Appearance</h2><p>Choose how the workspace looks. {workspaceMode === 'guest' ? 'Your choice applies to this tab.' : 'Your account remembers your choice across devices.'}</p></div>
            </div>
            <div className="theme-choices" role="group" aria-label="Appearance preference">
              {(['light', 'dark', 'system'] as const).map((choice) => (
                <button
                  type="button"
                  aria-pressed={themePreference === choice}
                  className={`theme-choice ${themePreference === choice ? 'chosen' : ''}`}
                  key={choice}
                  onClick={() => setThemePreference(choice)}
                >
                  <ThemePreview mode={choice} />
                  <span className="theme-choice-label">{choice[0].toUpperCase() + choice.slice(1)}</span>
                  {themePreference === choice && <Check size={15} />}
                </button>
              ))}
            </div>
          </section>

          <section className="settings-section" id="account">
            <div className="setting-title"><div><h2>Account</h2><p>Your account profile and workspace details.</p></div></div>
            {account ? <AccountSettings account={account} /> : workspaceMode === 'guest' ? (
              <div className="account-actions">
                <a className="workspace-action" href="/login">Sign in with Google</a>
                <form action="/guest/logout" method="post"><button className="workspace-action" type="submit">Leave guest workspace</button></form>
              </div>
            ) : <p>Sign in to manage your account.</p>}
          </section>

          <section className="settings-section" id="privacy">
            <div className="setting-title"><div><h2>Privacy</h2><p>How your information is handled.</p></div></div>
            <div className="privacy-note">
              <ShieldCheck size={17} />
              <p>{workspaceMode === 'guest' ? 'Your messages stay in this tab until you reload or leave the guest workspace.' : 'Your account keeps saved conversations and synced preferences. Unsent drafts stay in the current tab. When Gemma replies, Cloudflare Workers AI processes your message and recent conversation context.'}</p>
            </div>
            {account && <AccountPrivacy onImport={onImport} />}
            <nav className="policy-links" aria-label="Legal">
              {LEGAL_LINKS.map(({ path, title }) => <a key={path} href={path}>{title}</a>)}
            </nav>
          </section>

          <section className="settings-section" id="usage">
            <div className="setting-title"><div><h2>Usage</h2><p>Track activity across your providers.</p></div></div>
            <WorkspaceUsage mode={workspaceMode} admin={admin} />
          </section>

          {admin && <section className="settings-section" id="management">
            <div className="setting-title"><div><h2>Access</h2><p>Manage the five private workspace places and review usage.</p></div></div>
            <AccountManagement />
          </section>}
          <section className="settings-section" id="providers">
            <div className="setting-title"><div><h2>Providers</h2><p>Services available in Habibi Intelligence.</p></div></div>
            {models.map((model) => (
              <div className="provider-row" key={model.name}>
                <ProviderMark model={model} />
                <span className="setting-row-copy"><strong>{model.label ?? model.name}</strong><small>{model.vendor}</small></span>
                <span className={`availability ${model.name === 'Claude' ? 'soon' : ''}`}>{model.name !== 'Claude' && available.includes(model.name) ? 'Available' : model.status}</span>
              </div>
            ))}
          </section>

          <section className="settings-section about-section" id="about">
            <div className="setting-title"><div><h2>About Habibi Intelligence</h2><p>A considered space to work with AI, built for the Habibi Land community.</p></div></div>
            <div className="about-footer"><span>Preview</span><a href="https://habibiland.org" target="_blank" rel="noreferrer">Habibi Land <ExternalLink size={13} /></a></div>
          </section>
        </div>
      </div>
    </section>
  );
}

function ThemePreview({ mode }: { mode: 'light' | 'dark' | 'system' }) {
  return (
    <span className={`theme-preview ${mode}-preview`} aria-hidden="true">
      <span className="preview-side" />
      <span className="preview-main"><i /><i /></span>
    </span>
  );
}
