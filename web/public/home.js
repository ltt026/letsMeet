const $ = id => document.getElementById(id);
$('f').onsubmit = async e => {
  e.preventDefault(); $('go').disabled = true; $('err').textContent = '';
  try {
    const r = await fetch('/plans', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: $('name').value, text: $('text').value, zone: Intl.DateTimeFormat().resolvedOptions().timeZone }) });
    const b = await r.json(); if (!r.ok) throw new Error(b.error);
    location.href = '/p/' + b.id;
  } catch (x) { $('err').textContent = x instanceof TypeError ? "Couldn't connect. Try again." : x.message; $('go').disabled = false; }
};
