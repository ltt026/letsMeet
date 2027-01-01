// Pure scheduling logic. No LLM, no UI, no clock. All times are UTC epoch milliseconds.
//
// person: { id, required, calendar: [{start,end}], said: [{kind,start,end,firm}] }
//   kind "free" | "busy" | "avoid" (can make it, would rather not) | "unsure" (take back whatever was known). Later statements win.
//   A calendar event beats a "free" statement unless that statement is firm.
export const BLOCK = 30 * 60e3;

// Calendars can hold months of events and get checked thousands of times per plan, so each one is merged and sorted once, then searched.
const merged = new WeakMap();
function stretches(calendar) {
  let m = merged.get(calendar);
  if (!m || m.size !== calendar.length) {
    m = { size: calendar.length, start: [], end: [] };
    for (const e of [...calendar].sort((a, b) => a.start - b.start)) if (m.end.length && e.start <= m.end.at(-1)) m.end[m.end.length - 1] = Math.max(m.end.at(-1), e.end); else { m.start.push(e.start); m.end.push(e.end); }
    merged.set(calendar, m);
  }
  return m;
}
function onCalendar(p, t) {
  const { start, end } = stretches(p.calendar); let lo = 0, hi = start.length; // the last stretch that starts before this block ends
  while (lo < hi) { const mid = (lo + hi) >> 1; if (start[mid] < t + BLOCK) lo = mid + 1; else hi = mid; }
  return lo > 0 && end[lo - 1] > t;
}
function blockStatus(p, t) {
  for (let i = p.said.length - 1; i >= 0; i--) {
    const s = p.said[i];
    // "Free until 9:15" doesn't cover 9:00 to 9:30, but "busy until 9:15" does rule it out.
    if (s.kind === 'free' ? s.start <= t && t + BLOCK <= s.end : s.start < t + BLOCK && t < s.end) {
      if (s.kind === 'busy') return 'no';
      if (s.kind === 'unsure') return !s.firm && onCalendar(p, t) ? 'no' : 'unknown';
      if (!s.firm && onCalendar(p, t)) return 'no';
      return s.kind === 'avoid' ? 'maybe' : 'yes';
    }
  }
  return onCalendar(p, t) ? 'no' : 'unknown';
}

// "yes" | "maybe" | "no" | "unknown". An empty calendar is "unknown", never "yes".
export function statusAt(p, start, length) {
  let worst = 'yes';
  for (let t = start; t < start + length; t += BLOCK) {
    const b = blockStatus(p, t);
    if (b === 'no') return b;
    if (b === 'unknown' || (b === 'maybe' && worst === 'yes')) worst = b;
  }
  return worst;
}
// Every start time that fits inside the windows: on the half hour, plus the very start when that's something like 2:15.
export const startsIn = (windows, length) => windows.flatMap(w => {
  const out = [];
  for (let t = w.start; t + length <= w.end; t = (Math.floor(t / BLOCK) + 1) * BLOCK) out.push(t);
  return out;
});

function score(people, windows, length) {
  const MAYBE = 1 - 1 / (people.length + 1); // one more person always beats a nicer time
  return startsIn(windows, length).map(t => {
    const st = people.map(p => statusAt(p, t, length));
    const now = st.reduce((a, s) => a + (s === 'yes' ? 1 : s === 'maybe' ? MAYBE : 0), 0);
    return { start: t, st, now, best: now + st.filter(s => s === 'unknown').length,
      blocked: people.filter((p, i) => p.required && st[i] === 'no').map(p => p.id) };
  });
}

// The few open stretches worth asking about, so each person can check them all in one go.
// confirmed: ids who must already have said yes (the organizer, once they've gone first).
export function openings({ people, windows, length, confirmed = [], max = 4, spread = false }) {
  const ok = score(people, windows, length).filter(s => !s.blocked.length &&
    people.every((p, i) => !confirmed.includes(p.id) || s.st[i] === 'yes' || s.st[i] === 'maybe'));
  const runs = [], whole = Math.ceil(length / BLOCK) * BLOCK; // "12 to 5", not "12 to 4:45", for a 45-minute meeting
  for (const s of ok) {
    const r = runs.at(-1);
    if (r && s.start > r.last && s.start <= r.last + BLOCK) { r.last = s.start; r.end = s.start + whole; r.best = Math.max(r.best, s.best); r.now = Math.max(r.now, s.now); }
    else runs.push({ start: s.start, last: s.start, end: s.start + whole, best: s.best, now: s.now });
  }
  runs.sort((a, b) => b.best - a.best || b.now - a.now || a.start - b.start);
  // Over a long stretch, equally good times are picked from across it, not just the first few days.
  const top = spread ? runs.filter(r => r.best === runs[0].best && r.now === runs[0].now) : [], n = Math.min(max, top.length);
  return (top.length > max ? Array.from({ length: n }, (_, i) => top[Math.round(i * (top.length - 1) / (n - 1))]) : runs.slice(0, max))
    .sort((a, b) => a.start - b.start).map(({ start, end }) => ({ start, end }));
}

// windows: the stretches being considered.
// Returns { status: "settled"|"ask"|"impossible", start, ask, ready, blocked, coming, missing }
//   ask: everyone whose answer could still change the result. ready: every required person has confirmed `start`.
export function decide({ people, windows, length }) {
  const rank = (a, b) => b.best - a.best || b.now - a.now || a.start - b.start;
  const slots = score(people, windows, length), open = slots.filter(s => !s.blocked.length).sort(rank);
  const pack = (s, status, ask = [], ready = false) => ({
    status, ask, ready, start: s.start, blocked: s.blocked,
    coming: people.filter((p, i) => s.st[i] === 'yes' || s.st[i] === 'maybe').map(p => p.id),
    missing: people.filter((p, i) => s.st[i] === 'no').map(p => p.id),
  });
  if (!open.length) {
    if (!slots.length) return { status: 'impossible', start: null, ask: [], ready: false, blocked: [], coming: [], missing: [] };
    return pack(slots.sort((a, b) => a.blocked.length - b.blocked.length || b.now - a.now || rank(a, b))[0], 'impossible');
  }
  const sure = s => people.every((p, i) => !p.required || s.st[i] !== 'unknown');
  // Settled: every required person confirmed it, and no other time could still beat it.
  const won = open.find(s => sure(s) && s.now >= open[0].best - 1e-9);
  if (won) return pack(won, 'settled', [], true);
  const held = open.filter(sure).sort((a, b) => b.now - a.now || b.best - a.best || a.start - b.start)[0];
  const floor = held ? held.now : -1;
  const ask = people.filter((p, i) => open.some(s => s.st[i] === 'unknown' && s.best > floor + 1e-9)).map(p => p.id);
  return pack(held || open[0], 'ask', ask, !!held);
}
