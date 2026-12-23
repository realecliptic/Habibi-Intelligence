import {
  Accessibility, Activity, Brain, CalendarDays, CircleHelp, CloudSun, ExternalLink, EyeOff, KeyRound, Languages, LayoutDashboard,
  ListChecks, Lock, MapPin, Plug, ShieldCheck, Sun, Settings2, UserRound, UsersRound, Megaphone,
} from '../icons';
import { useRef, type ComponentType } from 'react';
import { models } from '../design';
import { LEGAL_LINKS } from '../legal-links';
import { type WorkspaceMode } from '../useWorkspace';
import { ProviderMark, ProviderAvailability } from './ModelPicker';
import type { AppearancePreferences, SaveProvider, WorkspaceAccount, WorkspaceProviderState } from '../workspace-contract';
import { AccountSettings, AccountPrivacy } from './AccountSettings';
import { AccountManagement } from './AccountManagement';
import { WorkspaceUsage } from './WorkspaceUsage';
import { AdminDashboard } from './AdminDashboard';
import { WeatherSettings } from './WeatherSettings';
import { SecuritySettings } from './SecuritySettings';
import type { WeatherPreferences } from '../weather-contract';
import { useCopy } from '../workspace-language';
import { AccessibilityOptions, AppearanceOptions, LanguageOptions, WhatsNew } from './PersonalizationSettings';
import { CustomInstructions } from './CustomInstructions';
import { ProviderIntegrations } from './ProviderIntegrations';
import { CalendarIntegration, CalendarSettings } from './CalendarSettings';
import { LocationEntry, LocationSettings } from './LocationSettings';
import { SensitiveContentSetting } from './SensitiveContent';
import { MemorySettings } from './MemorySettings';
import { DevicePermissions } from './DevicePermissions';
import type { DeviceExperience } from '../device-experience';
import { ServiceAnnouncements } from './ServiceAnnouncements';

export const settingsNavigation = [
  { id: 'appearance', label: 'Appearance', icon: Sun },
  { id: 'instructions', label: 'Custom instructions', icon: ListChecks },
  { id: 'memory', label: 'Memory', icon: Brain },
  { id: 'language', label: 'Language', icon: Languages },
  { id: 'accessibility', label: 'Accessibility', icon: Accessibility },
  { id: 'sensitive', label: 'Sensitive content', icon: EyeOff },
  { id: 'weather', label: 'Weather', icon: CloudSun },
  { id: 'account', label: 'Account', icon: UserRound },
  { id: 'security', label: 'Security', icon: ShieldCheck },
  { id: 'privacy', label: 'Privacy', icon: Lock },
  { id: 'usage', label: 'Usage', icon: Activity },
  { id: 'administration', label: 'Admin', icon: LayoutDashboard },
  { id: 'management', label: 'Access', icon: UsersRound },
  { id: 'providers', label: 'Providers', icon: Plug },
  { id: 'integrations', label: 'Integrations', icon: KeyRound },
  // Opened from Integrations and Privacy, so the lists leave them out.
  { id: 'calendar', label: 'Google Calendar', icon: CalendarDays },
  { id: 'location', label: 'Location Services', icon: MapPin },
  { id: 'whats-new', label: 'What’s new', icon: Megaphone },
  { id: 'about', label: 'About', icon: CircleHelp },
];

const parents: Record<string, string> = { calendar: 'integrations', location: 'privacy' };
/** The page that a page without its own entry in the list belongs to. */
export const settingsParent = (section: string): string | undefined => parents[section];

type SettingsViewProps = {
  appearance: AppearancePreferences;
  workspaceMode: WorkspaceMode;
  available: readonly SaveProvider[];
  account: WorkspaceAccount | null;
  onImport: () => void;
  onProviderState: (state: WorkspaceProviderState) => void;
  activeSection: string;
  onSectionChange: (section: string) => void;
  onAppearanceChange: (value: Partial<AppearancePreferences>) => void;
  weatherPreferences: WeatherPreferences;
  onWeatherChange: (value: WeatherPreferences) => void;
  onReduceSensitiveChange: (value: boolean) => void;
  device: DeviceExperience;
  /** How a visit to Google's consent screen ended. */
  calendarResult?: string;
  mobileNavigation?: ComponentType<MobileSettingsNavigationProps>;
};

