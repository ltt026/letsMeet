// Pure scheduling logic. No LLM, no UI, no clock. All times are UTC epoch milliseconds.
//
// person: { id, required, calendar: [{start,end}], said: [{kind,start,end,firm}] }
//   kind "free" | "busy" | "avoid" (can make it, would rather not). Later statements win.
//   A calendar event beats a "free" statement unless that statement is firm.
export const BLOCK = 30 * 60e3;

function blockStatus(p, t) {
  for (let i = p.said.length - 1; i >= 0; i--) {
    const s = p.said[i];
    if (s.start <= t && t < s.end) {
      if (s.kind === 'busy') return 'no';
      if (s.firm) return s.kind === 'avoid' ? 'maybe' : 'yes';
      if (onCalendar(p, t)) return 'no';
      return s.kind === 'avoid' ? 'maybe' : 'yes';
    }
  }
  return onCalendar(p, t) ? 'no' : 'unknown';
}
const onCalendar = (p, t) => p.calendar.some(e => e.start < t + BLOCK && e.end > t);

// "yes" | "maybe" | "no" | "unknown". An empty calendar is "unknown", never "yes".
export function statusAt(p, start, length) {
  const seen = new Set();
  for (let t = start; t < start + length; t += BLOCK) seen.add(blockStatus(p, t));
  return ['no', 'unknown', 'maybe'].find(s => seen.has(s)) || 'yes';
}

// Someone who just turned down 7pm probably won't love 7:30 either.
const nearNo = (p, start, length) => p.said.some(s => s.kind === 'busy' &&
  s.end - s.start <= 3 * 36e5 && start < s.end + 90 * 60e3 && start + length > s.start - 90 * 60e3);

// windows: [{start,end}] the hours worth considering. current: the start time already being asked about.
// Returns { status: "settled"|"ask"|"impossible", start, ask, coming, missing }
export function decide({ people, windows, length, current = null }) {
  const n = people.length, MAYBE = 1 - 1 / (n + 1); // one more person always beats a nicer time
  const slots = [];
  for (const w of windows) for (let t = w.start; t + length <= w.end; t += BLOCK) {
    const st = people.map(p => statusAt(p, t, length));
    const now = st.reduce((a, s) => a + (s === 'yes' ? 1 : s === 'maybe' ? MAYBE : 0), 0);
    slots.push({
      start: t, st, now,
      best: now + st.filter(s => s === 'unknown').length,
      blocked: people.filter((p, i) => p.required && st[i] === 'no').map(p => p.id),
      doubt: people.filter((p, i) => st[i] === 'unknown' && nearNo(p, t, length)).length,
    });
  }
  const pack = (s, status, ask) => ({
    status, ask, start: s.start, blocked: s.blocked,
    coming: people.filter((p, i) => s.st[i] === 'yes' || s.st[i] === 'maybe').map(p => p.id),
    missing: people.filter((p, i) => s.st[i] === 'no').map(p => p.id),
  });
  const rank = (a, b) => b.best - a.best || a.doubt - b.doubt || b.now - a.now ||
    (b.start === current) - (a.start === current) || a.start - b.start;

  const open = slots.filter(s => !s.blocked.length).sort(rank);
  if (!open.length) {
    if (!slots.length) return { status: 'impossible', start: null, ask: [], blocked: [], coming: [], missing: [] };
    return pack(slots.sort((a, b) => a.blocked.length - b.blocked.length || rank(a, b))[0], 'impossible', []);
  }
  // Settled: every required person confirmed it, and no other time could still beat it.
  const ceiling = open[0].best;
  const won = open.filter(s => s.now >= ceiling - 1e-9 && people.every((p, i) => !p.required || s.st[i] !== 'unknown'))[0];
  if (won) return pack(won, 'settled', []);

  const s = open[0];
  const pending = people.filter((p, i) => s.st[i] === 'unknown');
  const required = pending.filter(p => p.required);
  return pack(s, 'ask', (required.length ? required : pending).map(p => p.id));
}
