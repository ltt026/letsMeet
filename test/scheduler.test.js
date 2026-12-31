import test from 'node:test'; import assert from 'node:assert/strict';
import { decide, openings, statusAt } from '../core/scheduler.js';
const H = 36e5, P = (id, o = {}) => ({ id, required: true, calendar: [], said: [], ...o });
const say = (kind, a, b, firm = true) => ({ kind, start: a * H, end: b * H, firm });
const W = [{ start: 9 * H, end: 13 * H }];
const run = (people, o = {}) => decide({ people, windows: W, length: H, ...o });

test('an empty calendar is unknown, not yes', () => assert.equal(statusAt(P('a'), 9 * H, H), 'unknown'));
test('openings are the stretches nobody required has blocked', () => {
  const p = [P('a', { calendar: [{ start: 10 * H, end: 11 * H }] }), P('b')];
  assert.deepEqual(openings({ people: p, windows: W, length: H }), [{ start: 9 * H, end: 10 * H }, { start: 11 * H, end: 13 * H }]);
});
test('openings can be limited to what the organizer confirmed', () => {
  const p = [P('a', { said: [say('free', 11, 13)] }), P('b')];
  assert.deepEqual(openings({ people: p, windows: W, length: H, confirmed: ['a'] }), [{ start: 11 * H, end: 13 * H }]);
});
test('settles when all required people confirm', () => {
  const y = [say('free', 9, 13)];
  assert.equal(run([P('a', { said: y }), P('b', { said: y })]).status, 'settled');
});
test('one required person pending means not settled', () => {
  const d = run([P('a', { said: [say('free', 9, 13)] }), P('b')]);
  assert.deepEqual([d.status, d.ask, d.ready], ['ask', ['b'], false]);
});
test('optional person is asked when they could change the winner, and the time is ready meanwhile', () => {
  const d = run([P('a', { said: [say('free', 9, 13)] }), P('s', { required: false })]);
  assert.deepEqual([d.status, d.ask, d.ready], ['ask', ['s'], true]);
});
test('optional person is NOT asked when they could not change it', () => {
  const a = P('a', { said: [say('busy', 10, 13), say('free', 9, 10)] });
  const d = run([a, P('s', { required: false, calendar: [{ start: 9 * H, end: 10 * H }] })]);
  assert.deepEqual([d.status, d.start, d.ask], ['settled', 9 * H, []]);
});
test('impossible names who is blocking', () => {
  const d = run([P('a', { said: [say('free', 9, 13)] }), P('b', { said: [say('busy', 9, 13)] })]);
  assert.deepEqual([d.status, d.blocked], ['impossible', ['b']]);
});
test('vague "free" does not override a calendar event, a specific one does', () => {
  const c = [{ start: 9 * H, end: 10 * H }];
  assert.equal(statusAt(P('a', { calendar: c, said: [say('free', 9, 22, false)] }), 9 * H, H), 'no');
  assert.equal(statusAt(P('a', { calendar: c, said: [say('free', 9, 10)] }), 9 * H, H), 'yes');
});
test('attendance beats preference; preference breaks ties', () => {
  const both = [say('free', 9, 13), say('avoid', 9, 10)];
  assert.equal(run([P('a', { said: both }), P('b', { said: [say('free', 9, 13)] })]).start, 10 * H);
  const d = run([P('a', { said: both }), P('b', { required: false, said: [say('busy', 10, 13), say('free', 9, 10)] })]);
  assert.equal(d.start, 9 * H);
});
test('random groups: one round of answers always settles it, on a time nobody can beat', () => {
  let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (let g = 0; g < 500; g++) {
    const people = ['a', 'b', 'c', 'd'].map((id, i) => P(id, { required: i < 2 })), truth = people.map(() => [...Array(8)].map(() => rnd() < .7));
    const first = run(people); assert.equal(first.status, 'ask'); assert.equal(first.ask.length, 4);
    people.forEach((p, i) => truth[i].forEach((ok, k) => p.said.push(say(ok ? 'free' : 'busy', 9 + k / 2, 9.5 + k / 2))));
    const can = (i, k) => truth[i][k] && truth[i][k + 1];
    const counts = [0,1,2,3,4,5,6].map(k => can(0, k) && can(1, k) ? 2 + can(2, k) + can(3, k) : 0), top = Math.max(...counts), d = run(people);
    if (!top) assert.equal(d.status, 'impossible');
    else { assert.equal(d.status, 'settled'); assert.equal(d.start / H, 9 + counts.indexOf(top) / 2); }
  }
});
