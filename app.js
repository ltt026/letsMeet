import { CAST } from './cast.js';
import { DAYS, hourLabel, parseRules, quick, buildPrompt, checkReply } from './parser.js';
import { newState, nextMonday, person, kickoff, reply, addMine, plan, place, label, invite } from './engine.js';
import { statusAt } from './scheduler.js';

const $ = id => document.getElementById(id);
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
const FIRST = '1 hr project meeting next week w/ Maya, Leo, and Sam if he can';
let s, who = 'alex', shown = {}, sample = null, downloads = null, lastReader = '';
const reading = new Set();

const fresh = () => { s = newState(CAST, nextMonday(Date.now())); who = 'alex'; shown = {}; reading.clear(); lastReader = ''; $('msg').value = FIRST; };

async function understand(text, p) {
  const { day, hour } = place(s.locked ?? p.asked ?? s.current);
  const easy = quick(text);
  if (easy) { lastReader = 'Simple yes or no, read instantly.'; return easy; }
  if (sample) {
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 45000);
    try {
      const r = checkReply(await sample.json(buildPrompt(text, { day, hour, history: p.chat.slice(0, -1) }), { modelTier: 'default', cache: false, signal: stop.signal }));
      lastReader = 'Claude read the last reply.'; return r;
    } catch (e) { if (e?.code === 'not_granted') sample = null; } finally { clearTimeout(timer); }
  }
  lastReader = 'Basic word rules read the last reply (Claude was not available).';
  return parseRules(text, { day, hour });
}

async function send(text) {
  text = text.trim(); const id = who, run = s;
  if (!text || reading.has(id)) return;
  $('msg').value = '';
  if (s.phase === 'start') { kickoff(s, text); return draw(); }
  const p = person(s, id);
  if (!p.invited) return;
  addMine(s, id, text); reading.add(id); draw();
  const r = await understand(text, p);
  if (run !== s) return; // started over while reading
  reading.delete(id); reply(s, id, r); draw();
}

function status(p) {
  if (!p.invited) return s.phase === 'start' ? (p.organizer ? 'Starts the plan' : 'No texts yet') : 'Not invited';
  if (s.phase === 'locked') return statusAt(p, s.locked, s.length) === 'no' ? 'Busy then' : statusAt(p, s.locked, s.length) === 'unknown' ? 'Not confirmed' : 'Coming';
  if (p.asked !== null) return p.guess ? 'Clarifying' : 'Asked';
  return p.questions ? 'Answered' : 'Not needed yet';
}

function chips(p) {
  if (s.phase === 'start' || !p.invited || reading.has(p.id)) return [];
  if (s.phase === 'stuck') return p.organizer ? ['yes'] : [];
  if (s.phase === 'locked') return statusAt(p, s.locked, s.length) === 'no' ? ['actually i can make it'] : ["can't make it anymore"];
  if (p.asked === null) return [];
  if (p.guess) return ['yes', 'no'];
  const { day, hour } = place(p.asked), h = (Math.floor(hour) + 1) % 12 || 12;
  return ['Yes', 'No', ...(hour < 21 ? [`nah but after ${h} is fine`] : []), day === 4 ? 'idk maybe earlier in the week' : 'could do fri after 3'];
}

