'use strict';
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const fmt = n => Math.round(n).toLocaleString(LOCALE);
const el = node;

// unlanded : gains des billes de Plinko encore en l'air, pas encore affichés.
let me = null, resetAt = 0, unlanded = 0;
const sid = (() => {
  const fresh = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
  try {
    // sessionStorage : un siège par onglet.
    const s = sessionStorage.getItem('sid') || fresh;
    sessionStorage.setItem('sid', s);
    return s;
  } catch { return fresh; }
})();

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2800);
}

async function api(path, body) {
  const r = await fetch('/api/' + path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined);
  const data = await r.json();
  if (!r.ok) throw new Error(data.error);
  return data;
}

// Appel qui affiche l'erreur et met à jour la bankroll.
async function call(path, body = {}, { deferred = false } = {}) {
  try {
    const d = await api(path, body);
    const apply = () => setMe(d.me);
    if (!deferred) apply();
    return { ...d, apply };
  } catch (e) {
    toast(e.message);
    return null;
  }
}

/* ---------- Bankroll et route vers le million ---------- */
const CHIP_COLORS = ['#e8e2d0', '#e5383b', '#1f9d5b', '#101418', '#7b3fbf'];
for (let i = 0; i < 20; i++) {
  const c = el('i');
  c.style.setProperty('--c', CHIP_COLORS[Math.floor(i / 4)]);
  $('#track').append(c);
}

function paintBank() {
  const shown = me.bankroll - unlanded;
  roll($('#bankroll'), shown);
  // Échelle logarithmique : chaque x10 vaut la moitié de la route.
  const progress = Math.max(0, Math.min(1, Math.log10(Math.max(shown, 1) / me.start) / Math.log10(me.goal / me.start)));
  $$('#track i').forEach((c, i) => c.classList.toggle('on', i < Math.floor(progress * 20 + 1e-9)));
}

let celebrated = false;
function setMe(m) {
  // Réponse partie avant une remise à zéro : on l'ignore.
  if (me && m.round < me.round) return;
  // Nouvelle manche : on vide les parties en cours à l'écran.
  if (me && m.round !== me.round) { window.onRound?.(); toast('Nouvelle manche : 100 000 jetons'); }
  me = m;
  resetAt = m.resetIn === null ? 0 : Date.now() + m.resetIn;
  showClock();
  $('#pseudo').textContent = m.name;
  roll($('#poker-chips'), m.poker);
  paintBank();
  if (m.won && !celebrated) chipRain();
  celebrated = m.won;
  const busy = m.active.mines || m.active.blackjack || m.active.crash;
  $('#status').textContent = m.won ? 'Million atteint. Ton nom est au hall of fame. Nouvelle partie après le compte à rebours.'
    : m.bankroll === 0 && !busy ? 'Tout perdu. Nouvelle bankroll après le compte à rebours.' : '';
}

// Le compte à rebours n'apparaît que quand la partie est finie.
function showClock() {
  $('.countdown').hidden = $('#reset').hidden = !resetAt;
  if (!resetAt) return;
  const s = Math.max(0, Math.ceil((resetAt - Date.now()) / 1000));
  const clock = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  $('#reset').textContent = `Reset ${clock}`;
  $('#timer').textContent = clock;
  return s;
}
setInterval(() => {
  if (me && showClock() === 0) refresh();
}, 1000);

async function loadOnline() {
  try {
    const { online } = await api('online?sid=' + sid);
    $('#live').textContent = `${online} en ligne`;
  } catch { /* on réessaie au prochain passage */ }
}
loadOnline();
setInterval(loadOnline, 15000);

async function refresh() {
  try { setMe(await api('me')); } catch (e) { toast(e.message); }
}

function askName() {
  $('#name-input').value = me?.name || '';
  $('#namebox').showModal();
}
$('#namebox').addEventListener('close', async () => {
  const d = await call('name', { name: $('#name-input').value });
  if (!d) askName();
});
$('#pseudo').onclick = askName;

