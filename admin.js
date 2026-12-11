'use strict';
const $ = s => document.querySelector(s);
const fmt = n => (n == null ? '' : n.toLocaleString('fr-FR'));
let key = '', timer = 0;
try { key = sessionStorage.getItem('admin') || ''; } catch { /* sans mémoire */ }

async function api(path, body) {
  const headers = { 'x-admin-key': encodeURIComponent(key) };
  if (body) headers['Content-Type'] = 'application/json';
  const r = await fetch('/api/admin' + path, { method: body ? 'POST' : 'GET', headers, body: body && JSON.stringify(body) });
  const data = await r.json();
  if (!r.ok) throw Object.assign(new Error(data.error), { status: r.status });
  return data;
}

function row(cells, wid, ban) {
  const tr = document.createElement('tr');
  for (const c of cells) tr.insertCell().textContent = c;
  const b = document.createElement('button');
  b.textContent = ban ? 'Bannir' : 'Débannir';
  b.onclick = async () => {
    try { await api('/ban', { wid, banned: ban }); load(); } catch (e) { $('#msg').textContent = e.message; }
  };
  tr.insertCell().append(b);
  return tr;
}

async function load() {
  clearTimeout(timer);
  try {
    const d = await api('');
    $('#login').hidden = true;
    $('#panel').hidden = false;
    $('#msg').textContent = '';
    $('#count').textContent = `${d.online.length} en ligne`;
    $('#online').replaceChildren(...d.online.map(p => row([p.name || '(sans pseudo)', fmt(p.bankroll), fmt(p.best), fmt(p.bets), p.game || ''], p.wid, true)));
    $('#banned').replaceChildren(...d.banned.map(p => row([p.name || '(sans pseudo)', new Date(p.at).toLocaleString('fr-FR')], p.wid, false)));
  } catch (e) {
    $('#msg').textContent = e.message;
    if (e.status) { $('#login').hidden = false; $('#panel').hidden = true; return; }
  }
  timer = setTimeout(load, 5000);
}

$('#login').onsubmit = e => {
  e.preventDefault();
  key = $('#key').value;
  try { sessionStorage.setItem('admin', key); } catch { /* sans mémoire */ }
  load();
};
if (key) load();
