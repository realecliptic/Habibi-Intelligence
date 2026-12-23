import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { CalendarDays, Check, CircleAlert, ExternalLink, MapPin, Pencil, RefreshCw, Trash2, Users } from '../icons';
import {
  CALENDAR_PATH, DESCRIPTION_LIMIT, EVENT_COLOURS, LOCATION_LIMIT, TITLE_LIMIT, type CalendarConnection, type CalendarEntry, type CalendarEvent,
  type CalendarItem, type CalendarProposal, type EventDraft, type SeriesScope,
} from '../calendar-contract';
import { WorkspaceRequestError, workspaceRequest } from '../useWorkspace';
import { deviceZone, draftOf, FREQUENCIES, unwall, useCalendarText, wall } from './calendar-text';
import './calendar.css';

const reason = (error: unknown) => new WorkspaceRequestError(error instanceof WorkspaceRequestError ? error.code : 'calendar_unavailable').message;
/** What happened to a card since its chat was loaded, so leaving the chat and coming back doesn't show an old state. */
const latest = new Map<string, CalendarProposal>();
const added = new Map<string, string[]>();
const scopes: Record<SeriesScope, string> = { this: 'This event', following: 'This and following events', all: 'All events' };

export function GoogleCalendarMark({ size = 20 }: { size?: number }) {
  return <img className="calendar-mark" src="/providers/google-calendar.svg" alt="" width={size} height={size} />;
}

export function CalendarItems({ items, message, conversation }: { items: CalendarItem[]; message?: string; conversation?: string }) {
  const [, redraw] = useState(0);
  const remember = (proposal: CalendarProposal) => { latest.set(proposal.id, proposal); redraw((value) => value + 1); };
  const saved = items.flatMap((item) => item.type === 'proposal' ? [item.proposal] : []);
  const extra = (message && added.get(message) || []).filter((id) => !saved.some((proposal) => proposal.id === id)).map((id) => latest.get(id)!);
  const proposals = [...saved, ...extra].map((proposal) => latest.get(proposal.id) ?? proposal);
  const settled = new Set(proposals.filter(({ status }) => status === 'done').map(({ target }) => target));

  async function start(event: CalendarEvent, kind: 'update' | 'delete', draft?: EventDraft) {
    const { proposal } = await workspaceRequest<{ proposal: CalendarProposal }>(CALENDAR_PATH + '/proposals', 'POST', {
      kind, calendar: event.calendar, event: event.id, ...(conversation && { conversation, message }), ...(draft && { base: draftOf(event), draft }),
    });
    if (message) added.set(message, [...added.get(message) ?? [], proposal.id]);
    remember(proposal);
  }

  return <div className="calendar-items">
    {proposals.map((proposal) => <ProposalCard key={proposal.id} proposal={proposal} onChange={remember} onStart={start} />)}
    {items.map((item) => item.type === 'event' && !settled.has(item.event.id) &&
      <EventCard key={item.event.calendar + item.event.id} event={item.event} onStart={start} />)}
  </div>;
}

type Start = (event: CalendarEvent, kind: 'update' | 'delete', draft?: EventDraft) => Promise<void>;

function Heading({ children, tone }: { children: ReactNode; tone?: 'danger' | 'done' }) {
  return <p className="calendar-heading" data-tone={tone}><GoogleCalendarMark size={18} />{children}</p>;
}

function Summary({ draft, hex, calendarName, struck }: { draft: EventDraft; hex: string; calendarName: string; struck?: boolean }) {
  const text = useCalendarText();
  const { t } = text;
  return <div className="calendar-summary" style={{ '--event': hex } as React.CSSProperties}>
    <h4 data-struck={struck || undefined}>{text.title(draft)}</h4>
    <p className="calendar-when">{text.when(draft)}<small>{draft.allDay ? t('All day') : text.length(draft)}{!draft.allDay && draft.timeZone !== deviceZone() && ` · ${draft.timeZone.replaceAll('_', ' ')}`}</small></p>
    <ul>
      {draft.location && <li><MapPin size={15} aria-hidden="true" /><span>{draft.location}</span></li>}
      {draft.repeat && <li><RefreshCw size={15} aria-hidden="true" /><span>{text.repeat(draft.repeat)}</span></li>}
      <li><CalendarDays size={15} aria-hidden="true" /><span>{calendarName}</span></li>
    </ul>
  </div>;
}

