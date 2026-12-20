import { createContext, useContext, useEffect, useState } from 'react';
import type { WorkspaceLanguageCode } from './workspace-contract';

export const WorkspaceLanguage = createContext<WorkspaceLanguageCode>('en');


type LanguagePack = Readonly<Record<string, string>>;

// Each language pack loads on demand so the main bundle only carries English.
const loaders: Record<Exclude<WorkspaceLanguageCode, 'en'>, () => Promise<{ default: LanguagePack }>> = {
  pl: () => import('./locales/pl'),
  de: () => import('./locales/de'),
  fr: () => import('./locales/fr'),
  es: () => import('./locales/es'),
  it: () => import('./locales/it'),
  pt: () => import('./locales/pt'),
};
const packs: Partial<Record<WorkspaceLanguageCode, LanguagePack>> = { en: {} };
const pending = new Map<WorkspaceLanguageCode, Promise<void>>();

export function loadLanguagePack(language: WorkspaceLanguageCode): Promise<void> {
  if (packs[language]) return Promise.resolve();
  let load = pending.get(language);
  if (!load) {
    load = loaders[language as Exclude<WorkspaceLanguageCode, 'en'>]()
      .then((module) => { packs[language] = module.default; })
      .finally(() => pending.delete(language));
    pending.set(language, load);
  }
  return load;
}

/** Returns the language to render: the chosen one once its pack has loaded, English until then. */
export function useLanguagePack(language: WorkspaceLanguageCode): WorkspaceLanguageCode {
  const [, setLoaded] = useState(0);
  useEffect(() => {
    if (packs[language]) return;
    let active = true;
    loadLanguagePack(language).then(() => { if (active) setLoaded((value) => value + 1); }, () => undefined);
    return () => { active = false; };
  }, [language]);
  return packs[language] ? language : 'en';
}

export function copyFor(language: WorkspaceLanguageCode) {
  const pack = packs[language];
  return (text: string) => pack?.[text] ?? text;
}

export function useCopy() {
  return copyFor(useContext(WorkspaceLanguage));
}
