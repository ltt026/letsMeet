// The conversation: takes messages in, updates state, writes the bot's texts. State is plain JSON.
import { BLOCK, decide, openings, statusAt } from './scheduler.js';
import { DAY_START, DAY_END, DAYS, hourLabel, parseKickoff } from './parser.js';

export const at = (monday, day, h) => {
  const d = new Date(monday);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + day, Math.floor(h), Math.round((h % 1) * 60)).getTime();
};
export const nextMonday = now => { const d = new Date(now); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + ((8 - d.getDay()) % 7 || 7)).getTime(); };
export const place = ms => { const d = new Date(ms); return { day: d.getDay() - 1, hour: d.getHours() + d.getMinutes() / 60 }; };
export const label = ms => { const { day, hour } = place(ms); return `${DAYS[day]} ${hourLabel(hour)}`; };
export const spanLabel = w => `${label(w.start)} to ${hourLabel(place(w.end).hour)}`;
export const toHours = w => ({ day: place(w.start).day, from: place(w.start).hour, to: place(w.end).hour });
const list = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a.at(-1);
const cap = t => t[0].toUpperCase() + t.slice(1);

// cast: [{id,name,organizer,connected,events:[{start,end,what}]}]
export function newState(cast, monday) {
  return {
    monday, phase: 'start', title: '', length: 0, options: [], locked: null, was: null, texts: 0, decisions: [], told: false, ai: 0,
    people: cast.map(c => ({
      id: c.id, name: c.name, organizer: !!c.organizer, connected: c.connected, calendar: c.connected ? c.events : [],
      required: true, invited: false, out: null, asked: null, guess: null, questions: 0, nudged: 0, unread: 0, chat: [], said: [],
    })),
  };
}
export const person = (s, id) => s.people.find(p => p.id === id);
export const boss = s => s.people.find(p => p.organizer);
export const group = s => s.people.filter(p => p.invited && !p.out);
const names = (s, ids) => list(ids.map(i => person(s, i).name));
const tell = (p, text, more) => { p.chat.push({ from: 'bot', text, ...more }); p.unread++; };
const week = s => DAYS.map((_, d) => ({ start: at(s.monday, d, DAY_START), end: at(s.monday, d, DAY_END) }));
const goes = (s, p, start) => ['yes', 'maybe'].includes(statusAt(p, start, s.length));
const going = s => group(s).filter(p => goes(s, p, s.locked)).map(p => p.id);
export const plan = s => decide({ people: group(s), windows: s.options, length: s.length });
// What a new message from p should be read against.
export const context = (s, p) => {
  const w = s.locked !== null ? [{ start: s.locked, end: s.locked + s.length }] : p.asked || (s.options.length ? s.options : week(s));
  return { windows: w.map(toHours), title: s.title };
};

