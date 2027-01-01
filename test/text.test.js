import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createApp } from '../web/app.js';
import { openStore } from '../web/store.js';
import { makeTexter, watched } from '../web/text.js';
import { watchedAI } from '../web/ai.js';
process.env.TZ = 'UTC';
const SECRET = 'whsec_' + Buffer.from('a test secret').toString('base64'), START = Date.UTC(2026, 11, 30, 18), HOUR = 36e5;
function phones() {
  const w = { t: START, out: [], fail: null, store: openStore(), n: 0 };
  const texter = makeTexter({ key: 'k', number: '+1 (713) 555-0100', secret: SECRET, fetch: async (url, o) => { if (w.fail) return new Response('', { status: w.fail }); w.out.push({ chat: url.match(/chats\/(.+)\/messages/)[1], text: JSON.parse(o.body).message.parts[0].value, once: o.headers['idempotency-key'] }); return Response.json({}); } });
  w.app = createApp({ store: w.store, texter, now: () => w.t, publicUrl: 'https://lm.test' });
  w.raw = async (event, headers = {}, body = JSON.stringify(event)) => { const id = 'w' + ++w.n, at = String(Math.floor(w.t / 1000)); const r = await w.app.fetch(new Request('https://lm.test/texts/in?version=2026-02-03', { method: 'POST', headers: { 'webhook-id': id, 'webhook-timestamp': at, 'webhook-signature': 'v1,' + createHmac('sha256', 'a test secret').update(`${id}.${at}.${body}`).digest('base64'), ...headers }, body })); await w.app.settled(); return r.status; };
  w.text = async (who, text, id = 'm' + ++w.n) => { const from = w.out.length; await w.raw({ event_type: 'message.received', data: { id, direction: 'inbound', chat: { id: 'chat-' + who, is_group: false }, sender_handle: { handle: '+1713555' + String(who.length * 1000 + who.charCodeAt(0)).slice(0, 4) }, parts: [{ type: 'text', value: text }] } }); return w.out.slice(from); };
  w.got = who => w.out.filter(m => m.chat === 'chat-' + who).map(m => m.text);
  w.last = who => w.got(who).at(-1);
  w.open = async name => { const p = /\/p\/[\w-]{16}/.exec(w.got('alex').join(' '))[0], c = async (path, body, cookie = '') => { const r = await w.app.fetch(new Request('https://lm.test' + p + path, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(body) })); return { cookie: r.headers.get('set-cookie')?.split(';')[0], ...(await r.json()) }; }; const { cookie } = await c('/join', { name }); return { say: b => c('/say', b, cookie), code: (await (await w.app.fetch(new Request('https://lm.test' + p + '/state', { headers: { cookie } }))).json()).texts.body }; };
  w.begin = async (plan = '1 hr dinner tomorrow after 6 with Maya and Leo') => { await w.text('alex', plan); await w.text('alex', "I'm alex"); await w.text('alex', 'looks right'); await w.text('alex', 'yes'); };
  return w;
}
describe('The whole thing by text', () => {
  test('from the first text to everyone hearing the time', async () => {
    const w = phones(); await w.text('alex', '1 hr dinner tomorrow after 6 with Maya and Leo'); assert.match(w.last('alex'), /What name/); await w.text('alex', "I'm alex"); assert.match(w.last('alex'), /Here's the plan:[\s\S]*When: Thu Dec 31 after 6pm[\s\S]*Need: Maya and Leo/);
    await w.text('alex', 'looks right'); await w.text('alex', 'after 7 works'); assert.match(w.got('alex').join('\n'), /Send this to the group chat/);
    for (const n of ['maya', 'leo']) { const { code } = await w.open(n); await w.text(n, code); assert.match(w.last(n), /Alex's setting up a dinner[\s\S]*1\. Thu Dec 31, 7pm to 10pm/); }
    await w.text('maya', 'nah but after 8 is fine'); await w.text('leo', 'yep works'); for (const n of ['alex', 'maya', 'leo']) assert.match(w.last(n), /Locked in: Thu Dec 31 at 8pm/, n);
    assert.match(w.last('maya'), /Add it to your calendar: https:\/\/lm\.test\/p\//); assert.equal(w.got('alex').filter(t => /Send this to the group/.test(t)).length, 1);
  });
  test('a drop-out reaches everyone by text', async () => { const w = phones(); await w.begin(); for (const n of ['maya', 'leo']) { await w.text(n, (await w.open(n)).code); await w.text(n, 'yes'); } await w.text('maya', "can't make it anymore"); assert.match(w.last('alex'), /Maya can't make/); assert.match(w.last('leo'), /Maya can't make/); });
  test('someone quiet gets a nudge by text', async () => { const w = phones(); await w.begin('1 hr dinner jan 11-15 with Maya and Leo'); await w.text('maya', (await w.open('maya')).code); const n = w.got('maya').length; w.t += 26 * HOUR; await w.app.sweep(); await w.app.textOut(); assert.equal(w.got('maya').length, n + 1); assert.match(w.last('maya'), /Quick nudge/); });
  test('answering on the page does not also text them the reply', async () => { const w = phones(); await w.begin(); const m = await w.open('maya'); await w.text('maya', m.code); const n = w.got('maya').length; await m.say({ text: 'yes' }); await w.app.textOut(); assert.equal(w.got('maya').length, n); });
  test('the next plan starts from the same chat, without asking their name again', async () => { const w = phones(); await w.begin(); await w.text('alex', 'cancel'); await w.text('alex', 'lunch saturday with Priya'); assert.match(w.last('alex'), /Need: Priya/); });
  test('STOP works, and a stranger saying hi gets one short hello', async () => { const w = phones(); await w.begin(); await w.text('maya', (await w.open('maya')).code); await w.text('maya', 'STOP'); const n = w.got('maya').length; await w.text('alex', 'cancel'); assert.equal(w.got('maya').length, n); assert.match((await w.text('zed', 'hi'))[0].text, /I'm letsMeet/); assert.equal((await w.text('zed', 'STOP')).length, 0); });
});
describe('Keeping texting safe', () => {
  const event = { event_type: 'message.received', data: { id: 'x', chat: { id: 'c' }, sender_handle: { handle: '+17135550111' }, parts: [{ type: 'text', value: 'hi' }] } };
  test('unsigned, changed, or old webhooks are refused', async () => { const w = phones(); assert.equal(await w.raw(event, { 'webhook-signature': 'v1,' + Buffer.alloc(32).toString('base64') }), 401); assert.equal(await w.raw(event, { 'webhook-signature': 'nonsense' }), 401); assert.equal(await w.raw(event, { 'webhook-timestamp': String(Math.floor(w.t / 1000) - 900) }), 401); assert.equal(w.out.length, 0); assert.equal(await w.raw(event), 200); });
  test('the same text delivered twice counts once', async () => { const w = phones(); await w.text('zed', 'hi', 'same'); assert.equal((await w.text('zed', 'hi', 'same')).length, 0); });
  test('a code works once, and a wrong one says so', async () => { const w = phones(); await w.begin(); const { code } = await w.open('maya'); await w.text('maya', code); assert.match((await w.text('eve', code))[0].text, /has been used/); });
  test('phone numbers are never stored', async () => { const w = phones(); await w.begin(); await w.text('maya', (await w.open('maya')).code); const all = JSON.stringify([w.store.chatsIn(w.store.chat('chat-alex').plan), w.store.plan(w.store.chat('chat-alex').plan)]); assert.doesNotMatch(all, /1713555/); });
  test('group chats, receipts and junk are ignored', async () => { const w = phones(); for (const e of [{ ...event, event_type: 'message.delivered' }, { ...event, data: { ...event.data, chat: { id: 'c', is_group: true } } }, { event_type: 'message.received' }, null]) assert.equal(await w.raw(e), 200); assert.equal(w.out.length, 0); });
  test('if texting is down it tries again, and nothing is lost or doubled', async () => { const w = phones(); await w.begin(); const n = w.got('alex').length; w.fail = 503; await w.text('alex', 'whos coming'); w.fail = null; await w.app.textOut(); assert.equal(w.got('alex').length, n); w.t += 60e3; await w.app.textOut(); assert.equal(w.got('alex').length, n + 1); w.t += HOUR; await w.app.textOut(); assert.equal(w.got('alex').length, n + 1); });
  test('one phone can only send so many a day', async () => { const w = phones(); for (let i = 0; i < 130; i++) await w.text('zed', 'hi'); assert.equal(w.got('zed').length, 120); });
  test('off unless it is fully set up', () => assert.equal(makeTexter({ key: 'k', number: '1', secret: '' }), null));
});
describe('Watching texts during a test', () => {
  const fake = fail => ({ number: '+1', genuine: () => true, read: e => e, send: async () => { if (fail) throw new Error('texting said 403'); } });
  test('shows both directions, and only the end of the number', async () => {
    const out = [], t = watched(fake(), { print: x => out.push(x), time: () => '1:40 AM' }); t.read({ chat: 'c', from: '+17135550123', text: 'dinner\x1b[2J' }); await t.send('c', 'Got it.\nWhat name?', 'key');
    assert.deepEqual(out, ['\n1:40 AM  ...0123 -> bot\n    dinner[2J', '\n1:40 AM  bot -> ...0123\n    Got it.\n    What name?']);
  });
  test('a text that fails says so and still fails', async () => { const out = [], t = watched(fake(true), { print: x => out.push(x) }); await assert.rejects(t.send('c', 'hi'), /403/); assert.match(out[0], /NOT SENT: texting said 403/); });
  test('texting off stays off', () => assert.equal(watched(null), null));
  test('AI calls show the time and the answer, and failures still fail', async () => {
    const out = []; let t = 0; const clock = () => (t += 1200), print = x => out.push(x.trim());
    assert.deepEqual(await watchedAI(async () => ({ mins: 240 }), { print, clock })('p'), { mins: 240 }); await assert.rejects(watchedAI(async () => { throw new Error('AI 401'); }, { print, clock })('p'), /401/);
    assert.deepEqual(out, ['AI read it in 1.2s: {"mins":240}', 'AI FAILED after 1.2s: AI 401']); assert.equal(watchedAI(null), null);
  });
});
