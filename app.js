// The simulated phones. All the decisions are made in engine.js; this file only draws them and passes texts along.
import { makeCast } from './cast.js';
import { busyFromICS, mergeBusy } from './calendar.js';
import { SCENARIOS, FIRST } from './scenarios.js';
import { buildPrompt, checkReply } from './parser.js';
import { redact } from './contacts.js';
import * as cost from './cost.js';
import * as bot from './engine.js';
import { statusAt } from './scheduler.js';
const { person, label, spanLabel } = bot;

const $ = id => document.getElementById(id);
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
// key: lets focus return to the same control after a redraw
const btn = (text, fn, cls, key) => { const b = el('button', text, cls); b.type = 'button'; b.onclick = fn; b.dataset.k = key ?? text; return b; };
const monday = () => bot.nextMonday(Date.now());
const store = (k, v) => { try { if (v === undefined) return JSON.parse(localStorage.getItem(k) || 'null'); localStorage.setItem(k, JSON.stringify(v)); } catch { return null; } };

let cast = makeCast(monday()), s, who = 'alex', sample = null, downloads = null, lastReader = '', spent = { ...cost.NONE, ...store('ai-spent') };
let scripted = false, drafts = {}, off = {}, drawn = {}, notes = {}; // per person: unsent text, times switched off; what's on screen; import results
const reading = new Set();

function fresh(people = cast) {
  const used = s?.usage;
  s = bot.newState(people, monday()); if (used) s.usage = used; // starting over doesn't refill the AI allowance
  scripted = people !== cast; who = 'alex'; drafts = { alex: FIRST }; off = {}; drawn = {}; reading.clear(); lastReader = '';
}
const show = id => { drafts[who] = $('msg').value; who = id; $('msg').value = drafts[id] ?? ''; draw(); };
const isIn = p => s.locked !== null && p.invited && !p.out && ['yes', 'maybe'].includes(statusAt(p, s.locked, s.length));

// ---- reading and sending ----
async function understand(text, p, run) {
  const { reply, ai } = bot.understand(run, p, text);
  if (!ai) return [reply, reply.exact ? 'Last reply: unclear again, so the bot asked for an exact format instead of paying for more AI.' : 'Last reply: simple enough to read without AI.'];
  if (!sample) return [reply, "Last reply: needed AI, but Claude isn't available here, so this is the rules' best guess."];
  let raw;
  try { raw = await askClaude(buildPrompt(redact(text), { ...bot.context(run, p), history: p.chat.slice(0, -1).map(m => ({ ...m, text: redact(m.text) })) })); } catch { return [reply, "Last reply: Claude couldn't be reached, so this is the rules' best guess."]; }
  bot.usedAI(run, p);
  try { return [checkReply(raw), 'Last reply: Claude read it.']; }
  catch { return [reply, "Last reply: Claude's answer wasn't usable, so this is the rules' best guess."]; }
}

// The organizer's first text, or a change to it. AI reads it, because a mistake here reaches everyone.
async function readPlan(text, run) {
  const { rules, ai, prompt, check } = bot.readPlan(run, text), guess = "so this is the rules' reading. Check it closely.";
  if (!ai) return [rules, prompt ? `Plan: used up its AI reads, ${guess}` : 'Plan: read exactly as filled in, no AI.'];
  if (!sample) return [rules, `Plan: Claude isn't available here, ${guess}`];
  let raw;
  try { raw = await askClaude(prompt); } catch { return [rules, `Plan: Claude couldn't be reached, ${guess}`]; }
  bot.usedPlanAI(run);
  try { return [check(raw), 'Plan: Claude read it.']; } catch { return [rules, `Plan: Claude's answer wasn't usable, ${guess}`]; }
}
async function askClaude(prompt) {
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 45000);
  try {
    const raw = await sample.json(prompt, { modelTier: 'quick', signal: stop.signal });
    spent = cost.plus(spent, cost.usage(prompt, JSON.stringify(raw) ?? '')); store('ai-spent', spent); // counted even if it's unusable, because the API would bill it
    return raw;
  } catch (e) { if (e?.code === 'not_granted') sample = null; throw e; } finally { clearTimeout(timer); }
}

