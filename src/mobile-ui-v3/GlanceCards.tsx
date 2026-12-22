import { useContext, type ReactNode } from 'react';
import { airBands, conditions, decimal, direction, measure, uvBands, weekday, type useWeather } from '../components/WeatherWidget';
import type { useLessons } from '../components/LessonWidget';
import { lessonMinutes, schoolClock, type Lesson } from '../lesson-contract';
import { useCopy, WorkspaceLanguage } from '../workspace-language';
import { LANGUAGE_DETAILS } from '../workspace-contract';
import { Glyph } from './Glyph';

/** The part of today's timetable that is happening now. It comes from the lessons already loaded, so no request is added. */
export function currentLesson(timetable: ReturnType<typeof useLessons>['timetable'], now: Date): (Lesson & { minutesLeft: number; progress: number }) | undefined {
  if (!timetable) return;
  const { date, time } = schoolClock(now, timetable.timeZone);
  const today = [timetable.today, timetable.nextDay].find((day) => day?.date === date);
  const lesson = today?.lessons.find(({ start, end }) => start <= time && time < end);
  if (!lesson) return;
  const start = lessonMinutes(lesson.start);
  const end = lessonMinutes(lesson.end);
  const minute = lessonMinutes(time);
  return { ...lesson, minutesLeft: end - minute, progress: (minute - start) / Math.max(1, end - start) };
}

function useDuration() {
  const locale = LANGUAGE_DETAILS[useContext(WorkspaceLanguage)].locale;
  return (minutes: number) => {
    const format = (value: number, unit: 'hour' | 'minute') =>
      new Intl.NumberFormat(locale, { style: 'unit', unit, unitDisplay: 'short' }).format(value);
    const hours = Math.floor(minutes / 60);
    return [hours && format(hours, 'hour'), (minutes % 60 || !hours) && format(minutes % 60, 'minute')].filter(Boolean).join(' ');
  };
}

export function LessonCards({ timetable, failed, schedule, lesson, laterDay, heading, roomLabel, room, status, date, retry, now }:
  ReturnType<typeof useLessons> & { now: Date }) {
  const t = useCopy();
  const duration = useDuration();
  if (!schedule) return <section className="glance-section" aria-label={heading}>
    <h3>{heading}</h3>
    <div className="glance-card glance-empty" role="status">
      <Glyph name="CalendarBlank" weight="duotone" size={30} />
      <p>{t(failed ? 'The timetable could not be loaded.' : timetable === null ? 'Your timetable has not been added yet.' : 'Loading timetable…')}</p>
      {failed && <button type="button" className="workspace-action" onClick={retry}>{t('Retry')}</button>}
    </div>
  </section>;

  const current = currentLesson(timetable, now);
  const clock = schoolClock(now, timetable!.timeZone).time;
  const wait = lesson && !laterDay ? lessonMinutes(lesson.start) - lessonMinutes(clock) : undefined;
  return <section className="glance-section" aria-labelledby="glance-lessons">
    <h3 id="glance-lessons">{t(laterDay ? 'Lesson schedule' : 'Today')}</h3>
    {current && <div className="glance-card lesson-now">
      <p className="lesson-when"><strong>{t('Now')}</strong><span>{t('Until {time}').replace('{time}', current.end)}</span></p>
      <div className="lesson-heading"><h4>{current.subject}</h4><RoomBadge label={t(current.roomKind === 'changing' ? 'Changing room' : 'Room')} room={current.room ?? t('TBC')} /></div>
      <p className="lesson-teacher">{current.teacher}</p>
      <div className="lesson-progress" role="progressbar" aria-label={t('Lesson progress')} aria-valuemin={0} aria-valuemax={100}
        aria-valuenow={Math.round(current.progress * 100)}><i style={{ scale: `${current.progress} 1` }} /></div>
      <p className="lesson-left">{t('{time} left').replace('{time}', duration(current.minutesLeft))}</p>
    </div>}
    {status && !current && <div className="glance-card glance-empty">
      <Glyph name={schedule.holiday ? 'Sun' : 'CalendarBlank'} weight="duotone" size={30} />
      <p><strong>{status}</strong>{schedule.holiday && <small>{schedule.holiday === 'School holiday' ? t('School holiday') : schedule.holiday}</small>}</p>
    </div>}
    {lesson ? <div className="glance-card lesson-next">
      <p className="lesson-when"><strong>{t(laterDay ? 'Next school day' : 'Next lesson')}</strong>
        <span>{wait === undefined ? date : t('In {time}').replace('{time}', duration(wait))}</span></p>
      <div className="lesson-heading"><h4>{lesson.subject}</h4><RoomBadge label={roomLabel} room={room} /></div>
      <p className="lesson-teacher">{lesson.teacher}</p>
      <dl className="lesson-times">
        <div><dt>{t('Starts')}</dt><dd>{lesson.start}</dd></div>
        <div><dt>{t('Ends')}</dt><dd>{lesson.end}</dd></div>
        <div><dt>{t('Duration')}</dt><dd>{duration(lessonMinutes(lesson.end) - lessonMinutes(lesson.start))}</dd></div>
      </dl>
    </div> : <p className="glance-note">{t(schedule.rotationUnconfirmed
      ? 'The next school week’s A/B rotation has not been confirmed.' : 'No upcoming lessons are scheduled.')}</p>}
    {schedule.hasUpcomingToday && (schedule.remaining.length ? <div className="glance-card lesson-later">
      <h4>{t('Remaining today')}</h4>
      <ol>{schedule.remaining.map((entry, index) => <li key={`${entry.start}-${entry.subject}-${index}`}>
        <span className="lesson-slot"><time dateTime={entry.start}>{entry.start}</time><small>{entry.end}</small></span>
        <span className="lesson-entry"><strong>{entry.subject}</strong><small>{entry.teacher}</small></span>
        <span className="lesson-place">{entry.room ?? t('TBC')}</span>
      </li>)}</ol>
    </div> : <p className="glance-note">{t('Nothing after this today.')}</p>)}
  </section>;
}