// ---- questions only the organizer can answer ----
const QUESTIONS = {
  out: (s, n) => [`${n} can't come at all next week. Go ahead without them?`, `Yes, without ${n}`, 'No, cancel it'],
  cancel: () => ["There's no meeting without you. Cancel it?", 'Cancel it', 'Keep going'],
  silent: (s, n) => [`${n} still hasn't answered, even after a nudge. ${label(s.near)} works for everyone who has. Lock it in without waiting?`, `Lock in ${label(s.near)}`, 'Give it more time'],
  dropped: (s, n) => [`${n} can't make ${label(s.locked)} anymore. Keep it without them?`, `Keep ${label(s.locked)}`, 'Find a new time'],
  join: (s, n) => [`${n} texted me but isn't on the list. Add them?`, `Add ${n}`, 'No'],
  stuck: (s, n) => [`No time next week works for everyone you need. The closest is ${label(s.near)}, without ${n}. Go with that?`, `Go without ${n}`, 'No, cancel it'],
};
export const question = s => { const d = s.decisions[0]; return d ? { ...d, text: QUESTIONS[d.type](s, names(s, d.ids)), } : null; };
function raise(s, type, ids) {
  if (s.decisions.some(d => d.type === type && String(d.ids) === String(ids))) return;
  s.decisions.push({ type, ids });
  if (s.decisions.length === 1) tell(boss(s), question(s).text[0]);
}
export function decideFor(s, yes) {
  const { type, ids } = s.decisions.shift(), who = ids.map(i => person(s, i));
  if (type === 'cancel' ? yes : (type === 'out' || type === 'stuck') && !yes) {
    s.phase = 'cancelled'; s.locked = null; s.decisions = [];
    for (const p of group(s)) { p.asked = null; tell(p, p.organizer ? `Cancelled. ${p.questions ? "I've told everyone I texted." : ''}`.trim() : `The ${s.title.toLowerCase()} is off for next week.`); }
    return;
  }
  if (type === 'out') { for (const p of who) p.required = false; tell(boss(s), `OK, going on without ${names(s, ids)}.`); }
  if (type === 'stuck') { for (const p of who) p.required = false; s.near = null; }
  if (type === 'silent') {
    if (yes) { for (const p of who) p.required = false; const f = front(s); if (f.ready) return lock(s, f); }
    else
    tell(boss(s), `OK, I'll keep waiting for ${names(s, ids)}. A message from you might work better than one from me.`);
  }
  if (type === 'join') for (const p of who) {
    if (yes) { p.invited = true; p.out = null; p.required = false; tell(p, `${boss(s).name} added you.`); tell(boss(s), `Added ${p.name}.`); }
    else tell(p, `${boss(s).name} says you're not needed for this one.`);
  }
  if (type === 'dropped') {
    if (yes) { for (const p of who) p.required = false; announce(s, `${names(s, ids)} can't make it anymore. Still on for ${label(s.locked)}.`, ids); }
    else { s.was = s.locked; s.locked = null; s.options = []; s.phase = 'asking'; }
  }
  const next = s.decisions[0];
  if (type === 'join' && yes && s.locked !== null) {
    for (const p of who) { p.asked = [{ start: s.locked, end: s.locked + s.length }]; p.questions++; tell(p, `It's ${label(s.locked)}. Can you make it?`, { options: p.asked }); }
  } else advance(s);
  if (next && s.decisions[0] === next) tell(boss(s), question(s).text[0]); // more to settle
}
// Everyone already in hears about changes, not just whoever caused them.
function announce(s, text, except = []) {
  for (const p of group(s)) if (!except.includes(p.id)) tell(p, text, { invite: goes(s, p, s.locked) });
}

// ---- messages in ----
export function kickoff(s, text) {
  const org = boss(s), others = s.people.filter(p => !p.organizer);
  org.chat.push({ from: 'me', text }); s.texts++;
  const k = parseKickoff(text, others.map(p => p.name));
  if (!k.invited.length) return tell(org, `Who's it with? I can text ${list(others.map(p => p.name))}.`);
  Object.assign(s, { phase: 'organizer', title: k.title, length: k.mins * 60e3 });
  for (const p of s.people) { p.invited = p.organizer || k.invited.includes(p.name); p.required = !k.optional.includes(p.name); }
  const len = k.mins === 30 ? '30 min' : k.mins === 60 ? '1 hour' : k.mins / 60 + ' hours', must = k.invited.filter(n => !k.optional.includes(n));
  tell(org, `On it. ${k.title}, ${len}${k.stated ? '' : ' (my guess)'}, next week.${must.length ? ` Need ${list(must)}.` : ''}${k.optional.length ? ` ${list(k.optional)} if possible.` : ''}`);
  advance(s);
}

export const addMine = (s, id, text) => { person(s, id).chat.push({ from: 'me', text }); s.texts++; };

