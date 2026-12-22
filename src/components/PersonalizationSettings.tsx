import { useState } from 'react';
import { ArrowRight, Check, Search } from '../icons';
import { ACCENT_COLORS, CHAT_TEXT_SIZES, LANGUAGE_DETAILS, THEME_MODES, type AppearancePreferences, type WorkspaceLanguageCode } from '../workspace-contract';
import { useCopy } from '../workspace-language';

type Controls = {
  value: AppearancePreferences;
  onChange: (changes: Partial<AppearancePreferences>) => void;
};

const titles = { light: 'Light', dark: 'Dark', system: 'System' };
const accentNames = { purple: 'Purple', blue: 'Blue', teal: 'Teal', rose: 'Rose', amber: 'Amber' };
const languages = (Object.entries(LANGUAGE_DETAILS) as [WorkspaceLanguageCode, typeof LANGUAGE_DETAILS[WorkspaceLanguageCode]][])
  .sort(([, a], [, b]) => a.english.localeCompare(b.english, 'en'));
const searchable = (text: string) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

export function AppearanceOptions({ value, onChange }: Controls) {
  const t = useCopy();
  return <>
    <div className="theme-choices" role="group" aria-label={t('Appearance preference')}>
      {THEME_MODES.map((choice) => (
        <button type="button" aria-pressed={value.theme === choice}
          className={`theme-choice ${value.theme === choice ? 'chosen' : ''}`}
          key={choice} onClick={() => onChange({ theme: choice })}>
          <span className={`theme-preview ${choice}-preview`} aria-hidden="true">
            <span className="preview-side" />
            <span className="preview-main"><i /><i /></span>
          </span>
          <span className="theme-choice-label">{t(titles[choice])}</span>
          {value.theme === choice && <Check size={15} aria-hidden="true" />}
        </button>
      ))}
    </div>
    <div className="appearance-colours">
      <h3 id="accent-colour-title">{t('Accent colour')}</h3>
      <div className="accent-choices" role="group" aria-labelledby="accent-colour-title">
        {ACCENT_COLORS.map((accentColor) => (
          <button key={accentColor} type="button" className="accent-choice" aria-pressed={value.accentColor === accentColor}
            onClick={() => onChange({ accentColor })}>
            <span className="accent-swatch" data-swatch={accentColor} aria-hidden="true">
              {value.accentColor === accentColor && <Check size={15} />}
            </span>
            <span>{t(accentNames[accentColor])}</span>
          </button>
        ))}
      </div>
    </div>
  </>;
}

export function LanguageOptions({ value, onChange }: Controls) {
  const t = useCopy();
  const [query, setQuery] = useState('');
  // The language in use when the list opens stays on top, so rows don't move as you choose.
  const [first] = useState(value.language);
  const names = new Intl.DisplayNames([value.language, 'en'], { type: 'language' });
  const wanted = searchable(query.trim());
  const found = languages.map(([code, { name, english }]) => ({ code, name, english, local: names.of(code) ?? english }))
    .filter(({ code, name, english, local }) => !wanted || [code, name, english, local].some((text) => searchable(text).includes(wanted)))
    .sort((a, b) => Number(b.code === first) - Number(a.code === first));
  return <>
    <label className="language-search"><Search size={17} aria-hidden="true" />
      <input type="search" value={query} placeholder={t('Search languages')} aria-label={t('Search languages')}
        autoComplete="off" onChange={(event) => setQuery(event.currentTarget.value)} /></label>
    <fieldset className="language-list">
      <legend className="visually-hidden">{t('Workspace language')}</legend>
      {found.map(({ code, name, english, local }) => <label key={code} className="language-option">
        <input type="radio" name="workspace-language" value={code} checked={value.language === code} onChange={() => onChange({ language: code })} />
        <span><strong lang={code} dir="auto">{name}</strong><small>{value.language === 'en' ? english : local}</small></span>
        {value.language === code && <Check size={17} aria-hidden="true" />}
      </label>)}
    </fieldset>
    {!found.length && <p role="status">{t('No languages found.')}</p>}
    <p className="personalization-note">{t('Changes the main workspace and chat controls. Some advanced screens and public pages are in English.')}</p>
  </>;
}

export function AccessibilityOptions({ value, onChange }: Controls) {
  const t = useCopy();
  const options = [
    { name: 'Larger chat text', description: 'Increase the size of messages and the message input.',
      checked: value.chatTextSize === CHAT_TEXT_SIZES[1], change: (checked: boolean) => onChange({ chatTextSize: checked ? 'large' : 'standard' }) },
    { name: 'Reduce motion', description: 'Reduce animations and smooth scrolling.',
      checked: value.reduceMotion, change: (checked: boolean) => onChange({ reduceMotion: checked }) },
    { name: 'Higher contrast', description: 'Make text, borders and keyboard focus easier to see.',
      checked: value.highContrast, change: (checked: boolean) => onChange({ highContrast: checked }) },
  ];
  return <>
    <div className="accessibility-options" aria-label={t('Accessibility options')} role="group">
      {options.map(({ name, description, checked, change }) => {
        const id = 'accessibility-' + name.toLowerCase().replaceAll(' ', '-');
        return <label className="accessibility-option" key={name} htmlFor={id}>
          <span><strong id={id + '-name'}>{t(name)}</strong><small id={id + '-description'}>{t(description)}</small></span>
          <input id={id} type="checkbox" checked={checked} aria-labelledby={id + '-name'} aria-describedby={id + '-description'}
            onChange={(event) => change(event.currentTarget.checked)} />
        </label>;
      })}
    </div>
    <p className="personalization-note">{t('Your device’s accessibility preferences still apply.')}</p>
  </>;
}