function RoomBadge({ label, room }: { label: string; room: string }) {
  return <span className="room-badge"><small>{label}</small><strong>{room}</strong></span>;
}

function Metric({ icon, name, value, unit, note, children, wide }: {
  icon: string; name: string; value?: ReactNode; unit?: ReactNode; note?: ReactNode; children?: ReactNode; wide?: boolean;
}) {
  return <section className={`glance-card metric${wide ? ' is-wide' : ''}`} aria-label={name}>
    <h4><Glyph name={icon} size={16} />{name}</h4>
    {value !== undefined && <p className="metric-value"><strong>{value}</strong>{unit && <span>{unit}</span>}</p>}
    {children}
    {note && <p className="metric-note">{note}</p>}
  </section>;
}

/** A position on a fixed scale. The reading is always written beside it, so the colour never carries it alone. */
function Scale({ kind, value, max }: { kind: 'uv' | 'air'; value: number | null; max: number }) {
  return <div className={`metric-scale is-${kind}`} aria-hidden="true">
    {value !== null && <i style={{ left: `${Math.max(0, Math.min(1, value / max)) * 100}%` }} />}</div>;
}

const minutesOf = (value?: string | null) => value ? lessonMinutes(value.slice(11, 16)) : undefined;

export function WeatherCards({ report, failed, current, today, label, Icon, temperature, temperatureInUnit, retry, place, detail }:
  ReturnType<typeof useWeather> & { place: string; detail: string }) {
  if (!report || !current) return <section className="glance-section" aria-label="Weather">
    <h3>Weather · {place}</h3>
    <div className="glance-card glance-empty" role="status">
      <Glyph name="CloudSun" weight="duotone" size={30} />
      <p>{failed ? 'Weather is temporarily unavailable.' : 'Loading weather…'}</p>
      {failed && <button type="button" className="workspace-action" onClick={retry}>Retry</button>}
    </div>
    <WeatherSources report={report} current={current} />
  </section>;

  const air = report.airQuality ?? null;
  const uv = current.uvIndex ?? null;
  const uvLevel = uv === null ? undefined : uvBands.find(({ limit }) => Math.round(uv) <= limit);
  const aqi = air?.europeanAqi ?? null;
  const airLevel = aqi === null ? undefined : airBands.find(({ limit }) => aqi <= limit);
  const lows = report.days.flatMap(({ low }) => low ?? []);
  const highs = report.days.flatMap(({ high }) => high ?? []);
  const coldest = Math.min(...lows);
  const span = Math.max(1, Math.max(...highs) - coldest);
  const sunrise = minutesOf(today?.sunrise);
  const sunset = minutesOf(today?.sunset);
  const minute = lessonMinutes(current.time.slice(11, 16));
  const daylight = sunrise === undefined || sunset === undefined ? undefined : (minute - sunrise) / Math.max(1, sunset - sunrise);

  return <section className="glance-section" aria-labelledby="glance-weather">
    <h3 id="glance-weather">Weather</h3>
    <div className="glance-card weather-hero">
      <p className="weather-place"><strong>{place}</strong>{detail && <small>{detail}</small>}</p>
      <Icon className="weather-hero-icon" size={84} weight="light" aria-hidden="true" />
      <p className="weather-now" dir="ltr" aria-label={temperature}>{temperature.replace(/[CF]$/u, '')}<small aria-hidden="true">{temperature.at(-1)}</small></p>
      <p className="weather-summary"><strong>{label}</strong><span>Feels like {temperatureInUnit(current.feelsLike)}</span></p>
      {today && <p className="weather-extremes"><span>High {temperatureInUnit(today.high, false)}</span><span>Low {temperatureInUnit(today.low, false)}</span></p>}
    </div>

    {report.days.length > 0 && <div className="glance-card weather-days">
      <h4><Glyph name="CalendarBlank" size={16} />{report.days.length}-day forecast</h4>
      <ul>{report.days.map((day) => {
        const { label: summary, Icon: DayIcon } = conditions(day.code);
        const from = day.low === null ? 0 : (day.low - coldest) / span;
        const to = day.high === null ? 1 : (day.high - coldest) / span;
        return <li key={day.date}>
          <span className="day-name">{day === today ? 'Today' : weekday.format(new Date(day.date))}</span>
          <span className="day-sky"><DayIcon size={25} weight="duotone" role="img" aria-label={summary} />
            <small aria-label={`${measure(day.precipitationChance, '%')} chance of precipitation`}>{measure(day.precipitationChance, '%')}</small></span>
          <span className="day-low" aria-label={`Low ${temperatureInUnit(day.low)}`}>{temperatureInUnit(day.low, false)}</span>
          <span className="day-range" aria-hidden="true"><i style={{ left: `${from * 100}%`, right: `${(1 - to) * 100}%` }} /></span>
          <strong className="day-high" aria-label={`High ${temperatureInUnit(day.high)}`}>{temperatureInUnit(day.high, false)}</strong>
        </li>;
      })}</ul>
    </div>}

    <div className="metric-grid">
      <Metric icon="Wind" name="Wind" value={current.windSpeed === null ? '—' : Math.round(current.windSpeed)} unit={`mph${direction(current.windDirection)}`}
        note={`Gusts ${measure(current.windGusts, ' mph')}`}>
        {/* Reports give where the wind comes from, so the arrow turns to show where it is going. */}
        {current.windDirection !== null && <span className="metric-compass" aria-hidden="true">
          <Glyph name="NavigationArrow" size={17} style={{ rotate: `${current.windDirection + 180 + 45}deg` }} /></span>}
      </Metric>
      <Metric icon="Droplets" name="Humidity" value={measure(current.humidity, '%')}
        note={`Precipitation ${current.precipitation === null ? '—' : `${current.precipitation} mm`}`} />
      <Metric icon="Sun" name="UV index" value={uv === null ? '—' : measure(uv, '')} unit={uvLevel?.label ?? 'Unavailable'}
        note={today?.uvMax != null && `Today’s peak ${decimal.format(today.uvMax)}`}><Scale kind="uv" value={uv} max={11} /></Metric>
      <Metric icon="Leaf" name="Air quality" value={measure(aqi, '')} unit={airLevel?.label ?? 'Unavailable'}
        note={air && <>European AQI · <time dateTime={air.time}>{air.time.slice(11)}</time></>}><Scale kind="air" value={aqi} max={100} /></Metric>
      <Metric icon="SunHorizon" name="Daylight" wide>
        <div className="daylight">
          <p><small>Sunrise</small><strong>{today?.sunrise?.slice(11) ?? '—'}</strong></p>
          <div className="daylight-track" aria-hidden="true">{daylight !== undefined && daylight >= 0 && daylight <= 1 && <i style={{ left: `${daylight * 100}%` }} />}</div>
          <p><small>Sunset</small><strong>{today?.sunset?.slice(11) ?? '—'}</strong></p>
        </div>
      </Metric>
      {air && (air.pm25 !== null || air.pm10 !== null) && <Metric icon="Leaf" name="Particles" wide>
        <dl className="particles">
          {air.pm25 !== null && <div><dt>PM₂.₅</dt><dd>{decimal.format(air.pm25)} <small>µg/m³</small></dd></div>}
          {air.pm10 !== null && <div><dt>PM₁₀</dt><dd>{decimal.format(air.pm10)} <small>µg/m³</small></dd></div>}
        </dl>
      </Metric>}
    </div>
    {failed && <div className="glance-card glance-empty" role="status"><p>Showing the last available report.</p>
      <button type="button" className="workspace-action" onClick={retry}>Retry</button></div>}
    <WeatherSources report={report} current={current} />
  </section>;
}

function WeatherSources({ report, current }: Pick<ReturnType<typeof useWeather>, 'report' | 'current'>) {
  return <footer className="glance-sources">
    <span><a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a>
      {report?.airQuality && <> · <a href="https://atmosphere.copernicus.eu/air-quality" target="_blank" rel="noreferrer">Copernicus CAMS</a></>}</span>
    {current && <time dateTime={current.time}>As of {current.time.slice(11)} local time</time>}
  </footer>;
}