async function send(text, ready) {
  text = text.trim(); const id = who, run = s, p = person(s, id);
  if (!text || reading.has(id)) return;
  $('msg').value = drafts[id] = ''; delete off[id]; bot.clock(s, Date.now());
  if (ready) { bot.addMine(s, id, text); lastReader = 'Last reply: tapped, nothing to read.'; bot.reply(s, id, ready); return draw(); }
  const next = bot.route(s, id, text);
  if (next === 'done') { lastReader = 'Last text: a command, no AI.'; return draw(); }
  reading.add(id); draw();
  const [r, note] = await (next === 'plan' ? readPlan(text, run) : understand(text, p, run));
  if (run !== s) return; // started over while reading
  lastReader = note; reading.delete(id);
  if (next === 'plan') bot.startPlan(s, r); else bot.reply(s, id, r);
  draw();
}

function load(c) {
  // Edge cases always use the sample calendars, or they'd stop matching their names.
  fresh(makeCast(monday()).map(p => ({ ...p, connected: !c.off })));
  bot.route(s, 'alex', c.first || FIRST); bot.startPlan(s, bot.readPlan(s, c.first || FIRST).rules);
  if (!c.unchecked) bot.confirmPlan(s);
  for (const x of c.steps) {
    if (x === 'skip') bot.tick(s);
    else if (bot.route(s, ...x) === 'read') bot.reply(s, x[0], bot.understand(s, person(s, x[0]), x[1]).reply);
  }
  for (const p of s.people) p.unread = 0;
  drafts = {}; who = c.see; $('msg').value = ''; draw();
  if (innerWidth <= 960) $('people').scrollIntoView({ block: 'start' });
}

// ---- what each part of the screen says ----
function status(p) {
  if (p.stopped) return 'Opted out';
  if (s.phase === 'start') return p.organizer ? 'Organizer' : 'No texts yet';
  if (!p.invited) return 'Not in it';
  if (p.out) return "Can't come";
  if (s.phase === 'cancelled') return 'Cancelled';
  if (s.phase === 'confirm') return p.organizer ? 'Check the plan' : 'Waits for Alex';
  if (p.organizer && s.decisions.length) return 'Decision needed';
  if (s.move?.ids.includes(p.id)) return 'Asked to move';
  if (s.locked !== null) return { no: 'Busy then', unknown: 'Not confirmed' }[statusAt(p, s.locked, s.length)] || 'Coming';
  if (p.asked) return p.guess ? 'Clarifying' : p.nudged ? 'Nudged' : 'Asked';
  return p.questions ? 'Answered' : s.phase === 'organizer' ? 'Waits for Alex' : 'Not needed yet';
}
function chips(p) {
  if (p.stopped) return ['START'];
  if (s.phase === 'start' && p.organizer && s.needs[0]) return [`${s.needs[0]} 713-555-01${20 + s.people.length}`];
  if (s.phase === 'start' || s.phase === 'cancelled' || s.phase === 'done' || reading.has(p.id)) return [];
  const number = p.organizer && s.needs[0] ? [`${s.needs[0]} 713-555-01${20 + s.people.length}`] : []; // a made-up number to tap
  if (s.phase === 'confirm') return p.organizer ? [...bot.PLAN_BUTTONS, ...number] : [];
  const q = p.organizer && bot.question(s);
  if (q) return q.text.slice(1);
  if (!p.invited) return ['can i come'];
  if (p.out) return ['actually i can make it'];
  if (p.guess || s.move?.ids.includes(p.id)) return ['yes', 'no'];
  if (s.locked !== null) return isIn(p) ? ["can't make it anymore", 'can we do another time?'] : p.asked ? ['yes', 'no'] : ['actually i can make it'];
  const c = [...number];
  if (p.organizer && bot.canLock(s)) c.push('lock it in now');
  if (p.asked) { const h = bot.toHours(p.asked[0]).from; if (h < 20) c.push(`nah but after ${(Math.floor(h) + 1) % 12 || 12} is fine`); }
  if (p.asked && !p.organizer) c.push('can we do another time?', "i can't come at all", "i'm not supposed to be in this");
  return c;
}
function headline() {
  const quiet = bot.group(s).filter(q => q.asked && !q.organizer).map(q => q.name), decide = s.decisions.length > 0;
  if (s.phase === 'start') return ['No plan yet', "Waiting for Alex's first text."];
  if (s.phase === 'cancelled') return ['Cancelled', 'Everyone who was texted has been told.'];
  if (s.phase === 'done') return ['All done', 'The meeting has happened.'];
  if (s.phase === 'confirm') return ['No plan yet', 'Waiting for Alex to check the plan. Nobody else has been texted.'];
  if (s.phase === 'organizer') return ['No plan yet', `Waiting for Alex's times.${s.people.some(p => !p.organizer && p.heard) ? '' : ' Nobody else has been texted.'}`];
  if (s.move) return [label(s.locked), `Checking ${label(s.move.start)} with ${s.move.ids.map(i => person(s, i).name).join(', ')}. This time stays on until they agree.`, s.locked];
  if (s.locked !== null) return [label(s.locked), decide ? 'Locked, but Alex has something to decide.' : `Locked in after ${s.texts} texts from the group.`, s.locked];
  if (s.phase === 'stuck') return [label(s.near), "Closest option. It doesn't work for everyone needed.", s.near];
  const { start } = bot.plan(s);
  return [start === null ? 'No plan yet' : label(start), `In front so far. ${decide ? 'Alex has something to decide.' : quiet.length ? `Waiting on ${quiet.join(', ')}.` : ''}`, start];
}
const nothingYet = p => s.phase === 'start' ? (p.organizer ? 'Send the text below to start.' : `${p.name} hasn't been texted yet. Start from Alex's phone.`)
  : !p.invited ? `${p.name} isn't on this one, but can still text the bot.` : ['confirm', 'organizer'].includes(s.phase) ? `Nothing yet. ${p.name} gets a text once Alex is done.` : `The bot hasn't texted ${p.name}, because no answer could change the plan.`;

