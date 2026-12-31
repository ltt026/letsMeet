// A second round of adversarial testing. Each test states the correct behaviour, so none of these bugs can come back.
import { test, describe } from 'node:test'; import assert from 'node:assert/strict';
import * as bot from '../core/engine.js';
import { read } from '../core/parser.js'; import { makeCast } from '../demo/cast.js'; import { statusAt } from '../core/scheduler.js';
import { deliver } from './play.js';
const { person, label, question } = bot, mon = bot.nextMonday(new Date(2026, 11, 30)), FIRST = '1 hr project meeting next week w/ Maya, Leo, and Sam if he can', TRIO = '1 hr meeting with Maya and Leo';
const noCalendars = c => c.map(p => ({ ...p, connected: false }));
const go = (text = FIRST, edit = c => c) => { const s = bot.newState(edit(makeCast(mon)), mon); deliver(s, 'alex', text); return s; };
const send = (s, id, text) => { if (deliver(s, id, text) === 'read') bot.reply(s, id, read(text, bot.context(s, person(s, id))).reply); };
const all = (s, id) => person(s, id).chat.filter(m => m.from === 'bot').map(m => m.text), last = (s, id) => all(s, id).at(-1) ?? '';
const yes = (s, ...ids) => { for (const id of ids) send(s, id, 'yes'); return s; };
const locked = (text = FIRST, edit) => { const s = yes(go(text, edit), 'alex', 'maya', 'leo'); assert.notEqual(s.locked, null, 'setup: should be locked'); return s; };
// What the bot texted this person while fn ran.
const during = (s, id, fn) => { const n = all(s, id).length; fn(); return all(s, id).slice(n); };
const waitTwice = s => { bot.tick(s); bot.tick(s); assert.equal(question(s)?.type, 'silent', 'setup: organizer should be asked about the silent person'); };

const at = (day, h) => bot.at(mon, day, h), can = (s, id, day, h) => statusAt(person(s, id), at(day, h), s.length);
const onlySam = c => c.map(p => ({ ...p, connected: p.id === 'sam' }));

