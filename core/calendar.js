// Reads an .ics file (Google Calendar and Apple Calendar both export these) into busy times.
// Handles time zones, all-day events, daily and weekly repeats, skipped dates and moved events.
const DAY = 864e5;
const formats = {};
const parts = (ms, tz) => {
  const o = {};
  for (const p of (formats[tz] ??= new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' })).formatToParts(ms)) o[p.type] = +p.value;
  return Date.UTC(o.year, o.month - 1, o.day, o.hour, o.minute, o.second);
};
// wall: the clock reading, held as if it were UTC
const toUTC = (wall, tz) => {
  if (tz === 'UTC') return wall;
  let t = wall;
  for (let i = 0; i < 2; i++) t += wall - parts(t, tz);
  return t;
};
const local = Intl.DateTimeFormat().resolvedOptions().timeZone;
// Outlook writes Windows zone names.
const WINDOWS = { 'Central Standard Time': 'America/Chicago', 'Eastern Standard Time': 'America/New_York', 'Pacific Standard Time': 'America/Los_Angeles', 'Mountain Standard Time': 'America/Denver', 'GMT Standard Time': 'Europe/London', 'W. Europe Standard Time': 'Europe/Berlin', 'Romance Standard Time': 'Europe/Paris', 'SE Asia Standard Time': 'Asia/Jakarta', 'Singapore Standard Time': 'Asia/Singapore', 'India Standard Time': 'Asia/Kolkata', 'China Standard Time': 'Asia/Shanghai', 'Tokyo Standard Time': 'Asia/Tokyo', 'Korea Standard Time': 'Asia/Seoul', 'Taipei Standard Time': 'Asia/Taipei', 'W. Australia Standard Time': 'Australia/Perth', 'AUS Eastern Standard Time': 'Australia/Sydney', 'New Zealand Standard Time': 'Pacific/Auckland', 'Pakistan Standard Time': 'Asia/Karachi', 'Bangladesh Standard Time': 'Asia/Dhaka', 'Nepal Standard Time': 'Asia/Kathmandu', 'Arabian Standard Time': 'Asia/Dubai', 'Arab Standard Time': 'Asia/Riyadh', 'Turkey Standard Time': 'Europe/Istanbul', 'Israel Standard Time': 'Asia/Jerusalem', 'Egypt Standard Time': 'Africa/Cairo', 'South Africa Standard Time': 'Africa/Johannesburg', 'W. Central Africa Standard Time': 'Africa/Lagos', 'E. Africa Standard Time': 'Africa/Nairobi', 'Russian Standard Time': 'Europe/Moscow', 'GTB Standard Time': 'Europe/Bucharest', 'FLE Standard Time': 'Europe/Kiev', 'Central Europe Standard Time': 'Europe/Budapest', 'Central European Standard Time': 'Europe/Warsaw', 'Greenwich Standard Time': 'Atlantic/Reykjavik', 'E. South America Standard Time': 'America/Sao_Paulo', 'Argentina Standard Time': 'America/Buenos_Aires', 'SA Pacific Standard Time': 'America/Bogota', 'Pacific SA Standard Time': 'America/Santiago', 'Central Standard Time (Mexico)': 'America/Mexico_City', 'Atlantic Standard Time': 'America/Halifax', 'US Mountain Standard Time': 'America/Phoenix', 'Alaskan Standard Time': 'America/Anchorage', 'Hawaiian Standard Time': 'Pacific/Honolulu', UTC: 'UTC' };
let strange = new Set(); // zones this file named that we don't know
const zone = raw => { const tz = WINDOWS[raw] || (raw.match(/[A-Z][A-Za-z_]+\/[A-Za-z_/]+$/) || [raw])[0]; try { new Intl.DateTimeFormat('en', { timeZone: tz }); return tz; } catch { strange.add(raw); return local; } };

function when(value, params, fallback) {
  const m = value.match(/^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)?(Z)?)?$/);
  if (!m) return null;
  return { wall: Date.UTC(m[1], m[2] - 1, m[3], m[4] || 0, m[5] || 0), tz: m[7] ? 'UTC' : params.TZID ? zone(params.TZID) : fallback, allDay: !m[4] };
}
const duration = v => { const m = v.match(/P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?/) || []; return ((+m[1] || 0) * 7 + (+m[2] || 0)) * DAY + (+m[3] || 0) * 36e5 + (+m[4] || 0) * 6e4; };