export function EventCard({ event, onStart, heading }: { event: CalendarEvent; onStart: Start; heading?: ReactNode }) {
  const text = useCalendarText();
  const { t } = text;
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function remove() {
    setBusy(true);
    setError('');
    try { await onStart(event, 'delete'); } catch (failure) { setError(reason(failure)); } finally { setBusy(false); }
  }

  return <section className="calendar-card" aria-label={`Google Calendar: ${text.title(event)}`}>
    {heading ?? <Heading>Google Calendar</Heading>}
    {editing ? <EventForm draft={event} recurring={event.recurring} scope="this" submitLabel={t('Preview changes')} onCancel={() => setEditing(false)}
      onSubmit={async (draft) => { await onStart(event, 'update', draft); setEditing(false); }} /> : <>
      <Summary draft={event} hex={event.hex} calendarName={event.calendarName} />
      <dl className="calendar-facts">
        {event.recurring && !event.repeat && <div><dt>{t('Repeats')}</dt><dd><Check size={13} aria-hidden="true" /></dd></div>}
        {event.attendees.length > 0 && <div><dt><Users size={14} aria-hidden="true" />{t('Guests')}</dt>
          <dd>{event.attendees.slice(0, 6).map((guest) => guest.name ?? guest.email).join(', ')}{event.attendees.length > 6 && ` +${event.attendees.length - 6}`}</dd></div>}
        {event.reminders && <div><dt>{t('Reminders')}</dt><dd>{text.reminders(event.reminders)}</dd></div>}
        {event.description && <div className="is-long"><dt>{t('Description')}</dt><dd>{event.description}</dd></div>}
      </dl>
      <div className="calendar-actions">
        {event.meetLink && <a className="calendar-button is-primary" href={event.meetLink} target="_blank" rel="noopener noreferrer">{t('Join meeting')}</a>}
        {event.link && <a className="calendar-button" href={event.link} target="_blank" rel="noopener noreferrer"><ExternalLink size={14} aria-hidden="true" />{t('Open in Google Calendar')}</a>}
        {event.editable && <button type="button" className="calendar-button" disabled={busy} onClick={() => { setError(''); setEditing(true); }}><Pencil size={14} aria-hidden="true" />{t('Edit')}</button>}
        {event.removable && <button type="button" className="calendar-button is-danger" disabled={busy} onClick={() => void remove()}><Trash2 size={14} aria-hidden="true" />{t('Delete')}</button>}
      </div>
    </>}
    {error && <p className="calendar-alert" role="alert"><CircleAlert size={15} aria-hidden="true" />{t(error)}</p>}
  </section>;
}

function changesOf({ before, after, calendarName }: CalendarProposal, text: ReturnType<typeof useCalendarText>): [string, string, string][] {
  if (!before || !after) return [];
  const { t } = text;
  const rows: [string, unknown, (draft: EventDraft) => string][] = [
    ['Title', 'title', (draft) => text.title(draft)], ['Time', ['start', 'end', 'allDay', 'timeZone'], (draft) => text.when(draft) + (before.timeZone !== after.timeZone ? ` (${draft.timeZone})` : '')],
    ['Location', 'location', (draft) => draft.location], ['Description', 'description', (draft) => draft.description], ['Repeats', 'repeat', (draft) => text.repeat(draft.repeat)],
    ['Guests', 'guests', (draft) => draft.guests.join(', ')], ['Reminders', 'reminders', (draft) => text.reminders(draft.reminders)],
    ['Colour', 'colour', (draft) => draft.colour ? EVENT_COLOURS[draft.colour].name : t('Default')], ['Visibility', 'visibility', (draft) => text.visibility(draft.visibility)],
    ['Show as', 'busy', (draft) => t(draft.busy ? 'Busy' : 'Free')], ['Google Meet', 'meet', (draft) => draft.meet ? '✓' : ''],
  ];
  const listed = rows.filter(([, keys]) => [keys].flat().some((key) => JSON.stringify(before[key as keyof EventDraft]) !== JSON.stringify(after[key as keyof EventDraft])))
    .map(([label, , show]): [string, string, string] => [t(label), show(before) || '–', show(after) || '–']);
  if (before.calendar !== after.calendar) listed.push([t('Calendar'), '', calendarName]);
  return listed;
}