describe('Booked at the wrong time', () => {
  test('time passes, the hidden list is renumbered, and "2" books a day I did not pick', () => {
    const s = go(TRIO, noCalendars); send(s, 'alex', 'tues after 6, thurs after 6, fri after 6'); send(s, 'maya', 'yes');
    bot.tick(s, at(0, 9)); assert.match(last(s, 'leo'), /2\. Thu 6pm/); // the last list Leo ever gets
    assert.deepEqual(during(s, 'leo', () => bot.tick(s, at(2, 9))), []); send(s, 'leo', '2');
    assert.equal(label(s.locked ?? 0), 'Thu 6pm');
  });
  test('I add a second number after answering, and it is read against a list I never saw', () => {
    const s = go(FIRST, onlySam); send(s, 'alex', 'tues after 6, thurs after 6, fri after 6'); assert.match(last(s, 'sam'), /1\. Tue 6pm to 10pm\n2\. Fri 6pm to 10pm$/);
    send(s, 'sam', '1'); send(s, 'sam', '2'); assert.equal(can(s, 'sam', 3, 18), 'no', 'Sam is at work Thursday but was put down as free: ' + last(s, 'sam')); assert.equal(can(s, 'sam', 4, 18), 'yes');
  });
  test('locks at a time the silent guest is busy, though an equally good time is open for them', () => {
    const s = go('1 hr meeting fri with Leo, and Maya if she can'); yes(s, 'alex', 'leo'); assert.match(last(s, 'maya'), /1\. Fri 3pm to 5pm$/);
    send(s, 'alex', 'lock it in'); assert.equal(label(s.locked ?? 0), 'Fri 3pm', 'Maya got: ' + last(s, 'maya'));
  });
  test('organizer agrees to "Thu 7pm, without Leo" after Thursday has gone, and it locks Friday unasked', () => {
    const s = go(); send(s, 'alex', 'yes'); send(s, 'leo', 'none of them'); send(s, 'maya', 'yes'); assert.equal(question(s).type, 'stuck');
    bot.tick(s, at(4, 9)); const offered = last(s, 'alex').match(/closest is (\w{3} \d+[ap]m)/)?.[1]; if (question(s)) bot.decideFor(s, true);
    assert.ok(s.locked === null || label(s.locked) === offered, `agreed to ${offered}, got ${label(s.locked ?? 0)}`);
  });
  test('I ignored "is that free Fri?", got the full list again, and my "yes" to it only counts Friday', () => {
    const s = go(TRIO, noCalendars); send(s, 'alex', 'thurs after 6, fri after 6'); send(s, 'maya', 'yes'); send(s, 'leo', 'idk maybe friday'); assert.match(last(s, 'leo'), /free Fri\?/);
    bot.tick(s); assert.match(last(s, 'leo'), /Any of these work\?\n1\. Thu/); send(s, 'leo', 'yes'); assert.equal(can(s, 'leo', 3, 18), 'yes', `locked ${label(s.locked ?? 0)}`);
  });
});
describe('A change of plans that is not heard', () => {
  test('locked for Thursday, I text "i can only do friday now", and I am told I am already in for Thursday', () => {
    const s = locked(TRIO); assert.equal(label(s.locked), 'Thu 7pm'); send(s, 'maya', 'i can only do friday now');
    assert.doesNotMatch(last(s, 'maya'), /already in for Thu/); assert.equal(question(s)?.type, 'dropped');
  });
});
describe('Dead ends', () => {
  test('plan limited to Thursday: organizer is asked for "a time that could work", and every other day is ignored', () => {
    const s = go('1 hr meeting thurs 7-8pm with Maya and Leo'); send(s, 'alex', 'no'); assert.match(last(s, 'alex'), /Tell me a time that could work/);
    send(s, 'alex', 'friday 3-5pm'); assert.doesNotMatch(last(s, 'alex'), /don't have any time open/); assert.match(last(s, 'maya'), /Fri 3pm to 5pm/);
  });
  test('the only guest is optional and offers another day: cancelled on the spot', () => {
    const s = go('1 hr dinner with Maya if she can', noCalendars); send(s, 'alex', 'tues after 6, thurs after 6'); send(s, 'maya', 'only friday');
    assert.notEqual(s.phase, 'cancelled', 'Alex got: ' + all(s, 'alex').slice(-2).join(' | '));
  });
  test('organizer drops out, then takes it back: the plan stays frozen on "Cancel it?"', () => {
    const s = go(TRIO); yes(s, 'alex', 'maya'); send(s, 'alex', 'count me out'); assert.equal(question(s).type, 'cancel'); send(s, 'alex', 'actually i can make it'); send(s, 'leo', 'yes');
    assert.equal(question(s), null, 'still asking: ' + question(s)?.text[0]); assert.notEqual(s.locked, null);
  });
  test('organizer plans "next week" after the last meeting happened, and is offered what is left of this week', () => {
    const s = locked(TRIO); bot.tick(s, at(3, 21)); assert.equal(s.phase, 'done'); send(s, 'alex', '1 hr dinner next week with Maya');
    for (const w of person(s, 'alex').asked ?? []) assert.ok(w.start >= at(7, 0), `offered ${new Date(w.start).toDateString()} on ${new Date(at(3, 21)).toDateString()}`);
  });
});
describe('Told something false', () => {
  test('Leo drops out while "Add Sam?" is waiting: Maya is told Alex was asked, but Alex never hears', () => {
    const s = locked(TRIO); send(s, 'sam', 'can i come'); send(s, 'leo', "can't make it anymore"); assert.match(last(s, 'maya'), /I've asked Alex/); bot.tick(s); bot.tick(s);
    assert.ok(all(s, 'alex').some(t => /Leo can't make/.test(t)), 'last text to Alex: ' + last(s, 'alex'));
  });
  test('Leo has to leave early, so Alex makes it shorter: Leo now fits, but is told it is going ahead without him', () => {
    const s = locked(TRIO); send(s, 'leo', 'have to leave by 7:30'); assert.equal(question(s).type, 'dropped'); send(s, 'alex', 'make it 30 min'); assert.match(last(s, 'leo'), /Your invite is updated/);
    if (question(s)) bot.decideFor(s, true); assert.equal(can(s, 'leo', 3, 19), 'yes'); assert.ok(!all(s, 'leo').some(t => /going ahead without you/.test(t)), last(s, 'leo'));
  });
  test('I said I am coming and was asked which times: it locks before I answer and says I look busy', () => {
    const s = go('1 hr meeting thurs after 6 with Maya, and Sam if he can'); send(s, 'alex', 'yes'); send(s, 'sam', 'im coming'); assert.ok(person(s, 'sam').asked); send(s, 'maya', 'yes');
    assert.doesNotMatch(last(s, 'sam'), /Looks like you're busy/);
  });
  test('"your calendar had you busy" to someone with no calendar connected', () => {
    const s = go(TRIO, noCalendars); send(s, 'maya', 'im coming'); assert.doesNotMatch(all(s, 'maya').join('\n'), /calendar had you busy/);
  });
  test('guest is asked about times the organizer has not agreed to yet', () => {
    const s = go(); assert.equal(s.phase, 'organizer'); send(s, 'sam', 'im coming'); assert.equal(person(s, 'sam').asked, null, 'Sam got: ' + last(s, 'sam'));
  });
  test('organizer is told someone is "back in" when they only offered a day it is not on', () => {
    const s = go(TRIO); send(s, 'alex', 'yes'); send(s, 'leo', 'count me out'); send(s, 'maya', 'yes'); bot.decideFor(s, true); assert.equal(label(s.locked), 'Thu 7pm');
    send(s, 'leo', 'actually only friday works'); assert.notEqual(can(s, 'leo', 3, 19), 'yes'); assert.ok(!all(s, 'alex').some(t => /Leo is back in/.test(t)), last(s, 'alex'));
  });
  test('removed and added back: "Those times fell through", above the very same times', () => {
    const s = go(); send(s, 'alex', 'yes'); send(s, 'alex', 'remove leo'); send(s, 'alex', 'add leo'); assert.match(last(s, 'leo'), /Thu 7pm to 10pm/); assert.doesNotMatch(last(s, 'leo'), /fell through/);
  });
  test('I said only Friday, then I am told Thursday is in front, "so keep it free"', () => {
    const s = go(FIRST, noCalendars); send(s, 'alex', 'thurs after 6, fri after 6'); send(s, 'maya', 'thurs after 6'); send(s, 'sam', 'only friday'); assert.equal(can(s, 'sam', 3, 18), 'no');
    assert.doesNotMatch(during(s, 'sam', () => bot.tick(s)).join(), /Thu 6pm is in front, so keep it free/);
  });
  test('"lock it in" is refused because "someone you need hasn\'t confirmed", when everyone needed has', () => {
    const s = go('1 hr meeting with Maya, and Leo if he can', noCalendars); send(s, 'alex', 'thurs after 6, fri after 6'); send(s, 'maya', 'yes'); assert.equal(bot.canLock(s), true); send(s, 'sam', 'can i come');
    send(s, 'alex', 'lock it in'); assert.doesNotMatch(last(s, 'alex'), /Someone you need hasn't confirmed/);
  });
  test('the only guest leaves: organizer is told nobody else had been texted', () => {
    const s = go('1 hr meeting with Maya'); send(s, 'alex', 'yes'); assert.ok(all(s, 'maya').length); send(s, 'alex', 'remove maya'); assert.doesNotMatch(last(s, 'alex'), /Nobody else had been texted/);
  });
  test('"I\'ve let the others know" when nobody was told', () => {
    const s = go('1 hr meeting with Maya'); send(s, 'alex', 'yes'); waitTwice(s); bot.decideFor(s, true); const got = during(s, 'maya', () => send(s, 'alex', 'running 10 min late'));
    assert.ok(got.length || !/let the others know/.test(last(s, 'alex')), last(s, 'alex'));
  });
});
describe('Time has passed', () => {
  test('late joiner is asked on Friday about Thursday', () => {
    const s = go(); yes(s, 'alex', 'maya'); bot.tick(s, at(4, 9)); send(s, 'sam', 'im coming'); assert.match(last(s, 'sam'), /Fri 3pm/); assert.doesNotMatch(last(s, 'sam'), /Thu/);
  });
});
describe('Asked for a different length', () => {
  test('two guests ask for 30 min and the organizer agrees: only the first is told', () => {
    const s = go(); yes(s, 'alex', 'maya'); send(s, 'maya', 'can we do 30 min instead?'); send(s, 'leo', 'can we do 30 min instead?'); assert.match(last(s, 'leo'), /I'll ask Alex/);
    assert.ok(during(s, 'leo', () => bot.decideFor(s, true)).length > 0, 'Leo still waits on: ' + last(s, 'leo'));
  });
  test('guest asks for the length it already is: organizer is asked "1 hour instead of 1 hour?"', () => {
    const s = go(); send(s, 'alex', 'yes'); send(s, 'maya', 'can we do 1 hour instead?'); assert.ok(!all(s, 'alex').some(t => /1 hour instead of 1 hour/.test(t)), last(s, 'alex'));
  });
});
describe('Calendar invites', () => {
  test('taken off a locked meeting, then it is cancelled: the event never leaves my calendar', () => {
    const s = locked(TRIO); assert.equal(person(s, 'leo').holds, true); const n = person(s, 'leo').chat.length; send(s, 'alex', 'remove leo'); send(s, 'alex', 'cancel');
    assert.ok(person(s, 'leo').chat.slice(n).some(m => m.invite), 'no invite update with: ' + last(s, 'leo'));
  });
});
