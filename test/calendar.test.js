import test from 'node:test'; import assert from 'node:assert/strict';
import { busyFromICS } from '../calendar.js';
const from = Date.UTC(2027, 0, 4), to = Date.UTC(2027, 0, 9);
const cal = (...ev) => ['BEGIN:VCALENDAR', ...ev.flatMap(e => ['BEGIN:VEVENT', ...e, 'END:VEVENT']), 'END:VCALENDAR'].join('\r\n');
const starts = (...ev) => busyFromICS(cal(...ev), from, to).busy.map(b => new Date(b.start).toISOString().slice(5, 16));
test('weekly class in its own time zone', () => assert.deepEqual(
  starts(['UID:1', 'DTSTART;TZID=America/Chicago:20260824T100000', 'DTEND;TZID=America/Chicago:20260824T105000', 'RRULE:FREQ=WEEKLY;BYDAY=MO,WE,FR']),
  ['01-04T16:00', '01-06T16:00', '01-08T16:00']));
test('repeats respect the end date, count and every-other-week', () => {
  const e = r => ['UID:1', 'DTSTART:20261228T100000Z', 'DTEND:20261228T110000Z', 'RRULE:' + r];
  assert.equal(starts(e('FREQ=WEEKLY;UNTIL=20270101T000000Z')).length, 0);
  assert.equal(starts(e('FREQ=WEEKLY;COUNT=2')).length, 1); assert.equal(starts(e('FREQ=WEEKLY;COUNT=1')).length, 0);
  assert.equal(starts(e('FREQ=WEEKLY;INTERVAL=2')).length, 0); assert.equal(starts(e('FREQ=DAILY')).length, 5);
});
test('skipped and moved events', () => assert.deepEqual(starts(
  ['UID:1', 'DTSTART:20261228T100000Z', 'DTEND:20261228T110000Z', 'RRULE:FREQ=DAILY', 'EXDATE:20270105T100000Z'],
  ['UID:1', 'RECURRENCE-ID:20270106T100000Z', 'DTSTART:20270106T150000Z', 'DTEND:20270106T160000Z']), ['01-04T10:00', '01-06T15:00', '01-07T10:00', '01-08T10:00']));
test('all-day, free and cancelled events are ignored; alarms do not confuse it', () => assert.equal(starts(
  ['DTSTART;VALUE=DATE:20270105'], ['DTSTART:20270105T100000Z', 'DTEND:20270105T110000Z', 'TRANSP:TRANSPARENT'], ['DTSTART:20270105T100000Z', 'DTEND:20270105T110000Z', 'STATUS:CANCELLED'],
  ['DTSTART:20270105T120000Z', 'BEGIN:VALARM', 'DURATION:PT5M', 'END:VALARM', 'DURATION:PT1H']).length, 1));
test('rejects other files', () => assert.throws(() => busyFromICS('hello', from, to)));
