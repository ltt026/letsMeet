// Runs a whole group chat through the real texting code, several phones at once. A script is one line per step:
//   luke: 1 hr dinner friday with maya     someone texts the bot (the first name to speak is the organizer)
//   +maya                                  Maya opens the group link, picks her name and answers by text from then on
//   ~13h                                   time passes, with the nudges that would go out
//   {"intent": ...}                        what AI makes of the text above it. Without one, AI is down and the rules read it
import { createApp } from '../web/app.js';
import { openStore } from '../web/store.js';
process.env.TZ = 'UTC';
export const START = Date.UTC(2027, 0, 1, 18); // Fri Jan 1, noon in Chicago
export async function groupChat(script, { start = START, print = null } = {}) {
  let t = start, n = 0, answer = null, page = null; const log = [], got = {}, store = openStore(), phones = {};
  const note = (who, text) => { log.push({ who, text }); print?.(`${who.padEnd(12)} ${text.replace(/\n/g, '\n' + ' '.repeat(13))}`); };
  const texter = { number: '+1', genuine: () => true, read: e => e, send: async (chat, text) => { (got[chat] ??= []).push(text); note(`  -> ${chat}`, text); page = [...text.matchAll(/\/p\/[\w-]{16}(?!#)/g)].at(-1)?.[0] ?? page; } };
  const app = createApp({ store, texter, now: () => t, publicUrl: 'https://l.t', ai: async () => { const a = answer; answer = null; if (!a) throw new Error('down'); return a; } });
  const flush = async () => { await app.settled(); await app.textOut(); await app.settled(); };
  const text = async (chat, body) => { await app.fetch(new Request('https://l.t/texts/in', { method: 'POST', body: JSON.stringify({ chat, from: chat, text: body, id: 'm' + n++ }) })); await flush(); };
  const lines = script.split('\n').map(l => l.trim()).filter(Boolean), error = console.error; console.error = (m, ...x) => /AI failed/.test(m) || error(m, ...x);
  try {
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i]; let m;
      if (l[0] === '{') continue;
      if ((m = /^~(\d+)(m|h|d)$/.exec(l))) { note('--', l); const end = t + m[1] * { m: 6e4, h: 36e5, d: 864e5 }[m[2]]; while (t < end) { t = Math.min(end, t + 18e5); await app.sweep(); await flush(); } continue; }
      if (l[0] === '+') {
        const name = l.slice(1), post = async (what, body, cookie = '') => app.fetch(new Request(`https://l.t${page}/${what}`, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(body) }));
        const r = await post('join', { name }); if (!r.ok) { note(name, `(link) ${(await r.json()).error}`); continue; }
        const s = await (await app.fetch(new Request(`https://l.t${page}/state`, { headers: { cookie: r.headers.get('set-cookie').split(';')[0] } }))).json();
        note(name, '(opens the link)'); await flush(); await text(name.toLowerCase().split(' ')[0], s.texts.body); continue;
      }
      m = /^(\w+): (.*)$/.exec(l); answer = lines[i + 1]?.[0] === '{' ? JSON.parse(lines[i + 1]) : null; phones[m[1]] = true;
      const body = m[2].replaceAll('\\n', '\n'); note(m[1], body); await text(m[1], body); answer = null; t += 2e4;
    }
  } finally { console.error = error; }
  const id = store.chat(lines[0].split(':')[0])?.plan;
  return { log, got, state: id ? store.plan(id).s : null, last: who => got[who]?.at(-1) ?? '', all: who => (got[who] ?? []).join('\n---\n') };
}