const headings = { create: 'New event', update: 'Change event', delete: 'Delete event' };
const approvals = { create: 'Create event', update: 'Save changes', delete: 'Delete event' };
const results = { create: 'Event created', update: 'Event changed', delete: 'Event deleted' };

export function ProposalCard({ proposal, onChange, onStart }: { proposal: CalendarProposal; onChange: (proposal: CalendarProposal) => void; onStart: Start }) {
  const text = useCalendarText();
  const { t } = text;
  const card = useRef<HTMLElement>(null);
  const acted = useRef(false);
  const [editing, setEditing] = useState(false);
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [now, setNow] = useState(() => Date.now());
  const { kind, status, scope, after, before, revision } = proposal;
  const draft = after ?? before;
  const waiting = status === 'pending' && proposal.expires > now;
  useEffect(() => {
    if (status !== 'pending' || proposal.expires <= now) return;
    const timer = window.setTimeout(() => setNow(Date.now()), Math.min(proposal.expires - now + 500, 2_000_000_000));
    return () => window.clearTimeout(timer);
  }, [status, proposal.expires, now]);
  useEffect(() => {
    // The pressed button is gone, so the focus stays with the card that says what happened.
    if (acted.current) card.current?.focus({ preventScroll: true });
    acted.current = false;
  }, [status, revision]);

  async function send(step: string, body: object = {}) {
    if (busy) return;
    setBusy(step);
    setError('');
    try {
      const result = await workspaceRequest<{ proposal: CalendarProposal }>(`${CALENDAR_PATH}/proposals/${proposal.id}/${step}`, 'POST', { revision, ...body });
      acted.current = step !== 'edit';
      setSure(false);
      onChange(result.proposal);
    } catch (failure) {
      if (step === 'edit' && 'draft' in body) throw failure;
      // A lost connection says nothing about whether Google received the change. The same approval can safely be sent again.
      setError(reason(failure));
    } finally { setBusy(''); }
  }

  if (status === 'done' && proposal.event && kind !== 'delete') return <EventCard event={proposal.event} onStart={onStart}
    heading={<div ref={(node) => { if (node && acted.current) { acted.current = false; node.focus({ preventScroll: true }); } }} tabIndex={-1} role="status"><Heading tone="done"><Check size={15} aria-hidden="true" />{t(results[kind])}</Heading></div>} />;

  const outcome = status === 'done' ? t(results[kind]) : status === 'cancelled' ? t('Cancelled') : status === 'executing' || busy === 'confirm' ? t('Sending to Google Calendar…') : '';
  const problem = status === 'unknown' ? 'Google’s answer never arrived. Check whether the change was made.' : status === 'failed' ? new WorkspaceRequestError(proposal.error ?? '').message
    : !waiting && (status === 'expired' || status === 'pending') ? new WorkspaceRequestError('calendar_proposal_expired').message : '';
  const guests = Boolean(before?.guests.length || after?.guests.length);

  return <section className="calendar-card is-proposal" data-kind={kind} data-status={status} aria-label={t(headings[kind])} ref={card} tabIndex={-1}>
    <Heading tone={status === 'done' ? 'done' : kind === 'delete' && waiting ? 'danger' : undefined}>{status === 'done' && <Check size={15} aria-hidden="true" />}{outcome || t(headings[kind])}</Heading>
    <span className="visually-hidden" role="status">{outcome}</span>
    {status === 'choose' ? <>
      <p className="calendar-note">{t('Which event do you mean?')}</p>
      <ul className="calendar-options">{proposal.options?.map((option, index) => <li key={option.calendar + option.id}>
        <button type="button" disabled={Boolean(busy)} onClick={() => void send('pick', { index })} style={{ '--event': option.hex } as React.CSSProperties}>
          <strong>{text.title(option)}</strong><small>{text.when(option)} · {option.calendarName}</small></button></li>)}</ul>
      <div className="calendar-actions"><button type="button" className="calendar-button" disabled={Boolean(busy)} onClick={() => void send('cancel')}>{t('Cancel')}</button></div>
    </> : editing && draft ? <EventForm draft={draft} recurring={proposal.recurring} scope={scope} submitLabel={t('Update preview')} onCancel={() => setEditing(false)}
      onSubmit={async (value) => { await send('edit', { draft: value }); setEditing(false); }} /> : draft && <>
      <Summary draft={draft} hex={proposal.hex} calendarName={proposal.calendarName} struck={kind === 'delete'} />
      {kind === 'update' && status !== 'done' && <table className="calendar-changes">
        <thead className="visually-hidden"><tr><th />{['Before', 'After'].map((label) => <th key={label} scope="col">{t(label)}</th>)}</tr></thead>
        <tbody>{changesOf(proposal, text).map(([label, old, next]) => <tr key={label}><th scope="row">{label}</th><td>{old && <del>{old}</del>}</td><td><ins>{next}</ins></td></tr>)}</tbody>
      </table>}
      {kind === 'create' && <dl className="calendar-facts">
        {draft.guests.length > 0 && <div><dt>{t('Guests')}</dt><dd>{draft.guests.join(', ')}</dd></div>}
        {draft.reminders && <div><dt>{t('Reminders')}</dt><dd>{text.reminders(draft.reminders)}</dd></div>}
        {draft.visibility !== 'default' && <div><dt>{t('Visibility')}</dt><dd>{text.visibility(draft.visibility)}</dd></div>}
        {!draft.allDay && !draft.busy && <div><dt>{t('Show as')}</dt><dd>{t('Free')}</dd></div>}
        {draft.meet && <div><dt>Google Meet</dt><dd><Check size={13} aria-label={t('Google Meet link')} /></dd></div>}
        {draft.description && <div className="is-long"><dt>{t('Description')}</dt><dd>{draft.description}</dd></div>}
      </dl>}
      {waiting && proposal.conflicts.length > 0 && <div className="calendar-conflicts"><strong>{t('Overlaps with')}</strong>
        <ul>{proposal.conflicts.map((conflict) => <li key={conflict.startsAt + conflict.title}>{text.title(conflict)} · {text.time(conflict.startsAt, deviceZone())}–{text.time(conflict.endsAt, deviceZone())}{conflict.lesson && ` (${t('School lesson')})`}</li>)}</ul></div>}
      {waiting && proposal.recurring && <label className="calendar-field"><span>{t('Apply to')}</span>
        <select value={scope} disabled={Boolean(busy)} onChange={(event) => void send('edit', { scope: event.currentTarget.value })}>
          {(Object.keys(scopes) as SeriesScope[]).map((value) => <option key={value} value={value}>{t(scopes[value])}</option>)}</select></label>}
      {waiting && guests && !proposal.guestCopy && <label className="calendar-check"><input type="checkbox" checked={proposal.notify} disabled={Boolean(busy)}
        onChange={(event) => void send('edit', { notify: event.currentTarget.checked })} /><span>{t('Email the guests about this')}</span></label>}
      {waiting && proposal.guestCopy && kind === 'delete' && <p className="calendar-note">{t('Only your copy is removed. The organiser keeps the event.')}</p>}
      {waiting && !busy && !sure && <p className="calendar-note">{t(kind === 'delete' ? 'Nothing has been deleted yet.' : 'Nothing has been saved yet. Check the details first.')}</p>}
      {waiting && sure && <p className="calendar-alert" role="alert"><CircleAlert size={15} aria-hidden="true" />{t('This affects several events at once. Press again to approve.')}</p>}
      {(problem || error) && <p className="calendar-alert" role="alert"><CircleAlert size={15} aria-hidden="true" />{t(error || problem)}</p>}
      {waiting ? <div className="calendar-actions is-decision">
        <button type="button" className="calendar-button" disabled={Boolean(busy)} onClick={() => sure ? setSure(false) : void send('cancel')}>{t('Cancel')}</button>
        {kind !== 'delete' && <button type="button" className="calendar-button" disabled={Boolean(busy)} onClick={() => { setSure(false); setEditing(true); }}>{t('Edit')}</button>}
        <button type="button" className={`calendar-button ${kind === 'delete' ? 'is-danger-fill' : 'is-primary'}`} disabled={Boolean(busy)}
          onClick={() => scope !== 'this' && !sure ? setSure(true) : void send('confirm', { bulk: scope !== 'this' })}>{busy === 'confirm' && <RefreshCw size={14} className="is-spinning" aria-hidden="true" />}{t(approvals[kind])}</button>
      </div> : ['unknown', 'executing'].includes(status) ? <div className="calendar-actions"><button type="button" className="calendar-button" disabled={Boolean(busy)} onClick={() => void send('check')}>{t('Check again')}</button></div>
        : problem && proposal.error !== 'calendar_partly_changed' && proposal.error !== 'calendar_event_missing' && <div className="calendar-actions"><button type="button" className="calendar-button" disabled={Boolean(busy)} onClick={() => void send('edit')}>
          <RefreshCw size={14} aria-hidden="true" />{t('Prepare again')}</button></div>}
    </>}
    {status === 'choose' && error && <p className="calendar-alert" role="alert">{t(error)}</p>}
  </section>;
}

