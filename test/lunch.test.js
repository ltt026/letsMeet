// The "lunch with Jo" conversation, from a real phone on 1 January 2027.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../web/app.js';
import { openStore } from '../web/store.js';
process.env.TZ = 'UTC';
const DEBRIEF = ['2hr 30 min debrief tmrw with Apurva and Isaac', 'luke', 'yes', '2-8pm'], LUNCH = '1pm lunch tmrw with Jo';
// ai: answers by the newest text, or null to leave it to the rules.
function phone(ai = null) {
  let n = 0; const out = [], texter = { number: '+1', genuine: () => true, read: e => e, send: async (_, text) => { out.push(text); } };
  const app = createApp({ store: openStore(), texter, ai: ai && (async prompt => { const a = ai(JSON.parse(/Their (?:text|message): (.*)$/s.exec(prompt)[1])); if (!a) throw new Error('down'); return a; }), now: () => Date.UTC(2027, 0, 1, 18), publicUrl: 'https://l.t' });
  const say = async (...texts) => { for (const text of texts) { await app.fetch(new Request('https://l.t/texts/in', { method: 'POST', body: JSON.stringify({ chat: 'a', from: 'a', text, id: 'm' + n++ }) })); await app.settled(); } return out.at(-1); };
  say.out = out;
  say.page = async name => {
    const path = [...out.join(' ').matchAll(/\/p\/[\w-]{16}/g)].at(-1)[0], post = async (what, body, cookie = '') => { const r = await app.fetch(new Request(`https://l.t${path}/${what}`, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(body) })); return { cookie: r.headers.get('set-cookie')?.split(';')[0], b: await r.json() }; };
    const { cookie } = await post('join', { name }); return async text => { const r = await post('say', { text }, cookie); await app.textOut(); await app.settled(); return JSON.stringify(r.b); };
  };
  return say;
}
describe('A new plan while one is still open', () => {
  test('it asks which one, and "new" switches', async () => { const say = phone(); assert.match(await say(...DEBRIEF, LUNCH), /still open[\s\S]*Reply "new"/); assert.match(await say('new'), /Here's the plan:\nLunch, 1 hour\nWhen: Sat Jan 2 1pm-2pm\nNeed: Jo/); });
  test('without a name, "new" asks who', async () => { for (const t of ['lunch tmrw 1 hr 1pm', 'tmrw lunch 1-2pm', 'Sat Jan 2 1-2pm lunch']) { const say = phone(); assert.match(await say(...DEBRIEF, t), /Reply "new"/, t); assert.match(await say('new'), /^Who's it with/, t); assert.match(await say('jo'), /Lunch, 1 hour[\s\S]*Need: Jo/, t); } });
  test('"keep" carries on', async () => { const say = phone(); assert.match(await say(...DEBRIEF, LUNCH, 'keep'), /carrying on with/); assert.match(await say('status'), /Waiting on Apurva and Isaac/); });
  test('being busy or changing this plan is not a new one', async () => { for (const t of ['i have lunch tmrw 1-2pm', 'after lunch tmrw', 'make it 2 hours', "can't do lunch time tmrw", 'after 4 tmrw']) assert.doesNotMatch(await phone()(...DEBRIEF, t), /Reply "new"/, t); });
});
describe('Times and lengths', () => {
  test('"2hr" stretches a plan that starts at 1pm', async () => { for (const t of ['2hr', 'make it 2 hours']) assert.match(await phone()(LUNCH, 'luke', t), /Lunch, 2 hours\nWhen: Sat Jan 2 1pm-3pm/, t); });
  test('a length that did not fit is used once the hours allow it', async () => assert.match(await phone()('lunch tmrw 1pm-2:30pm with Jo', 'luke', '2hr', '1pm to 3pm?'), /Lunch, 2 hours\nWhen: Sat Jan 2 1pm-3pm/));
  test('one exact time is not asked about again', async () => assert.match(await phone()(LUNCH, 'luke', 'yes'), /^Great, Sat Jan 2 at 1pm\. Waiting on Jo[\s\S]*group chat/));
  test('"I can also do before and later" opens up the day', async () => { const say = phone(t => /also/.test(t) ? { intent: 'times', times: [{ kind: 'free', day: 0, from: 9, to: 22 }] } : null); assert.match(await say('1 hr lunch tmrw 1-3pm with Jo', 'luke', 'yes', 'that works for me but i can also do before and later'), /You can do Sat Jan 2 from 9am to 10pm/); const jo = await say.page('Jo'); await jo('after 5'); assert.match(await say(), /Locked in: Sat Jan 2 at 5pm/); });
  test('a stretch that is too short says so', async () => assert.match(await phone()(...DEBRIEF, 'Sat Jan 2 1pm-2:30pm'), /too short for 2 hr 30 min[\s\S]*"make it 1 hr 30 min"/));
});
describe('Dropping out and coming back', () => {
  test('the only guest can change their mind', async () => {
    const say = phone(); await say(LUNCH, 'luke', 'yes'); const jo = await say.page('Jo'); await jo("i can't come at all"); assert.match(say.out.at(-1), /cancelled it\. If they change their mind/); assert.doesNotMatch(say.out.at(-1), /I've told/);
    assert.match(await jo('wait i can now'), /Locked in/); assert.match(say.out.at(-1), /back on[\s\S]*Locked in: Sat Jan 2 at 1pm/);
  });
  test('but not once the organizer has moved on', async () => { const say = phone(); await say(LUNCH, 'luke', 'yes'); const jo = await say.page('Jo'); await jo("i can't come at all"); await say('1 hr dinner tmrw with Sam'); assert.match(await jo('wait i can now'), /is cancelled/); });
  test('or cancelled it themselves', async () => { const say = phone(); await say(LUNCH, 'luke', 'yes'); const jo = await say.page('Jo'); await say('cancel'); assert.match(await jo('i can make it'), /is cancelled/); });
  test('a guest on the page is not told how to plan', async () => { const say = phone(t => t === 'yo' ? { intent: 'chat', times: [] } : null); await say(LUNCH, 'luke', 'yes'); const jo = await say.page('Jo'); await say('cancel'); assert.doesNotMatch(await jo('yo'), /To plan something new/); });
  test('cancelling does not claim to have told people who never opened the link', async () => assert.doesNotMatch(await phone()(...DEBRIEF, 'cancel'), /I've told/));
});
test('"hi" in the middle of a plan says where it stands', async () => assert.match(await phone(t => t === 'hi' ? { intent: 'chat', times: [] } : null)(...DEBRIEF, 'hi'), /^Hi! Not set yet[\s\S]*Waiting on Apurva and Isaac/));
