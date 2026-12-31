// The web version: one shared link per plan. Takes a Request, returns a Response, so it isn't tied to one host.
import { createHash, createHmac, randomBytes } from 'node:crypto';
import * as bot from '../core/engine.js';
import * as view from '../core/view.js';
import { spanLine } from '../core/engine.js';
import { buildPrompt, checkReply } from '../core/parser.js';
import { redact } from '../core/contacts.js';
import { statusAt } from '../core/scheduler.js';
import { toPlan, toReal, validZone } from '../core/zone.js';

const HOUR = 36e5, DAY = 24 * HOUR, KEEP = 30 * DAY, COOKIE = 400 * DAY;
// Per day. Addresses get generous limits because a whole campus can share one.
export const LIMITS = { plansPerAddress: 50, joinsPerAddress: 400, aiPerAddress: 300, textsPerPerson: 120, textsPerPlan: 800, plansAll: 5000, aiAll: 3000 };
const HEADERS = { 'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'", 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff', 'x-robots-tag': 'noindex', 'cache-control': 'no-store' };
const json = (body, status = 200, more = {}) => new Response(JSON.stringify(body), { status, headers: { ...HEADERS, 'content-type': 'application/json', ...more } });
class Stop extends Error { constructor(status, message) { super(message); this.status = status; } }
const newId = n => randomBytes(n).toString('base64url'), hash = t => createHash('sha256').update(t).digest('base64url');
const cleanName = x => typeof x === 'string' ? x.replace(/[^\p{L}\p{M}\p{N}' .-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 30) : '';

export function createApp({ store, ai = null, secret = newId(32), limits = {}, now = Date.now, secure = true }) {
  const max = { ...LIMITS, ...limits }, queues = new Map();
  // One change at a time per plan, so two people answering at once can't overwrite each other.
  const inTurn = (id, job) => { const run = (queues.get(id) ?? Promise.resolve()).then(job, job), end = run.catch(() => {}); queues.set(id, end); end.then(() => queues.get(id) === end && queues.delete(id)); return run; };
  const today = () => Math.floor(now() / DAY), from = ip => createHmac('sha256', secret).update(`${today()} ${ip}`).digest('base64url').slice(0, 16); // addresses are never stored
  const count = (key, most, message) => { if (store.used(today(), key) >= most) throw new Stop(429, message); store.count(today(), key); };

  // When to look at a plan again if nobody says anything: 12 hours, moved out of the night. Gives up after a few so nobody is nagged forever.
  function wake(p) {
    const { s, tz } = p, t = now();
    if (['start', 'cancelled', 'done'].includes(s.phase) || (s.quiet ?? 0) >= 4) return null;
    if (s.locked !== null && !s.move && !s.decisions.length) return toReal(s.locked + s.length, tz);
    let w = toPlan(t + 12 * HOUR, tz); const h = new Date(w).getUTCHours();
    if (h < 9) w += (9 - h) * HOUR; else if (h >= 21) w += (33 - h) * HOUR;
    return toReal(w, tz);
  }
  // Plans are deleted 30 days after the last message or the last day they cover, whichever is later.
  const neededUntil = ({ s, tz }) => ['start', 'cancelled'].includes(s.phase) ? now() : Math.max(now(), toReal(s.locked ?? bot.lastDay(s), tz));
  const save = (p, byPerson = true) => store.save(p.id, p.s, wake(p), byPerson ? neededUntil(p) : null); // nudges don't keep an abandoned plan alive
  const load = id => { const p = store.plan(id); if (!p) throw new Stop(404, "This plan doesn't exist, or it's been deleted."); p.s.now = toPlan(now(), p.tz); return p; };

  // How much of a calendar to ask for: today to the end of the plan, and at least two months, so new dates don't need the file again.
  const covers = ({ s }) => { const today = Math.floor(s.now / DAY) * DAY; return [today, Math.max(today + 60 * DAY, ['start', 'cancelled', 'done'].includes(s.phase) ? 0 : bot.lastDay(s))]; };

  // What one person's screen needs, and nothing about anyone else beyond a name and a status.
  function screen(p, me) {
    const { s } = p, who = bot.person(s, me), claimed = who.organizer ? store.claimed(p.id) : null, [head, line] = view.headline(s);
    const asking = who.asked && !who.guess ? { key: askKey(who), at: who.chat.findLastIndex(m => m.options), times: who.asked.map(x => spanLine(s, x)) } : null;
    return { version: p.version, me: who.name, organizer: who.organizer, zone: p.tz, head, line, title: s.title, open: !['start', 'confirm'].includes(s.phase), ended: ['cancelled', 'done'].includes(s.phase), connected: who.connected, covers: covers(p).map(t => toReal(t, p.tz)),
      chat: who.chat.map(m => ({ mine: m.from === 'me', text: m.text, intro: m.intro })), asking, chips: view.chips(s, who),
      invite: s.locked !== null && view.isIn(s, who) ? 'add' : who.holds && (s.dead ?? s.locked) != null ? 'remove' : null, invited: who.chat.findLastIndex(m => m.invite),
      people: s.phase === 'start' ? [] : s.people.filter(q => q.invited).map(q => ({ id: who.organizer ? q.id : undefined, name: q.name, needed: q.required, status: claimed && !q.organizer && !claimed.has(q.id) && s.phase !== 'cancelled' ? "Hasn't opened the link" : view.status(s, q), opened: !q.organizer && claimed?.has(q.id) })) };
  }
  const askKey = p => `${p.questions}.${p.nudged}.${hash(JSON.stringify(p.asked)).slice(0, 8)}`;

  // Asks Claude if there's an allowance left, and gives up quietly: the rules' answer is always there.
  async function askAI(prompt, ip) {
    if (!ai || store.used(today(), 'ai') >= max.aiAll || store.used(today(), `ai ${from(ip)}`) >= max.aiPerAddress) return null;
    store.count(today(), 'ai'); store.count(today(), `ai ${from(ip)}`); // counted before the call, so failures can't be repeated for free
    try { return await ai(prompt); } catch { return null; }
  }
  async function hear(p, me, text, msgId, ip) {
    const { s } = p, who = bot.person(s, me); bot.clock(s, now()); s.quiet = 0;
    const next = bot.route(s, me, text, msgId);
    if (next === 'plan') {
      const { rules, ai: may, prompt, check } = bot.readPlan(s, text); let plan = rules;
      if (may && ai) { bot.usedPlanAI(s); const raw = await askAI(prompt, ip); if (raw) try { plan = check(raw); } catch {} }
      bot.startPlan(s, plan);
    } else if (next === 'read') {
      let { reply, ai: may } = bot.understand(s, who, text);
      if (may && ai) { const prompt = buildPrompt(redact(text), { ...bot.context(s, who), history: who.chat.slice(-7, -1).map(m => ({ ...m, text: redact(m.text) })) }); bot.usedAI(s, who); const raw = await askAI(prompt, ip); if (raw) try { reply = checkReply(raw, bot.frame(s)); } catch {} }
      bot.reply(s, me, reply);
    }
  }

  const cookie = (id, token) => `lm=${token}; Path=/p/${id}; HttpOnly; SameSite=Lax; Max-Age=${COOKIE / 1000}${secure ? '; Secure' : ''}`;
  const tokenOf = req => /(?:^|; ?)lm=([\w-]{20,60})/.exec(req.headers.get('cookie') ?? '')?.[1];
  const meIn = (req, p) => { const t = tokenOf(req), me = t && store.who(hash(t), p.id); return me && bot.person(p.s, me) ? me : null; };
  const enter = (p, person, status = 200, more = {}) => { const token = newId(24); store.join(hash(token), p.id, person); return json({ ok: true, ...more }, status, { 'set-cookie': cookie(p.id, token) }); };
  async function body(req, most = 4000) {
    if (!/^application\/json\b/.test(req.headers.get('content-type') ?? '')) throw new Stop(415, 'Send JSON.');
    const origin = req.headers.get('origin'); if (origin && new URL(origin).host !== new URL(req.url).host) throw new Stop(403, 'Wrong site.');
    if (+req.headers.get('content-length') > most) throw new Stop(413, 'Too long.');
    const text = await req.text(); if (text.length > most) throw new Stop(413, 'Too long.');
    try { const b = JSON.parse(text); if (b && typeof b === 'object') return b; } catch {}
    throw new Stop(400, "Couldn't read that.");
  }

  async function handle(req, ip = '?') {
    const url = new URL(req.url), post = req.method === 'POST';
    if (url.pathname === '/plans' && post) {
      const b = await body(req), name = cleanName(b.name), tz = validZone(b.zone) ? b.zone : 'America/Chicago', text = typeof b.text === 'string' ? b.text.trim() : '';
      if (!/\p{L}/u.test(name)) throw new Stop(400, 'What should the others call you?');
      if (!text) throw new Stop(400, 'What are you planning?');
      count(`plans ${from(ip)}`, max.plansPerAddress, 'Too many new plans from here today. Try again tomorrow.'); count('plans', max.plansAll, 'letsMeet is full for today. Try again tomorrow.');
      const id = newId(12), here = toPlan(now(), tz), s = bot.newState([{ id: 'g0', name, organizer: true }], bot.nextMonday(here), here);
      Object.assign(s, { links: true, uid: id }); const p = { id, tz, s, version: 1 };
      await hear(p, 'g0', text, null, ip); store.addPlan(id, tz, s, wake(p), neededUntil(p));
      return enter(p, 'g0', 201, { id });
    }
    const m = /^\/p\/([\w-]{16})(?:\/(\w+(?:\.ics)?))?$/.exec(url.pathname); if (!m) throw new Stop(404, 'Nothing here.');
    const [, id, what] = m;
    if (what === 'state' && !post) {
      const have = url.searchParams.get('v');
      if (have && String(store.version(id)) === have && tokenOf(req) && store.who(hash(tokenOf(req)), id)) return new Response(null, { status: 204, headers: HEADERS }); // nothing new: skips loading the plan
      const p = load(id), me = meIn(req, p); if (me) return json(screen(p, me));
      const taken = store.claimed(id), open = !['start', 'confirm', 'cancelled', 'done'].includes(p.s.phase);
      return json({ guest: true, organizer: bot.boss(p.s).name, title: open ? p.s.title : null, open, ended: ['cancelled', 'done'].includes(p.s.phase), names: open ? p.s.people.filter(q => !q.organizer && q.invited && !taken.has(q.id)).map(q => q.name) : [] });
    }
    if (what === 'invite.ics' && !post) {
      const p = load(id), me = meIn(req, p), who = me && bot.person(p.s, me); if (!who || (p.s.locked ?? p.s.dead) == null) throw new Stop(404, 'No time set yet.');
      return new Response(bot.invite(p.s, who, t => toReal(t, p.tz)), { headers: { ...HEADERS, 'content-type': 'text/calendar; charset=utf-8', 'content-disposition': 'inline; filename="letsmeet.ics"' } });
    }
    if (!post) throw new Stop(404, 'Nothing here.');
    const b = await body(req, what === 'calendar' ? 90000 : 4000);
    return inTurn(id, async () => {
      const p = load(id), { s } = p;
      if (what === 'join') {
        count(`joins ${from(ip)}`, max.joinsPerAddress, 'Too many people joining from here today.');
        const name = cleanName(b.name); if (!/\p{L}/u.test(name)) throw new Stop(400, "What's your name?");
        const known = s.people.find(q => q.name.toLowerCase() === name.toLowerCase());
        if (known && (known.organizer || store.claimed(id).has(known.id))) throw new Stop(409, `Someone's already answering as ${known.name}. If that's you, ask ${bot.boss(s).name} to reset it, or add your last initial.`);
        const person = bot.join(s, name); if (!person) throw new Stop(409, s.people.length >= bot.MAX_PEOPLE ? 'This plan is full.' : `${bot.boss(s).name} isn't taking answers on this right now.`);
        save(p); return enter(p, person);
      }
      if (what === 'enter') { // a private link from someone's other device
        const t = typeof b.token === 'string' && /^[\w-]{20,60}$/.test(b.token) ? b.token : '', person = t && store.who(hash(t), id); if (!person) throw new Stop(403, "That link doesn't work anymore.");
        return json({ ok: true }, 200, { 'set-cookie': cookie(id, t) });
      }
      const me = meIn(req, p); if (!me) throw new Stop(401, 'Say who you are first.');
      const who = bot.person(s, me);
      if (what === 'link') { const token = newId(24); store.join(hash(token), id, me); return json({ token }); }
      if (what === 'reset') {
        const q = who.organizer && bot.person(s, b.person); if (!q || q.organizer) throw new Stop(403, 'Only the organizer can do that.');
        store.release(id, q.id); save(p); p.version++; return json(screen(p, me));
      }
      if (what === 'delete') { if (!who.organizer) throw new Stop(403, 'Only the organizer can do that.'); store.drop(id); return json({ ok: true }, 200, { 'set-cookie': `lm=; Path=/p/${id}; Max-Age=0` }); }
      count(`texts ${id} ${me}`, max.textsPerPerson, "That's a lot of messages for one day. Try again tomorrow."); count(`texts ${id}`, max.textsPerPlan, 'This plan has had a lot of messages today. Try again tomorrow.');
      if (what === 'say') {
        const text = typeof b.text === 'string' ? b.text.trim().slice(0, 500) : ''; if (!text) throw new Stop(400, 'Type something first.');
        await hear(p, me, text, typeof b.key === 'string' ? `${me} ${b.key.slice(0, 40)}` : null, ip);
      } else if (what === 'pick') {
        if (!who.asked || who.guess || b.ask !== askKey(who)) throw new Stop(409, 'The times changed while you were looking. Here are the new ones.');
        const r = view.picked(s, who, Array.isArray(b.on) ? b.on : []); s.quiet = 0; bot.addMine(s, me, r.text); bot.reply(s, me, r.reply);
      } else if (what === 'calendar') {
        const [lo, hi] = covers(p);
        const busy = (Array.isArray(b.busy) ? b.busy : []).slice(0, 2000).filter(e => Number.isFinite(e?.[0]) && Number.isFinite(e?.[1]) && Math.abs(e[0]) < 8e15 && Math.abs(e[1]) < 8e15).map(e => ({ start: Math.max(lo, toPlan(e[0], p.tz)), end: Math.min(hi, toPlan(e[1], p.tz)) })).filter(e => e.end > e.start);
        busy.sort((a, b) => a.start - b.start); const joined = []; for (const e of busy) if (joined.length && e.start <= joined.at(-1).end) joined.at(-1).end = Math.max(joined.at(-1).end, e.end); else joined.push(e);
        s.quiet = 0; bot.setCalendar(s, me, joined);
      } else throw new Stop(404, 'Nothing here.');
      save(p); p.version++; return json(screen(p, me));
    });
  }

  return {
    async fetch(req, ip) {
      try { return await handle(req, ip); }
      catch (e) { if (e instanceof Stop) return json({ error: e.message }, e.status); console.error('failed', e?.stack ?? e); return json({ error: 'Something broke on our side. Try again.' }, 500); }
    },
    // Run every minute or so: nudges, meetings that have passed, and deleting old plans.
    async sweep() {
      for (const id of store.due(now())) await inTurn(id, () => { const p = store.plan(id); if (!p || p.wake === null || p.wake > now()) return; p.s.quiet = (p.s.quiet ?? 0) + 1; bot.tick(p.s, toPlan(now(), p.tz)); save(p, false); }).catch(e => console.error('sweep', id, e?.stack));
      store.clean(now() - KEEP, today() - 2);
    },
  };
}
