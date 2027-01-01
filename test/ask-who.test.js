// Plans that don't say who they're with. From a real text on 1 January 2027.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../web/app.js';
import { openStore } from '../web/store.js';
import { minutesIn } from '../core/parser.js';
process.env.TZ = 'UTC';
const PLAN = 'hi 2hr 30 min pr debrief tmrw', WHO = /^Who's it with\?/, OVER = ['1 hr dinner saturday with Leo', 'luke', 'cancel'];
function phone() {
  let n = 0, t = Date.UTC(2027, 0, 1, 18); const out = [], texter = { number: '+1', genuine: () => true, read: e => e, send: async (_, text) => { out.push(text); } };
  const app = createApp({ store: openStore(), texter, now: () => t, publicUrl: 'https://l.t' });
  const say = async (...texts) => { for (const text of texts) { await app.fetch(new Request('https://l.t/texts/in', { method: 'POST', body: JSON.stringify({ chat: 'a', from: 'a', text, id: 'm' + n++ }) })); await app.settled(); } return out.at(-1); };
  say.wait = ms => { t += ms; }; return say;
}
describe('A plan with nobody in it', () => {
  test('after a cancelled plan, it asks who and then shows the plan', async () => {
    for (const who of ['maya and leo', 'with Maya and Leo', 'Maya, Leo']) { const say = phone(); assert.match(await say(...OVER, PLAN), WHO); assert.match(await say(who), /, 2 hr 30 min\nWhen: Sat Jan 2\nNeed: Maya and Leo/, who); }
  });
  test('from someone new, it asks who and then their name', async () => { const say = phone(); assert.match(await say(PLAN), WHO); assert.match(await say('maya and leo'), /^Got it\. What name/); assert.match(await say('luke'), /, 2 hr 30 min\nWhen: Sat Jan 2\nNeed: Maya and Leo/); });
  test('no names yet asks again, and keeps the plan', async () => { for (const start of [OVER, []]) { const say = phone(); await say(...start, PLAN); assert.match(await say('idk yet'), /at least one name/); const r = await say('maya'); assert.match(start.length ? r : await say('luke'), /2 hr 30 min[\s\S]*Need: Maya/); } });
  test('giving up drops it', async () => { for (const start of [OVER, []]) { const say = phone(); assert.match(await say(...start, PLAN, 'nvm'), /^OK, never mind/); assert.doesNotMatch(await say('maya'), /Here's the plan|at least one name/); } });
  test('a full plan as the answer replaces it', async () => { const say = phone(); assert.match(await say(...OVER, PLAN, '1 hr lunch sunday with Sam'), /Lunch, 1 hour\nWhen: Sun Jan 3 11am-3pm\nNeed: Sam/); });
  test('an old question is forgotten after an hour', async () => { const say = phone(); await say(...OVER, PLAN); say.wait(2 * 36e5); assert.doesNotMatch(await say('maya'), /Here's the plan|name/); });
  test('chat after a plan is not taken for a new one', async () => { for (const t of ['running 10 min late', 'that was 2 hours lol', 'thanks', 'dinner was great']) assert.doesNotMatch(await phone()(...OVER, t), WHO, t); });
  test('hello from someone new still gets the hello', async () => assert.match(await phone()('hi'), /^Hi, I'm letsMeet/));
  test('hours and minutes without the one', () => assert.deepEqual(['hr 30 min debrief', 'an hour 15 min', '2hr 30 min', '1 hr 30', 'half an hour', '30 min'].map(minutesIn), [90, 75, 150, 90, 30, 30]));
});
