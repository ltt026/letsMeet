// Random conversations, checked after every message: nobody may be left believing something false.
import test from 'node:test'; import assert from 'node:assert/strict';
import * as bot from '../core/engine.js'; import { makeCast } from '../demo/cast.js'; import { statusAt } from '../core/scheduler.js';
const { person, label } = bot, mon = bot.nextMonday(new Date(2026, 11, 30)), GAMES = +(process.env.GAMES || 3000);
const FIRST = ['1 hr project meeting next week w/ Maya, Leo, and Sam if he can', '1 hr meeting w/ Maya and Leo', '45 min call with Maya', '2 hr dinner with everyone', '1 hr meeting thurs after 6 with Maya, Leo and Sam'];
const SAYS = ['yes', 'no', '1', '2', 'none of them', 'not friday', 'thurs after 8', 'only friday', "can't make it anymore", "i can't come at all", 'not in this group', 'idk maybe friday', 'thanks', 'free after 4 except tues', 'im coming', 'cant thurs', 'STOP', 'START', 'let me check', 'can we do 30 min instead', 'where is it', "who's coming", 'depends on my roommate', 'running 10 min late', 'yes but i have to leave by 7:45', 'can we do wed instead?', 'what about tues at 6?', 'can we reschedule', "can't make it, can we do fri instead?", 'can we move it to monday'];
const BOSS = ['Looks right', 'make it 45 min', 'only friday', 'sam doesnt have to come', 'add sam', 'remove leo', 'remove maya', 'make it 30 min', 'make it 2 hours', 'cancel', 'lock it in', 'meet at Fondren', '1 hr dinner with Maya'];
const goes = (s, p) => p.invited && !p.out && ['yes', 'maybe'].includes(statusAt(p, s.locked, s.length));

// What this person would believe from their texts alone: the last time they were given, or null if told it's off.
function believes(p) {
  let t = null;
  for (const m of p.chat) {
    if (m.from !== 'bot') continue;
    const set = m.text.match(/Locked in: (\w{3} [\d:]+[ap]m)|You're in for (\w{3} [\d:]+[ap]m)|It's (\w{3} [\d:]+[ap]m)\. Can you/);
    if (set) t = set[1] || set[2] || set[3];
    if (/ is off\b|^Cancelled|took you off|You're off it|won't text you again|fell through|find a new time/.test(m.text)) t = null;
  }
  return t;
}
const take = (s, id, text) => { const next = bot.route(s, id, text); if (next === 'plan') bot.startPlan(s, bot.readPlan(s, text).rules); else if (next === 'read') bot.reply(s, id, bot.understand(s, person(s, id), text).reply); };
function check(s, log) {
  const say = why => `${why}\n${log.join('\n')}\n${s.people.map(p => `${p.name}: ${p.chat.slice(-4).map(m => (m.from === 'me' ? '> ' : '') + m.text.replace(/\n/g, ' ')).join(' | ')}`).join('\n')}`;
  const org = person(s, 'alex');
  if (s.locked !== null) {
    assert.ok(goes(s, org), say('locked without the organizer'));
    for (const p of s.people) if (goes(s, p) && !p.stopped) assert.equal(believes(p), label(s.locked), say(`${p.name} is counted in but has the wrong time`));
    for (const p of s.people) if (p.invited && p.required && !p.out && statusAt(p, s.locked, s.length) === 'no') assert.ok(s.move || s.decisions.some(d => d.ids.includes(p.id)), say(`${p.name} is needed, can't come, and Alex wasn't asked`));
  } else for (const p of s.people) if (p.invited && !p.stopped && s.phase !== 'done') assert.equal(believes(p), null, say(`${p.name} still thinks it's on`));
  if (s.move) { assert.notEqual(s.locked, null, say('checking a move with nothing set')); assert.ok(s.move.ids.length, say('checking a move with nobody left to ask')); }
  if (s.decisions.length) assert.ok(s.decisions[0].shown, say('a question is waiting that Alex never saw'));
  if (org.asked && s.phase === 'organizer') assert.equal(s.locked, null);
}
test(`${GAMES} random conversations keep every promise`, () => {
  let seed = 23; const rnd = n => (seed = seed * 16807 % 2147483647) % n;
  for (let g = 0; g < GAMES; g++) {
    const s = bot.newState(makeCast(mon).map(p => ({ ...p, connected: rnd(4) > 0 })), mon), log = []; take(s, 'alex', FIRST[rnd(FIRST.length)]);
    if (rnd(3)) take(s, 'alex', 'yes');
    for (let i = 0; i < 16; i++) {
      const k = rnd(10);
      if (k === 0) { log.push('(time passes)'); bot.tick(s); }
      else if (k < 3 && s.decisions.length) { const yes = !!rnd(2); log.push(`Alex decides ${yes} on ${s.decisions[0].type}`); bot.decideFor(s, yes); }
      else {
        const id = s.people[rnd(4)].id, text = id === 'alex' && rnd(2) ? BOSS[rnd(BOSS.length)] : SAYS[rnd(SAYS.length)], quiet = person(s, id).stopped, heard = () => person(s, id).chat.filter(m => m.from === 'bot').length, n = heard();
        log.push(`${id}: ${text}`);
        take(s, id, text);
        if (quiet && text !== 'START') assert.equal(heard(), n, 'texted someone who opted out');
      }
      check(s, log);
    }
    for (const p of s.people) for (const m of p.chat) assert.doesNotMatch(m.text, /undefined|null|NaN|(?<![:\d])[1-8]am\b|with \.| {2}/, m.text);
  }
});
