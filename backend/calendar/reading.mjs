import { WorkspaceError } from '../storage.mjs';
import { calendarError } from './connection.mjs';
import { CalendarApiError } from './google.mjs';
import { calendarPath, eventPath, readEvent } from './events.mjs';

const FRESH = 30_000;
const KEEP = 10 * 60_000;
const MAX_CACHED = 300;
const PAGE = 250;
const MAX_PAGES = 4;
const FIELDS = 'etag,nextPageToken,items(id,etag,status,htmlLink,summary,description,location,colorId,organizer,start,end,recurrence,recurringEventId,' +
  'originalStartTime,transparency,visibility,attendees(email,displayName,responseStatus,self,resource),attendeesOmitted,hangoutLink,' +
  'conferenceData(conferenceId),reminders,eventType,guestsCanModify,locked)';

export function createReader(connections) {
  /** Recent answers from Google, in memory only. Each belongs to one account and one connection. */
  const cache = new Map();

  function forget(owner) {
    for (const [key, value] of cache) if (value.owner === owner) cache.delete(key);
  }

  async function page(owner, calendar, query, signal) {
    const { connected_at: connected } = connections.current(owner);
    const key = JSON.stringify([owner, connected, calendar, query]);
    const held = cache.get(key);
    if (held && held.read > Date.now() - FRESH) return held.data;
    const { data, unchanged } = await connections.call(owner, 'GET', calendarPath(calendar) + '/events',
      { query: { ...query, maxResults: PAGE, fields: FIELDS }, known: held?.data.etag, signal });
    const answer = { owner, read: Date.now(), data: unchanged ? held.data : data };
    // Disconnected or changed while this was on its way.
    if (connections.connection(owner)?.connected_at !== connected) throw new WorkspaceError(409, 'calendar_reconnect');
    cache.delete(key);
    cache.set(key, answer);
    for (const [old, value] of cache) if (cache.size > MAX_CACHED || value.read < Date.now() - KEEP) cache.delete(old); else break;
    return answer.data;
  }

  async function events(owner, entry, level, { start, end, search }, signal) {
    const found = [];
    let pageToken;
    for (let count = 0; count < MAX_PAGES; count += 1) {
      const data = await page(owner, entry.id, { singleEvents: true, orderBy: 'startTime', timeMin: new Date(start).toISOString(),
        timeMax: new Date(end).toISOString(), ...(search && { q: search }), ...(pageToken && { pageToken }) }, signal);
      for (const item of data.items ?? []) if (item.status !== 'cancelled') found.push(readEvent(item, entry, level));
      pageToken = data.nextPageToken;
      if (!pageToken) break;
    }
    return { events: found.filter(Boolean), more: Boolean(pageToken) };
  }

  /** One event exactly as Google has it now, never from the cache. */
  async function original(owner, calendar, id, signal) {
    try { return (await connections.call(owner, 'GET', eventPath(calendar, id), { signal })).data; } catch (error) { throw calendarError(error); }
  }

  return {
    forget, original,
    /** Events of several calendars in order. A calendar Google won't show is named, so an answer never looks complete when it isn't. */
    async list(owner, entries, range, signal) {
      const { level } = connections.current(owner);
      const results = await Promise.all(entries.map(async (entry) => {
        try { return await events(owner, entry, level, range, signal); } catch (error) {
          if (error instanceof CalendarApiError && [403, 404].includes(error.status) && !/rateLimit|quota/iu.test(error.reason)) return { events: [], hidden: entry.name };
          throw calendarError(error);
        }
      }));
      return {
        events: results.flatMap((result) => result.events).sort((a, b) => a.startsAt.localeCompare(b.startsAt) || Number(b.allDay) - Number(a.allDay) || a.id.localeCompare(b.id)),
        more: results.some((result) => result.more), hidden: results.flatMap((result) => result.hidden ?? []),
      };
    },
    async event(owner, entry, id, signal) {
      const item = await original(owner, entry.id, id, signal);
      const event = item.status === 'cancelled' ? undefined : readEvent(item, entry, connections.current(owner).level);
      if (!event) throw new WorkspaceError(404, 'calendar_event_missing');
      return event;
    },
  };
}
