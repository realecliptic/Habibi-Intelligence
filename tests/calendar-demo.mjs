import { addDays, addMinutes, localTime, weekdayOf } from '../backend/calendar/time.mjs';
import { calendarClientId, calendarClientSecret, startGoogleCalendar } from './google-calendar-fixture.mjs';

const zone = 'Europe/London';
const today = () => localTime(Date.now(), zone).slice(0, 10);

/** Invented calendars and events for the local workspace. */
export async function demoCalendar(origin) {
  const google = await startGoogleCalendar();
  const email = 'member@gmail.com';
  const at = (local) => ({ dateTime: local + ':00', timeZone: zone });
  const event = (calendar, summary, start, minutes, more = {}) => google.store(email, calendar, { summary, start: at(start), end: at(addMinutes(start, minutes, zone)), ...more });
  google.account(email);
  google.addCalendar(email, { id: 'school@group.calendar.google.com', summary: 'School club', accessRole: 'owner', selected: true, backgroundColor: '#33b679' });
  google.addCalendar(email, { id: 'family@group.calendar.google.com', summary: 'Family', accessRole: 'reader', selected: true, backgroundColor: '#8e24aa' });
  google.addCalendar(email, { id: 'neighbour@example.org', summary: 'Neighbour', accessRole: 'freeBusyReader', selected: false, backgroundColor: '#f4511e' });
  const now = localTime(Date.now(), zone);
  const soon = now.slice(0, 10) + (now.slice(11) < '20:00' ? `T${String(Number(now.slice(11, 13)) + 1).padStart(2, '0')}:30` : 'T23:30');
  const tomorrow = addDays(today(), 1);
  const monday = Array.from({ length: 7 }, (_, index) => addDays(today(), index + 1)).find((date) => weekdayOf(date) === 1);
  event(email, 'Dentist', soon, 45, { location: '12 High Street, Exampleton' });
  event('family@group.calendar.google.com', 'Dinner with the Example family', addMinutes(soon, 30, zone), 90);
  event(email, 'Project review', tomorrow + 'T15:00', 60, { location: 'Library, room 2', description: 'Bring the draft poster and the list of open questions.',
    hangoutLink: 'https://meet.google.com/abc-defg-hij', colorId: '5',
    attendees: [{ email, self: true, responseStatus: 'accepted' }, { email: 'sam@example.org', displayName: 'Sam Example', responseStatus: 'needsAction' }] });
  event(email, 'Guitar lesson', monday + 'T17:00', 45, { recurrence: ['RRULE:FREQ=WEEKLY;BYDAY=MO'], colorId: '9' });
  event('school@group.calendar.google.com', 'Chess club', monday + 'T15:30', 60);
  google.store(email, email, { summary: 'Winter fair', start: { date: addDays(tomorrow, 2) }, end: { date: addDays(tomorrow, 3) } });

  return {
    google,
    access: { clientId: calendarClientId, clientSecret: calendarClientSecret, redirectUri: origin + '/api/calendar/callback', endpoints: google.endpoints },
    /** A fixed script in place of a model. Null means this prompt isn't about the calendar. */
    answer(prompt, turns = []) {
      const results = turns.flatMap((turn) => turn.results ?? []).map(({ output }) => JSON.parse(output));
      const found = results.flatMap((result) => result.untrusted_calendar_data?.events ?? []);
      const ref = (title) => found.find((item) => item.title === title)?.ref ?? 'e1';
      const search = (query) => [['search_calendar_events', { query }]];
      const scripts = {
        'What’s on tomorrow?': [[['list_calendar_events', { start_date: tomorrow, end_date: tomorrow }]], 'You have one event tomorrow: **Project review** from 15:00 to 16:00 in the library.'],
        'Add revision tomorrow at 15:30 for an hour': [[['propose_create_event', { title: 'Physics revision', start: tomorrow + 'T15:30', duration_minutes: 60, location: 'Library', reminders: [{ method: 'popup', minutes: 15 }] }]], 'Here is the event. It overlaps with your project review, so check the time first.'],
        'Move the project review to 17:00': [search('Project review'), () => [['propose_update_event', { event: ref('Project review'), start: tomorrow + 'T17:00', location: 'Library, room 4' }]], 'Here is the change.'],
        'Delete my guitar lessons': [search('Guitar lesson'), () => [['propose_delete_event', { event: ref('Guitar lesson'), scope: 'all' }]], 'This would delete the whole series. Check it before you approve.'],
        'Move my club event to 16:00': [[['list_calendar_events', { start_date: monday, end_date: monday }]],
          () => [['propose_update_event', { event: [ref('Chess club'), ref('Guitar lesson')], start: monday + 'T16:00' }]], 'I found two events. Which one do you mean?'],
      };
      const script = scripts[prompt];
      if (!script) return null;
      const step = script[turns.length];
      return typeof step === 'function' ? step() : step ?? 'Done.';
    },
  };
}
