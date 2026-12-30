// Estimated API cost, as if every AI-read text went to Claude Haiku 5.5.
// Prices per million tokens, checked Dec 30 2026: https://platform.claude.com/docs/en/about-claude/pricing
export const RATE = { model: 'Claude Haiku 5.5', input: 0.10, output: 0.50 };
const tokens = s => Math.ceil(s.length / 3.5); // rough: a real app should record the usage the API returns
export const usage = (prompt, answer) => ({ calls: 1, input: tokens(prompt), output: tokens(answer) });
export const plus = (a, b) => ({ calls: a.calls + b.calls, input: a.input + b.input, output: a.output + b.output });
export const NONE = { calls: 0, input: 0, output: 0 };
export const dollars = u => (u.input * RATE.input + u.output * RATE.output) / 1e6;
export const money = d => d === 0 ? '$0' : d < 0.0001 ? 'under $0.0001' : d < 0.01 ? '$' + d.toFixed(4) : '$' + d.toFixed(2);
