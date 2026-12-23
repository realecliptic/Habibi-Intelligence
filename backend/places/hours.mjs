const WEEK = 7 * 1440;
const DAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const clock = (minutes) => `${String(Math.floor(minutes % 1440 / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/** Reads the common forms of an OpenStreetMap opening_hours value. Anything it isn't sure about counts as unknown. */
export function readOpeningHours(value) {
  if (typeof value !== 'string' || value.length > 300) return;
  if (value.trim() === '24/7') return [{ open: { day: 0, minutes: 0 }, close: null }];
  const week = new Map();
  for (const rule of value.split(';').map((part) => part.trim()).filter(Boolean)) {
    if (/^(?:PH|SH)\b[^;]*$/u.test(rule)) continue;
    const [, names, times] = /^((?:Mo|Tu|We|Th|Fr|Sa|Su)(?:[-, ](?:Mo|Tu|We|Th|Fr|Sa|Su|PH))*)?\s*(off|closed|\d{1,2}:\d{2}-\d{1,2}:\d{2}(?:\s*,\s*\d{1,2}:\d{2}-\d{1,2}:\d{2})*)$/u.exec(rule) ?? [];
    if (!times) return;
    const chosen = names ? names.split(/[, ]+/u).filter((part) => part !== 'PH').flatMap((part) => {
      const [from, to = from] = part.split('-').map((name) => DAYS.indexOf(name));
      if (from < 0 || to < 0) return [NaN];
      return Array.from({ length: (to - from + 7) % 7 + 1 }, (_, index) => (from + index) % 7);
    }) : [0, 1, 2, 3, 4, 5, 6];
    if (chosen.some(Number.isNaN)) return;
    const spans = /^\d/u.test(times) ? times.split(',').map((span) => span.trim().split('-').map((time) => {
      const [hours, minutes] = time.split(':').map(Number);
      return hours <= 26 && minutes < 60 ? hours * 60 + minutes : NaN;
    })) : [];
    if (spans.flat().some(Number.isNaN)) return;
    for (const day of chosen) week.set(day, spans);
  }
  if (!week.size) return;
  return [...week].flatMap(([day, spans]) => spans.map(([from, to]) => {
    const end = to <= from ? to + 1440 : to;
    return { open: { day, minutes: from }, close: { day: (day + Math.floor(end / 1440)) % 7, minutes: end % 1440 } };
  }));
}

const spans = (periods) => periods.map(({ open, close }) => {
  const start = open.day * 1440 + open.minutes;
  const end = close.day * 1440 + close.minutes;
  return [start, end > start ? end : end + WEEK];
});
const always = (periods) => periods.length === 1 && !periods[0].close;

/** Minutes of the week, counted from Sunday, for a local date and time. */
export function weekMinute(local) {
  return new Date(local.slice(0, 10) + 'T00:00Z').getUTCDay() * 1440 + Number(local.slice(11, 13)) * 60 + Number(local.slice(14, 16));
}

export function isOpen(periods, minute) {
  if (always(periods)) return true;
  if (periods.some(({ close }) => !close)) return;
  return spans(periods).some(([start, end]) => (minute >= start && minute < end) || (minute + WEEK >= start && minute + WEEK < end));
}

export function openingState(periods, minute) {
  if (always(periods)) return { now: true, always: true };
  const now = isOpen(periods, minute);
  if (now === undefined) return;
  let until;
  if (now) {
    until = minute;
    // Spans that touch, such as before and after midnight, count as one.
    for (let step = 0; step < 14; step += 1) {
      const next = spans(periods).flatMap(([start, end]) => [[start, end], [start - WEEK, end - WEEK], [start + WEEK, end + WEEK]]).find(([start, end]) => until >= start && until < end);
      if (!next) break;
      until = next[1];
      if (until - minute >= WEEK) return { now: true, always: true };
    }
    return { now, until: clock(until) };
  }
  const starts = spans(periods).map(([start]) => (start - minute + WEEK) % WEEK).sort((a, b) => a - b);
  return { now, ...(starts.length && starts[0] < 1440 && { opens: clock(minute + starts[0]) }) };
}
