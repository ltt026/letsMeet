// The conversation: takes messages in, updates state, writes the bot's texts. State is plain JSON.
import { almostNumber, pretty, readContacts, redact } from './contacts.js';
import { BLOCK, decide, openings, startsIn, statusAt } from './scheduler.js';
import { MAX_DAYS, WEEKDAYS, dayName, dayNumber, midnight, shortDate, weekday } from './dates.js';
import { buildPlanPrompt, checkPlan, formNames, mergePlan, parseForm, planForm, quick, DAY_START, DAY_END, hourLabel, lengthLabel, looksLikeKickoff, mattersFor, mealHours, plainly, parseCommand, parseKickoff, peopleIn, read, sameHours, whenText } from './parser.js';

export const at = (day0, day, h) => {
  const d = new Date(day0);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + day, Math.floor(h), Math.round((h % 1) * 60)).getTime();
};
export const nextMonday = now => { const d = new Date(now); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + ((8 - d.getDay()) % 7 || 7)).getTime(); };
export const place = ms => { const d = new Date(ms); return { day: d.getDay() - 1, hour: d.getHours() + d.getMinutes() / 60 }; };
export const label = ms => `${WEEKDAYS[new Date(ms).getDay()]} ${hourLabel(place(ms).hour)}`;
export const spanLabel = w => `${label(w.start)} to ${hourLabel(place(w.end).hour)}`;
const named = ms => `${WEEKDAYS[new Date(ms).getDay()]} ${shortDate(new Date(ms))}`;
// How a time reads in this plan: "Thu 7pm" when it can only mean next week, otherwise "Thu Jan 14 at 7pm". spanLine is for lists, spanText for sentences.
const plain = (s, ms) => !s.dated && s.days.includes(dayNumber(s.day0, ms));
export const timeText = (s, ms) => plain(s, ms) ? label(ms) : `${named(ms)} at ${hourLabel(place(ms).hour)}`;
export const spanLine = (s, w) => plain(s, w.start) ? spanLabel(w) : `${named(w.start)}, ${hourLabel(place(w.start).hour)} to ${hourLabel(place(w.end).hour)}`;
export const spanText = (s, w) => plain(s, w.start) ? spanLabel(w) : `${named(w.start)} from ${hourLabel(place(w.start).hour)} to ${hourLabel(place(w.end).hour)}`;
export const toHours = (s, w) => ({ day: dayNumber(s.day0, w.start), from: place(w.start).hour, to: place(w.end).hour });
// The days this plan covers, for reading dates in a text. See core/dates.js.
const todayIs = s => midnight(s.now ?? s.today);
export const frame = s => ({ first: s.day0, wd: new Date(s.day0).getDay(), days: s.days, today: dayNumber(s.day0, todayIs(s)), dated: s.dated });
// What to assume when no date is given: the coming week over a link, next Monday to Friday by text.
const usual = s => { const first = todayIs(s), mon = dayNumber(first, nextMonday(first)); return { first, wd: new Date(first).getDay(), today: 0, dated: true, days: s.links ? [1, 2, 3, 4, 5, 6, 7] : [0, 1, 2, 3, 4].map(d => mon + d) }; };
const isUsualWeek = (s, f) => !s.links && String(f.days.map(d => at(f.first, d, 0))) === String(usual(s).days.map(d => at(usual(s).first, d, 0)));
export const lastDay = s => at(s.day0, s.days.at(-1), 24);
// The same bot runs over texts (demo, later SMS) and over a shared link (web), where nobody needs a phone number.
const say = (s, texting, link) => s.links ? link : texting;
const list = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a.at(-1);
// For texts: nobody wants to read 40 names.
const some = a => a.length > 5 ? `${a.slice(0, 3).join(', ')} and ${a.length - 3} others` : list(a);
// "a dinner", "an interview", but just "food" and "drinks".
const some1 = s => { const t = s.title.toLowerCase(); return /^(food|drinks|boba|karaoke|bowling|gym|bbq|trivia|.*[^s]s)$/.test(t) ? t : `${/^[aeio]|^u(?!ni|se)/.test(t) ? 'an' : 'a'} ${t}`; };
const cap = t => t[0].toUpperCase() + t.slice(1);

// cast: [{id,name,organizer,connected,events:[{start,end,what}]}]
const makePerson = c => ({
  id: c.id, name: c.name, phone: c.phone ?? null, organizer: !!c.organizer, connected: !!c.connected, calendar: c.connected ? c.events : [], isNew: false,
  required: true, invited: false, out: null, asked: null, guess: null, questions: 0, nudged: 0, stopped: false, late: false, eager: false, heard: false, holds: false, knows: false, list: null, wants: false, misses: 0, savedSeq: null, ai: 0, unread: 0, chat: [], said: [],
});
// monday: the week the demo's calendars are for. now: the real time, or null to leave the clock out of it (tests).
export function newState(cast, monday, now = null) {
  return {
    day0: monday, days: [0, 1, 2, 3, 4], dated: false, today: now ?? at(monday, -3, 0), phase: 'start', title: '', length: 0, options: [], locked: null, was: null, texts: 0, decisions: [], ai: 0, limits: [], place: null, now, meeting: 0, seq: 0, seen: [], hurry: false, lastAsk: null, move: null, draft: null, planAI: 0, planMiss: 0,
    links: false, uid: null, needs: [], blocked: [], usage: { since: null, total: 0, by: {} }, people: cast.map(makePerson),
  };
}
export const person = (s, id) => s.people.find(p => p.id === id);
export const boss = s => s.people.find(p => p.organizer);
export const group = s => s.people.filter(p => p.invited && !p.out);
// Only looks up the names it will show, which keeps the final text to a big group cheap.
const names = (s, ids) => { const n = i => person(s, i).name; return ids.length > 5 ? `${ids.slice(0, 3).map(n).join(', ')} and ${ids.length - 3} others` : list(ids.map(n)); };
const tell = (p, text, more) => { if (p.stopped) return; p.chat.push({ from: 'bot', text, ...more }); p.unread++; p.heard = true; if (more?.invite) p.holds = true; };
// The hours worth considering: the plan's days, minus anything the organizer ruled out up front, minus the past.
const soon = (s, ws) => s.now === null ? ws : ws.map(w => ({ start: Math.max(w.start, Math.ceil(s.now / BLOCK) * BLOCK), end: w.end })).filter(w => w.end - w.start >= s.length);
const week = s => soon(s, s.limits.length ? s.limits : s.days.map(d => ({ start: at(s.day0, d, DAY_START), end: at(s.day0, d, DAY_END) })));
// One time isn't numbered, so a "1" back can only be one o'clock.
const numbered = (s, ws) => ws.length === 1 ? spanLine(s, ws[0]) : ws.map((w, i) => `${i + 1}. ${spanLine(s, w)}`).join('\n');
// Taking in a time the plan didn't cover.
function widen(s, w, all = false) { // all: they said to go past the hours they gave before
  const day = dayNumber(s.day0, w.start), sameDay = s.limits.filter(l => dayNumber(s.day0, l.start) === day);
  // "thursdays" for a plan that's after 7pm still means after 7pm.
  if (!all && sameDay.length && w.start <= at(s.day0, day, DAY_START) && w.end >= at(s.day0, day, DAY_END)) return;
  for (const l of sameDay) if (l.start <= w.end && l.end >= w.start) { w = { start: Math.min(l.start, w.start), end: Math.max(l.end, w.end) }; s.limits.splice(s.limits.indexOf(l), 1); }
  if (s.limits.length || sameDay.length || !s.days.includes(day)) { if (!s.limits.length && !sameDay.length) s.limits = s.days.map(d => ({ start: at(s.day0, d, DAY_START), end: at(s.day0, d, DAY_END) })); s.limits.push(w); }
  if (!s.days.includes(day)) s.days = [...s.days, day].sort((a, b) => a - b);
}
const drop = (s, gone) => { s.decisions = s.decisions.filter(d => !gone(d)); };
const fits = (s, p) => startsIn(s.options, s.length).some(t => goes(s, p, t));
const goes = (s, p, start) => ['yes', 'maybe'].includes(statusAt(p, start, s.length));
const going = s => group(s).filter(p => goes(s, p, s.locked)).map(p => p.id);
const moving = (s, p) => !!s.move && s.move.ids.includes(p.id); // being asked whether a new time works
const whole = s => Math.ceil(s.length / BLOCK) * BLOCK; // the meeting's length in full half hours
export const plan = s => decide({ people: group(s), windows: soon(s, s.options), length: s.length });
// What a new message from p should be read against.
export const context = (s, p) => {
  let w = moving(s, p) ? [{ start: s.move.start, end: s.move.start + s.length }] : s.locked !== null ? [{ start: s.locked, end: s.locked + s.length }] : p.asked || p.list || (s.options.length ? s.options : week(s)); // the last list they were actually shown
  if (!w.length) w = [{ start: at(s.day0, s.days[0], DAY_START), end: at(s.day0, s.days[0], DAY_END) }]; // every day of the plan has gone by
  return { windows: w.map(w => toHours(s, w)), title: s.title, frame: frame(s) };
};

// Reading a reply. AI reads anything that needs interpreting, because in tests the plain rules made nearly all the silent mistakes
// (see bench/two-step.js). Taps, numbers and a plain yes or no never need it. Returns { reply, ai }: if ai is true, ask AI, and use
// reply only if that fails. Each question gets two AI reads at most, then the bot asks for an exact format, so a muddle can't run up a bill.
export const AI_PER_QUESTION = 2, aiPerMeeting = s => 10 + 3 * group(s).length;
export function understand(s, p, text) {
  const { reply, plain, sure } = read(text, context(s, p));
  if (plain) return { reply, ai: false };
  const waiting = p.asked || p.guess || p.wants || moving(s, p);
  if (!waiting && !mattersFor(text)) return { reply: { intent: 'chat', times: [] }, ai: false };
  return { reply: sure ? reply : { intent: 'unclear', times: [], exact: true, text }, ai: p.ai < AI_PER_QUESTION && s.ai < aiPerMeeting(s) && mayAI(s, p) };
}
export const usedAI = (s, p) => { p.ai++; s.ai++; spend(s, p); };
// Cancelling and starting again resets the limits above, so these don't reset until a day has passed.
export const AI_PER_PERSON_DAY = 20, AI_PER_CHAT_DAY = 40;
const spend = (s, p) => { s.usage.total++; s.usage.by[p.id] = (s.usage.by[p.id] || 0) + 1; };
const mayAI = (s, p) => s.usage.total < AI_PER_CHAT_DAY && (s.usage.by[p.id] || 0) < AI_PER_PERSON_DAY;
export function clock(s, now) { if (s.usage.since === null || now - s.usage.since >= 864e5) s.usage = { since: now, total: 0, by: {} }; }
// A question with a list. intro is the text without the list, for screens that draw the list as buttons.
// An example made from days this plan really has.
const exact = s => {
  const f = frame(s), from = s.options.length && ['asking', 'stuck'].includes(s.phase) ? s.options : s.limits, days = from.length ? [...new Set(from.map(w => dayNumber(s.day0, w.start)))] : f.days, few = days.length > 4 ? days.slice(3, 5) : days.slice(0, 2);
  return few.map((d, i) => { const w = from.find(w => dayNumber(s.day0, w.start) === d), h = w && toHours(s, w); return `${dayName(f, d)} ${h && (h.from > DAY_START || h.to < DAY_END) ? `${hourLabel(h.from)}-${hourLabel(Math.min(h.to, h.from + Math.max(2, s.length / 36e5)))}` : ['7pm-9pm', '3pm-5pm'][i]}`; }).join(', ');
};
const justNumbers = (s, p) => p.asked.length > 1 ? `Send just the numbers that work, or the exact times like "${exact(s)}", or "none"` : `Reply "yes" if this works, or send the exact times that do, like "${exact(s)}", or "none"`;
const tellOptions = (s, p, intro) => { if (p.asked.length === 1) intro = intro.replace(/(Which|Any) of these work\?$/, 'Does this work for you?'); p.list = p.asked; p.guess = null; tell(p, `${intro}\n${numbered(s, p.asked)}`, { intro, options: p.asked }); };

