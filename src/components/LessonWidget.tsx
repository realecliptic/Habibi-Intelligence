import { BookOpen, Clock3, DoorOpen, Timer, UserRound, X } from '../icons';
import { useContext, useEffect, useState } from 'react';
import { LESSONS_PATH, lessonMinutes, upcomingLessons, type LessonWindow } from '../lesson-contract';
import { LANGUAGE_DETAILS } from '../workspace-contract';
import { WorkspaceLanguage, useCopy } from '../workspace-language';
import { workspaceRequest } from '../useWorkspace';
import { CalendarAgendaCards } from './CalendarAgendaCards';
import { useToolbarPopover } from './useToolbarPopover';

interface LessonWidgetProps {
  now: Date;
  calendar?: boolean;
  onOpen: () => void;
}

const REFRESH_MS = 60_000;

export function useLessons(now: Date) {
  const t = useCopy();
  const language = useContext(WorkspaceLanguage);
  const [timetable, setTimetable] = useState<LessonWindow | null>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let pending = false;
    async function refresh() {
      if (pending || document.visibilityState === 'hidden') return;
      pending = true;
      try {
        const result = await workspaceRequest<{ timetable: LessonWindow | null }>(LESSONS_PATH, 'GET', undefined, controller.signal);
        if (!controller.signal.aborted) {
          setTimetable(result.timetable);
          setFailed(false);
        }
      } catch {
        if (!controller.signal.aborted) {
          setTimetable(undefined);
          setFailed(true);
        }
      } finally {
        pending = false;
      }
    }
    void refresh();
    const timer = window.setInterval(refresh, REFRESH_MS);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [attempt]);

  const schedule = timetable && upcomingLessons(timetable, now);
  const lesson = schedule?.next;
  const laterDay = Boolean(lesson && lesson.date !== schedule?.date);
  const todayMessage = schedule?.hasUpcomingToday ? null : schedule?.hasLessonsToday
    ? t('No more lessons today.') : t('No lessons today.');
  const heading = t(laterDay ? 'Lesson schedule' : 'Next lesson');
  const roomLabel = t(lesson?.roomKind === 'changing' ? 'Changing room' : 'Room');
  const room = lesson ? lesson.room ?? t('TBC') : '—';
  const status = schedule && todayMessage;
  const label = status ? `${heading}: ${status}` : lesson ? `${heading}: ${lesson.subject}, ${roomLabel} ${room}` : heading;
  const date = lesson && schedule && (lesson.date === schedule.date ? t('Today')
    : new Intl.DateTimeFormat(LANGUAGE_DETAILS[language].locale, {
      weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC',
    }).format(new Date(lesson.date)));

  return { timetable, failed, schedule, lesson, laterDay, heading, roomLabel, room, status, label, date,
    retry: () => { setFailed(false); setAttempt((value) => value + 1); } };
}

export function LessonDetails({ timetable, failed, schedule, lesson, laterDay, roomLabel, room, status, date, retry }: ReturnType<typeof useLessons>) {
  const t = useCopy();
  return <>
  {schedule ? <>
    {status && <p className="lesson-holiday"><strong>{status}</strong>
      {schedule.holiday && <> · {schedule.holiday === 'School holiday' ? t('School holiday') : schedule.holiday}</>}
    </p>}
    {lesson ? <>
      {laterDay && <h3 className="lesson-next-day">{t('Next school day')}</h3>}
      <div className="weather-current lesson-current">
        <BookOpen className="weather-current-icon" size={24} aria-hidden="true" />
        <div><strong>{lesson.subject}</strong><p>{date}</p></div>
      </div>
      <dl className="weather-details lesson-details">
        <div><dt><UserRound size={14} aria-hidden="true" />{t('Teacher')}</dt><dd>{lesson.teacher}</dd></div>
        <div><dt><DoorOpen size={14} aria-hidden="true" />{roomLabel}</dt><dd>{room}</dd></div>
        <div><dt><Clock3 size={14} aria-hidden="true" />{t('Time')}</dt><dd>{lesson.start}–{lesson.end}</dd></div>
        <div><dt><Timer size={14} aria-hidden="true" />{t('Duration')}</dt><dd>{lessonMinutes(lesson.end) - lessonMinutes(lesson.start)} {t('min')}</dd></div>
      </dl>
    </> : <p className="lesson-status">{t(schedule.rotationUnconfirmed
      ? 'The next school week’s A/B rotation has not been confirmed.'
      : 'No upcoming lessons are scheduled.')}</p>}
    {schedule.hasUpcomingToday && <section className="lesson-agenda">
      <h3>{t('Remaining today')}</h3>
      {schedule.remaining.length ? <ol>{schedule.remaining.map((entry, index) =>
        <li key={`${entry.start}-${entry.subject}-${index}`}>
          <time dateTime={entry.start}>{entry.start}</time>
          <span><strong>{entry.subject}</strong><small>{entry.teacher}</small></span>
          <span className="lesson-room">{entry.room ?? t('TBC')}</span>
        </li>,
      )}</ol> : <p>{t('No more lessons today.')}</p>}
    </section>}
  </> : <div className="lesson-status" role="status">
    <p>{t(failed ? 'The timetable could not be loaded.' : timetable === null ? 'Your timetable has not been added yet.' : 'Loading timetable…')}</p>
    {failed && <button type="button" className="workspace-action" onClick={retry}>{t('Retry')}</button>}
  </div>}
  </>;
}

export function LessonWidget({ now, calendar, onOpen }: LessonWidgetProps) {
  const t = useCopy();
  const { panelId, root, trigger, open, close, toggle, onBlur } = useToolbarPopover(onOpen);
  const lessons = useLessons(now);
  const { heading, label, status, room } = lessons;

  return <div className="weather-wrap lesson-wrap" ref={root} onBlur={onBlur}>
    <button className="live-clock weather-trigger lesson-trigger" type="button" ref={trigger} aria-expanded={open}
      aria-controls={open ? panelId : undefined} aria-label={label} title={label} onClick={toggle}>
      <BookOpen size={14} aria-hidden="true" /><span>{status ? t('No class') : room}</span>
    </button>
    {open && <section className="weather-panel lesson-panel" id={panelId} aria-labelledby={`${panelId}-heading`}>
      <header className="weather-heading">
        <div><h2 id={`${panelId}-heading`}>{heading}</h2></div>
        <button className="weather-close" type="button" aria-label={t('Close lessons')} onClick={close}><X size={17} aria-hidden="true" /></button>
      </header>
      <LessonDetails {...lessons} />
      {calendar && <CalendarAgendaCards now={now} />}
    </section>}
  </div>;
}
