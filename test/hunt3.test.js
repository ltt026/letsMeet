// Bugs found on 1 January 2027, before the first test with real phones.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../web/app.js';
import { makeAI } from '../web/ai.js';
import { compose } from '../web/mail.js';
import { openStore } from '../web/store.js';
import { makeTexter } from '../web/text.js';
import { joined } from '../core/calendar.js';
import * as bot from '../core/engine.js';
process.env.TZ = 'UTC';
const HOUR = 36e5, PLAN = '1 hr dinner tomorrow after 6 with Maya and Leo';
function world(more = {}) {
  const w = { t: Date.UTC(2026, 11, 30, 18), out: [], keys: [], fail: false, n: 0, store: openStore() };
  const texter = { number: '+1', genuine: () => true, read: e => e, send: async (chat, text, key) => { w.keys.push(key); if (w.fail) throw Object.assign(new Error('down'), { status: 503 }); await w.slow?.(chat); w.out.push({ chat, text }); } };
  w.app = createApp({ store: w.store, texter, now: () => w.t, publicUrl: 'https://l.t', ...more });
  w.send = (who, text) => w.app.fetch(new Request('https://l.t/texts/in', { method: 'POST', body: JSON.stringify({ chat: who, from: who, text, id: 'm' + ++w.n }) }));
  w.text = async (who, text) => { const k = w.out.length; await w.send(who, text); await w.app.settled(); return w.out.slice(k).filter(m => m.chat === who).map(m => m.text).join('\n'); };
  w.call = async (path, body, cookie = '', more = {}) => { const r = await w.app.fetch(new Request('https://l.t' + path, body ? { method: 'POST', headers: { 'content-type': 'application/json', cookie, ...more }, body: JSON.stringify(body) } : { headers: { cookie } })); return { status: r.status, cookie: r.headers.get('set-cookie')?.split(';')[0], b: await r.json().catch(() => null) }; };
  w.begin = async (plan = PLAN) => { for (const t of [plan, 'alex', 'looks right', 'yes']) await w.text('alex', t); w.id = w.store.chat('alex').plan; };
  w.join = async name => { const j = await w.call(`/p/${w.id}/join`, { name }), v = await w.call(`/p/${w.id}/state`, null, j.cookie); await w.text(name.toLowerCase(), v.b.texts.body); return j.cookie; };
  w.locked = async plan => { await w.begin(plan); for (const n of ['Maya', 'Leo']) { await w.join(n); await w.text(n.toLowerCase(), 'yes'); } assert.equal(w.state().phase, 'locked'); };
  w.state = () => w.store.plan(w.id).s;
  w.pass = async hours => { for (let i = 0; i < hours; i++) { w.t += HOUR; await w.app.sweep(); } };
  return w;
}

