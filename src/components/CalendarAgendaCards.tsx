import { useEffect, useState } from 'react';
import { CALENDAR_PATH, type CalendarAgenda } from '../calendar-contract';
import { WorkspaceRequestError, workspaceRequest } from '../useWorkspace';
import { GoogleCalendarMark } from './CalendarCards';
import { deviceZone, useCalendarText } from './calendar-text';
import './calendar.css';

const REFRESH_MS = 60_000;
type Entry = CalendarAgenda['events'][number];

/** What comes next in Google Calendar, beside the lessons and never mixed with them. It is only read while the sheet is open. */
export function CalendarAgendaCards({ now }: { now: Date }) {
  const text = useCalendarText();
  const { t, locale } = text;
  const [agenda, setAgenda] = useState<CalendarAgenda>();
  const [problem, setProblem] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    const load = () => {
      if (document.visibilityState === 'hidden') return;
      void workspaceRequest<CalendarAgenda>(CALENDAR_PATH + '/agenda', 'GET', undefined, controller.signal).then((value) => { setAgenda(value); setProblem(''); })
        .catch((error: unknown) => { if (!controller.signal.aborted) { setAgenda(undefined); setProblem(error instanceof WorkspaceRequestError ? error.code : 'calendar_unavailable'); } });
    };
    load();
    const timer = window.setInterval(load, REFRESH_MS);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, []);
  // People who haven't connected a calendar see nothing here.
  if (problem === 'calendar_not_connected' || (!agenda && !problem)) return null;

  const events = agenda?.events.filter((event) => Date.parse(event.endsAt) > now.getTime()) ?? [];
  const today = (event: Entry) => new Intl.DateTimeFormat('en-CA', { timeZone: deviceZone() }).format(new Date(event.startsAt)) <= new Intl.DateTimeFormat('en-CA').format(now);
  const next = events.find((event) => !event.allDay && Date.parse(event.startsAt) > now.getTime()) ?? events.find((event) => !event.allDay) ?? events[0];
  const later = events.filter((event) => event !== next && today(event));
  const wait = next && Math.ceil((Date.parse(next.startsAt) - now.getTime()) / 60_000);
  const range = (event: Entry) => event.allDay ? t('All day') : `${text.time(event.startsAt, deviceZone())}–${text.time(event.endsAt, deviceZone())}`;
  const day = (event: Entry) => today(event) ? t('Today') : event.allDay ? text.when(event)
    : new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'short' }).format(new Date(event.startsAt));
  const overlaps = (event: Entry) => event.overlaps.length > 0 && <small className="agenda-overlap">{t('Overlaps with')} {event.overlaps.map((other) => text.title(other) + (other.lesson ? ` (${t('School lesson')})` : '')).join(', ')}</small>;

  return <section className="glance-section calendar-agenda" aria-label="Google Calendar">
    <h3><GoogleCalendarMark size={20} />Google Calendar</h3>
    {problem ? <p className="glance-note" role="status">{t(new WorkspaceRequestError(problem).message)}</p> : <>
      {next && <div className="glance-card agenda-next" style={{ '--event': next.hex } as React.CSSProperties}>
        <p className="lesson-when"><strong>{t(wait! <= 0 ? 'Now' : 'Next event')}</strong><span>{wait! > 0 && today(next) ? t('In {time}').replace('{time}', text.duration(wait!)) : day(next)}</span></p>
        <h4>{text.title(next)}</h4>
        <p>{range(next)}{next.location && ` · ${next.location}`}</p>
        {overlaps(next)}
        {next.meetLink && <a className="calendar-button is-primary" href={next.meetLink} target="_blank" rel="noopener noreferrer">{t('Join meeting')}</a>}
      </div>}
      {later.length > 0 ? <div className="glance-card agenda-later"><h4>{t('Remaining today')}</h4>
        <ol>{later.map((event) => <li key={event.calendar + event.id} style={{ '--event': event.hex } as React.CSSProperties}>
          <span><strong>{text.title(event)}</strong><small>{range(event)}{event.location && ` · ${event.location}`}</small>{overlaps(event)}</span></li>)}</ol>
      </div> : !(next && today(next)) && <p className="glance-note">{t('No more events today.')}</p>}
    </>}
  </section>;
}
