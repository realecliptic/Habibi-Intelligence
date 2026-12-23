const DATE = /^\d{4}-\d{2}-\d{2}$/u;
const LOCAL = /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):([0-5]\d)$/u;
export const DAY = 86_400_000;
export const MINUTE = 60_000;

const formatters = new Map();
function formatter(zone) {
  if (!formatters.has(zone)) {
    formatters.set(zone, new Intl.DateTimeFormat('en-GB', {
      timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    }));
  }
  return formatters.get(zone);
}

export function validZone(zone) {
  if (typeof zone !== 'string' || !zone || zone.length > 80 || /^[+-]/u.test(zone)) return false;
  try { formatter(zone); return true; } catch { return false; }
}

export function validDate(value) {
  if (typeof value !== 'string' || !DATE.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export const validLocal = (value) => typeof value === 'string' && LOCAL.test(value) && validDate(value.slice(0, 10));

/** The wall clock in a zone, as YYYY-MM-DDTHH:MM. */
export function localTime(instant, zone) {
  const parts = Object.fromEntries(formatter(zone).formatToParts(new Date(instant)).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

const asUtc = (local) => Date.parse(local + ':00Z');
const offsetAt = (instant, zone) => asUtc(localTime(instant, zone)) - Math.floor(instant / MINUTE) * MINUTE;

/**
 * The moment a wall clock shows a time. A time that happens twice when clocks go back means the first one, and a time
 * that is skipped when they go forward moves on by the skipped hour, which is what calendars do.
 */
export function toInstant(local, zone) {
  const guess = asUtc(local.length === 10 ? local + 'T00:00' : local);
  const before = guess - offsetAt(guess - DAY, zone);
  const after = guess - offsetAt(guess + DAY, zone);
  const matches = [before, after].filter((instant) => asUtc(localTime(instant, zone)) === guess);
  return matches.length ? Math.min(...matches) : before;
}

export const addDays = (date, days) => new Date(Date.parse(date + 'T00:00:00Z') + days * DAY).toISOString().slice(0, 10);
export const daysBetween = (from, to) => Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / DAY);
export const weekdayOf = (date) => new Date(date + 'T00:00:00Z').getUTCDay();
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** Adds minutes of real time to a wall clock time, so an event keeps its length when the clocks change. */
export const addMinutes = (local, minutes, zone) => localTime(toInstant(local, zone) + minutes * MINUTE, zone);