// The open times, all on by default: turn off what's wrong, send once.
function picker(p) {
  const box = el('div', null, 'pick extra'), w = p.asked, no = off[p.id] ??= new Set();
  w.forEach((x, i) => { const b = btn(spanLabel(x), () => { no.has(i) ? no.delete(i) : no.add(i); draw(); }, '', 'time' + i); b.setAttribute('aria-pressed', !no.has(i)); box.append(b); });
  const on = w.filter((_, i) => !no.has(i)), all = on.length === w.length;
  const text = all ? (w.length > 1 ? 'All of those work' : 'That works') : on.length ? on.map(spanLabel).join(', ') + (on.length > 1 ? ' work' : ' works') : 'None of those work';
  const r = all ? { intent: 'yes', times: [] } : on.length ? { intent: 'times', times: on.map(x => ({ kind: 'free', ...bot.toHours(x) })) } : { intent: 'no', times: [] };
  box.append(btn(all ? (p.organizer ? 'All good, text the others' : 'All good') : on.length ? `Send ${on.length} that work${on.length > 1 ? '' : 's'}` : 'None work', () => send(text, r), 'go', 'go'));
  return box;
}
function inviteButton(p) {
  const gone = !isIn(p), name = !downloads ? 'Copy invite details' : gone ? 'Remove from calendar' : p.savedSeq === null ? 'Add to calendar' : p.savedSeq !== s.seq ? 'Update calendar' : 'Saved';
  const b = btn(name, async () => {
    try {
      if (downloads) { await downloads.save({ filename: 'invite.ics', data: bot.invite(s, p) }); p.savedSeq = s.seq; b.textContent = 'Saved'; return; }
      const start = new Date(s.locked ?? s.dead), t = d => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      await navigator.clipboard.writeText([s.title + (gone ? ' (cancelled)' : ''), `${start.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })}, ${t(start)} to ${t(new Date(+start + s.length))}`, s.place, gone ? '' : `With ${bot.group(s).filter(isIn).map(q => q.name).join(', ')}`].filter(Boolean).join('\n'));
      b.textContent = 'Copied';
    } catch { b.textContent = 'Not saved. Try again'; }
  }, 'inv extra', 'invite');
  return b;
}

