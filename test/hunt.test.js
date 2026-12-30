// Bugs found by adversarial testing. Each test states the correct behaviour, so none of them can come back.
import { test, describe } from 'node:test'; import assert from 'node:assert/strict';
import * as bot from '../engine.js';
import { read } from '../parser.js'; import { makeCast } from '../cast.js'; import { statusAt } from '../scheduler.js'; import { busyFromICS } from '../calendar.js';
const { person, label, question } = bot, mon = bot.nextMonday(new Date(2026, 11, 30)), FIRST = '1 hr project meeting next week w/ Maya, Leo, and Sam if he can', TRIO = '1 hr meeting with Maya and Leo';
const noCalendars = c => c.map(p => ({ ...p, connected: false }));
const go = (text = FIRST, edit = c => c) => { const s = bot.newState(edit(makeCast(mon)), mon); bot.route(s, 'alex', text); return s; };
const send = (s, id, text) => { if (bot.route(s, id, text) === 'read') bot.reply(s, id, read(text, bot.context(s, person(s, id))).reply); };
const all = (s, id) => person(s, id).chat.filter(m => m.from === 'bot').map(m => m.text), last = (s, id) => all(s, id).at(-1) ?? '';
const yes = (s, ...ids) => { for (const id of ids) send(s, id, 'yes'); return s; };
const locked = (text = FIRST, edit) => { const s = yes(go(text, edit), 'alex', 'maya', 'leo'); assert.notEqual(s.locked, null, 'setup: should be locked'); return s; };
// What the bot texted this person while fn ran.
const during = (s, id, fn) => { const n = all(s, id).length; fn(); return all(s, id).slice(n); };
const waitTwice = s => { bot.tick(s); bot.tick(s); assert.equal(question(s)?.type, 'silent', 'setup: organizer should be asked about the silent person'); };

