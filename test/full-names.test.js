// The "PR debrief" conversation, from a real phone on 1 January 2027.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../web/app.js';
import { openStore } from '../web/store.js';
import { peopleIn } from '../core/parser.js';
import { openings } from '../core/scheduler.js';
process.env.TZ = 'UTC';
const PLAN = 'hi 2hr 30 min pr debrief tmrw', SPLIT = ['2hr 30 min debrief tmrw with apurva, sistla, isaac and lee', 'luke'], BOTH = /Need: Apurva Sistla and Isaac Lee\n/;
function phone(ai = null) {
  let n = 0; const out = [], texter = { number: '+1', genuine: () => true, read: e => e, send: async (chat, text) => { out.push(text); } };
  const app = createApp({ store: openStore(), texter, ai: ai && (async prompt => ai(JSON.parse(/Their (?:text|message): (.*)$/s.exec(prompt)[1]))), now: () => Date.UTC(2027, 0, 1, 18), publicUrl: 'https://l.t' });
  const say = async (...texts) => { for (const text of texts) { await app.fetch(new Request('https://l.t/texts/in', { method: 'POST', body: JSON.stringify({ chat: 'a', from: 'a', text, id: 'm' + n++ }) })); await app.settled(); } return out.at(-1); };
  say.page = async name => { // answers from the web page, like a friend with the link
    const path = /\/p\/[\w-]{16}/.exec(out.join(' '))[0], post = async (what, body, cookie = '') => { const r = await app.fetch(new Request(`https://l.t${path}/${what}`, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(body) })); return { cookie: r.headers.get('set-cookie')?.split(';')[0], b: await r.json() }; };
    const { cookie } = await post('join', { name }); return async text => { const r = await post('say', { text }, cookie); await app.textOut(); await app.settled(); return r.b; };
  };
  return say;
}
describe('Full names', () => {
  test('two lowercase full names are two people', async () => assert.match(await phone()(PLAN, 'apurva sistla and isaac lee', 'luke'), BOTH));
  test('which words make one person', () => { for (const [t, want] of [['with maya chen and leo park tomorrow', ['Maya Chen', 'Leo Park']], ['with maya leo sam', ['Maya', 'Leo', 'Sam']], ['with maya leo and sam', ['Maya', 'Leo', 'Sam']], ['with maya leo', ['Maya', 'Leo']], ['with Maya Chen and leo', ['Maya Chen', 'Leo']]]) assert.deepEqual(peopleIn(t), want, t); });
  test('a correction puts split names back together', async () => { for (const t of ['no, apurva sistla and isaac lee are two diff ppl', 'apurva sistla and isaac lee']) { const say = phone(); assert.match(await say(...SPLIT), /Need: Apurva, Sistla, Isaac and Lee/); assert.match(await say(t), BOTH, t); } });
  test('taking two people off does not join them', async () => assert.doesNotMatch(await phone()(...SPLIT, "apurva sistla don't have to come"), /Apurva Sistla/));
  test('the form is taken word for word', async () => { const r = await phone()(...SPLIT, 'What: PR debrief\nHow long: 2 hr 30 min\nNeed: Apurva Sistla, Isaac Lee\nIf they can: \nWhen: Sat Jan 2\nWhere: Fondy 302'); assert.match(r, BOTH); assert.match(r, /Where: Fondy 302/); });
  test('the form still takes first names and new people', async () => assert.match(await phone()('1 hr lunch tmrw with Maya Chen and Leo Park', 'luke', 'What: Lunch\nHow long: 1 hour\nNeed: Maya, Priya\nIf they can: Leo Park\nWhen: Sat Jan 2'), /Need: Maya Chen and Priya\nIf they can: Leo Park\n/));
});
describe('The rest of it', () => {
  test('"yes it’s right" is a yes', async () => { for (const t of ['yes it’s right', "yes, it's right", 'it looks good', 'everything looks right', 'yep thats correct']) assert.match(await phone()(...SPLIT, t), /here's a start/, t); });
  test('"not right" is not', async () => { for (const t of ['its not right', 'that isn’t right']) assert.doesNotMatch(await phone()(...SPLIT, t), /here's a start/, t); });
  test('2:15 to 6 stays 2:15 to 6, all the way to a set time', async () => {
    const day = { day: 0, from: 14.25, to: 18 }, say = phone(text => /slot/.test(text) ? { intent: 'times', times: [{ kind: 'busy', day: 0, from: 9, to: 22 }] } : /2:15/.test(text) ? { intent: 'suggest', times: [{ kind: 'free', ...day }] } : { title: 'PR debrief', mins: 150, guests: [{ name: 'Maya' }], times: [], dates: [{ from: '2027-01-02', to: '2027-01-02' }] });
    assert.match(await say('2hr 30 min debrief tmrw with Maya', 'luke', 'yes', "i can't do that time slot", 'anytime 2:15-6pm'), /from 2:15pm to 6pm instead/);
    const maya = await say.page('Maya'), v = await maya('after 3:30 works'); assert.match(JSON.stringify(v), /3:30pm/); assert.match(await say(), /Locked in: Sat Jan 2 at 3:30pm/);
  });
  test('odd starts keep their own start and then use half hours', () => { const M = 6e4, D = Date.UTC(2027, 0, 2), w = { start: D + 855 * M, end: D + 1080 * M }; assert.deepEqual(openings({ people: [{ id: 'a', required: true, calendar: [], said: [] }], windows: [w], length: 150 * M }), [w]); });
  test('the first times question says how to answer', async () => assert.match(await phone()(...SPLIT, 'yes'), /like "after 2" or "3-6pm"/));
  test('and that answer works', async () => assert.match(await phone()(...SPLIT, 'yes', '3-6pm'), /group chat/));
});
