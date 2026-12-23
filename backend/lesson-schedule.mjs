import { openSync, fstatSync, readFileSync, closeSync } from 'node:fs';
import { schoolClock } from '../src/lesson-contract.ts';
import { toInstant } from './calendar/time.mjs';

const MAX_BYTES = 1024 * 1024;
const ACCOUNT_ID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u;
const DATE = /^\d{4}-\d{2}-\d{2}$/u;
const TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/u;

function object(value) {
  return value && typeof value === 'object' && !Array.isArray(value);
}

export function validLessonDate(value) {
  if (typeof value !== 'string' || !DATE.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function label(value, maximum) {
  if (typeof value !== 'string' || !value.trim() || value.length > maximum || /[\p{Cc}]/u.test(value)) {
    throw new Error('Invalid lesson label');
  }
  return value.trim();
}

export function createLessonSchedule(data) {
  if (!object(data) || !object(data.accounts) || (data.holidays !== undefined && !Array.isArray(data.holidays))) {
    throw new Error('Invalid lesson schedule');
  }
  const timeZone = data.timeZone ?? 'Europe/London';
  if (typeof timeZone !== 'string' || timeZone.length > 80) throw new Error('Invalid lesson time zone');
  schoolClock(new Date(0), timeZone);

  const holidays = (data.holidays ?? []).map((holiday) => {
    if (!object(holiday) || !validLessonDate(holiday.start) ||
        (holiday.end !== null && (!validLessonDate(holiday.end) || holiday.end < holiday.start))) {
      throw new Error('Invalid school holiday');
    }
    return { start: holiday.start, end: holiday.end, label: label(holiday.label, 80) };
  });
  const holidayOn = (date) => holidays.find((holiday) => holiday.start <= date && (holiday.end === null || date <= holiday.end))?.label ?? null;
  const unconfirmedTerms = data.unconfirmedTerms ?? [];
  if (!Array.isArray(unconfirmedTerms) || unconfirmedTerms.some((term) =>
    !object(term) || !validLessonDate(term.start) || !validLessonDate(term.end) || term.end < term.start)) {
    throw new Error('Invalid unconfirmed term');
  }
  const accounts = new Map();
  for (const [owner, entries] of Object.entries(data.accounts)) {
    if ((!ACCOUNT_ID.test(owner) && !EMAIL.test(owner)) || !Array.isArray(entries)) throw new Error('Invalid timetable account');
    const byDate = new Map();
    for (const lesson of entries) {
      if (!object(lesson) || !validLessonDate(lesson.date) || typeof lesson.start !== 'string' || typeof lesson.end !== 'string' ||
          !TIME.test(lesson.start) || !TIME.test(lesson.end) || lesson.end <= lesson.start) {
        throw new Error('Invalid lesson date or time');
      }
      const lessons = byDate.get(lesson.date) ?? [];
      lessons.push({
        subject: label(lesson.subject, 80),
        teacher: label(lesson.teacher, 80),
        room: lesson.room === null ? null : label(lesson.room, 24),
        ...(lesson.roomKind === 'changing' && { roomKind: 'changing' }),
        start: lesson.start,
        end: lesson.end,
      });
      byDate.set(lesson.date, lessons);
    }
    const key = owner.toLowerCase();
    if (accounts.has(key)) throw new Error('Duplicate timetable account');
    accounts.set(key, [...byDate.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, lessons]) =>
      ({ date, lessons: lessons.sort((a, b) => a.start.localeCompare(b.start)) })));
  }

  const daysFor = (owner, verifiedEmail) => accounts.get(owner) ?? accounts.get(verifiedEmail?.toLowerCase());
  /** Lessons on a range of dates, both included. Null means the account has no timetable. */
  const between = (owner, verifiedEmail, from, to) => {
    const days = daysFor(owner, verifiedEmail);
    if (!days) return null;
    return days.filter(({ date }) => date >= from && date <= to && !holidayOn(date)).flatMap(({ date, lessons }) => lessons.map((lesson) => ({
      date, ...lesson, startsAt: new Date(toInstant(`${date}T${lesson.start}`, timeZone)).toISOString(),
      endsAt: new Date(toInstant(`${date}T${lesson.end}`, timeZone)).toISOString(),
    })));
  };
  const window = (owner, now = new Date(), verifiedEmail) => {
    const days = daysFor(owner, verifiedEmail);
    if (!days) return null;
    const { date, time } = schoolClock(now, timeZone);
    const holiday = holidayOn(date);
    const lessonsToday = holiday ? [] : days.find((day) => day.date === date)?.lessons ?? [];
    const nextDay = days.find((day) => day.date > date && !holidayOn(day.date)) ?? null;
    return {
      timeZone,
      today: {
        date,
        hasLessons: lessonsToday.length > 0,
        lessons: lessonsToday.filter((lesson) => lesson.end > time),
      },
      nextDay,
      holiday,
      ...(!nextDay && unconfirmedTerms.some((term) => term.end >= date) && { rotationUnconfirmed: true }),
    };
  };
  return Object.assign(window, { between });
}

export function configuredLessonSchedule(file) {
  if (!file) return () => null;
  try {
    const descriptor = openSync(file, 'r');
    try {
      const stat = fstatSync(descriptor);
      if (!stat.isFile() || stat.size > MAX_BYTES) throw new Error('Invalid lesson file');
      return createLessonSchedule(JSON.parse(readFileSync(descriptor, 'utf8')));
    } finally {
      closeSync(descriptor);
    }
  } catch {
    console.warn(JSON.stringify({ event: 'lesson_schedule_unavailable' }));
    return () => { throw new Error('Lesson schedule unavailable'); };
  }
}
