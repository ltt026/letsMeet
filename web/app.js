// The web version: one shared link per plan. Takes a Request, returns a Response, so it isn't tied to one host.
import { createHash, createHmac, randomBytes, randomInt } from 'node:crypto';
import * as bot from '../core/engine.js';
import * as view from '../core/view.js';
import { spanLine } from '../core/engine.js';
import { buildPrompt, checkReply, KIND, looksLikeKickoff, quick, minutesIn, peopleIn } from '../core/parser.js';
import { joined } from '../core/calendar.js';
import { redact } from '../core/contacts.js';
import { statusAt } from '../core/scheduler.js';
import { toPlan, toReal, validZone } from '../core/zone.js';
import { validEmail } from './mail.js';

const HOUR = 36e5, DAY = 24 * HOUR, KEEP = 30 * DAY, COOKIE = 400 * DAY;
// Per day. Addresses get generous limits because a whole campus can share one.
export const LIMITS = { plansPerAddress: 50, joinsPerAddress: 400, aiPerAddress: 300, textsPerPerson: 120, textsPerPlan: 800, plansAll: 5000, aiAll: 3000, textsAll: 1500, emailsPerInbox: 15, newInboxesPerAddress: 40, emailsAll: 400 };
const WAIT = 45e3, UNOPENED = 3; // how long news waits in case they're looking at the page, and how many emails go to someone who never opens one
const HEADERS = { 'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'", 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff', 'x-robots-tag': 'noindex', 'cache-control': 'no-store' };
const json = (body, status = 200, more = {}) => new Response(JSON.stringify(body), { status, headers: { ...HEADERS, 'content-type': 'application/json', ...more } });
class Stop extends Error { constructor(status, message) { super(message); this.status = status; } }
const newId = n => randomBytes(n).toString('base64url'), hash = t => createHash('sha256').update(t).digest('base64url');
const cleanName = x => typeof x === 'string' ? x.replace(/[^\p{L}\p{M}\p{N}' .-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 30) : '';

export function createApp({ store, ai = null, mail = null, texter = null, zone = 'America/Chicago', publicUrl = 'http://localhost:3000', secret = newId(32), limits = {}, now = Date.now, secure = true }) {
  const max = { ...LIMITS, ...limits }, queues = new Map();
  // One change at a time per plan, so two people answering at once can't overwrite each other.
  const inTurn = (id, job) => { const run = (queues.get(id) ?? Promise.resolve()).then(job, job), end = run.catch(() => {}); queues.set(id, end); end.then(() => queues.get(id) === end && queues.delete(id)); return run; };
  const today = () => Math.floor(now() / DAY), from = ip => createHmac('sha256', secret).update(`${today()} ${ip}`).digest('base64url').slice(0, 16); // addresses are never stored
  const count = (key, most, message) => { if (store.used(today(), key) >= most) throw new Stop(429, message); store.count(today(), key); };

  // When to look at a plan again if nobody says anything: 12 hours, moved out of the night. Gives up after a few so nobody is nagged forever.
  function wake(p) {
    const { s, tz } = p, t = now();
    if (['start', 'cancelled', 'done'].includes(s.phase)) return null;
    const over = s.locked === null ? null : toReal(s.locked + s.length, tz); // a set time always gets closed once it's passed, so the next plan can start
    if ((s.quiet ?? 0) >= 4 || over !== null && !s.move && !s.decisions.length) return over;
    let w = toPlan(t + 12 * HOUR, tz); const h = new Date(w).getUTCHours();
    if (h < 9) w += (9 - h) * HOUR; else if (h >= 21) w += (33 - h) * HOUR;
    // Dinner tonight can't wait 12 hours for a nudge: check in a third of the way there, but not more than hourly.
    const first = s.locked === null && s.options.length ? bot.plan({ ...s, now: toPlan(t, tz) }).start : s.move?.start ?? null, real = first === null ? null : toReal(first, tz);
    if (real !== null && real > t && real < toReal(w, tz) + 2 * HOUR) return Math.max(t + Math.min(1.5 * HOUR, (real - t) / 2), t + (real - t) / 3);
    return Math.min(toReal(w, tz), over ?? Infinity);
  }
  // Plans are deleted 30 days after the last message or the last day they cover, whichever is later.
  const neededUntil = ({ s, tz }) => ['start', 'cancelled'].includes(s.phase) ? now() : Math.max(now(), toReal(s.locked ?? bot.lastDay(s), tz));
  const save = (p, byPerson = true) => { store.save(p.id, p.s, wake(p), byPerson ? neededUntil(p) : null); if (mail) for (const e of store.emails(p.id)) if (e.due === null && news(p, e).length) store.dueAt(now() + WAIT, p.id, e.person);
    if (texter) for (const c of store.chatsIn(p.id)) if (c.due === null && news(p, c).length) store.chatDue(now(), c.tries, c.chat); };
  const news = (p, e) => bot.person(p.s, e.person)?.chat.slice(e.seen).filter(m => m.from === 'bot') ?? []; // nudges don't keep an abandoned plan alive
  const load = id => { const p = store.plan(id); if (!p) throw new Stop(404, "This plan doesn't exist, or it's been deleted."); p.s.now = toPlan(now(), p.tz); return p; };

  // How much of a calendar to ask for: today to the end of the plan, and at least two months, so new dates don't need the file again.
  const covers = ({ s }) => { const today = Math.floor(s.now / DAY) * DAY; return [today, Math.max(today + 60 * DAY, ['start', 'cancelled', 'done'].includes(s.phase) ? 0 : bot.lastDay(s))]; };

  // What one person's screen needs, and nothing about anyone else beyond a name and a status.
  function screen(p, me) {
    const { s } = p, who = bot.person(s, me), claimed = who.organizer ? store.claimed(p.id) : null, [head, line] = view.headline(s);
    const asking = who.asked && !who.guess ? { key: askKey(who), at: who.chat.findLastIndex(m => m.options), times: who.asked.map(x => spanLine(s, x)) } : null;
    const e = mail && store.email(p.id, me); if (e && e.seen !== who.chat.length) store.sawUpTo(who.chat.length, p.id, me); // they're looking at it now, so there's nothing to email
    return { version: p.version, me: who.name, email: mail ? e?.address ?? '' : null, texts: !texter || store.chatOf(p.id, me) ? null : { number: texter.number, body: `Join ${codeFor(p.id, me)}` }, organizer: who.organizer, zone: p.tz, head, line, title: s.title, open: !['start', 'confirm'].includes(s.phase), ended: ['cancelled', 'done'].includes(s.phase), connected: who.connected, covers: covers(p).map(t => toReal(t, p.tz)),
      chat: who.chat.map(m => ({ mine: m.from === 'me', text: m.text, intro: m.intro })), asking, chips: view.chips(s, who),
      invite: s.locked !== null && view.isIn(s, who) ? 'add' : who.holds && (s.dead ?? s.locked) != null ? 'remove' : null, invited: who.chat.findLastIndex(m => m.invite),
      people: s.phase === 'start' ? [] : s.people.filter(q => q.invited).map(q => ({ id: who.organizer ? q.id : undefined, name: q.name, needed: q.required, status: claimed && !q.organizer && !claimed.has(q.id) && s.phase !== 'cancelled' ? "Hasn't opened the link" : view.status(s, q), opened: !q.organizer && claimed?.has(q.id) })) };
  }
  // Ties their next text to this person, so nobody has to type a phone number.
  function codeFor(id, me) {
    let code = store.codeFor(id, me);
    if (!code) { do code = Array.from({ length: 6 }, () => 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[randomInt(31)]).join(''); while (!/\d/.test(code)); // a digit tells it apart from "join sunday"
      store.putCode(code, id, me); }
    return code;
  }
  const askKey = p => `${p.questions}.${p.nudged}.${hash(JSON.stringify(p.asked)).slice(0, 8)}`;

  // Asks Claude if there's an allowance left, and gives up quietly: the rules' answer is always there.
  async function askAI(prompt, ip) {
    if (!ai || store.used(today(), 'ai') >= max.aiAll || store.used(today(), `ai ${from(ip)}`) >= max.aiPerAddress) return null;
    store.count(today(), 'ai'); store.count(today(), `ai ${from(ip)}`); // counted before the call, so failures can't be repeated for free
    try { return await ai(prompt); } catch (e) { console.error('AI failed, using the rules:', e?.message); return null; }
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
    const origin = req.headers.get('origin'); if (origin && (!URL.canParse(origin) || new URL(origin).host !== new URL(req.url).host)) throw new Stop(403, 'Wrong site.');
    if (+req.headers.get('content-length') > most) throw new Stop(413, 'Too long.');
    const text = await req.text(); if (text.length > most) throw new Stop(413, 'Too long.');
    try { const b = JSON.parse(text); if (b && typeof b === 'object') return b; } catch {}
    throw new Stop(400, "Couldn't read that.");
  }

  async function create(name, tz, text, ip) {
    const id = newId(12), here = toPlan(now(), tz), s = bot.newState([{ id: 'g0', name, organizer: true }], bot.nextMonday(here), here);
    Object.assign(s, { links: true, uid: id }); const p = { id, tz, s, version: 1 };
    await hear(p, 'g0', text, null, ip); store.addPlan(id, tz, s, wake(p), neededUntil(p)); return p;
  }
  async function handle(req, ip = '?') {
    const url = new URL(req.url), post = req.method === 'POST';
    if (url.pathname === '/plans' && post) {
      const b = await body(req), name = cleanName(b.name), tz = validZone(b.zone) ? b.zone : 'America/Chicago', text = typeof b.text === 'string' ? b.text.trim() : '';
      if (!/\p{L}/u.test(name)) throw new Stop(400, 'What should the others call you?');
      if (!text) throw new Stop(400, 'What are you planning?');
      count(`plans ${from(ip)}`, max.plansPerAddress, 'Too many new plans from here today. Try again tomorrow.'); count('plans', max.plansAll, 'letsMeet is full for today. Try again tomorrow.');
      const p = await create(name, tz, text, ip);
      return enter(p, 'g0', 201, { id: p.id });
    }
    if (url.pathname === '/texts/in' && post && texter) {
      if (+req.headers.get('content-length') > 60000) throw new Stop(413, 'Too long.');
      const raw = await req.text(); if (!texter.genuine(req.headers, raw, now())) throw new Stop(401, 'Not signed.');
      let msg = null; try { msg = texter.read(JSON.parse(raw)); } catch {}
      if (msg) { const job = textIn(msg).then(() => this_.textOut()).catch(e => console.error('text in', e?.stack)); pending.add(job); job.finally(() => pending.delete(job)); } // answered right away, because they only wait 10 seconds
      return json({ ok: true });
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
        const low = name.toLowerCase(), free = s.people.filter(q => !q.organizer && q.invited && !store.claimed(id).has(q.id)), first = x => x.toLowerCase().split(' ')[0];
        // "Maya" is Maya Chen and the other way round, as long as there's only one of them left to be.
        const near = free.filter(q => first(q.name) === first(low) && q.name.includes(' ') !== name.includes(' ')), known = s.people.find(q => q.name.toLowerCase() === low) ?? (near.length === 1 && s.people.filter(q => first(q.name) === first(low)).length === 1 ? near[0] : undefined);
        if (known && (known.organizer || store.claimed(id).has(known.id))) throw new Stop(409, `Someone's already answering as ${known.name}. If that's you, ask ${bot.boss(s).name} to reset it, or add your last initial.`);
        const person = bot.join(s, known?.name ?? name); if (!person) throw new Stop(409, s.people.length >= bot.MAX_PEOPLE ? 'This plan is full.' : `${bot.boss(s).name} isn't taking answers on this right now.`);
        save(p); return enter(p, person);
      }
      if (what === 'enter') { // a private link from someone's other device
        const t = typeof b.token === 'string' && /^[\w-]{20,60}$/.test(b.token) ? b.token : '', person = t && store.who(hash(t), id); if (!person) throw new Stop(403, "That link doesn't work anymore.");
        store.openedBy(id, person);
        return json({ ok: true }, 200, { 'set-cookie': cookie(id, t) });
      }
      const me = meIn(req, p); if (!me) throw new Stop(401, 'Say who you are first.');
      const who = bot.person(s, me);
      if (what === 'link') { const token = newId(24); store.join(hash(token), id, me); return json({ token }); }
      if (what === 'email') {
        if (!mail) throw new Stop(404, 'Email is off here.');
        const to = typeof b.email === 'string' ? b.email.trim().toLowerCase() : '';
        if (!to) store.dropEmail(id, me);
        else {
          if (!validEmail(to)) throw new Stop(400, "That doesn't look like an email address.");
          if (store.email(id, me)?.address !== to) { count(`inboxes ${from(ip)}`, max.newInboxesPerAddress, 'Too many new emails from here today.'); store.setEmail(id, me, to, who.chat.length); }
        }
        return json(screen(p, me));
      }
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
        s.quiet = 0; bot.setCalendar(s, me, joined(busy));
      } else throw new Stop(404, 'Nothing here.');
      const phone = texter && store.chatOf(id, me); if (phone) store.chatSeen(who.chat.length, phone.chat); // they just saw the answer on the page
      save(p); p.version++; return json(screen(p, me));
    });
  }

  // ---- texting ----
  const HELLO = "Hi, I'm letsMeet. Tell me what you're planning and who with, like \"1 hr dinner this weekend with Maya and Leo\".";
  const line = (chat, text) => texter.send(chat, text).catch(e => console.error('text failed:', e.message));
  const heard = new Set(); // message ids, because the same text can be delivered twice
  // One text at a time per chat: two quick ones from someone new would otherwise start two plans.
  const textIn = msg => inTurn(`chat ${msg.chat}`, () => readText(msg));
  const STOP = /^\s*(stop|stopall|unsubscribe|end|quit)\s*[.!]*\s*$/i;
  async function readText({ chat, from: phone, text, id: msgId }) {
    if (heard.has(msgId)) return; heard.add(msgId); if (heard.size > 5000) heard.delete(heard.values().next().value);
    const day = today(), who = `phone ${from(phone || chat)}`; const stop = STOP.test(text); // always heard, whatever the limits say
    if (!stop && store.used(day, who) >= max.textsPerPerson) return; store.count(day, who);
    const said = /\bjoin\s+([a-z0-9]{6})\b/i.exec(text), code = said?.[1].toUpperCase(), c = store.chat(chat), planned = c?.plan && store.version(c.plan) !== null;
    const found = code && store.useCode(code);
    // "I can join sunday" has the same shape, so only a whole message that can't be anything else is called a bad code.
    if (found || code && said[0].length === text.trim().length && (/\d/.test(code) || !planned)) {
      const c = found; if (!c) return line(chat, "That code has been used or isn't right. Open the link again and tap \"Answer by text\".");
      return inTurn(c.plan, () => { const p = load(c.plan), q = bot.person(p.s, c.person), at = q.asked ? q.chat.findLastIndex(m => m.options) : q.chat.findLastIndex(m => m.from === 'bot');
        // One plan per phone for now. If they were in the middle of another one, say so and hand them its page, or its news would just stop.
        const was = planned && said && store.chat(chat), old = was?.plan && was.plan !== c.plan ? store.plan(was.plan) : null, me = old && bot.person(old.s, was.person);
        if (me && (me.invited || me.organizer) && !['start', 'cancelled', 'done'].includes(old.s.phase)) { const token = newId(24); store.join(hash(token), old.id, me.id); line(chat, `I can only text you about one plan at a time, so from here it's ${bot.boss(p.s).name}'s ${p.s.title.toLowerCase()}. ${me.organizer ? 'Your' : `${bot.boss(old.s).name}'s`} ${old.s.title.toLowerCase()} is still going, and you can follow it here: ${publicUrl}/p/${old.id}#${token}`); }
        store.putChat(chat, c.plan, c.person, at < 0 ? q.chat.length : at, null, now()); // starts from the question they still have to answer
        if (at < 0) line(chat, `You're set, ${q.name}. I'll text you when ${bot.boss(p.s).name}'s ${p.s.title.toLowerCase()} needs you.`);
        save(p, false); });
    }
    if (planned) return inTurn(c.plan, async () => {
      const p = load(c.plan), q = bot.person(p.s, c.person);
      if (!stop && store.used(day, `texts ${p.id}`) >= max.textsPerPlan) return; store.count(day, `texts ${p.id}`);
      const keep = draft => { store.putChat(chat, c.plan, c.person, c.seen, draft, now()); if (c.due !== null) store.chatDue(c.due, c.tries, chat); }; // news they haven't had yet still goes out
      // Once a plan is over, anyone who was in it can start their own.
      if (['cancelled', 'done'].includes(p.s.phase) && !q.stopped && startsPlan(text, q.organizer)) return begin(chat, phone, text, q.name, p.tz);
      if (['cancelled', 'done'].includes(p.s.phase) && !q.stopped && !stop) {
        if (c.draft && now() - c.touched < HOUR) { const r = withWho(c.draft, text); if (r.draft) return begin(chat, phone, r.draft, q.name, p.tz); if (r.drop) keep(null); if (r.more) keep(r.more); return line(chat, r.say); }
        if (isPlan(text, q.organizer)) { keep(text.slice(0, 500)); return line(chat, WHO); }
      }
      if (['cancelled', 'done'].includes(p.s.phase) && !q.stopped && !stop && looksLikeKickoff(text, peopleIn(text))) return line(chat, 'Want to plan something new? Say it like "1 hr dinner saturday with Leo".'); // the engine would take it for a new plan and reuse the old one
      if (q.organizer && !stop && !['start', 'confirm', 'cancelled', 'done'].includes(p.s.phase)) {
        const fresh = c.draft && now() - c.touched < HOUR ? c.draft : null, name = p.s.title.toLowerCase(), bare = text.toLowerCase().replace(/[^a-z' ]/g, '').trim();
        if (c.draft) keep(null);
        if (fresh && /^(new|new one|start new|start the new one|yes|yeah|yep|yes please|drop it|switch|sure|ok|okay)$/.test(bare)) {
          await hear(p, c.person, 'cancel', msgId, `phone ${phone}`); save(p);
          if (peopleIn(fresh).length) return begin(chat, phone, fresh, q.name, p.tz);
          keep(fresh); return line(chat, WHO);
        }
        if (fresh && /^(keep|keep it|no|nah|nope|old|old one|carry on|never ?mind|nvm)$/.test(bare)) return line(chat, `OK, carrying on with the ${name}.`);
        if (isAnother(text, p.s)) { keep(text.slice(0, 500)); return line(chat, `The ${name} is still open, and I can only do one at a time. Reply "new" to cancel it and plan this instead, or "keep" to carry on with the ${name}.`); }
      }
      // A guest with a plan of their own: it would be read as an answer to this one.
      if (!q.organizer && !stop && !['start', 'confirm', 'cancelled', 'done'].includes(p.s.phase) && peopleIn(text).length && isAnother(text, p.s)) return line(chat, `I can only text you about one plan at a time, and ${bot.boss(p.s).name}'s ${p.s.title.toLowerCase()} is still going.${q.asked ? ' I still need your answer on that one.' : ''} You can start yours here: ${publicUrl}`);
      await hear(p, c.person, text, msgId, `phone ${phone}`); save(p);
    });
    // Someone new. The first text is the plan, the second is their name.
    if (stop) return;
    if (c?.draft && !peopleIn(c.draft).length && !looksLikeKickoff(text, peopleIn(text))) {
      const r = withWho(c.draft, text); if (r.draft || r.drop || r.more) store.putChat(chat, null, null, 0, r.draft ?? r.more ?? null, now());
      return line(chat, r.draft ? 'Got it. What name should the others see for you?' : r.say);
    }
    if (!c?.draft && !peopleIn(text).length && (isPlan(text, true) || !TALK.test(text) && KIND.test(text.toLowerCase()) && text.trim().split(/\s+/).length <= 7)) { store.putChat(chat, null, null, 0, text.slice(0, 500), now()); return line(chat, WHO); }
    if (!c?.draft) { if (!peopleIn(text).length) return line(chat, HELLO); store.putChat(chat, null, null, 0, text.slice(0, 500), now()); return line(chat, 'Got it. What name should the others see for you?'); }
    if (looksLikeKickoff(text, peopleIn(text))) { store.putChat(chat, null, null, 0, text.slice(0, 500), now()); return line(chat, 'Got it, I\'ll use that one. What name should the others see for you?'); } // a whole new plan instead of a name
    const [mine, more] = nameAndMore(text), draft = more ? `${c.draft}, ${more.replace(/^((oh|ok|okay|wait|sorry|actually|also|lol|um|uh|and|its|it's|make it)\b[\s,]*)+/i, '')}`.slice(0, 500) : c.draft;
    if (more) store.putChat(chat, null, null, 0, draft, now());
    if (!mine) return line(chat, 'Got that too. And what name should the others see for you?');
    const name = cleanName(mine.replace(/[’‘]/g, "'").replace(/^\s*(hi|hey|oh|lol|ok)?[,!]?\s*(i'?m|my name is|my name'?s|it'?s|call me|just|this is)\s+/i, '').replace(/[,.!\s]+(btw|here|lol|haha|thanks|thx|please|pls)\W*$/i, '')); if (!/\p{L}/u.test(name) || name.split(' ').length > 3) return line(chat, 'Just your first name is fine. What should the others see?');
    return begin(chat, phone, draft, name[0].toUpperCase() + name.slice(1), zone);
  }
  // "2 hr debrief tmrw" is a plan that's only missing who it's with. Guests mostly chat once a plan is over, so they need both a length and a day.
  const WHO = 'Who\'s it with? Just their names is fine, like "Maya and Leo".';
  const isPlan = (text, organizer) => { const t = text.toLowerCase(), long = minutesIn(t) !== null, when = DETAIL.test(text), kind = KIND.test(t); return !TALK.test(text) && !/\b(late|early|ago|omw|on my way)\b/.test(t) && (organizer ? long && (when || kind) || kind && when : long && when); };
  // A different plan, sent while one is still open. "I have lunch tmrw 1-2pm" is when they're busy, and "make it 2 hours" is about this one.
  const isAnother = (text, s) => {
    const t = text.toLowerCase().replace(/’/g, "'"), kind = KIND.exec(t)?.[0], who = peopleIn(text), on = new Set(s.people.map(p => p.name.toLowerCase().split(' ')[0]));
    if (/\b(i|i'm|im|i've|ive|i'll|my|have|got|busy|can't|cant|free|works?|make it|instead|change|move|shorter|longer|remove|add|invite|late)\b|\b(after|before|til|until|around|during) (the |a )?[a-z]*(lunch|dinner|breakfast|brunch|meeting|class|practice|game|coffee)\b|(lunch|dinner) ?time/.test(t)) return false;
    if (!who.length && s.phase === 'organizer' && /^\W*(mon|tue|wed|thu|fri|sat|sun|tomorrow|tmrw|tonight|today)/.test(t)) return false; // "sat after 6 or sun lunch" says when they're free
    const other = who.some(n => !on.has(n.toLowerCase().split(' ')[0]));
    if (kind && s.title.toLowerCase().includes(kind) && !other) return false; // "dinner tmrw at 7" about this dinner
    return who.length ? (!!kind || minutesIn(t) !== null) && (other || DETAIL.test(text)) : isPlan(text, true);
  };
  // The answer to WHO: { draft } with them added, or { say } to ask again, and { drop } if they gave up on it.
  const withWho = (draft, text) => {
    const t = text.trim(), bare = t.toLowerCase().replace(/[^a-z' ]/g, '').trim();
    if (/^(cancel|never ?mind|nvm|forget it|stop|no|nah|nope)( it| that)?$/.test(bare)) return { drop: true, say: "OK, never mind. Text me when you're planning something." };
    const who = /\bwith\b|\bw\//i.test(t) ? t : `with ${t}`, ok = peopleIn(who).length && !quick(t) && !/\b(idk|dunno|nobody|no one|noone|someone|anyone|everyone|not sure|what|who|why|huh|hello|hi|hey)\b/.test(bare);
    if (!ok && !quick(t) && (isMore(t) || /^(mon|tue|wed|thu|fri|sat|sun)[a-z]*[?.!]*$/i.test(t) || KIND.test(bare)) && !/\?\s*$/.test(t)) return { draft: null, more: `${draft}, ${t}`.slice(0, 500), say: `Got that. ${WHO}` }; // more of the plan
    return ok ? { draft: `${draft} ${who}`.slice(0, 500) } : { say: WHO.replace("Who's it with?", 'I need at least one name.') };
  };
  // Asked for their name, people often finish the plan instead: "on friday", or "joyce, after 6". Returns [name, the rest of the plan].
  // Days have to be spelled out or follow a word like "on", because Sunny, Monica and Jun are names.
  const DETAIL = /\b(mon|tues|wednes|thurs|fri|satur|sun)days?\b|\b(today|tonight|tomorrow|tmrw|tmr|weekend|noon)\b|\b(this|next) (week|month|mon|tue|wed|thu|fri|sat|sun)|\b\d{1,2}(:\d\d)? ?(am|pm)\b|\b(at|after|before|from|by) \d|\b\d{1,2}\/\d{1,2}\b|\b(on|this|next) (mon|tues?|wed|thu(rs?)?|fri|sat|sun)\b|\b(jan|feb|mar|apr|may|june?|july?|aug|sept?|oct|nov|dec)[a-z]* \d/i;
  const isMore = t => DETAIL.test(t) || minutesIn(t.toLowerCase()) !== null || /^\s*(with|and|also|plus) \S/i.test(t);
  const nameAndMore = text => {
    if (!isMore(text)) return [text, ''];
    const m = /^\s*([^,.;\n]+?)(?:\s*[,.;\n]\s*|\s+(?=(?:on|at|after|before|from|for|this|next|by|tomorrow|tonight|today)\b))(.+)$/is.exec(text);
    return m && !isMore(m[1]) && isMore(m[2]) && !/^(ok|okay|oh|wait|sorry|actually|also|and|it'?s|its|make it|maybe|sometime|free|only|just|on|at|for)$/i.test(m[1].trim()) ? [m[1], m[2]] : ['', text.trim()];
  };
  // After a plan is over: is this the next one, or talk about the last one? Asking for something settles it. Otherwise only the part that
  // names people can rule it out, so "that was fun, 1 hr lunch saturday with Maya" is a plan. When in doubt it's a plan, because the sender
  // checks it before anyone else hears. Guests need a little more, since most of what they say afterwards is just chat.
  const ASKS = /\b(can|could|shall|should) (we|you|u|i)\b|\blet'?s\b|\b(have|need|want|like) to\b|\bset (it |this )?up\b|\bplan(ning)? (a|an|to)\b/i;
  const TALK = /\b(had|was|were|went|loved|enjoyed|(thanks|thank you|thx|ty) for|can'?t wait|see (you|u|ya)|yesterday|last (night|time|week))\b|\bnow\W*$/i;
  const AHEAD = /\b(mon|tue|wed|thu|fri|sat|sun)[a-z]*\b|\b(today|tonight|tomorrow|tmrw|tmr|weekend|next|this (week|month)|noon|(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* \d)\b|\b\d{1,2}(:\d\d)? ?(am|pm)\b|\b(at|after|before) \d|\b\d{1,2}\/\d{1,2}\b/i;
  const startsPlan = (text, organizer) => {
    const who = peopleIn(text), part = text.split(/[,;!?\n]|\.(?!\d)/).find(x => peopleIn(x).length) ?? text;
    if (!who.length || TALK.test(part) && !ASKS.test(part)) return false;
    const ahead = AHEAD.test(text), kind = looksLikeKickoff(text, who); // kind: it has a length, or a word like "dinner"
    return ASKS.test(text) || minutesIn(text.toLowerCase()) !== null || (organizer ? ahead || kind : ahead && (kind || /\d ?(am|pm)\b|\bat \d/i.test(text)));
  };
  async function begin(chat, phone, text, name, tz) {
    const day = today(); if (store.used(day, `plans ${from(phone)}`) >= 10 || store.used(day, 'plans') >= max.plansAll) return line(chat, "That's a lot of plans for one day. Try again tomorrow.");
    store.count(day, `plans ${from(phone)}`); store.count(day, 'plans');
    const old = store.chat(chat)?.plan, was = old && store.plan(old); if (was?.s.alone) { was.s.alone = null; save(was, false); } // they've moved on, so it can't come back
    const p = await create(name, tz, text, `phone ${phone}`); store.putChat(chat, p.id, 'g0', 0, null, now()); save(p);
  }
  async function writeText(c) {
    if (c.due === null || c.due > now()) return; // already sent, or waiting to try again
    const p = c.plan && store.plan(c.plan), q = p && bot.person(p.s, c.person), msgs = p && q ? news(p, c) : [], day = today();
    if (!msgs.length) return store.chatDue(null, 0, c.chat);
    if (store.used(day, 'texts') >= max.textsAll) return store.chatDue(now() + HOUR, c.tries, c.chat);
    const { s } = p, link = () => { const token = newId(24); store.join(hash(token), p.id, q.id); return `${publicUrl}/p/${p.id}#${token}`; }, out = msgs.map(m => m.text.replace(/\b[Ii]t'll show up here\b/g, "I'll text you").replace("I'll show you here", "I'll text you")); // they're not on the page
    const once = hash(`${c.chat} ${c.touched} ${p.id} ${q.id} ${c.seen} ${q.chat.length}`); // the same on a retry, new for anything else
    if (msgs.some(m => m.invite) && view.isIn(s, q)) out.push(`Add it to your calendar: ${link()}`);
    if (q.organizer && !c.shared && !['start', 'confirm', 'organizer', 'cancelled', 'done'].includes(s.phase)) { out.push(`Send this to the group chat, and I'll text them from there: ${publicUrl}/p/${p.id}`); store.chatShared(c.chat); }
    store.chatSeen(q.chat.length, c.chat); store.count(day, 'texts'); // marked first, so a crash can't send it twice
    try { await texter.send(c.chat, out.join('\n\n'), once); } catch (e) { console.error('text failed:', e.message); if (c.tries < 3 && !(e.status >= 400 && e.status < 500 && ![408, 429].includes(e.status))) store.chatRetry(c.seen, now() + 3e4 * 4 ** c.tries, c.tries + 1, c.shared, c.chat, p.id, q.id); else if (!c.shared) store.chatUnshared(c.chat, p.id, q.id); } // if the group link didn't get out, it goes with the next text
  }

  // One email per person with everything they missed. Runs often; WAIT keeps a burst of news to one email.
  const esc = t => t.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const failed = new Map(); // tries in a row that didn't go out, by plan and person
  async function writeTo(e) {
    e = store.email(e.plan, e.person); if (!e || e.due === null || e.due > now()) return; // they may have looked, or stopped these, while others were being sent
    const p = store.plan(e.plan), who = p && bot.person(p.s, e.person), msgs = p ? news(p, e) : [];
    if (!who || !msgs.length) return store.dueAt(null, e.plan, e.person);
    const inbox = `inbox ${createHmac('sha256', secret).update(e.address).digest('base64url').slice(0, 16)}`, day = today();
    if (e.sent >= UNOPENED && !e.opened) return store.dueAt(null, e.plan, e.person); // maybe it isn't their address
    if (store.used(day, 'emails') >= max.emailsAll || store.used(day, inbox) >= max.emailsPerInbox) return store.dueAt(now() + HOUR, e.plan, e.person);
    const { s } = p, token = newId(24), link = `${publicUrl}/p/${p.id}#${token}`, what = s.title.toLowerCase(), needed = !!who.asked || who.organizer && (s.decisions.length > 0 || s.phase === 'confirm') || s.move?.ids.includes(who.id), set = s.locked !== null;
    // Someone who has never opened one only gets the bot's own words, never another person's.
    const lines = msgs.slice(-3).map(m => e.opened || !/^From .+: "/.test(m.text) ? m.text : 'You have a new message about this plan.'), button = needed ? 'Answer' : 'Open the plan', foot = `Sent by letsMeet about ${bot.boss(s).name}'s ${what}. Replies to this email aren't read yet.`;
    const subject = set && !needed ? `${s.title}: ${bot.timeText(s, s.locked)}` : s.phase === 'cancelled' ? `${s.title} is cancelled` : needed ? `${who.organizer ? 'Your' : `${bot.boss(s).name}'s`} ${what} needs your answer` : `News about ${who.organizer ? 'your' : `${bot.boss(s).name}'s`} ${what}`;
    const text = `${lines.join('\n\n')}\n\n${button}: ${link}\n\n${foot}\nStop these emails: ${link}.stop\n`;
    const html = `<div style="font:16px/1.5 system-ui,sans-serif;max-width:480px;color:#15130a">${lines.map(l => `<p style="margin:0 0 14px">${esc(l).replace(/\n/g, '<br>')}</p>`).join('')}<p style="margin:22px 0"><a href="${link}" style="background:#1c4fe0;color:#fff;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:22px;display:inline-block">${button}</a></p><p style="font-size:13px;color:#5b4a06">${esc(foot)} <a href="${link}.stop" style="color:#5b4a06">Stop these emails</a></p></div>`;
    const ics = msgs.some(m => m.invite) && (s.locked ?? s.dead) != null ? bot.invite(s, who, t => toReal(t, p.tz)) : null;
    store.join(hash(token), p.id, who.id); store.sentTo(who.chat.length, e.plan, e.person); store.count(day, 'emails'); store.count(day, inbox); // counted first, so a crash can't send it twice
    const id = `${e.plan} ${e.person}`;
    try { await mail({ to: e.address, subject, text, html, ics }); failed.delete(id); }
    catch (x) { console.error('email failed:', x.message); const n = (failed.get(id) ?? 0) + 1; if (n < 3) { failed.set(id, n); store.unsent(e.seen, now() + 5 * 6e4, e.plan, e.person, e.address); } else failed.delete(id); }
  }

  const some = async (jobs, width, job) => { const left = [...jobs]; await Promise.all(Array.from({ length: Math.min(width, left.length) }, async () => { while (left.length) await job(left.shift()); })); };
  const pending = new Set(), this_ = {
    settled: () => Promise.all(pending),
    // A few at a time, so one slow answer doesn't hold up every other plan. Within a plan they still go one by one.
    async textOut() { if (texter) await some(store.dueChats(now()), 10, c => inTurn(c.plan ?? c.chat, async () => { const still = store.chat(c.chat); if (still) await writeText(still); }).catch(x => console.error('text', x?.stack))); },
    async mailOut() { if (mail) await some(store.dueEmails(now()), 5, e => inTurn(e.plan, () => writeTo(e)).catch(x => console.error('mail', x?.stack))); },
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
  return this_;
}
