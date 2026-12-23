import { DESCRIPTION_LIMIT, EVENT_COLOURS, GUEST_LIMIT, LOCATION_LIMIT, REMINDER_LIMIT, REMINDER_MINUTES, TITLE_LIMIT, VISIBILITIES } from '../../src/calendar-contract.ts';
import { WorkspaceError } from '../storage.mjs';
import { addDays, daysBetween, localTime, toInstant, validDate, validLocal, validZone } from './time.mjs';
import { ruleIn, validRepeat } from './repeat.mjs';

const EMAIL = /^[^\s@<>"',;:\\()[\]]{1,64}@[a-z\d](?:[a-z\d.-]{0,250}[a-z\d])?\.[a-z]{2,24}$/iu;
const RESPONSES = ['needsAction', 'declined', 'tentative', 'accepted'];
const fail = (code) => { throw new WorkspaceError(400, code); };
export const calendarPath = (id) => '/calendars/' + encodeURIComponent(id);
export const eventPath = (calendar, id) => calendarPath(calendar) + '/events/' + encodeURIComponent(id);

const line = (value, max) => typeof value === 'string' ? value.replace(/[\s\p{Cc}]+/gu, ' ').trim().slice(0, max).toWellFormed() : '';
const paragraph = (value, max) => typeof value === 'string'
  ? value.replace(/\r\n?/gu, '\n').replace(/[^\P{Cc}\n\t]/gu, '').trim().slice(0, max).toWellFormed() : '';

/** Only links to Google's own pages are offered as buttons. */
function googleLink(value, hosts) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && hosts.includes(url.hostname) && !url.username && !url.port ? url.href : null;
  } catch { return null; }
}

/** Google's event in the app's terms. Everything a person wrote is plain text and nothing more. */
export function readEvent(item, entry, level) {
  if (!item?.start || !item.end || typeof item.id !== 'string') return;
  const allDay = typeof item.start.date === 'string';
  const zone = validZone(item.start.timeZone) ? item.start.timeZone : entry.timeZone;
  const startsAt = allDay ? toInstant(item.start.date, entry.timeZone) : Date.parse(item.start.dateTime);
  const endsAt = allDay ? toInstant(item.end.date ?? addDays(item.start.date, 1), entry.timeZone) : Date.parse(item.end.dateTime);
  if (!Number.isFinite(startsAt) || !Number.isFinite(endsAt)) return;
  const attendees = (item.attendees ?? []).filter((guest) => typeof guest.email === 'string' && !guest.resource).slice(0, 200).map((guest) => ({
    email: guest.email.slice(0, 320), name: line(guest.displayName, 100) || null,
    response: RESPONSES.includes(guest.responseStatus) ? guest.responseStatus : 'needsAction', self: guest.self === true,
  }));
  const ordinary = (item.eventType ?? 'default') === 'default' && item.locked !== true;
  const mine = item.organizer?.self === true || !item.organizer;
  const writable = level === 'edit' && entry.writable && entry.enabled && ordinary;
  return {
    id: item.id, calendar: entry.id, calendarName: entry.name, hex: EVENT_COLOURS[item.colorId]?.hex ?? entry.hex,
    title: line(item.summary, TITLE_LIMIT), description: paragraph(item.description, DESCRIPTION_LIMIT), location: line(item.location, LOCATION_LIMIT),
    allDay, timeZone: zone,
    start: allDay ? item.start.date : localTime(startsAt, zone),
    end: allDay ? addDays(item.end.date ?? addDays(item.start.date, 1), -1) : localTime(endsAt, zone),
    startsAt: new Date(startsAt).toISOString(), endsAt: new Date(endsAt).toISOString(),
    repeat: ruleIn(item.recurrence), recurring: Boolean(item.recurringEventId || item.recurrence?.length),
    guests: attendees.filter((guest) => !guest.self).map((guest) => guest.email.toLowerCase()), attendees,
    reminders: item.reminders?.useDefault === false
      ? (item.reminders.overrides ?? []).filter(({ method, minutes }) => ['popup', 'email'].includes(method) && Number.isSafeInteger(minutes)).map(({ method, minutes }) => ({ method, minutes })) : null,
    visibility: VISIBILITIES.includes(item.visibility) ? item.visibility : 'default', busy: item.transparency !== 'transparent',
    colour: Object.hasOwn(EVENT_COLOURS, item.colorId ?? '') ? item.colorId : null,
    meet: Boolean(item.conferenceData?.conferenceId || item.hangoutLink),
    link: googleLink(item.htmlLink, ['www.google.com', 'calendar.google.com']), meetLink: googleLink(item.hangoutLink, ['meet.google.com']),
    tentative: item.status === 'tentative', declined: attendees.some((guest) => guest.self && guest.response === 'declined'),
    organizer: mine ? null : line(item.organizer.displayName, 100) || item.organizer.email || null,
    editable: writable && (mine || item.guestsCanModify === true), removable: writable,
  };
}

