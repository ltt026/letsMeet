// Whole group chats, from the first text on. Each one in group-chats.txt once broke something, or came close.
// The line starting with "=" is how it should end. The random ones are made up from a number, so a failure can be run again.
import test from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs';
import { timeText } from '../core/engine.js'; import { groupChat } from './group.js'; import { playEvents, playRandom } from './group-random.js';
const ending = s => !s ? 'none' : s.locked === null ? s.phase : `${s.phase} ${timeText(s, s.locked)}, ${s.length / 6e4} min, ${s.people.filter(p => p.invited && !p.out).map(p => p.name).join(' ')}`;
for (const chat of readFileSync(new URL('./group-chats.txt', import.meta.url), 'utf8').split(/^## /m).slice(1)) {
  const [title, ...rest] = chat.trim().split('\n'), want = rest.pop().slice(2);
  test(`Chat: ${title}`, async () => { const r = await groupChat(rest.join('\n')); assert.equal(ending(r.state), want, r.log.map(m => `${m.who}: ${m.text}`).join('\n')); });
}
test('300 random chats: a time that works for everyone is found, and nobody is booked when they are busy', async () => { for (let i = 1; i <= 300; i++) assert.equal(await playRandom(i), null); });
test('300 random chats where plans change afterwards: every text gets an answer, and nobody believes a wrong time', async () => { for (let i = 1; i <= 300; i++) assert.equal(await playEvents(i), null); });

const SET = 'alex: dinner sat at 7 with maya and leo\nalex: alex\nalex: yes\n+maya\nmaya: yes\n+leo\nleo: yes\n', ONE = 'alex: dinner sat at 7 with maya\nalex: alex\nalex: yes\n+maya\nmaya: yes\n';
const says = (name, script, who, re, not) => test(name, async () => { const r = await groupChat(script); assert.match(r.last(who), re); if (not) assert.doesNotMatch(r.all(who), not); });
test('when the only guest drops out, a new time is checked with them instead of cancelling', async () => {
  const r = await groupChat(`${ONE}maya: cant make it anymore\nalex: what about sunday at 7`);
  assert.equal(r.state.phase, 'locked'); assert.match(r.last('maya'), /move it from Sat Jan 2 at 7pm to Sun Jan 3 at 7pm/);
  const yes = await groupChat(`${ONE}maya: cant make it anymore\nalex: what about sunday at 7\nmaya: yes`); assert.equal(ending(yes.state), 'locked Sun Jan 3 at 7pm, 60 min, Alex Maya');
});
says('a shorter meeting does not cancel a plan whose guest is in question', `${ONE}maya: cant make it anymore\nalex: make it 30 min`, 'alex', /now 30 min[\s\S]*Keep it without them\?/, /cancelled it/);
says('"is this still happening" gets the plan, not a thumbs up', `${SET}maya: is this still happening`, 'maya', /^Dinner is Sat Jan 2 at 7pm/);
says('"huh" gets the plan too', `${SET}maya: huh`, 'maya', /^Dinner is Sat Jan 2 at 7pm/);
says('"actually 8" moves a set time to 8', `${SET}alex: actually 8`, 'maya', /to Sat Jan 2 at 8pm/);
says('a guest\'s own idea goes to the organizer, even if they only offered one time', 'alex: dinner sat with maya and leo\nalex: alex\nalex: yes\nalex: 7\n+maya\nmaya: can we do 8 instead', 'alex', /Maya asked about Sat Jan 2 at 8pm instead/);
says('the organizer hears that a no went through', `${SET}maya: can we do sunday\nalex: no`, 'alex', /still Sat Jan 2 at 7pm/);
says('removing someone who is not on it says so', `${SET}alex: take nina off`, 'alex', /^Nina isn't on it/);
says('"nina cant make it" from the organizer takes them off', `${SET}alex: leo cant make it, he told me`, 'alex', /Leo isn't on it anymore/);
says('the place can be the answer to "where"', `${SET}maya: where is it\nalex: main st lanes`, 'maya', /^Meeting at main st lanes/);
says('two plans in one text: says it only took the first', 'alex: lunch with sam tmrw at 12 and dinner with nina tmrw at 7\nalex: alex', 'alex', /one plan at a time/);
says('a number that is both an option and an hour is asked about', 'alex: call with maya mon to wed\nalex: alex\nalex: yes\nalex: mon-wed 1-5pm\n+maya\nmaya: 2', 'maya', /number 2 on the list, or 2pm/);
says('hours I can\'t plan are said out loud', 'alex: gym with leo monday 6am\nalex: alex', 'alex', /only plan between 9am and 10pm/);
says('"mornings only" is not a guest', 'alex: coffee with nina and sam next week, mornings only\nalex: alex', 'alex', /before 12pm\nNeed: Nina and Sam/);
says('each day keeps its own hours', 'alex: meeting with maya tues 5-8, weds 6-9\nalex: alex', 'alex', /Tue Jan 5 5pm-8pm; Wed Jan 6 6pm-9pm/);
says('"poker night fri 8pm" is at 8', 'alex: poker night fri 8pm with leo\nalex: alex', 'alex', /8pm-9pm/);
says('moving lunch to another day keeps it at lunchtime', 'alex: lunch with maya and sam thurs\nalex: alex\nalex: yes\nalex: 12-2\n+maya\nmaya: 12 only\n+sam\nsam: 1 only\nalex: friday then', 'sam', /Fri Jan 8, 11am to 3pm/);
says('"ok 7:30" is not a yes to 8', 'alex: dinner tonight with leo and priya\nalex: alex\nalex: yes\nalex: 7:30 or 8\n+leo\nleo: 8\n+priya\npriya: 7:30 only i have work at 9:30\nalex: ok 7:30', 'priya', /Locked in: Fri Jan 1 at 7:30pm/);
says('"nah 6" to a guest asking for 7 keeps 6', 'alex: dinner sat at 6 with leo and maya\nalex: alex\nalex: yes\n+leo\nleo: can we do 7 instead\nalex: nah 6', 'leo', /Alex said no to Sat Jan 2 at 7pm/);
says('"anytime after 8" stays on the night that was asked about', 'alex: movie with maya friday\nalex: alex\nalex: yes\nalex: anytime after 8', 'alex', /can do Fri Jan 8 from 8pm to 10pm\./);
says('"30 minute" is a length', 'alex: 30 minute call with maya tues\nalex: alex', 'alex', /^Here's the plan:\nCall, 30 min/);
says('"mon-thurs" is four days', 'alex: meeting with maya mon-thurs\nalex: alex', 'alex', /Mon Jan 4 to Thu Jan 7\nNeed: Maya\n/);
says('an answer with a thank you in it is still an answer', 'alex: call with maya tues 1-3\nalex: alex\nalex: yes\nalex: yes\n+maya\nmaya: Tuesday at 2 would be perfect, thank you!', 'maya', /Locked in: Tue Jan 5 at 2pm/);
