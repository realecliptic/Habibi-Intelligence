import { useEffect, useState, useSyncExternalStore } from 'react';
import {
  APPROXIMATE_LOCATION_PATH, MAX_RADIUS, metresIn, NAVIGATION_APPS, RADIUS_CHOICES, type KnownLocation, type LocationAnswer, type LocationHint, type LocationMode,
  type LocationPreferences, type LocationProblem, type NavigationApp, type PlaceReply,
} from './location-contract';
import type { WeatherPreferences } from './weather-contract';

/** Location Services on this device. Preferences stay in this browser. A position lives only in memory, and only for a few minutes. */
const KEEP = 10 * 60 * 1000;
const REST = 30 * 60 * 1000;
const key = (owner: string) => 'hi-location-v1/' + owner;
const appleDevice = () => /iPhone|iPad|Macintosh/u.test(navigator.userAgent);
const defaults = (): LocationPreferences => ({ enabled: false, mode: 'approximate', recommendations: true, weather: false, webSearch: false, unit: 'miles', radius: RADIUS_CHOICES.miles[2] * metresIn('miles'),
  navigation: appleDevice() ? 'apple' : 'google' });

export type Position = { latitude: number; longitude: number; approximate: boolean; label?: string };
type Found = Position | { problem: LocationProblem };
let account = '';
let preferences = defaults();
let known: { at: number; mode: LocationMode; position: Position } | undefined;
const listeners = new Set<() => void>();
const changed = () => { for (const listener of listeners) listener(); };

function validLocation(value: unknown): KnownLocation | undefined {
  const { name, detail, latitude, longitude } = (value ?? {}) as Partial<KnownLocation>;
  return typeof name === 'string' && name && typeof detail === 'string' && Number.isFinite(latitude) && Math.abs(latitude!) <= 90 && Number.isFinite(longitude) && Math.abs(longitude!) <= 180
    ? { name: name.slice(0, 100), detail: detail.slice(0, 160), latitude: latitude!, longitude: longitude! } : undefined;
}

function read(owner: string): LocationPreferences {
  const base = defaults();
  try {
    const saved = JSON.parse(localStorage.getItem(key(owner)) ?? 'null') as Partial<LocationPreferences> | null;
    if (!saved || typeof saved !== 'object') return base;
    const manual = validLocation(saved.manual);
    return {
      enabled: saved.enabled === true, mode: ['approximate', 'precise', 'manual'].includes(saved.mode!) ? saved.mode! : base.mode, ...(manual && { manual }),
      recommendations: saved.recommendations !== false, weather: saved.weather === true, webSearch: saved.webSearch === true,
      unit: saved.unit === 'kilometres' ? 'kilometres' : 'miles', radius: Number.isFinite(saved.radius) && saved.radius! >= 200 && saved.radius! <= MAX_RADIUS ? saved.radius! : base.radius,
      navigation: Object.hasOwn(NAVIGATION_APPS, saved.navigation ?? '') ? saved.navigation as NavigationApp : base.navigation,
    };
  } catch { return base; }
}

/** Another account on the same device starts with its own preferences and none of the last position. */
export function openLocation(owner: string | undefined) {
  if (account === (owner ?? '')) return;
  account = owner ?? '';
  known = undefined;
  preferences = account ? read(account) : defaults();
  changed();
}

export function updateLocation(change: Partial<LocationPreferences>) {
  if (!account) return;
  preferences = { ...preferences, ...change };
  if ('enabled' in change || 'mode' in change || 'manual' in change) known = undefined;
  try { localStorage.setItem(key(account), JSON.stringify(preferences)); } catch { /* The choice still applies to this page. */ }
  changed();
}

/** Forgets the chosen town and the last position. Everything else stays as it was. */
export function clearLocation() {
  updateLocation({ manual: undefined, ...(preferences.mode === 'manual' && { mode: 'approximate' as const }) });
}

const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export const useLocationPreferences = () => useSyncExternalStore(subscribe, () => preferences);
export const locationPreferences = () => preferences;
/** Where the member was found a moment ago. Only for drawing on this device. */
export const recentPosition = () => known && Date.now() - known.at < REST ? known.position : undefined;