// ---- drawing ----
function drawChat(p) {
  const box = $('chat'), moved = drawn.id !== p.id || drawn.run !== s, seen = moved ? 0 : drawn.count;
  if (moved) box.replaceChildren(); else box.querySelectorAll('.extra').forEach(e => e.remove());
  const ask = p.asked && !p.guess && !reading.has(p.id) ? p.chat.findLastIndex(m => m.options) : -1;
  const inv = isIn(p) || (p.savedSeq !== null && (s.locked ?? s.dead) != null) ? p.chat.findLastIndex(m => m.invite) : -1;
  // Messages already on screen stay put, so screen readers only hear what's new.
  p.chat.forEach((m, i) => {
    const text = i === ask ? m.intro || m.text : m.text;
    let e = box.querySelector(`[data-i="${i}"]`);
    if (!e) { e = el('p', text, (m.from === 'me' ? 'me' : '') + (moved ? '' : ' new')); e.dataset.i = i; box.append(e); } else if (e.textContent !== text) e.textContent = text;
    if (i === ask) e.after(picker(p)); else if (i === inv) e.after(inviteButton(p));
  });
  if (reading.has(p.id)) box.append(el('p', '...', 'dots extra'));
  if (!p.chat.length) box.append(el('div', nothingYet(p), 'none extra'));
  return () => { if (moved || p.chat.length !== seen || reading.has(p.id)) box.scrollTop = 1e6; drawn = { id: p.id, run: s, count: p.chat.length }; };
}
function draw() {
  const p = person(s, who), focus = document.activeElement?.dataset?.k, inPhone = document.activeElement?.closest?.('.phone');
  p.unread = 0;
  // People added by number stay in the contact list after starting over.
  if (!scripted) for (const q of s.people) if (!cast.some(c => c.id === q.id)) cast.push({ id: q.id, name: q.name, phone: q.phone, connected: false, events: [], calendars: [] });
  $('people').replaceChildren(...s.people.map(q => {
    const b = btn(null, () => show(q.id), '', 'who-' + q.id);
    b.setAttribute('aria-pressed', q.id === who); b.append(el('i', q.name[0]), el('b', q.name), el('small', status(q)));
    if (q.unread) { const n = el('em', q.unread); n.setAttribute('aria-label', q.unread + ' new'); b.append(n); }
    return b;
  }));
  $('who').textContent = `${p.name}'s phone`;
  const news = s.people.filter(q => q.unread), names = news.map(q => q.name);
  $('sent').hidden = !news.length;
  $('sent').textContent = news.length === 1 ? `New text on ${names[0]}'s phone: "${news[0].chat.at(-1).text.split('\n')[0]}"` : `New texts for ${names.slice(0, -1).join(', ')} and ${names.at(-1)}.`;
  const settle = drawChat(p);
  $('chips').replaceChildren(...chips(p).map(t => btn(t, () => send(t))));
  settle();
  const shut = s.phase === 'start' && !p.organizer;
  $('msg').disabled = shut; $('msg').readOnly = reading.has(p.id); $('send').disabled = shut || reading.has(p.id); $('msg').placeholder = shut ? '' : `Text as ${p.name}`;

  const [head, line, start] = headline(), words = { yes: 'said yes', maybe: 'can, would rather not', no: 'not free', unknown: 'no answer yet' };
  $('time').textContent = head; $('state').textContent = line;
  $('know').replaceChildren(...(start == null ? [] : s.people.filter(q => q.invited)).map(q => { const li = el('li'); li.append(el('span', q.name + (q.required ? '' : ' (optional)')), el('span', q.out ? "can't come" : words[statusAt(q, start, s.length)])); return li; }));
  $('skip').disabled = reading.size > 0 || (!['confirm', 'organizer', 'asking', 'stuck'].includes(s.phase) && !s.decisions.length);
  $('cost').textContent = cost.money(cost.dollars(spent));
  $('calls').textContent = `${spent.calls} AI ${spent.calls === 1 ? 'call' : 'calls'} counted in this browser. This chat has used ${s.usage.total} of ${bot.AI_PER_CHAT_DAY} today. Estimate at ${cost.RATE.model} API prices.${spent.calls ? ` 1,000 calls like these: about ${cost.money(cost.dollars(spent) / spent.calls * 1000)}.` : ''}`;
  $('reader').textContent = lastReader || "AI reads Alex's plan and any reply that isn't a tap, a number, or a plain yes or no.";
  if ($('caldet').open) drawCalendars();
  if (focus) (document.querySelector(`[data-k="${CSS.escape(focus)}"]`) || (inPhone ? $('msg') : null))?.focus({ preventScroll: true });
}