const DRAFT_KEYS = ['title', 'description', 'location', 'allDay', 'start', 'end', 'timeZone', 'repeat', 'guests', 'reminders', 'visibility',
  'busy', 'colour', 'meet', 'calendar'];
export const draftOf = (event) => Object.fromEntries(DRAFT_KEYS.map((key) => [key, event[key]]));

/** Checks every field of a draft, whoever wrote it: a member in the form or a model through a tool. A rule Google already has may be one this app can't build. */
export function validDraft(value, knownRepeat = null) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail('invalid_body');
  const { allDay, start, end, timeZone, repeat, guests, reminders, visibility, busy, colour, meet, calendar } = value;
  const title = line(value.title, TITLE_LIMIT + 1);
  if (!title || title.length > TITLE_LIMIT) fail('calendar_invalid_title');
  for (const [key, max] of [['description', DESCRIPTION_LIMIT], ['location', LOCATION_LIMIT]]) {
    if (typeof value[key] !== 'string' || value[key].length > max) fail('calendar_invalid_text');
  }
  if (typeof allDay !== 'boolean' || typeof busy !== 'boolean' || typeof meet !== 'boolean' || typeof calendar !== 'string' || !calendar) fail('invalid_body');
  if (!validZone(timeZone)) fail('calendar_invalid_zone');
  if (!(allDay ? validDate(start) && validDate(end) : validLocal(start) && validLocal(end)) || start < '1970' || end > '2100') fail('calendar_invalid_time');
  const length = allDay ? daysBetween(start, end) + 1 : toInstant(end, timeZone) - toInstant(start, timeZone);
  if (length <= 0) fail('calendar_invalid_time');
  if (repeat !== null && repeat !== knownRepeat && !validRepeat(repeat)) fail('calendar_invalid_repeat');
  if (!Array.isArray(guests) || guests.length > GUEST_LIMIT || guests.some((guest) => typeof guest !== 'string' || !EMAIL.test(guest))) fail('calendar_invalid_guests');
  if (reminders !== null && (!Array.isArray(reminders) || reminders.length > REMINDER_LIMIT || reminders.some((reminder) =>
    !['popup', 'email'].includes(reminder?.method) || !Number.isSafeInteger(reminder.minutes) || reminder.minutes < 0 || reminder.minutes > REMINDER_MINUTES))) {
    fail('calendar_invalid_reminders');
  }
  if (!VISIBILITIES.includes(visibility) || (colour !== null && !Object.hasOwn(EVENT_COLOURS, colour))) fail('invalid_body');
  return { title, description: paragraph(value.description, DESCRIPTION_LIMIT), location: line(value.location, LOCATION_LIMIT), allDay, start, end, timeZone,
    repeat, guests: [...new Set(guests.map((guest) => guest.toLowerCase()))], reminders: reminders && reminders.map(({ method, minutes }) => ({ method, minutes })),
    visibility, busy, colour, meet, calendar };
}

export const instants = (draft) => draft.allDay
  ? { start: toInstant(draft.start, draft.timeZone), end: toInstant(addDays(draft.end, 1), draft.timeZone) }
  : { start: toInstant(draft.start, draft.timeZone), end: toInstant(draft.end, draft.timeZone) };

