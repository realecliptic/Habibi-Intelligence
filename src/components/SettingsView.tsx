import {
  Activity, Check, CircleHelp, ExternalLink, FolderOpen,
  ShieldCheck, Sparkles, Sun,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { models, workspace, type ThemePreference } from '../design';
import { LOGOUT_PATH } from '../access-routes';
import { LEGAL_LINKS } from '../legal-links';
import { clearWorkspaceTab, type WorkspaceMode } from '../useWorkspace';
import { ProviderMark } from './ModelPicker';
import type { SaveProvider } from '../workspace-contract';
import { WorkspaceUsage } from './WorkspaceUsage';

const settingsNavigation = [
  { id: 'appearance', label: 'Appearance', icon: Sun },
  { id: 'account', label: 'Account', icon: FolderOpen },
  { id: 'privacy', label: 'Privacy', icon: ShieldCheck },
  { id: 'usage', label: 'Usage', icon: Activity },
  { id: 'providers', label: 'Providers', icon: Sparkles },
  { id: 'about', label: 'About', icon: CircleHelp },
];

type SettingsViewProps = {
  themePreference: ThemePreference;
  workspaceMode: WorkspaceMode;
  available: readonly SaveProvider[];
  role?: 'member' | 'admin';
  deleteAccountData: () => Promise<boolean>;
  setThemePreference: (value: ThemePreference) => void;
};

export function SettingsView({ themePreference, setThemePreference, workspaceMode, available, role, deleteAccountData }: SettingsViewProps) {
  const [activeSection, setActiveSection] = useState('appearance');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleted, setDeleted] = useState(false);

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
  }, []);

  return (
    <section className="settings-view">
      <div className="settings-heading">
        <div className="eyebrow settings-eyebrow">Workspace preferences</div>
        <h1>Settings</h1>
        <p>Make Habibi Intelligence feel like your own.</p>
      </div>

      <div className="settings-layout">
        <nav className="settings-nav" aria-label="Settings sections">
          {settingsNavigation.map(({ id, label, icon: Icon }) => (
            <a href={`#${id}`} className={activeSection === id ? 'current' : ''} aria-current={activeSection === id ? 'location' : undefined} key={id}>
              <Icon size={16} />{label}
            </a>
          ))}
        </nav>

        <div className="settings-sections">
          <section className="settings-section" id="appearance">
            <div className="setting-title">
              <div><h2>Appearance</h2><p>Choose how the workspace looks. Your Discord account can remember your choice.</p></div>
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
            <div className="setting-row">
              <img className="workspace-avatar" src={workspace.logo} alt="" width={36} height={36} />
              <div className="setting-row-copy"><strong>{workspace.name}</strong><small>{role === 'admin' ? 'Discord · Administrator' : role === 'member' ? 'Signed in with Discord' : 'Personal workspace'}</small></div>
              <form className="logout-form" method="post" action={LOGOUT_PATH} onSubmit={clearWorkspaceTab}><button type="submit">Log out</button></form>
            </div>
          </section>

          <section className="settings-section" id="privacy">
            <div className="setting-title"><div><h2>Privacy</h2><p>How your information is handled.</p></div></div>
            <div className="privacy-note">
              <ShieldCheck size={17} />
              <p>Discord members can save conversations to their workspace. The passcode preview keeps unsent drafts in the current tab. When Gemma replies, Cloudflare Workers AI processes your message and recent conversation context.</p>
            </div>
            {workspaceMode === 'ready' && (
              <div className="setting-row">
                <div className="setting-row-copy">
                  <strong>Delete saved workspace data</strong>
                  <small>Remove your saved conversations and synced preferences.</small>
                  {confirmDelete && <small>Deleted conversations cannot be recovered from your account.</small>}
                  {deleted && <small role="status">Saved workspace data deleted.</small>}
                </div>
                {confirmDelete ? <>
                  <button type="button" className="workspace-action danger-action" disabled={deleting}
                    onClick={async () => {
                      setDeleting(true);
                      if (await deleteAccountData()) { setDeleted(true); setConfirmDelete(false); }
                      setDeleting(false);
                    }}>Delete data</button>
                  <button type="button" className="workspace-action" disabled={deleting} onClick={() => setConfirmDelete(false)}>Cancel</button>
                </> : <button type="button" className="workspace-action" onClick={() => { setDeleted(false); setConfirmDelete(true); }}>
                  Delete saved data
                </button>}
              </div>
            )}
            <nav className="policy-links" aria-label="Legal">
              {LEGAL_LINKS.map(({ path, title }) => <a key={path} href={path}>{title}</a>)}
            </nav>
          </section>

          <section className="settings-section" id="usage">
            <div className="setting-title"><div><h2>Usage</h2><p>Track activity across your providers.</p></div></div>
            <WorkspaceUsage mode={workspaceMode} admin={role === 'admin'} />
          </section>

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
