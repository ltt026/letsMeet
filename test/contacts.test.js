import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import * as bot from '../core/engine.js';
import { makeCast } from '../demo/cast.js';
import { normalize, readContacts, redact } from '../core/contacts.js';
import { deliver } from './play.js';
const mon = bot.nextMonday(new Date(2026, 11, 30)), PLAN = '1 hr project meeting next week w/ Maya, Leo, and Sam if he can', N = '713-555-0134';
const who = (s, n) => s.people.find(p => p.name === n), last = (s, id) => bot.person(s, id).chat.at(-1).text, heard = (s, n) => who(s, n).chat.filter(m => m.from !== 'me').map(m => m.text).join('\n');
const say = (s, id, t) => { const n = bot.route(s, id, t); if (n === 'plan') bot.startPlan(s, bot.readPlan(s, t).rules); else if (n === 'read') bot.reply(s, id, bot.understand(s, bot.person(s, id), t).reply); return n; };
const at = phase => { const s = bot.newState(makeCast(mon), mon); if (phase === 'start') return s; say(s, 'alex', PLAN); if (phase === 'confirm') return s; bot.confirmPlan(s); say(s, 'alex', 'yes'); if (phase === 'asking') return s; say(s, 'maya', 'yes'); say(s, 'leo', 'yes'); return s; };

