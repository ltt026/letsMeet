import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import * as bot from '../core/engine.js';
import { dayList, dayName, markDates, tokenDays } from '../core/dates.js';
import { parseKickoff, planForm, whenText } from '../core/parser.js';
// Thursday 31 December 2026
const first = new Date(2026, 11, 31).getTime(), F = { first, wd: 4, today: 0, dated: true, days: [1, 2, 3, 4, 5, 6, 7] };
const read = t => parseKickoff(t, ['Maya', 'Leo'], F), when = t => whenText(read(t));

describe('Dates in a plan', () => {
  for (const [text, want] of [
    ['dinner with Maya', 'Fri Jan 1 to Thu Jan 7'], ['dinner tomorrow with Maya', 'Fri Jan 1'], ['dinner tonight with Maya', 'Thu Dec 31 after 5pm'], ['dinner tomorrow night with Maya', 'Fri Jan 1 after 5pm'], ['lunch today or tomorrow with Maya', 'Thu Dec 31, Fri Jan 1'],
    ['study this weekend with Maya', 'Sat Jan 2, Sun Jan 3'], ['study next weekend with Maya', 'Sat Jan 9, Sun Jan 10'], ['study sunday with Maya', 'Sun Jan 3'], ['study saturday afternoon with Maya', 'Sat Jan 2 12pm-5pm'],
    ['meeting next week with Maya', 'Mon Jan 4 to Fri Jan 8'], ['meeting next week with Maya, not wednesday', 'Mon Jan 4, Tue Jan 5, Thu Jan 7, Fri Jan 8'], ['meeting next week with Maya, saturday works too', 'Sat Jan 9'], ['meeting this week with Maya', 'Thu Dec 31 to Sun Jan 3'], ['meeting next thursday with Maya', 'Thu Jan 7'], ['meeting this friday with Maya', 'Fri Jan 1'],
    ['the week after next with Maya', 'Mon Jan 11 to Fri Jan 15'], ['meeting in two weeks with Maya', 'Mon Jan 11 to Fri Jan 15'], ['call in 3 days with Maya', 'Sun Jan 3'], ['call in the next 3 days with Maya', 'Fri Jan 1 to Sun Jan 3'], ['a month from now with Maya', 'Mon Jan 25 to Fri Jan 29'],
    ['call jan 15 with Maya', 'Fri Jan 15'], ['call january 15th at 7 with Maya', 'Fri Jan 15 7pm-8pm'], ['call 15 jan with Maya', 'Fri Jan 15'], ['call 1/15 with Maya', 'Fri Jan 15'], ['call 1/15-1/18 with Maya', 'Fri Jan 15 to Mon Jan 18'], ['call on the 15th with Maya', 'Fri Jan 15'], ['call the 15th or 16th with Maya', 'Fri Jan 15, Sat Jan 16'],
    ['trip planning feb 2-20 with Maya', 'Tue Feb 2 to Sat Feb 20'], ['jan 28 to feb 3 with Maya', 'Thu Jan 28 to Wed Feb 3'], ['between jan 5 and jan 9 with Maya', 'Tue Jan 5 to Sat Jan 9'], ['jan 15, 18 or 20 with Maya', 'Fri Jan 15, Mon Jan 18, Wed Jan 20'], ['call jan 15, 7 to 9pm with Maya', 'Fri Jan 15 7pm-9pm'], ['call jan 15 7-9pm with Maya', 'Fri Jan 15 7pm-9pm'],
    ['week of jan 18 with Maya', 'Mon Jan 18 to Fri Jan 22'], ['sometime in february with Maya', 'Mon Feb 1 to Sun Feb 28'], ['early feb with Maya', 'Mon Feb 1 to Wed Feb 10'], ['mid february with Maya', 'Thu Feb 11 to Sat Feb 20'], ['end of january with Maya', 'Thu Jan 21 to Sun Jan 31'], ['next month with Maya', 'Fri Jan 1 to Sun Jan 31'],
    ['fridays in march after 6 with Maya', 'every Fri from Mar 5 to Mar 26 after 6pm'], ['weekends in feb with Maya', 'every Sat, Sun from Feb 6 to Feb 28'], ['feb 2-20 after 7 with Maya', 'Tue Feb 2 to Sat Feb 20 after 7pm'], ['before jan 10 with Maya', 'Fri Jan 1 to Sat Jan 9'], ['after jan 10 with Maya', 'Mon Jan 11 to Sun Jan 24'],
    ['dec 30 with Maya', 'Thu Dec 30'], ['fri jan 15 with Maya', 'Fri Jan 15'], ['2 hr call jan 15 with Maya', 'Fri Jan 15'], ['1/2 hour call friday with Maya', 'Fri Jan 1'], ['project due jan 20, meet next week with Maya', 'Mon Jan 4 to Fri Jan 8'], ['may be a call with Maya', 'Fri Jan 1 to Thu Jan 7'],
  ]) test(text, () => assert.equal(when(text), want));
  test('a date that has the wrong weekday is flagged', () => { const k = read('call sat jan 15 with Maya'); assert.equal(whenText(k), 'Fri Jan 15'); assert.ok(k.clash); });
  test('very long stretches are cut to two months', () => { const k = read('jan 5 to nov 9 with Maya'); assert.equal(k.frame.days.length, 62); });
  test('what the plan form says reads back the same', () => { for (const t of ['dinner tomorrow night with Maya', 'fridays in march after 6 with Maya', 'jan 15, 18 or 20 with Maya', 'feb 2-20 after 7 with Maya', 'weekends in feb with Maya']) { const k = read(t); assert.equal(whenText(parseKickoff(whenText(k), [], F)), whenText(k), t); assert.match(planForm(k), /When: /); } });
  test('every day of a year reads back, whatever today is', () => { for (let today = 0; today < 365; today += 11) for (let d = 0; d < 360; d += 7) { const f = { ...F, first: new Date(2026, 11, 31 + today).getTime(), wd: (4 + today) % 7 }; assert.deepEqual(tokenDays(markDates(dayName(f, d).toLowerCase(), f)), [d], dayName(f, d)); } });
});