export function reply(s, id, r) {
  const p = person(s, id), org = boss(s);
  if (r.intent === 'chat') return tell(p, '👍');
  if (s.phase === 'cancelled') return tell(p, `The ${s.title.toLowerCase()} is cancelled, so nothing to do.`);
  if (!p.invited) {
    if (r.intent === 'out' || r.intent === 'wrong' || r.intent === 'no') return tell(p, "No problem. You're not on it.");
    tell(p, `You're not on ${org.name}'s ${s.title.toLowerCase()} right now. I've asked ${org.name} if you should be.`);
    return raise(s, 'join', [id]);
  }
  if (p.out) { // changed their mind
    if (['out', 'wrong', 'no'].includes(r.intent)) return tell(p, 'All good, you\'re still off it.');
    p.out = null; s.decisions = s.decisions.filter(d => !(d.type === 'out' && d.ids.includes(id)));
    tell(org, `${p.name} is back in.`);
    if (s.locked === null && !r.times.length) { tell(p, 'Great, glad you can.'); return advance(s); }
  }
  if (r.intent === 'wrong' && !p.organizer) {
    p.invited = false; p.asked = null;
    s.decisions = s.decisions.filter(d => !d.ids.includes(id));
    tell(p, "Sorry about that. You're off it, and I won't text you about this again.");
    tell(org, `${p.name} says they're not part of this, so I took them off.`);
    if (s.locked !== null) return announce(s, `${p.name} isn't part of this one. Still on for ${label(s.locked)}.`, [org.id]);
    return advance(s);
  }
  answered(s, p);
  if (r.intent === 'out' || r.intent === 'wrong') {
    if (p.organizer) { return raise(s, 'cancel', [id]); }
    if (s.locked === null) {
      p.out = 'out'; p.asked = null;
      tell(p, `Thanks for telling me. I'll let ${org.name} know. Text me if that changes.`);
      if (p.required) raise(s, 'out', [id]); else tell(org, `${p.name} can't come at all. They were optional, so I'm carrying on.`);
      return advance(s);
    }
    r = { intent: 'no', times: [] };
  }
  if (r.intent === 'unclear') {
    p.guess = r.times.length ? r.times : null;
    return tell(p, r.followup || (r.about ? `I'm a bot helping ${org.name} find a time for a ${s.title.toLowerCase()}. ` : "Didn't catch that. ") +
      (s.locked !== null ? `Can you make ${label(s.locked)}?` : 'Which of those times work? You can also just tell me when you\'re free.'));
  }
  let { intent, times } = r;
  if (s.locked === null && !p.asked && !p.guess && !times.length) { // nothing outstanding, so "yes" and "no" have nothing to attach to
    return tell(p, intent === 'yes' ? `You're all set.${waiting(s, p)}` : "Did something change? Tell me which day or time doesn't work anymore.");
  }
  if (p.guess && intent === 'yes' && !times.length) { times = p.guess; intent = 'times'; }
  p.guess = null;

  const asked = s.locked !== null ? [{ start: s.locked, end: s.locked + s.length }] : p.asked || s.options;
  const before = s.locked !== null && goes(s, p, s.locked);
  // Naming what works means the rest doesn't. Naming what doesn't means the rest does.
  const free = times.some(t => t.kind === 'free'), busy = times.some(t => t.kind === 'busy');
  const rest = free ? 'busy' : intent === 'no' && !busy ? 'busy' : 'free';
  if (s.locked === null ? p.asked : !times.length) for (const w of asked) p.said.push({ kind: rest, firm: true, start: w.start, end: w.end });
  for (const t of times) p.said.push({ kind: t.kind, start: at(s.monday, t.day, t.from), end: at(s.monday, t.day, t.to), firm: t.to - t.from <= 4 });
  p.asked = null;

  if (s.locked !== null) return afterLock(s, p, before);
  const ack = works(s, p, asked, times);
  tell(p, ack); const mine = p.chat.at(-1);
  if (p.organizer) {
    s.options = [];
    if (s.phase === 'stuck') { s.decisions = s.decisions.filter(d => d.type !== 'stuck'); s.phase = 'asking'; }
  }
  advance(s);
  if (s.phase === 'asking') mine.text += waiting(s, p);
}
const pending = s => group(s).filter(p => p.asked && !p.organizer);
const waiting = (s, me) => { const w = pending(s).filter(p => p !== me).map(p => p.name); return w.length ? ` ${me.organizer ? "I've texted" : 'Waiting on'} ${list(w)}. I'll text you when it's set.` : ''; };
// Someone we were about to give up on just replied.
function answered(s, p) {
  p.nudged = 0;
  const d = s.decisions.find(d => d.type === 'silent' && d.ids.includes(p.id));
  if (!d) return;
  d.ids = d.ids.filter(i => i !== p.id);
  if (!d.ids.length) { s.decisions = s.decisions.filter(x => x !== d); tell(boss(s), `Never mind, ${p.name} just answered.`); }
}

