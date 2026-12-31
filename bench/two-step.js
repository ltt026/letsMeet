// Is it worth reading a text twice? Compares ways of combining the rules and two separate AI readings.
// node bench/two-step.js FOLDER   (needs replies-1/2.jsonl and plans-1/2.jsonl: {"id":"held-0","answer":{...}} per line)
import { existsSync, readFileSync } from 'node:fs'; import * as bot from '../core/engine.js'; import { checkPlan, checkReply, parseKickoff, read } from '../core/parser.js';
import { makeCast } from '../demo/cast.js'; import { BLOCK, statusAt } from '../core/scheduler.js';
const dir = process.argv[2], show = process.argv.includes('--show'), mon = bot.nextMonday(new Date(2026, 11, 30)), lines = f => readFileSync(f, 'utf8').trim().split('\n').map(l => JSON.parse(l));
const labels = f => lines(new URL(f, import.meta.url)), answers = f => existsSync(`${dir}/${f}`) ? new Map(lines(`${dir}/${f}`).map(o => [o.id, o.answer])) : new Map();
const SETUPS = { A: [[3, 19, 22], [4, 15, 17]], B: [[0, 10, 13], [1, 14, 18], [2, 18, 21]], C: [[1, 18, 21]] }, NAMES = ['Maya', 'Leo', 'Sam', 'Priya', 'Jordan'];

