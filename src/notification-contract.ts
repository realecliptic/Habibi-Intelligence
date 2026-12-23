import { CALENDAR_RESULTS } from './calendar-contract.ts';

export const NOTIFICATIONS_PATH = '/notifications';
export const notificationDefaults = {
  response: true, image: true, file: true, failure: true, shared: true, collaboration: false,
  security: true, service: true, updates: false, usage: true, preview: false, badge: true,
};
export type NotificationPreferences = Record<keyof typeof notificationDefaults, boolean>;
export type NotificationSettings = {
  publicKey: string | null;
  preferences: NotificationPreferences;
  devices: { id: string; label: string; updated: number; current: boolean }[];
};
const id = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/u;
export function notificationTarget(path: unknown) {
  if (typeof path !== 'string' || !path.startsWith('/workspace') || path.length > 160) return;
  const parsed = new URL(path, 'https://intelligence.habibiland.org');
  if (parsed.pathname !== '/workspace' || parsed.hash) return;
  const conversation = parsed.searchParams.get('conversation');
  const owner = parsed.searchParams.get('owner');
  if (conversation && id.test(conversation) && (!owner || id.test(owner))) {
    return '/workspace?conversation=' + conversation + (owner ? '&owner=' + owner : '');
  }
  const section = parsed.searchParams.get('settings');
  if (section === 'calendar') {
    const result = parsed.searchParams.get('result');
    return '/workspace?settings=calendar' + (CALENDAR_RESULTS.some((known) => known === result) ? '&result=' + result : '');
  }
  if (section && ['security', 'whats-new', 'usage', 'location'].includes(section)) return '/workspace?settings=' + section;
  if (!parsed.search) return '/workspace';
}
