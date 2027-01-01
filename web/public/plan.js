// One person's view of a plan. The server decides everything; this draws it and sends what they tap or type.
import { busyFromICS, joined } from '/core/calendar.js';
const $ = id => document.getElementById(id), base = location.pathname;
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
const button = (text, fn, cls) => { const b = el('button', text, cls); b.type = 'button'; b.onclick = fn; return b; };
let v = null, off = new Set(), offFor = null, busy = false, idle = 0, timer;

class Refused extends Error { constructor(status, message) { super(message); this.status = status; } }
async function post(what, body = {}) {
  let r; try { r = await fetch(`${base}/${what}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); } catch { throw new Refused(0, "Couldn't connect. Try again."); }
  const b = await r.json().catch(() => ({})); if (!r.ok) throw new Refused(r.status, b.error || 'Something went wrong. Try again.'); return b;
}
const only = id => { for (const x of ['note', 'join', 'plan']) $(x).hidden = x !== id; };
const note = text => { $('noteText').textContent = text; only('note'); };

async function load(force) {
  const r = await fetch(`${base}/state${v && !force ? `?v=${v.version}` : ''}`);
  if (r.status === 204) return false;
  const b = await r.json(); if (!r.ok) { v = null; note(b.error); throw new Refused(r.status, b.error); }
  if (busy && !force || v && b.version < v.version) return false; // asked before their last answer, arrived after it
  if (b.guest) { v = null; drawJoin(b); } else { v = b; draw(); }
  return true;
}
// Checks often while things are happening, less when they're not, and not at all in a hidden tab.
function again() { clearTimeout(timer); if (document.hidden) return; timer = setTimeout(async () => { try { idle = await load() ? 0 : idle + 1; } catch (e) { if (e.status === 404) return; idle++; } again(); }, Math.min(30000, 3000 * 1.25 ** idle)); }
document.onvisibilitychange = () => { if (!document.hidden) { idle = 0; load().catch(() => {}); again(); } };

function drawJoin(b) {
  if (!$('join').hidden && $('name').value) return; // don't redraw under someone typing
  if (b.ended) return note('This plan is over.');
  if (!b.open) return note(`${b.organizer} is still setting this up. This page updates by itself.`);
  $('ask').textContent = `${b.organizer} is planning a ${b.title.toLowerCase()}`;
  $('named').hidden = !b.names.length; $('otherLabel').textContent = b.names.length ? 'Not listed? Add your name' : "What's your name?";
  $('names').replaceChildren(...b.names.map(n => button(n, () => join(n), 'plain'))); only('join');
}
async function join(name) {
  $('joinErr').textContent = '';
  try { await post('join', { name }); $('name').value = ''; await load(true); } catch (e) { $('joinErr').textContent = e.message; if (e.status === 409) load(true).catch(() => {}); }
}
$('other').onsubmit = e => { e.preventDefault(); if ($('name').value.trim()) join($('name').value); };

async function act(what, body) {
  if (busy) return; busy = true; $('err').textContent = ''; $('go').disabled = true;
  let ok = false;
  try { v = await post(what, body); ok = true; } catch (e) { $('err').textContent = e.message; if (e.status === 409 || e.status === 401) { busy = false; await load(true).catch(() => {}); } }
  busy = false; $('go').disabled = false; if (ok) draw(); idle = 0; again(); return ok;
}
const newKey = () => crypto.randomUUID?.() ?? String(Math.random()).slice(2);
let unsent = null; // same key if they retry the same text, so it can't count twice
async function say(text) { if (unsent?.text !== text) unsent = { text, key: newKey() }; const ok = await act('say', unsent); if (ok) unsent = null; return ok; }
$('say').onsubmit = async e => { e.preventDefault(); const t = $('msg').value.trim(); if (!t || busy) return; $('msg').value = ''; if (!await say(t) && !$('msg').value) $('msg').value = t; };

function picker(a) {
  if (offFor !== a.key) { off = new Set(); offFor = a.key; }
  const box = el('div', null, 'pick');
  const paint = focus => {
    const n = a.times.length - off.size;
    box.replaceChildren(...a.times.map((t, i) => { const b = button(t, () => { off.has(i) ? off.delete(i) : off.add(i); paint(i); }); b.setAttribute('aria-pressed', !off.has(i)); return b; }),
      button(!off.size ? 'All good' : n ? `Send ${n} that work${n > 1 ? '' : 's'}` : 'None work', () => act('pick', { ask: a.key, on: a.times.map((_, i) => i).filter(i => !off.has(i)) }), 'go'));
    if (focus != null) box.children[focus].focus();
  };
  paint(); return box;
}
function draw() {
  only('plan'); document.title = `${v.head} · letsMeet`;
  $('head').textContent = v.head; $('line').textContent = v.line;
  $('zone').textContent = Intl.DateTimeFormat().resolvedOptions().timeZone === v.zone ? '' : `Times are in ${v.zone.split('/').at(-1).replaceAll('_', ' ')} time.`;
  $('share').hidden = !(v.organizer && v.open && !v.ended);
  const box = $('chat'), low = box.scrollHeight - box.scrollTop - box.clientHeight < 80, had = box.querySelectorAll('p').length;
  box.querySelectorAll('.pick,.inv').forEach(e => e.remove());
  if (had > v.chat.length) box.replaceChildren();
  v.chat.forEach((m, i) => { // messages already on screen stay put, so screen readers only hear what's new
    const text = i === v.asking?.at ? m.intro || m.text : m.text; let e = box.querySelector(`[data-i="${i}"]`);
    if (!e) { e = el('p', text, m.mine ? 'me' : ''); e.dataset.i = i; box.append(e); } else if (e.textContent !== text) e.textContent = text;
    if (i === v.asking?.at) e.after(picker(v.asking));
    if (v.invite && i === v.invited) { const a = el('a', v.invite === 'add' ? 'Add to calendar' : 'Remove from calendar', 'inv'); a.href = `${base}/invite.ics`; e.after(a); }
  });
  $('chips').replaceChildren(...v.chips.map(c => button(c, () => say(c))));
  if (low || had !== v.chat.length) box.scrollTop = 1e7; // after the buttons, which change how much room is left
  drawMail();
  $('group').hidden = !v.people.length; $('drop').hidden = !v.organizer;
  $('people').replaceChildren(...v.people.map(p => { const li = el('li'); li.append(el('span', p.name + (p.needed ? '' : ' (optional)')), el('span', p.status, 'soft'));
    if (v.organizer && p.opened) { const r = button('Reset', () => { if (r.dataset.sure) act('reset', { person: p.id }); else { r.dataset.sure = 1; r.textContent = `Let someone else be ${p.name}?`; } }, 'small'); r.setAttribute('aria-label', `Reset who is answering as ${p.name}`); li.append(r); } return li; }));
}

$('textMe').onclick = () => { $('textNote').textContent = `If Messages didn't open, text "${v.texts.body}" to ${v.texts.number}.`; };
function drawMail() {
  $('byText').hidden = !v.texts || v.ended; if (v.texts) $('textMe').href = `sms:${v.texts.number}?&body=${encodeURIComponent(v.texts.body)}`; // works on iPhone and Android
  $('mail').hidden = v.email === null; if (v.email === null || document.activeElement === $('email')) return;
  $('email').value = v.email; $('mailStop').hidden = !v.email; $('mailLabel').textContent = v.email ? 'Emails go to' : 'Email me when it needs me';
  $('mailNote').textContent = v.email ? "You can close this page. I'll email you if there's a question or a time is set." : 'Then you can close this page. Nobody else sees your address.';
}
async function setMail(email) { $('email').blur(); try { v = await post('email', { email }); draw(); } catch (e) { $('mailNote').textContent = e.message; } }
$('mail').onsubmit = e => { e.preventDefault(); if ($('email').value.trim()) setMail($('email').value); };
$('mailStop').onclick = () => setMail('');
$('send').onclick = async () => {
  const url = location.origin + base;
  try { if (navigator.share && matchMedia('(pointer: coarse)').matches) await navigator.share({ text: `When can you do ${v.title.toLowerCase()}? Tap what works:`, url }); else { await navigator.clipboard.writeText(url); $('shared').textContent = 'Link copied'; } }
  catch (e) { if (e.name !== 'AbortError') $('shared').textContent = url; }
};
$('ics').onchange = async () => {
  const out = [], bad = []; let skipped = 0;
  for (const f of $('ics').files) try { const r = busyFromICS(await f.text(), ...v.covers); for (const e of r.busy) out.push(e); skipped += r.unread; } catch { bad.push(f.name); }
  $('ics').value = '';
  $('icsNote').textContent = bad.length ? `Couldn't read ${bad.join(', ')}. It needs to be an .ics calendar file.` : '';
  if (out.length || !bad.length) if (await act('calendar', { busy: joined(out).map(e => [e.start, e.end]) })) $('icsNote').textContent += ` Added ${out.length} busy ${out.length === 1 ? 'time' : 'times'} in the next couple of months.${skipped ? ` I can't read monthly or yearly repeats yet, so check those yourself (${skipped} skipped).` : ''}`;
};
$('device').onclick = async () => { try { const { token } = await post('link'), url = `${location.origin}${base}#${token}`; try { await navigator.clipboard.writeText(url); $('moreNote').textContent = 'Copied. Anyone with this link can answer as you, so keep it to yourself.'; } catch { $('moreNote').textContent = url; } } catch (e) { $('moreNote').textContent = e.message; } };
$('drop').onclick = async () => { const b = $('drop'); if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Tap again to delete it for good'; return; } try { await post('delete'); clearTimeout(timer); note('Deleted.'); } catch (e) { $('moreNote').textContent = e.message; } };

const [token, stop] = location.hash.slice(1).split('.');
if (token) { history.replaceState(null, '', base); await post('enter', { token }).catch(() => {}); if (stop === 'stop') await post('email', { email: '' }).catch(() => {}); }
await load().catch(e => { if (!e.status) note("Couldn't connect. Reload to try again."); });
again();
