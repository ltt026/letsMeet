// Sends email over SMTP. A free Gmail account with an app password is enough for a small test.
// Without MAIL_USER and MAIL_PASS it returns null and the app hides everything about email.
import { connect } from 'node:tls';
import { randomBytes } from 'node:crypto';

const b64 = s => Buffer.from(s).toString('base64'), wrap = s => s.replace(/.{76}/g, '$&\r\n');
const oneLine = s => String(s).replace(/[\r\n\0]+/g, ' ').trim();
// Accents and emoji have to be encoded, 75 characters at most per piece, without splitting a letter between two pieces.
const header = s => { s = oneLine(s); if (/^[\x20-\x7e]*$/.test(s)) return s; const bits = ['']; for (const c of s) if (Buffer.byteLength(bits.at(-1) + c) > 45) bits.push(c); else bits[bits.length - 1] += c; return bits.map(x => `=?UTF-8?B?${b64(x)}?=`).join('\r\n '); };
export const validEmail = x => typeof x === 'string' && x.length <= 120 && /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(x);

export function compose({ from, to, subject, text, html, ics }) {
  const mark = 'lm' + randomBytes(12).toString('hex'), part = (type, body, more = '') => `Content-Type: ${type}; charset=utf-8${more}\r\nContent-Transfer-Encoding: base64\r\n\r\n${wrap(b64(body))}\r\n`;
  const alt = `Content-Type: multipart/alternative; boundary="${mark}a"\r\n\r\n--${mark}a\r\n${part('text/plain', text)}--${mark}a\r\n${part('text/html', html)}--${mark}a--\r\n`;
  return [`From: letsMeet <${from}>`, `To: <${to}>`, `Subject: ${header(subject)}`, `Date: ${new Date().toUTCString()}`, `Message-ID: <${mark}@${from.split('@')[1]}>`, 'MIME-Version: 1.0', 'Auto-Submitted: auto-generated',
    `Content-Type: multipart/mixed; boundary="${mark}"`, '', `--${mark}`, alt + (ics ? `--${mark}\r\n${part('text/calendar', ics, '; name="letsmeet.ics"\r\nContent-Disposition: attachment; filename="letsmeet.ics"')}` : '') + `--${mark}--`, ''].join('\r\n');
}
export function makeMailer({ user = process.env.MAIL_USER, pass = process.env.MAIL_PASS, host = process.env.MAIL_HOST || 'smtp.gmail.com', port = +process.env.MAIL_PORT || 465, timeout = 15000, tls = {} } = {}) {
  if (!user || !pass) return null;
  pass = pass.replace(/\s/g, ''); // Google shows app passwords with spaces in them
  return mail => new Promise((done, fail) => {
    const s = connect({ host, port, servername: host, ...tls }); let buffer = '', step = 0;
    const steps = [[220, 'EHLO letsmeet'], [250, `AUTH PLAIN ${b64(`\0${user}\0${pass}`)}`], [235, `MAIL FROM:<${user}>`], [250, `RCPT TO:<${mail.to}>`], [250, 'DATA'], [354, compose({ from: user, ...mail }).replace(/^\./gm, '..') + '\r\n.'], [250, 'QUIT']];
    const stop = e => { s.destroy(); fail(e); };
    s.setTimeout(timeout, () => stop(new Error('mail server timed out'))); s.on('error', stop); s.on('close', () => fail(new Error('mail server hung up'))); // does nothing once it has worked
    s.on('data', d => {
      buffer += d; const line = buffer.match(/^(\d{3}) .*\r\n/m); if (!line) return; buffer = ''; // "250-" lines mean more is coming
      if (step === steps.length) return; // its goodbye
      const [want, next] = steps[step++]; if (+line[1] !== want) return stop(new Error(`mail server said ${line[0].trim().slice(0, 120)}`));
      s.write(next + '\r\n'); if (step === steps.length) { done(); s.end(); }
    });
  });
}