describe('Phone numbers', () => {
  test('common ways to write one', () => { for (const n of ['7135550134', '713-555-0134', '(713) 555-0134', '713.555.0134', '1 713 555 0134', '+1 713 555 0134']) assert.equal(readContacts(`Priya ${n}`).people[0]?.number, '+17135550134', n); });
  test('numbers outside the US need a country code', () => { assert.equal(normalize('+62 812 3456 7890'), '+6281234567890'); assert.equal(normalize('0812 3456 7890'), null); });
  test('names around the number', () => { for (const [t, n] of [['add Priya 713-555-0134', 'Priya'], ["priya's number is 713-555-0134", 'Priya'], ['713-555-0134 is Priya', 'Priya'], ['her number is 713-555-0134', null]]) assert.equal(readContacts(t).people[0].name, n, t); });
  test('two people in one text', () => assert.deepEqual(readContacts('Priya 713-555-0134, Jordan 832-555-0199').people.map(p => p.name), ['Priya', 'Jordan']));
  test('times and dates are not numbers', () => { for (const t of ['thu 7-9pm or fri 10-11', '10/11/2026 at 7', 'Thu 7pm-9pm, Fri 3pm-5pm']) assert.equal(readContacts(t).people.length, 0, t); });
  test('numbers are blanked before AI', () => assert.doesNotMatch(redact('call with Priya 713-555-0134 thurs'), /\d/));
});
describe('Adding someone the bot has no number for', () => {
  for (const phase of ['confirm', 'asking', 'locked']) test(`during ${phase}: asks for the number, then adds them`, () => { const s = at(phase); say(s, 'alex', 'add Priya'); assert.match(last(s, 'alex') + bot.person(s, 'alex').chat.at(-2).text, /Send me Priya's number/); say(s, 'alex', N); assert.equal(who(s, 'Priya').invited, true); assert.deepEqual(s.needs, []); });
  test('in the first text', () => { const s = at('start'); say(s, 'alex', 'call with Priya'); say(s, 'alex', N); assert.equal(s.phase, 'confirm'); assert.equal(who(s, 'Priya').invited, true); });
  test('number already in the first text', () => { const s = at('start'); say(s, 'alex', `1 hr call with Maya and Priya ${N}`); assert.equal(s.phase, 'confirm'); assert.equal(who(s, 'Priya').invited, true); assert.deepEqual(s.limits, []); });
  test('nobody is texted before the plan is approved', () => { const s = at('confirm'); say(s, 'alex', `add Priya ${N}`); assert.equal(who(s, 'Priya').chat.length, 0); });
  test('the plan never waits for the number', () => { const s = at('asking'); say(s, 'alex', 'add Priya'); say(s, 'maya', 'yes'); say(s, 'leo', 'yes'); assert.equal(s.phase, 'locked'); });
  test('"skip priya" drops it', () => { const s = at('asking'); say(s, 'alex', 'add Priya'); say(s, 'alex', 'skip priya'); assert.deepEqual(s.needs, []); assert.match(last(s, 'alex'), /going on without Priya/); });
  test('a number missing its area code', () => { const s = at('asking'); say(s, 'alex', 'add Priya'); say(s, 'alex', '555-0134'); assert.match(last(s, 'alex'), /area code/); });
  test('one bare number for two names is never guessed', () => { const s = at('asking'); say(s, 'alex', 'add Priya and Jordan'); say(s, 'alex', N); assert.match(last(s, 'alex'), /Whose number/); assert.equal(s.people.length, 4); });
  test('a number in an ordinary message adds nobody', () => { const s = at('locked'); say(s, 'alex', 'running late, call the office at 713-555-0150'); assert.equal(s.people.length, 4); });
  test("a number that's already Maya's", () => { const s = at('asking'); say(s, 'alex', 'add Priya 713-555-0102'); assert.equal(s.people.length, 4); assert.ok(bot.person(s, 'alex').chat.some(m => /already have that number as Maya/.test(m.text))); });
  test('guests cannot add people', () => { const s = at('asking'); say(s, 'maya', `add Priya ${N}`); assert.equal(s.people.length, 4); });
  test('their first text says who gave the number and how to stop', () => { const s = at('locked'); say(s, 'alex', `add Priya ${N}`); assert.match(heard(s, 'Priya'), /Alex gave me your number\. Reply STOP/); });
  test('same when the plan is still being asked about', () => { const s = at('confirm'); say(s, 'alex', `add Priya ${N}`); bot.confirmPlan(s); say(s, 'alex', 'yes'); assert.match(heard(s, 'Priya'), /Reply STOP/); });
  test('after STOP, the number stays blocked under another name', () => { const s = at('locked'); say(s, 'alex', `add Priya ${N}`); say(s, who(s, 'Priya').id, 'STOP'); assert.deepEqual(s.blocked, ['+17135550134']); s.people.pop(); say(s, 'alex', `add P ${N}`); assert.equal(s.people.length, 4); assert.match(last(s, 'alex'), /asked me not to text/); });
});
describe('Someone trying to burn through AI', () => {
  const spam = (s, turns, now) => { let n = 0; for (let i = 0; i < turns; i++) { bot.clock(s, now + i * 1000); for (const id of ['alex', 'maya', 'leo']) { const t = `hmm maybe idk ${i} depends lol`, next = bot.route(s, id, t); if (next === 'plan') { if (bot.readPlan(s, t).ai) { bot.usedPlanAI(s); n++; } } else if (next === 'read' && bot.understand(s, bot.person(s, id), t).ai) { bot.usedAI(s, bot.person(s, id)); n++; } }
    bot.route(s, 'alex', 'cancel'); deliver(s, 'alex', PLAN); deliver(s, 'alex', 'yes'); } return n; };
  test('cancelling and replanning 500 times stays under the daily limit, then a new day starts', () => { const s = at('start'), t0 = 1e12, day1 = spam(s, 500, t0); assert.ok(day1 > 0 && day1 <= bot.AI_PER_CHAT_DAY, String(day1)); assert.equal(spam(s, 50, t0 + 3e6), 0); assert.ok(spam(s, 5, t0 + 9e7) > 0); });
  test('one person cannot use the whole chat\'s share', () => { const s = at('asking'), m = bot.person(s, 'maya'); s.usage.by.maya = bot.AI_PER_PERSON_DAY; assert.equal(bot.understand(s, m, 'hmm depends on my ride').ai, false); });
});
