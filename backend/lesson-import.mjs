import { readFileSync, writeFileSync } from 'node:fs';
import { createLessonSchedule, validLessonDate } from './lesson-schedule.mjs';

const DAY_MS = 86_400_000;
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const asDate = (value) => {
  if (!validLessonDate(value)) throw new Error('Invalid date in school timetable');
  return new Date(value + 'T00:00:00Z');
};
const isoDate = (date) => date.toISOString().slice(0, 10);

export function normalizeSchoolTimetable(source, accountEmails) {
  if (source.schemaVersion !== 1 || source.schoolCalendar.dateBounds !== 'inclusive') {
    throw new Error('Unsupported school timetable format');
  }
  const { sequence, referenceWeek, referenceMonday } = source.weekRotation;
  if (!Array.isArray(sequence) || sequence.length !== 2 || new Set(sequence).size !== 2 || !sequence.includes(referenceWeek)) {
    throw new Error('Invalid school week rotation');
  }
  const reference = asDate(referenceMonday);
  if (reference.getUTCDay() !== 1) throw new Error('The rotation reference must be a Monday');

  const terms = source.schoolCalendar.terms.map(({ startDate, endDate }) => ({
    start: isoDate(asDate(startDate)), end: isoDate(asDate(endDate)),
  }));
  const confirmedTerm = terms.find(({ start, end }) => start <= referenceMonday && referenceMonday <= end);
  if (!confirmedTerm) throw new Error('The reference week is outside the supplied terms');
  const unconfirmedTerms = terms.filter(({ start }) => start > confirmedTerm.end);
  const holidays = source.schoolCalendar.holidays.map(({ startDate, endDate }) => ({
    start: startDate, end: endDate, label: 'School holiday',
  }));
  const slots = new Map(source.dailySlots.filter(({ id }) => id === 'form' || /^P\d+$/u.test(id)).map((slot) => [slot.id, slot]));
  const formSlot = slots.get('form');
  if (!formSlot) throw new Error('The form slot is missing');
  const accounts = Object.create(null);

  for (const [studentKey, student] of Object.entries(source.students)) {
    const email = accountEmails[studentKey]?.trim().toLowerCase();
    if (!email || Object.hasOwn(accounts, email)) throw new Error('Each student needs a distinct verified account mapping');
    const lessons = [];
    const start = asDate(confirmedTerm.start);
    const end = asDate(confirmedTerm.end);
    for (let timestamp = start.getTime(); timestamp <= end.getTime(); timestamp += DAY_MS) {
      const day = new Date(timestamp);
      if (!day.getUTCDay() || day.getUTCDay() === 6) continue;
      const date = isoDate(day);
      const weekOffset = Math.floor((timestamp - reference.getTime()) / (7 * DAY_MS));
      const index = ((sequence.indexOf(referenceWeek) + weekOffset) % sequence.length + sequence.length) % sequence.length;
      const weekday = WEEKDAYS[day.getUTCDay()];
      const periods = student.weeks?.[sequence[index]]?.[weekday];
      const tutor = student.form?.tutorsByDay?.[weekday];
      if (!periods || !tutor) throw new Error('A school day is missing its periods or form tutor');
      lessons.push({ date, subject: formSlot.label, room: student.form.room, teacher: tutor, start: formSlot.start, end: formSlot.end });
      for (const [id, lesson] of Object.entries(periods)) {
        const slot = slots.get(id);
        if (!slot || id === 'form') throw new Error('Unknown lesson period');
        const changing = lesson.subject === 'Games' && lesson.room === null;
        lessons.push({
          date, subject: lesson.subject, teacher: lesson.teacher, start: slot.start, end: slot.end,
          room: changing ? student.gamesChangingRoom?.confirmed === true ? student.gamesChangingRoom.room : null : lesson.room,
          ...(changing && { roomKind: 'changing' }),
        });
      }
    }
    accounts[email] = lessons;
  }

  const schedule = { timeZone: source.timezone, holidays, unconfirmedTerms, accounts };
  createLessonSchedule(schedule);
  return schedule;
}

if (import.meta.main) {
  const [input, assignments, output] = process.argv.slice(2);
  if (!input || !assignments || !output) throw new Error('Provide the source JSON, private account mapping JSON and output path');
  const read = (path) => JSON.parse(readFileSync(path, 'utf8'));
  const schedule = normalizeSchoolTimetable(read(input), read(assignments));
  writeFileSync(output, JSON.stringify(schedule), { flag: 'wx', mode: 0o600 });
  console.log(`Validated and imported ${Object.keys(schedule.accounts).length} private timetables.`);
}
