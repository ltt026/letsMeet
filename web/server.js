// Runs the web version: node web/server.js. Settings: PORT, DATA (database file), APP_SECRET, ANTHROPIC_API_KEY, TRUST_PROXY, INSECURE_COOKIES, and for email MAIL_USER, MAIL_PASS and PUBLIC_URL (see .env.example).
process.env.TZ = 'UTC'; // the engine keeps every plan in its own clock, see core/zone.js
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { makeAI, watchedAI } from './ai.js';
import { makeMailer } from './mail.js';
import { makeTexter, watched } from './text.js';
import { openStore } from './store.js';

const at = f => readFileSync(new URL(f, import.meta.url)), page = at('./public/index.html'), plan = at('./public/plan.html');
const files = { '/style.css': ['text/css', at('./public/style.css')], '/home.js': ['text/javascript', at('./public/home.js')], '/plan.js': ['text/javascript', at('./public/plan.js')], '/core/calendar.js': ['text/javascript', at('../core/calendar.js')] };
const HTML = { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'", 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff', 'cache-control': 'no-cache' };

// Browsers keep a copy and ask if it's still right, so a page that hasn't changed costs a few bytes.
const tags = new Map(), tag = body => { if (!tags.has(body)) tags.set(body, `"${createHash('sha256').update(body).digest('base64url').slice(0, 22)}"`); return tags.get(body); };
const file = (req, res, headers, body) => { const etag = tag(body), same = (req.headers['if-none-match'] ?? '').split(/, ?/).some(t => t.replace(/^W\//, '') === etag); res.writeHead(same ? 304 : 200, { ...headers, etag }); res.end(same ? undefined : body); };

export function serve({ port = +process.env.PORT || 3000, data = process.env.DATA || 'letsmeet.db', secure = !process.env.INSECURE_COOKIES, trust = !!process.env.TRUST_PROXY, ...more } = {}) {
  const store = openStore(data), app = createApp({ store, ai: process.env.SHOW_TEXTS ? watchedAI(makeAI()) : makeAI(), mail: makeMailer(), texter: process.env.SHOW_TEXTS ? watched(makeTexter()) : makeTexter(), zone: process.env.ZONE || 'America/Chicago', publicUrl: (process.env.PUBLIC_URL || `http://localhost:${port}`).replace(/\/$/, ''), secret: process.env.APP_SECRET, secure, ...more });
  const server = createServer(async (req, res) => {
    try {
      const path = req.url.split('?')[0], get = req.method === 'GET' || req.method === 'HEAD';
      if (get && files[path]) return file(req, res, { 'content-type': files[path][0] + '; charset=utf-8', 'x-content-type-options': 'nosniff', 'cache-control': 'no-cache' }, files[path][1]);
      if (get && path === '/') return file(req, res, HTML, page);
      if (get && path === '/healthz') { res.writeHead(200); return res.end('ok'); }
      if (get && /^\/p\/[\w-]{16}$/.test(path)) return file(req, res, { ...HTML, 'x-robots-tag': 'noindex' }, plan);
      const parts = []; let size = 0; for await (const c of req) { size += c.length; if (size > 100000) { res.writeHead(413, { connection: 'close' }); return res.end(); } parts.push(c); }
      const ip = (trust && req.headers['x-forwarded-for']?.split(',').at(-1).trim()) || req.socket.remoteAddress;
      const out = await app.fetch(new Request(`${secure ? 'https' : 'http'}://${req.headers.host || 'localhost'}${req.url}`, { method: req.method, headers: Object.entries(req.headers).filter(([, v]) => typeof v === 'string'), body: get ? undefined : Buffer.concat(parts) }), ip);
      res.writeHead(out.status, Object.fromEntries(out.headers)); res.end(Buffer.from(await out.arrayBuffer()));
    } catch (e) { console.error(e?.message); if (!res.headersSent) res.writeHead(400); res.end(); }
  });
  const timer = setInterval(() => app.sweep().catch(e => console.error('sweep', e?.message)), 60e3);
  let sending = false; const post = setInterval(async () => { if (sending) return; sending = true; try { await app.textOut(); await app.mailOut(); } catch (e) { console.error('sending', e?.message); } sending = false; }, 2e3);
  server.listen(port);
  return { server, app, store, close: () => { clearInterval(timer); clearInterval(post); server.close(); store.close(); } };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) { const { server, close } = serve(); for (const s of ['SIGTERM', 'SIGINT']) process.once(s, () => { close(); process.exit(0); }); server.on('listening', () => console.log(`letsMeet on http://localhost:${server.address().port}, email ${process.env.MAIL_USER && process.env.MAIL_PASS ? `on, links go to ${process.env.PUBLIC_URL || 'localhost only'}` : 'off'}, texting ${makeTexter() ? 'on' : 'off'}, AI ${makeAI() ? 'on' : 'off'}`)); }