/* ---------- Navigation ---------- */
// Easter egg : 5 appuis d'affilée sur « Casino » remettent la bankroll à zéro.
let taps = 0, lastTap = 0;
async function secretReset(page) {
  const now = performance.now();
  taps = page !== 'casino' ? 0 : now - lastTap < 800 ? taps + 1 : 1;
  lastTap = now;
  if (taps < 5) return;
  taps = 0;
  await call('reset');
}
$$('nav button').forEach(b => b.onclick = () => {
  secretReset(b.dataset.page);
  $$('nav button').forEach(x => x.classList.toggle('on', x === b));
  for (const p of ['casino', 'poker', 'fame']) $('#page-' + p).hidden = p !== b.dataset.page;
  if (b.dataset.page === 'fame') loadFame();
  if (b.dataset.page === 'poker') loadLobby();
  refresh();
});
$$('#games button').forEach(b => b.onclick = () => {
  $$('#games button').forEach(x => x.classList.toggle('on', x === b));
  $$('.game').forEach(g => g.hidden = g.id !== 'game-' + b.dataset.game);
});

const amountInput = $('#amount');
$$('[data-chip]').forEach(b => b.onclick = () => { amountInput.value = Math.max(1, Math.min(Number(b.dataset.chip), me.bankroll)); });
const amount = () => Math.floor(Number(amountInput.value));
$$('[data-amt]').forEach(b => b.onclick = () => {
  const v = { half: Math.floor(amount() / 2), double: amount() * 2, all: me.bankroll }[b.dataset.amt];
  amountInput.value = Math.max(1, Math.min(v, me.bankroll));
});

function say(id, text, cls = '') {
  const e = $(id);
  e.textContent = text;
  e.className = 'result ' + cls;
}
const outcome = (payout, stake) => payout > stake ? [`+${fmt(payout - stake)}`, 'win'] : payout === stake ? ['Mise rendue', ''] : [`-${fmt(stake - payout)}`, 'lose'];

/* ---------- Roulette ---------- */
const rBets = new Map();
const rCells = new Map();
buildWheel($('#r-wheel'));

// pos = [colonne, ligne, largeur, hauteur], mob = [colonne, ligne, largeur] (grille de 6)
function addCell(type, value, label, cls, pos, mob) {
  const key = `${type}:${value ?? ''}`;
  const b = el('button', cls, label);
  const vars = { '--c': pos[0], '--r': pos[1], '--cs': pos[2] || 1, '--rs': pos[3] || 1, '--mc': mob[0], '--mr': mob[1], '--mcs': mob[2] || 2 };
  for (const [k, v] of Object.entries(vars)) b.style.setProperty(k, v);
  b.onclick = () => {
    const a = amount();
    const total = [...rBets.values()].reduce((s, x) => s + x.amount, 0);
    if (!(a >= 1) || total + a > me.bankroll) return toast('Pas assez de jetons');
    const bet = rBets.get(key) || { type, value, amount: 0 };
    bet.amount += a;
    rBets.set(key, bet);
    drawBets();
  };
  rCells.set(key, b);
  $('#r-board').append(b);
}

function drawBets() {
  for (const [key, b] of rCells) {
    b.querySelector('.stack')?.remove();
    const bet = rBets.get(key);
    if (bet) b.append(chipStack(bet.amount));
  }
  const total = [...rBets.values()].reduce((s, x) => s + x.amount, 0);
  $('#r-total').textContent = total ? `Total misé : ${fmt(total)}` : '';
}

addCell('number', 0, '0', 'green', [1, 1, 1, 3], [1, 1, 6]);
for (let n = 1; n <= 36; n++) {
  const col = Math.ceil(n / 3), line = (n - 1) % 3;
  addCell('number', n, String(n), REDS.has(n) ? 'red' : 'black', [col + 1, 3 - line], [line * 2 + 1, col + 1]);
}
for (const c of [1, 2, 3]) addCell('column', c, '2:1', '', [14, 4 - c], [c * 2 - 1, 14]);
for (const d of [1, 2, 3]) addCell('dozen', d, `${d * 12 - 11} à ${d * 12}`, '', [d * 4 - 2, 4, 4], [d * 2 - 1, 15]);
[['low', '1-18', ''], ['even', 'Pair', ''], ['red', 'Rouge', 'red'], ['black', 'Noir', 'black'], ['odd', 'Impair', ''], ['high', '19-36', '']]
  .forEach(([type, label, cls], i) => addCell(type, undefined, label, cls, [i * 2 + 2, 5, 2], [(i % 3) * 2 + 1, 16 + Math.floor(i / 3)]));

