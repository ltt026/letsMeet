// From the second conversation with real people, on 1 January 2027.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../web/app.js';
import { openStore } from '../web/store.js';
process.env.TZ = 'UTC';
const ROBLOX = '4 hours of roblox with hanna and natalie';
// ai: what the model answers, by what the newest text says.
function phone(ai = null) {
  let n = 0; const out = [], texter = { number: '+1', genuine: () => true, read: e => e, send: async (_, text) => { out.push(text); } };
  const app = createApp({ store: openStore(), texter, ai: ai && (async prompt => ai(JSON.parse(/Their text: (.*)$/s.exec(prompt)?.[1] ?? '""'))), now: () => Date.UTC(2027, 0, 1, 18), publicUrl: 'https://l.t' });
  return async (...texts) => { for (const text of texts) { await app.fetch(new Request('https://l.t/texts/in', { method: 'POST', body: JSON.stringify({ chat: 'a', from: 'a', text, id: 'm' + n++ }) })); await app.settled(); } return out.at(-1); };
}
describe('The second round of real texts', () => {
  test('finishing the plan instead of giving a name', async () => {
    for (const t of ['on friday', 'friday', 'oh on friday', 'wait, actually friday', 'on fri']) { const say = phone(); assert.match(await say(ROBLOX, t), /^Got that too\. And what name/, t); assert.match(await say('Joyce'), /, 4 hours\nWhen: Fri Jan 8\nNeed: Hanna and Natalie/, t); }
  });
  test('adding someone instead of giving a name', async () => { const say = phone(); await say(ROBLOX, 'and also with leo'); assert.match(await say('joyce'), /Need: Hanna, Natalie and Leo/); });
  test('a name and the rest together', async () => { for (const t of ['joyce, on friday', 'joyce on friday', "i'm joyce, friday"]) assert.match(await phone()(ROBLOX, t), /, 4 hours\nWhen: Fri Jan 8\nNeed: Hanna and Natalie/, t); });
  test('names that look like days or months are still names', async () => { for (const t of ['Sunny', 'Monica', 'Jun', 'April', 'Frida', 'May', 'Sat', 'squirrellover67', "I'm Wed"]) assert.match(await phone()(ROBLOX, t), /^Here's the plan/, t); });
  test('a whole new plan instead of a name replaces the first', async () => { const say = phone(); assert.match(await say(ROBLOX, '1 hr dinner tomorrow with leo'), /I'll use that one/); assert.match(await say('joyce'), /Dinner, 1 hour\nWhen: Sat Jan 2 after 5pm\nNeed: Leo/); });
  test('changing the day or hours keeps the length, whether or not AI repeats it', async () => {
    const guests = [{ name: 'Hanna' }, { name: 'Natalie' }], ai = text => /roblox/.test(text) ? { title: 'Roblox session', mins: 240, guests, times: [] } : { title: 'Roblox session', mins: null, guests, times: [{ day: 4, from: 14, to: 18 }] };
    for (const a of [null, ai]) assert.match(await phone(a)(ROBLOX, 'joyce', 'friday 2-6pm'), /, 4 hours\nWhen: Fri Jan 8 2pm-6pm\nNeed: Hanna and Natalie\nLook right/);
  });
  test('a week to choose from does not read like a week-long plan', async () => assert.match(await phone()(ROBLOX, 'joyce'), /When: sometime Sat Jan 2 to Fri Jan 8/));
  test('no thumbs up to a strange text after cancelling', async () => {
    const say = phone(text => /bomb/.test(text) ? { intent: 'chat', times: [] } : { intent: 'chat', guests: [{ name: 'Hanna' }, { name: 'Natalie' }], times: [], mins: 240, title: 'Roblox' });
    assert.match(await say(ROBLOX, 'joyce', 'cancel'), /^Cancelled/); const r = await say('claude bomb luke'); assert.doesNotMatch(r, /👍/); assert.match(r, /cancelled\. To plan something new/); assert.equal(await say('thanks'), '👍');
  });
});