function askDevice(): Promise<Found> {
  if (!navigator.geolocation) return Promise.resolve({ problem: 'unavailable' });
  return new Promise((resolve) => navigator.geolocation.getCurrentPosition(
    ({ coords }) => resolve({ latitude: coords.latitude, longitude: coords.longitude, approximate: coords.accuracy > 1000 }),
    ({ code }) => resolve({ problem: code === 1 ? 'denied' : code === 3 ? 'timeout' : 'unavailable' }),
    { enableHighAccuracy: true, timeout: 15_000, maximumAge: 60_000 },
  ));
}

async function askNetwork(): Promise<Found> {
  try {
    const response = await fetch(APPROXIMATE_LOCATION_PATH, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
    if (!response.ok) return { problem: 'unavailable' };
    const { latitude, longitude, name } = await response.json() as KnownLocation;
    return { latitude, longitude, approximate: true, ...(name && { label: name }) };
  } catch { return { problem: 'unavailable' }; }
}

/** Finds the member the way they chose. The browser asks for permission itself the first time a precise position is needed. */
export async function locate(fresh = false): Promise<Found> {
  const { enabled, mode, manual } = preferences;
  if (!enabled) return { problem: 'off' };
  if (mode === 'manual') return manual ? { latitude: manual.latitude, longitude: manual.longitude, approximate: false, label: manual.name } : { problem: 'unavailable' };
  if (!fresh && known?.mode === mode && Date.now() - known.at < KEEP) return known.position;
  const before = preferences;
  const found = await (mode === 'precise' ? askDevice() : askNetwork());
  // Turned off or changed while the device was looking.
  if (preferences.enabled !== before.enabled || preferences.mode !== mode) return { problem: 'off' };
  if (!('problem' in found)) known = { at: Date.now(), mode, position: found };
  return found;
}

export async function locationAnswer(id: string): Promise<LocationAnswer> { return { id, ...await locate() }; }

/** For something nobody asked for just now, such as the weather on opening the app. It never makes the browser ask for permission. */
export async function locateQuietly(): Promise<Found> {
  if (preferences.enabled && preferences.mode === 'precise' && await permissionState() !== 'granted') return askNetwork();
  return locate();
}

export async function permissionState(): Promise<PermissionState | 'unsupported' | 'unknown'> {
  if (!navigator.geolocation) return 'unsupported';
  try { return (await navigator.permissions.query({ name: 'geolocation' })).state; } catch { return 'unknown'; }
}

export function locationHint(): LocationHint {
  const { enabled, recommendations, weather, webSearch, unit, radius } = preferences;
  return { around: enabled && recommendations, weather: enabled && weather, web: enabled && webSearch, unit, radius, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone };
}

/** Places seen on this page. Their sources don't allow the details to be stored, so a reload fetches them again. */
const seen = new Map<string, PlaceReply[]>();
export const rememberPlaces = (message: string, items: PlaceReply[]) => { seen.set(message, items); };
export const seenPlaces = (message: string) => seen.get(message);

/** The weather of the member's own area when they chose that, and of their weather town otherwise. */
export function useWeatherPlace(preferences: WeatherPreferences, unnamed: string): WeatherPreferences {
  const { enabled, weather, mode, manual } = useLocationPreferences();
  const follow = enabled && weather;
  const [place, setPlace] = useState<WeatherPreferences['location']>();
  useEffect(() => {
    if (!follow) { setPlace(undefined); return; }
    let closed = false;
    let checked = 0;
    const look = async () => {
      if (document.hidden || Date.now() - checked < REST) return;
      checked = Date.now();
      const found = await locateQuietly();
      if (closed || 'problem' in found) return;
      // Weather needs no more than about a kilometre.
      const round = (value: number) => Math.round(value * 100) / 100;
      setPlace({ name: found.label ?? '', detail: mode === 'manual' ? manual?.detail ?? '' : '', latitude: round(found.latitude), longitude: round(found.longitude) });
    };
    void look();
    document.addEventListener('visibilitychange', look);
    return () => { closed = true; document.removeEventListener('visibilitychange', look); };
  }, [follow, mode, manual]);
  return follow && place ? { ...preferences, location: { ...place, name: place.name || unnamed } } : preferences;
}
