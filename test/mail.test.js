import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:tls';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { compose, makeMailer } from '../web/mail.js';
test('talks to a real mail server over TLS, and reports a refusal', async () => {
  const d = mkdtempSync('/tmp/lm-'); execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', d + '/k', '-out', d + '/c', '-days', '1', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost'], { stdio: 'ignore' });
  let got = '', auth, refuse = false;
  const srv = createServer({ key: readFileSync(d + '/k'), cert: readFileSync(d + '/c') }, s => {
    let data = false; s.on('error', () => {}); s.write('220 hi\r\n'); s.on('data', x => { x = String(x);
      if (data) { got += x; if (got.endsWith('\r\n.\r\n')) { data = false; s.write('250 ok\r\n'); } return; }
      if (/^EHLO/.test(x)) s.write('250-localhost\r\n250-AUTH PLAIN\r\n250 SIZE\r\n'); else if (/^AUTH PLAIN (.*)/.test(x)) { auth = Buffer.from(x.split(' ')[2], 'base64').toString(); s.write(refuse ? '535 bad password\r\n' : '235 ok\r\n'); } else if (/^DATA/.test(x)) { data = true; s.write('354 go\r\n'); } else if (/^QUIT/.test(x)) s.end('221 bye\r\n'); else s.write('250 ok\r\n'); }); });
  await new Promise(r => srv.listen(0, r));
  const send = makeMailer({ user: 'bot@x.com', pass: 'abcd efgh', host: 'localhost', port: srv.address().port, tls: { ca: readFileSync(d + '/c') } }), mail = { to: 'm@y.com', subject: 'Dinner: Thu\r\nBcc: evil@x.com', text: '.hidden dot\nhé', html: '<p>hi</p>', ics: 'BEGIN:VCALENDAR' };
  await send(mail); assert.equal(auth, '\0bot@x.com\0abcdefgh'); assert.match(got, /Subject: Dinner: Thu Bcc: evil@x\.com\r\n/); assert.doesNotMatch(got, /^Bcc:/m); assert.match(got, /filename="letsmeet\.ics"/);
  refuse = true; await assert.rejects(send(mail), /535/); srv.close();
});
test('needs both settings', () => assert.equal(makeMailer({ user: 'a', pass: '' }), null));
test('long lines are wrapped', () => assert.ok(compose({ from: 'a@b.c', to: 'd@e.f', subject: 'é'.repeat(80), text: 'x'.repeat(5000), html: 'y' }).split('\r\n').every(l => l.length < 200)));
