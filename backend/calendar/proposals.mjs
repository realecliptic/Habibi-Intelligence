import { randomUUID } from 'node:crypto';
import { WorkspaceError } from '../storage.mjs';
import { calendarError } from './connection.mjs';
import { proposalView as view } from './replies.mjs';
import { CalendarApiError } from './google.mjs';
import { calendarPath, changed, changesFor, draftOf, eventPath, googleTimes, instants, mergeDraft, newEvent, overlapping, readEvent, TIME_KEYS, validDraft } from './events.mjs';
import { endBefore, hasCount, hasFixedDates, remainingRepeat, ruleIn, shiftRepeat, withRule } from './repeat.mjs';
import { addDays, addMinutes, daysBetween, localTime } from './time.mjs';

const LIFETIME = 60 * 60_000;
const SCOPES = ['this', 'following', 'all'];
const ID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u;
const fail = (status, code) => { throw new WorkspaceError(status, code); };
const gone = (error) => error instanceof CalendarApiError && [404, 410].includes(error.status);
/** Google accepts IDs made of these letters and digits, so an approved version of a proposal can never add a second event. */
const eventId = (proposal, revision, part = '') => 'hi' + proposal.replaceAll('-', '') + part + 'r' + revision;

/**
 * Changes a member can approve. A proposal is stored here in full, and approving it runs exactly that and nothing a model
 * says afterwards. The AI can create proposals but has no way to approve one.
 */