export function WhatsNew() {
  const t = useCopy();
  return <ul className="settings-updates">
    <li><small className="update-date">{t('Release 1.5.1 · December 2026')}</small><h3>{t('Cross-Account Protection')}</h3>
      <p>{t('If Google finds a serious problem with your Google Account, it can now tell Habibi Intelligence, so we can sign you out on every device. See whether it covers you in Settings → Security.')}</p></li>
    <li><small className="update-date">{t('Release 1.5.1 · December 2026')}</small><h3>{t('A new home page')}</h3>
      <p>{t('The public website has a new look, with a preview of what Habibi Intelligence can do.')}</p></li>
    <li><small className="update-date">{t('Release 1.5 · December 2026')}</small><h3>{t('A redesigned phone app')}</h3>
      <p>{t('The installed app has a new look, with glass controls, true black and white themes, and simpler menus.')}</p></li>
    <li><small className="update-date">{t('Release 1.5 · December 2026')}</small><h3>{t('Swipe to go back')}</h3>
      <p>{t('In the installed app, swipe right to go up one level. In a chat, the same swipe opens the sidebar.')}</p></li>
    <li><small className="update-date">{t('Release 1.5 · December 2026')}</small><h3>{t('Smoother typing on iPhone')}</h3>
      <p>{t('The message field stays right above the keyboard, and the screen no longer jumps when it opens or closes.')}</p></li>
    <li><small className="update-date">{t('Release 1.5 · December 2026')}</small><h3>{t('No limits with your own API key')}</h3>
      <p>{t('ChatGPT, Claude and Gemini no longer have workspace limits, because they run on your own key.')}</p></li>
    <li><small className="update-date">{t('December 2026')}</small><h3>{t('Five new languages')}</h3>
      <p>{t('Use the workspace in German, French, Spanish, Italian or Portuguese. Dates and read aloud follow your language too.')}</p></li>
    <li><small className="update-date">{t('December 2026')}</small><h3>{t('Light mode everywhere')}</h3>
      <p>{t('Light mode now covers the whole workspace, including the sidebar and the welcome banner.')}</p></li>
    <li><small className="update-date">{t('December 2026')}</small><h3>{t('A new Response mode menu')}</h3>
      <p>{t('Each response mode has its own icon, the current mode is easy to spot, and the menu works with your keyboard.')}</p></li>
    <li><small className="update-date">{t('December 2026')}</small><h3>{t('A new Tech Kidz logo')}</h3>
      <p>{t('The Tech Kidz workspace has a fresh round logo.')}</p></li>
    <li><small className="update-date">{t('December 2026')}</small><h3>{t('A cleaner workspace')}</h3>
      <p>{t('Attach and Tools now have their own buttons, replies use the full width on phones, and every Settings page has been tidied up.')}</p></li>
    <li><small className="update-date">{t('December 2026')}</small><h3>{t('An app for your phone')}</h3>
      <p>{t('Add Habibi Intelligence to your Home Screen for an app layout, notifications and encrypted offline copies of chats.')}</p></li>
    <li><small className="update-date">{t('December 2026')}</small><h3>{t('Read aloud in Polish')}</h3>
      <p>{t('Read aloud now speaks in the language your workspace uses.')}</p></li>
    <li><small className="update-date">{t('December 2026')}</small><h3>{t('Images, files and the web')}</h3>
      <p>{t('Create images with FLUX.2, download Word, PowerPoint, Excel and PDF files, search the web with sources, and compare products spec by spec.')}</p></li>
    <li><h3>{t('Integrations')}</h3>
      <p>{t('Connect your own Gemini, OpenAI, or Claude API key.')}</p></li>
    <li><h3>{t('Custom instructions')}</h3>
      <p>{t('Set account-wide preferences for how your AI provider writes replies.')}</p></li>
    <li><h3>{t('Conversation tools')}</h3>
      <p>{t('Pin, archive, and group chats in folders. Try a temporary chat, edit a message, branch from a reply, or rate a response.')}</p></li>
    <li><h3>{t('Personalization and accessibility')}</h3>
      <p>{t('Dark is now the default. Choose an accent, switch the workspace language, or adjust text, motion and contrast.')}</p></li>
    <li><h3>{t('Admin analytics and Help centre')}</h3>
      <p>{t('Admins can review trends and export daily usage. The Help centre covers signing in, chats and common problems.')}</p>
      <a href="/help">{t('Open Help centre')} <ArrowRight size={14} aria-hidden="true" /></a></li>
    <li><h3>{t('A new public homepage')}</h3>
      <p>{t('The homepage introduces the Tech Kidz workspace, available models and guest access.')}</p>
      <a href="/">{t('View homepage')} <ArrowRight size={14} aria-hidden="true" /></a></li>
  </ul>;
}
