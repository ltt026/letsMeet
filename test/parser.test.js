import test from 'node:test'; import assert from 'node:assert/strict';
import { parseRules, checkReply, parseKickoff } from '../parser.js';
const ctx = { day: 3, hour: 19 }; // bot suggested Thu 7pm
const F = (day, from, to = 22) => ({ kind: 'free', day, from, to }), B = (day, from = 9, to = 22) => ({ kind: 'busy', day, from, to }), A = (day, from, to) => ({ kind: 'avoid', day, from, to });
const cases = [
  ['yep', 'yes', []], ['1', 'yes', []], ['Works for me!', 'yes', []], ['2', 'no', []], ["can't, sorry", 'no', []],
  ['nah but after 8 is fine', 'no', [F(3, 20)]],
  ['no, friday after 3 works', 'no', [F(4, 15)]],
  ['free after 4 except tues', 'times', [...[0,1,2,3,4].map(d => F(d, 16)), B(1)]],
  ['cant thurs', 'times', [B(3)]],
  ["can't do thurs or fri", 'times', [B(3), B(4)]],
  ['mon-wed after 5pm', 'times', [F(0, 17), F(1, 17), F(2, 17)]],
  ['wed 2-4 works', 'times', [F(2, 14, 16)]],
  ['tuesday morning is good', 'times', [F(1, 9, 12)]],
  ['i have class until 8', 'times', [B(3, 9, 20), F(3, 20)]],
  ['8:30?', 'times', [F(3, 20.5, 21.5)]],
  ['yeah but rather not go too late', 'yes', [0,1,2,3,4].map(d => A(d, 20, 22))],
  ['busy fri, thurs after 8 is good', 'times', [B(4), F(3, 20)]],
  ['not before 11am on friday', 'times', [B(4, 9, 11)]],
  ['idk maybe thurs? not too early', 'unclear'], ['depends on my shift', 'unclear'], ['who is this', 'unclear'],
  ['saturday?', 'unclear'], ['lol', 'unclear'], ['later?', 'unclear'],
];
for (const [text, intent, times] of cases) test(`"${text}"`, () => {
  const r = parseRules(text, ctx); assert.equal(r.intent, intent, JSON.stringify(r)); if (times) assert.deepEqual(r.times, times);
});
test('bad model output is rejected or trimmed', () => {
  assert.throws(() => checkReply({ intent: 'sure' }));
  assert.deepEqual(checkReply({ intent: 'no', times: [{ kind: 'free', day: 9, from: 1, to: 2 }, { kind: 'free', day: 3, from: 20, to: 30 }] }).times, [F(3, 20)]);
});
test('kickoff', () => {
  const k = parseKickoff('1 hr project meeting next week w/ Maya, Leo, and Sam if he can', ['Maya', 'Leo', 'Sam']);
  assert.deepEqual([k.mins, k.invited, k.optional, k.title], [60, ['Maya', 'Leo', 'Sam'], ['Sam'], 'Project meeting']);
});