// What the app would do with one reading: what kind of answer it took it as, and which times it saved.
function outcome(r, answer) {
  const w = SETUPS[r.setup].map(([d, a, b]) => ({ start: bot.at(mon, d, a), end: bot.at(mon, d, b) })), s = bot.newState(makeCast(mon).map(p => ({ ...p, connected: false })), mon);
  Object.assign(s, { phase: 'asking', title: 'Project meeting', length: 36e5, options: w });
  for (const p of s.people) Object.assign(p, { invited: true, asked: p.organizer ? null : w, questions: 1, said: p.organizer ? w.map(x => ({ kind: 'free', firm: true, ...x })) : [] });
  const p = bot.person(s, 'maya'); if (bot.route(s, 'maya', r.text) !== 'read') return { got: 'question', by: 'rules', plain: true };
  const u = read(r.text, bot.context(s, p)); u.ai = !u.sure; let reply = u.reply, by = 'rules';
  if (answer !== undefined && (u.ai || answer.force)) { by = 'ai'; try { reply = checkReply(answer.force ?? answer); } catch { return { got: 'ask', by }; } } else if (u.ai) return { got: 'needs ai', by };
  let got = { yes: 'answer', no: 'answer', times: 'answer', unclear: 'ask' }[reply.intent] || reply.intent; if (reply.about) got = 'question';
  if (got === 'suggest') got = reply.times.some(t => t.kind === 'busy') ? 'answer' : 'ask';
  bot.reply(s, 'maya', reply); if (got !== 'answer') return { got, by, plain: u.plain };
  const saved = {}; w.forEach((x, i) => { const h = []; for (let t = x.start; t < x.end; t += BLOCK) if (['yes', 'maybe'].includes(statusAt(p, t, BLOCK))) h.push(bot.place(t).hour); if (h.length > 1) saved[i + 1] = [h[0], h.at(-1) + 0.5]; });
  return { got, by, plain: u.plain, saved: JSON.stringify(saved) };
}
const usable = r => JSON.stringify(Object.fromEntries(Object.entries(r.works ?? {}).map(([k, [a, b]]) => [k, [Math.ceil(a * 2) / 2, Math.floor(b * 2) / 2]])));
const right = (r, o) => o.got === 'answer' ? (r.expect === 'answer' && o.saved === usable(r)) || (r.expect === 'out' && o.saved === '{}') : o.got === r.expect || (o.got === 'ask' && r.expect === 'question') || (o.got === 'out' && r.expect === 'answer' && usable(r) === '{}');
const same = (a, b) => a.got === b.got && a.saved === b.saved, ASK = { got: 'ask' };
const pct = (n, d) => `${Math.round(n / d * 100)}%`.padStart(4);
function table(title, rows, ways, judge) {
  console.log(`\n${title}`); console.log('  ' + 'way'.padEnd(46), 'right', ' asks', 'wrong, no warning', ' AI calls');
  for (const [name, f] of Object.entries(ways)) {
    let ok = 0, ask = 0, bad = 0, calls = 0;
    for (const r of rows) { const { o, n } = f(r); calls += n; const j = judge(r, o); j === 'right' ? ok++ : j === 'ask' ? ask++ : (bad++, show && r.set === 'dev' && console.log('     WRONG', r.text, JSON.stringify(o), 'want', r.expect ?? '', r.works ? usable(r) : '')); }
    console.log('  ' + name.padEnd(46), pct(ok, rows.length), pct(ask, rows.length), `${pct(bad, rows.length)} (${bad})`.padEnd(17), (calls / rows.length).toFixed(2).padStart(6));
  }
}
const a1 = answers('replies-1.jsonl'), a2 = answers('replies-2.jsonl'), a3 = answers('replies-check.jsonl');
for (const set of ['dev', 'held']) {
  const rows = labels(`replies-${set}.jsonl`).map((r, i) => ({ ...r, set, id: `${set}-${i}` })).map(r => { const rules = outcome(r), one = outcome(r, { force: a1.get(r.id) }), two = outcome(r, { force: a2.get(r.id) }), chk = a3.size ? outcome(r, { force: a3.get(r.id) }) : null; return { ...r, rules, one, two, chk, sure: rules.got !== 'needs ai' }; });
  const both = (x, y) => same(x, y) ? x : ASK;
  table(`Replies, ${set} (${rows.length})`, rows, {
    'Now: AI reads all but the plainest replies': r => ({ o: r.rules.plain ? r.rules : r.one, n: r.rules.plain ? 0 : 1 }),
    'Before: rules when sure, else one AI read': r => ({ o: r.sure ? r.rules : r.one, n: r.sure ? 0 : 1 }),
    'One AI read for everything': r => ({ o: r.one, n: 1 }),
    'Rules when sure, else two reads must agree': r => ({ o: r.sure ? r.rules : both(r.one, r.two), n: r.sure ? 0 : 2 }),
    'Rules double-checked by AI, else one read': r => ({ o: r.sure ? both(r.rules, r.one) : r.one, n: 1 }),
    'Rules double-checked, else two must agree': r => ({ o: r.sure ? both(r.rules, r.one) : both(r.one, r.two), n: r.sure ? 1 : 2 }),
    ...(a3.size ? { 'Rules when sure, else read then checked': r => ({ o: r.sure ? r.rules : both(r.one, r.chk), n: r.sure ? 0 : 2 }), 'Rules double-checked, else read then checked': r => ({ o: r.sure ? both(r.rules, r.one) : both(r.one, r.chk), n: r.sure ? 1 : 2 }) } : {}),
  }, (r, o) => right(r, o) ? 'right' : o.got === 'ask' ? 'ask' : 'wrong');
}
const p1 = answers('plans-1.jsonl'), p2 = answers('plans-2.jsonl'), set = x => String([...x].sort());
const form = k => { const l = k.limits[0]; return { mins: k.stated ? k.mins : null, invited: set(k.invited), optional: set(k.optional), unknown: set(k.unknown.map(x => x.toLowerCase())), days: k.limits.length ? set(new Set(k.limits.map(x => x.day))) : '0,1,2,3,4', from: l?.from ?? 9, to: l?.to ?? 22 }; };
const planRight = (r, k) => { const f = form(k); return f.mins === r.mins && f.invited === set(r.invited) && f.optional === set(r.optional) && f.unknown === set(r.unknown.map(x => x.toLowerCase())) && f.days === set(r.days ?? [0, 1, 2, 3, 4]) && f.from === (r.from ?? 9) && (f.to === (r.to ?? 22) || (r.to - r.from === (r.mins ?? 60) / 60 && f.to - f.from === 1)); };
for (const s of ['dev', 'held']) {
  const read = (r, m) => { const rules = parseKickoff(r.text, NAMES); try { return checkPlan(m.get(r.id), r.text, NAMES, rules); } catch { return rules; } };
  const rows = labels(`kickoffs-${s}.jsonl`).map((r, i) => ({ ...r, set: s, id: `${s}-${i}` })).map(r => ({ ...r, rules: parseKickoff(r.text, NAMES), one: read(r, p1), two: read(r, p2) })), key = k => JSON.stringify(form(k));
  table(`First texts, ${s} (${rows.length})`, rows, {
    'Rules only': r => ({ o: r.rules, n: 0 }), 'Now: one AI read': r => ({ o: r.one, n: 1 }),
    'Two reads must agree, else point out the doubt': r => ({ o: key(r.one) === key(r.two) ? r.one : ASK, n: 2 }),
    'AI and rules must agree, else point out the doubt': r => ({ o: key(r.one) === key(r.rules) ? r.one : ASK, n: 1 }),
  }, (r, o) => o === ASK ? 'ask' : planRight(r, o) ? 'right' : 'wrong');
}