const REMINDERS = [0, 5, 10, 30, 60, 1440, 10_080];

function EventForm({ draft: original, recurring, scope, submitLabel, onSubmit, onCancel }: {
  draft: EventDraft; recurring: boolean; scope: SeriesScope; submitLabel: string; onSubmit: (draft: EventDraft) => Promise<void>; onCancel: () => void;
}) {
  const text = useCalendarText();
  const { t } = text;
  const id = useId();
  const [draft, setDraft] = useState(() => draftOf(original));
  const [guests, setGuests] = useState(original.guests.join(', '));
  const [calendars, setCalendars] = useState<CalendarEntry[]>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const change = (value: Partial<EventDraft>) => setDraft((current) => ({ ...current, ...value }));
  useEffect(() => {
    const controller = new AbortController();
    void workspaceRequest<CalendarConnection>(CALENDAR_PATH, 'GET', undefined, controller.signal)
      .then((connection) => setCalendars(connection.calendars?.filter((entry) => entry.enabled && entry.writable))).catch(() => undefined);
    return () => controller.abort();
  }, []);

  const { allDay } = draft;
  /** Moving the start keeps the length, the way calendars do. */
  function moveStart(start: string) {
    if (Number.isNaN(wall(start).getTime())) return;
    change({ start, end: unwall(wall(draft.end).getTime() + wall(start).getTime() - wall(draft.start).getTime(), allDay) });
  }
  function setAllDay(value: boolean) {
    change(value ? { allDay: true, start: draft.start.slice(0, 10), end: draft.end.slice(0, 10) } : { allDay: false, start: draft.start + 'T09:00', end: draft.end + 'T10:00' });
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try { await onSubmit({ ...draft, title: draft.title.trim(), guests: guests.split(/[\s,;]+/u).filter(Boolean) }); } catch (failure) { setError(reason(failure)); setBusy(false); }
  }
  const single = draft.reminders?.length === 1 && draft.reminders[0].method === 'popup' && REMINDERS.includes(draft.reminders[0].minutes) ? String(draft.reminders[0].minutes) : undefined;
  const reminder = draft.reminders === null ? 'default' : draft.reminders.length === 0 ? 'none' : single ?? 'custom';
  const presets = Object.keys(FREQUENCIES).map((frequency) => 'FREQ=' + frequency);
  const zones = Intl.supportedValuesOf('timeZone');

  return <form className="calendar-form" onSubmit={(event) => void submit(event)}>
    <label className="calendar-field"><span>{t('Title')}</span><input required maxLength={TITLE_LIMIT} value={draft.title} onChange={(event) => change({ title: event.currentTarget.value })} /></label>
    <label className="calendar-check"><input type="checkbox" checked={allDay} onChange={(event) => setAllDay(event.currentTarget.checked)} /><span>{t('All day')}</span></label>
    {([['start', 'Starts'], ['end', 'Ends']] as const).map(([key, label]) => <fieldset className="calendar-time" key={key}>
      <legend>{t(label)}</legend>
      <input type="date" required aria-label={`${t(label)}: ${t('Date')}`} value={draft[key].slice(0, 10)} min={key === 'end' ? draft.start.slice(0, 10) : undefined}
        onChange={(event) => { const value = event.currentTarget.value + draft[key].slice(10); if (!event.currentTarget.value) return; if (key === 'start') moveStart(value); else change({ end: value }); }} />
      {!allDay && <input type="time" required aria-label={`${t(label)}: ${t('Time')}`} value={draft[key].slice(11)}
        onChange={(event) => { const value = draft[key].slice(0, 11) + event.currentTarget.value; if (!event.currentTarget.value) return; if (key === 'start') moveStart(value); else change({ end: value }); }} />}
    </fieldset>)}
    <label className="calendar-field"><span>{t('Location')}</span><input maxLength={LOCATION_LIMIT} value={draft.location} onChange={(event) => change({ location: event.currentTarget.value })} /></label>
    <label className="calendar-field"><span>{t('Guests')}</span><input inputMode="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} aria-describedby={id + 'guests'} value={guests} onChange={(event) => setGuests(event.currentTarget.value)} />
      <small id={id + 'guests'}>{t('Email addresses, separated by commas')}</small></label>
    <details>
      <summary>{t('More options')}</summary>
      {(!recurring || scope !== 'this') && <label className="calendar-field"><span>{t('Repeats')}</span>
        <select value={draft.repeat ?? ''} onChange={(event) => change({ repeat: event.currentTarget.value || null })}>
          {scope !== 'following' && <option value="">{t('Does not repeat')}</option>}
          {presets.map((rule) => <option key={rule} value={rule}>{text.repeat(rule)}</option>)}
          {[...new Set([original.repeat, draft.repeat])].map((rule) => rule && !presets.includes(rule) && <option key={rule} value={rule}>{text.repeat(rule)}</option>)}
        </select></label>}
      {calendars && calendars.length > 0 && <label className="calendar-field"><span>{t('Calendar')}</span>
        <select value={draft.calendar} onChange={(event) => change({ calendar: event.currentTarget.value })}>
          {calendars.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}</select></label>}
      <label className="calendar-field"><span>{t('Reminders')}</span>
        <select value={reminder} onChange={({ currentTarget: { value } }) => change({ reminders: value === 'default' ? null : value === 'none' ? [] : value === 'custom' ? original.reminders : [{ method: 'popup', minutes: Number(value) }] })}>
          <option value="default">{t('Default')}</option><option value="none">{t('None')}</option>
          {REMINDERS.map((minutes) => <option key={minutes} value={minutes}>{text.reminder({ method: 'popup', minutes })}</option>)}
          {reminder === 'custom' && <option value="custom">{text.reminders(draft.reminders)}</option>}</select></label>
      <label className="calendar-field"><span>{t('Colour')}</span>
        <select value={draft.colour ?? ''} onChange={(event) => change({ colour: event.currentTarget.value || null })}>
          <option value="">{t('Default')}</option>{Object.entries(EVENT_COLOURS).map(([value, { name }]) => <option key={value} value={value}>{name}</option>)}</select></label>
      <label className="calendar-field"><span>{t('Show as')}</span>
        <select value={draft.busy ? 'busy' : 'free'} onChange={(event) => change({ busy: event.currentTarget.value === 'busy' })}>
          <option value="busy">{t('Busy')}</option><option value="free">{t('Free')}</option></select></label>
      <label className="calendar-field"><span>{t('Visibility')}</span>
        <select value={draft.visibility} onChange={(event) => change({ visibility: event.currentTarget.value as EventDraft['visibility'] })}>
          {[...new Set(['default', 'public', 'private', original.visibility] as const)].map((value) => <option key={value} value={value}>{text.visibility(value)}</option>)}</select></label>
      {!allDay && <label className="calendar-field"><span>{t('Time zone')}</span>
        <select value={draft.timeZone} onChange={(event) => change({ timeZone: event.currentTarget.value })}>
          {(zones.includes(draft.timeZone) ? zones : [draft.timeZone, ...zones]).map((zone) => <option key={zone}>{zone}</option>)}</select></label>}
      <label className="calendar-check"><input type="checkbox" checked={draft.meet} onChange={(event) => change({ meet: event.currentTarget.checked })} /><span>{t('Google Meet link')}</span></label>
      <label className="calendar-field is-wide"><span>{t('Description')}</span><textarea rows={3} maxLength={DESCRIPTION_LIMIT} value={draft.description} onChange={(event) => change({ description: event.currentTarget.value })} /></label>
    </details>
    {error && <p className="calendar-alert" role="alert"><CircleAlert size={15} aria-hidden="true" />{t(error)}</p>}
    <div className="calendar-actions is-decision">
      <button type="button" className="calendar-button" disabled={busy} onClick={onCancel}>{t('Cancel')}</button>
      <button type="submit" className="calendar-button is-primary" disabled={busy}>{submitLabel}</button>
    </div>
  </form>;
}
