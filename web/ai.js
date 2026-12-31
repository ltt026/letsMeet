// The only place that calls Claude. The key stays on the server, and callers get back parsed JSON or an error, never the model's words.
// Without ANTHROPIC_API_KEY it returns null and the plain rules do the reading.
export function makeAI({ key = process.env.ANTHROPIC_API_KEY, model = process.env.AI_MODEL || 'claude-haiku-5-5', fetch: send = fetch, timeout = 8000 } = {}) {
  if (!key) return null;
  return async prompt => {
    const res = await send('https://api.anthropic.com/v1/messages', { method: 'POST', signal: AbortSignal.timeout(timeout), headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model, max_tokens: 600, messages: [{ role: 'user', content: prompt }] }) });
    if (!res.ok) throw new Error(`AI ${res.status}`);
    const text = (await res.json()).content?.filter(b => b.type === 'text').map(b => b.text).join('') ?? '';
    return JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
  };
}