function draw() {
  const p = person(s, who); p.unread = 0;
  $('people').replaceChildren(...s.people.map(q => {
    const b = el('button'); b.type = 'button'; b.setAttribute('aria-pressed', q.id === who);
    b.append(el('i', q.name[0]), el('b', q.name), el('small', status(q)));
    if (q.unread) { const n = el('em', q.unread); n.setAttribute('aria-label', q.unread + ' new'); b.append(n); }
    b.onclick = () => { who = q.id; $('msg').value = s.phase === 'start' && q.organizer ? FIRST : ''; draw(); };
    return b;
  }));
  $('who').textContent = `${p.name}'s phone`;
  const seen = shown[p.id] ?? 0;
  const items = p.chat.flatMap((m, i) => {
    const e = el('p', m.text, (m.from === 'me' ? 'me' : '') + (i >= seen ? ' new' : ''));
    if (!m.invite || i !== p.chat.length - 1 || s.phase !== 'locked') return [e];
    const b = el('button', downloads ? 'Add to calendar' : 'Copy invite details', 'inv'); b.type = 'button';
    b.onclick = async () => {
      try {
        if (downloads) { await downloads.save({ filename: 'invite.ics', data: invite(s) }); b.textContent = 'Saved'; }
        else { await navigator.clipboard.writeText(`${s.title}, ${new Date(s.locked).toLocaleString([], { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`); b.textContent = 'Copied'; }
      } catch { b.textContent = 'Not saved. Try again'; }
    };
    return [e, b];
  });
  shown[p.id] = p.chat.length;
  if (reading.has(p.id)) items.push(el('p', '...', 'dots'));
  if (!items.length) items.push(el('div', s.phase === 'start' ? (p.organizer ? 'Send the text below to start.' : `${p.name} hasn't been texted yet. Start from Alex's phone.`)
    : p.invited ? `The bot hasn't texted ${p.name}. It only will if the answer could change the plan.` : `${p.name} isn't part of this one.`, 'none'));
  $('chat').replaceChildren(...items);
  $('chips').replaceChildren(...chips(p).map(t => { const b = el('button', t); b.type = 'button'; b.onclick = () => send(t); return b; }));
  $('chat').scrollTop = 1e6;
  const off = reading.has(p.id) || (s.phase === 'start' ? !p.organizer : !p.invited);
  $('msg').disabled = $('send').disabled = off; $('msg').placeholder = off ? '' : `Text as ${p.name}`;

  if (s.phase === 'start') { $('time').textContent = 'No plan yet'; $('state').textContent = "Waiting for Alex's first text."; $('know').replaceChildren(); }
  else {
    const d = plan(s), names = ids => ids.map(i => person(s, i).name).join(', ');
    $('time').textContent = d.start === null ? 'No time fits' : label(d.start);
    const quiet = s.people.filter(q => q.invited && !q.questions).map(q => q.name);
    $('state').textContent = s.phase === 'locked' ? `Locked in after ${s.texts} texts from the group.${quiet.length ? ` ${quiet.join(', ')} never had to answer a question.` : ''}`
      : s.phase === 'stuck' ? `Closest option. It doesn't work for ${names(d.blocked)}.` : `Best option so far. Waiting on ${names(d.ask)}.`;
    const words = { yes: 'said yes', maybe: 'can, would rather not', no: 'not free', unknown: 'open on calendar' };
    $('know').replaceChildren(...s.people.filter(q => q.invited).map(q => { const li = el('li'); li.append(el('span', q.name + (q.required ? '' : ' (optional)')), el('span', words[statusAt(q, d.start, s.length)])); return li; }));
  }
  $('reader').textContent = lastReader;
}

$('cals').append(...CAST.map(c => { const d = el('div'); d.append(el('b', c.name)); const u = el('ul'); u.append(...c.calendar.map(([day, a, b, w]) => el('li', `${DAYS[day]} ${hourLabel(a)}-${hourLabel(b)} ${w}`))); d.append(u); return d; }));
$('f').onsubmit = e => { e.preventDefault(); send($('msg').value); };
$('reset').onclick = () => { fresh(); draw(); };

function start(saved) {
  fresh();
  if (saved?.s?.people) { s = saved.s; who = saved.who; $('msg').value = saved.draft || ''; for (const p of s.people) shown[p.id] = p.chat.length; }
  draw();
}
const hot = window.claude?.hot;
hot?.snapshot?.(() => ({ s, who, draft: $('msg').value }));
hot?.ready ? hot.ready(start) : start(hot?.data);
window.claude?.use?.('sample').then(x => { sample = x; });
window.claude?.use?.('downloads').then(x => { downloads = x; draw(); });