// Say back what was understood, so a misreading is easy to spot.
function works(s, p, asked, times) {
  const spots = [...asked, ...times.filter(t => t.kind === 'free').map(t => ({ start: at(s.monday, t.day, t.from), end: at(s.monday, t.day, t.to) }))];
  const ok = new Set();
  for (const w of spots) for (let t = w.start; t < w.end; t += BLOCK) if (['yes', 'maybe'].includes(statusAt(p, t, BLOCK))) ok.add(t);
  const runs = [];
  for (const t of [...ok].sort((a, b) => a - b)) { const r = runs.at(-1); if (r && r.end === t) r.end = t + BLOCK; else runs.push({ start: t, end: t + BLOCK }); }
  return runs.length ? `Got it. You can do ${list(runs.map(spanLabel))}.` : 'Got it, none of those work.';
}

function afterLock(s, p, before) {
  const now = goes(s, p, s.locked), org = boss(s), t = label(s.locked);
  if (now && !before) {
    tell(p, `You're in for ${t}.`, { invite: true });
    return announce(s, `${p.name} can make it too. ${t} is now ${names(s, going(s))}.`, [p.id]);
  }
  if (!now && before) {
    if (p.organizer) {
      tell(p, `You're the organizer, so I'll find a new time.`);
      s.was = s.locked; s.locked = null; s.options = [];
      return advance(s);
    }
    if (p.required) { tell(p, `Thanks for telling me. I'll check with ${org.name}.`); return raise(s, 'dropped', [p.id]); }
    tell(p, "No worries, you're off the invite.");
    return announce(s, `${p.name} can't make it anymore. Still on for ${t}.`, [p.id]);
  }
  tell(p, now ? `You're already in for ${t}.` : `OK. It's still ${t} if that changes.`, { invite: now });
}

// The organizer can stop waiting for optional people.
export const canLock = s => s.phase === 'asking' && !s.decisions.length && plan(s).ready;
export function lockNow(s) { if (canLock(s)) lock(s, plan(s)); }

// ---- time passing: call this on a schedule, say every few hours ----
// First pass: nudge whoever is quiet and tell everyone else where things stand. Second pass: stop waiting.
const front = s => decide({ people: group(s).map(p => p.asked && !p.organizer ? { ...p, required: false } : p), windows: s.options, length: s.length });
export function tick(s) {
  const org = boss(s);
  if (s.decisions.length) return tell(org, `Still need a yes or no from you. ${question(s).text[0]}`);
  if (s.phase === 'organizer') return tell(org, "Still need your times. I haven't texted anyone else yet.");
  if (s.phase !== 'asking') return;
  const heard = group(s).filter(p => p.questions), quiet = pending(s), best = front(s), known = best.status !== 'impossible' && best.start !== null;
  if (!quiet.length) return;
  const fresh = quiet.filter(p => !p.nudged);
  if (fresh.length) {
    for (const p of fresh) { p.nudged = 1; tell(p, `Quick nudge, ${heard.length - quiet.length} of ${heard.length} have answered. Any of these work?\n${p.asked.map((w, i) => `${i + 1}. ${spanLabel(w)}`).join('\n')}`, { intro: `Quick nudge, ${heard.length - quiet.length} of ${heard.length} have answered. Any of these work?`, options: p.asked }); }
    for (const p of heard) if (!quiet.includes(p)) tell(p, `Still waiting on ${list(quiet.map(q => q.name))}, and I've nudged them.${known ? ` ${label(best.start)} is in front, so keep it free.` : ''} If you see them, tell them to check their texts.`);
    return;
  }
  const needed = quiet.filter(p => p.required);
  if (!needed.length) return canLock(s) ? lockNow(s) : advance(s); // only optional people left: don't wait
  if (!known) return stuck(s);
  s.near = best.start; raise(s, 'silent', needed.map(p => p.id));
}

