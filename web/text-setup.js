// Tells Linq where to send incoming texts: npm run text-setup. Run it again whenever PUBLIC_URL changes.
const { LINQ_API_KEY: key, PUBLIC_URL: url } = process.env;
if (!key || !/^https:/.test(url ?? '')) { console.log('Put LINQ_API_KEY and an https PUBLIC_URL (your tunnel address) in .env first.'); process.exit(1); }
const res = await fetch('https://api.linqapp.com/api/partner/v3/webhook-subscriptions', { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify({ target_url: `${url.replace(/\/$/, '')}/texts/in?version=2026-02-03`, subscribed_events: ['message.received'] }) });
const body = await res.text(), secret = /whsec_[\w+/=-]+/.exec(body)?.[0];
if (!res.ok) { console.log(`Linq said ${res.status}: ${body.slice(0, 400)}`); process.exit(1); }
console.log(secret ? `Done. Put this in .env, then restart the app. It's only shown once:\n\nLINQ_WEBHOOK_SECRET=${secret}` : `Done, but I couldn't find the secret in their answer. Look for it here:\n${body}`);
