// The only place that calls Claude. The key stays on the server, and callers get back parsed JSON or an error, never the model's words.
// Claude thinks before answering unless told otherwise, and that counts towards max_tokens, so effort is low and the cap leaves room for it.
// Without ANTHROPIC_API_KEY it returns null and the plain rules do the reading.
export function makeAI({ key = process.env.ANTHROPIC_API_KEY, model = process.env.AI_MODEL || 'claude-haiku-5-5', fetch: send = fetch, timeout = 8000 } = {}) {
  if (!key) return null;
  return async prompt => {
    const res = await send('https://api.anthropic.com/v1/messages', { method: 'POST', signal: AbortSignal.timeout(timeout), headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model, max_tokens: 4000, output_config: { effort: 'low' }, messages: [{ role: 'user', content: prompt }] }) });
    if (!res.ok) throw new Error(`AI ${res.status}`);
    const out = await res.json(); if (['max_tokens', 'refusal'].includes(out.stop_reason)) throw new Error(`AI stopped early: ${out.stop_reason}`);
    const text = out.content?.filter(b => b.type === 'text').map(b => b.text).join('') ?? '';
    try { return JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)); } catch { throw new Error("AI didn't send JSON"); } // the parser's own error would quote the text into the logs
  };
}

// Prints each AI call while you test: npm run watch. Says how long it took and what it made of the text, or why it failed.
export function watchedAI(ai, { print = console.log, clock = Date.now } = {}) {
  if (!ai) return ai;
  return async prompt => {
    const start = clock(), took = () => `${((clock() - start) / 1000).toFixed(1)}s`;
    try { const out = await ai(prompt); print(`\n    AI read it in ${took()}: ${JSON.stringify(out).replace(/[\u007f-\u009f]/g, '')}`); return out; }
    catch (e) { print(`\n    AI FAILED after ${took()}: ${e.message}`); throw e; }
  };
}