const NOW = new Date(2026, 11, 31, 12).getTime();
const start = text => { const s = bot.newState(['Alex', 'Maya', 'Leo'].map((name, i) => ({ id: 'g' + i, name, organizer: !i })), bot.nextMonday(NOW), NOW); s.links = true; say(s, 'g0', text); return s; };
const say = (s, id, t) => { const n = bot.route(s, id, t); if (n === 'plan') bot.startPlan(s, bot.readPlan(s, t).rules); else if (n === 'read') bot.reply(s, id, bot.understand(s, bot.person(s, id), t).reply); };
const last = (s, id) => bot.person(s, id).chat.at(-1).text, go = t => { const s = start(t); say(s, 'g0', 'yes'); return s; };
describe('Plans on any date', () => {
  test('a month out, start to finish', () => { const s = go('1 hr dinner feb 5 after 6 with Maya'); say(s, 'g0', 'yes'); say(s, 'g1', 'yes'); assert.equal(s.locked, new Date(2027, 1, 5, 18).getTime()); assert.match(last(s, 'g1'), /Locked in: Fri Feb 5 at 6pm/); });
  test('dates in replies', () => { const s = go('1 hr dinner jan 11-15 after 6 with Maya'); say(s, 'g0', 'yes'); say(s, 'g1', 'only the 13th'); assert.equal(s.locked, new Date(2027, 0, 13, 18).getTime()); });
  test('the exact format works with dates', () => { const s = go('1 hr dinner jan 11-15 with Maya'); say(s, 'g0', 'yes'); say(s, 'g1', 'Jan 13 7pm-9pm'); assert.equal(s.locked, new Date(2027, 0, 13, 19).getTime()); });
  test('a long stretch offers days from all over it', () => { const s = go('1 hr dinner in february with Maya'), a = bot.person(s, 'g0').asked; assert.equal(a.length, 7); assert.ok(a.at(-1).start - a[0].start > 20 * 864e5); });
  test('"thursday" over two weeks means both', () => { const s = go('1 hr dinner jan 11-24 after 7 with Maya'); say(s, 'g0', 'thursdays'); assert.deepEqual(s.options.map(o => new Date(o.start).getDate()), [14, 21]); });
  test('a guest asking for a day outside the plan goes to the organizer, and can win', () => { const s = go('1 hr dinner jan 11-13 with Maya'); say(s, 'g0', 'yes'); say(s, 'g1', 'none of those, what about jan 20 at 7?'); const q = bot.question(s); assert.match(q.text[0], /Wed Jan 20 at 7pm/); bot.decideFor(s, true); assert.equal(s.locked, new Date(2027, 0, 20, 19).getTime()); });
  test('moving a set time to another week', () => { const s = go('1 hr dinner jan 13 at 7 with Maya'); say(s, 'g0', 'yes'); say(s, 'g1', 'yes'); say(s, 'g0', 'can we do jan 21 at 6 instead?'); assert.match(last(s, 'g1'), /Thu Jan 21 at 6pm/); say(s, 'g1', 'yes'); assert.equal(s.locked, new Date(2027, 0, 21, 18).getTime()); });
  test('changing the dates keeps the hours', () => { const s = start('1 hr dinner next week after 7 with Maya'); say(s, 'g0', 'make it feb 1-5'); assert.match(last(s, 'g0'), /When: sometime Mon Feb 1 to Fri Feb 5 after 7pm/); say(s, 'g0', 'only thursday'); assert.match(last(s, 'g0'), /When: Thu Feb 4/); });
  test('a time that has gone by is caught', () => { const s = start('1 hr meeting today at 9am with Maya'); assert.match(last(s, 'g0'), /already passed/); assert.equal(s.phase, 'start'); say(s, 'g0', 'tomorrow at 10am'); assert.match(last(s, 'g0'), /When: Fri Jan 1 10am-11am/); });
  test('"i\'ll know tomorrow" is not a time', () => { const s = go('1 hr dinner jan 11-13 with Maya'); say(s, 'g0', 'yes'); say(s, 'g1', "i'll let you know tomorrow"); assert.ok(bot.person(s, 'g1').asked); assert.equal(s.decisions.length, 0); });
  test('a text after every date has gone by', () => { const s = go('1 hr dinner jan 5 with Maya'); s.now = new Date(2027, 0, 9).getTime(); say(s, 'g0', 'friday after 7 works'); assert.ok(last(s, 'g0')); });
  test('"thursdays" keeps the hours of the plan', () => { const s = go('1 hr dinner jan 11-24 after 7 with Maya'); say(s, 'g0', 'thursdays'); assert.equal(bot.person(s, 'g1').asked.length, 2); assert.ok(bot.person(s, 'g1').asked.every(w => new Date(w.start).getHours() === 19)); });
  test('months are not people', () => { const s = bot.newState([{ id: 'g0', name: 'Alex', organizer: true }], bot.nextMonday(NOW), NOW); s.links = true; say(s, 'g0', 'dinner with Priya January 15'); assert.deepEqual(s.people.map(p => p.name), ['Alex', 'Priya']); });
  test('AI fills in dates the rules missed, but never overrules them', () => {
    const s = bot.newState(['Alex', 'Maya'].map((name, i) => ({ id: 'g' + i, name, organizer: !i })), 0, NOW); s.links = true; const raw = d => ({ title: 'Dinner', mins: 60, guests: [{ name: 'Maya' }], times: [], dates: [{ from: d, to: d }] });
    assert.equal(whenText(bot.readPlan(s, 'dinner on valentines with Maya').check(raw('2027-02-14'))), 'Sun Feb 14');
    assert.equal(whenText(bot.readPlan(s, 'dinner feb 3 with Maya').check(raw('2027-02-14'))), 'Wed Feb 3');
    assert.equal(whenText(bot.readPlan(s, 'dinner with Maya').check(raw('2019-02-14'))), 'Fri Jan 1 to Thu Jan 7');
  });
});