$('#r-clear').onclick = () => { rBets.clear(); drawBets(); };
$('#r-spin').onclick = async () => {
  if (!rBets.size) return toast('Pose une mise sur le tapis');
  const btn = $('#r-spin');
  btn.disabled = true;
  const d = await call('casino/roulette', { bets: [...rBets.values()] }, { deferred: true });
  if (!d) { btn.disabled = false; return; }
  $$('#r-board .hit').forEach(x => x.classList.remove('hit'));
  say('#r-result', 'La bille tourne…');
  await spinWheel($('#r-wheel'), d.result.number);
  const r = d.result;
  const [text, cls] = outcome(r.payout, r.stake);
  say('#r-result', `${r.number} ${{ red: 'rouge', black: 'noir', green: 'vert' }[r.color]} : ${text}`, cls);
  rCells.get(`number:${r.number}`).classList.add('hit');
  d.apply();
  btn.disabled = false;
  if ([...rBets.values()].reduce((s, x) => s + x.amount, 0) > me.bankroll) { rBets.clear(); drawBets(); }
};

/* ---------- Blackjack ---------- */
function bjRender(v) {
  hand($('#bj-dealer'), 'bj-d', v.dealer, $('#bj-shoe'));
  hand($('#bj-player'), 'bj-p', v.player, $('#bj-shoe'));
  if (v.left !== undefined) $('#bj-left').textContent = v.shuffled ? 'Sabot remélangé' : `Sabot : ${v.left} cartes`;
  $('#bj-dv').textContent = v.dealerValue;
  $('#bj-pv').textContent = v.playerValue;
  if (v.over) say('#bj-result', `${v.result} (${outcome(v.payout, v.bet)[0]})`, outcome(v.payout, v.bet)[1]);
  else say('#bj-result', `Mise : ${fmt(v.bet)}`);
  $('#bj-deal').disabled = !v.over;
  $$('[data-bj]').forEach(b => b.disabled = v.over || (b.dataset.bj === 'double' && v.player.length !== 2));
}
$('#bj-deal').onclick = async () => {
  const d = await call('casino/blackjack/start', { amount: amount() });
  if (!d) return;
  seen.delete('bj-d');
  seen.delete('bj-p');
  bjRender(d.result);
};
$$('[data-bj]').forEach(b => b.onclick = async () => {
  const d = await call('casino/blackjack/action', { action: b.dataset.bj });
  if (d) bjRender(d.result);
});

/* ---------- Machine à sous ---------- */
$('#s-spin').onclick = async () => {
  const btn = $('#s-spin');
  btn.disabled = true;
  const d = await call('casino/slots', { amount: amount() }, { deferred: true });
  if (!d) { btn.disabled = false; return; }
  say('#s-result', '');
  await spinReels($('#reels'), ['🍒', '🍋', '🔔', '⭐', '💎', '7️⃣'], d.result.reels);
  if (d.result.mult >= 15) chipRain();
  say('#s-result', ...outcome(d.result.payout, d.result.stake));
  d.apply();
  btn.disabled = false;
};

