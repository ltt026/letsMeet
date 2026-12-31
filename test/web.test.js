import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../web/app.js';
import { makeAI } from '../web/ai.js';
import { openStore } from '../web/store.js';
import { peopleIn, quick } from '../core/parser.js';
import { toPlan, toReal } from '../core/zone.js';
process.env.TZ = 'UTC';
const PLAN = '1 hr project meeting with Maya and Leo, and Sam if he can', HOUR = 36e5, START = Date.UTC(2026, 11, 30, 18);
function world(more = {}) {
  const w = { t: START, store: openStore() }; w.app = createApp({ store: w.store, now: () => w.t, ...more });
  w.call = async (who, path, body, headers = {}) => {
    const r = await w.app.fetch(new Request('https://x.test' + path, body === undefined ? { headers: { cookie: who?.cookie ?? '', ...headers } } : { method: 'POST', headers: { 'content-type': 'application/json', cookie: who?.cookie ?? '', ...headers }, body: JSON.stringify(body) }), who?.ip ?? '1.1.1.1');
    const set = r.headers.get('set-cookie'); if (set && who) who.cookie = set.split(';')[0];
    const text = await r.text(); let b; try { b = JSON.parse(text); } catch { b = text; } return { status: r.status, b, headers: r.headers };
  };
  w.start = async (text = PLAN, zone = 'America/Chicago') => { w.alex = {}; const r = await w.call(w.alex, '/plans', { name: 'Alex', text, zone }); w.id = r.b.id; w.p = '/p/' + w.id; return r; };
  w.see = async who => (await w.call(who, w.p + '/state')).b;
  w.say = async (who, text, key) => (await w.call(who, w.p + '/say', { text, key })).b;
  w.pick = async (who, on) => { const v = await w.see(who); return w.call(who, w.p + '/pick', { ask: v.asking.key, on: on ?? v.asking.times.map((_, i) => i) }); };
  w.join = async name => { const who = {}; who.r = await w.call(who, w.p + '/join', { name }); return who; };
  w.ready = async () => { await w.start(); await w.say(w.alex, 'Looks right'); await w.pick(w.alex); };
  return w;
}
const last = v => v.chat.at(-1).text;

