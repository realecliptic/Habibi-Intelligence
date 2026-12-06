import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { createLessonSchedule } from '../backend/lesson-schedule.mjs';
import { lessonMinutes, schoolClock, upcomingLessons } from '../src/lesson-contract.ts';

test('lesson windows follow school time and skip holidays when finding the next scheduled day', () => {
  const id = randomUUID();
  const date = '2026-07-17';
  const lesson = (subject, start, end, day = date) => ({ subject, start, end, date: day, room: 'B2', teacher: 'Fixture' });
  const timetable = createLessonSchedule({
    holidays: [{ label: 'School closure', start: '2026-07-20', end: '2026-07-21' }],
    accounts: { [id]: [
      lesson('Science', '11:00', '11:50'),
      lesson('Mathematics', '09:00', '09:50'),
      lesson('History', '13:00', '13:50'),
      lesson('Closed date', '09:00', '09:50', '2026-07-21'),
      lesson('English', '09:00', '09:50', '2026-07-22'),
    ] },
  });
  const before = new Date('2026-07-17T07:59:00Z');
  const now = new Date('2026-07-17T08:00:00Z');
  const window = timetable(id, before);
  assert.equal(schoolClock(now, window.timeZone).time, '09:00');
  assert.equal(upcomingLessons(window, before).next.subject, 'Mathematics');
  const model = upcomingLessons(window, now);
  assert.equal(model.next.subject, 'Science');
  assert.deepEqual(model.remaining.map(({ subject }) => subject), ['History']);
  assert.equal(lessonMinutes(model.next.end) - lessonMinutes(model.next.start), 50);
  assert.equal(upcomingLessons(window, new Date('2026-07-17T12:00:00Z')).next.subject, 'English');
  const afterSchool = new Date('2026-07-17T15:00:00Z');
  assert.equal(upcomingLessons(timetable(id, afterSchool), afterSchool).hasLessonsToday, true);
  assert.equal(upcomingLessons(timetable(id, afterSchool), afterSchool).hasUpcomingToday, false);
  const sunday = new Date('2026-07-19T12:00:00Z');
  const weekend = upcomingLessons(timetable(id, sunday), sunday);
  assert.equal(weekend.hasLessonsToday, false);
  assert.equal(weekend.hasUpcomingToday, false);
  assert.equal(weekend.next.date, '2026-07-22');
  const onHoliday = new Date('2026-07-21T07:30:00Z');
  assert.equal(timetable(id, onHoliday).holiday, 'School closure');
  assert.deepEqual(timetable(id, onHoliday).today.lessons, []);
  assert.equal(upcomingLessons(timetable(id, onHoliday), onHoliday).next.date, '2026-07-22');
  assert.equal(timetable(randomUUID(), now), null);
  assert.throws(() => createLessonSchedule({ accounts: { [id]: [lesson('Science', '10:00', '09:30', '2026-02-30')] } }));
});

test('the school JSON imports only the confirmed A/B rotation and distinguishes Games changing rooms', async () => {
  const { normalizeSchoolTimetable } = await import('../backend/lesson-import.mjs');
  const day = () => ({
    P1: { subject: 'Games', teacher: 'Fixture coach', room: null },
  });
  const weekdays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
  const week = (subject) => Object.fromEntries(weekdays.map((weekday) => [weekday, {
    ...day(), P2: { subject, teacher: 'Fixture teacher', room: 'S2' },
  }]));
  const student = {
    form: { room: 'F1', tutorsByDay: Object.fromEntries(weekdays.map((weekday) => [weekday, 'Fixture tutor'])) },
    weeks: { A: week('Week A subject'), B: week('Week B subject') },
  };
  const imported = normalizeSchoolTimetable({
    schemaVersion: 1, timezone: 'Europe/London',
    weekRotation: { sequence: ['A', 'B'], referenceWeek: 'A', referenceMonday: '2026-12-07' },
    schoolCalendar: {
      dateBounds: 'inclusive',
      terms: [{ startDate: '2026-12-01', endDate: '2026-12-18' }, { startDate: '2027-01-05', endDate: '2027-02-12' }],
      holidays: [{ startDate: '2026-12-19', endDate: '2027-01-04' }],
    },
    dailySlots: [
      { id: 'form', label: 'Form', start: '08:50', end: '09:17' },
      { id: 'P1', start: '09:20', end: '10:20' },
      { id: 'P2', start: '10:20', end: '11:20' },
    ],
    students: {
      confirmed: { ...student, gamesChangingRoom: { room: 'G1', confirmed: true } },
      unconfirmed: { ...student, gamesChangingRoom: { room: 'G2', confirmed: false } },
    },
  }, { confirmed: 'member@gmail.com', unconfirmed: 'other@gmail.com' });

  const schedule = createLessonSchedule(imported);
  const date = new Date('2026-12-07T08:00:00Z');
  const first = schedule(randomUUID(), date, 'MEMBER@gmail.com');
  assert.deepEqual(first.today.lessons.map(({ subject, room }) => [subject, room]),
    [['Form', 'F1'], ['Games', 'G1'], ['Week A subject', 'S2']]);
  const other = schedule(randomUUID(), date, 'other@gmail.com');
  assert.deepEqual([other.today.lessons[1].roomKind, other.today.lessons[1].room], ['changing', null]);
  assert.equal(schedule(randomUUID(), new Date('2026-12-14T08:00:00Z'), 'member@gmail.com').today.lessons[2].subject, 'Week B subject');
  const nextTerm = schedule(randomUUID(), new Date('2027-01-05T08:00:00Z'), 'member@gmail.com');
  assert.deepEqual(nextTerm.today.lessons, []);
  assert.equal(nextTerm.rotationUnconfirmed, true);
});
