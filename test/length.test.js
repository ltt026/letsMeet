// How long a plan is. Found by the first real people to text it, on 1 January 2027.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../web/app.js';
import { openStore } from '../web/store.js';
import { checkPlan, mergePlan, minutesIn, parseKickoff } from '../core/parser.js';
process.env.TZ = 'UTC';
const FIRST = 'hangout with jo and hanna from 3-9pm tomorrow';
async function chat(...texts) {
  let n = 0; const out = [], texter = { number: '+1', genuine: () => true, read: e => e, send: async (_, text) => { out.push(text); } };
  const app = createApp({ store: openStore(), texter, now: () => Date.UTC(2027, 0, 1, 18), publicUrl: 'https://l.t' });
  for (const text of texts) { await app.fetch(new Request('https://l.t/texts/in', { method: 'POST', body: JSON.stringify({ chat: 'a', from: 'a', text, id: 'm' + n++ }) })); await app.settled(); }
  return out;
}
const last = async (...t) => (await chat(...t)).at(-1);
describe('How long it is', () => {
  test('the real conversation', async () => {
    assert.match(await last(FIRST, 'nat'), /, 1 hour\n[\s\S]*guessed an hour\. If it's the whole time, say "6 hours"\./);
    for (const t of ['it lasts from 3pm to 9pm', 'thats 6 hours', 'the meeting lasts 6 hours', 'meeting, 6 hours', '6 hours', 'make it 6 hours', 'six hours', "it's the whole time"]) assert.match(await last(FIRST, 'nat', t), /Here's the plan:\nHangout, 6 hours\nWhen: Sat Jan 2 3pm-9pm\nNeed: Jo and Hanna\nLook right/, t);
  });
  test('"ok fine" accepts the plan', async () => { for (const t of ['ok fine', 'Ok, fine.', 'yeah thats fine ig', 'sure whatever']) assert.match(await last(FIRST, 'nat', t), /here's a start/, t); });
  test('"fine but ..." is still a change', async () => assert.match(await last(FIRST, 'nat', 'fine but make it 2 hours'), /Hangout, 2 hours/));
  test('a length that does not fit is said, never shortened', async () => { for (const t of ['make it 7 hours', '7 hours']) { const out = await chat(FIRST, 'nat', t, '2 hours'); assert.ok(out.some(x => /^7 hours doesn't fit/.test(x)), t); assert.match(out.at(-1), /Hangout, 2 hours/); } });
  test('a six hour plan can go all the way to picking times', async () => assert.match(await last(FIRST, 'nat', '6 hours', 'yes'), /^Great, Sat Jan 2 at 3pm/));
  test('hours on their own are still when, not how long', () => { for (const t of ['dinner from 3-9pm with Maya', 'dinner with Maya, im free from 3 to 9pm', 'going to dinner with Maya after 6']) assert.equal(parseKickoff(t, ['Maya']).stated, false, t); });
  test('a stated length wins over the hours', () => assert.equal(parseKickoff('2 hr dinner with Maya, can go from 3-9pm', ['Maya']).mins, 120));
  test('lengths in words', () => assert.deepEqual(['two hours', 'six hours', '10 hrs'].map(minutesIn), [120, 360, 600]));
  test('when AI misses it, the exact reading still counts', () => { const old = parseKickoff('dinner from 3-9pm with Maya', ['Maya']), text = 'it lasts from 3pm to 9pm', k = checkPlan({ guests: [{ name: 'Maya' }], mins: null, times: [] }, text, ['Maya'], mergePlan(old, text, ['Maya']), old); assert.equal(k.mins, 360); assert.equal(k.stated, true); });
});
