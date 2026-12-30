import { makeCast } from './cast.js';
import { busyFromICS } from './calendar.js';
import { SCENARIOS, FIRST } from './scenarios.js';
import { buildPrompt, checkReply } from './parser.js';
import * as cost from './cost.js';
import * as bot from './engine.js';
import { statusAt } from './scheduler.js';
const { person, label, spanLabel } = bot;

const $ = id => document.getElementById(id);
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
const btn = (text, fn, cls) => { const b = el('button', text, cls); b.type = 'button'; b.onclick = fn; return b; };
const monday = () => bot.nextMonday(Date.now());
let cast = makeCast(monday()), s, who = 'alex', shown = {}, off = new Set(), sample = null, downloads = null, lastReader = '', spent = cost.NONE;
try { spent = { ...cost.NONE, ...JSON.parse(localStorage.getItem('ai-spent') || '{}') }; } catch {}
const reading = new Set();

function fresh(c = cast) { s = bot.newState(c, monday()); who = 'alex'; shown = {}; off = new Set(); reading.clear(); lastReader = ''; $('msg').value = FIRST; }

async function understand(text, p, run) {
  const { reply, ai } = bot.understand(run, p, text);
  if (!ai) { lastReader = reply.numbers ? 'Last reply: unclear again, so the bot asked for numbers instead of paying for more AI.' : 'Last reply: read by plain rules, no AI.'; return reply; }
  if (sample) {
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 45000);
    try {
      const prompt = buildPrompt(text, { ...bot.context(run, p), history: p.chat.slice(0, -1) }), raw = await sample.json(prompt, { modelTier: 'quick', signal: stop.signal });
      bot.usedAI(run, p); // counted even if the answer is unusable, because the API would bill it
      spent = cost.plus(spent, cost.usage(prompt, JSON.stringify(raw) ?? ''));
      try { localStorage.setItem('ai-spent', JSON.stringify(spent)); } catch {}
      const r = checkReply(raw);
      lastReader = 'Last reply: the rules were not sure, so Claude read it.'; return r;
    } catch (e) { if (e?.code === 'not_granted') sample = null; } finally { clearTimeout(timer); }
  }
  lastReader = 'Last reply: needed AI, but Claude was not available here, so this is the rules\' best guess.';
  return reply;
}

async function send(text, ready) {
  text = text.trim(); const id = who, run = s, p = person(s, id);
  if (!text || reading.has(id)) return;
  $('msg').value = ''; off = new Set();
  if (ready) bot.addMine(s, id, text);
  else if (bot.route(s, id, text) === 'done') return draw();
  reading.add(id); draw();
  const r = ready || await understand(text, p, run);
  if (run !== s) return; // started over while reading
  reading.delete(id); bot.reply(s, id, r); draw();
}

function load(c) {
  const people = c.off ? cast.map(p => ({ ...p, connected: false })) : cast;
  fresh(people); bot.route(s, 'alex', c.first || FIRST);
  for (const x of c.steps) {
    if (x === 'skip') bot.tick(s);
    else if (bot.route(s, ...x) === 'read') bot.reply(s, x[0], bot.understand(s, person(s, x[0]), x[1]).reply);
  }
  for (const p of s.people) p.unread = 0;
  who = c.see; $('msg').value = ''; draw();
}

function status(p) {
  if (s.phase === 'start') return p.organizer ? 'Organizer' : 'No texts yet';
  if (p.stopped) return 'Opted out';
  if (!p.invited) return 'Not in it';
  if (p.out) return "Can't come";
  if (s.phase === 'cancelled') return 'Cancelled';
  if (p.organizer && s.decisions.length) return 'Decision needed';
  if (s.locked !== null) return { no: 'Busy then', unknown: 'Not confirmed' }[statusAt(p, s.locked, s.length)] || 'Coming';
  if (p.asked) return p.guess ? 'Clarifying' : p.nudged ? 'Nudged' : 'Asked';
  return p.questions ? 'Answered' : s.phase === 'organizer' ? 'Waits for Alex' : 'Not needed yet';
}

function chips(p) {
  if (s.phase === 'start' || s.phase === 'cancelled' || p.stopped || reading.has(p.id)) return [];
  const q = p.organizer && bot.question(s);
  if (q) return q.text.slice(1);
  if (!p.invited) return ['can i come'];
  if (p.out) return ['actually i can make it'];
  if (s.locked !== null) return statusAt(p, s.locked, s.length) === 'yes' ? ["can't make it anymore"] : ['actually i can make it'];
  if (p.guess) return ['yes', 'no'];
  const c = [];
  if (p.organizer && bot.canLock(s)) c.push('lock it in now');
  if (p.asked) { const h = bot.toHours(p.asked[0]).from; if (h < 20) c.push(`nah but after ${(Math.floor(h) + 1) % 12 || 12} is fine`); }
  if (p.asked && !p.organizer) c.push("i can't come at all", "i'm not supposed to be in this");
  return c;
}

