import {
  Activity, Check, CircleHelp, CloudSun, ExternalLink, FolderOpen, LayoutDashboard,
  ShieldCheck, Sparkles, Sun, Settings2,
} from 'lucide-react';
import { useRef } from 'react';
import { models, type ThemePreference } from '../design';
import { LEGAL_LINKS } from '../legal-links';
import { type WorkspaceMode } from '../useWorkspace';
import { ProviderMark, ProviderAvailability } from './ModelPicker';
import type { SaveProvider, WorkspaceAccount, WorkspaceProviderState } from '../workspace-contract';
import { AccountSettings, AccountPrivacy } from './AccountSettings';
import { AccountManagement } from './AccountManagement';
import { WorkspaceUsage } from './WorkspaceUsage';
import { AdminDashboard } from './AdminDashboard';
import { WeatherSettings } from './WeatherSettings';
import { SecuritySettings } from './SecuritySettings';
import type { WeatherPreferences } from '../weather-contract';

const settingsNavigation = [
  { id: 'appearance', label: 'Appearance', icon: Sun },
  { id: 'weather', label: 'Weather', icon: CloudSun },
  { id: 'account', label: 'Account', icon: FolderOpen },
  { id: 'security', label: 'Security', icon: ShieldCheck },
  { id: 'privacy', label: 'Privacy', icon: ShieldCheck },
  { id: 'usage', label: 'Usage', icon: Activity },
  { id: 'administration', label: 'Admin', icon: LayoutDashboard },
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
  onProviderState: (state: WorkspaceProviderState) => void;
  activeSection: string;
  onSectionChange: (section: string) => void;
  setThemePreference: (value: ThemePreference) => void;
  weatherPreferences: WeatherPreferences;
  onWeatherChange: (value: WeatherPreferences) => void;
};

export function SettingsView({ themePreference, setThemePreference, workspaceMode, available, account, onImport, onProviderState,
  activeSection, onSectionChange, weatherPreferences, onWeatherChange }: SettingsViewProps) {
  const scroll = useRef<HTMLElement>(null);
  const admin = account?.role === 'admin';
  const dashboard = admin && account.adminDashboard;
  const sections = settingsNavigation.filter(({ id }) => (id !== 'management' || admin) && (id !== 'administration' || dashboard) &&
    (id !== 'security' || account?.twoFactorSupported));
  const selected = sections.some(({ id }) => id === activeSection) ? activeSection : 'appearance';
  function selectSection(section: string) {
    onSectionChange(section);
    if (scroll.current) scroll.current.scrollTop = 0;
  }

  return (
    <section className="settings-view" ref={scroll} aria-label="Workspace settings">
      <header className="settings-heading">
        <span className="settings-heading-icon"><Settings2 size={23} aria-hidden="true" /></span>
        <div><h1>Settings</h1><p>Manage your appearance, account and workspace access.</p></div>
      </header>

      <div className="settings-layout">
        <nav className="settings-nav" aria-label="Settings sections">
          {sections.map(({ id, label, icon: Icon }) => (
            <button type="button" className={selected === id ? 'current' : ''} aria-current={selected === id ? 'true' : undefined}
              aria-controls={id} key={id} onClick={() => selectSection(id)}>
              <Icon size={17} aria-hidden="true" />{label}
            </button>
          ))}
        </nav>

        <div className="settings-sections">
          <section className="settings-section" id="appearance" hidden={selected !== 'appearance'}>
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

          <section className="settings-section" id="weather" hidden={selected !== 'weather'}>
            <div className="setting-title"><div><h2>Weather</h2><p>Choose the temperature unit and location for this device.</p></div></div>
            {selected === 'weather' && <WeatherSettings preferences={weatherPreferences} onChange={onWeatherChange} />}
          </section>

          <section className="settings-section" id="account" hidden={selected !== 'account'}>
            <div className="setting-title"><div><h2>Account</h2><p>Your account profile and workspace details.</p></div></div>
            {account ? <AccountSettings account={account} /> : workspaceMode === 'guest' ? (
              <div className="account-actions">
                <a className="workspace-action" href="/login">Sign in with Google</a>
                <form action="/guest/logout" method="post"><button className="workspace-action" type="submit">Leave guest workspace</button></form>
              </div>
            ) : <p>Sign in to manage your account.</p>}
          </section>

          <section className="settings-section" id="privacy" hidden={selected !== 'privacy'}>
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

          {account?.twoFactorSupported && <section className="settings-section" id="security" hidden={selected !== 'security'}>
            <div className="setting-title"><div><h2>Security</h2><p>Require an authenticator code after Google sign-in.</p></div></div>
            {selected === 'security' && <SecuritySettings />}
          </section>}

          <section className="settings-section" id="usage" hidden={selected !== 'usage'}>
            <div className="setting-title"><div><h2>Usage</h2><p>Track activity across your providers.</p></div></div>
            <WorkspaceUsage mode={workspaceMode} admin={admin} />
          </section>

          {dashboard && <section className="settings-section" id="administration" hidden={selected !== 'administration'}>
            <div className="setting-title"><div><h2>Administration</h2><p>Workspace activity, provider availability and access.</p></div></div>
            {selected === 'administration' && <AdminDashboard onProviderState={onProviderState} onSectionChange={selectSection}
              canCheckProviders={account.providerConnectivity === true} canManageModels={account.providerModelManagement === true} />}
          </section>}
          {admin && <section className="settings-section" id="management" hidden={selected !== 'management'}>
            <div className="setting-title"><div><h2>Access</h2><p>Manage the five private workspace places and review usage.</p></div></div>
            <AccountManagement />
          </section>}
          <section className="settings-section" id="providers" hidden={selected !== 'providers'}>
            <div className="setting-title"><div><h2>Providers</h2><p>Services available in Habibi Intelligence.</p></div></div>
            {models.map((model) => (
              <div className="provider-row" key={model.name}>
                <ProviderMark model={model} />
                <span className="setting-row-copy"><strong>{model.label ?? model.name}</strong><small>{model.vendor}</small></span>
                <ProviderAvailability model={model} online={model.name !== 'Claude' && available.includes(model.name)}
                  paused={model.name !== 'Claude' && account?.pausedProviders?.includes(model.name)} />
              </div>
            ))}
          </section>

          <section className="settings-section about-section" id="about" hidden={selected !== 'about'}>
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