// ---- calendars: several per person, each on or off ----
const span = e => new Date(e.start).toDateString() === new Date(e.end - 1).toDateString() ? spanLabel(e) : `${label(e.start)} to ${label(e.end)}`;
function recount(c) { c.events = mergeBusy(c.calendars); c.connected = c.calendars.some(k => k.on); $('msg').value = FIRST; fresh(); draw(); }
async function addFiles(c, files) {
  const m = monday(), said = [];
  for (const f of files) {
    try {
      const r = busyFromICS(await f.text(), bot.at(m, 0, 0), bot.at(m, 5, 0)), name = r.title || f.name.replace(/\.ics$/i, ''), entry = { name, on: true, events: r.busy };
      c.calendars = c.calendars.filter(k => k.name !== 'Sample'); // their own calendars replace the made-up one
      const same = c.calendars.findIndex(k => k.name === name); // importing the same calendar again refreshes it, and keeps their choice
      if (same < 0) { entry.on = !/holiday|birthday|family|shared|contacts/i.test(name); c.calendars.push(entry); } else c.calendars[same] = { ...entry, on: c.calendars[same].on };
      said.push(`${name}: ${r.busy.length} event${r.busy.length === 1 ? '' : 's'} next week.${r.unread ? ` ${r.unread} monthly or yearly repeats were skipped.` : ''}${r.strange.length ? ` I don't know the time zone "${r.strange[0]}", so some hours may be off.` : ''}`);
    } catch { said.push(`Couldn't read ${f.name}. It needs to be an .ics calendar file.`); }
  }
  notes = { [c.id]: `${said.join(' ')} Tick the ones that should make ${c.name} busy.` }; recount(c);
}
function drawCalendars() {
  $('cals').replaceChildren(...cast.filter(c => person(s, c.id)).map(c => {
    const d = el('div', null, 'cal'), used = person(s, c.id);
    d.append(el('b', c.name)); if (c.calendars.length > 1) d.append(el('p', 'Which of these count?'));
    c.calendars.forEach((k, i) => { const l = el('label'), box = el('input'); box.type = 'checkbox'; box.checked = k.on; box.dataset.k = `cal-${c.id}-${i}`; box.onchange = () => { k.on = box.checked; notes = {}; recount(c); }; l.append(box, ' ' + (k.name === 'Sample' ? 'Sample calendar' : k.name)); d.append(l); });
    const pick = el('label', 'Add .ics files', 'file'), file = el('input');
    file.type = 'file'; file.multiple = true; file.accept = '.ics,text/calendar'; file.id = 'ics-' + c.id; file.dataset.k = file.id; file.setAttribute('aria-label', `Add calendar files for ${c.name}`);
    file.onchange = () => file.files.length && addFiles(c, [...file.files]);
    pick.append(file); d.append(pick);
    const say = el('p', notes[c.id] ?? ''); say.setAttribute('role', 'status'); d.append(say);
    if (used.connected) { const u = el('ul'); u.append(...used.calendar.map(e => el('li', `${span(e)} ${e.what}`))); d.append(u); }
    else d.append(el('p', "The bot can't see a calendar for this plan."));
    return d;
  }));
}

$('caldet').ontoggle = () => $('caldet').open && drawCalendars();
$('cases').append(...SCENARIOS.map((c, i) => { const o = el('option', c.name); o.value = i; return o; }));
$('load').onclick = () => load(SCENARIOS[$('cases').value]);
$('skip').onclick = () => { bot.tick(s); draw(); };
$('f').onsubmit = e => { e.preventDefault(); send($('msg').value); };
$('zero').onclick = () => { spent = cost.NONE; store('ai-spent', spent); draw(); };
$('reset').onclick = () => { fresh(); $('msg').value = FIRST; draw(); };

function start(saved) {
  fresh(); $('msg').value = FIRST;
  if (saved?.v === 5) { ({ cast, s, who, drafts } = saved); $('msg').value = drafts[who] ?? ''; }
  draw();
}
const hot = window.claude?.hot;
hot?.snapshot?.(() => ({ v: 5, s, cast, who, drafts: { ...drafts, [who]: $('msg').value } }));
hot?.ready ? hot.ready(start) : start(hot?.data);
window.claude?.use?.('sample').then(x => { sample = x; });
window.claude?.use?.('downloads').then(x => { downloads = x; draw(); });
