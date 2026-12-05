import { ACCENT_COLORS, CHAT_TEXT_SIZES, THEME_MODES, WORKSPACE_LANGUAGES, type AppearancePreferences } from './workspace-contract';

export const defaultAppearance: AppearancePreferences = {
  theme: 'dark', accentColor: 'purple', language: 'en', chatTextSize: 'standard', reduceMotion: false, highContrast: false,
};

export function resolveAppearance(saved: Partial<AppearancePreferences> | null | undefined): AppearancePreferences {
  return {
    theme: saved?.theme && THEME_MODES.includes(saved.theme) ? saved.theme : defaultAppearance.theme,
    accentColor: saved?.accentColor && ACCENT_COLORS.includes(saved.accentColor) ? saved.accentColor : defaultAppearance.accentColor,
    language: saved?.language && WORKSPACE_LANGUAGES.includes(saved.language) ? saved.language : defaultAppearance.language,
    chatTextSize: saved?.chatTextSize && CHAT_TEXT_SIZES.includes(saved.chatTextSize) ? saved.chatTextSize : defaultAppearance.chatTextSize,
    reduceMotion: saved?.reduceMotion === true,
    highContrast: saved?.highContrast === true,
  };
}

const guestKey = 'hi-guest-appearance-v1';

export function getGuestAppearance() {
  try {
    return resolveAppearance(JSON.parse(sessionStorage.getItem(guestKey) ?? 'null'));
  } catch {
    return defaultAppearance;
  }
}

export function saveGuestAppearance(appearance: AppearancePreferences) {
  try { sessionStorage.setItem(guestKey, JSON.stringify(appearance)); } catch { /* optional browser storage */ }
}