// ---- the bot's next move ----
function advance(s) {
  if (s.phase === 'start' || s.phase === 'cancelled' || s.locked !== null) return;
  const org = boss(s), look = confirmed => openings({ people: group(s), windows: week(s), length: s.length, confirmed });
  let d = s.options.length ? plan(s) : null;
  if (!d || d.status === 'impossible') {
    s.options = look([org.id]); // times the organizer already said yes to
    if (!s.options.length) {
      s.options = look([]); // nothing left there: go back to the organizer first
      if (!s.options.length) return stuck(s);
      s.phase = 'organizer'; s.decisions = s.decisions.filter(q => q.type !== 'silent');
      if (org.asked) return;
      const all = s.people.filter(p => p.invited && p.connected).length;
      return ask(s, org, org.questions ? `None of those worked for everyone. Which of these could you do?`
        : `${all ? `These are open on ${all === group(s).length ? "everyone's calendars" : 'the calendars I can see'}.` : "I can't see any calendars, so here's a start."} Take out any that don't work for you. I'll text the others once you're done.`, s.options);
    }
    d = plan(s);
  }
  s.phase = 'asking';
  if (s.decisions.some(q => q.type === 'out' || q.type === 'stuck')) return; // waiting on the organizer
  if (d.status === 'settled') return lock(s, d);
  for (const p of group(s)) {
    if (p.organizer || p.asked || !d.ask.includes(p.id)) continue;
    const mine = s.options.filter(w => { for (let t = w.start; t + s.length <= w.end; t += BLOCK) if (statusAt(p, t, s.length) === 'unknown') return true; return false; });
    if (!mine.length) continue;
    const hi = p.questions ? (s.was !== null ? `${label(s.was)} is off. ` : 'Those times fell through. ') : `Hey ${p.name}, ${org.name}'s setting up a ${s.title.toLowerCase()}. `;
    ask(s, p, `${hi}${p.connected ? "Your calendar looks open then, but it might not know everything. Which of these really work?" : 'Which of these work?'}`, mine);
  }
}
function ask(s, p, text, options) {
  p.asked = options; p.questions++;
  tell(p, `${text}\n${options.map((w, i) => `${i + 1}. ${spanLabel(w)}`).join('\n')}`, { intro: text, options });
}
function stuck(s) {
  s.phase = 'stuck';
  for (const p of group(s)) p.asked = null;
  const free = week(s).flatMap(w => { const o = []; for (let t = w.start; t + s.length <= w.end; t += BLOCK) if (statusAt(boss(s), t, s.length) !== 'no') o.push({ start: t, end: t + s.length }); return o; });
  const d = decide({ people: group(s), windows: free, length: s.length }); // never suggest dropping the organizer
  if (d.start === null) { s.phase = 'organizer'; s.options = []; s.decisions = s.decisions.filter(q => q.type === 'join'); return tell(boss(s), "You don't have any time open next week. Tell me a time that could work."); }
  s.near = d.start; raise(s, 'stuck', d.blocked);
}
function lock(s, d) {
  s.locked = d.start; s.phase = 'locked';
  const old = s.was; s.was = null;
  for (const p of group(s)) {
    const waiting = p.asked; p.asked = null;
    const isIn = d.coming.includes(p.id);
    if (!isIn && !d.missing.includes(p.id) && !waiting) p.asked = null;
    tell(p, `${old !== null && old !== d.start ? `New time, was ${label(old)}. ` : ''}Locked in: ${label(d.start)}. ${cap(s.title)} with ${names(s, d.coming.filter(i => i !== p.id))}.${
      isIn ? '' : d.missing.includes(p.id) ? " Looks like you're busy then, so no pressure. Text me if that changes." : ' Can you make it?'}`, { invite: isIn });
  }
  for (const p of s.people) if (p.invited && p.out) tell(p, `They settled on ${label(d.start)}, in case things change.`);
}

export function invite(s) {
  const z = ms => new Date(ms).toISOString().replace(/[-:]|\.\d+/g, '');
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//text-scheduler//demo//EN', 'BEGIN:VEVENT', `UID:${s.locked}@text-scheduler.demo`, `DTSTAMP:${z(Date.now())}`,
    `DTSTART:${z(s.locked)}`, `DTEND:${z(s.locked + s.length)}`, `SUMMARY:${s.title}`, `DESCRIPTION:With ${going(s).map(i => person(s, i).name).join('\\, ')}`, 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n');
}
