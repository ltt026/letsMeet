import test from 'node:test'; import assert from 'node:assert/strict';
import { decide, statusAt } from '../scheduler.js';
const H = 36e5, P = (id, o = {}) => ({ id, required: true, calendar: [], said: [], ...o });
const say = (kind, a, b, firm = true) => ({ kind, start: a * H, end: b * H, firm });
const W = [{ start: 9 * H, end: 13 * H }];
const run = (people, o = {}) => decide({ people, windows: W, length: H, ...o });

test('an empty calendar is unknown, not yes', () => assert.equal(statusAt(P('a'), 9 * H, H), 'unknown'));
test('asks everyone about the earliest shared opening', () => {
  const d = run([P('a', { calendar: [{ start: 9 * H, end: 10 * H }] }), P('b')]);
  assert.deepEqual([d.status, d.start, d.ask], ['ask', 10 * H, ['a', 'b']]);
});
test('settles when all required people confirm', () => {
  const y = [say('free', 9, 10)];
  assert.equal(run([P('a', { said: y }), P('b', { said: y })]).status, 'settled');
});
test('one required person pending means not settled', () => {
  const d = run([P('a', { said: [say('free', 9, 10)] }), P('b')]);
  assert.deepEqual([d.status, d.ask], ['ask', ['b']]);
});
test('required people are asked before optional ones', () => {
  assert.deepEqual(run([P('a'), P('s', { required: false })]).ask, ['a']);
});
test('optional person is asked when they could change the winner', () => {
  assert.deepEqual(run([P('a', { said: [say('free', 9, 10)] }), P('s', { required: false })]).ask, ['s']);
});
test('optional person is NOT asked when they could not change it', () => {
  const a = P('a', { said: [say('busy', 10, 13), say('free', 9, 10)] });
  const s = P('s', { required: false, calendar: [{ start: 9 * H, end: 10 * H }] });
  const d = run([a, s]);
  assert.deepEqual([d.status, d.start, d.ask], ['settled', 9 * H, []]);
});
test('a no moves to a time away from it', () => {
  const d = run([P('a', { said: [say('free', 9, 10)] }), P('b', { said: [say('busy', 9, 10)] })], { current: 9 * H });
  assert.equal(d.start, 11.5 * H);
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
test('random groups: always finishes and never drops a required person', () => {
  let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (let g = 0; g < 300; g++) {
    const truth = {}, people = ['a', 'b', 'c', 'd'].map((id, i) => { truth[id] = [...Array(7)].map(() => rnd() < .55); return P(id, { required: i < 2 }); });
    const can = (id, k) => truth[id][k]; let d, steps = 0;
    while ((d = run(people)).status === 'ask') {
      assert.ok(++steps < 60, 'did not finish'); assert.ok(d.ask.length);
      const k = (d.start / H - 9) * 2, p = people.find(p => p.id === d.ask[0]);
      p.said.push({ kind: can(p.id, k) && can(p.id, k + 1 > 6 ? 6 : k + 1) ? 'free' : 'busy', start: d.start, end: d.start + H, firm: true });
    }
    if (d.status === 'settled') for (const r of ['a', 'b']) assert.ok(d.coming.includes(r));
  }
});