/** Null clears the other kind of time when an event changes between timed and all day. */
export function googleTimes({ allDay, start, end, timeZone }, clear) {
  const time = (value) => allDay ? { date: value, ...(clear && { dateTime: null, timeZone: null }) }
    : { dateTime: value + ':00', timeZone, ...(clear && { date: null }) };
  return { start: time(start), end: time(allDay ? addDays(end, 1) : end) };
}

const fields = {
  title: (draft) => ({ summary: draft.title }), description: (draft) => ({ description: draft.description }), location: (draft) => ({ location: draft.location }),
  visibility: (draft) => ({ visibility: draft.visibility }), busy: (draft) => ({ transparency: draft.busy ? 'opaque' : 'transparent' }),
  colour: (draft) => ({ colorId: draft.colour }),
  reminders: (draft) => ({ reminders: draft.reminders ? { useDefault: false, overrides: draft.reminders } : { useDefault: true } }),
};
export const TIME_KEYS = ['allDay', 'start', 'end', 'timeZone'];
export const changed = (before, after, key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]);

/** Applies only what someone changed to the event as it is now, so a newer change made elsewhere survives. */
export function mergeDraft(base, wanted) {
  if (!base || typeof base !== 'object') fail('invalid_body');
  const keys = DRAFT_KEYS.filter((key) => changed(base, wanted, key));
  if (keys.some((key) => TIME_KEYS.includes(key))) keys.push(...TIME_KEYS);
  return (current) => ({ ...current, ...Object.fromEntries(keys.map((key) => [key, wanted[key]])) });
}

/** Only what changed, so everything else in the event stays as it is. `original` is Google's own copy. */
export function changesFor(before, after, original, requestId) {
  const body = {};
  for (const [key, write] of Object.entries(fields)) if (changed(before, after, key)) Object.assign(body, write(after));
  if (changed(before, after, 'guests')) {
    // Without the full list, sending a new one would drop the guests that Google left out.
    if (original.attendeesOmitted) throw new WorkspaceError(409, 'calendar_guests_hidden');
    const present = new Map((original.attendees ?? []).map((guest) => [String(guest.email).toLowerCase(), guest]));
    body.attendees = [...(original.attendees ?? []).filter((guest) => guest.self || guest.resource),
      ...after.guests.map((email) => present.get(email) ?? { email })];
  }
  if (changed(before, after, 'meet')) body.conferenceData = after.meet ? meeting(requestId) : null;
  return body;
}

const meeting = (requestId) => ({ createRequest: { requestId, conferenceSolutionKey: { type: 'hangoutsMeet' } } });

export function newEvent(draft, id, requestId) {
  return {
    id, ...Object.assign({}, ...Object.values(fields).map((write) => write(draft))), colorId: draft.colour ?? undefined, ...googleTimes(draft),
    ...(draft.guests.length && { attendees: draft.guests.map((email) => ({ email })) }), ...(draft.repeat && { recurrence: ['RRULE:' + draft.repeat] }),
    ...(draft.meet && { conferenceData: meeting(requestId) }),
  };
}

/** Events that take up time. Free, cancelled and declined ones don't. */
export const occupies = (event) => event.busy && !event.declined;

export function overlapping(events, start, end) {
  return events.filter((event) => occupies(event) && !event.allDay && Date.parse(event.startsAt) < end && Date.parse(event.endsAt) > start);
}

/** Gaps of at least `minutes` between busy periods, within the daily hours the member is asking about. */
export function freeSlots(busy, { from, to, minutes, earliest, latest, zone, now }) {
  const slots = [];
  const periods = busy.map(({ start, end }) => [start, end]).sort((a, b) => a[0] - b[0]);
  for (let date = from; date <= to; date = addDays(date, 1)) {
    let cursor = Math.max(toInstant(`${date}T${earliest}`, zone), Math.ceil(now / 900_000) * 900_000);
    const close = latest === '24:00' ? toInstant(addDays(date, 1), zone) : toInstant(`${date}T${latest}`, zone);
    const add = (until) => { if (until - cursor >= minutes * 60_000) slots.push({ start: cursor, end: until }); };
    for (const [start, end] of periods) {
      if (end <= cursor || start >= close) continue;
      add(Math.min(start, close));
      cursor = Math.max(cursor, end);
    }
    add(close);
  }
  return slots;
}
