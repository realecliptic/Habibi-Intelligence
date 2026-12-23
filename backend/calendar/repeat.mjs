import { WorkspaceError } from '../storage.mjs';
import { validDate, weekdayOf } from './time.mjs';

const DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const PARTS = {
  FREQ: /^(?:DAILY|WEEKLY|MONTHLY|YEARLY)$/u, INTERVAL: /^[1-9]\d{0,2}$/u, COUNT: /^[1-9]\d{0,2}$/u, UNTIL: /^\d{8}(?:T\d{6}Z)?$/u,
  BYDAY: /^(?:[+-]?[1-5])?(?:MO|TU|WE|TH|FR|SA|SU)(?:,(?:[+-]?[1-5])?(?:MO|TU|WE|TH|FR|SA|SU)){0,6}$/u,
  BYMONTHDAY: /^-?(?:[1-9]|[12]\d|3[01])(?:,-?(?:[1-9]|[12]\d|3[01])){0,30}$/u, BYMONTH: /^(?:[1-9]|1[0-2])(?:,(?:[1-9]|1[0-2])){0,11}$/u,
  BYSETPOS: /^-?[1-5]$/u, WKST: /^(?:MO|TU|WE|TH|FR|SA|SU)$/u,
};
const FREQUENCIES = { daily: 'DAILY', weekly: 'WEEKLY', monthly: 'MONTHLY', yearly: 'YEARLY' };
const fail = (code) => { throw new WorkspaceError(400, code); };

const parse = (rule) => new Map(rule.split(';').map((part) => part.split('=')));
const format = (parts) => [...parts].map((part) => part.join('=')).join(';');
export const ruleIn = (lines) => lines?.find((line) => line.startsWith('RRULE:'))?.slice(6) ?? null;
/** Extra or skipped dates written into the series itself. Those can't be moved safely along with it. */
export const hasFixedDates = (lines) => Boolean(lines?.some((line) => !line.startsWith('RRULE:'))) || (lines ?? []).filter((line) => line.startsWith('RRULE:')).length > 1;

export function validRepeat(rule) {
  if (typeof rule !== 'string' || rule.length > 200) return false;
  const pairs = rule.split(';').map((part) => part.split('='));
  const parts = new Map(pairs);
  return parts.size === pairs.length && parts.has('FREQ') && !(parts.has('COUNT') && parts.has('UNTIL')) &&
    pairs.every((pair) => pair.length === 2 && Object.hasOwn(PARTS, pair[0]) && PARTS[pair[0]].test(pair[1]));
}

/** Builds a rule from the simple shape the AI tools use. */
export function buildRepeat({ frequency, interval, days, until, count }, { allDay, start }) {
  if (!Object.hasOwn(FREQUENCIES, frequency)) fail('calendar_invalid_repeat');
  const parts = new Map([['FREQ', FREQUENCIES[frequency]]]);
  if (interval !== undefined && interval !== 1) parts.set('INTERVAL', String(interval));
  if (Array.isArray(days) && days.length && frequency === 'weekly') {
    const chosen = days.map((day) => DAYS.find((code) => code === String(day).slice(0, 2).toUpperCase()));
    if (chosen.includes(undefined)) fail('calendar_invalid_repeat');
    parts.set('BYDAY', DAYS.filter((day) => chosen.includes(day)).join(','));
    if (!chosen.includes(DAYS[weekdayOf(start.slice(0, 10))])) fail('calendar_repeat_day');
  }
  if (until !== undefined) {
    if (!validDate(until) || until < start.slice(0, 10)) fail('calendar_invalid_repeat');
    // The end of the last day everywhere, so the last event is always included.
    parts.set('UNTIL', until.replaceAll('-', '') + (allDay ? '' : 'T235959Z'));
  } else if (count !== undefined) parts.set('COUNT', String(count));
  const rule = format(parts);
  if (!validRepeat(rule)) fail('calendar_invalid_repeat');
  return rule;
}

/** Follows a series that moves by some days. Rules tied to a date in the month can't follow without guessing. */
export function shiftRepeat(rule, days) {
  if (!rule || !days) return rule;
  const parts = parse(rule);
  if (parts.has('BYMONTHDAY') || parts.has('BYMONTH') || (parts.has('BYDAY') && parts.get('FREQ') !== 'WEEKLY')) fail('calendar_series_day');
  if (parts.has('BYDAY')) {
    const moved = parts.get('BYDAY').split(',').map((day) => (DAYS.indexOf(day) + days % 7 + 7) % 7);
    parts.set('BYDAY', DAYS.filter((_, index) => moved.includes(index)).join(','));
  }
  return format(parts);
}

/** Ends a series just before an instance. */
export function endBefore(rule, instant, allDay) {
  const parts = parse(rule);
  parts.delete('COUNT');
  const last = new Date(instant - (allDay ? 86_400_000 : 1000)).toISOString();
  parts.set('UNTIL', last.slice(0, 10).replaceAll('-', '') + (allDay ? '' : 'T' + last.slice(11, 19).replaceAll(':', '') + 'Z'));
  return format(parts);
}

/** The rule for the rest of a series after some of its events have passed. */
export function remainingRepeat(rule, passed) {
  const parts = parse(rule);
  if (parts.has('COUNT')) parts.set('COUNT', String(Math.max(1, Number(parts.get('COUNT')) - passed)));
  return format(parts);
}

export const hasCount = (rule) => parse(rule).has('COUNT');
export const withRule = (lines, rule) => [...(rule ? ['RRULE:' + rule] : []), ...(lines ?? []).filter((line) => !line.startsWith('RRULE:'))];