// ---- questions only the organizer can answer ----
const QUESTIONS = {
  out: (s, n) => [`${n} can't come at all${s.dated ? '' : ' next week'}. Go ahead without them?${say(s, '', ' "No" cancels it.')}`, `Yes, without ${n}`, 'No, cancel it'],
  move: (s, n) => {
    const d = s.decisions[0], p = person(s, d.ids[0]), t = moveLabel(s, d), busy = group(s).filter(q => q !== p && !q.organizer && statusAt(q, d.start, s.length) === 'no').map(q => q.name);
    const look = busy.length ? `${some(busy)} ${busy.length > 1 ? 'look' : 'looks'} busy then, but nobody you need does.` : "It doesn't clash with anyone's calendar.";
    if (s.locked === null) return [`${n} asked about ${t} instead. ${look} Offer it to everyone?`, `Offer ${t}`, 'No'];
    return [`${n} ${goes(s, p, s.locked) ? 'asked' : `can't make ${timeText(s, s.locked)}, but asked`} if it could be ${t}. ${look} Check it with everyone?`, `Check ${t}`, `Keep ${timeText(s, s.locked)}`];
  },
  cancel: () => ["There's no meeting without you. Cancel it?", 'Cancel it', 'Keep going'],
  silent: (s, n) => [`${front(s).coming.length < 2 ? 'Nobody else has answered, even after a nudge.' : `${n} still ${s.decisions[0].ids.length > 1 ? "haven't" : "hasn't"} answered, even after a nudge. ${timeText(s, s.near)} works for everyone who has.`} Lock it in without waiting?`, `Lock in ${timeText(s, s.near)}`, 'Give it more time'],
  dropped: (s, n) => [`${n} can't make ${timeText(s, s.locked)} anymore. Keep it without them?${say(s, '', ' If not, I\'ll look for a new time.')}`, `Keep ${timeText(s, s.locked)}`, 'Find a new time'],
  length: (s, n) => { const d = s.decisions[0]; return [`${n} asked if it can be ${lengthLabel(d.mins)} instead of ${lengthLabel(s.length / 6e4)}. OK?`, `Make it ${lengthLabel(d.mins)}`, 'No']; },
  join: (s, n) => [`${n} ${say(s, 'texted me', 'opened the link')} but isn't on the list. Add them?`, `Add ${n}`, 'No'],
  stuck: (s, n) => {
    const again = s.was !== null && s.near === s.was, why = again ? "I couldn't find another time that works for everyone you need. The best is still" : `${s.dated ? 'None of those dates work' : 'No time next week works'} for everyone you need. The closest is`;
    return [`${why} ${timeText(s, s.near)}, without ${n}. Go with that?${say(s, '', ' "No" cancels it, or send another day or time to try.')}`, `Go without ${n}`, 'No, cancel it'];
  },
};
export const question = s => { const d = s.decisions[0]; return d ? { ...d, text: QUESTIONS[d.type](s, names(s, d.ids)), } : null; };
function raise(s, type, ids, more) {
  if (s.decisions.some(d => d.type === type && String(d.ids) === String(ids))) return;
  // News about who can come goes ahead of requests that can wait.
  const urgent = d => ({ cancel: 0, out: 0, dropped: 0, move: 1, stuck: 1, silent: 1 })[d.type] ?? 2, q = { type, ids, ...more };
  const i = s.decisions.findIndex(d => urgent(d) > urgent(q));
  if (i === 0) s.decisions[0].shown = false; // it gets asked again once it's back at the front
  s.decisions.splice(i < 0 ? s.decisions.length : i, 0, q);
  showNext(s);
}
// The organizer always sees the question at the front of the queue, however it got there.
function showNext(s) {
  const d = s.decisions[0];
  if (!d || d.shown) return;
  d.shown = true; s.lastAsk = 'decision'; tell(boss(s), question(s).text[0]);
}
// Lets go of the locked time, along with every question that was about it.
function unlock(s, quiet = false) {
  if (!quiet) tell(boss(s), `OK, ${timeText(s, s.locked)} is off. Looking for a new time.`);
  s.was = s.locked; s.locked = null; s.options = []; s.phase = 'asking'; s.hurry = false;
  for (const p of s.people) p.asked = null;
  s.move = null; drop(s, d => ['dropped', 'silent', 'move'].includes(d.type));
}
// True if only the organizer is left, in which case it's cancelled.
function alone(s) {
  if (s.locked === null || going(s).length > 1 || group(s).some(p => p.asked) || s.decisions.some(d => d.type === 'dropped')) return false;
  tell(boss(s), "That leaves just you, so I've cancelled it."); cancel(s); return true;
}
export function decideFor(s, yes) {
  const org = boss(s), n = org.chat.length, { type, ids } = s.decisions[0];
  answerDecision(s, yes); settleMove(s);
  if (org.chat.length === n) tell(org, s.locked !== null && type !== 'join' ? `OK, it's still ${timeText(s, s.locked)}.` : yes ? `OK, I'm on it. ${say(s, "I'll text you", "It'll show up here")} when it's set.` : `OK, I've told ${names(s, ids)}.`); // never leave them wondering if it went through
  showNext(s);
}
function answerDecision(s, yes) {
  const { type, ids, mins, start, end } = s.decisions.shift(), who = ids.map(i => person(s, i));
  if (type === 'cancel' ? yes : (type === 'out' || type === 'stuck') && !yes) return cancel(s);
  if (type === 'length') {
    if (yes) { s.decisions.unshift({ type, ids, mins }); return setLength(s, mins); }
    for (const p of who) tell(p, `${boss(s).name} wants to keep it at ${lengthLabel(s.length / 6e4)}.`);
  }
  if (type === 'out') { for (const p of who) p.required = false; tell(boss(s), `OK, going on without ${names(s, ids)}.`); }
  if (type === 'stuck') { for (const p of who) p.required = false; s.near = null; }
  if (type === 'move') return answerMove(s, who[0], { start, end }, yes);
  if (type === 'silent') {
    if (yes) {
      const f = front(s);
      if (f.ready && f.start !== s.near) { s.near = f.start; return raise(s, 'silent', ids); } // the best time changed since we asked
      for (const p of who) p.required = false;
      s.hurry = true;
    } else tell(boss(s), `OK, I'll keep waiting for ${names(s, ids)}. A message from you might work better than one from me.`);
  }
  if (type === 'join') for (const p of who) {
    if (yes) { Object.assign(p, { invited: true, out: null, required: false, said: [], guess: null }); tell(p, `${boss(s).name} added you.`); tell(boss(s), `Added ${p.name}.`); }
    else tell(p, `${boss(s).name} says you're not needed for this one.`);
  }
  if (type === 'dropped') {
    if (yes && alone(s)) return;
    if (yes) { for (const p of who) p.required = false; announce(s, `${names(s, ids)} can't make it. ${boss(s).name} is keeping ${timeText(s, s.locked)}, so it's still on.`, ids); for (const p of who) tell(p, `${boss(s).name} is keeping ${timeText(s, s.locked)}, so it's going ahead without you. Text me if that changes.`); }
    else unlock(s);
  }
  if (type === 'join' && yes && s.locked !== null) {
    for (const p of who) askLocked(s, p);
  } else advance(s);
  if (type === 'dropped' && !yes) sayOff(s, s.was, `${names(s, ids)} can't make it`);
  if (type === 'out' && s.phase === 'asking') for (const p of group(s)) if (!p.organizer && p.questions && !p.asked) tell(p, `${names(s, ids)} can't come, so we're going ahead without them.${waiting(s, p)}`);
}
// The old time is dead and there's no new one yet. Anyone being asked again already heard it in that text.
function sayOff(s, off, why) {
  if (s.locked !== null || off === null || s.phase === 'cancelled') return;
  for (const p of group(s)) if (!p.organizer && !p.asked) tell(p, `${timeText(s, off)} is off because ${why}. I'm finding a new time and ${say(s, "will text you when it's set", "it'll show up here")}.`);
}
// Everyone already in hears about changes, not just whoever caused them.
function announce(s, text, except = []) {
  if (alone(s)) return;
  s.seq++; // same event, new revision, so calendars update it instead of adding another
  for (const p of group(s)) if (!except.includes(p.id)) { const on = goes(s, p, s.locked); tell(p, text + (on ? ' Your invite is updated.' : ''), { invite: on }); }
}

function askLocked(s, p) { p.asked = [{ start: s.locked, end: s.locked + s.length }]; p.questions++; p.ai = 0; p.guess = null; p.knows = true; tell(p, `It's ${timeText(s, s.locked)}. Can you make it?`, { options: p.asked }); }
function cancel(s, quiet = false) { // quiet: the organizer has just been told why
  const last = s.locked ?? s.was; if (last !== null) s.seq++;
  s.phase = 'cancelled'; s.decisions = []; s.move = null; s.draft = null; s.dead = last; s.locked = null;
  const told = s.people.filter(p => !p.organizer && p.invited && p.heard);
  for (const p of told) tell(p, `The ${s.title.toLowerCase()} is off${s.dated ? '' : ' for next week'}.`, { invite: p.holds });
  for (const p of s.people) p.asked = null;
  s.alone = null; if (quiet) return;
  tell(boss(s), `Cancelled.${told.length && s.links ? ' Anyone who has answered will hear about it.' : told.length ? ` I've told ${some(told.map(p => p.name))}.` : s.people.some(p => !p.organizer && p.heard) ? '' : ` Nobody else had ${say(s, 'been texted', 'heard about it')}.`}`, { invite: boss(s).holds });
}
const tooLong = (mins, limits = []) => { const h = limits[0]?.from; return limits.length && limits.every(l => l.from === h && l.to >= DAY_END) ? `${lengthLabel(mins)} from ${hourLabel(h)} would run past 10pm, and I can only plan between 9am and 10pm for now. Want to start earlier, or make it shorter?` : `${lengthLabel(mins)} doesn't fit in that time. What other times could work? I plan between 9am and 10pm.`; };
function setLength(s, mins) {
  if (mins * 60e3 === s.length) return tell(boss(s), `It's already ${lengthLabel(mins)}.`);
  if (s.limits.length && s.limits.every(w => w.end - w.start === s.length)) s.limits = s.limits.map(w => ({ start: w.start, end: Math.min(at(s.day0, dayNumber(s.day0, w.start), DAY_END), w.start + mins * 60e3) }));
  if (!startsIn(week({ ...s, length: mins * 60e3 }), mins * 60e3).length) return tell(boss(s), tooLong(mins));
  const start = s.locked, in_ = start !== null ? going(s) : [], size = new Map(s.people.map(p => [p, p.chat.length]));
  const wanted = s.decisions.filter(d => d.type === 'length' && d.mins === mins).flatMap(d => d.ids);
  if (start !== null && goes(s, boss(s), start)) boss(s).said.push({ kind: 'free', firm: true, start, end: start + Math.ceil(mins * 60e3 / BLOCK) * BLOCK }); // it's their idea
  s.length = mins * 60e3; s.move = null;
  drop(s, d => d.type === 'move' || (d.type === 'length' && d.mins === mins));
  if (start !== null && in_.every(i => goes(s, person(s, i), start))) {
    const joined = going(s).filter(i => !in_.includes(i));
    drop(s, d => d.type === 'dropped' && d.ids.every(i => joined.includes(i)));
    for (const d of s.decisions) if (d.type === 'dropped') d.shown = false; // still needs an answer
    announce(s, `It's now ${lengthLabel(mins)}, still ${timeText(s, start)}.${joined.length ? ` ${names(s, joined)} can make it now.` : ''}`);
  } else {
    const stays = start !== null && start + mins * 60e3 <= at(s.day0, dayNumber(s.day0, start), DAY_END) && goes(s, boss(s), start);
    if (start !== null) unlock(s, stays);
    tell(boss(s), `OK, ${lengthLabel(mins)} it is.${stays ? ` ${timeText(s, start)} is off until I've checked that everyone can still make it.` : ''}`);
    s.options = []; drop(s, d => d.type === 'silent' || d.type === 'stuck');
    boss(s).asked = null;
    advance(s);
    if (start !== null) sayOff(s, start, `it's now ${lengthLabel(mins)}`);
  }
  for (const i of wanted) { const p = person(s, i); if (p.chat.length === size.get(p)) tell(p, `${boss(s).name} agreed. It's now ${lengthLabel(mins)}.`); }
}
// Over a link, a name is enough: they claim it when they open the link. Returns the new people's ids.
export const MAX_PEOPLE = 40;
function enroll(s, unknown, loose = false) { // loose: "Maya" doesn't make a second person next to "Maya Chen"
  const ids = [];
  for (const raw of unknown) {
    const name = String(raw).replace(/[^\p{L}\p{M}\p{N}' .-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 30);
    if (!/\p{L}/u.test(name) || s.people.length >= MAX_PEOPLE || s.people.some(p => p.name.toLowerCase() === name.toLowerCase() || loose && p.name.toLowerCase().split(' ').includes(name.toLowerCase()))) continue;
    const p = makePerson({ id: `g${s.people.reduce((n, q) => Math.max(n, +q.id.slice(1) || 0), 0) + 1}`, name }); s.people.push(p); ids.push(p.id);
  }
  return ids;
}
// Someone opened the link and says who they are. New names wait for the organizer's okay. Returns their id, or null if the plan isn't open yet or is full.
export function join(s, name) {
  const known = s.people.find(p => p.name.toLowerCase() === String(name).trim().toLowerCase());
  if (known) return known.organizer ? null : known.id;
  if (['start', 'confirm', 'cancelled', 'done'].includes(s.phase)) return null;
  const [id] = enroll(s, [name]); if (!id) return null;
  tell(person(s, id), `Hi! You weren't on ${boss(s).name}'s list, so I've asked if you should be.`); raise(s, 'join', [id]); showNext(s);
  return id;
}
// Their real calendar, as busy times only. Anything they were being asked gets worked out again.
export function setCalendar(s, id, busy) {
  const p = person(s, id); p.calendar = busy.map(({ start, end }) => ({ start, end })); p.connected = true;
  const none = p.organizer && s.phase === 'organizer' && !p.asked; // told there's no time open, so a corrected calendar is their answer
  if (!p.asked && !none || s.locked !== null || !['organizer', 'asking'].includes(s.phase)) return tell(p, "Got your calendar. I only keep the busy times, not what they are.");
  if (!none) p.said = [];
  p.asked = p.guess = p.list = null; p.questions = 0;
  tell(p, "Got your calendar. I only keep the busy times, not what they are.");
  if (p.organizer) s.options = [];
  const n = p.chat.length; advance(s); settleMove(s); showNext(s);
  if (!p.organizer && !p.asked && p.chat.length === n) tell(p, s.phase === 'asking' ? "Nothing to pick right now. I'll show you here when there's a time." : "That's all I need for now.");
}
function add(s, ids) {
  for (const id of ids) {
    const p = person(s, id);
    if (p.invited && !p.out) { tell(boss(s), `${p.name} is already on it.`); continue; }
    drop(s, d => d.ids.includes(id));
    Object.assign(p, { invited: true, out: null, required: s.locked === null, said: [], guess: null, asked: null, questions: 0, list: null });
    if (p.stopped) { p.invited = false; tell(boss(s), `${p.name} asked me not to text them, so you'll have to ask yourself.`); continue; }
    tell(boss(s), `Added ${p.name}.`);
    if (s.locked !== null) { tell(p, `Hey ${p.name}, ${boss(s).name} added you to ${some1(s)}.${p.isNew ? ` I'm a scheduling bot, and ${boss(s).name} gave me your number. Reply STOP to opt out.` : ''}`); p.isNew = false; askLocked(s, p); }
  }
  if (s.locked === null) { s.options = []; advance(s); }
}
function remove(s, ids) {
  const gone = [];
  for (const id of ids) {
    const p = person(s, id);
    if (!p.invited) { tell(boss(s), `${p.name} isn't on it.`); continue; }
    gone.push(id); p.invited = false; p.asked = null; drop(s, d => d.ids.includes(id));
    if (p.heard) tell(p, `${boss(s).name} took you off the ${s.title.toLowerCase()}, so you're free.`, { invite: p.holds });
    tell(boss(s), `Took ${p.name} off.`);
  }
  if (!gone.length) return;
  if (group(s).length < 2) { tell(boss(s), "That leaves just you, so I've cancelled it."); return cancel(s); }
  if (s.locked !== null) return announce(s, `${names(s, gone)} ${gone.length > 1 ? "aren't" : "isn't"} on it anymore. Still ${timeText(s, s.locked)}.`);
  s.options = []; advance(s);
}
function statusText(s, p, who = false) {
  if (s.phase === 'cancelled') return `The ${s.title.toLowerCase()} is cancelled.`;
  if (s.phase === 'done') return `The ${s.title.toLowerCase()} already happened.`;
  if (s.locked !== null) return `${cap(s.title)} is ${timeText(s, s.locked)}${s.place ? ` at ${s.place}` : ''}, ${lengthLabel(s.length / 6e4)}. In: ${names(s, going(s))}.${who === true && pending(s).length ? ` Waiting on ${some(pending(s).map(q => q.name))}.` : ''}${p.organizer && s.decisions.length ? ` ${question(s).text[0]}` : ''}`;
  const w = s.people.filter(q => q.invited && !q.out && q.asked && q !== p).map(q => q.name), d = s.options.length ? plan(s) : null;
  return `Not set yet.${d && d.start !== null && s.phase === 'asking' ? ` ${timeText(s, d.start)} is in front.` : ''}${w.length ? ` Waiting on ${some(w)}.` : p.asked ? " I'm waiting on your answer." : ''}${who === true ? ` Invited: ${some(group(s).map(q => q.name))}.` : ''}${p.organizer && s.decisions.length ? ` ${question(s).text[0]}` : ''}`;
}

// ---- messages in ----
// Every incoming text starts here. msgId: the provider's message id, because webhooks get delivered twice.
// Returns 'done'; 'plan' when it's the organizer describing a plan or changing one, for readPlan() then startPlan();
// or 'read' when it's about availability, for understand() then reply().
export function route(s, id, text, msgId) { const next = receive(s, id, text, msgId); settleMove(s); showNext(s); return next; }
function receive(s, id, text, msgId) {
  if (msgId != null) { if (s.seen.includes(msgId)) return 'done'; s.seen.push(msgId); if (s.seen.length > 200) s.seen.shift(); }
  const p = person(s, id); if (!p) return 'done';
  text = String(text ?? '').slice(0, 500);
  // Numbers aren't needed over a link, so they aren't kept.
  if (s.links && p.organizer && !/\b(call|text|reach|dial|ring)\b/i.test(text)) text = readContacts(text).rest || text;
  const org = boss(s), others = s.people.filter(q => !q.organizer).map(q => q.name); let c = parseCommand(text, others);
  if (p.stopped) { if (c?.type !== 'start') { addMine(s, id, text); return 'done'; } p.stopped = false; s.blocked = s.blocked.filter(n => n !== p.phone); addMine(s, id, text); tell(p, "You're back on. I'll text you if something needs you."); return 'done'; }
  if (c?.type === 'stop') {
    addMine(s, id, text); tell(p, "Done, I won't text you again. Text START to undo that."); p.stopped = true; if (p.phone) s.blocked.push(p.phone); // blocked by number, whatever name it's saved under
    if (s.phase === 'start' || s.phase === 'cancelled' || s.phase === 'done') return 'done';
    if (p.organizer) { cancel(s); return 'done'; }
    drop(s, d => d.ids.includes(id));
    if (p.invited) {
      p.invited = false; p.asked = null;
      tell(org, `${p.name} asked me to stop texting them, so I took them off.`);
      if (s.locked !== null) announce(s, `${p.name} isn't on it anymore. Still ${timeText(s, s.locked)}.`, [org.id]);
      else if (group(s).length < 2) cancel(s); else { s.options = []; advance(s); if (s.phase === 'confirm') showPlan(s); }
    }
    return 'done';
  }
  if (p.organizer && !s.links) {
    const { people, rest } = readContacts(text);
    // "1 hr call w/ Maya and Priya 713-555-0134" is a plan with a new contact in it.
    if (people.length && ['start', 'confirm', 'cancelled', 'done'].includes(s.phase) && looksLikeKickoff(rest, [...others, ...people.map(c => c.name).filter(Boolean)])) {
      for (const c of people) if (c.name && !s.people.some(q => q.phone === c.number || q.name.toLowerCase() === c.name.toLowerCase()) && !s.blocked.includes(c.number)) s.people.push(Object.assign(makePerson({ id: `c${s.people.length}-${c.number.slice(-4)}`, name: c.name, phone: c.number }), { isNew: true }));
      addMine(s, id, text); return 'plan';
    }
    if (people.length || s.needs.length) { addMine(s, id, text); if (contactText(s, p, text)) return 'done'; p.chat.pop(); s.texts--; }
  }
  if (p.organizer && looksLikeKickoff(text, others) && c?.type !== 'length') {
    if (['start', 'confirm', 'cancelled', 'done'].includes(s.phase)) { addMine(s, id, text); return 'plan'; }
    addMine(s, id, text); tell(p, `I can only plan one thing at a time for now. Text "cancel" to drop the ${s.title.toLowerCase()} first.`); return 'done';
  }
  if (s.phase === 'start' || (s.phase === 'confirm' && !p.organizer)) {
    addMine(s, id, text);
    if (p.organizer) return 'plan';
    else { tell(p, "Hi! I'm a scheduling bot. Nothing's being planned with you right now."); p.heard = false; } // they still don't know about any plan
    return 'done';
  }
  addMine(s, id, text);
  if (s.phase === 'confirm') return checkingPlan(s, p, c, text);
  if (p.organizer) {
    const q = question(s);
    if (/^(lock|book) it( in)?( now)?$/i.test(text.trim())) { if (q?.type === 'silent') decideFor(s, true); else if (canLock(s)) lockNow(s); else tell(p, s.locked !== null ? `It's already locked for ${timeText(s, s.locked)}.` : "I can't lock it yet. Someone you need hasn't confirmed."); return 'done'; }
    if (q) {
      // Buttons always answer the question. A typed yes or no answers whatever was asked last, and only if it's just that:
      // "can't make it anymore" is news about Alex, not a no to "Add Sam?".
      const said = text.trim(), word = said.toLowerCase().replace(/[^a-z' ]/g, '').trim(), typed = !(p.asked && s.lastAsk === 'times') && !/\d/.test(said); // "ok 7:30" isn't an ok
      const yes = said === q.text[1] || (typed && /^(y|ye|yes|yea|yeah|yep|yup|sure|ok|okay|k|kk|go ahead|go for it|do it|sounds good|fine|yes please|thats fine|that's fine)$/.test(word));
      const no = said === q.text[2] || (typed && /^(n|no|nah|nope|no thanks|dont|don't|not yet|no way)$/.test(word));
      // What people say instead of yes and no: "ugh ok", "keep it", "move it".
      const plain = word.replace(/'/g, ''), other = typed && !yes && !no && ({ dropped: [/^((lets )?keep( it)?( without (them|him|her))?|still on|go without( them)?|its fine)$/, /^((lets )?(move|change|reschedule)( it)?|(find )?(a )?new time|pick another time)$/],
        out: [/^(go (on )?(ahead )?without( them| him| her)?|(ok |fine )?without (them|him|her)|keep it)$/, null], stuck: [/^(go (on )?(ahead )?without( them| him| her)?|(ok |fine )?without (them|him|her)|lock it( in)?)$/, null], silent: [/^(dont wait|go without( them)?|lock)$/, /^(wait|keep waiting|give (it|them) (more )?time)$/], cancel: [null, /^(keep( it)?( going)?|no dont)$/], move: [/^(ask (them|everyone)|check( it)?( with (them|everyone))?|offer it)$/, /^((lets )?(keep|leave)( it)?( (the same|as is|as it is))?)$/] })[q.type];
      const also = !typed || yes || no ? null : (other?.[0]?.test(plain) || !p.asked && q.type !== 'cancel' && !/\b(i|im)\b/.test(plain) && plainly(plain) === 'yes' ? true : other?.[1]?.test(plain) ? false : null);
      if (also === true || also === false) { decideFor(s, also); return 'done'; }
      if (yes || no) { decideFor(s, yes); return 'done'; }
      // "nah 6" to "could it be 7?" keeps the 6.
      const kept = q.type === 'move' && /^\W*(?:no+|nah+|nope)\b[\s,]*(?:lets |keep |stick with |stay |do |at |it |its )*(\d{1,2})(?::?(\d\d))? ?(?:am|pm)?\W*$/i.exec(said.replace(/['’]/g, ''));
      if (kept && (s.locked !== null ? [s.locked] : s.options.map(o => o.start)).some(t => +kept[1] % 12 + (kept[2] ?? 0) / 60 === place(t).hour % 12)) { decideFor(s, false); return 'done'; }
      const at_ = q.type === 'stuck' && s.near !== null && /^(?:(?:ok|okay|yes|yeah|yea|fine|sure|lets do|do|go with|ill take|at) )*(\d{1,2})(?::?(\d\d))? ?(?:am|pm)?(?: (?:then|works|it is|is fine|is good))*$/.exec(said.toLowerCase().replace(/['’.!,]/g, '').trim()), near = at_ && place(s.near).hour; // "ok 7:30" is a yes to 7:30
      if (at_ && +at_[1] % 12 + (at_[2] ?? 0) / 60 === near % 12) { decideFor(s, true); return 'done'; }
    }
  }
  // Someone just asked where it is, so "main st lanes" is the answer.
  const spot = p.organizer && s.wherePlease && !c && !quick(text) && text.trim().replace(/^(its |it's |it’s |prob |probably )?(at |in )?/i, '').replace(/[.!\s]+$/, '');
  if (spot && spot.length > 2 && spot.split(/\s+/).length <= 6 && !/\?|\b(mon|tue|wed|thu|fri|sat|sun)[a-z]*\b|\b(today|tonight|tomorrow|tmrw|am|pm|idk|dunno|sure|yet|later|soon|tbd|know|will|ill|let|lets|like|i|im|we|you|u|they|cant|dont|not|no|move|make|keep|push|change|noon|after|before|around)\b|^\d{1,2}(:\d\d)?$/i.test(spot.replace(/['’]/g, ''))) c = { type: 'place', place: spot };
  if (c) { if (command(s, p, c, text)) return 'done'; }
  return 'read';
}
function command(s, p, c, text) {
  const org = boss(s), over = s.phase === 'cancelled' || s.phase === 'done', ids = (c.who || []).map(n => s.people.find(q => q.name === n).id);
  if (c.type === 'status') return tell(p, p.invited ? statusText(s, p, c.list) : "You're not on anything right now."), true;
  if (s.phase === 'done' && p.invited) return tell(p, statusText(s, p)), true;
  if (c.type === 'where' && !p.invited) return tell(p, "You're not on anything right now."), true;
  if (over || !p.invited) return false;
  if (c.type === 'where') return tell(p, s.place ? `It's at ${s.place}.` : p.organizer ? 'You haven\'t told me. Text "meet at ..." and I\'ll pass it on.' : `No place yet. I've asked ${org.name}.`), !s.place && !p.organizer && (s.wherePlease = true, tell(org, `${p.name} is asking where it is. Text me the place and I'll tell everyone.`)), true;
  if (c.type === 'shift') {
    if (s.locked === null) return p.asked ? tellOptions(s, p, "There's no set time to move yet. Which of these work?") : tell(p, `There's no set time to move yet. ${statusText(s, p)}`), true;
    const day = dayNumber(s.day0, s.locked), from = place(s.locked).hour + c.mins / 60, to = from + s.length / 36e5;
    if (from < DAY_START || to > DAY_END) return tell(p, `That would be outside 9am to 10pm, and I can't plan that yet. It's still ${timeText(s, s.locked)}.`), true;
    answered(s, p); return suggest(s, p, [{ kind: 'free', day, from, to }]), true;
  }
  if (c.type === 'late') {
    if (s.locked === null) return false;
    if (!goes(s, p, s.locked)) handle(s, p.id, { intent: 'yes', times: [] }); // "omw" from someone not counted yet means they're coming
    const others = group(s).filter(q => q !== p && (q.asked || goes(s, q, s.locked)));
    for (const q of others) tell(q, `From ${p.name}: "${text.trim().slice(0, 120)}"`);
    return tell(p, others.length ? "I've let the others know." : 'Nobody else is on it right now.'), true;
  }
  if (!p.organizer) {
    if (c.bare) return false;
    if (c.soft) return tell(p, p.asked ? "No worries. Answer whenever you're ready." : `No worries.${s.locked !== null && goes(s, p, s.locked) ? ` You're still in for ${timeText(s, s.locked)}.` : ''}`), true;
    if (c.type === 'cancel') return tell(p, `Only ${org.name} can cancel it. If you can't come, just say so.`), true;
    if (c.type === 'length' && c.mins * 60e3 === s.length) return tell(p, `It's already ${lengthLabel(c.mins)}.`), true;
    if (c.type === 'length') return tell(p, `I'll ask ${org.name}.`), raise(s, 'length', [p.id], { mins: c.mins }), true;
    if (c.type === 'add' || c.type === 'remove') return tell(p, `Only ${org.name} can change who's on it.`), true;
    return false;
  }
  // Once other people have been asked, only a real "cancel" calls it off.
  if (c.soft && s.move) { const t = s.move.start; s.move = null; announce(s, `Staying with ${timeText(s, s.locked)}, not ${timeText(s, t)}.`); return true; }
  if (c.soft && s.people.some(q => !q.organizer && q.heard)) return tell(p, `OK, leaving it as it is. ${statusText(s, p)} If you want to call the whole thing off, text "cancel".`), true;
  if (c.type === 'cancel') return cancel(s), true;
  if (c.type === 'length') return setLength(s, c.mins), true;
  if (c.type === 'add') {
    if (s.links) ids.push(...enroll(s, c.named));
    if (ids.length) add(s, ids);
    if (s.links) { if (!ids.length) tell(p, 'Who should I add? Just their name is fine.'); }
    else if (c.unknown.length) { need(s, c.unknown); tell(p, `I don't have a number for ${list(c.unknown)}. ${ASK_NUMBER(c.unknown)}`); }
    else if (!ids.length) tell(p, 'Who should I add? Send their name and number, like "Priya 713-555-0134".');
    return true;
  }
  if (c.type === 'remove') return ids.length ? remove(s, ids) : tell(p, `${list(c.unknown)} isn't on it.`), true;
  if (c.type === 'place') { s.wherePlease = false; s.place = c.place.replace(/^my\b/i, `${p.name}'s`); if (s.locked !== null) announce(s, `Meeting at ${s.place}.`); else tell(p, `Got it, ${s.place}. I'll include it in the invite.`); return true; }
  return false;
}

// ---- the plan: read, shown to the organizer, and only then acted on ----
const contacts = s => s.people.filter(p => !p.organizer).map(p => p.name);
export const usedPlanAI = s => { s.planAI++; spend(s, boss(s)); };
export const PLAN_AI = 5; // most AI reads of the plan itself, corrections included
// rules: what the plain rules make of it (null if they see nothing to change). prompt and check: for asking AI instead.
export function readPlan(s, text) {
  text = readContacts(text).rest || text;
  if (s.links) {
    if (s.phase === 'start' && !/\bwith\b|\bw\b/i.test(text) && s.draft) text = `with ${text}`; // answering "Who's it with?"
    const f = parseForm(text, contacts(s)); if (f) enroll(s, formNames(text).filter(n => n.includes(' '))); enroll(s, f ? parseForm(text, contacts(s)).unknown : peopleIn(text), !!f);
  }
  const old = s.phase === 'confirm' ? planNow(s) : s.phase === 'start' ? s.draft : null, names = contacts(s), today = usual(s);
  const form = parseForm(text, names, old, old?.frame ?? today); if (form) return { rules: form, ai: false };
  const fresh = !old || looksLikeKickoff(text, names) && s.phase !== 'confirm', from = fresh ? null : old, rules = from ? mergePlan(from, text, names) : parseKickoff(text, names, today);
  if (s.links && rules) rules.unknown = [];
  if (from && rules && same(rules, from) && !rules.outside) return { rules: null, ai: s.planAI < PLAN_AI && mayAI(s, boss(s)), prompt: buildPlanPrompt(redact(text), names, from, from.frame ?? today), check: raw => { const k = checkPlan(raw, text, names, null, from, from.frame ?? today); return same(k, from) ? null : k; } };
  return { rules, ai: s.planAI < PLAN_AI && mayAI(s, boss(s)), prompt: buildPlanPrompt(redact(text), names, from, from?.frame ?? today), check: raw => { const k = checkPlan(raw, text, names, rules, from, from?.frame ?? today); return from && same(k, from) ? null : k; } };
}
const same = (a, b) => planForm(a) === planForm(b) && !a.unknown?.length && !a.surprise?.length; // it saw nothing to change
const planNow = s => { const on = s.people.filter(p => !p.organizer && p.invited); return { frame: frame(s), title: s.title, mins: s.length / 60e3, stated: true, invited: on.map(p => p.name), optional: on.filter(p => !p.required).map(p => p.name), limits: s.limits.map(w => ({ kind: 'free', ...toHours(s, w) })), place: s.place }; };
// "3-9pm" could be when people are free or how long it is, so say how to fix it.
const wholeTime = k => { const m = sameHours(k.limits), l = k.limits[0]; return m > 60 && l.from > DAY_START && l.to < DAY_END ? ` If it's the whole time, say "${lengthLabel(m)}".` : ''; };
export function startPlan(s, k) {
  if (s.links && k?.unknown.length) { const extra = enroll(s, k.unknown, true).map(i => person(s, i).name); k = { ...k, invited: [...k.invited, ...extra], unknown: [] }; }
  const org = boss(s), others = contacts(s), changing = s.phase === 'confirm';
  if (!k) return tell(org, !changing ? `Who's it with? ${s.links ? 'Say it like "1 hr dinner with Maya and Leo"' : `I can text ${some(others)}`}.` : s.planMiss++ ? `Let's do it exactly. Copy this, fix what's wrong and send it back:\n${planForm(planNow(s))}` : 'I didn\'t catch what to change. Try "make it 45 min", "only Friday" or "Sam doesn\'t have to come".');
  if (!changing) s.needs = [];
  need(s, k.unknown);
  const stop = text => { tell(org, text); if (!changing) s.draft = k; };
  if (k.twins.length) return stop(`Which one: ${k.twins.join(' or ')}? Send it again with the full name.`);
  const gone = k.invited.filter(n => s.people.find(p => p.name === n).stopped), invited = k.invited.filter(n => !gone.includes(n));
  if (gone.length && !invited.length) return stop(`${list(gone)} asked me not to text them, so you'll have to ask yourself.`);
  if (!invited.length) return stop(k.unknown.length ? `I don't have a number for ${list(k.unknown)}. ${ASK_NUMBER(k.unknown)}` : `Who's it with? ${s.links ? 'Say it like "1 hr dinner with Maya and Leo"' : `I can text ${some(others)}`}.`);
  // "1pm" for an hour is 1 to 2 only until they say it's 2 hours. And a length that didn't fit before is tried again with the new hours.
  if (changing) {
    const hours = x => JSON.stringify(x.map(({ day, from, to }) => [day, from, to])), wide = sameHours(k.limits);
    if (k.mins * 60e3 !== s.length && wide && wide * 60e3 === s.length) k = { ...k, limits: k.limits.map(l => ({ ...l, to: Math.min(DAY_END, l.from + k.mins / 60) })) };
    else if (s.want && k.mins * 60e3 === s.length && hours(k.limits) !== hours(s.limits.map(w => toHours(s, w))) && (!wide || wide >= s.want)) k = { ...k, mins: s.want, stated: true };
  }
  // Dinner with no hours is an evening thing, unless the evening has gone.
  const meal = !changing && mealHours(k.title), open = l => l.from <= DAY_START && l.to >= DAY_END;
  if (meal && k.limits.every(open)) {
    const f = k.frame ?? usual(s), limits = (k.limits.length ? k.limits : f.days.map(day => ({ kind: 'free', day }))).map(l => ({ ...l, ...meal }));
    if (startsIn(soon({ now: s.now, length: k.mins * 60e3 }, limits.map(l => ({ start: at(f.first, l.day, l.from), end: at(f.first, l.day, l.to) }))), k.mins * 60e3).length) k = { ...k, limits, assumed: true };
  }
  const f = k.frame ?? usual(s), dated = !isUsualWeek(s, f), windows = (k.limits.length ? k.limits : f.days.map(day => ({ day, from: DAY_START, to: DAY_END }))).map(l => ({ start: at(f.first, l.day, l.from), end: at(f.first, l.day, l.to) }));
  if (!startsIn(soon({ now: s.now, length: k.mins * 60e3 }, windows), k.mins * 60e3).length) return stop(s.now !== null && windows.every(w => w.end - k.mins * 60e3 < s.now) ? "That time has already passed. When should it be? I plan between 9am and 10pm." : (s.want = k.mins, tooLong(k.mins, k.limits)));
  Object.assign(s, { phase: 'confirm', want: null, draft: null, planMiss: 0, title: k.title, length: k.mins * 60e3, options: [], locked: null, was: null, near: null, dead: null, decisions: [], place: k.place ?? null, seq: 0, hurry: false, lastAsk: null, move: null, ai: 0,
    meeting: s.meeting + (changing ? 0 : 1), planAI: changing ? s.planAI : 0, day0: at(f.first, f.days[0], 0), days: f.days.map(d => d - f.days[0]), dated, limits: k.limits.length ? windows : [] });
  for (const p of s.people) Object.assign(p, { out: null, asked: null, guess: null, questions: 0, ai: 0, nudged: 0, late: false, eager: false, heard: p.organizer, holds: false, knows: false, list: null, wants: false, misses: 0, said: [], savedSeq: null,
    invited: p.organizer || invited.includes(p.name), required: !k.optional.includes(p.name) });
  if (s.links) s.people = s.people.filter(p => p.invited || p.chat.length); // names read as people that turned out not to be
  showPlan(s, [k.stated ? '' : `You didn't say how long, so I guessed an hour.${k.assumed ? '' : wholeTime(k)}`, gone.length ? `${list(gone)} asked me not to text them, so I left them off.` : '', k.unknown.length ? `Not on it yet: ${list(k.unknown)}. ${ASK_NUMBER(k.unknown)}` : '',
    k.outside ? `I can only plan between 9am and 10pm for now, so ${k.outside} won't work. Send another time if this isn't right.` : '',
    k.more ? "I can only do one plan at a time, so this is the first one. Text me the other once it's set." : '',
    k.surprise.length ? `I left ${list(k.surprise)} off, since it sounds like a surprise.` : '', k.clash ? `The date and the day of the week don't match, so I went with the date.` : '', k.capped ? `I'll look at the first ${MAX_DAYS} days of that.` : '', k.repeats ? "I can't do repeats yet, so I'll find the first one." : ''].filter(Boolean));
}
const ASK_NUMBER = names => `Send me ${names.length > 1 ? 'their numbers' : `${names[0]}'s number`}, like "${names[0]} 713-555-0134", and I'll add them.`;
const need = (s, names) => { s.needs = [...new Set([...s.needs, ...names])].filter(n => !s.people.some(p => p.name.toLowerCase() === n.toLowerCase())); };
// Texts from the organizer with a phone number in them, or about someone we're waiting on a number for. Returns true if that's all it was.
function contactText(s, org, text) {
  const { people } = readContacts(text), t = text.toLowerCase();
  if (!people.length) {
    if (s.needs.length && almostNumber(text)) return tell(org, 'That number looks incomplete. Include the area code, or the country code if it\'s outside the US, like "+62 812 3456 7890".'), true;
    const skip = s.needs.filter(n => t.includes(n.toLowerCase())), nah = /\b(skip|forget|without|never ?mind|nvm|remove|drop|dont|don't|no number|not)\b/.test(t);
    if (s.needs.length && nah && (skip.length || /^(skip|never ?mind|nvm|forget it|i don'?t have (it|one|them))\W*$/.test(t))) { const gone = skip.length ? skip : s.needs; s.needs = s.needs.filter(n => !gone.includes(n)); return tell(org, `OK, going on without ${list(gone)}.`), true; }
    return false;
  }
  // "Running late, call the office at 713-555-0150" is a message, not someone to add.
  const words = readContacts(text).rest.split(/\s+/).filter(w => /\p{L}/u.test(w)).length;
  if (!/\b(add|invite|include)\b/.test(t) && (words > 4 * people.length + 2 || /\b(call|text|reach|dial|ring)\b/.test(t))) return false;
  const added = [];
  for (const c of people) {
    const name = c.name && !(s.needs.length === 1 && c.name.split(' ').length > 1 && c.name.toLowerCase().includes(s.needs[0].toLowerCase())) ? c.name : s.needs.length === 1 ? s.needs[0] : null, owner = s.people.find(p => p.phone === c.number), same = name && s.people.find(p => p.name.toLowerCase() === name.toLowerCase());
    if (!name) { tell(org, `Whose number is ${pretty(c.number)}? Send it with their name, like "Priya ${pretty(c.number)}".`); continue; }
    if (owner?.organizer) { tell(org, "That's your own number."); continue; }
    if (owner) { if (owner.name.toLowerCase() !== name.toLowerCase()) tell(org, `I already have that number as ${owner.name}, so I'll use that.`); s.needs = s.needs.filter(n => n !== name); added.push(owner.id); continue; }
    if (s.blocked.includes(c.number)) { s.needs = s.needs.filter(n => n !== name); tell(org, "That person asked me not to text them, so you'll have to ask them yourself."); continue; }
    if (same) { if (same.phone) { tell(org, `I already have a different number for ${same.name}. If this is someone else, send it with a last initial, like "${same.name} B ${pretty(c.number)}".`); continue; } same.phone = c.number; added.push(same.id); continue; }
    const p = makePerson({ id: `c${s.people.length}-${c.number.slice(-4)}`, name, phone: c.number }); p.isNew = true;
    s.people.push(p); s.needs = s.needs.filter(n => n.toLowerCase() !== name.toLowerCase() && !name.toLowerCase().startsWith(n.toLowerCase() + ' ')); added.push(p.id);
  }
  if (!added.length) return true;
  const who = names(s, added), fresh = added.filter(i => !person(s, i).invited || person(s, i).out);
  if (s.phase === 'start' && s.draft) startPlan(s, { ...s.draft, invited: [...new Set([...s.draft.invited, ...added.map(i => person(s, i).name)])], unknown: [...s.needs] });
  else if (['start', 'cancelled', 'done'].includes(s.phase)) tell(org, `Saved ${who}. What are you planning?`);
  else if (!fresh.length) tell(org, `${who} ${added.length > 1 ? 'are' : 'is'} already on it.`);
  else { add(s, fresh); if (s.phase === 'confirm') showPlan(s); }
  if (s.needs.length && s.phase !== 'start') tell(org, ASK_NUMBER(s.needs));
  return true;
}
export const PLAN_BUTTONS = ['Looks right', 'Change something'];
function showPlan(s, notes = []) {
  const k = planNow(s), must = k.invited.filter(n => !k.optional.includes(n));
  tell(boss(s), ["Here's the plan:", `${s.title}, ${lengthLabel(k.mins)}`, `When: ${/^\w+ \w+ \d+ to /.test(whenText(k)) ? 'sometime ' : ''}${whenText(k)}`, must.length && `Need: ${some(must)}`, k.optional.length && `If they can: ${some(k.optional)}`, s.place && `Where: ${s.place}`,
    ...notes, `Look right? ${say(s, "I won't text anyone", 'Nobody else sees it')} until you say so.`].filter(Boolean).join('\n'));
}
export function confirmPlan(s) { if (s.phase !== 'confirm') return; s.phase = 'organizer';
  // They gave one exact time and said the plan looks right, so don't ask if they can make it.
  const org = boss(s), exact = s.links && s.limits.length === 1 && s.limits[0].end - s.limits[0].start === s.length, n = org.chat.length;
  if (exact) org.said.push({ kind: 'free', firm: true, start: s.limits[0].start, end: s.limits[0].start + whole(s) });
  advance(s); showNext(s);
  if (exact && s.phase === 'asking' && org.chat.length === n) tell(org, `Great, ${timeText(s, s.limits[0].start)}.${waiting(s, org)}`);
}
// The organizer's texts while the plan is waiting for a yes. Nobody else knows about it yet.
const OK_FINE = /^(?:(?:ok(?:ay)?|k|kk|sure|yes|yeah|yea|yep|alright|all right|fine|good|great|perfect|cool|whatever|works|ig|i guess|then|thats|its|with me|by me|for me|lol)[\s,.!]*)+$/; // "ok fine", "yeah thats fine ig"
// "priya raman and daniel lee are two people", when the plan has Priya and Raman as separate guests: the first takes the full name, the second goes.
function joinNames(s, text) {
  if (!s.links || /\b(remove|drop|without|except|not|dont|doesnt|don'?t|doesn'?t|isn'?t|optional|if (he|she|they)|add)\b/i.test(text)) return false;
  const on = s.people.filter(p => p.invited && !p.organizer && !p.name.includes(' ')), at = w => on.find(p => p.name.toLowerCase() === w.toLowerCase());
  const groups = text.split(/[^\p{L}\p{M}'’ -]+|\band\b/iu).map(part => { const out = [[]]; for (const w of part.trim().split(/\s+/)) { const p = at(w); if (p) out.at(-1).push(p); else out.push([]); } return out; }).flat();
  const pairs = groups.filter(g => g.length === 2 && g[0] !== g[1]);
  if (!pairs.length || groups.some(g => g.length > 2)) return false; // three in a row is a list
  for (const [a, b] of pairs) { a.name = `${a.name} ${b.name}`; a.required = a.required || b.required; b.invited = false; }
  s.people = s.people.filter(p => p.invited || p.chat.length);
  return true;
}
function checkingPlan(s, p, c, text) {
  const t = text.trim(), r = quick(t);
  if (parseForm(t, contacts(s))) return 'plan';
  if (joinNames(s, t)) { showPlan(s); return 'done'; }
  if (t === PLAN_BUTTONS[0] || r?.intent === 'yes' || OK_FINE.test(t.toLowerCase().replace(/['’]/g, '')) || /^(yes |yeah |yep |yup |ok )?(it |this |that |everything |all )?(looks?|sounds?|thats|its|is) (all )?(right|good|great|correct|perfect|fine)( to me)?[.!]*$|^(go|go ahead|send it|do it|lgtm|confirm(ed)?)[.!]*$/i.test(t.replace(/['’]/g, '').replace(/,/g, ' ').replace(/\s+/g, ' '))) { confirmPlan(s); return 'done'; }
  if (t === PLAN_BUTTONS[1] || r?.intent === 'no') { tell(p, 'What should I change? Like "make it 45 min", "only Friday" or "Sam doesn\'t have to come".'); return 'done'; }
  if (r && ['chat', 'later', 'media'].includes(r.intent)) { tell(p, r.intent === 'media' ? 'I can only read text. Does the plan look right?' : `No rush. ${say(s, "I won't text anyone", 'Nobody else sees it')} until you say the plan looks right.`); return 'done'; }
  if (c?.type === 'cancel') { cancel(s); return 'done'; }
  if (c?.type === 'status' || c?.type === 'where' && s.place) { showPlan(s); return 'done'; }
  if (/^(how|what|when|who|will|does|do) .*\b(works?|answer|happens|reply|respond|know|see|text(ing)?|ask(ing)?|next)\b/i.test(t) && !/\d/.test(t)) return tell(p, `Say "yes" if the plan looks right and tell me when you're free. ${say(s, "Then I'll text the others to find a time", "Then I'll give you a link to send the others, and they can answer on the page or by text")}.`), 'done';
  const named = /^(?:no,? |actually,? |and )*(?:(?:it'?s|it’s|its) (?:called|named)|call it|name it|title(?: is|:)?|the (?:name|title) is) ["“]?([^"”\n]{2,40}?)["”]?[.!]*$/i.exec(t);
  if (named) { s.title = named[1][0].toUpperCase() + named[1].slice(1); showPlan(s); return 'done'; }
  if (c && ['add', 'remove', 'length', 'place'].includes(c.type) && (c.type !== 'remove' || c.who.length) && !c.bare) { command(s, p, c, text); if (s.phase === 'confirm' && !(c.type === 'add' && !c.who.length && !c.named?.length)) showPlan(s); return 'done'; }
  return 'plan';
}

export const addMine = (s, id, text) => { person(s, id).chat.push({ from: 'me', text }); s.texts++; };

export function reply(s, id, r) { handle(s, id, r); settleMove(s); showNext(s); }
const MORE = /\b(also|as well|earlier|later|any ?time|all day|whole day|flexible|either side)\b/i; // "that works but I can also do before and later"
const lastText = p => p.chat.findLast(m => m.from === 'me')?.text ?? '';
function handle(s, id, r) {
  const p = person(s, id), org = boss(s);
  if (r.intent === 'media') return tell(p, 'I can only read text. Which times work?');
  if (r.tap && !p.asked) return; // a reaction to a message that wasn't a question
  if (s.phase === 'cancelled' && s.alone === id && (r.intent === 'yes' || r.times?.some(t => t.kind === 'free'))) { // it was only off because they couldn't come
    Object.assign(s, { phase: 'asking', alone: null, dead: null, options: soon(s, s.options) }); if (!fits(s, org)) s.options = []; // the organizer hadn't said when they're free yet, so that comes first
    Object.assign(p, { out: null, said: [], questions: 1, asked: s.options.length ? s.options : null });
    tell(org, `${p.name} can come after all, so the ${s.title.toLowerCase()} is back on.`);
    if (!p.asked) { tell(p, `Great, the ${s.title.toLowerCase()} is back on.`); return advance(s); }
  }
  if (r.intent === 'chat' && s.phase === 'cancelled' && !r.tap && quick(lastText(p))?.intent !== 'chat') return tell(p, `The ${s.title.toLowerCase()} is cancelled.${p.organizer ? ' To plan something new, say it like "1 hr dinner saturday with Leo".' : ''}`); // a thumbs up would look like agreeing to it
  if (r.intent === 'chat' && p.invited && /^(hi+|hey+|hello|yo|sup|hiya)\b[\s!.]*$/i.test(lastText(p).trim()) && !['cancelled', 'done'].includes(s.phase)) return tell(p, `Hi! ${statusText(s, p)}`);
  if (!p.organizer && p.asked && p.invited && !r.times.length && ['chat', 'unclear'].includes(r.intent) && /^(ok |wait |hi |hey |btw )*(how much|what should (i|we)|whats the (dress|cost|price|food|address)|what are we|(can|should|could) i (bring|get|wear)|do i (need|have) to|is there|is (the )?food|whos (driving|paying)|who else)\b/i.test(lastText(p).replace(/['’]/g, '').trim())) { tell(org, `From ${p.name}: "${lastText(p).trim().slice(0, 120)}"`); return tellOptions(s, p, `I've passed that on to ${org.name}. Which of these work?`); }
  // "can i bring my roommate?" is for the organizer, not for me.
  if (!p.organizer && p.invited && !p.asked && !p.out && !r.times.length && ['chat', 'unclear'].includes(r.intent) && !r.about && !['cancelled', 'done'].includes(s.phase) && /^\W*(what|whats|who|whos|how|hows|should|do|does|is there|are there|can|could|may) .{3,}|\?\s*$/i.test(lastText(p)) && !/\b(reschedule|another time|other time|different (time|day)|earlier|later)\b/i.test(lastText(p))) { p.misses = 0; tell(org, `From ${p.name}: "${lastText(p).trim().slice(0, 120)}"`); return tell(p, `I've passed that on to ${org.name}.`); }
  // A thumbs up to "huh" or "maybe" says nothing. What's set does.
  if (['chat', 'unclear'].includes(r.intent) && !r.tap && p.invited && !p.asked && s.locked !== null && goes(s, p, s.locked) && /^(huh|wha+t|wdym|confused|im confused|idk|i dont know|not sure|maybe|hm+|wait what|uh+|um+|\?+)[\s!.?]*$/i.test(lastText(p).replace(/['’]/g, '').trim())) return tell(p, `${statusText(s, p)} If that doesn't work for you anymore, just say so.`);
  if (r.intent === 'chat') return r.tap ? undefined : tell(p, '👍');
  if (s.phase === 'done') return tell(p, `The ${s.title.toLowerCase()} already happened.`);
  if (r.intent === 'later') { p.nudged = 0; return tell(p, p.asked ? "No rush, I'll check back." : '👍'); }
  if (s.phase === 'cancelled') return tell(p, `The ${s.title.toLowerCase()} is cancelled${r.intent === 'unclear' && p.organizer ? '. To plan something new, say it like "1 hr dinner saturday with Leo".' : ', so nothing to do.'}`);
  if (!p.invited) {
    if (r.intent === 'out' || r.intent === 'wrong' || r.intent === 'no') return tell(p, "No problem. You're not on it.");
    tell(p, `You're not on ${org.name}'s ${s.title.toLowerCase()} right now. I've asked ${org.name} if you should be.`);
    return raise(s, 'join', [id]);
  }
  if (p.out && r.intent !== 'unclear') { // changed their mind
    if (['out', 'wrong', 'no'].includes(r.intent)) return tell(p, 'All good, you\'re still off it.');
    p.out = null; p.late = true; drop(s, d => d.type === 'out' && d.ids.includes(id));
    p.questions = 0;
    if (s.locked === null) tell(org, `${p.name} is back in.`); // once it's locked, they're only in if the time works
    if (s.locked === null && !r.times.length) { tell(p, 'Great, glad you can.'); return advance(s); }
  }
  if (r.intent === 'wrong' && !p.organizer) {
    p.invited = false; p.asked = null;
    drop(s, d => d.ids.includes(id));
    tell(p, "Sorry about that. You're off it, and I won't text you about this again.");
    tell(org, `${p.name} says they're not part of this, so I took them off.`);
    if (s.locked !== null) return announce(s, `${p.name} isn't part of this one. Still on for ${timeText(s, s.locked)}.`, [org.id]);
    return advance(s);
  }
  answered(s, p);
  if (r.intent === 'out' || r.intent === 'wrong') {
    if (p.organizer) return raise(s, 'cancel', [id]);
    if (s.locked === null) {
      Object.assign(p, { out: 'out', asked: null, guess: null, said: [] });
      tell(p, `Thanks for telling me. I'll let ${org.name} know. Text me if that changes.`);
      if (group(s).length < 2) { tell(org, `${p.name} can't come at all, and that leaves just you, so I've cancelled it. If they change their mind, I'll bring it back.`); cancel(s, true); s.alone = id; return; }
      if (p.required) raise(s, 'out', [id]); else tell(org, `${p.name} can't come at all. They were optional, so I'm carrying on.`);
      return advance(s);
    }
    r = { intent: 'no', times: [] };
  }
  if (r.intent === 'unclear') {
    p.guess = r.times.length ? r.times : null;
    if (r.about) return tell(p, `I'm a bot helping ${org.name} find a time for ${some1(s)}. ${s.locked !== null ? `Can you make ${timeText(s, s.locked)}?` : 'Which of those times work?'}`);
    p.misses++;
    // First ask them to confirm our best guess. Then ask for an exact format. Then get the organizer, rather than going in circles.
    if (p.misses > 2 && !p.guess && !p.organizer) {
      if (p.misses === 3) tell(org, `I can't work out ${p.name}'s answer${r.text ? `: "${r.text.trim().slice(0, 120)}"` : ''}. Could you check with them?`);
      return tell(p, `Sorry, I still can't read that. I've let ${org.name} know. You can also send the exact times, like "${exact(s)}".`);
    }
    if (r.exact || p.misses > 1 && !p.guess) return p.asked ? tellOptions(s, p, `Let me make this easier. ${justNumbers(s, p)}:`) : tell(p, s.locked !== null ? `Not sure I followed. Can you make ${timeText(s, s.locked)}? Just yes or no.` : `Not sure I followed. Send the exact times, like "${exact(s)}".`);
    return tell(p, r.followup || `Didn't catch that. ${s.locked !== null ? `Can you make ${timeText(s, s.locked)}?` : "Which of those times work? You can also just tell me when you're free."}`);
  }
  const puzzled = p.misses > 0; p.misses = 0;
  let { intent, times } = r;
  // "6" for a 2-hour plan means starting at 6.
  if (!/\d ?(am|pm)? ?(-|–|to|til|till|until) ?\d/i.test(lastText(p))) times = times.map(t => t.kind === 'free' && t.to - t.from <= 1 && s.length > (t.to - t.from) * 36e5 ? { ...t, to: Math.min(DAY_END, t.from + s.length / 36e5) } : t);
  // "sunday?" for a lunch means lunchtime on Sunday, not 9am.
  const hours = s.limits.length ? [...new Set(s.limits.map(w => { const h = toHours(s, w); return `${h.from} ${h.to}`; }))] : [];
  if (hours.length === 1 && !/\b(any ?time|all day|whole day|whenever)\b/i.test(lastText(p))) { const [from, to] = hours[0].split(' ').map(Number); if (to - from > s.length / 36e5) times = times.map(t => t.kind === 'free' && t.from <= DAY_START && t.to >= DAY_END && !s.days.includes(t.day) ? { ...t, from, to } : t); }
  // A stray "no" with nothing asked shouldn't take down a set time.
  if (s.locked !== null && intent === 'no' && !times.length && !p.asked && !p.guess && !puzzled && !moving(s, p) && !s.decisions.length && goes(s, p, s.locked) && /^\W*(n|no+|nah+|nope)\W*$/i.test(lastText(p))) return tell(p, `Did something change? It's still ${timeText(s, s.locked)}. If you can't come anymore, say "can't make it".`);
  if (moving(s, p)) { // "does the new time work?"
    const w = { start: s.move.start, end: s.move.start + whole(s) };
    if (intent === 'suggest' && times.some(t => t.kind === 'free' && at(s.day0, t.day, t.from) <= w.start && at(s.day0, t.day, t.to) >= w.start + s.length)) intent = 'times'; // "yeah tuesday works" about Tuesday
    if (intent === 'suggest') return tell(p, `One change at a time. I'm checking ${timeText(s, w.start)} right now. Does that work for you?`);
    for (const t of times) p.said.push({ kind: t.kind, firm: t.to - t.from <= 4, start: at(s.day0, t.day, t.from), end: at(s.day0, t.day, t.to) });
    if (intent !== 'times' || statusAt(p, w.start, s.length) === 'unknown') p.said.push({ kind: intent === 'yes' ? 'free' : 'busy', firm: true, ...w });
    return tell(p, goes(s, p, w.start) ? `Great, noted. ${say(s, "I'll text you once I know", "It'll show up here once I know")}.` : `OK, thanks. ${say(s, "I'll text you either way", "It'll show up here either way")}.`);
  }
  // Free only outside what's on the table: "2" when it's 1 to 2. That's an idea, not an answer.
  const table = s.locked === null && ['organizer', 'asking', 'stuck'].includes(s.phase) ? p.asked || (p.organizer || s.phase === 'stuck' ? s.options.length ? s.options : week(s) : []) : [], offered = times.filter(t => t.kind === 'free').map(t => ({ start: at(s.day0, t.day, t.from), end: at(s.day0, t.day, t.to) }));
  if (intent === 'times' && !(p.organizer && p.asked) && table.length && offered.length && !offered.some(o => table.some(w => o.start < w.end && o.end > w.start))) return suggest(s, p, [...(p.organizer ? [] : table.map(w => ({ kind: 'busy', ...toHours(s, w) }))), ...times]);
  if (intent === 'suggest' || (p.wants && times.some(t => t.kind === 'free'))) return suggest(s, p, times);
  if (p.organizer && s.decisions.some(d => d.type === 'cancel') && (intent === 'yes' || times.some(t => t.kind === 'free'))) { // changed their mind
    drop(s, d => d.type === 'cancel');
    if (!times.length) { tell(p, "Great, it's still going."); return s.locked === null ? advance(s) : undefined; }
  }
  if (p.guess && intent === 'no' && !times.length) { // "no, that's not what I meant", not "none of them work"
    p.guess = null;
    return p.asked ? tellOptions(s, p, `OK, which of these work? ${justNumbers(s, p)}:`) : tell(p, `OK. Send the exact times, like "${exact(s)}".`);
  }
  if (s.locked === null && !p.asked && !p.organizer && intent === 'yes' && !times.length && !p.guess && !fits(s, p) && (s.phase !== 'asking' || !soon(s, s.options).length)) {
    p.eager = p.late = true; // no times on the table right now, so remember to ask
    return tell(p, "Great. I'll ask you about times as soon as there are some.");
  }
  if (s.locked === null && !p.asked && !p.organizer && (intent === 'yes' || times.some(t => t.kind === 'free' && t.to - t.from > 4)) && !p.guess && s.options.length && !fits(s, p)) {
    // Never asked because the calendar said busy, but they say they can come: ask them properly.
    p.late = true;
    return askAnyway(s, p, 'Great. ');
  }
  if (s.locked === null && !p.asked && !p.guess && !times.length) { // nothing outstanding, so "yes" and "no" have nothing to attach to
    return tell(p, intent === 'yes' ? `You're all set.${waiting(s, p)}` : "Did something change? Tell me which day or time doesn't work anymore.");
  }
  if (p.guess && intent === 'yes' && !times.length) { times = p.guess; intent = 'times'; }
  p.guess = null;
  // "1pm-2:30pm" can't hold a 2 hr 30 min plan. An hour or less is how "at 1" reads, so that's a start, not a stretch.
  const given = times.filter(t => t.kind === 'free');
  if ((p.organizer || p.asked) && s.locked === null && given.length && given.every(t => (t.to - t.from) * 36e5 < s.length)) return tell(p, given.every(t => t.to >= DAY_END) ? `It's ${lengthLabel(s.length / 6e4)} and has to end by 10pm, so that's too late to start. Could you start earlier?` : `That's too short for ${lengthLabel(s.length / 6e4)}. Send a longer stretch, or say "${p.organizer ? 'make it' : 'can we do'} ${lengthLabel(Math.round(Math.max(...given.map(t => t.to - t.from)) * 60))}".`);

  const asked = s.locked !== null ? [{ start: s.locked, end: s.locked + s.length }] : p.asked || s.options;
  const before = s.locked !== null && goes(s, p, s.locked), waited = !!p.asked;
  // Naming what works means the rest doesn't. Naming what doesn't means the rest does.
  const free = times.some(t => t.kind === 'free'), busy = times.some(t => t.kind === 'busy');
  const rest = free ? 'busy' : intent === 'no' && !busy ? 'busy' : 'free';
  // Rounded up to a whole half hour, so a yes to a 45-minute meeting covers all of it.
  if (s.locked === null ? p.asked : !times.length) for (const w of asked) p.said.push({ kind: rest, firm: true, start: w.start, end: w.start + Math.ceil((w.end - w.start) / BLOCK) * BLOCK });
  // "7ish" after saying the whole day works isn't one more time, it's the one they want.
  else if (s.locked === null && free && !busy && !MORE.test(lastText(p)) && given.every(t => t.to - t.from <= 6 && statusAt(p, at(s.day0, t.day, t.from), (t.to - t.from) * 36e5) === 'yes')) for (const day of new Set(given.map(t => t.day))) p.said.push({ kind: 'busy', firm: true, start: at(s.day0, day, DAY_START), end: at(s.day0, day, DAY_END) });
  for (const t of times) p.said.push({ kind: t.kind, start: at(s.day0, t.day, t.from), end: at(s.day0, t.day, t.to), firm: t.to - t.from <= 4 });
  p.asked = null;

  if (s.locked !== null) {
    // Saying "I'm free Thursday" about a set time beats whatever the calendar says.
    const end = s.locked + s.length, about = p.said.slice(-times.length || p.said.length).findLast(x => x.start < end && x.end > s.locked);
    if (times.length && about?.kind === 'free' && about.start <= s.locked && about.end >= end) p.said.push({ kind: 'free', firm: true, start: s.locked, end: s.locked + Math.ceil(s.length / BLOCK) * BLOCK });
    // Already in, but naming some other time: they're suggesting it.
    if (before && goes(s, p, s.locked) && times.some(t => t.kind === 'free') && about?.kind !== 'free') return suggest(s, p, times);
    return afterLock(s, p, before, waited);
  }
  const more = p.organizer && MORE.test(lastText(p)), ack = works(s, p, asked, times, more);
  tell(p, ack); const mine = p.chat.at(-1);
  if (p.organizer) {
    s.options = [];
    // The organizer can go beyond the days they first named.
    for (const x of times) if (x.kind === 'free') widen(s, { start: at(s.day0, x.day, x.from), end: at(s.day0, x.day, x.to) }, more);
    if (s.decisions[0]) s.decisions[0].shown = false; // ask again, now that the times are out of the way
  }
  // They picked narrower times after others were asked, so nobody should be choosing from the old ones.
  if (p.organizer && !waited) for (const q of pending(s)) if (startsIn(q.asked, s.length).some(t => statusAt(p, t, s.length) === 'no')) { q.asked = null; s.swapped = true; if (s.links && !q.chat.some(m => m.from !== 'bot') && !q.phone) { q.chat.pop(); q.unread = Math.max(0, q.unread - 1); q.questions = 0; } } // not opened yet: they only need to see the new ones
  advance(s); s.swapped = false;
  if (s.phase === 'asking') mine.text += waiting(s, p);
  if (p.late && s.locked === null && fits(s, p)) {
    p.late = false;
    for (const q of group(s)) if (q !== p && (q.organizer || q.questions && !q.asked)) tell(q, `${p.name} can come after all, so I'm counting them in.`);
  }
}
const pending = s => group(s).filter(p => p.asked && !p.organizer);
const waiting = (s, me) => { const w = pending(s).filter(p => p !== me).map(p => p.name); return w.length ? ` ${me.organizer && !s.links ? "I've texted" : 'Waiting on'} ${some(w)}. ${say(s, "I'll text you when it's set", me.organizer ? "Send them the link if you haven't" : "It'll show up here when it's set")}.` : ''; };
// Someone we were about to give up on just replied.
function answered(s, p) {
  p.nudged = 0;
  const d = s.decisions.find(d => d.type === 'silent' && d.ids.includes(p.id));
  if (!d) return;
  d.ids = d.ids.filter(i => i !== p.id);
  if (!d.ids.length) { drop(s, x => x === d); tell(boss(s), `Never mind, ${p.name} just answered.`); }
}

// Say back what was understood, so a misreading is easy to spot.
function works(s, p, asked, times, all) {
  const spots = [...asked, ...times.filter(t => t.kind === 'free' && (all || !asked.some(w => dayNumber(s.day0, w.start) === t.day))).map(t => ({ start: at(s.day0, t.day, t.from), end: at(s.day0, t.day, t.to) }))];
  const ok = new Set();
  for (const w of spots) for (let t = w.start; t < w.end; t = (Math.floor(t / BLOCK) + 1) * BLOCK) if (['yes', 'maybe'].includes(statusAt(p, t, BLOCK))) ok.add(t);
  const runs = [];
  for (const t of [...ok].sort((a, b) => a - b)) { const r = runs.at(-1); if (r && r.end >= t) r.end = t + BLOCK; else runs.push({ start: t, end: t + BLOCK }); }
  return runs.length ? `Got it. You can do ${list(runs.map(w => spanText(s, w)))}.` : 'Got it, none of those work.';
}

// ---- "can we do Wednesday instead?" ----
const moveLabel = (s, w) => s.locked === null && w.end - w.start > s.length ? spanText(s, w) : timeText(s, w.start);
function suggest(s, p, times) {
  const org = boss(s), t = s.locked !== null && timeText(s, s.locked), was = s.locked !== null && goes(s, p, s.locked);
  if (p.organizer && p.asked && times.some(x => x.kind === 'free')) { p.wants = false; return handle(s, p.id, { intent: 'times', times }); } // still picking times, so it's just an answer
  p.wants = false; p.guess = null; p.nudged = 0;
  // "friday then" for a lunch is still lunchtime.
  const same = s.locked === null && s.limits.length && !/\b(any ?time|all day|whole day|whenever)\b/i.test(lastText(p)) ? s.limits.map(w => toHours(s, w)) : [], usual_ = same.length && same.every(h => h.from === same[0].from && h.to === same[0].to) ? same[0] : null;
  if (usual_) times = times.map(x => x.kind === 'free' && x.from <= DAY_START && x.to >= DAY_END ? { ...x, from: usual_.from, to: usual_.to } : x);
  const free = times.filter(x => x.kind === 'free'), put = (kind, w) => p.said.push({ kind, firm: kind !== 'free' || w.end - w.start <= 4 * 36e5, ...w }); // "Friday" doesn't cancel their Friday class, "Friday at 3" does
  for (const x of times) if (x.kind !== 'free') put(x.kind, { start: at(s.day0, x.day, x.from), end: at(s.day0, x.day, x.to) });
  const lost = s.locked !== null ? was && !goes(s, p, s.locked) : !!p.asked && !startsIn(p.asked, s.length).some(x => statusAt(p, x, s.length) !== 'no');
  if (!free.length) {
    if (lost && t) return afterLock(s, p, was, false);
    p.wants = true;
    const who = p.organizer ? "I'll check it with everyone" : `I'll ask ${org.name}`;
    if (p.asked && !p.organizer && !lost) return tellOptions(s, p, `What would you rather do? Send me a day or time and ${who}. Or do any of these work?`);
    return tell(p, `What would work better? Send me a day or time and ${who}.${t ? ` It's still ${t} for now.` : ''}`);
  }
  // "at 6" means starting at 6, however long the meeting is.
  const windows = soon(s, free.map(x => { const a = at(s.day0, x.day, x.from); return { start: a, end: Math.max(x.to - x.from === 1 ? a : at(s.day0, x.day, x.to), Math.min(at(s.day0, x.day, DAY_END), a + s.length)) }; }));
  windows.forEach(w => put('free', w));
  if (!t && p.asked && startsIn(p.asked, s.length).some(x => goes(s, p, x))) return handle(s, p.id, { intent: 'times', times }); // "can we do Friday instead?" when Friday is on the list: that's a pick
  if (t && !was && goes(s, p, s.locked)) return afterLock(s, p, false, false); // what they asked for includes the time it's already set for
  if (p.organizer && lost && t) { // the old time can't stand without them, so look again with what they just said
    unlock(s); advance(s); return sayOff(s, s.was, `${p.name} can't make it`);
  }
  const find = () => t ? nearest(s, windows) : openings({ people: group(s), windows, length: s.length, max: 1 })[0];
  let w = find();
  if (!w && !p.organizer) { const said = org.said; org.said = []; w = find(); org.said = said; } // the organizer only said what they'd offer, so a guest's idea is theirs to turn down. Their calendar still counts
  if (!w) return cannotMove(s, p, windows, { t, was, lost });
  if (p.organizer) return t ? startMove(s, p, w) : swapTimes(s, w);
  drop(s, d => d.type === 'move' && d.ids[0] === p.id); // only their latest idea
  if (lost) p.asked = null;
  tell(p, `I'll ask ${org.name} about ${moveLabel(s, w)}.${t ? ` It's still ${t} for now.` : p.asked ? ' Meanwhile, do any of the times I listed work?' : " I'll text you either way."}`);
  if (lost && t) for (const q of group(s)) if (q !== p && !q.organizer && goes(s, q, s.locked)) tell(q, `${p.name} can't make ${t} anymore but suggested ${timeText(s, w.start)}. I've asked ${org.name}, and I'll text you either way.`);
  if (s.phase === 'stuck') drop(s, d => d.type === 'stuck'); // a way out, so this question goes first
  raise(s, 'move', [p.id], w);
}
// "Wed" for a 7pm meeting most likely means Wed around 7, as long as that suits the most people.
function nearest(s, windows) {
  const people = group(s), missing = t => people.filter(q => statusAt(q, t, s.length) === 'no').length, off = t => Math.abs(place(t).hour - place(s.locked).hour);
  const start = startsIn(windows, s.length).filter(t => t !== s.locked && !people.some(q => q.required && statusAt(q, t, s.length) === 'no')).sort((a, b) => missing(a) - missing(b) || off(a) - off(b) || a - b)[0];
  return start === undefined ? null : { start, end: start + s.length };
}
function cannotMove(s, p, windows, { t, was, lost }) {
  const org = boss(s), start = windows.length ? windows[0].start : null, blockers = start === null ? [] : group(s).filter(q => q !== p && q.required && statusAt(q, start, s.length) === 'no').map(q => q.name);
  const why = start === null ? 'That time has already passed.' : start === s.locked ? "That's the time it's already set for." : p.organizer && blockers.length ? `${some(blockers)} can't do ${timeText(s, start)}.` : windows[0].end - start > 4 * 36e5 ? `Nothing on ${dayName(frame(s), dayNumber(s.day0, start))} works for everyone who's needed.` : `${timeText(s, start)} doesn't work for everyone who's needed.`;
  // Say what that day does have, so they aren't left guessing.
  const day = start === null ? null : dayNumber(s.day0, start), open = day === null || start === s.locked ? null : openings({ people: group(s), windows: soon(s, [{ start: at(s.day0, day, DAY_START), end: at(s.day0, day, DAY_END) }]), length: s.length, max: 1 })[0];
  const hint = open && !(s.locked >= open.start && s.locked < open.end) ? ` ${spanText(s, open)} could work, if you text me a time in there.` : '';
  if (lost && t) { tell(p, why); return afterLock(s, p, was, false); }
  if (t) return tell(p, `${why}${hint} It's still ${t}.${p.organizer ? ' Try another time, or leave it as is.' : " If you can't make it, just say so."}`);
  if (lost) { p.asked = null; tell(p, `${why} I'll let ${org.name} know the others don't work for you.`); return advance(s); }
  if (p.asked) return tellOptions(s, p, `${why}${s.options.some(o => open && o.start <= open.start && o.end >= open.end) ? '' : hint} Do any of these work?`);
  tell(p, `${why} ${p.organizer ? 'Sticking with the times you picked.' : "I'll text you when it's set."}`);
}
// The organizer changed the times before anything was set: start over with the new ones.
function swapTimes(s, w) {
  const org = boss(s);
  for (const o of s.options) org.said.push({ kind: 'busy', firm: true, ...o });
  org.said.push({ kind: 'free', firm: true, ...w });
  widen(s, w);
  for (const p of s.people) p.asked = null;
  s.options = []; drop(s, d => ['silent', 'stuck', 'move'].includes(d.type));
  tell(org, `OK, ${moveLabel(s, w)} instead. I'll check with the others.`);
  s.swapped = true; advance(s); s.swapped = false;
}
function answerMove(s, p, w, yes) {
  const org = boss(s), name = moveLabel(s, w);
  if (yes && (!soon(s, [w]).length || group(s).some(q => q.required && !q.organizer && statusAt(q, w.start, s.length) === 'no'))) { tell(org, `${name} doesn't work anymore.`); yes = false; }
  if (s.locked !== null) {
    if (yes) return startMove(s, p, w);
    if (goes(s, p, s.locked)) return tell(p, `${org.name} is keeping ${timeText(s, s.locked)}. If you can't make that, just say so.`);
    if (p.required) return raise(s, 'dropped', [p.id]);
    tell(p, `${org.name} is keeping ${timeText(s, s.locked)}, so it's going ahead without you. Text me if that changes.`);
    return announce(s, `${p.name} can't make it anymore. Still on for ${timeText(s, s.locked)}.`, [p.id]);
  }
  if (!yes) {
    if (p.asked) tellOptions(s, p, `${org.name} said no to ${name}. Do any of these work?`); else tell(p, `${org.name} said no to ${name}. I'll text you when it's set.`);
    return advance(s);
  }
  // Add it to what everyone is choosing from.
  const withIt = list => [...list.filter(o => o.end <= w.start || o.start >= w.end), w].sort((a, b) => a.start - b.start);
  org.said.push({ kind: 'free', firm: true, ...w });
  widen(s, w);
  s.options = withIt(s.options);
  tell(p, `${org.name} is good with ${name}. Checking with the others.`);
  for (const q of group(s)) {
    if (q === p || q.organizer || !startsIn([w], s.length).some(t => statusAt(q, t, s.length) === 'unknown')) continue;
    if (q.asked) { q.asked = withIt(q.asked); tellOptions(s, q, 'I added a time. Which of these work?'); } else ask(s, q, "There's one more option. Does this work?", [w]);
  }
  advance(s);
}
// Moving a set time: the old one stays on until everyone needed says yes to the new one.
function startMove(s, p, w) {
  const org = boss(s), old = timeText(s, s.locked), name = timeText(s, w.start);
  org.said.push({ kind: 'free', firm: true, start: w.start, end: w.start + whole(s) });
  const others = group(s).filter(q => !q.organizer), asking = s.decisions.filter(d => d.type === 'dropped').flatMap(d => d.ids), coming = others.some(q => goes(s, q, s.locked));
  const ids = others.filter(q => (goes(s, q, s.locked) || asking.includes(q.id) || !coming) && statusAt(q, w.start, s.length) === 'unknown').map(q => q.id); // a new time is a new chance for whoever just dropped out
  s.move = { start: w.start, ids, nudged: false };
  drop(s, d => d.type === 'move' || d.type === 'dropped');
  if (ids.length) tell(org, `Checking ${name} with ${names(s, ids)}. ${old} stays on until they say yes.`);
  if (!p.organizer && ids.length) tell(p, `${org.name} is good with ${name}. Checking with the others.`);
  for (const i of ids) { const q = person(s, i); q.ai = 0; q.guess = null; tell(q, `${org.name} wants to move it from ${old} to ${name}. Does that work for you?`); }
}
function settleMove(s, giveUp = false) {
  const m = s.move;
  if (s.locked === null) { s.move = null; return; }
  if (!m) { // however we got here, someone needed who can't come is always the organizer's call
    for (const q of group(s)) if (!q.organizer && q.required && statusAt(q, s.locked, s.length) === 'no' && !s.decisions.some(d => d.ids.includes(q.id))) raise(s, 'dropped', [q.id]);
    return;
  }
  const people = group(s), bad = people.some(q => q.required && statusAt(q, m.start, s.length) === 'no');
  m.ids = m.ids.filter(i => people.some(q => q.id === i) && statusAt(person(s, i), m.start, s.length) === 'unknown');
  if (!bad && !giveUp && m.ids.length) return;
  s.move = null;
  const old = s.locked, name = timeText(s, m.start);
  if (!bad && !giveUp) {
    s.was = old; s.locked = null; drop(s, d => d.type === 'dropped');
    return lock(s, decide({ people, windows: [{ start: m.start, end: m.start + whole(s) }], length: s.length }));
  }
  for (const q of people) if (q.organizer || goes(s, q, old) || goes(s, q, m.start)) tell(q, `Staying with ${timeText(s, old)}. ${giveUp ? `Not everyone answered about ${name}.` : `${name} doesn't work for everyone.`}`);
  for (const q of people) if (!q.organizer && q.required && statusAt(q, old, s.length) === 'no') raise(s, 'dropped', [q.id]);
}

function afterLock(s, p, before, waited) {
  const now = goes(s, p, s.locked), org = boss(s), t = timeText(s, s.locked);
  if (now && !before) {
    drop(s, d => d.type === 'dropped' && d.ids.includes(p.id));
    p.knows = true; tell(p, `You're in for ${t}.`, { invite: true });
    return announce(s, `${p.name} can make it too. ${t} is now ${names(s, going(s))}.`, [p.id]);
  }
  if (!now && before) {
    if (p.said.at(-1)?.start === s.locked) { // a plain "can't make it", with no times: something came up, so check the rest of that day again
      const day = dayNumber(s.day0, s.locked);
      p.said.splice(-1, 0, { kind: 'unsure', start: at(s.day0, day, DAY_START), end: at(s.day0, day, DAY_END) });
    }
    if (p.organizer) {
      unlock(s); const off = s.was;
      advance(s); return sayOff(s, off, `${p.name} can't make it`);
    }
    if (p.required) { tell(p, `Thanks for telling me. I'll check with ${org.name}.`);
      for (const q of group(s)) if (q !== p && !q.organizer && goes(s, q, s.locked)) tell(q, `${p.name} can't make ${t} anymore. I've asked ${org.name} whether to keep it or move it, and I'll text you either way.`);
      return raise(s, 'dropped', [p.id]); }
    tell(p, "No worries, you're off the invite.");
    return announce(s, `${p.name} can't make it anymore. Still on for ${t}.`, [p.id]);
  }
  if (!now && waited) { tell(p, 'No worries. Text me if that changes.'); if (!alone(s)) tell(org, `${p.name} can't make ${t}. It's still on.`); return; }
  tell(p, now ? `You're already in for ${t}.` : `OK. It's still ${t} if that changes.`, { invite: now });
}

// The organizer can stop waiting for optional people.
export const canLock = s => s.phase === 'asking' && !s.decisions.some(d => ['out', 'cancel', 'stuck'].includes(d.type)) && plan(s).ready;
export function lockNow(s) { if (canLock(s)) lock(s, plan(s)); }

// ---- time passing: call this on a schedule, say every few hours ----
// First pass: nudge whoever is quiet and tell everyone else where things stand. Second pass: stop waiting.
const front = s => decide({ people: group(s).map(p => p.asked && !p.organizer ? { ...p, required: false } : p), windows: soon(s, s.options), length: s.length });
export function tick(s, now = null) { pass(s, now); settleMove(s); showNext(s); }
function pass(s, now) {
  const org = boss(s);
  if (now !== null) s.now = now;
  if (s.locked !== null && s.now !== null && s.now >= s.locked + s.length) { s.phase = 'done'; s.decisions = []; return; }
  if (s.now !== null && s.decisions.some(d => ['stuck', 'silent'].includes(d.type)) && s.near < s.now) { drop(s, d => d.type === 'stuck' || d.type === 'silent'); s.options = soon(s, s.options); return advance(s); } // that time has gone by
  if (s.decisions.length) return tell(org, `Still need a yes or no from you. ${question(s).text[0]}`);
  if (s.phase === 'confirm') return tell(org, `The plan's still waiting for you to check it. ${say(s, "I haven't texted anyone", 'Nobody else can see it yet')}.`);
  if (s.phase === 'organizer') return tell(org, `Still need your times.${s.people.some(p => !p.organizer && p.heard) ? '' : ` ${say(s, "I haven't texted anyone else yet", 'Nobody else can answer until then')}.`}`);
  if (s.move) {
    if (s.move.nudged) return settleMove(s, true);
    s.move.nudged = true;
    for (const i of s.move.ids) tell(person(s, i), `Quick nudge: does moving it to ${timeText(s, s.move.start)} work? It's still ${timeText(s, s.locked)} for now.`);
    return;
  }
  if (s.phase !== 'asking') return;
  // Times that have already gone by aren't worth nudging about.
  for (const p of pending(s)) { const left = soon(s, p.asked); if (!left.length) p.asked = null; else if (!p.nudged) p.asked = left; }
  if (!pending(s).length) return advance(s);
  const heard = group(s).filter(p => p.questions), quiet = pending(s), best = front(s), known = best.status !== 'impossible' && best.start !== null;
  const fresh = quiet.filter(p => !p.nudged);
  if (fresh.length) {
    for (const p of fresh) { p.nudged = 1; tellOptions(s, p, `Quick nudge, ${heard.length - quiet.length} of ${heard.length} have answered. Any of these work?`); }
    for (const p of heard) if (!quiet.includes(p)) tell(p, `Still waiting on ${some(quiet.map(q => q.name))}, and I've nudged them.${known ? ` ${timeText(s, best.start)} is in front${goes(s, p, best.start) ? ', so keep it free' : ''}.` : ''} If you see them, tell them to ${say(s, 'check their texts', 'open the link')}.`);
    return;
  }
  const needed = quiet.filter(p => p.required);
  if (!needed.length) return canLock(s) ? lockNow(s) : advance(s); // only optional people left: don't wait
  if (!known) return stuck(s);
  s.near = best.start; raise(s, 'silent', needed.map(p => p.id));
}

// ---- the bot's next move ----
function advance(s) {
  if (['start', 'confirm', 'cancelled', 'done'].includes(s.phase) || s.locked !== null) return;
  const org = boss(s), people = group(s), waitFor = d => ['out', 'cancel'].includes(d.type);
  if (people.length < 2 && !s.decisions.length) { tell(org, "That leaves just you, so I've cancelled it."); return cancel(s); }
  if (s.decisions.some(d => d.type === 'move')) return; // the organizer is deciding on another time
  if (org.asked) { s.phase = 'organizer'; return; } // nobody else hears anything until the organizer has picked
  const look = confirmed => openings({ people, windows: week(s), length: s.length, confirmed, max: s.links ? 7 : s.days.length > 7 ? 6 : 4, spread: s.days.length > 7 });
  let d = s.options.length ? plan(s) : null;
  if (!d || d.status === 'impossible') {
    s.options = look([org.id]); // times the organizer already said yes to
    if (!s.options.length) {
      s.options = look([]); // nothing left there: go back to the organizer first
      if (!s.options.length) return stuck(s);
      s.phase = 'organizer'; drop(s, q => q.type === 'silent' || q.type === 'stuck');
      return ask(s, org, org.questions ? `${group(s).some(p => p !== org && p.questions) ? 'None of those worked for everyone. ' : ''}Which of these could you do?` : `${whoIsOpen(s)} Say "yes" if it all works for you, or tell me what does, like "after 2" or "3-6pm". ${say(s, "I'll text the others once you're done.", 'The others can answer once you\'re done.')}`, s.options);
    }
    d = plan(s);
  }
  s.phase = 'asking'; drop(s, q => q.type === 'stuck');
  if (s.decisions.some(waitFor)) return; // waiting on the organizer
  if (d.status === 'settled' && d.coming.length < 2 && !people.some(p => p.asked) && !lookWider(s)) return lock(s, d);
  if (s.phase === 'organizer') return;
  d = plan(s);
  if ((d.status === 'settled' && d.coming.length > 1) || (s.hurry && d.ready)) return lock(s, d);
  for (const p of people) {
    if (p.organizer || p.asked) continue;
    if (p.eager && !fits(s, p)) { p.eager = false; askAnyway(s, p, ''); continue; }
    if (!d.ask.includes(p.id)) continue;
    // Only the hours their own calendar leaves open.
    const mine = openings({ people: [{ ...p, required: true }], windows: s.options, length: s.length, max: 9 }).filter(w => startsIn([w], s.length).some(t => statusAt(p, t, s.length) === 'unknown'));
    if (!mine.length) continue;
    const hi = s.swapped && p.questions ? `${org.name} changed the times. ` : s.was !== null && p.knows ? mine.some(w => w.start === s.was) ? `It's ${lengthLabel(s.length / 6e4)} now, so ${timeText(s, s.was)} is off until everyone says yes again. ` : `${timeText(s, s.was)} is off. ` : p.questions ? 'Those times fell through. ' : `Hey ${p.name}, ${org.name}'s setting up ${some1(s)}. `;
    ask(s, p, `${hi}${p.connected ? 'Your calendar looks open then, but it might not know everything. Which of these really work?' : 'Which of these work?'}`, mine);
  }
}
// Only optional guests, and none can do these times: try any other time at least one of them might manage.
function lookWider(s) {
  const org = boss(s), guests = group(s).filter(p => !p.organizer);
  const some = startsIn(week(s), s.length).filter(t => statusAt(org, t, s.length) !== 'no' && guests.some(g => statusAt(g, t, s.length) !== 'no'));
  if (!some.length) return false;
  s.options = openings({ people: [org], windows: some.map(t => ({ start: t, end: t + s.length })), length: s.length });
  if (startsIn(s.options, s.length).some(t => statusAt(org, t, s.length) === 'unknown')) { s.phase = 'organizer'; ask(s, org, "Nobody else can do those. Which of these could you do?", s.options); }
  return true;
}
function whoIsOpen(s) {
  const seen = group(s).filter(p => p.connected), busy = seen.filter(p => p.calendar.some(e => s.options.some(w => e.start < w.end && e.end > w.start)));
  if (!seen.length) return "I can't see any calendars, so here's a start.";
  if (busy.length) return `These are open for everyone except ${some(busy.map(p => p.name))}, who look${busy.length > 1 ? '' : 's'} busy for some of it.`;
  return `These are open on ${seen.length === group(s).length ? "everyone's calendars" : 'the calendars I can see'}.`;
}
// They say they can come even though we thought not. Until they answer, their calendar doesn't count for these times.
function askAnyway(s, p, hi) {
  const ws = soon(s, s.options), busy = p.calendar.some(e => ws.some(w => e.start < w.end && e.end > w.start));
  for (const w of ws) p.said.push({ kind: 'unsure', firm: true, start: w.start, end: w.end });
  ask(s, p, `${hi}${busy ? 'Your calendar had you busy, so which' : 'Which'} of these can you actually do?`, ws);
}
function ask(s, p, text, options) {
  options = soon(s, options); if (!options.length) return;
  if (p.isNew) { p.isNew = false; text = `${text} (I'm a scheduling bot. ${boss(s).name} gave me your number. Reply STOP to opt out.)`; }
  p.asked = options; p.questions++; p.nudged = 0; p.ai = 0; p.misses = 0; if (p.organizer) s.lastAsk = 'times';
  tellOptions(s, p, text);
}
function stuck(s) {
  const free = startsIn(week(s), s.length).filter(t => statusAt(boss(s), t, s.length) !== 'no').map(t => ({ start: t, end: t + s.length }));
  const d = decide({ people: group(s), windows: free, length: s.length }), old = s.decisions.find(q => q.type === 'stuck'); // never suggest dropping the organizer
  if (d.start === null) { s.phase = 'organizer'; s.options = []; drop(s, q => q.type === 'silent' || q.type === 'stuck'); return tell(boss(s), `You don't have any time open ${s.dated ? 'on those dates' : 'next week'}. Tell me a time that could work.`); }
  s.phase = 'stuck';
  if (old && s.near === d.start && String(old.ids) === String(d.blocked)) return; // already asked exactly this
  drop(s, q => q.type === 'stuck' || q.type === 'silent');
  s.near = d.start; raise(s, 'stuck', d.blocked);
}
function lock(s, d) {
  if (d.coming.length < 2 && !group(s).some(p => p.asked && !p.organizer)) { tell(boss(s), "Nobody else can make it, so I've cancelled it."); return cancel(s); }
  s.locked = d.start; s.phase = 'locked'; s.seq++; s.hurry = false;
  drop(s, q => q.type === 'silent' || q.type === 'stuck');
  const old = s.was; s.was = null;
  const open = group(s).filter(p => !d.coming.includes(p.id) && !d.missing.includes(p.id));
  for (const p of group(s)) {
    const isIn = d.coming.includes(p.id), others = d.coming.filter(i => i !== p.id), slot = [{ start: s.locked, end: s.locked + s.length }];
    Object.assign(p, { asked: open.includes(p) ? slot : null, ai: 0, late: false, eager: false, guess: null, knows: true });
    tell(p, `${old !== null && old !== d.start ? `New time, was ${timeText(s, old)}. ` : ''}Locked in: ${timeText(s, d.start)}. ${cap(s.title)}${others.length ? ` with ${names(s, others)}` : ''}.${
      isIn ? (open.length && p.organizer ? ` Still waiting to hear from ${some(open.map(q => q.name))}.` : '') : d.missing.includes(p.id) ? " Looks like you're busy then, so no pressure. Text me if that changes." : ' Can you make it?'}`, { invite: isIn });
  }
  for (const p of s.people) if (p.invited && p.out) tell(p, `They settled on ${timeText(s, d.start)}, in case things change.`);
}

// One event per meeting: the UID never changes and SEQUENCE goes up with every revision, which is how calendars know to update it.
// p: whose copy it is. Someone who isn't coming gets a cancelled one, so it leaves their calendar.
// utc: turns the plan's clock into real time, for servers that keep every plan in its own time zone.
export function invite(s, p = null, utc = ms => ms) {
  const z = ms => new Date(ms).toISOString().replace(/[-:]|\.\d+/g, ''), safe = x => x.replace(/[\\,;]/g, '\\$&').replace(/\r?\n/g, ' '), start = s.locked ?? s.dead, off = s.phase === 'cancelled' || (p !== null && (!p.invited || !goes(s, p, s.locked)));
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//letsMeet//EN', `METHOD:${off ? 'CANCEL' : 'PUBLISH'}`, 'BEGIN:VEVENT', `UID:${s.uid ?? s.day0}-${s.meeting}@letsmeet`, `SEQUENCE:${s.seq}`, `DTSTAMP:${z(Date.now())}`,
    `DTSTART:${z(utc(start))}`, `DTEND:${z(utc(start + s.length))}`, `STATUS:${off ? 'CANCELLED' : 'CONFIRMED'}`, `SUMMARY:${safe(s.title)}`, ...(s.place ? [`LOCATION:${safe(s.place)}`] : []),
    ...(off ? [] : [`DESCRIPTION:${safe('With ' + list(going(s).map(i => person(s, i).name)))}`]), 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n');
}
