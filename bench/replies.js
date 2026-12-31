// Scores how replies are read against labelled texts. node bench/replies.js dev|held [--show]
// --prompts FILE writes the prompts for texts the rules pass on; --answers FILE scores a model's answers to them.
// Each text goes through the real conversation, then the times saved are compared with the label.
import { readFileSync, writeFileSync } from 'node:fs'; import { buildPrompt, checkReply, read } from '../core/parser.js'; import * as bot from '../core/engine.js'; import { makeCast } from '../demo/cast.js'; import { BLOCK, statusAt } from '../core/scheduler.js';
const set = process.argv[2] || 'held', show = process.argv.includes('--show'), mon = bot.nextMonday(new Date(2026, 11, 30));
const SETUPS = { A: [[3, 19, 22], [4, 15, 17]], B: [[0, 10, 13], [1, 14, 18], [2, 18, 21]], C: [[1, 18, 21]] };
const rows = readFileSync(new URL(`replies-${set}.jsonl`, import.meta.url), 'utf8').trim().split('\n').map(l => JSON.parse(l)), count = { right: 0, wrong: 0, ai: 0 }, by = {};
const arg = n => process.argv[process.argv.indexOf(n) + 1], out = process.argv.includes('--prompts') ? [] : null, model = { right: 0, wrong: 0, bad: 0 };
const answers = process.argv.includes('--answers') ? new Map(readFileSync(arg('--answers'), 'utf8').trim().split('\n').map(l => { try { const o = JSON.parse(l); return [o.id, o.answer]; } catch { return [null]; } })) : null;
for (const [id, r] of rows.entries()) {
  const w = SETUPS[r.setup].map(([d, a, b]) => ({ start: bot.at(mon, d, a), end: bot.at(mon, d, b) }));
  const s = bot.newState(makeCast(mon).map(p => ({ ...p, connected: false })), mon);
  Object.assign(s, { phase: 'asking', title: 'Project meeting', length: 36e5, options: w });
  for (const p of s.people) Object.assign(p, { invited: true, asked: p.organizer ? null : w, questions: 1, said: p.organizer ? w.map(x => ({ kind: 'free', firm: true, ...x })) : [] });
  const p = bot.person(s, 'maya'); let got = 'question', ai = false; // handled as a command, like "who's coming"
  if (bot.route(s, 'maya', r.text) === 'read') { const u = read(r.text, bot.context(s, p)); ai = !u.sure; let m = null; if (ai && out) out.push({ id, prompt: buildPrompt(r.text, bot.context(s, p)) }); if (ai && answers) { try { m = checkReply(answers.get(id)); } catch { model.bad++; } } if (!ai || m) { if (m) u.reply = m; got = { yes: 'answer', no: 'answer', times: 'answer', unclear: 'ask', suggest: u.reply.times.some(t => t.kind === 'busy') ? 'answer' : 'ask' }[u.reply.intent] || u.reply.intent; if (u.reply.about) got = 'question'; bot.reply(s, 'maya', u.reply); } }
  let ok = got === r.expect || (got === 'out' && r.expect === 'answer' && !Object.keys(r.works).length) || (got === 'answer' && r.expect === 'out' && !w.some(x => statusAt(p, x.start, BLOCK) === 'yes')), saved = null;
  if (got === 'answer') {
    saved = {}; w.forEach((x, i) => { const h = []; for (let t = x.start; t < x.end; t += BLOCK) if (['yes', 'maybe'].includes(statusAt(p, t, BLOCK))) h.push(bot.place(t).hour); if (h.length > 1) saved[i + 1] = [h[0], h.at(-1) + 0.5]; });
    // Plans start on the half hour, so 3:45 to 5 can only be used as 4 to 5.
    const usable = Object.fromEntries(Object.entries(r.works ?? {}).map(([k, [a, b]]) => [k, [Math.ceil(a * 2) / 2, Math.floor(b * 2) / 2]]));
    if (r.expect === 'answer') ok = JSON.stringify(saved) === JSON.stringify(usable);
  }
  if (ai && answers) { if (r.expect === 'question' && got === 'ask') ok = true; model[ok ? 'right' : 'wrong']++; if (show && !ok) console.log('MODEL', r.setup, '|', r.text, '| want', r.expect, JSON.stringify(r.works ?? ''), '| got', got, JSON.stringify(saved ?? ''), '|', JSON.stringify(answers.get(id))); }
  const k = ai ? 'ai' : ok ? 'right' : 'wrong'; count[k]++; ((by[r.expect] ??= { right: 0, wrong: 0, ai: 0 })[k])++;
  if (show && !answers && k !== 'right') console.log(k.toUpperCase().padEnd(5), r.setup, '|', r.text, '| want', r.expect, JSON.stringify(r.works ?? ''), ai ? '' : `| got ${got} ${JSON.stringify(saved ?? '')}`);
}
const pct = (n, d = rows.length) => Math.round(n / d * 100) + '%';
console.log(`${set}: ${rows.length} replies | rules right ${pct(count.right)}, rules wrong ${pct(count.wrong)}, sent to AI ${pct(count.ai)} | when the rules answer, they're right ${pct(count.right, count.right + count.wrong)}`);
for (const [k, v] of Object.entries(by)) console.log(' ', k.padEnd(9), JSON.stringify(v));
if (out) { writeFileSync(arg('--prompts'), out.map(o => JSON.stringify(o)).join('\n') + '\n'); console.log(out.length, 'prompts written'); }
if (answers) console.log(`model: right ${model.right}, wrong ${model.wrong}, unusable ${model.bad} | rules and model together ${pct(count.right + model.right)}`);