export function createProposals(db, connections, reader, lessonsBetween) {
  const read = (owner, id) => {
    const row = typeof id === 'string' && ID.test(id) && db.prepare('SELECT * FROM calendar_proposals WHERE owner = ? AND id = ?').get(owner, id);
    if (!row) fail(404, 'calendar_proposal_missing');
    return { ...row, data: JSON.parse(row.data) };
  };

  function save(owner, conversation, kind, status, data) {
    const row = { id: randomUUID(), owner, conversation: conversation ?? null, kind, status, revision: 1, data, created: Date.now(), expires: Date.now() + LIFETIME };
    db.prepare('INSERT INTO calendar_proposals VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(row.id, owner, row.conversation, kind, status, 1, JSON.stringify(data), row.created, row.expires);
    return view(row);
  }

  /** Replaces a proposal the member is still looking at. Someone else's newer version wins. */
  function replace(row, status, data) {
    const next = { ...row, status, data, revision: row.revision + 1, expires: Date.now() + LIFETIME };
    const { changes } = db.prepare('UPDATE calendar_proposals SET status = ?, data = ?, revision = ?, expires = ? WHERE id = ? AND owner = ? AND revision = ? AND status = ?')
      .run(status, JSON.stringify(data), next.revision, next.expires, row.id, row.owner, row.revision, row.status);
    if (!changes) fail(409, 'calendar_proposal_changed');
    return view(next);
  }

  async function entry(owner, id, allowed, writing = true) {
    const entries = await connections.calendars(owner).catch((error) => { throw calendarError(error); });
    const found = entries.find((calendar) => calendar.id === id);
    if (!found?.enabled || (allowed && !allowed(found))) fail(403, 'calendar_not_allowed');
    if (connections.current(owner).level !== 'edit') fail(403, 'calendar_read_only');
    if (writing && !found.writable) fail(403, 'calendar_read_only');
    return found;
  }

  async function conflictsFor(owner, draft, ignore) {
    if (draft.allDay || !draft.busy) return [];
    const { start, end } = instants(draft);
    const entries = (await connections.calendars(owner)).filter((calendar) => calendar.enabled);
    const { events } = await reader.list(owner, entries, { start, end });
    const zone = connections.current(owner).time_zone;
    const lessons = (lessonsBetween(owner, localTime(start, zone).slice(0, 10), localTime(end, zone).slice(0, 10)) ?? [])
      .filter((lesson) => Date.parse(lesson.startsAt) < end && Date.parse(lesson.endsAt) > start);
    return [...overlapping(events, start, end).filter((event) => !ignore || (event.id !== ignore && !event.id.startsWith(ignore + '_'))),
      ...lessons.map((lesson) => ({ title: lesson.subject, startsAt: lesson.startsAt, endsAt: lesson.endsAt, lesson: true }))]
      .slice(0, 5).map(({ title, startsAt, endsAt, lesson }) => ({ title, startsAt, endsAt, ...(lesson && { lesson }) }));
  }

  /** Reads the event again and works out what the member would be changing. */
  async function target(owner, { calendar, id }, wanted, allowed) {
    const from = await entry(owner, calendar, allowed);
    const original = await reader.original(owner, calendar, id);
    if (original.status === 'cancelled') fail(404, 'calendar_event_missing');
    const recurring = Boolean(original.recurringEventId || original.recurrence?.length);
    const scope = recurring && SCOPES.includes(wanted) ? wanted : 'this';
    const seriesId = original.recurringEventId ?? (original.recurrence?.length ? original.id : null);
    const series = scope !== 'this' && original.recurringEventId ? await reader.original(owner, calendar, seriesId) : original;
    const event = readEvent(original, from, 'edit');
    if (!event) fail(404, 'calendar_event_missing');
    const before = { ...draftOf(event), repeat: ruleIn(series.recurrence) };
    return { from, event, series, before, scope, recurring, seriesId };
  }

  const shared = ({ from, event, series, before, scope, recurring, seriesId }, notify) => ({
    calendar: from.id, eventId: event.id, seriesId, etag: series.etag, scope, recurring, before, calendarName: from.name, hex: event.hex,
    notify: notify ?? before.guests.length > 0, guestCopy: event.organizer !== null,
  });

  async function prepareUpdate(owner, reference, scope, change, notify, allowed) {
    const found = await target(owner, reference, scope, allowed);
    if (!found.event.editable) fail(403, 'calendar_event_locked');
    const after = validDraft(change(found.before, found), found.before.repeat);
    if (JSON.stringify(after) === JSON.stringify(found.before)) fail(400, 'calendar_nothing_to_change');
    if (found.scope === 'this' && found.event.recurring && changed(found.before, after, 'repeat')) fail(409, 'calendar_series_scope');
    if (found.scope !== 'this') {
      if (!found.before.repeat || (hasFixedDates(found.series.recurrence) && (found.scope === 'following' || TIME_KEYS.some((key) => changed(found.before, after, key))))) {
        fail(409, 'calendar_series_complex');
      }
      if (!after.repeat && found.scope === 'following') fail(409, 'calendar_series_scope');
      if (after.repeat === found.before.repeat) shiftRepeat(after.repeat, daysBetween(found.before.start.slice(0, 10), after.start.slice(0, 10)));
    }
    let place = found.from;
    if (after.calendar !== found.from.id) {
      place = await entry(owner, after.calendar, allowed);
      if (found.scope === 'following' || (found.scope === 'this' && found.event.recurring)) fail(409, 'calendar_series_move');
      if (found.event.organizer !== null) fail(403, 'calendar_event_locked');
    }
    return { ...shared(found, notify ?? (found.before.guests.length > 0 || after.guests.length > 0)), after, calendarName: place.name,
      hex: after.calendar === found.from.id && !changed(found.before, after, 'colour') ? found.event.hex : place.hex,
      conflicts: TIME_KEYS.some((key) => changed(found.before, after, key)) ? await conflictsFor(owner, after, found.seriesId ?? found.event.id) : [] };
  }

  async function prepareDelete(owner, reference, scope, notify, allowed) {
    const found = await target(owner, reference, scope, allowed);
    if (!found.event.removable) fail(403, 'calendar_event_locked');
    if (found.scope === 'following' && (!found.before.repeat || hasFixedDates(found.series.recurrence))) fail(409, 'calendar_series_complex');
    return { ...shared(found, notify), after: null, conflicts: [] };
  }

  async function prepareCreate(owner, draft, notify, allowed) {
    const after = validDraft(draft);
    const place = await entry(owner, after.calendar, allowed);
    return { scope: 'this', recurring: false, before: null, after, calendarName: place.name, hex: place.hex, notify: notify ?? after.guests.length > 0,
      conflicts: await conflictsFor(owner, after) };
  }

  /** Google's copy of the event, or undefined when it has been deleted. */
  async function lookup(owner, calendar, id) {
    try {
      const { data } = await connections.call(owner, 'GET', eventPath(calendar, id));
      return data.status === 'cancelled' ? undefined : data;
    } catch (error) {
      if (gone(error)) return;
      throw error;
    }
  }

  async function write(owner, method, path, { body, etag, notify, meet, query }) {
    const { data } = await connections.call(owner, method, path, { body, etag,
      query: { ...query, sendUpdates: notify ? 'all' : 'none', ...(meet && { conferenceDataVersion: 1 }) } });
    return data;
  }

  async function insert(owner, calendar, body, notify) {
    try {
      return await write(owner, 'POST', calendarPath(calendar) + '/events', { body, notify, meet: Boolean(body.conferenceData) });
    } catch (error) {
      // This proposal's event is already there.
      if (error instanceof CalendarApiError && error.status === 409) {
        const existing = await lookup(owner, calendar, body.id);
        if (existing) return existing;
      }
      throw error;
    }
  }

  async function takeBack(owner, calendar, id, notify) {
    try { await write(owner, 'DELETE', eventPath(calendar, id), { notify }); } catch (error) {
      if (!gone(error)) throw new CalendarApiError(503, 'not_taken_back');
    }
  }

  async function firstOfSeries(owner, data, series, instance) {
    const start = instance.originalStartTime ?? instance.start;
    const instant = start.date ? Date.parse(start.date + 'T00:00:00Z') : Date.parse(start.dateTime);
    const first = series.start.date ? Date.parse(series.start.date + 'T00:00:00Z') : Date.parse(series.start.dateTime);
    if (instant <= first) return { first: true };
    let passed = 0;
    if (hasCount(ruleIn(series.recurrence))) {
      const { data: page } = await connections.call(owner, 'GET', eventPath(data.calendar, data.seriesId) + '/instances',
        { query: { timeMax: new Date(instant).toISOString(), showDeleted: true, maxResults: 1000, fields: 'items(id)' } });
      passed = page.items?.length ?? 0;
    }
    return { first: false, instant, passed };
  }

  /** The series as it should be when an instance's new date and time apply to all of it. */
  function wholeSeries(data, series) {
    const { before, after } = data;
    const body = changesFor(before, after, series, data.requestId);
    const moved = TIME_KEYS.some((key) => changed(before, after, key));
    const days = daysBetween(before.start.slice(0, 10), after.start.slice(0, 10));
    if (moved) {
      const zone = series.start.timeZone ?? before.timeZone;
      const firstDate = addDays(series.start.date ?? localTime(Date.parse(series.start.dateTime), zone).slice(0, 10), days);
      const start = after.allDay ? firstDate : firstDate + after.start.slice(10);
      const { start: from, end: to } = instants(after);
      Object.assign(body, googleTimes({ ...after, start, end: after.allDay ? addDays(start, daysBetween(after.start, after.end))
        : addMinutes(start, (to - from) / 60_000, after.timeZone) }, true));
    }
    const repeat = changed(before, after, 'repeat') ? after.repeat : shiftRepeat(before.repeat, days);
    if (repeat !== before.repeat) body.recurrence = withRule(series.recurrence, repeat);
    return body;
  }

  /** Runs an approved change. Each path checks the event again and only then sends one conditional request at a time. */
  async function execute(owner, id, kind, data, sent) {
    const { calendar, scope, before, after, notify } = data;
    if (kind === 'create') {
      sent();
      return insert(owner, after.calendar, newEvent(after, eventId(id, data.revision), id), notify);
    }
    const whole = scope !== 'this';
    const targetId = whole ? data.seriesId : data.eventId;
    const current = await lookup(owner, calendar, targetId);
    if (!current) throw new WorkspaceError(404, 'calendar_event_missing');
    if (current.etag !== data.etag) throw new WorkspaceError(409, 'calendar_event_changed');
    const path = eventPath(calendar, targetId);
    const change = { ...data, requestId: `${id}-${data.revision}` };

    let split;
    if (scope === 'following') {
      const instance = await lookup(owner, calendar, data.eventId);
      if (!instance) throw new WorkspaceError(404, 'calendar_event_missing');
      split = await firstOfSeries(owner, data, current, instance);
    }
    if (kind === 'delete') {
      sent();
      if (split && !split.first) {
        const recurrence = withRule(current.recurrence, endBefore(before.repeat, split.instant, before.allDay));
        await write(owner, 'PATCH', path, { body: { recurrence }, etag: current.etag, notify });
      } else await write(owner, 'DELETE', path, { etag: current.etag, notify });
      return;
    }
    if (split && !split.first) {
      const days = daysBetween(before.start.slice(0, 10), after.start.slice(0, 10));
      const repeat = changed(before, after, 'repeat') ? after.repeat : remainingRepeat(shiftRepeat(before.repeat, days), split.passed);
      const later = newEvent({ ...after, repeat }, eventId(id, data.revision, 'f'), id);
      if (!after.reminders) later.reminders = current.reminders;
      sent();
      const created = await insert(owner, calendar, later, notify);
      try {
        const recurrence = withRule(current.recurrence, endBefore(before.repeat, split.instant, before.allDay));
        await write(owner, 'PATCH', path, { body: { recurrence }, etag: current.etag, notify });
      } catch (error) {
        // An unclear answer may still have worked, so only a clear refusal takes the new series back.
        if (error instanceof CalendarApiError && error.status < 500) await takeBack(owner, calendar, created.id, notify);
        throw error;
      }
      return created;
    }
    let body;
    if (whole) body = wholeSeries(change, current);
    else {
      body = changesFor(before, after, current, change.requestId);
      if (TIME_KEYS.some((key) => changed(before, after, key))) Object.assign(body, googleTimes(after, true));
      if (changed(before, after, 'repeat')) body.recurrence = after.repeat ? ['RRULE:' + after.repeat] : [];
    }
    sent();
    let place = calendar;
    let etag = current.etag;
    if (after.calendar !== calendar) {
      const moved = await write(owner, 'POST', path + '/move', { query: { destination: after.calendar }, notify });
      place = after.calendar;
      etag = moved.etag;
      if (!Object.keys(body).length) return moved;
      try {
        return await write(owner, 'PATCH', eventPath(place, targetId), { body, etag, notify, meet: 'conferenceData' in body });
      } catch (error) {
        if (error instanceof CalendarApiError && error.status < 500) throw new WorkspaceError(409, 'calendar_partly_changed');
        throw error;
      }
    }
    return write(owner, 'PATCH', path, { body, etag, notify, meet: 'conferenceData' in body });
  }

  /** Looks up what happened to a change whose answer never arrived. Undefined means Google doesn't have it. */
  async function outcome(owner, { id, kind, data, revision }) {
    if (kind === 'create') return lookup(owner, data.after.calendar, eventId(id, revision));
    const current = await lookup(owner, data.after?.calendar ?? data.calendar, data.scope === 'this' ? data.eventId : data.seriesId);
    if (kind === 'delete' && data.scope !== 'following') return !current;
    if (data.scope === 'following') {
      const shortened = current && ruleIn(current.recurrence) !== data.before.repeat;
      if (kind === 'delete') return shortened;
      const later = eventId(id, revision, 'f');
      if (shortened) return lookup(owner, data.calendar, later);
      if (await lookup(owner, data.calendar, later)) await takeBack(owner, data.calendar, later, data.notify);
      return;
    }
    return current && current.etag !== data.etag ? current : undefined;
  }

  async function finish(owner, row, status, data) {
    db.prepare("UPDATE calendar_proposals SET status = ?, data = ? WHERE id = ? AND owner = ? AND status IN ('executing', 'unknown')")
      .run(status, JSON.stringify(data), row.id, owner);
    return view(read(owner, row.id));
  }

  async function done(owner, row, result) {
    const { data } = row;
    reader.forget(owner);
    const place = (await connections.calendars(owner).catch(() => [])).find(({ id }) => id === (data.after?.calendar ?? data.calendar));
    const event = result?.id && place ? readEvent(result, place, connections.current(owner).level) : undefined;
    console.log(JSON.stringify({ event: 'calendar_change', kind: row.kind, outcome: 'done' }));
    return finish(owner, row, 'done', { ...data, error: undefined, ...(event && { event }) });
  }

  return {
    get: (owner, id) => view(read(owner, id)),
    async create(owner, { draft, notify, conversation }, allowed) {
      return save(owner, conversation, 'create', 'pending', await prepareCreate(owner, draft, notify, allowed));
    },
    async update(owner, { reference, scope, change, notify, conversation }, allowed) {
      return save(owner, conversation, 'update', 'pending', await prepareUpdate(owner, reference, scope, change, notify, allowed));
    },
    async remove(owner, { reference, scope, notify, conversation }, allowed) {
      return save(owner, conversation, 'delete', 'pending', await prepareDelete(owner, reference, scope, notify, allowed));
    },
    /** Several events could be meant, so the member picks one before there is anything to approve. */
    choose(owner, kind, { options, scope, changes, notify, conversation }) {
      return save(owner, conversation, kind, 'choose', { scope, options, changes, notify, before: null, after: null, calendarName: '', hex: options[0].hex });
    },
    async pick(owner, id, revision, index, applyChanges) {
      const row = read(owner, id);
      const option = row.data.options?.[index];
      if (row.status !== 'choose' || row.revision !== revision || !option) fail(409, 'calendar_proposal_changed');
      const reference = { calendar: option.calendar, id: option.id };
      const data = row.kind === 'delete' ? await prepareDelete(owner, reference, row.data.scope, row.data.notify)
        : await prepareUpdate(owner, reference, row.data.scope, applyChanges(row.data.changes), row.data.notify);
      return replace(row, 'pending', data);
    },

    /** The member's own edits on the card, and preparing an expired or outdated proposal again. */
    async edit(owner, id, { revision, draft, scope, notify }) {
      const row = read(owner, id);
      const again = row.status === 'failed' && !['calendar_partly_changed'].includes(row.data.error);
      if (row.revision !== revision || (row.status !== 'pending' && !again)) fail(409, 'calendar_proposal_changed');
      if (notify !== undefined && typeof notify !== 'boolean') fail(400, 'invalid_body');
      if (scope !== undefined && !SCOPES.includes(scope)) fail(400, 'invalid_body');
      const { data } = row;
      const emails = notify ?? data.notify;
      if (row.kind === 'create') return replace(row, 'pending', await prepareCreate(owner, draft ?? data.after, emails));
      const reference = { calendar: data.calendar, id: data.eventId };
      if (row.kind === 'delete') return replace(row, 'pending', await prepareDelete(owner, reference, scope ?? data.scope, emails));
      const change = mergeDraft(data.before, draft ? validDraft(draft, data.before.repeat) : data.after);
      return replace(row, 'pending', await prepareUpdate(owner, reference, scope ?? data.scope, change, emails));
    },

    cancel(owner, id) {
      const row = read(owner, id);
      const { changes } = db.prepare("UPDATE calendar_proposals SET status = 'cancelled', revision = revision + 1 WHERE id = ? AND owner = ? AND status IN ('choose', 'pending', 'failed')")
        .run(row.id, owner);
      if (!changes && row.status !== 'cancelled') fail(409, 'calendar_proposal_changed');
      return view(read(owner, id));
    },

    async confirm(owner, id, { revision, bulk }) {
      const row = read(owner, id);
      // Pressing twice, or on two devices, runs the change once.
      if (['executing', 'done', 'unknown'].includes(row.status) && row.revision === revision) return view(row);
      if (row.status !== 'pending' || row.revision !== revision) fail(409, 'calendar_proposal_changed');
      if (row.expires < Date.now()) fail(409, 'calendar_proposal_expired');
      const { data, kind } = row;
      if (data.scope !== 'this' && bulk !== true) fail(409, 'calendar_series_confirmation');
      // The permission, the calendars and the event may have changed since the preview.
      await entry(owner, data.after?.calendar ?? data.calendar);
      if (data.calendar && data.after && data.after.calendar !== data.calendar) await entry(owner, data.calendar);
      const claimed = db.prepare("UPDATE calendar_proposals SET status = 'executing' WHERE id = ? AND owner = ? AND status = 'pending' AND revision = ? AND expires >= ?")
        .run(row.id, owner, revision, Date.now()).changes;
      if (!claimed) return view(read(owner, id));
      let sent = false;
      try {
        return await done(owner, row, await execute(owner, row.id, kind, { ...data, revision }, () => { sent = true; }));
      } catch (error) {
        const unclear = sent && !(error instanceof WorkspaceError) && !(error instanceof CalendarApiError && error.status < 500);
        const known = calendarError(error);
        const code = known instanceof WorkspaceError ? known.message : 'calendar_unavailable';
        console.warn(JSON.stringify({ event: 'calendar_change', kind, outcome: unclear ? 'unknown' : 'failed', code }));
        reader.forget(owner);
        if (unclear) return finish(owner, row, 'unknown', data);
        // Nothing was changed. A passing problem leaves the card ready to try again.
        if (['calendar_unavailable', 'calendar_busy', 'calendar_reconnect'].includes(code)) {
          db.prepare("UPDATE calendar_proposals SET status = 'pending' WHERE id = ? AND owner = ? AND status = 'executing'").run(row.id, owner);
          throw known instanceof WorkspaceError ? known : new WorkspaceError(409, code);
        }
        return finish(owner, row, 'failed', { ...data, error: code });
      }
    },

    /** Finds out whether a change with no clear answer was made. */
    async check(owner, id) {
      const row = read(owner, id);
      if (row.status !== 'unknown') return view(row);
      try {
        const result = await outcome(owner, row);
        if (result) return await done(owner, row, result);
      } catch (error) { throw calendarError(error); }
      return finish(owner, row, 'failed', { ...row.data, error: 'calendar_not_changed' });
    },

    /** After a restart nobody knows how far a change got, so the member is asked to check. */
    recover() {
      db.prepare("UPDATE calendar_proposals SET status = 'unknown' WHERE status = 'executing'").run();
    },
  };
}

/** Previews belong to a reply. Those shown on their own are cleared after a day. */
export function pruneCalendar(db) {
  db.prepare('DELETE FROM calendar_proposals WHERE conversation IS NULL AND created < ?').run(Date.now() - 24 * LIFETIME);
  db.prepare('DELETE FROM calendar_oauth WHERE expires < ?').run(Date.now());
}
