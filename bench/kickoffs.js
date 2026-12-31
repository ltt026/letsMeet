// Scores parseKickoff against labelled first texts. node bench/kickoffs.js dev|held [--show]
// --prompts FILE writes the prompts; --answers FILE scores a model's answers ({"id","answer"} per line).
import { readFileSync, writeFileSync } from 'node:fs'; import { buildPlanPrompt, checkPlan, parseKickoff } from '../core/parser.js';
const arg = n => process.argv[process.argv.indexOf(n) + 1], has = n => process.argv.includes(n);
const set = process.argv[2] || 'held', show = process.argv.includes('--show');
const rows = readFileSync(new URL(`kickoffs-${set}.jsonl`, import.meta.url), 'utf8').trim().split('\n').map(l => JSON.parse(l));
const same = (a, b) => String([...a].sort()) === String([...b].sort()), names = ['Maya', 'Leo', 'Sam', 'Priya', 'Jordan'], ok = {}; let all = 0;
if (has('--prompts')) { writeFileSync(arg('--prompts'), rows.map((r, id) => JSON.stringify({ id, prompt: buildPlanPrompt(r.text, names) })).join('\n') + '\n'); console.log(rows.length, 'prompts written'); process.exit(); }
const answers = has('--answers') ? new Map(readFileSync(arg('--answers'), 'utf8').trim().split('\n').map(l => { const o = JSON.parse(l); return [o.id, o.answer]; })) : null;
for (const [id, r] of rows.entries()) {
  let k = parseKickoff(r.text, names); if (answers) try { k = checkPlan(answers.get(id), r.text, names, k); } catch { /* unusable: the app falls back to the rules too */ }
  const days = k.limits.length ? [...new Set(k.limits.map(l => l.day))] : null, l = k.limits[0];
  const got = { length: (k.stated ? k.mins : null) === r.mins, invited: same(k.invited, r.invited), optional: same(k.optional, r.optional), unknown: same(k.unknown, r.unknown),
    days: same(days && days.length < 5 ? days : [0, 1, 2, 3, 4], r.days ?? [0, 1, 2, 3, 4]),
    // An exact start is stored as one hour; the real length is applied when the plan starts.
    hours: (l?.from ?? 9) === (r.from ?? 9) && ((l?.to ?? 22) === (r.to ?? 22) || (l && l.to - l.from === 1 && r.to - r.from === (r.mins ?? 60) / 60)) };
  for (const f in got) ok[f] = (ok[f] || 0) + got[f];
  const good = Object.values(got).every(Boolean); all += good;
  if (show && !good) console.log(Object.keys(got).filter(f => !got[f]).join(','), '|', r.text, '\n   want', JSON.stringify(r), '\n   got ', JSON.stringify({ mins: k.stated ? k.mins : null, invited: k.invited, optional: k.optional, unknown: k.unknown, days, from: l?.from, to: l?.to }));
}
const pct = n => Math.round(n / rows.length * 100) + '%';
console.log(`${set}: ${rows.length} texts, everything right ${pct(all)} |`, Object.entries(ok).map(([f, n]) => `${f} ${pct(n)}`).join(', '));