export function busyFromICS(text, from, to) {
  strange = new Set();
  const lines = text.replace(/\r?\n[ \t]/g, '').split(/\r?\n/);
  if (!lines.some(l => l.startsWith('BEGIN:VCALENDAR'))) throw new Error('not a calendar file');
  const fallback = zone((lines.find(l => l.startsWith('X-WR-TIMEZONE:')) || '').slice(14) || local);
  const title = (lines.find(l => l.startsWith('X-WR-CALNAME:')) || '').slice(13).trim(), owner = title.includes('@') ? title.toLowerCase() : null;
  const events = []; let e = null, depth = 0;
  for (const l of lines) {
    if (l === 'BEGIN:VEVENT') { e = { skip: [] }; depth = 0; continue; }
    if (!e) continue;
    if (l.startsWith('BEGIN:')) { depth++; continue; }
    if (l === 'END:VEVENT') { if (e.start) events.push(e); e = null; continue; }
    if (l.startsWith('END:')) { depth--; continue; }
    if (depth) continue;
    const i = l.search(/:(?=(?:[^"]*"[^"]*")*[^"]*$)/), [name, ...ps] = l.slice(0, i).split(';'), v = l.slice(i + 1);
    const params = Object.fromEntries(ps.map(p => { const [k, x = ''] = p.split('='); return [k, x.replace(/"/g, '')]; }));
    if (name === 'DTSTART') e.start = when(v, params, fallback);
    else if (name === 'DTEND') e.end = when(v, params, fallback);
    else if (name === 'DURATION') e.dur = duration(v);
    else if (name === 'RRULE') e.rule = Object.fromEntries(v.split(';').map(x => x.split('=')));
    else if (name === 'EXDATE') for (const x of v.split(',')) { const d = when(x, params, fallback); if (d) e.skip.push(toUTC(d.wall, d.tz)); }
    else if (name === 'RECURRENCE-ID') { const d = when(v, params, fallback); if (d) e.moved = toUTC(d.wall, d.tz); }
    // An invitation you turned down shouldn't block the time. Google names your main calendar after your address.
    else if (name === 'ATTENDEE') { if (owner && params.PARTSTAT === 'DECLINED' && v.toLowerCase().endsWith(owner)) e.off = true; }
    else if (name === 'UID') e.uid = v;
    else if (name === 'SUMMARY') e.what = v.replace(/\\([,;\\])/g, '$1').replace(/\\n/gi, ' ');
    else if (name === 'TRANSP') { e.free = v === 'TRANSPARENT'; e.solid = v === 'OPAQUE'; }
    else if (name === 'STATUS') e.off ||= v === 'CANCELLED';
  }
  const moved = new Set(events.filter(x => x.moved != null).map(x => x.uid + x.moved)), out = [];
  let unread = 0;
  for (const x of events) {
    if (x.free || x.off || (x.start.allDay && !x.solid)) continue; // birthdays and all-day banners rarely mean "busy", unless marked so
    const { wall, tz } = x.start, first = toUTC(wall, tz);
    const len = x.end ? toUTC(x.end.wall, x.end.tz) - first : x.dur ?? (x.start.allDay ? DAY : 0);
    if (len <= 0) continue;
    const add = (w, until = Infinity) => {
      if (w < from - len - 2 * DAY || w > to + 2 * DAY) return; // skip the slow zone maths far outside the week
      const t = toUTC(w, tz);
      if (t > until) return;
      if (t < to && t + len > from && !x.skip.includes(t) && !(x.moved == null && moved.has(x.uid + t))) out.push({ start: t, end: t + len, what: x.what || 'Busy' });
    };
    if (!x.rule || x.moved != null) { add(wall); continue; }
    const { FREQ, INTERVAL = 1, COUNT, UNTIL, BYDAY, WKST = 'MO' } = x.rule;
    if (FREQ !== 'WEEKLY' && FREQ !== 'DAILY') { add(wall); const end = UNTIL && when(UNTIL, {}, tz); if (wall < to && !(end && end.wall + DAY < from)) unread++; continue; }
    const u = UNTIL && when(UNTIL, {}, tz), until = u ? toUTC(u.wall + (u.allDay ? DAY - 1 : 0), u.tz) : Infinity, stop = Math.min(to, until) + 2 * DAY;
    const wd = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'], days = BYDAY ? BYDAY.split(',').map(d => wd.indexOf(d.slice(-2))) : null;
    const weekOf = wall - (new Date(wall).getUTCDay() - wd.indexOf(WKST) + 7) % 7 * DAY; // every other week depends on which day a week starts
    let n = 0;
    for (let w = wall, i = 0; w <= stop && i < 40000; w += DAY, i++) {
      const hit = FREQ === 'DAILY' ? i % INTERVAL === 0 && (!days || days.includes(new Date(w).getUTCDay()))
        : Math.floor((w - weekOf) / (7 * DAY)) % INTERVAL === 0 && (days || [new Date(wall).getUTCDay()]).includes(new Date(w).getUTCDay());
      if (!hit) continue;
      if (COUNT && ++n > +COUNT) break;
      add(w, until);
    }
  }
  return { busy: out.sort((a, b) => a.start - b.start), unread, strange: [...strange], title };
}

// Overlapping and back-to-back times as single stretches, which is all a busy calendar needs to send.
export function joined(events) {
  const out = [];
  for (const { start, end } of [...events].sort((a, b) => a.start - b.start)) if (out.length && start <= out.at(-1).end) out.at(-1).end = Math.max(out.at(-1).end, end); else out.push({ start, end });
  return out;
}

// Most people have several calendars (school, work, family). Busy on any one that counts means busy.
// calendars: [{ on, events }]. The same event copied into two calendars is kept once.
export function mergeBusy(calendars) {
  const seen = new Set();
  return calendars.filter(k => k.on).flatMap(k => k.events).filter(e => { const id = `${e.start}|${e.end}|${e.what}`; return !seen.has(id) && seen.add(id); }).sort((a, b) => a.start - b.start);
}
