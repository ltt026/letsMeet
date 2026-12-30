// The conversation: takes messages in, updates state, writes the bot's texts. State is plain JSON.
import { decide, statusAt } from './scheduler.js';
import { DAY_START, DAY_END, DAYS, describe, hourLabel, parseKickoff } from './parser.js';

export const at = (monday, day, h) => {
  const d = new Date(monday);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + day, Math.floor(h), Math.round((h % 1) * 60)).getTime();
};
export const nextMonday = now => { const d = new Date(now); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + ((8 - d.getDay()) % 7 || 7)).getTime(); };
export const place = ms => { const d = new Date(ms); return { day: d.getDay() - 1, hour: d.getHours() + d.getMinutes() / 60 }; };
export const label = ms => { const { day, hour } = place(ms); return `${DAYS[day]} ${hourLabel(hour)}`; };

export function newState(cast, monday) {
  return {
    monday, phase: 'start', title: '', length: 0, current: null, locked: null, texts: 0,
    people: cast.map(c => ({
      id: c.id, name: c.name, organizer: !!c.organizer, required: true, invited: false, asked: null, guess: null, questions: 0, unread: 0, chat: [], said: [],
      calendar: c.calendar.map(([day, from, to, what]) => ({ start: at(monday, day, from), end: at(monday, day, to), what })),
    })),
  };
}
export const person = (s, id) => s.people.find(p => p.id === id);
const group = s => s.people.filter(p => p.invited);
const tell = (p, text) => { p.chat.push({ from: 'bot', text }); p.unread++; };
const list = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a.at(-1);
const nameOf = (s, id, reader) => id === reader.id ? 'you' : person(s, id).organizer ? person(s, id).name : person(s, id).name;
export const plan = s => decide({ people: group(s), windows: DAYS.map((_, d) => ({ start: at(s.monday, d, DAY_START), end: at(s.monday, d, DAY_END) })), length: s.length, current: s.current });

export function kickoff(s, text) {
  const org = s.people.find(p => p.organizer);
  org.chat.push({ from: 'me', text }); s.texts++;
  const k = parseKickoff(text, s.people.filter(p => !p.organizer).map(p => p.name));
  if (!k.invited.length) return tell(org, `Who's it with? I can text ${list(s.people.filter(p => !p.organizer).map(p => p.name))}.`);
  Object.assign(s, { phase: 'asking', title: k.title, length: k.mins * 60e3 });
  for (const p of s.people) { p.invited = p.organizer || k.invited.includes(p.name); p.required = !k.optional.includes(p.name); }
  const len = k.mins === 30 ? '30 min' : k.mins === 60 ? '1 hour' : k.mins / 60 + ' hours';
  const must = k.invited.filter(n => !k.optional.includes(n));
  tell(org, `On it. ${k.title}, ${len}${k.stated ? '' : ' (my guess)'}, next week.${must.length ? ` Need ${list(must)}.` : ''}${k.optional.length ? ` ${list(k.optional)} if possible.` : ''}`);
  advance(s);
}

export const addMine = (s, id, text) => { person(s, id).chat.push({ from: 'me', text }); s.texts++; };

export function reply(s, id, r) {
  const p = person(s, id), slot = s.locked ?? p.asked ?? s.current;
  if (s.phase === 'stuck' && p.organizer && r.intent === 'yes') {
    const d = plan(s);
    for (const b of d.blocked) person(s, b).required = false;
    s.phase = 'asking';
    return advance(s);
  }
  if (r.intent === 'unclear') {
    p.guess = r.times.length ? r.times : null;
    return tell(p, r.followup || `Didn't catch that. Does ${label(slot)} work? Yes, no, or tell me when you're free.`);
  }
  let times = r.times, intent = r.intent;
  if (p.guess && intent === 'yes' && !times.length) { times = p.guess; intent = 'times'; }
  p.guess = null;
  if (intent === 'yes' || intent === 'no') p.said.push({ kind: intent === 'yes' ? 'free' : 'busy', firm: true, start: slot, end: slot + s.length });
  for (const t of times) p.said.push({ kind: t.kind, start: at(s.monday, t.day, t.from), end: at(s.monday, t.day, t.to), firm: t.to - t.from <= 4 });
  // Offering other times without mentioning the suggestion is a polite no.
  if (intent === 'times' && times.some(t => t.kind === 'free') && statusAt(p, slot, s.length) === 'unknown') p.said.push({ kind: 'busy', firm: true, start: slot, end: slot + s.length });
  p.asked = null;
  tell(p, times.length ? `Got it: ${describe(times)}.` : intent === 'yes' ? 'Great, noted.' : 'No worries.');
  advance(s);
}

function advance(s) {
  const d = plan(s), before = s.current;
  if (s.locked !== null) {
    if (d.status === 'settled' && d.start === s.locked) return;
    const off = s.locked; s.locked = null; s.phase = 'asking';
    for (const p of group(s)) tell(p, `${label(off)} is off. Finding another time.`);
  }
  if (d.status === 'impossible') {
    s.phase = 'stuck'; s.current = d.start;
    const org = s.people.find(p => p.organizer);
    for (const p of group(s)) p.asked = null;
    const who = d.blocked.map(b => nameOf(s, b, org));
    return tell(org, `No time next week works for everyone you need. Closest is ${label(d.start)}, without ${list(who)}. Want to go with that? Or text me new times.`);
  }
  s.phase = 'asking'; s.current = d.start;
  if (d.status === 'settled') {
    s.locked = d.start; s.phase = 'locked';
    for (const p of group(s)) {
      p.asked = null;
      const extra = d.missing.includes(p.id) ? " Looks like you're busy then, so no pressure. Text me if that changes."
        : d.coming.includes(p.id) ? ' Invite is below.' : ' Come if you can.';
      tell(p, `Locked in: ${label(d.start)}. ${s.title} with ${list(d.coming.filter(i => i !== p.id).map(i => person(s, i).name))}.${extra}`);
      p.chat.at(-1).invite = !d.missing.includes(p.id);
    }
    return;
  }
  for (const p of group(s)) {
    if (!d.ask.includes(p.id)) { if (p.asked !== null && p.asked !== d.start) p.asked = null; continue; }
    if (p.asked === d.start) continue;
    const org = s.people.find(q => q.organizer), again = p.questions > 0;
    const text = again ? `${before !== null && before !== d.start ? `${label(before)} fell through. ` : ''}Does ${label(d.start)} work?`
      : p.organizer ? `${label(d.start)} looks open on the calendars. Does it work for you?`
      : `Hey ${p.name}, ${org.name}'s setting up a ${s.title.toLowerCase()}. Does ${label(d.start)} work? Yes, no, or tell me when you're free.`;
    p.asked = d.start; p.questions++; tell(p, text);
  }
}

export function invite(s) {
  const z = ms => new Date(ms).toISOString().replace(/[-:]|\.\d+/g, '');
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//text-scheduler//demo//EN', 'BEGIN:VEVENT', `UID:${s.locked}@text-scheduler.demo`, `DTSTAMP:${z(Date.now())}`,
    `DTSTART:${z(s.locked)}`, `DTEND:${z(s.locked + s.length)}`, `SUMMARY:${s.title}`, 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n');
}
