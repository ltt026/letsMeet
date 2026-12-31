import { statusAt } from '../core/scheduler.js';
import test from 'node:test'; import assert from 'node:assert/strict';
import { deliver } from './play.js';
import { understand, newState, reply, person, label, nextMonday, place, invite, decideFor, question, canLock, lockNow, tick } from '../core/engine.js';
import { makeCast } from '../demo/cast.js'; import { SCENARIOS, FIRST } from '../demo/scenarios.js';
const mon = nextMonday(new Date(2026, 11, 30));
const go = (text = '1 hr project meeting next week w/ Maya, Leo, and Sam if he can', edit = c => c) => { const s = newState(edit(makeCast(mon)), mon); deliver(s, 'alex', text); return s; };
const send = (s, id, text) => { if (deliver(s, id, text) === 'read') reply(s, id, understand(s, person(s, id), text).reply); };
const last = (s, id) => person(s, id).chat.at(-1)?.text ?? '';
const lockedAt7 = () => { const s = go(); for (const p of ['alex', 'maya', 'leo']) send(s, p, 'yes'); assert.equal(label(s.locked), 'Thu 7pm'); return s; };

test('nobody else is texted until the organizer is done', () => {
  const s = go(); for (const p of ['maya', 'leo', 'sam']) assert.equal(person(s, p).chat.length, 0);
  send(s, 'alex', 'not friday'); assert.match(last(s, 'maya'), /Thu 7pm to 10pm/); assert.doesNotMatch(last(s, 'maya'), /Fri/);
});
test('one answer each settles it, and Sam is never asked', () => {
  const s = go(); send(s, 'alex', 'yes'); send(s, 'maya', 'both work'); send(s, 'leo', 'nah but after 8 is fine');
  assert.equal(label(s.locked), 'Thu 8pm'); for (const p of ['alex', 'maya', 'leo']) assert.equal(person(s, p).questions, 1);
  assert.equal(person(s, 'sam').questions, 0); assert.match(invite(s), /DTSTART:\d{8}T\d{6}Z/);
});
test('someone who becomes free after it locks: everyone is told', () => {
  const s = lockedAt7(); send(s, 'sam', 'actually i can make it');
  for (const p of ['alex', 'maya', 'leo']) assert.match(last(s, p), /Sam can make it too.*Alex, Maya, Leo and Sam/);
  assert.equal(label(s.locked), 'Thu 7pm');
  send(s, 'sam', "can't make it anymore"); assert.match(last(s, 'maya'), /Sam can't make it anymore\. Still on/);
});
test('a needed person drops out after it locks: organizer decides', () => {
  let s = lockedAt7(); send(s, 'leo', "can't make it anymore"); assert.equal(question(s).type, 'dropped'); assert.equal(label(s.locked), 'Thu 7pm');
  assert.match(last(s, 'maya'), /Leo can't make Thu 7pm anymore\. I've asked Alex/); decideFor(s, true); assert.match(last(s, 'maya'), /Leo can't make it\. Alex is keeping Thu 7pm/); assert.match(last(s, 'leo'), /going ahead without you/);
  s = lockedAt7(); send(s, 'leo', "can't make it anymore"); decideFor(s, false);
  assert.notEqual(label(s.locked ?? 0), 'Thu 8pm', 'rebooked an hour later without asking Leo');
  if (s.locked === null) send(s, 'leo', 'yes'); assert.notEqual(s.locked, null); assert.match(last(s, 'maya'), /New time, was Thu 7pm/);
});
test("can't come at all: organizer is asked, others keep answering, then it locks", () => {
  const s = go(); send(s, 'alex', 'yes'); send(s, 'leo', "i can't come at all"); assert.match(last(s, 'alex'), /Leo can't come at all/);
  send(s, 'maya', 'yes'); assert.equal(s.locked, null); decideFor(s, true); assert.equal(label(s.locked), 'Thu 7pm');
  assert.doesNotMatch(last(s, 'maya'), /Leo/); send(s, 'leo', 'actually i can make it'); assert.match(last(s, 'maya'), /Leo can make it too/);
});
test("can't come at all, organizer cancels: everyone hears", () => {
  const s = go(); send(s, 'alex', 'yes'); send(s, 'leo', 'im out of town'); decideFor(s, false);
  assert.equal(s.phase, 'cancelled'); assert.match(last(s, 'maya'), /is off for next week/);
});
test('not supposed to be in it: removed, organizer told, plan continues', () => {
  const s = go(); send(s, 'alex', 'yes'); send(s, 'maya', 'yes'); send(s, 'leo', "i'm not supposed to be in this meeting");
  assert.ok(person(s, 'alex').chat.some(m => /Leo says they're not part of this/.test(m.text))); assert.notEqual(s.locked, null);
});
test('someone not invited texts in: organizer can add them', () => {
  const s = go('1 hr project meeting next week w/ Maya and Leo'); for (const p of ['alex', 'maya', 'leo']) send(s, p, 'yes');
  send(s, 'sam', 'hey can i come'); assert.equal(question(s).type, 'join'); decideFor(s, true);
  send(s, 'sam', 'yes'); assert.match(last(s, 'maya'), /Sam can make it too/);
});
test('stuck: go without the blocker', () => {
  const s = go(); send(s, 'alex', 'yes'); send(s, 'maya', 'yes'); send(s, 'leo', 'none of them');
  assert.equal(question(s).type, 'stuck'); decideFor(s, true); assert.equal(label(s.locked), 'Thu 7pm');
});
test('no calendars: still one round, and the organizer need not wait for optional people', () => {
  const s = go(undefined, c => c.map(p => ({ ...p, connected: false }))); send(s, 'alex', 'tues after 6 or thurs after 6');
  send(s, 'maya', 'yes'); assert.equal(canLock(s), false); send(s, 'leo', 'yes'); assert.equal(canLock(s), true);
  lockNow(s); assert.notEqual(s.locked, null); assert.match(last(s, 'sam'), /Can you make it\?/);
});
test('a vague reply gets a follow-up, and "yes" confirms it', () => {
  const s = go(); send(s, 'alex', 'yes'); send(s, 'maya', 'yes'); send(s, 'leo', 'idk maybe friday after 3'); assert.match(last(s, 'leo'), /free Fri after 3pm\?/);
  send(s, 'leo', 'yes'); assert.equal(place(s.locked).day, 4);
});
test('silent person: nudged, others told, then the organizer can lock without them', () => {
  const s = go(); send(s, 'alex', 'yes'); send(s, 'maya', 'yes'); assert.match(last(s, 'maya'), /Waiting on Leo/);
  tick(s); assert.match(last(s, 'leo'), /Quick nudge, 2 of 4|Quick nudge/); assert.match(last(s, 'maya'), /Still waiting on Leo.*Thu 7pm is in front/);
  tick(s); assert.equal(question(s).type, 'silent'); decideFor(s, true); assert.equal(label(s.locked), 'Thu 7pm');
  assert.match(last(s, 'leo'), /Can you make it\?/); send(s, 'leo', 'yes'); assert.match(last(s, 'maya'), /Leo can make it too/);
});
test('silent person answers just in time', () => {
  const s = go(); send(s, 'alex', 'yes'); send(s, 'maya', 'yes'); tick(s); tick(s); send(s, 'leo', 'yes');
  assert.equal(s.decisions.length, 0); assert.equal(label(s.locked), 'Thu 7pm');
});
test('only optional people silent: locks on its own', () => {
  const s = go(undefined, c => c.map(p => ({ ...p, connected: false }))); send(s, 'alex', 'thurs after 6'); send(s, 'maya', 'yes'); send(s, 'leo', 'yes');
  assert.equal(s.locked, null); tick(s); tick(s); assert.equal(label(s.locked), 'Thu 6pm');
});
const play = c => { const s = go(c.first || FIRST, x => c.off ? x.map(p => ({ ...p, connected: false })) : x);
  for (const x of c.steps) x === 'skip' ? tick(s) : typeof x === 'string' ? decideFor(s, x === 'yes') : send(s, ...x); return s; };
for (const c of SCENARIOS) test('scenario: ' + c.name, () => {
  const s = play(c); if (process.env.SHOW) console.log('\n## ' + c.name + ' [' + s.phase + ']\n' + s.people.map(p => p.name + ': ' + p.chat.slice(p.organizer ? 2 : 0).map(m => (m.from === 'me' ? '> ' : '') + m.text.replace(/\n/g, ' ')).join(' | ')).join('\n'));
  assert.ok(last(s, c.see));
  for (const p of s.people) for (const m of p.chat) assert.doesNotMatch(m.text, /undefined|null|NaN|7am|without \?|without\./);
});
test('random behaviour never breaks or stalls: skipping time always ends in an answer', () => {
  let seed = 11; const rnd = n => (seed = seed * 16807 % 2147483647) % n;
  const says = ['yes', 'no', '1', 'not friday', 'thurs after 8', 'only friday', "can't make it anymore", "i can't come at all", 'not in this group', 'idk maybe friday', 'thanks', 'free after 4 except tues', 'actually i can make it', 'cant thurs', 'STOP', 'START', 'add sam', 'remove leo', 'make it 30 min', 'can we do 2 hours instead', 'where is it', 'who is coming', 'let me check', 'cancel', 'lock it in', '1 hr dinner with Maya', 'depends on my roommate', '👍🏽', ''];
  for (let g = 0; g < 4000; g++) {
    const s = go(g % 2 ? FIRST : '1 hr meeting w/ Maya and Leo', c => c.map(p => ({ ...p, connected: rnd(4) > 0 })));
    for (let i = 0; i < 12; i++) { if (s.decisions.length && rnd(2)) decideFor(s, !!rnd(2)); else if (!rnd(5)) tick(s); else send(s, s.people[rnd(4)].id, says[rnd(says.length)]); }
    // now the others go silent and the organizer just agrees to everything
    for (let i = 0; i < 40 && s.phase !== 'locked' && s.phase !== 'cancelled'; i++) { if (s.decisions.length) decideFor(s, true); else if (person(s, 'alex').asked) send(s, 'alex', 'yes'); else if (s.phase === 'start') break; else if (s.phase === 'organizer' || !s.people.some(p => p.asked)) send(s, 'alex', 'any day after 9am'); else tick(s); }
    assert.ok(['locked', 'cancelled', 'start'].includes(s.phase), `game ${g} stalled in ${s.phase} ` + JSON.stringify([s.decisions, s.options.length, s.people.map(p => [p.id, p.invited, p.out, p.required, !!p.asked, p.chat.slice(-5).map(m => m.text.slice(0, 110))])], null, 1));
    if (s.phase === 'locked') for (const p of s.people) if (p.invited && !p.out && p.organizer) assert.ok(['yes', 'maybe'].includes(statusAt(p, s.locked, s.length)), 'organizer missing: ' + JSON.stringify(s.people[0].chat.slice(-9).map(m => m.text)));
  }
});
