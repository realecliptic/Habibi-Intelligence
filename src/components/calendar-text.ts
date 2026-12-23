import { useContext } from 'react';
import type { CalendarEvent, CalendarReminder, EventDraft } from '../calendar-contract';
import { LANGUAGE_DETAILS } from '../workspace-contract';
import { useCopy, WorkspaceLanguage } from '../workspace-language';

export const DRAFT_FIELDS = ['title', 'description', 'location', 'allDay', 'start', 'end', 'timeZone', 'repeat', 'guests', 'reminders', 'visibility',
  'busy', 'colour', 'meet', 'calendar'] as const;
export const draftOf = (event: EventDraft) => Object.fromEntries(DRAFT_FIELDS.map((key) => [key, event[key]])) as unknown as EventDraft;

export const FREQUENCIES = { DAILY: 'Every day', WEEKLY: 'Every week', MONTHLY: 'Every month', YEARLY: 'Every year' } as const;
const UNITS = { DAILY: 'day', WEEKLY: 'week', MONTHLY: 'month', YEARLY: 'year' } as const;
const WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

/** A wall-clock time held as if it were UTC, so no device time zone can move it. */
export const wall = (local: string) => new Date(local.length === 10 ? local + 'T00:00:00Z' : local + ':00Z');
export const unwall = (value: number, allDay: boolean) => new Date(value).toISOString().slice(0, allDay ? 10 : 16);
export const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

export function useCalendarText() {
  const t = useCopy();
  const { locale } = LANGUAGE_DETAILS[useContext(WorkspaceLanguage)];
  const unit = (value: number, name: string, display: 'short' | 'long' = 'short') => new Intl.NumberFormat(locale, { style: 'unit', unit: name, unitDisplay: display }).format(value);
  const date = (value: Date, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale, { timeZone: 'UTC', ...options }).format(value);

  function when({ start, end, allDay }: Pick<EventDraft, 'start' | 'end' | 'allDay'>) {
    const [from, to] = [wall(start), wall(end)];
    const year = from.getUTCFullYear() !== new Date().getFullYear() || to.getUTCFullYear() !== from.getUTCFullYear();
    const day: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short', ...(year && { year: 'numeric' }), timeZone: 'UTC' };
    return new Intl.DateTimeFormat(locale, allDay ? day : { ...day, hour: '2-digit', minute: '2-digit' }).formatRange(from, to);
  }

  /** "1 hr 30 min", or whole days. */
  function duration(minutes: number) {
    const [days, hours, rest] = [Math.floor(minutes / 1440), Math.floor(minutes % 1440 / 60), minutes % 60];
    return [days && unit(days, 'day'), hours && unit(hours, 'hour'), (rest || !minutes) && unit(rest, 'minute')].filter(Boolean).join(' ');
  }

  function length({ start, end, allDay }: Pick<EventDraft, 'start' | 'end' | 'allDay'>) {
    return duration((wall(end).getTime() - wall(start).getTime()) / 60_000 + (allDay ? 1440 : 0));
  }

  function repeat(rule: string | null) {
    if (!rule) return t('Does not repeat');
    const parts = Object.fromEntries(rule.split(';').map((part) => part.split('=')));
    const frequency = parts.FREQ as keyof typeof FREQUENCIES;
    const every = Number(parts.INTERVAL ?? 1);
    const days = parts.BYDAY?.split(',') ?? [];
    const plain = days.every((day: string) => WEEKDAYS.includes(day)) && !parts.BYMONTHDAY && !parts.BYSETPOS && !parts.BYMONTH;
    return [every > 1 ? t('Every {time}').replace('{time}', unit(every, UNITS[frequency], 'long')) : t(FREQUENCIES[frequency] ?? 'Custom'),
      !plain ? t('Custom') : days.length && new Intl.ListFormat(locale, { type: 'unit', style: 'short' }).format(
        days.map((day: string) => date(new Date(Date.UTC(2026, 0, 4 + WEEKDAYS.indexOf(day))), { weekday: 'short' }))),
      parts.UNTIL && t('Until {time}').replace('{time}', date(wall(parts.UNTIL.replace(/^(\d{4})(\d{2})(\d{2}).*$/u, '$1-$2-$3')), { day: 'numeric', month: 'short', year: 'numeric' })),
      parts.COUNT && '× ' + parts.COUNT].filter(Boolean).join(' · ');
  }

  const reminder = ({ minutes, method }: CalendarReminder) => t('{time} before').replace('{time}', duration(minutes)) + (method === 'email' ? ` (${t('Email')})` : '');
  const reminders = (list: CalendarReminder[] | null) => !list ? t('Default') : list.length ? list.map(reminder).join(', ') : t('None');
  const visibility = (value: EventDraft['visibility']) => t(value === 'public' ? 'Public' : value === 'default' ? 'Default' : 'Private');
  const time = (instant: string, timeZone: string) => new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', timeZone }).format(new Date(instant));
  const moment = (instant: string) => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(instant));
  const title = (event: Pick<CalendarEvent, 'title'>) => event.title || t('(No title)');
  return { t, locale, when, duration, length, repeat, reminder, reminders, visibility, time, moment, title };
}