export type MobileSettingsNavigationProps = {
  sections: typeof settingsNavigation;
  overview: boolean;
  selected: string;
  select: (section: string) => void;
};

export function SettingsView({ appearance, onReduceSensitiveChange, onAppearanceChange, workspaceMode, available, account, onImport, onProviderState,
  activeSection, onSectionChange, weatherPreferences, onWeatherChange, device, calendarResult, mobileNavigation: MobileNavigation }: SettingsViewProps) {
  const t = useCopy();
  const scroll = useRef<HTMLElement>(null);
  const admin = account?.role === 'admin';
  const dashboard = admin && account.adminDashboard;
  const sections = settingsNavigation.filter(({ id }) => (id !== 'management' || admin) && (id !== 'administration' || dashboard) &&
    (id !== 'security' || account?.twoFactorSupported) && (id !== 'instructions' || account?.customInstructionsSupported) &&
    (id !== 'integrations' || account?.personalIntegrations || account?.calendarSupported) && (id !== 'calendar' || account?.calendarSupported) && (id !== 'location' || account?.places) && (id !== 'memory' || account?.memorySupported) &&
    (id !== 'sensitive' || workspaceMode === 'guest' || account?.sensitiveContentSupported));
  const selected = sections.some(({ id }) => id === activeSection) ? activeSection : 'appearance';
  const listed = sections.filter(({ id }) => !settingsParent(id));
  const place = settingsParent(selected) ?? selected;
  const overview = Boolean(MobileNavigation && activeSection === 'overview');
  function selectSection(section: string) {
    onSectionChange(section);
    if (scroll.current) scroll.current.scrollTop = 0;
    if (MobileNavigation) requestAnimationFrame(() => scroll.current?.focus({ preventScroll: true }));
  }

  return (
    <section className="settings-view" ref={scroll} aria-label={t('Workspace settings')} tabIndex={MobileNavigation ? -1 : undefined}>
      <header className="settings-heading">
        <span className="settings-heading-icon"><Settings2 size={23} aria-hidden="true" /></span>
        <div><h1>{t('Settings')}</h1><p>{t('Manage your appearance, account and workspace access.')}</p></div>
      </header>

      <div className="settings-layout">
        {MobileNavigation ? <MobileNavigation sections={sections} selected={selected} overview={overview} select={selectSection} /> : <>
        <select className="settings-mobile-nav" aria-label={t('Settings sections')} value={place}
          onChange={(event) => selectSection(event.currentTarget.value)}>
          {listed.map(({ id, label }) => <option key={id} value={id}>{t(label)}</option>)}
        </select>
        <nav className="settings-nav" aria-label={t('Settings sections')}>
          {listed.map(({ id, label, icon: Icon }) => (
            <button type="button" className={place === id ? 'current' : ''} aria-current={place === id ? 'true' : undefined}
              aria-controls={id} key={id} onClick={() => selectSection(id)}>
              <Icon size={17} aria-hidden="true" />{t(label)}
            </button>
          ))}
        </nav>
        </>}

        <div className="settings-sections" hidden={overview || undefined}>
          <section className="settings-section" id="appearance" hidden={selected !== 'appearance'}>
            <div className="setting-title">
              <div><h2>{t('Appearance')}</h2><p>{t('Choose how the workspace looks.')} {t(workspaceMode === 'guest' ? 'Your choice applies to this tab.' : 'Your account remembers your choice across devices.')}</p></div>
            </div>
            <AppearanceOptions value={appearance} onChange={onAppearanceChange} />
          </section>

          {account?.customInstructionsSupported && <section className="settings-section" id="instructions" hidden={selected !== 'instructions'}>
            <div className="setting-title"><div><h2>{t('Custom instructions')}</h2>
              <p>{t('Tell your AI provider how you like replies written. Your instructions follow your account across devices.')}</p></div></div>
            {selected === 'instructions' && <CustomInstructions key={account.profile.id} />}
          </section>}

          {account?.memorySupported && <section className="settings-section" id="memory" hidden={selected !== 'memory'}>
            <div className="setting-title"><div><h2>{t('Memory')}</h2>
              <p>{t('Save details you want Habibi Intelligence to remember across chats.')}</p></div></div>
            {selected === 'memory' && <MemorySettings key={account.profile.id} />}
          </section>}

          <section className="settings-section" id="language" hidden={selected !== 'language'}>
            <div className="setting-title"><div><h2>{t('Language')}</h2></div></div>
            <LanguageOptions value={appearance} onChange={onAppearanceChange} />
          </section>

          <section className="settings-section" id="accessibility" hidden={selected !== 'accessibility'}>
            <div className="setting-title"><div><h2>{t('Accessibility')}</h2><p>{t('Adjust how the workspace displays text and motion.')}</p></div></div>
            <AccessibilityOptions value={appearance} onChange={onAppearanceChange} />
          </section>

          {(workspaceMode === 'guest' || account?.sensitiveContentSupported) && <section className="settings-section" id="sensitive" hidden={selected !== 'sensitive'}>
            <div className="setting-title"><div><h2>{t('Sensitive content')}</h2></div></div>
            <SensitiveContentSetting guest={workspaceMode === 'guest'} onChange={onReduceSensitiveChange} />
          </section>}

          <section className="settings-section" id="weather" hidden={selected !== 'weather'}>
            <div className="setting-title"><div><h2>{t('Weather')}</h2><p>{t('Choose the temperature unit and location for this device.')}</p></div></div>
            {selected === 'weather' && <WeatherSettings preferences={weatherPreferences} onChange={onWeatherChange} onLocation={account?.places && (() => selectSection('location'))} />}
          </section>

          <section className="settings-section" id="account" hidden={selected !== 'account'}>
            <div className="setting-title"><div><h2>{t('Account')}</h2><p>{t('Your account profile and workspace details.')}</p></div></div>
            {account ? <AccountSettings account={account} /> : workspaceMode === 'guest' ? (
              <div className="account-actions">
                <a className="workspace-action" href="/login">{t('Sign in with Google')}</a>
                <form action="/guest/logout" method="post"><button className="workspace-action" type="submit">{t('Leave guest workspace')}</button></form>
              </div>
            ) : <p>{t('Sign in to manage your account.')}</p>}
          </section>

          <section className="settings-section" id="privacy" hidden={selected !== 'privacy'}>
            <div className="setting-title"><div><h2>{t('Privacy')}</h2><p>{t('How your information is handled.')}</p></div></div>
            <div className="privacy-note">
              <ShieldCheck size={17} />
              <p>{workspaceMode === 'guest' ? 'Your messages stay in this tab until you reload or leave the guest workspace.' : 'Your account keeps saved conversations and synced preferences. Unsent drafts stay in the current tab. The provider you choose processes your message and recent conversation context.'}</p>
            </div>
            {selected === 'privacy' && account?.places && <LocationEntry onOpen={() => selectSection('location')} />}
            {selected === 'privacy' && <DevicePermissions device={device} owner={account?.profile.id} chats={account?.conversations ?? []} />}
            {account && <AccountPrivacy onImport={onImport} />}
            <nav className="policy-links" aria-label="Legal">
              {LEGAL_LINKS.map(({ path, title }) => <a key={path} href={path}>{title}</a>)}
            </nav>
          </section>

          {account?.places && <section className="settings-section" id="location" hidden={selected !== 'location'}>
            {selected === 'location' && <LocationSettings ratings={account.places.ratings} onBack={MobileNavigation ? undefined : () => selectSection('privacy')} />}
          </section>}

          {account?.twoFactorSupported && <section className="settings-section" id="security" hidden={selected !== 'security'}>
            <div className="setting-title"><div><h2>{t('Security')}</h2><p>{t('Require an authenticator code after Google sign-in.')}</p></div></div>
            {selected === 'security' && <SecuritySettings />}
          </section>}

          <section className="settings-section" id="usage" hidden={selected !== 'usage'}>
            <div className="setting-title"><div><h2>{t('Usage')}</h2><p>{t('Track activity across your providers.')}</p></div></div>
            <WorkspaceUsage mode={workspaceMode} admin={admin} />
          </section>

          {dashboard && <section className="settings-section" id="administration" hidden={selected !== 'administration'}>
            <div className="setting-title"><div><h2>{t('Administration')}</h2><p>{t('Workspace activity, provider availability and access.')}</p></div></div>
            {selected === 'administration' && <AdminDashboard onProviderState={onProviderState} onSectionChange={selectSection}
              canCheckProviders={account.providerConnectivity === true} canManageModels={account.providerModelManagement === true} />}
          </section>}
          {admin && <section className="settings-section" id="management" hidden={selected !== 'management'}>
            <div className="setting-title"><div><h2>{t('Access')}</h2><p>{t('Manage the private workspace places and review usage.')}</p></div></div>
            <AccountManagement />
          </section>}
          <section className="settings-section" id="providers" hidden={selected !== 'providers'}>
            <div className="setting-title"><div><h2>{t('Providers')}</h2><p>{t('Services available in Habibi Intelligence.')}</p></div></div>
            {models.map((model) => (
              <div className="provider-row" key={model.name}>
                <ProviderMark model={model} />
                <span className="setting-row-copy"><strong>{model.label ?? model.name}</strong><small>{model.vendor}</small></span>
                <ProviderAvailability model={model} online={available.includes(model.name)}
                  paused={account?.pausedProviders?.includes(model.name)} personalIntegrations={account?.personalIntegrations} />
              </div>
            ))}
          </section>

          {(account?.personalIntegrations || account?.calendarSupported) && <section className="settings-section" id="integrations" hidden={selected !== 'integrations'}>
            <div className="setting-title"><div><h2>{t('Integrations')}</h2>
              {account.personalIntegrations && <p>{t('Connect your own API keys to use these providers in chat.')}</p>}</div></div>
            {selected === 'integrations' && account.calendarSupported && <CalendarIntegration onOpen={() => selectSection('calendar')} />}
            {selected === 'integrations' && account.personalIntegrations && <ProviderIntegrations key={account.profile.id} onProviderState={onProviderState} />}
          </section>}

          {account?.calendarSupported && <section className="settings-section" id="calendar" hidden={selected !== 'calendar'}>
            {selected === 'calendar' && <CalendarSettings key={account.profile.id} result={calendarResult} available={available}
              onBack={MobileNavigation ? undefined : () => selectSection('integrations')} />}
          </section>}

          <section className="settings-section" id="whats-new" hidden={selected !== 'whats-new'}>
            <div className="setting-title"><div><h2>{t('What’s new')}</h2><p>{t('Recent updates to Habibi Intelligence.')}</p></div></div>
            <WhatsNew />
            {account && selected === 'whats-new' && <ServiceAnnouncements />}
          </section>

          <section className="settings-section about-section" id="about" hidden={selected !== 'about'}>
            <div className="setting-title"><div><h2>{t('About Habibi Intelligence')}</h2><p>{t('A considered space to work with AI, built for the Habibi Land community.')}</p></div></div>
            <dl className="about-facts">
              <div><dt>{t('Version')}</dt><dd>{t('Release 1.5.1 · December 2026')}</dd></div>
              <div><dt>{t('Built-in models')}</dt><dd>Gemma 4 · FLUX.2 Klein 4B</dd></div>
              <div><dt>{t('Made by')}</dt><dd>Habibi Land</dd></div>
            </dl>
            <nav className="about-links" aria-label={t('About Habibi Intelligence')}>
              <a href="/help">{t('Help centre')} <ExternalLink size={13} aria-hidden="true" /></a>
              {LEGAL_LINKS.map(({ path, title }) => <a key={path} href={path}>{t(title)} <ExternalLink size={13} aria-hidden="true" /></a>)}
              <a href="https://habibiland.org" target="_blank" rel="noreferrer">Habibi Land <ExternalLink size={13} aria-hidden="true" /></a>
            </nav>
          </section>
        </div>
      </div>
    </section>
  );
}
