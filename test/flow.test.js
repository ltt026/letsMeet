import test from 'node:test'; import assert from 'node:assert/strict';
import { newState, kickoff, reply, person, label, nextMonday, place, invite } from '../engine.js';
import { parseRules } from '../parser.js'; import { CAST } from '../cast.js';
const go = () => { const s = newState(CAST, nextMonday(new Date(2026, 11, 30))); kickoff(s, '1 hr project meeting next week w/ Maya, Leo, and Sam if he can'); return s; };
const send = (s, id, text) => { const p = person(s, id); reply(s, id, parseRules(text, place(s.locked ?? p.asked ?? s.current))); };

test('main story: Leo shifts it to 8, Sam is never asked', () => {
  const s = go(); assert.equal(label(s.current), 'Thu 7pm');
  send(s, 'alex', 'yes'); send(s, 'maya', 'works for me'); send(s, 'leo', 'nah but after 8 is fine');
  assert.equal(label(s.current), 'Thu 8pm');
  send(s, 'alex', 'yes'); send(s, 'maya', 'yep');
  assert.equal(label(s.locked), 'Thu 8pm'); assert.equal(person(s, 'sam').questions, 0); assert.match(invite(s), /DTSTART:\d{8}T\d{6}Z/);
  send(s, 'sam', 'thurs 8pm works actually'); assert.equal(label(s.locked), 'Thu 8pm');
  send(s, 'maya', 'cant thurs'); assert.equal(s.locked, null); assert.equal(place(s.current).day, 4);
});
test('stuck, then go ahead without the person blocking', () => {
  const s = go(); send(s, 'leo', 'cant thurs or fri'); assert.equal(s.phase, 'stuck');
  send(s, 'alex', 'yes'); assert.notEqual(s.phase, 'stuck');
});
test('a vague reply gets a follow-up, and "yes" confirms it', () => {
  const s = go(); send(s, 'leo', 'idk maybe friday after 3'); assert.match(person(s, 'leo').chat.at(-1).text, /free Fri after 3pm\?/);
  send(s, 'leo', 'yes'); assert.equal(place(s.current).day, 4);
});
test('backing out after it is locked reopens it; an optional person can join late', () => {
  const s = go(); for (const p of ['alex', 'maya', 'leo']) send(s, p, 'yes'); assert.equal(label(s.locked), 'Thu 7pm');
  send(s, 'sam', 'actually i can make it'); assert.equal(label(s.locked), 'Thu 7pm');
  send(s, 'leo', "can't make it anymore"); assert.equal(s.locked, null);
});