describe('Locked at a time someone needed cannot make', () => {
  test('I said I have to leave at 7:45 and it was locked for 7 to 8 anyway', () => {
    const s = go('1 hr meeting thurs 7-8pm with Maya and Leo'); send(s, 'alex', 'yes'); send(s, 'maya', 'yes but i have to leave by 7:45'); send(s, 'leo', 'yes');
    assert.equal(s.locked, null, `locked for ${label(s.locked ?? 0)}`);
  });
  test('organizer says they are out, and it locks with them in it before they answer "cancel it?"', () => {
    const s = go(); yes(s, 'alex', 'maya'); send(s, 'alex', 'count me out'); assert.equal(question(s).type, 'cancel'); send(s, 'leo', 'yes');
    assert.equal(s.locked, null); assert.ok(!all(s, 'maya').some(t => /Locked in/.test(t)));
  });
  test('organizer drops out while another question is waiting: it is read as "no" to that question', () => {
    const s = locked(TRIO), was = s.locked; send(s, 'sam', 'can i come'); assert.equal(question(s).type, 'join'); send(s, 'alex', "can't make it anymore");
    assert.notEqual(s.locked, was, 'still on for the time Alex just said they cannot make'); assert.ok(person(s, 'alex').said.some(x => x.kind === 'busy'), 'nothing recorded');
  });
});
describe('Organizer questions that are stale, hidden or misapplied', () => {
  test('two needed people drop out and it moves: organizer is then told the second one cannot make the NEW time', () => {
    const s = locked(TRIO); send(s, 'leo', "can't make it anymore"); send(s, 'maya', "can't make it anymore"); bot.decideFor(s, false); // find a new time
    assert.equal(label(s.locked), 'Thu 8pm'); assert.equal(statusAt(person(s, 'maya'), s.locked, s.length), 'yes', 'setup: Maya can make the new time');
    assert.ok(!all(s, 'alex').some(t => /Maya can't make Thu 8pm/.test(t)), last(s, 'alex')); assert.equal(s.decisions.length, 0);
  });
  test('needed person who blocked every time finds one that works: plan still waits on "go without them?"', () => {
    const s = go(); yes(s, 'alex', 'maya'); send(s, 'leo', 'none of them'); assert.equal(question(s).type, 'stuck'); send(s, 'leo', 'actually thurs after 8 works');
    assert.equal(question(s), null, 'still asking: ' + question(s)?.text[0]); assert.equal(label(s.locked), 'Thu 8pm');
  });
  test('needed person is out, organizer changes the length first: it locks without them and never gets a decision', () => {
    const s = go(); send(s, 'alex', 'yes'); send(s, 'leo', 'count me out'); assert.equal(question(s).type, 'out'); send(s, 'alex', 'make it 30 min'); send(s, 'maya', 'yes');
    assert.equal(question(s)?.type, 'out'); assert.equal(s.locked, null);
  });
  test('organizer taps "Lock in Thu 7pm" and it locks Friday instead', () => {
    const s = go(); yes(s, 'alex', 'maya'); waitTwice(s); assert.equal(question(s).text[1], 'Lock in Thu 7pm'); send(s, 'maya', 'not thursday');
    const offered = all(s, 'alex').findLast(t => /Lock it in without waiting/.test(t)).match(/(\w{3} \d+[ap]m) works/)[1];
    if (question(s)) bot.decideFor(s, true);
    assert.ok(s.locked === null || label(s.locked) === offered, `agreed to ${offered}, got ${label(s.locked ?? 0)}`);
  });
  test('first question resolves itself: organizer never sees the next one, and their "yes" answers it blind', () => {
    const s = locked(TRIO); send(s, 'leo', "can't make it anymore"); send(s, 'sam', 'can i come'); send(s, 'leo', 'i can make it');
    assert.equal(question(s).type, 'join'); assert.ok(all(s, 'alex').some(t => /Sam texted me but isn't on the list/.test(t)));
  });
  test('organizer locks without a silent person and is not told that someone else needed is out', () => {
    const s = go('1 hr meeting with Maya, Leo and Sam', noCalendars); yes(s, 'alex', 'sam'); waitTwice(s); send(s, 'maya', 'count me out'); bot.decideFor(s, true);
    assert.ok(all(s, 'alex').some(t => /Maya can't (come|make)/.test(t)), 'last text to Alex: ' + last(s, 'alex'));
  });
  test('organizer says "yes" to new times and an older question gets the yes', () => {
    const s = go(TRIO, noCalendars); send(s, 'alex', 'yes'); send(s, 'sam', 'can i come'); send(s, 'leo', 'none of them');
    assert.match(last(s, 'alex'), /Which of these could you do/); send(s, 'alex', 'yes'); assert.equal(person(s, 'sam').invited, false, 'Sam was added');
  });
  test('"lock it in" is refused right after the bot asks "Lock it in without waiting?"', () => {
    const s = go(); yes(s, 'alex', 'maya'); waitTwice(s); send(s, 'alex', 'lock it in'); assert.equal(label(s.locked ?? 0), 'Thu 7pm', last(s, 'alex')); assert.notEqual(s.locked, null);
  });
  test('organizer makes it 30 min, then is asked "can it be 30 min instead of 30 min?"', () => {
    const s = locked(); send(s, 'maya', 'can we do 30 min instead?'); send(s, 'alex', 'make it 30 min'); assert.equal(s.length, 30 * 6e4); bot.tick(s);
    assert.ok(!all(s, 'alex').some(t => /30 min instead of 30 min/.test(t)), last(s, 'alex'));
  });
  test('someone asks to join, then texts STOP: organizer is told they were added', () => {
    const s = locked(TRIO); send(s, 'sam', 'can i come'); send(s, 'sam', 'stop'); if (question(s)) bot.decideFor(s, true);
    assert.ok(!all(s, 'alex').some(t => /Added Sam/.test(t))); assert.equal(person(s, 'sam').invited, false);
  });
});
describe('People who are not told', () => {
  test('meeting gets longer and loses its time: a confirmed guest is never told the time is off', () => {
    const s = go('1 hr meeting fri after 3 with Maya and Leo'); send(s, 'alex', 'yes'); send(s, 'maya', 'fri 3-4pm'); send(s, 'leo', 'yes'); assert.equal(label(s.locked), 'Fri 3pm');
    const got = during(s, 'leo', () => send(s, 'alex', 'make it 2 hours')); assert.equal(s.locked, null); assert.ok(got.length > 0, 'Leo got nothing and still has: ' + last(s, 'leo'));
  });
  test('organizer is left meeting alone and told it is "still on"', () => {
    const s = go('1 hr dinner with Maya if she can'); yes(s, 'alex', 'maya'); assert.notEqual(s.locked, null); send(s, 'maya', "can't make it anymore");
    assert.doesNotMatch(last(s, 'alex'), /Still on/); assert.equal(s.phase, 'cancelled');
  });
  test('locked without a silent guest, who then says no: organizer never hears', () => {
    const s = go('1 hr meeting with Maya'); send(s, 'alex', 'yes'); waitTwice(s); bot.decideFor(s, true); assert.match(last(s, 'maya'), /Can you make it\?/);
    assert.ok(during(s, 'alex', () => send(s, 'maya', 'no')).length > 0, 'Alex still believes: ' + last(s, 'alex'));
  });
  test('removed, added back, says yes: the others still think they are not coming', () => {
    const s = locked(); send(s, 'alex', 'remove leo'); send(s, 'alex', 'add leo'); assert.match(last(s, 'leo'), /Can you make it/); send(s, 'leo', 'yes');
    assert.match(last(s, 'maya'), /Leo can make it/); assert.match(last(s, 'alex'), /Leo can make it/);
  });
  test('guest asks for a shorter meeting, organizer agrees, guest is never told', () => {
    const s = go(); yes(s, 'alex', 'maya'); send(s, 'maya', 'can we do 30 min instead?'); assert.ok(during(s, 'maya', () => bot.decideFor(s, true)).length > 0);
  });
});
describe('Answers that are lost', () => {
  test('I said yes to "Can you make it?" but it confirmed an older guess instead', () => {
    const s = go('1 hr meeting with Maya and Sam if he can', noCalendars); send(s, 'alex', 'tues after 6 or thurs after 6'); send(s, 'maya', 'yes'); send(s, 'sam', 'idk maybe thurs after 6'); send(s, 'alex', 'lock it in');
    assert.equal(label(s.locked), 'Tue 6pm'); assert.match(last(s, 'sam'), /Can you make it\?/); send(s, 'sam', 'yes'); assert.match(last(s, 'sam'), /You're in for Tue 6pm/);
  });
  test('my yes is dropped because someone else blocked every time a moment earlier', () => {
    const s = go(); send(s, 'alex', 'yes'); send(s, 'leo', 'none of them'); assert.match(last(s, 'maya'), /Which of these really work/); send(s, 'maya', 'yes'); // told "You're all set"
    const again = during(s, 'maya', () => bot.decideFor(s, true)); assert.ok(!again.some(t => /Those times fell through/.test(t)), 'asked again: ' + again); assert.equal(label(s.locked ?? 0), 'Thu 7pm'); assert.notEqual(s.locked, null);
  });
});
describe('Asked too early, or never', () => {
  test('organizer has not picked new times yet, but guests get asked and then it waits forever', () => {
    const s = go(TRIO, noCalendars); send(s, 'alex', 'yes'); send(s, 'leo', 'none of them'); assert.equal(s.phase, 'organizer');
    yes(s, 'maya'); assert.equal(s.phase, 'organizer', 'moved on without Alex; Leo got: ' + last(s, 'leo'));
    yes(s, 'maya', 'leo'); assert.ok(during(s, 'alex', () => { for (let i = 0; i < 4; i++) bot.tick(s); }).length > 0, 'nobody reminds Alex');
  });
  test('nudge on Friday morning offers Thursday night', () => {
    const s = go(); send(s, 'alex', 'yes'); bot.tick(s, bot.at(mon, 4, 9)); assert.match(last(s, 'maya'), /nudge/i); assert.doesNotMatch(last(s, 'maya'), /Thu/);
  });
});
describe('Told something false', () => {
  test('second plan is cancelled before anyone heard of it, and a guest from the last plan is told it is off', () => {
    const s = locked(); send(s, 'alex', 'cancel'); send(s, 'alex', '1 hr dinner with Maya'); assert.deepEqual(during(s, 'maya', () => send(s, 'alex', 'cancel')), []);
  });
  test('organizer removes someone who was never on it: everyone is told they "aren\'t on it anymore"', () => {
    const s = locked(TRIO); const got = during(s, 'maya', () => send(s, 'alex', 'remove sam')); assert.match(all(s, 'alex').join(), /Sam isn't on it\./); assert.deepEqual(got, []);
  });
  test('"let me check" is reported to the organizer as an answer', () => {
    const s = go(); yes(s, 'alex', 'maya'); waitTwice(s); send(s, 'leo', 'let me check'); assert.ok(person(s, 'leo').asked); assert.doesNotMatch(last(s, 'alex'), /Leo just answered/);
  });
  test('"open on everyone\'s calendars" lists a time an optional guest is working', () => {
    const s = go(), sam = person(s, 'sam'), t = last(s, 'alex'); assert.ok(sam.calendar.some(e => person(s, 'alex').asked.some(w => e.start < w.end && e.end > w.start)));
    assert.doesNotMatch(t, /open on everyone's calendars/);
  });
  test('"your calendar looks open then" about hours my calendar says I am in class', () => {
    const s = go('1 hr meeting tues with Leo and Sam if he can'); send(s, 'alex', 'yes'); const sam = person(s, 'sam'); assert.ok(sam.asked);
    assert.ok(!/calendar looks open/.test(last(s, 'sam')) || !sam.asked.some(w => sam.calendar.some(e => e.start < w.end && e.end > w.start)), last(s, 'sam'));
  });
  test('locking with only the organizer in says "Meeting with ."', () => {
    const s = go('1 hr meeting with Maya'); send(s, 'alex', 'yes'); waitTwice(s); bot.decideFor(s, true); assert.doesNotMatch(all(s, 'alex').join('\n'), /with \./);
  });
});
describe('Calendar invites and files', () => {
  test('cancelled while looking for a new time: the old event stays on calendars', () => {
    const s = locked('1 hr meeting thurs 7-8pm with Maya and Leo'), old = bot.invite(s).match(/DTSTART:(.*)/)[1]; send(s, 'leo', "can't make it anymore"); bot.decideFor(s, false); assert.equal(s.locked, null); send(s, 'alex', 'cancel');
    assert.equal(person(s, 'maya').chat.at(-1).invite, true, 'Maya gets no cancelled invite'); assert.equal(bot.invite(s).match(/DTSTART:(.*)/)[1], old);
  });
  const from = Date.UTC(2027, 0, 4), to = Date.UTC(2027, 0, 9), starts = (...e) => busyFromICS(['BEGIN:VCALENDAR', 'BEGIN:VEVENT', ...e, 'END:VEVENT', 'END:VCALENDAR'].join('\n'), from, to).busy.map(b => new Date(b.start).toISOString().slice(5, 16));
  test('every-other-week class on a Sunday-start calendar lands on the wrong week', () => // weeks of Dec 20 and Jan 3
    assert.deepEqual(starts('UID:1', 'DTSTART:20261220T100000Z', 'DTEND:20261220T110000Z', 'RRULE:FREQ=WEEKLY;WKST=SU;INTERVAL=2;BYDAY=SU,TU'), ['01-05T10:00']));
  test('Outlook calendar from a zone not in the short list is read at the wrong hour, with no warning', () =>
    assert.deepEqual(starts('UID:1', 'DTSTART;TZID=Korea Standard Time:20270105T100000', 'DTEND;TZID=Korea Standard Time:20270105T110000'), ['01-05T01:00']));
});
