// Phone numbers and the people they belong to. Numbers are read here, by rules, and never sent to AI.
// Fake numbers in the demo use 555-01xx, which is set aside for fiction.
const PHONE = /(?:\+\d{1,3}[\s.-]?)?\(?\d{2,4}\)?[\s.-]?\d{3,4}[\s.-]?\d{3,5}(?!\d)/g;

// Returns the number in the international format phone systems use, like +17135550134, or null if it can't be one.
export function normalize(raw) {
  const plus = /^\s*\+/.test(raw), d = raw.replace(/\D/g, '');
  if (plus) return d.length >= 8 && d.length <= 15 && d[0] !== '0' ? '+' + d : null;
  const us = d.length === 11 && d[0] === '1' ? d.slice(1) : d; // no country code: only a full US number is safe to assume
  return /^[2-9]\d{2}[2-9]\d{6}$/.test(us) ? '+1' + us : null;
}
export const pretty = n => /^\+1\d{10}$/.test(n) ? `(${n.slice(2, 5)}) ${n.slice(5, 8)}-${n.slice(8)}` : n;
const phonesIn = text => [...text.matchAll(PHONE)].map(m => ({ raw: m[0], at: m.index, number: normalize(m[0]) })).filter(p => p.number);

// Words around a number that aren't a name.
const FILLER = /\b(add|invite|include|text|call|also|and|with|w|my|friend|roommate|her|his|their|its|it|is|the|this|number|phone|cell|new|for|at|to|heres|here|s|please|pls|thanks|can|you|sure|ok|okay|yes|yeah|too|hr|hour|min)\b/gi;
const nameFrom = s => { const w = s.replace(/[’']s\b/g, '').replace(/[^\p{L}\s'’.-]/gu, ' ').replace(FILLER, ' ').replace(/\s+/g, ' ').trim().split(' ').filter(x => /\p{L}/u.test(x)); return w.length && w.length <= 3 ? w.map(x => x[0].toUpperCase() + x.slice(1)).join(' ').slice(0, 40) : null; };

// "Priya 713-555-0134, Jordan 832 555 0199". Returns [{name|null, number}] and the text with the numbers taken out.
export function readContacts(text) {
  const found = phonesIn(text), people = []; let rest = '', from = 0;
  found.forEach((p, i) => {
    const before = text.slice(from, p.at), end = p.at + p.raw.length, next = found[i + 1]?.at ?? text.length;
    const near = before.split(/[,;\n]|\band\b|\bwith\b|\bw\//i).map(x => x.trim()).filter(Boolean).at(-1) ?? '';
    const after = i === found.length - 1 ? text.slice(end, next).split(/[,;\n]|\band\b/i)[0] : '';
    people.push({ name: nameFrom(near) ?? nameFrom(after), number: p.number });
    rest += before; from = end;
  });
  return { people, rest: (rest + text.slice(from)).replace(/[ \t]+/g, ' ').trim() };
}
// Something typed as a number that's missing digits, like "555-0134".
export const almostNumber = text => !phonesIn(text).length && /^\D*\+?[\d\s().-]{7,}\D*$/.test(text) && text.replace(/\D/g, '').length >= 6 && !/\d ?(am|pm)\b/i.test(text);
// Every number is blanked before any text goes to AI.
export const redact = text => phonesIn(text).reduce((t, p) => t.replace(p.raw, '[number]'), text);
