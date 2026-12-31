// The engine thinks in the plan's own clock ("Thu 7pm"), stored as if that clock were UTC. These convert to and from real time.
// It only works where the process runs in UTC, which web/server.js sets and most hosts default to.
const cache = new Map();
const format = tz => { if (!cache.has(tz)) cache.set(tz, new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' })); return cache.get(tz); };
export const validZone = tz => { try { return typeof tz === 'string' && tz.length < 64 && !!format(tz); } catch { return false; } };
export function toPlan(real, tz) {
  const p = Object.fromEntries(format(tz).formatToParts(real).map(x => [x.type, +x.value]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) + ((real % 1000) + 1000) % 1000;
}
// Twice, because the first guess can land on the other side of a clock change.
export function toReal(plan, tz) { let r = plan - (toPlan(plan, tz) - plan); return r - (toPlan(r, tz) - plan); }
