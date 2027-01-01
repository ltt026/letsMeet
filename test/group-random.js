// Made-up friends with real schedules. Each says when they're free in one of the ways people text, and the time that gets locked in
// has to be one every one of them can make. Returns what went wrong, with the whole chat.
import { groupChat, START } from './group.js';
const DAYS = [['sat', 'saturday', 1], ['sun', 'sunday', 2], ['mon', 'monday', 3], ['tues', 'tuesday', 4], ['wed', 'wednesday', 5], ['thurs', 'thursday', 6], ['fri', 'friday', 7]]; // days after START
const h12 = h => `${h % 12 || 12}`, ap = h => h < 12 ? 'am' : 'pm';
export function makeChat(seed) {
  let x = seed * 7919 + 17; const rnd = n => { x = (x * 48271) % 2147483647; return x % n; }, pick = a => a[rnd(a.length)];
  const mins = pick([60, 60, 60, 90, 120]), len = mins / 60, at = rnd(6), days = [DAYS[at], DAYS[at + 1]].slice(0, 1 + rnd(2)), names = ['maya', 'leo', 'sam', 'priya'].slice(0, 1 + rnd(4));
  const day = d => pick([d[0], d[1], d[1]]), lol = t => pick([t, t, t, `${t} lol`, `hmm ${t}`, `ok ${t}`, t.toUpperCase(), `${t}!!`, `${t} pls`]);
  // A schedule: for each day, [from, to] or null. Everything stays between noon and 10pm, so a bare hour can only mean one thing.
  const say = windows => {
    const shape = rnd(12), free = days.map(() => [windows[0], windows[1]]);
    if (shape === 0) return { free, text: pick(['yes', 'yep', 'works for me', 'im down', 'sounds good', 'yeah that works', '👍', 'all good', 'perfect', 'yes!!', 'bet', 'ya im free', 'anytime works', 'ok sounds good']) };
    if (shape === 1) { const h = windows[0] + rnd(Math.max(1, windows[1] - windows[0] - 2)); return { free: days.map(() => [h, windows[1]]), text: lol(pick([`after ${h12(h)}`, `im free after ${h12(h)}`, `any time after ${h12(h)}${ap(h)}`, `${h12(h)} or later`, `im busy til ${h12(h)}`, `i have class until ${h12(h)}`, `cant before ${h12(h)}`, `not before ${h12(h)}`])) }; }
    if (shape === 2) { const h = windows[1] - rnd(Math.max(1, windows[1] - windows[0] - 2)); return { free: days.map(() => [windows[0], h]), text: lol(pick([`before ${h12(h)}`, `i have to leave by ${h12(h)}`, `until ${h12(h)}`, `im free til ${h12(h)}${ap(h)}`, `yes but i have to go at ${h12(h)}`, `not after ${h12(h)}`, `cant after ${h12(h)}`])) }; }
    if (shape === 3 || shape === 6) { const a = windows[0] + rnd(Math.max(1, windows[1] - windows[0] - 2)), b = Math.min(windows[1], a + 2 + rnd(3)); return { free: days.map(() => [a, b]), text: lol(pick([`${h12(a)}-${h12(b)}`, `${h12(a)} to ${h12(b)}`, `between ${h12(a)} and ${h12(b)}`, `from ${h12(a)}-${h12(b)}${ap(b)}`, `im free ${h12(a)}${ap(a)}-${h12(b)}${ap(b)}`, `${h12(a)}${ap(a)} til ${h12(b)}`])) }; }
    if (shape === 4 && days.length > 1) { const i = rnd(2), d = day(days[i]), o = day(days[1 - i]); return { free: days.map((_, n) => n === i ? [windows[0], windows[1]] : null), text: lol(pick([`only ${d}`, `${d}`, `${d} works`, `cant ${o}`, `not ${o}`, `${d} is better`, `i can do ${d}`, `im busy ${o}`, `cant do ${o} but ${d} works`, `${o} is bad for me`, `im out of town ${o}`, `free ${d}`, `${d} only`])) }; }
    if (shape === 5 && days.length > 1) { const i = rnd(2), h = windows[0] + 1 + rnd(2), d = day(days[i]), o = day(days[1 - i]); return { free: days.map((_, n) => n === i ? [h, windows[1]] : [windows[0], windows[1]]), text: lol(pick([`${d} after ${h12(h)}, ${o} anytime`, `${o} anytime, ${d} after ${h12(h)}`, `${o} works, ${d} only after ${h12(h)}`, `${o} or ${d} after ${h12(h)}`].slice(0, 3))) }; }
    // One start time, or two. They can stay as long as it takes.
    if (shape === 7) { const two = days.length > 1, h = windows[0] + rnd(Math.max(1, windows[1] - windows[0] - 3)); return { free: days.map(() => [h, Math.min(windows[1], h + len)]), text: lol(pick(two && h < 16 ? [`${h12(h)}pm`, `at ${h12(h)}pm`, `${h12(h)}pm works`] : [`${h12(h)} works`, `${h12(h)}?`, `${h12(h)}${ap(h)}`, `at ${h12(h)}`, `how about ${h12(h)}`, `${h12(h)}${ap(h)} works for me`, `maybe ${h12(h)}?`.replace('maybe ', ''), `lets do ${h12(h)}`, `can we do ${h12(h)}`, `${h12(h)}:00`, `i can do ${h12(h)}`])) }; }
    if (shape === 8) { const h = windows[0] + rnd(Math.max(1, windows[1] - windows[0] - 3)) + .5, t = `${h12(h - .5)}:30`; return { free: days.map(() => [h, windows[1]]), text: lol(pick([`after ${t}`, `i get out of class at ${t} so after that`.replace(/^.*$/, `after ${t}${ap(h)}`), `free from ${t}`, `cant before ${t}`, `after ${t.replace(':', '')}`, `after ${t.replace(':', '.')}${ap(h)}`, `i work until ${t}`, `class til ${t}`, `i get off at ${t}`, `practice until ${t}${ap(h)}`])) }; }
    if (shape === 9 && days.length > 1) { const i = rnd(2), d = day(days[i]), o = day(days[1 - i]), h = windows[0] + 1 + rnd(2); return { free: days.map((_, n) => n === i ? [h, windows[1]] : null), text: lol(pick([`only ${d} after ${h12(h)}`, `${d} after ${h12(h)}`, `cant ${o}, ${d} after ${h12(h)}`, `${d} but only after ${h12(h)}`, `${d} but not before ${h12(h)}`, `no ${o}, ${d} after ${h12(h)} works`, `after ${h12(h)} on ${d}`, `${d} after ${h12(h)}${ap(h)}. ${o} no`])) }; }
    if (shape === 10 && days.length > 1) return { free, text: lol(pick(['both', 'both work', 'either', 'either one', 'either day works', `${day(days[0])} or ${day(days[1])}`, `${day(days[0])} and ${day(days[1])} both work`, '1 and 2', '1, 2', 'any', 'doesnt matter', 'both days are good', 'im free both days', 'whatever works for yall'])) };
    if (shape === 11 && days.length > 1) { const i = rnd(2); return { free: days.map((_, n) => n === i ? [windows[0], windows[1]] : null), text: lol(pick(windows[0] <= 14 ? [`the ${['first', 'second'][i]} one`, `option ${i + 1}`, `not ${2 - i}`, `${['first', 'last'][i]} one`] : [`${i + 1}`, `${i + 1} works`, `the ${['first', 'second'][i]} one`, `option ${i + 1}`, `#${i + 1}`, `not ${2 - i}`, `${i + 1} please`, `${['first', 'last'][i]} one`])) }; }
    return { free, text: 'all of those work' };
  };
  const a = 12 + rnd(5), b = Math.min(22, a + 4 + rnd(4)), who = names.length > 1 ? `${names.slice(0, -1).join(pick([', ', ' ']))} and ${names.at(-1)}` : names[0];
  const length = { 60: pick(['1 hr', '1 hour', '60 min']), 90: pick(['90 min', '1.5 hr', 'hour and a half']), 120: pick(['2 hr', '2 hours', 'two hour']) }[mins];
  const kick = pick([`${length} hangout ${days.map(day).join(' or ')} with ${who}`, `can we do a ${length} meeting ${days.map(day).join(' or ')} w ${who}`, `hangout w/ ${who} ${days.map(day).join(' or ')}, ${length}`]);
  const guests = names.map(n => ({ name: n, ...say([a, b]) })), mine = { name: 'alex', free: days.map(() => [a, b]), text: pick([`${h12(a)}-${h12(b)}`, `${h12(a)} to ${h12(b)}${ap(b)}`, `im free ${h12(a)}${ap(a)}-${h12(b)}${ap(b)}`, `between ${h12(a)} and ${h12(b)}`]) };
  return { kick, mine, guests, days, len, script: [`alex: ${kick}`, 'alex: alex', `alex: ${pick(['yes', 'yep', 'looks good', 'ya', 'perfect'])}`, `alex: ${mine.text}`, ...guests.flatMap(g => [`+${g.name}`, `${g.name}: ${g.text}`])].join('\n') };
}
export async function playRandom(seed) {
  const c = makeChat(seed), all = [c.mine, ...c.guests], fits = (f, d, t) => f[d] && f[d][0] <= t && t + c.len <= f[d][1];
  let any = false; for (let d = 0; d < c.days.length; d++) for (let t = 9; t < 22; t += .5) if (all.every(p => fits(p.free, d, t))) any = true;
  const r = await groupChat(c.script), s = r.state, chat = () => `#${seed}\n${r.log.map(m => `${m.who}: ${m.text}`).join('\n')}`;
  if (s?.locked == null) return any ? `never locked, but there is a time\n${chat()}` : null;
  const back = Math.round((s.locked - Date.UTC(2027, 0, 1)) / 36e5 * 2) / 2, d = c.days.findIndex(x => x[2] === Math.floor(back / 24)), t = back % 24, bad = all.filter(p => d < 0 || !fits(p.free, d, t));
  return bad.length ? `locked at a time ${bad.map(p => `${p.name} ("${p.text}")`).join(', ')} can't make\n${chat()}` : null;
}
// The same friends, then whatever happens to real plans: people bail, come back, ask for other times, go quiet.
// Every text has to get an answer, and nobody may be left believing a time that isn't true.
const GUEST = ["can't make it anymore", 'yes', 'no', 'nvm', 'wait i can come now', 'can we do an hour later', 'can we do 30 min earlier', 'can we move it to sunday', 'what about monday', 'whos coming', 'what time is it', 'where is it', 'running 10 min late', 'thanks', 'see you there', "i can't come at all", 'can we make it 2 hours', 'can i bring a friend', 'after 6', 'ok', 'lol', 'stop', 'start', 'wrong number', 'maybe', 'huh', 'idk', 'sunday works', '7', 'is this still happening', 'omg so sorry i cant', 'jk i can'];
const BOSS = ['yes', 'no', 'keep it', 'move it', 'nvm', 'push it back an hour', 'make it 90 min', 'make it 30 min', 'add omar', 'remove maya', 'take leo off', 'whos coming', 'lets do monday instead', 'what about sunday at 7', 'meet at cafe luna', 'lock it in', 'after 5', 'cancel', "i can't make it anymore", 'wait i can', 'status', 'ok', 'thanks', 'actually 8', '1 hr lunch monday with nina', 'keep', 'who hasnt answered', 'hi'];
const WHEN = '(\\w{3} \\w{3} \\d+ at [\\d:]+[ap]m)', SET = new RegExp(`Locked in: ${WHEN}|You're in for ${WHEN}|It's ${WHEN}\\. Can you|Still(?: on for)? ${WHEN}\\.|It's still ${WHEN}|Staying with ${WHEN}|is keeping ${WHEN}|(?<!best is )still ${WHEN}`);
export async function playEvents(seed) {
  let x = seed * 6661 + 29; const rnd = n => { x = (x * 48271) % 2147483647; return x % n; }, pick = a => a[rnd(a.length)];
  const c = makeChat(seed), who = c.guests.map(g => g.name), more = Array.from({ length: 14 }, () => rnd(9) === 0 ? pick(['~5h', '~13h', '~13h']) : rnd(5) < 2 ? `alex: ${pick(BOSS)}` : `${pick(who)}: ${pick(GUEST)}`);
  const r = await groupChat(`${c.script}\n${more.join('\n')}`), s = r.state, wrong = [], L = r.log, { timeText } = await import('../core/engine.js'), { isIn } = await import('../core/view.js');
  L.forEach((m, i) => { // answered before the next person speaks. Someone who opted out stays unanswered
    if (/^ |^--/.test(m.who) || m.text.startsWith('(')) return;
    let j = i + 1, got = false; while (j < L.length && L[j].who.startsWith('  ->')) { if (L[j].who === `  -> ${m.who}`) got = true; j++; }
    const out = L.slice(0, i).findLast(y => y.who === m.who && /^(stop|start)$/.test(y.text))?.text === 'stop'; if (!got && !out) wrong.push(`no answer to ${m.who}: "${m.text}"`);
  });
  for (const m of L) if (m.who.startsWith('  ->') && /undefined|null|NaN|\[object|with \.| {2}|and \./.test(m.text.replace(/https:\S+/g, 'link'))) wrong.push(`broken text: ${m.text}`);
  if (s) for (const p of s.people) {
    if (p.stopped) continue; let t = null;
    for (const m of p.chat) { if (m.from !== 'bot') continue; const k = SET.exec(m.text); if (/ is off\b|^Cancelled|took you off|You're off it|cancelled it|ahead without you|is off until/.test(m.text)) t = null; if (k) t = k.slice(1).find(Boolean); }
    if (isIn(s, p) && s.phase !== 'done' && t !== timeText(s, s.locked)) wrong.push(`${p.name} is counted in for ${timeText(s, s.locked)} but was last told ${t}`);
    if (['cancelled', 'asking', 'organizer', 'stuck'].includes(s.phase) && p.invited && t) wrong.push(`${p.name} still thinks it's ${t}, but it's ${s.phase}`);
  }
  return wrong.length ? `${wrong.join('\n')}\n#${seed}\n${L.map(m => `${m.who}: ${m.text}`).join('\n')}` : null;
}