// The list of open times, all on by default: turn off what's wrong, send once.
function picker(p) {
  const box = el('div', null, 'pick'), w = p.asked;
  w.forEach((x, i) => { const b = btn(spanLabel(x), () => { off.has(i) ? off.delete(i) : off.add(i); draw(); }); b.setAttribute('aria-pressed', !off.has(i)); box.append(b); });
  const on = w.filter((_, i) => !off.has(i)), all = on.length === w.length;
  const text = all ? (w.length > 1 ? 'All of those work' : 'That works') : on.length ? on.map(spanLabel).join(', ') + (on.length > 1 ? ' work' : ' works') : 'None of those work';
  box.append(btn(all ? (p.organizer ? 'All good, text the others' : 'All good') : on.length ? `Send ${on.length} that work${on.length > 1 ? '' : 's'}` : 'None work',
    () => { lastReader = 'Last reply: tapped, nothing to read.'; send(text, all ? { intent: 'yes', times: [] } : on.length ? { intent: 'times', times: on.map(x => ({ kind: 'free', ...bot.toHours(x) })) } : { intent: 'no', times: [] }); }, 'go'));
  return box;
}

function inviteButton(p) {
  const off = s.phase === 'cancelled', stale = p.savedSeq !== null && p.savedSeq !== s.seq;
  const name = !downloads ? 'Copy invite details' : off ? 'Remove from calendar' : p.savedSeq === null ? 'Add to calendar' : stale ? 'Update calendar' : 'Saved';
  const b = btn(name, async () => {
    try {
      if (downloads) { await downloads.save({ filename: 'invite.ics', data: bot.invite(s) }); p.savedSeq = s.seq; b.textContent = 'Saved'; }
      else { await navigator.clipboard.writeText(`${s.title}, ${new Date(s.locked ?? s.dead).toLocaleString([], { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' })}${off ? ' (cancelled)' : ''}`); b.textContent = 'Copied'; }
    } catch { b.textContent = 'Not saved. Try again'; }
  }, 'inv');
  return b;
}

function draw() {
  const p = person(s, who); p.unread = 0;
  $('people').replaceChildren(...s.people.map(q => {
    const b = btn(null, () => { who = q.id; off = new Set(); $('msg').value = s.phase === 'start' && q.organizer ? FIRST : ''; draw(); });
    b.setAttribute('aria-pressed', q.id === who); b.append(el('i', q.name[0]), el('b', q.name), el('small', status(q)));
    if (q.unread) { const n = el('em', q.unread); n.setAttribute('aria-label', q.unread + ' new'); b.append(n); }
    return b;
  }));
  const news = s.people.filter(q => q.unread);
  $('sent').hidden = !news.length;
  if (news.length) $('sent').textContent = `New text on ${news.map(q => q.name).join(', ')}'s phone: "${news[0].chat.at(-1).text.split('\n')[0]}"`;
  $('who').textContent = `${p.name}'s phone`;
  const seen = shown[p.id] ?? 0, lastAsk = p.asked && !p.guess ? p.chat.findLastIndex(m => m.options) : -1, lastInvite = p.chat.findLastIndex(m => m.invite);
  const items = p.chat.flatMap((m, i) => {
    const e = el('p', i === lastAsk ? m.intro || m.text : m.text, (m.from === 'me' ? 'me' : '') + (i >= seen ? ' new' : ''));
    return i === lastAsk && !reading.has(p.id) ? [e, picker(p)] : i === lastInvite && (s.locked !== null ? ['yes', 'maybe'].includes(statusAt(p, s.locked, s.length)) : s.phase === 'cancelled' && p.savedSeq !== null) ? [e, inviteButton(p)] : [e];
  });
  shown[p.id] = p.chat.length;
  if (reading.has(p.id)) items.push(el('p', '...', 'dots'));
  if (!items.length) items.push(el('div', s.phase === 'start' ? (p.organizer ? 'Send the text below to start.' : `${p.name} hasn't been texted yet. Start from Alex's phone.`)
    : s.phase === 'organizer' ? `Nothing yet. ${p.name} gets a text once Alex is done.` : p.invited ? `The bot hasn't texted ${p.name}, because no answer could change the plan.` : `${p.name} isn't on this one, but can still text the bot.`, 'none'));
  $('chat').replaceChildren(...items);
  $('chips').replaceChildren(...chips(p).map(t => btn(t, () => send(t))));
  $('chat').scrollTop = 1e6;
  const shut = reading.has(p.id) || (s.phase === 'start' && !p.organizer);
  $('msg').disabled = $('send').disabled = shut; $('msg').placeholder = shut ? '' : `Text as ${p.name}`;

  const quiet = bot.group(s).filter(q => q.asked && !q.organizer).map(q => q.name);
  let head = 'No plan yet', line = "Waiting for Alex's first text.", at = null;
  if (s.phase === 'organizer') line = "Waiting for Alex's times. Nobody else has been texted.";
  else if (s.phase === 'cancelled') { head = 'Cancelled'; line = 'Everyone who was texted has been told.'; }
  else if (s.locked !== null) { at = s.locked; head = label(at); line = s.decisions.length ? 'Locked, but Alex has something to decide.' : `Locked in after ${s.texts} texts from the group.`; }
  else if (s.phase === 'stuck') { at = s.near; head = label(at); line = "Closest option. It doesn't work for everyone needed."; }
  else if (s.phase === 'asking') { const d = bot.plan(s); at = d.start; if (at !== null) head = label(at); line = `In front so far. ${s.decisions.length ? 'Alex has something to decide.' : quiet.length ? `Waiting on ${quiet.join(', ')}.` : ''}`; }
  $('time').textContent = head; $('state').textContent = line;
  const words = { yes: 'said yes', maybe: 'can, would rather not', no: 'not free', unknown: 'no answer yet' };
  $('know').replaceChildren(...(at === null ? [] : s.people.filter(q => q.invited)).map(q => { const li = el('li'); li.append(el('span', q.name + (q.required ? '' : ' (optional)')), el('span', q.out ? "can't come" : words[statusAt(q, at, s.length)])); return li; }));
  $('skip').disabled = !['organizer', 'asking', 'stuck'].includes(s.phase) && !s.decisions.length;
  $('cost').textContent = cost.money(cost.dollars(spent));
  $('calls').textContent = `${spent.calls} AI ${spent.calls === 1 ? 'call' : 'calls'} so far in this browser, ${s.ai} for this meeting (${s.texts} texts). Estimate at ${cost.RATE.model} API prices.${spent.calls ? ` 1,000 calls like these: about ${cost.money(cost.dollars(spent) / spent.calls * 1000)}.` : ''}`;
  $('reader').textContent = lastReader || "AI is only used when plain rules can't read a text, at most once per question.";
  drawCalendars();
}

