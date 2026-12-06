export const LESSONS_PATH = '/lessons';

export interface Lesson {
  subject: string;
  teacher: string;
  room: string | null;
  roomKind?: 'changing';
  start: string;
  end: string;
}

export interface LessonDay {
  date: string;
  lessons: Lesson[];
  hasLessons?: boolean;
}

export interface LessonWindow {
  timeZone: string;
  today: LessonDay;
  nextDay: LessonDay | null;
  holiday: string | null;
  rotationUnconfirmed?: boolean;
}

export function schoolClock(now: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(now);
  const get = (key: string) => parts.find((part) => part.type === key)?.value;
  return { date: `${get('year')}-${get('month')}-${get('day')}`, time: `${get('hour')}:${get('minute')}` };
}

export function lessonMinutes(time: string) {
  const [hours, minutes] = time.split(':').map(Number);
  return hours * 60 + minutes;
}

export function upcomingLessons(window: LessonWindow, now: Date) {
  const { date, time } = schoolClock(now, window.timeZone);
  const today = [window.today, window.nextDay].find((day) => day?.date === date);
  const remaining = today?.lessons.filter((lesson) => lesson.start > time) ?? [];
  const future = [window.today, window.nextDay].find((day) => day && day.date > date && day.lessons.length);
  return {
    date,
    hasLessonsToday: today?.hasLessons ?? Boolean(today?.lessons.length),
    hasUpcomingToday: remaining.length > 0,
    next: remaining.length ? { ...remaining[0], date } : future ? { ...future.lessons[0], date: future.date } : null,
    remaining: remaining.slice(1),
    holiday: date === window.today.date ? window.holiday : null,
    rotationUnconfirmed: window.rotationUnconfirmed === true,
  };
}