describe('What the real services expect', () => {
  test('Linq gets the text inside "message", with the same key on a retry', async () => {
    let sent; const t = makeTexter({ key: 'k', number: '+1', secret: 'whsec_eA==', fetch: async (url, o) => { sent = { url, ...o }; return Response.json({}); } });
    await t.send('c1', 'hi', 'once'); assert.deepEqual(JSON.parse(sent.body), { message: { parts: [{ type: 'text', value: 'hi' }] } }); assert.equal(sent.headers['idempotency-key'], 'once'); assert.match(sent.url, /\/v3\/chats\/c1\/messages$/);
    const w = world(); await w.begin(); w.fail = true; w.keys = []; await w.text('alex', 'whos coming'); w.fail = false; w.t += 60e3; await w.app.textOut(); assert.equal(w.keys.length, 2); assert.equal(w.keys[0], w.keys[1]);
    await w.text('alex', 'whos coming'); assert.notEqual(w.keys[2], w.keys[1]);
  });
  test('Claude gets room to think, and a cut-off answer is an error, not half an answer', async () => {
    let sent, out = { stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: '{"intent":"no"}' }] }; const ai = makeAI({ key: 'k', fetch: async (u, o) => { sent = JSON.parse(o.body); return Response.json(out); } });
    assert.deepEqual(await ai('hi'), { intent: 'no' }); assert.ok(sent.max_tokens >= 2000); assert.equal(sent.output_config.effort, 'low');
    out = { stop_reason: 'max_tokens', content: [] }; await assert.rejects(ai('hi'), /max_tokens/); out = { stop_reason: 'end_turn', content: [{ type: 'text', text: 'call 713-555-0100' }] }; await assert.rejects(ai('hi'), e => !/713/.test(e.message));
  });
  test('an accented subject arrives whole, in pieces mail servers accept', () => {
    const subject = "José's très long project meeting needs your answer 🎉"; const raw = compose({ from: 'a@b.c', to: 'd@e.f', subject, text: 'x', html: 'y' }).match(/^Subject: ((?:.*\r\n )*.*)\r\n/m)[1];
    assert.equal(raw.split('\r\n ').map(x => { assert.ok(x.length <= 75); return Buffer.from(/^=\?UTF-8\?B\?(.*)\?=$/.exec(x)[1], 'base64').toString(); }).join(''), subject);
  });
});
describe('By text', () => {
  test('"I can join sunday" is an answer, not a code', async () => { const w = world(); await w.begin('1 hr dinner jan 1-4 with Maya and Leo'); await w.join('Maya'); for (const t of ['i can join sunday', 'join sunday']) assert.doesNotMatch(await w.text('maya', t), /code/, t); assert.match(await w.text('zed', 'Join ABC234'), /code/); });
  test('the group link survives a failed send', async () => { const w = world(); for (const t of [PLAN, 'alex', 'looks right']) await w.text('alex', t); w.fail = true; await w.text('alex', 'yes'); w.fail = false; w.t += 60e3; await w.app.textOut(); assert.equal(w.out.filter(m => /Send this to the group chat/.test(m.text)).length, 1); });
  test('two quick texts from someone new make one plan', async () => { const w = world({ ai: async () => { await new Promise(r => setTimeout(r, 10)); throw new Error('down'); } }); await w.text('alex', PLAN); await Promise.all([w.send('alex', 'Alex'), w.send('alex', 'hello?')]); await w.app.settled(); assert.equal(w.store.due(9e15).length, 1); });
  test('a plan ends even if a question was never answered, and the next one can start', async () => {
    const w = world(); await w.locked('1 hr dinner jan 20-22 after 6 with Maya and Leo'); await w.text('maya', "can't make it anymore"); assert.equal(w.state().decisions.length, 1); await w.pass(24 * 23); assert.equal(w.state().phase, 'done');
    assert.match(await w.text('alex', '1 hr lunch friday with Leo'), /Here's the plan/);
  });
  test('after a plan, a guest can start their own, and talking about the last one starts nothing', async () => {
    const w = world(); await w.locked(); await w.pass(48); assert.equal(w.state().phase, 'done'); assert.doesNotMatch(await w.text('alex', 'had so much fun with Maya last night'), /Here's the plan/); assert.doesNotMatch(await w.text('leo', 'going home with Maya'), /Here's the plan/);
    assert.match(await w.text('maya', '1 hr lunch saturday with Priya'), /Here's the plan:[\s\S]*Need: Priya/); assert.match(await w.text('alex', 'movie saturday with Leo'), /Here's the plan/);
  });
  test('the next plan and talk about the last one are told apart, for organizers and guests', async () => {
    const w = world(); await w.locked(); await w.pass(48); const old = w.id, back = w.store.chat('alex'), guest = w.store.chat('maya');
    const reset = () => { w.t += 24 * HOUR; w.store.putChat('alex', old, 'g0', 999, null, w.t); w.store.chatShared('alex'); w.store.putChat('maya', old, guest.person, 999, null, w.t); }; assert.equal(back.plan, old);
    for (const who of ['alex', 'maya']) {
      for (const t of ['dinner with Leo was so fun', 'thanks for dinner with Leo and Sam!', 'had a great dinner with Leo last night', 'loved dinner with Leo', 'going to dinner with Leo now', 'so good to catch up with Leo', 'dinner saturday with Leo was great', 'that was the best 2 hr dinner with Leo', 'see you tomorrow with Leo', ...(who === 'maya' ? ['photos with Leo from saturday', 'going home with Leo'] : [])]) { reset(); assert.doesNotMatch(await w.text(who, t), /Here's the plan/, `${who}: ${t}`); assert.equal(w.store.chat(who).plan, old, t); assert.equal(w.store.plan(old).s.phase, 'done', t); }
      for (const t of ['Thanks! 1 hr lunch saturday with Priya', 'That was fun, 1 hr lunch saturday with Leo', '1 hr lunch saturday with Leo, same place we went last time', 'lunch with Leo, tomorrow at noon', 'can we have dinner with Leo saturday at 7', "let's have lunch with Priya friday", 'having 1 hr dinner with Leo on saturday, can you set it up', 'I have to meet with Priya for an hour tomorrow', 'last minute dinner tonight with Leo', 'thanks 1 hr lunch saturday with Priya', 'going bowling with Leo saturday at 8pm', ...(who === 'alex' ? ['movie saturday with Leo', 'lunch with Priya'] : [])]) { reset(); assert.match(await w.text(who, t), /Here's the plan/, `${who}: ${t}`); assert.notEqual(w.store.chat(who).plan, old, t); assert.equal(w.store.chat(who).shared, 0, t); }
    }
  });
  test('the group link still gets out after every try failed', async () => { const w = world(); for (const t of [PLAN, 'alex', 'looks right']) await w.text('alex', t); w.fail = true; await w.text('alex', 'yes'); for (let i = 0; i < 6; i++) { w.t += HOUR; await w.app.textOut(); } w.fail = false; assert.match(await w.text('alex', 'whos coming'), /Send this to the group chat/); });
  test('a text that fails after they moved to another plan leaves the new one alone', async () => {
    const w = world(); await w.begin(); const first = w.id; await w.join('Maya'); await w.text('maya', 'whos coming'); const b = await w.call('/plans', { name: 'Bo', text: '1 hr lunch tomorrow with Maya', zone: 'UTC' }); let free; w.slow = () => new Promise((_, no) => { free = () => no(Object.assign(new Error('down'), { status: 503 })); });
    await w.send('maya', 'whos coming'); while (!free) await new Promise(r => setImmediate(r)); w.store.putChat('maya', b.b.id, 'g1', 0, null, w.t); free(); await w.app.settled(); assert.equal(w.store.chat('maya').seen, 0); assert.equal(w.store.chat('maya').due, null); assert.ok(first !== b.b.id);
  });
  test('someone who was reset gets nothing that was queued', async () => { const w = world(); await w.begin(); await w.join('Maya'); const id = w.store.chat('maya').person, n = w.out.length; w.fail = true; await w.text('maya', 'whos coming'); w.fail = false; w.t += 60e3; const real = w.store.dueChats; w.store.dueChats = t => { const rows = real(t); w.store.release(w.id, id); return rows; }; await w.app.textOut(); assert.equal(w.out.length, n); });
  test('every join code has a digit', async () => { const w = world(); await w.begin(); const a = await w.call('/p/' + w.id + '/join', { name: 'Maya' }); for (let i = 0; i < 60; i++) { const code = (await w.call(`/p/${w.id}/state`, null, a.cookie)).b.texts.body.slice(5); assert.match(code, /\d/); w.store.useCode(code); } });
  test('STOP works even past the daily limit', async () => { for (const limits of [{ textsPerPerson: 3 }, { textsPerPlan: 4 }]) { const w = world({ limits }); await w.begin(); await w.join('Maya'); for (let i = 0; i < 4; i++) await w.text('maya', 'hm'); await w.text('maya', 'STOP'); assert.equal(w.state().people.find(p => p.name === 'Maya').stopped, true); } });
  test('one slow text does not hold up other plans', async () => { const w = world(); let free; w.slow = c => c === 'a-slow' ? new Promise(r => { free = r; }) : null; for (const c of ['a-slow', 'quick']) { const p = await w.call('/plans', { name: 'A', text: PLAN, zone: 'UTC' }); w.store.putChat(c, p.b.id, 'g0', 0, null, w.t); w.store.chatDue(w.t, 0, c); } const all = w.app.textOut(); await new Promise(r => setTimeout(r, 20)); assert.deepEqual(w.out.map(m => m.chat), ['quick']); free(); await all; assert.equal(w.out.length, 2); });
});
describe('By email and on the page', () => {
  const mailing = async () => { const sent = [], w = world({ texter: null, mail: async m => { if (w.down) throw new Error('down'); await w.during?.(); sent.push(m); } }); const a = await w.call('/plans', { name: 'Alex', text: PLAN, zone: 'UTC' }); w.id = a.b.id; w.p = '/p/' + w.id; w.say = text => w.call(w.p + '/say', { text }, a.cookie); await w.say('looks right'); w.maya = (await w.call(w.p + '/join', { name: 'Maya' })).cookie; await w.call(w.p + '/email', { email: 'm@x.com' }, w.maya); w.later = async ms => { w.t += ms; await w.app.mailOut(); }; return { w, sent }; };
  test('an email that fails is retried however many came before it', async () => {
    const { w, sent } = await mailing(); await w.say('yes'); await w.later(60e3); w.store.openedBy(w.id, 'g1'); for (let i = 0; i < 5; i++) w.store.sentTo(w.store.email(w.id, 'g1').seen, w.id, 'g1');
    const n = sent.length; w.down = true; await w.say('cancel'); await w.later(60e3); assert.equal(sent.length, n); w.down = false; await w.later(5 * 60e3); assert.equal(sent.length, n + 1); await w.later(HOUR); assert.equal(sent.length, n + 1, 'only once');
  });
  test('"stop emails" while others are going out stops theirs', async () => { const { w, sent } = await mailing(); const leo = (await w.call(w.p + '/join', { name: 'Leo' })).cookie; await w.call(w.p + '/email', { email: 'l@x.com' }, leo); await w.say('yes'); let once; w.during = async () => { if (once) return; once = 1; for (const c of [w.maya, leo]) w.store.dropEmail(w.id, c === leo ? 'g2' : 'g1'); }; await w.later(60e3); assert.equal(sent.length, 1); });
  test('a page with no origin is refused, not an error', async () => { const { w } = await mailing(); assert.equal((await w.call(w.p + '/join', { name: 'Leo' }, '', { origin: 'null' })).status, 403); });
  test('a corrected calendar brings an organizer with no open times new ones', () => {
    const t = Date.UTC(2027, 0, 4), s = bot.newState([{ id: 'a', name: 'Alex', organizer: true }, { id: 'm', name: 'Maya' }], t, t); s.links = true; bot.startPlan(s, bot.readPlan(s, '1 hr dinner this week with Maya').rules); bot.confirmPlan(s);
    bot.setCalendar(s, 'a', [{ start: t, end: t + 30 * 24 * HOUR }]); assert.match(s.people[0].chat.at(-1).text, /any time open/); bot.setCalendar(s, 'a', []); assert.ok(s.people[0].asked?.length);
  });
  test('busy times are merged before they are sent', () => assert.deepEqual(joined([{ start: 5, end: 6 }, { start: 1, end: 3 }, { start: 2, end: 4 }, { start: 4, end: 5 }, { start: 9, end: 10 }]), [{ start: 1, end: 6 }, { start: 9, end: 10 }]));
});