function drawCalendars(note = {}) {
  if (!$('caldet').open && !note.id) return;
  $('cals').replaceChildren(...cast.map(c => {
    const d = el('div', null, 'cal'), l = el('label'), box = el('input'), pick = el('label', 'Import .ics', 'file'), file = el('input');
    box.type = 'checkbox'; box.checked = c.connected; box.id = 'on-' + c.id; box.onchange = () => { c.connected = box.checked; fresh(); draw(); };
    l.append(box, ` ${c.name}'s calendar${c.real ? ' (yours)' : ''}`);
    file.type = 'file'; file.accept = '.ics,text/calendar'; file.id = 'ics-' + c.id;
    file.onchange = async () => {
      const f = file.files[0]; if (!f) return;
      try {
        const m = monday(), r = busyFromICS(await f.text(), bot.at(m, 0, 0), bot.at(m, 5, 0));
        c.events = r.busy; c.connected = true; c.real = true; fresh(); draw();
        drawCalendars({ id: c.id, text: `Found ${r.busy.length} event${r.busy.length === 1 ? '' : 's'} next week.${r.unread ? ` ${r.unread} monthly or yearly repeats were skipped.` : ''}${r.strange.length ? ` I don't know the time zone "${r.strange[0]}", so some hours may be off.` : ''}` });
      } catch { drawCalendars({ id: c.id, text: "Couldn't read that. It needs to be an .ics calendar file." }); }
    };
    pick.append(file); d.append(l, pick);
    if (note.id === c.id) d.append(el('p', note.text));
    const u = el('ul'); u.append(...c.events.map(e => el('li', `${spanLabel(e)} ${e.what}`))); if (c.connected) d.append(u);
    return d;
  }));
}

$('caldet').ontoggle = () => drawCalendars();
$('cases').append(...SCENARIOS.map((c, i) => { const o = el('option', c.name); o.value = i; return o; }));
$('cases').onchange = e => { if (e.target.value !== '') load(SCENARIOS[e.target.value]); e.target.value = ''; };
$('skip').onclick = () => { bot.tick(s); draw(); };
$('f').onsubmit = e => { e.preventDefault(); send($('msg').value); };
$('zero').onclick = () => { spent = cost.NONE; try { localStorage.removeItem('ai-spent'); } catch {} draw(); };
$('reset').onclick = () => { fresh(); draw(); };

function start(saved) {
  if (saved?.v === 3) { cast = saved.cast; fresh(); s = saved.s; who = saved.who; $('msg').value = saved.draft || ''; for (const p of s.people) shown[p.id] = p.chat.length; }
  else fresh();
  draw();
}
const hot = window.claude?.hot;
hot?.snapshot?.(() => ({ v: 3, s, cast, who, draft: $('msg').value }));
hot?.ready ? hot.ready(start) : start(hot?.data);
window.claude?.use?.('sample').then(x => { sample = x; });
window.claude?.use?.('downloads').then(x => { downloads = x; draw(); });
