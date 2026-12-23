import { SAVE_PROVIDERS, type SaveProvider } from './workspace-contract.ts';

export const CALENDAR_PATH = '/calendar';
/** Google returns here after the consent screen. The Worker forwards the one-time code to the Pi. */
export const CALENDAR_CALLBACK_PATH = '/api/calendar/callback';
export const CALENDAR_RESULTS = ['connected', 'cancelled', 'missing', 'failed'] as const;
export type CalendarResult = typeof CALENDAR_RESULTS[number];

export type CalendarLevel = 'read' | 'edit';
const LIST_SCOPE = 'https://www.googleapis.com/auth/calendar.calendarlist.readonly';
export const CALENDAR_SCOPES: Readonly<Record<CalendarLevel, readonly string[]>> = {
  read: [LIST_SCOPE, 'https://www.googleapis.com/auth/calendar.events.readonly'],
  edit: [LIST_SCOPE, 'https://www.googleapis.com/auth/calendar.events'],
};

export const CALENDAR_PROVIDERS = SAVE_PROVIDERS;
export const TITLE_LIMIT = 300;
export const LOCATION_LIMIT = 500;
export const DESCRIPTION_LIMIT = 8192;
export const GUEST_LIMIT = 50;
/** Google accepts at most five custom reminders, up to four weeks before an event. */
export const REMINDER_LIMIT = 5;
export const REMINDER_MINUTES = 40_320;
export const VISIBILITIES = ['default', 'public', 'private', 'confidential'] as const;

/** Google's own event colours, by its colour ID. */
export const EVENT_COLOURS: Readonly<Record<string, { name: string; hex: string }>> = {
  11: { name: 'Tomato', hex: '#d50000' }, 4: { name: 'Flamingo', hex: '#e67c73' }, 6: { name: 'Tangerine', hex: '#f4511e' },
  5: { name: 'Banana', hex: '#f6bf26' }, 2: { name: 'Sage', hex: '#33b679' }, 10: { name: 'Basil', hex: '#0b8043' },
  7: { name: 'Peacock', hex: '#039be5' }, 9: { name: 'Blueberry', hex: '#3f51b5' }, 1: { name: 'Lavender', hex: '#7986cb' },
  3: { name: 'Grape', hex: '#8e24aa' }, 8: { name: 'Graphite', hex: '#616161' },
};

export type CalendarReminder = { method: 'popup' | 'email'; minutes: number };

/** The details a member can review and change. Times are local to `timeZone`, and an all-day event includes its last day. */
export interface EventDraft {
  title: string;
  description: string;
  location: string;
  allDay: boolean;
  start: string;
  end: string;
  timeZone: string;
  /** An RRULE without its name, for example FREQ=WEEKLY;BYDAY=MO. */
  repeat: string | null;
  guests: string[];
  /** Null uses the calendar's own reminders. */
  reminders: CalendarReminder[] | null;
  visibility: typeof VISIBILITIES[number];
  busy: boolean;
  colour: string | null;
  meet: boolean;
  calendar: string;
}

export interface CalendarEvent extends EventDraft {
  id: string;
  calendarName: string;
  /** The event's own colour or its calendar's. */
  hex: string;
  startsAt: string;
  endsAt: string;
  link: string | null;
  meetLink: string | null;
  recurring: boolean;
  tentative: boolean;
  declined: boolean;
  organizer: string | null;
  attendees: { email: string; name: string | null; response: 'needsAction' | 'declined' | 'tentative' | 'accepted'; self: boolean }[];
  /** Whether this app can change it: a writable calendar, an ordinary event and the right to edit it. */
  editable: boolean;
  removable: boolean;
}

export type SeriesScope = 'this' | 'following' | 'all';
export type ProposalKind = 'create' | 'update' | 'delete';
export type ProposalStatus = 'choose' | 'pending' | 'executing' | 'done' | 'failed' | 'unknown' | 'cancelled' | 'expired';
export type CalendarConflict = { title: string; startsAt: string; endsAt: string; lesson?: boolean };

export interface CalendarProposal {
  id: string;
  kind: ProposalKind;
  status: ProposalStatus;
  revision: number;
  expires: number;
  scope: SeriesScope;
  recurring: boolean;
  before: EventDraft | null;
  after: EventDraft | null;
  /** The calendar's name and colour for the event as it will be. */
  calendarName: string;
  hex: string;
  conflicts: CalendarConflict[];
  notify: boolean;
  /** The event belongs to someone else, so a deletion only removes this member's copy. */
  guestCopy: boolean;
  /** The event that would change. */
  target?: string;
  options?: CalendarEvent[];
  /** Set once Google has confirmed the change. */
  event?: CalendarEvent;
  error?: string;
}

export type CalendarItem = { type: 'event'; event: CalendarEvent } | { type: 'proposal'; proposal: CalendarProposal };
export interface CalendarReply { items: CalendarItem[] }

export interface CalendarEntry {
  id: string;
  name: string;
  hex: string;
  primary: boolean;
  /** Not the member's own calendar. */
  shared: boolean;
  writable: boolean;
  /** Only free or busy times are visible. */
  limited: boolean;
  enabled: boolean;
  ai: boolean;
}

export interface CalendarConnection {
  status: 'disconnected' | 'connected' | 'reconnect';
  level?: CalendarLevel;
  email?: string;
  timeZone?: string;
  lastSync?: string | null;
  /** Why the calendars could not be loaded just now. */
  problem?: string;
  calendars?: CalendarEntry[];
  defaultCalendar?: string;
  providers?: SaveProvider[];
}

export interface CalendarAgenda {
  timeZone: string;
  date: string;
  /** Today from now on, then the next seven days. */
  events: (CalendarEvent & { overlaps: CalendarConflict[] })[];
}
