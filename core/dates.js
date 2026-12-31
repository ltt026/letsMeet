// Which dates people mean: "tomorrow", "this weekend", "jan 15-20", "early feb", "in two weeks".
//
// A plan covers a set of days, numbered from its first one. That's its frame:
//   { first: midnight of day 0, wd: its weekday (0 = Sun), days: [0, 1, ...], today: today's number, dated: whether labels need the date }
// CLASSIC is a plain Mon to Fri with no real dates, for reading a text on its own.
export const CLASSIC = { first: null, wd: 1, days: [0, 1, 2, 3, 4], today: null, dated: false };
export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
export const MAX_DAYS = 62, MAX_AHEAD = 400; // longest stretch in one plan, and how far away it can be
export const weekday = (f, d) => ((f.wd + d) % 7 + 7) % 7;
const dateOf = (f, d) => { const x = new Date(f.first); return new Date(x.getFullYear(), x.getMonth(), x.getDate() + d); };
export const midnight = ms => { const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
export const dayNumber = (first, ms) => Math.round((midnight(ms) - first) / 864e5); // rounded, because clock changes make some days 23 or 25 hours
export const shortDate = d => `${MONTHS[d.getMonth()][0].toUpperCase()}${MONTHS[d.getMonth()].slice(1)} ${d.getDate()}`;
export const dayName = (f, d) => WEEKDAYS[weekday(f, d)] + (f.first !== null && (f.dated || !f.days.includes(d)) ? ' ' + shortDate(dateOf(f, d)) : '');

// "Thu Jan 8, Fri Jan 9", "Mon Feb 2 to Sat Feb 28", "every Fri from Feb 5 to Feb 26". Everything it writes can be read back in.
export function dayList(f, days) {
  const all = [...new Set(days)].sort((a, b) => a - b), runs = [];
  for (const d of all) { const r = runs.at(-1); if (r && r.at(-1) === d - 1) r.push(d); else runs.push([d]); }
  if (f.first !== null && runs.length > 3) {
    const wds = [...new Set(all.map(d => weekday(f, d)))], between = Array.from({ length: all.at(-1) - all[0] + 1 }, (_, i) => all[0] + i).filter(d => wds.includes(weekday(f, d)));
    if (between.length === all.length) return `every ${wds.map(w => WEEKDAYS[w]).join(', ')} from ${shortDate(dateOf(f, all[0]))} to ${shortDate(dateOf(f, all.at(-1)))}`;
  }
  return runs.flatMap(r => f.dated && r.length > 2 ? [`${dayName(f, r[0])} to ${dayName(f, r.at(-1))}`] : r.map(d => dayName(f, d))).join(', ');
}

// Found dates are swapped for a made-up word ("zq" and two letters a day), so nothing later mistakes the 15 in "jan 15" for a time.
const code = n => String.fromCharCode(97 + Math.floor((n + 100) / 26), 97 + (n + 100) % 26);
const token = days => ` zq${days.map(code).join('')} `;
export const TOKEN = /\bzq((?:[a-z]{2})+)\b/g;
export const tokenDays = t => [...t.matchAll(TOKEN)].flatMap(m => m[1].match(/../g).map(x => (x.charCodeAt(0) - 97) * 26 + x.charCodeAt(1) - 97 - 100));

const M = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?';
const W = '(?:(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*,? (?:the )?)?', N = '(\\d{1,2})(?:st|nd|rd|th)?', NOT_TIME = '(?!\\d|:\\d| ?(?:am|pm|a|p|h|hr|hrs|hours?|m|min|mins|minutes?)\\b| ?(?:-|to) ?\\d{1,2} ?(?:am|pm))', YEAR = '(?:,? 20\\d\\d)?', TO = ' ?(?:-|to|thru|through|until|till|til) ?';
const COUNT = { a: 1, an: 1, one: 1, two: 2, couple: 2, 'a couple': 2, 'a couple of': 2, 'couple of': 2, three: 3, few: 3, 'a few': 3, four: 4, five: 5, six: 6 };
const HOW_MANY = '(\\d{1,2}|a couple of|a couple|couple of|couple|a few|few|an|a|one|two|three|four|five|six)';
// Dates about something else: "project due jan 20", "her bday is the 12th".
const ASIDE = new RegExp(`\\b(?:due|deadline|bday|birthday|exam|midterm|final|test|flight|leaves?|leaving)s?(?: (?:is|on|its|by))* ${W}(?:${M} ${N}|the ${N}|\\d{1,2}/\\d{1,2}|tomorrow|today)`, 'g');

// t: cleaned lowercase text. strict: only bare dates the plan covers count ("the 2nd" is often the second option).
export function markDates(t, f, strict = false) {
  if (f.first === null || f.today === null) return t;
  const now = dateOf(f, f.today), y = now.getFullYear(), mo = now.getMonth(), today = f.today, wdNow = weekday(f, today), last = today + MAX_AHEAD;
  const num = (year, month, day) => { const d = new Date(year, month, day); return d.getDate() === day ? dayNumber(f.first, d.getTime()) : null; };
  const month = w => MONTHS.indexOf(w.slice(0, 3)), count = w => COUNT[w] ?? +w;
  const on = (m, d) => { for (const year of [y, y + 1, y + 2]) { const n = num(year, m, d); if (n !== null && n >= today) return n; } return null; }; // a date that's gone by means next year
  const the = d => { const n = num(y, mo, d); return n !== null && n >= today ? n : num(y, mo + 1, d) ?? num(y, mo + 2, d); };
  const range = (a, b) => a === null || b === null || b < a || a > last ? null : Array.from({ length: Math.min(b - a + 1, MAX_DAYS) }, (_, i) => a + i);
  const mondayAfter = weeks => today - (wdNow + 6) % 7 + 7 * weeks, workWeek = weeks => range(Math.max(today, mondayAfter(weeks)), mondayAfter(weeks) + 4) ?? range(today, mondayAfter(weeks) + 6);
  const put = (days, all) => { const ok = (days ?? []).filter(d => d !== null && d >= today && d <= last); return ok.length ? token(ok) : all; };
  const known = (days, all) => strict && !(days ?? []).some(d => f.days.includes(d)) ? all : put(days, all);
  const wholeMonth = (part, m, year = y) => {
    if (year === y && m < mo) year++;
    const end = new Date(year, m + 1, 0).getDate(), [a, b] = /early|beginning|start/.test(part) ? [1, 10] : /mid/.test(part) ? [11, 20] : /late|end/.test(part) ? [21, end] : [1, end];
    return range(Math.max(today, num(year, m, a)), num(year, m, b));
  };
  const sub = (re, fn) => { t = t.replace(new RegExp(re, 'g'), fn); };
  t = t.replace(ASIDE, m => /\bzq/.test(m) ? m : ' ');
  t = t.replace(/\b20\d\d-(\d\d)-(\d\d)\b/g, (all, m, d) => put([on(m - 1, +d)], all));
  // Named months.
  sub(`\\b(?:from |between )?${W}${M} ${N}${YEAR}(?:${TO}| and (?=${W}${M.replace('(', '(?:')}))${W}${M} ${N}${YEAR}`, (all, m1, d1, m2, d2) => { const a = on(month(m1), +d1); let b = on(month(m2), +d2); if (/^between/.test(all) || !/ and /.test(all)) return put(range(a, b), all); return put([a, b], all); });
  sub(`\\b(?:the )?week of (?:the )?${W}(?:${M} ${N}|${N})${YEAR}`, (all, m, d, d2) => { const n = m ? on(month(m), +d) : the(+d2); if (n === null) return all; const mon = n - (weekday(f, n) + 6) % 7; return put(range(Math.max(today, mon), mon + 4), all); });
  sub(`\\b(?:from )?${W}${M} ${N}${TO}${N}${NOT_TIME}${YEAR}`, (all, m, a, b) => +b > +a ? put(range(on(month(m), +a), on(month(m), +a) + (b - a)), all) : all);
  sub(`\\b(?:from )?${N}${TO}${N} (?:of )?${M}\\b`, (all, a, b, m) => +b > +a ? put(range(on(month(m), +a), on(month(m), +a) + (b - a)), all) : all);
  sub(`\\b(before|by|after|from|starting|since) ${W}${M} ${N}${NOT_TIME}${YEAR}`, (all, w, m, d) => { const n = on(month(m), +d); return n === null ? all : w === 'before' || w === 'by' ? put(range(Math.min(today + 1, n), w === 'by' ? n : n - 1), all) : put(range(w === 'after' ? n + 1 : n, n + 14), all); });
  sub(`\\b(${W})${M} ${N}((?: ?(?:,|or|and|&|/) ?(?:or |and )?(?:the )?\\d{1,2}(?:st|nd|rd|th)?${NOT_TIME})*)${YEAR}(?!\\d|:\\d)`, (all, wd, m, d, more) => { // the weekday stays, so a mismatch can be noticed
    const days = [+d]; let kept = '';
    for (const x of more.matchAll(/\d+/g)) { if (+x[0] > days.at(-1) && +x[0] < 32) days.push(+x[0]); else { kept = more.slice(more.lastIndexOf(x[0]) - 1); break; } } // "jan 15, 7 to 9": the 7 is a time
    const out = put(days.map(x => on(month(m), x)), all); return out === all ? all : wd.replace(/,/g, '') + out + kept;
  });
  sub(`\\b${N} (?:of )?${M}${YEAR}\\b`, (all, d, m) => m === 'may' && !/\d(?:st|nd|rd|th)| of /.test(all) && strict ? all : put([on(month(m), +d)], all));
  sub(`\\b(early|mid|middle of|late|(?:the )?(?:beginning|start|end|first half|second half) of|in|for|during|sometime in|some ?time|this|next|any ?time in|all of)[ -]${M}\\b`, (all, part, m) => { const days = put(wholeMonth(part, month(m)), all); return days === all ? all : days; });
  sub(`\\b(jan(?:uary)|feb(?:ruary)?|april|june|july|august|sept(?:ember)?|october|november|december)\\b(?! \\d)`, (all, m) => put(wholeMonth('', month(m)), all));
  sub('\\b(early|mid|late|(?:the )?(?:beginning|start|end) of|)[ -]?(this|next|the) month\\b', (all, part, w) => put(wholeMonth(part, (mo + (w === 'next')) % 12, y + (w === 'next' && mo === 11 ? 1 : 0)), all));
  // 1/15, 1/15-1/20. US order, unless only the other way round makes sense.
  const slash = (a, b) => +a <= 12 && +b <= 31 && +b > 0 && +a > 0 ? on(a - 1, +b) : +b <= 12 && +a <= 31 && +b > 0 ? on(b - 1, +a) : null, S = '(\\d{1,2})/(\\d{1,2})(?:/(?:20)?\\d\\d)?(?![\\d/]| ?(?:hr|hour|h|am|pm)\\b)';
  sub(`\\b(?:from )?${W}${S}${TO}${W}${S}`, (all, a, b, c, d) => put(range(slash(a, b), slash(c, d)), all));
  sub(`\\b(before|by|after) ${S}`, (all, w, a, b) => { const n = slash(a, b); return n === null ? all : w === 'after' ? put(range(n + 1, n + 14), all) : put(range(Math.min(today + 1, n), w === 'by' ? n : n - 1), all); });
  sub(`\\b${W}${S}`, (all, a, b) => known([slash(a, b)], all));
  // the 15th, the 15th to the 18th, the 15th or 16th
  const O = '(\\d{1,2})(?:st|nd|rd|th)';
  sub(`\\b(?:from )?${W}(?:the )?${O}?${TO}(?:the )?${O}\\b`, (all, a, b) => a ? known(range(the(+a), the(+b)), all) : all);
  sub(`\\b(before|by|after) (?:the )?${O}\\b`, (all, w, d) => { const n = the(+d); return n === null ? all : known(w === 'after' ? range(n + 1, n + 14) : range(Math.min(today + 1, n), w === 'by' ? n : n - 1), all); });
  sub(`\\b${W}(?:on )?(?:the )?${O}\\b(?! (?:one|option|floor|street|st|year|grade|time|choice|half|week)\\b)`, (all, d) => known([the(+d)], all));
  // Relative to today.
  sub('\\b(?:the )?day after tomorrow\\b', all => put([today + 2], all));
  sub('\\b(?:today|tonight) (?:or|and|/) (?:tomorrow|tmrw|tmr)\\b', all => put([today, today + 1], all) + (/tonight/.test(all) ? 'evening ' : ''));
  sub('\\b(?:tonight|tonite|this evening)\\b', all => put([today], all) + 'evening ');
  sub('\\b(?:today|this (?=morning|afternoon))\\b', all => put([today], all));
  sub('\\b(?:tomorrow|tmrw|tmr|tomorow|tommorow|tommorrow)s?\\b', all => put([today + 1], all));
  sub(`\\b(?:in |within |over )?(?:the )?(?:next|coming) ${HOW_MANY} (day|week|month)s?\\b`, (all, n, u) => put(range(today + 1, today + Math.min(MAX_DAYS, count(n) * { day: 1, week: 7, month: 30 }[u])), all));
  sub(`\\b(?:in |about )?${HOW_MANY} (day|week|month)s?(?: from (?:now|today)| away| out)?\\b(?= |$|[,.!?])`, (all, n, u) => { if (!/^(in|about) | (from|away|out)\b/.test(all)) return all; const k = count(n); if (u === 'day') return put([today + k], all); const at = u === 'week' ? k : Math.round(k * 30 / 7); return put(workWeek(at), all); });
  sub('\\b(?:the )?week after next\\b|\\b(?:the )?following week\\b', all => put(workWeek(2), all));
  const sat = mondayAfter(0) + 5;
  sub('\\b(?:the )?weekend after(?: next)?\\b|\\bnext weekend\\b', all => put([sat + 7, sat + 8], all));
  sub('\\b(?:this|the|over the|this coming|the coming) weekend\\b', all => put([sat, sat + 1], all));
  const DAY = '(mon|tue|wed|thu|fri|sat|sun)(?:days?|s|sdays?|nesdays?|r|rs|rsdays?|ursdays?|urdays?)?', dayIn = d => WEEKDAYS.findIndex(w => w.toLowerCase() === d);
  sub(`\\bnext ${DAY}\\b`, (all, d) => put([mondayAfter(1) + (dayIn(d) + 6) % 7], all));
  sub(`\\bthis (?:coming )?${DAY}\\b`, (all, d) => put([today + (dayIn(d) - wdNow + 7) % 7], all));
  const ends = /\b(sat|sun|weekend)[a-z]*\b/.test(t);
  sub('\\b(?:the )?(?:rest of (?:the|this) week|(?:later )?this week)\\b', all => put(range(today, sat + 1), all));
  sub('\\b(?:the )?next week\\b', all => put(range(mondayAfter(1), mondayAfter(1) + (ends ? 6 : 4)), all));
  return t.replace(/ +/g, ' ').trim();
}
