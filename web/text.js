// Real texts, through Linq (iMessage, falling back to RCS or SMS). The rest of the app only sees send() and read(), so another
// company can be swapped in here. Without LINQ_API_KEY, LINQ_NUMBER and LINQ_WEBHOOK_SECRET it returns null and texting is off.
// Docs: https://docs.linqapp.com/channel/imessage/guides/webhooks
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';

export function makeTexter({ key = process.env.LINQ_API_KEY, number = process.env.LINQ_NUMBER, secret = process.env.LINQ_WEBHOOK_SECRET, fetch: send = fetch, base = 'https://api.linqapp.com/api/partner/v3', timeout = 10000 } = {}) {
  if (!key || !number || !secret) return null;
  const sign = Buffer.from(secret.trim().replace(/^whsec_/, ''), 'base64');
  return {
    number: number.replace(/[^\d+]/g, ''),
    // once: the same for every try of one message, so a retry after a lost answer isn't delivered twice.
    async send(chat, text, once = randomUUID()) {
      const res = await send(`${base}/chats/${encodeURIComponent(chat)}/messages`, { method: 'POST', signal: AbortSignal.timeout(timeout), headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json', 'idempotency-key': once }, body: JSON.stringify({ message: { parts: [{ type: 'text', value: text }] } }) });
      if (!res.ok) throw Object.assign(new Error(`texting said ${res.status}`), { status: res.status });
    },
    // Is this webhook really from them? raw has to be the exact body that arrived.
    genuine(headers, raw, now) {
      const id = headers.get('webhook-id'), at = headers.get('webhook-timestamp'), given = headers.get('webhook-signature') ?? '';
      if (!id || !/^\d+$/.test(at ?? '') || Math.abs(now / 1000 - at) > 300) return false;
      const want = createHmac('sha256', sign).update(`${id}.${at}.${raw}`).digest();
      return given.split(' ').some(g => { const got = Buffer.from(g.replace(/^v1,/, ''), 'base64'); return g.startsWith('v1,') && got.length === want.length && timingSafeEqual(got, want); });
    },
    // A text someone sent the bot, or null for anything else (delivery receipts, group chats, our own messages).
    read(event) {
      const d = event?.data; if (event?.event_type !== 'message.received' || !d?.chat?.id || d.direction === 'outbound' || d.chat.is_group) return null;
      const text = (Array.isArray(d.parts) ? d.parts : []).filter(p => p?.type === 'text' && typeof p.value === 'string').map(p => p.value).join('\n').trim();
      return { chat: String(d.chat.id), from: String(d.sender_handle?.handle ?? ''), text: text || '\uFFFC', id: String(d.id ?? event.event_id) }; // U+FFFC: a picture or sticker with no words
    },
  };
}