describe('A plan by link', () => {
  test('from first text to locked, with names nobody typed a number for', async () => {
    const w = world(); await w.start(); let a = await w.see(w.alex);
    assert.match(last(a), /Need: Maya and Leo\nIf they can: Sam/); assert.doesNotMatch(JSON.stringify(a.chat), /number|text anyone/);
    await w.say(w.alex, 'Looks right'); await w.pick(w.alex);
    for (const n of ['Maya', 'Leo']) { const g = await w.join(n); assert.equal(g.r.status, 200); assert.equal((await w.pick(g)).status, 200); }
    assert.match((await w.see(w.alex)).line, /Waiting on Sam/); await w.say(w.alex, 'lock it in now');
    a = await w.see(w.alex); assert.match(a.line, /Locked/); assert.equal(a.invite, 'add');
  });
  test('the link shows nothing until the plan is approved, and only names after that', async () => {
    const w = world(); await w.start(); assert.deepEqual((await w.see({})).names, []); await w.say(w.alex, 'Looks right');
    const g = await w.see({}); assert.deepEqual(g.names, ['Maya', 'Leo', 'Sam']); assert.equal(g.chat, undefined);
  });
  test('someone not listed waits for the organizer', async () => { const w = world(); await w.ready(); const j = await w.join('Jordan'); assert.match(last(await w.see(j)), /asked if you should be/); const a = await w.see(w.alex); assert.match(last(a), /Jordan opened the link/); await w.say(w.alex, a.chips[0]); assert.ok((await w.see(w.alex)).people.some(p => p.name === 'Jordan')); });
  test('adding a person later needs only a name, and numbers are not kept', async () => { const w = world(); await w.ready(); await w.say(w.alex, 'add Priya 713-555-0134'); const s = w.store.plan(w.id).s; assert.ok(s.people.some(p => p.name === 'Priya' && p.invited)); assert.doesNotMatch(JSON.stringify(s), /555-?0134/); });
  test('names are found however they are written', () => { for (const [t, n] of [['dinner with maya leo and sam', 'Maya Leo Sam'], ['with Maya Chen and Leo', 'Maya Chen Leo'], ['call w/ maya next week, need it done by friday', 'Maya'], ['meet with the group', ''], ['with Bob if he can, and Tim', 'Bob Tim'], ['study with my friend priya for the midterm', 'Priya']]) assert.equal(peopleIn(t).join(' '), n, t); });
  test("answering \"Who's it with?\" with just names", async () => { const w = world(); await w.start('1 hr dinner thursday'); await w.say(w.alex, 'maya and leo'); assert.match(last(await w.see(w.alex)), /Thu Dec 31\nNeed: Maya and Leo/); });
  test('everyday ways to say yes', () => { for (const t of ['yep works', 'yup that works', 'ok works for me', 'yeah it works', 'sure that works', 'yes both work']) assert.equal(quick(t, [{ day: 1, from: 9, to: 10 }])?.intent, 'yes', t); });
  test('the same text sent twice counts once', async () => { const w = world(); await w.ready(); const m = await w.join('Maya'); await w.say(m, 'thursday after 7', 'k1'); const n = (await w.see(m)).chat.length; await w.say(m, 'thursday after 7', 'k1'); assert.equal((await w.see(m)).chat.length, n); });
  test('answering an old list is refused, not misread', async () => { const w = world(); await w.ready(); const m = await w.join('Maya'); assert.equal((await w.call(m, w.p + '/pick', { ask: 'old', on: [0] })).status, 409); });
  test('ten people answering at the same moment all count', async () => {
    const w = world(), names = 'Maya Leo Sam Priya Jordan Casey Riley Morgan Taylor Avery'.split(' '); await w.start(`1 hr dinner with ${names.join(', ')}`); await w.say(w.alex, 'yes'); await w.pick(w.alex);
    const people = await Promise.all(names.map(w.join)); await Promise.all(people.map(async p => { const v = await w.see(p); if (v.asking) await w.call(p, w.p + '/pick', { ask: v.asking.key, on: v.asking.times.map((_, i) => i) }); }));
    const a = await w.see(w.alex); assert.match(a.line, /Locked/); assert.equal(a.people.filter(p => p.status === 'Coming').length, 11);
  });
  test('nobody answers: a nudge by day, then the organizer decides, then it stops', async () => {
    const w = world(); await w.ready(); for (let i = 0; i < 24 * 5; i++) { w.t += HOUR; await w.app.sweep(); }
    const s = w.store.plan(w.id), a = await w.see(w.alex); assert.ok(a.chat.length < 14, String(a.chat.length)); assert.equal(s.wake, null);
  });
  test('checking for news is a 204 until something changes', async () => { const w = world(); await w.ready(); const v = await w.see(w.alex); assert.equal((await w.call(w.alex, `${w.p}/state?v=${v.version}`)).status, 204); await w.join('Maya'); assert.equal((await w.call(w.alex, `${w.p}/state?v=${v.version}`)).status, 200); });
});
describe('Time zones', () => {
  test('there and back, including clock changes', () => { for (const tz of ['America/Chicago', 'Asia/Jakarta', 'Asia/Kolkata', 'Australia/Lord_Howe', 'UTC']) for (let t = Date.UTC(2026, 0, 1); t < Date.UTC(2027, 0, 1); t += 13 * HOUR) { const p = toPlan(t, tz); assert.equal(toPlan(toReal(p, tz), tz), p, tz); } });
  test('the invite has the real moment for a plan made in Houston', async () => { const w = world(); await w.start('1 hr dinner with Maya thursday 7-8pm'); await w.say(w.alex, 'yes'); await w.pick(w.alex); const m = await w.join('Maya'); await w.pick(m); assert.equal((await w.see(m)).head, 'Thu Dec 31 at 7pm'); assert.match((await w.call(m, w.p + '/invite.ics')).b, /DTSTART:20270101T010000Z/); });
  test('tomorrow is worked out on the organizer\'s clock', async () => { const w = world(); w.t = Date.UTC(2027, 0, 4, 3); await w.start('dinner tomorrow with Maya', 'America/Chicago'); assert.equal(w.store.plan(w.id).s.day0, Date.UTC(2027, 0, 4)); await w.start('dinner tomorrow with Maya', 'Asia/Jakarta'); assert.equal(w.store.plan(w.id).s.day0, Date.UTC(2027, 0, 5)); });
  test('two plans in one week never share a calendar event', async () => { const ids = []; for (let i = 0; i < 2; i++) { const w = world(); await w.ready(); const m = await w.join('Maya'), l = await w.join('Leo'); await w.pick(m); await w.pick(l); await w.say(w.alex, 'lock it in now'); ids.push(/UID:(.*)/.exec((await w.call(w.alex, w.p + '/invite.ics')).b)[1]); } assert.notEqual(ids[0], ids[1]); });
});
describe('Calendars', () => {
  test('busy times are skipped, and only start and end are kept', async () => {
    const w = world(); await w.ready(); const m = await w.join('Maya'), v = await w.see(m), week = v.covers[0];
    await w.call(m, w.p + '/calendar', { busy: [[week, week + 4.5 * 24 * HOUR, 'secret surgery']] });
    const s = w.store.plan(w.id).s; assert.doesNotMatch(JSON.stringify(s), /surgery/); assert.deepEqual(Object.keys(s.people[1].calendar[0]), ['start', 'end']);
  });
  test("adding one before picking gives the organizer new times", async () => { const w = world(); await w.start(); await w.say(w.alex, 'yes'); const v = await w.see(w.alex); await w.call(w.alex, w.p + '/calendar', { busy: [[v.covers[0], v.covers[0] + 96 * HOUR]] }); const n = await w.see(w.alex); assert.ok(n.asking.times.every(t => /Jan [3-6]/.test(t)), String(n.asking.times)); });
  test('nonsense is ignored', async () => { const w = world(); await w.ready(); const m = await w.join('Maya'); for (const busy of [null, 'x', [[1e300, 2e300]], [['a', 'b']], [[5, 1]], [null]]) assert.equal((await w.call(m, w.p + '/calendar', { busy })).status, 200); });
});
describe('Keeping people out', () => {
  test('a name can only be claimed once, until the organizer resets it', async () => { const w = world(); await w.ready(); await w.join('Maya'); assert.equal((await w.join('maya')).r.status, 409); const id = (await w.see(w.alex)).people.find(p => p.name === 'Maya').id; await w.call(w.alex, w.p + '/reset', { person: id }); assert.equal((await w.join('Maya')).r.status, 200); });
  test('nobody can join as the organizer', async () => { const w = world(); await w.ready(); assert.equal((await w.join('Alex')).r.status, 409); });
  test('guests cannot reset, delete, or see anyone\'s messages or ids', async () => { const w = world(); await w.ready(); const m = await w.join('Maya'); await w.say(w.alex, 'my secret note'); const v = await w.see(m); assert.doesNotMatch(JSON.stringify(v), /secret note/); assert.ok(v.people.every(p => p.id === undefined)); for (const x of ['reset', 'delete']) assert.equal((await w.call(m, `${w.p}/${x}`, {})).status, 403); });
  test('no cookie, no talking', async () => { const w = world(); await w.ready(); assert.equal((await w.call({}, w.p + '/say', { text: 'cancel' })).status, 401); });
  test('a cookie from one plan does nothing in another', async () => { const w = world(); await w.ready(); const first = w.alex; await w.start(); assert.equal((await w.call(first, w.p + '/say', { text: 'cancel' })).status, 401); });
  test('other sites and other formats are refused', async () => { const w = world(); await w.ready(); assert.equal((await w.call(w.alex, w.p + '/say', { text: 'cancel' }, { origin: 'https://evil.test' })).status, 403); assert.equal((await w.call(w.alex, w.p + '/say', { text: 'cancel' }, { 'content-type': 'text/plain' })).status, 415); });
  test('a private link works on another device', async () => { const w = world(); await w.ready(); const { token } = (await w.call(w.alex, w.p + '/link', {})).b, phone = {}; assert.equal((await w.call(phone, w.p + '/enter', { token })).status, 200); assert.equal((await w.see(phone)).organizer, true); assert.equal((await w.call({}, w.p + '/enter', { token: 'x'.repeat(32) })).status, 403); });
  test('names are cleaned', async () => { const w = world(); await w.ready(); const j = await w.join('<b>http://spam.co</b>'); assert.doesNotMatch((await w.see(j)).me, /[<>:/]/); });
  test('tokens and addresses are never stored as they are', async () => { const w = world(); await w.ready(); const row = w.alex.cookie.slice(3); assert.equal(w.store.who(row, w.id), null); });
  test('deleting removes everything', async () => { const w = world(); await w.ready(); await w.call(w.alex, w.p + '/delete', {}); assert.equal(w.store.plan(w.id), undefined); assert.equal(w.store.claimed(w.id).size, 0); });
  test('plans go away 30 days after they end, not before', async () => { const w = world(); await w.start('dinner feb 20 with Maya'); await w.say(w.alex, 'yes'); w.t += 40 * 24 * HOUR; await w.app.sweep(); assert.ok(w.store.plan(w.id)); w.t = Date.UTC(2027, 2, 25); await w.app.sweep(); assert.equal((await w.call({}, w.p + '/state')).status, 404); });
});
describe('Email', () => {
  const box = () => { const sent = [], mail = async m => { sent.push(m); }; return { sent, w: world({ mail, publicUrl: 'https://lm.test' }) }; };
  const later = async (w, ms = 60e3) => { w.t += ms; await w.app.mailOut(); };
  const withMaya = async () => { const { sent, w } = box(); await w.ready(); const m = await w.join('Maya'); await w.see(m); await w.call(m, w.p + '/email', { email: 'Maya@Rice.edu' }); return { sent, w, m }; };
  test('answer once, close the page, and get the final time with the invite', async () => {
    const { sent, w, m } = await withMaya(); await w.pick(m); await later(w); assert.equal(sent.length, 0, 'nothing for what she already saw');
    const l = await w.join('Leo'); await w.pick(l); await w.say(w.alex, 'lock it in now'); await later(w, 10e3); assert.equal(sent.length, 0, 'waits in case she is looking'); await later(w);
    assert.equal(sent.length, 1); assert.equal(sent[0].to, 'maya@rice.edu'); assert.match(sent[0].subject, /^Project meeting: Thu Dec 31 at|^Project meeting: /); assert.match(sent[0].ics, /METHOD:PUBLISH/); assert.match(sent[0].text, /Locked in/);
    await later(w, HOUR); assert.equal(sent.length, 1, 'only once');
  });
  test('the button signs them in on any device', async () => { const { sent, w, m } = await withMaya(); await w.pick(m); await w.say(w.alex, 'cancel'); await later(w); assert.match(sent[0].subject, /cancelled/); const token = /#([\w-]+)/.exec(sent[0].text)[1], phone = {}; await w.call(phone, w.p + '/enter', { token }); assert.equal((await w.see(phone)).me, 'Maya'); });
  test('someone watching the page gets no email', async () => { const { sent, w, m } = await withMaya(); await w.say(w.alex, 'cancel'); await w.see(m); await later(w); assert.equal(sent.length, 0); });
  test('a nudge goes out by email', async () => { const { sent, w } = await withMaya(); w.t += 26 * HOUR; await w.app.sweep(); await later(w); assert.match(sent[0].subject, /needs your answer/); assert.match(sent[0].text, /Quick nudge/); });
  test('stops after three that nobody opens', async () => { const { sent, w, m } = await withMaya(); await w.pick(m); for (let i = 0; i < 6; i++) { await w.say(w.alex, i % 2 ? 'make it 1 hr' : 'make it 45 min'); await later(w); } assert.ok(sent.length <= 3, String(sent.length)); });
  test('stop means stop, addresses stay private, and bad ones are refused', async () => { const { sent, w, m } = await withMaya(); assert.doesNotMatch(JSON.stringify(await w.see(w.alex)), /rice\.edu/); for (const email of ['x', 'a@b', 'a b@c.com', 'a@b.com\r\nBcc: x@y.com']) assert.equal((await w.call(m, w.p + '/email', { email })).status, 400, email); await w.call(m, w.p + '/email', { email: '' }); await w.say(w.alex, 'cancel'); await later(w); assert.equal(sent.length, 0); });
  test('one inbox can only get so many a day', async () => { const sent = [], w = world({ mail: async m => { sent.push(m); }, limits: { emailsPerInbox: 4 } }); for (let i = 0; i < 9; i++) { await w.ready(); const m = await w.join('Maya'); await w.see(m); await w.call(m, w.p + '/email', { email: 'victim@x.com' }); await w.say(w.alex, 'cancel'); await later(w); } assert.equal(sent.length, 4); });
  test('a mail server that is down is retried, not lost', async () => { let down = true; const sent = [], w = world({ mail: async m => { if (down) throw new Error('down'); sent.push(m); } }); await w.ready(); const m = await w.join('Maya'); await w.see(m); await w.call(m, w.p + '/email', { email: 'm@x.com' }); await w.say(w.alex, 'cancel'); await later(w); down = false; await later(w, 10 * 60e3); assert.equal(sent.length, 1); });
  test('it is hidden when no mail account is set up', async () => { const w = world(); await w.ready(); assert.equal((await w.see(w.alex)).email, null); });
});
describe('Limits', () => {
  const counting = (answer = { intent: 'unclear', times: [] }) => { const ai = async () => { ai.n++; if (answer instanceof Error) throw answer; return answer; }; ai.n = 0; return ai; };
  test('opening plan after plan cannot get past the address and daily AI caps', async () => { const ai = counting(new Error('down')), w = world({ ai, limits: { aiPerAddress: 12, plansPerAddress: 1000 } }); for (let i = 0; i < 40; i++) await w.start(`hmm maybe dinner idk ${i} with Maya`); assert.equal(ai.n, 12); });
  test('one cap for the whole service, whatever the address', async () => { const ai = counting(), w = world({ ai, limits: { aiAll: 9 } }); for (let i = 0; i < 30; i++) await w.call({ ip: '9.9.9.' + i }, '/plans', { name: 'A', text: `dinner with Maya sometime ${i}`, zone: 'UTC' }); assert.equal(ai.n, 9); });
  test('with AI used up or down, the plain rules still finish a plan', async () => { const w = world({ ai: counting(new Error('down')) }); await w.ready(); for (const n of ['Maya', 'Leo']) await w.pick(await w.join(n)); await w.say(w.alex, 'lock it in now'); assert.match((await w.see(w.alex)).line, /Locked/); });
  test('too many plans or messages', async () => { const w = world({ limits: { plansPerAddress: 2, textsPerPerson: 3 } }); await w.start(); await w.start(); for (let i = 0; i < 3; i++) await w.say(w.alex, 'hm'); assert.equal((await w.call(w.alex, w.p + '/say', { text: 'hm' })).status, 429); assert.equal((await w.start()).status, 429); });
  test('huge messages are refused', async () => { const w = world(); await w.ready(); assert.equal((await w.call(w.alex, w.p + '/say', { text: 'x'.repeat(9000) })).status, 413); });
  test('AI never sees phone numbers, and its words never reach anyone', async () => { const seen = [], ai = async p => { seen.push(p); return { intent: 'unclear', times: [], followup: 'LEAK', title: 'x' }; }, w = world({ ai }); await w.ready(); const m = await w.join('Maya'); await w.say(m, 'my cell is 713-555-0199, maybe after class thurs?'); assert.ok(seen.length); assert.doesNotMatch(seen.join(), /555-0199/); assert.doesNotMatch(JSON.stringify(await w.see(m)), /LEAK/); });
  test('the AI caller sends the key, reads JSON out of the answer, and is off without a key', async () => {
    let sent; const ai = makeAI({ key: 'k', fetch: async (u, o) => { sent = { u, o }; return Response.json({ content: [{ type: 'text', text: 'Sure: {"intent":"yes"}' }] }); } });
    assert.deepEqual(await ai('hi'), { intent: 'yes' }); assert.equal(sent.o.headers['x-api-key'], 'k'); assert.equal(makeAI({ key: '' }), null);
  });
});