/* ---------- Mines ---------- */
for (let n = 1; n <= 24; n++) $('#m-count').append(new Option(String(n), n));
$('#m-count').value = 3;
const cells = Array.from({ length: 25 }, (_, i) => {
  const b = el('button');
  b.disabled = true;
  b.setAttribute('aria-label', `Case ${i + 1}`);
  b.onclick = async () => {
    const d = await call('casino/mines/pick', { cell: i });
    if (d) minesRender(d.result);
  };
  $('#m-grid').append(b);
  return b;
});
function minesRender(v) {
  cells.forEach((b, i) => {
    const safe = v.picked.includes(i), bomb = v.bombs?.includes(i);
    b.textContent = safe ? '💎' : bomb ? '💣' : '';
    b.className = safe ? 'safe' : bomb ? (v.hit === i ? 'bomb' : 'ghost') : '';
    b.disabled = v.over || safe;
  });
  $('#m-start').disabled = !v.over;
  $('#m-cash').disabled = v.over || !v.picked.length;
  $('#m-cash').textContent = !v.over && v.picked.length ? `Encaisser ${fmt(Math.floor(v.bet * v.mult))}` : 'Encaisser';
  if (v.over) say('#m-result', ...outcome(v.payout, v.bet));
  else say('#m-result', `×${v.mult.toFixed(2)}${v.next ? `, prochaine case ×${v.next.toFixed(2)}` : ''}`);
}
$('#m-start').onclick = async () => {
  const d = await call('casino/mines/start', { amount: amount(), mines: Number($('#m-count').value) });
  if (d) minesRender(d.result);
};
$('#m-cash').onclick = async () => {
  const d = await call('casino/mines/cashout');
  if (d) minesRender(d.result);
};

/* ---------- Crash ---------- */
const canvas = $('#c-canvas'), ctx = canvas.getContext('2d');
let flight = null;

function drawFlight(ms, crashed) {
  const { width: w, height: h } = canvas;
  ctx.clearRect(0, 0, w, h);
  const maxT = Math.max(8000, ms), maxM = Math.max(2, Math.exp(0.00012 * ms));
  ctx.beginPath();
  for (let i = 0; i <= 80; i++) {
    const t = (ms * i) / 80;
    const x = (t / maxT) * (w - 40) + 20;
    const y = h - 20 - ((Math.exp(0.00012 * t) - 1) / (maxM - 1)) * (h - 60);
    i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
  }
  ctx.strokeStyle = crashed ? '#e5383b' : '#ffc43d';
  ctx.lineWidth = 6;
  ctx.stroke();
}

function flightControls(on) {
  $('#c-go').disabled = on;
  $('#c-cash').disabled = !on;
}

function endFlight(r) {
  flight = null;
  flightControls(false);
  const m = $('#c-mult');
  if (r.crashed == null) { m.textContent = '×1.00'; return; }
  drawFlight(Math.log(r.mult) / 0.00012, r.crashed);
  m.textContent = r.crashed ? `Crash ×${r.point.toFixed(2)}` : `×${r.mult.toFixed(2)}`;
  m.style.color = r.crashed ? 'var(--pink)' : 'var(--green)';
  if (!r.crashed) toast(`Encaissé : ${fmt(r.payout)}`);
}

function startFlight(elapsed) {
  flight = { start: performance.now() - elapsed, polled: 0, busy: false };
  flightControls(true);
  $('#c-mult').style.color = '';
  const f = flight;
  const frame = async now => {
    if (flight !== f) return;
    const ms = now - f.start;
    drawFlight(ms, false);
    $('#c-mult').textContent = `×${Math.exp(0.00012 * ms).toFixed(2)}`;
    // Seul le serveur sait quand ça crashe : on lui demande régulièrement.
    if (!f.busy && now - f.polled > 250) {
      f.busy = true;
      f.polled = now;
      api('casino/crash/status', {}).then(d => {
        if (flight === f && d.result.over) { setMe(d.me); endFlight(d.result); }
      }).catch(() => {}).finally(() => f.busy = false);
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

$('#c-go').onclick = async () => {
  const auto = $('#c-auto').value ? Number($('#c-auto').value) : null;
  $('#c-go').disabled = true;
  const d = await call('casino/crash/start', { amount: amount(), auto });
  if (d) startFlight(0);
  else $('#c-go').disabled = false;
};
$('#c-cash').onclick = async () => {
  const d = await call('casino/crash/cashout');
  if (d && flight) endFlight(d.result);
};

/* ---------- Poker ---------- */
let stream = null, state = null, turnEnd = 0;

async function loadLobby() {
  try {
    const l = await api('poker/lobby?sid=' + sid);
    $('#online').textContent = l.seated ? `${l.seated} joueur${l.seated > 1 ? 's' : ''} aux tables` : 'Personne aux tables : des robots jouent avec toi.';
    if (l.mine) openTable(l.mine);
    else closeTable();
  } catch (e) { toast(e.message); }
}

function openTable(id) {
  $('#page-poker').classList.add('seated');
  $('#lobby').hidden = true;
  $('#table').hidden = false;
  if (stream?.tableId === id) return;
  stream?.close();
  stream = new EventSource(`/api/poker/stream?table=${id}&sid=${sid}`);
  stream.tableId = id;
  stream.onmessage = e => renderTable(JSON.parse(e.data));
}

function closeTable() {
  $('#page-poker').classList.remove('seated');
  for (const k of [...seen.keys()]) if (k.startsWith('pk')) seen.delete(k);
  stream?.close();
  stream = null;
  state = null;
  $('#lobby').hidden = false;
  $('#table').hidden = true;
}

$('#join').onclick = async () => {
  const d = await call('poker/join', { sid, buyIn: Number($('#buyin').value) });
  if (d) openTable(d.result.table);
};
$('#leave').onclick = async () => {
  await call('poker/leave', { sid });
  closeTable();
  loadLobby();
  setTimeout(refresh, 800);
};

// Positions autour de la table, la tienne toujours en bas.
const SPOTS = [[50, 86], [13, 69], [13, 29], [50, 12], [87, 29], [87, 69]];

function renderTable(t) {
  const wasShowdown = state?.phase === 'showdown';
  state = t;
  // Éjecté (inactif ou plus de jetons) : retour à l'accueil du poker.
  if (t.me < 0) { toast('Tu as quitté la table'); closeTable(); loadLobby(); refresh(); return; }
  turnEnd = Date.now() + t.timeLeft;
  $('#t-name').textContent = t.name;
  hand($('#board'), 'pk-board', t.board, $('#deck'));
  if (t.pot) $('#pot').replaceChildren(chipStack(t.pot), el('span', '', `Pot ${fmt(t.pot)}`));
  else $('#pot').textContent = t.phase === 'waiting' ? 'En attente d’un autre joueur' : '';
  $('#winners').replaceChildren(...(t.phase === 'showdown' ? t.winners : []).map(w => el('div', 'win', `${w.name} +${fmt(w.amount)}${w.hand ? ` (${w.hand})` : ''}`)));
  const seats = t.seats.map((p, i) => {
    const [x, y] = SPOTS[(i - t.me + 6) % 6];
    if (!p) return null;
    const s = el('div', `seat${i === t.toAct ? ' turn' : ''}${p.folded ? ' folded' : ''}`);
    s.style.left = x + '%';
    s.style.top = y + '%';
    const cards = el('div', 'cards');
    const plate = el('div', 'plate');
    plate.append(el('b', '', p.name), el('span', '', p.allIn ? 'Tapis' : fmt(p.stack)));
    if (i === t.button) plate.append(el('span', 'dealer', 'D'));
    if (i === t.toAct) {
      const bar = el('i', 'timer');
      bar.animate([{ transform: `scaleX(${t.timeLeft / 30000})` }, { transform: 'scaleX(0)' }], { duration: t.timeLeft, fill: 'forwards' });
      plate.append(bar);
    }
    const bet = el('div', 'bet');
    if (p.bet) bet.append(chipStack(p.bet));
    s.append(cards, plate, bet);
    s.cards = [i, cards, p.cards];
    return s;
  });
  $('#seats').replaceChildren(...seats.filter(Boolean));
  // Les mains sont remplies une fois en place, pour que les cartes partent du sabot.
  for (const s of seats.filter(Boolean)) {
    const [i, host, cards] = s.cards;
    if (!cards.length) seen.delete('pk' + i);
    hand(host, 'pk' + i, cards, $('#deck'));
  }
  $('#log').replaceChildren(...t.log.slice(-5).map(x => el('li', '', x)));

  const mine = t.toAct === t.me;
  $('#actions').hidden = !mine;
  if (mine) {
    const p = t.seats[t.me];
    const owed = t.currentBet - p.bet;
    const max = p.bet + p.stack;
    $('[data-act=check]').hidden = owed > 0;
    $('[data-act=call]').hidden = owed <= 0;
    $('[data-act=call]').textContent = `Suivre ${fmt(Math.min(owed, p.stack))}`;
    const canRaise = !p.acted && max > t.currentBet;
    for (const s of ['[data-act=raise]', '[data-act=allin]', '#raise-to']) $(s).hidden = !canRaise;
    $('#raise-to').value = Math.min(t.minRaiseTo, max);
    $('#raise-to').max = max;
  }
  if (t.phase === 'showdown' && !wasShowdown) refresh();
}

setInterval(() => {
  if (!state || state.toAct < 0) return;
  const s = Math.max(0, Math.ceil((turnEnd - Date.now()) / 1000));
  const who = state.toAct === state.me ? 'À toi de jouer' : `Au tour de ${state.seats[state.toAct]?.name}`;
  $('#winners').textContent = `${who} (${s} s)`;
}, 250);

$$('[data-act]').forEach(b => b.onclick = () => {
  const p = state.seats[state.me];
  let action = b.dataset.act, to = Number($('#raise-to').value);
  if (action === 'allin') { action = 'raise'; to = p.bet + p.stack; }
  call('poker/action', { sid, action, to });
});

/* ---------- Hall of fame ---------- */
function fillRows(id, rows, empty, cols) {
  const body = $(id);
  if (!rows.length) {
    const td = el('td', '', empty);
    td.colSpan = cols;
    const tr = el('tr');
    tr.append(td);
    return body.replaceChildren(tr);
  }
  body.replaceChildren(...rows.map(r => {
    const tr = el('tr');
    tr.append(...r.map(v => el('td', '', v)));
    return tr;
  }));
}

async function loadFame() {
  try {
    const { fame, today } = await api('fame');
    const dur = ms => ms < 3600000 ? `${Math.max(1, Math.round(ms / 60000))} min` : `${Math.floor(ms / 3600000)} h ${String(Math.round(ms / 60000) % 60).padStart(2, '0')}`;
    const first = [...fame].reverse().slice(0, 3);
    $('#podium').replaceChildren(...[1, 0, 2].map(i => {
      const f = first[i];
      const s = el('div', `step p${i + 1}${f ? '' : ' empty'}`);
      s.append(el('b', '', f ? f.name : 'Libre'), el('small', '', f ? `${fmt(f.bets)} mises, ${dur(f.time)}` : 'à prendre'), el('div', '', String(i + 1)));
      return s;
    }));
    fillRows('#fame', fame.map(f => [f.name, new Date(f.at).toLocaleDateString(LOCALE), dur(f.time), fmt(f.bets), f.game]), 'Personne n’a encore atteint le million. La première place est libre.', 5);
    fillRows('#today', today.map(p => [p.name, fmt(p.best), fmt(p.bankroll), fmt(p.bets)]), 'Aucune mise aujourd’hui.', 4);
  } catch (e) { toast(e.message); }
}

/* ---------- Démarrage : reprendre les parties en cours ---------- */
[{ r: 'A', s: '♠' }, { r: 'K', s: '♥' }, { r: 'Q', s: '♣' }, { r: 'J', s: '♦' }, { r: '10', s: '♠' }].forEach((c, i) => {
  const e = cardNode(c);
  e.style.setProperty('--tilt', `${(i - 2) * 11}deg`);
  e.style.translate = `0 ${Math.abs(i - 2) * 12}px`;
  $('#fan').append(e);
});
(async () => {
  await refresh();
  if (!me) return;
  if (!me.name) askName();
  if (me.active.mines) minesRender(me.active.mines);
  if (me.active.blackjack) bjRender(me.active.blackjack);
  if (me.active.crash) startFlight(me.active.crash.elapsed);
})();
