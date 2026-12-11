'use strict';
// Poulet, Plinko, pile ou face et trading. Les résultats sont tirés par le serveur.

/* ---------- Le poulet ---------- */
let kTable = null, kLevel = 'facile', kGame = null, kBusy = false;

function drawRoad(step = 0, dead = false) {
  if (!kTable) return;
  const road = $('#k-road');
  const side = el('div', 'lane side');
  if (!step && !dead) side.append(el('span', 'hen', '🐔'));
  road.replaceChildren(side, ...kTable[kLevel].map((m, i) => {
    const n = i + 1;
    const lane = el('div', `lane${n <= step ? ' done' : ''}`);
    const here = dead ? n === step + 1 : n === step;
    if (here) lane.append(el('span', 'hen', dead ? '💥' : '🐔'));
    // Des voitures roulent sur les voies pas encore traversées.
    if (dead && here) lane.append(el('span', 'car hit', '🚗'));
    else if (n > step) {
      const car = el('span', 'car', ['🚗', '🚕', '🚙', '🚚'][i % 4]);
      car.style.setProperty('--d', `${1.3 + ((i * 7) % 5) * 0.35}s`);
      car.style.setProperty('--w', `-${(i * 0.6) % 2}s`);
      lane.append(car);
    }
    lane.append(el('b', '', `×${m.toFixed(2)}`));
    return lane;
  }));
  const spot = road.children[dead ? step + 1 : step];
  road.scrollTo({ left: spot.offsetLeft - road.offsetLeft - road.clientWidth / 3, behavior: 'smooth' });
}

function kRender(v) {
  kGame = v && !v.over ? v : null;
  if (v) kLevel = v.level;
  $$('[data-level]').forEach(b => { b.classList.toggle('on', b.dataset.level === kLevel); b.disabled = !!kGame; });
  $('#k-go').textContent = kGame ? 'Traverser' : 'Jouer';
  $('#k-cash').disabled = !kGame || !kGame.step;
  $('#k-cash').textContent = kGame?.step ? `Encaisser ${fmt(Math.floor(kGame.bet * kGame.mult))}` : 'Encaisser';
  drawRoad(v?.step || 0, v?.dead);
  if (!v) say('#k-result', 'Chaque voie passée fait monter le multiplicateur');
  else if (v.over) say('#k-result', v.dead ? `Écrasé : -${fmt(v.bet)}` : outcome(v.payout, v.bet)[0], v.dead ? 'lose' : 'win');
  else say('#k-result', v.step ? `×${v.mult.toFixed(2)}` : 'Fais le premier pas');
}

$$('[data-level]').forEach(b => b.onclick = () => { kLevel = b.dataset.level; kRender(null); });
$('#k-go').onclick = async () => {
  if (kBusy) return;
  kBusy = true;
  const d = kGame ? await call('casino/chicken/step') : await call('casino/chicken/start', { amount: amount(), level: kLevel });
  if (d) kRender(d.result);
  await wait(300);
  kBusy = false;
};
$('#k-cash').onclick = async () => {
  const d = await call('casino/chicken/cashout');
  if (d) kRender(d.result);
};

/* ---------- Plinko ---------- */
const pCanvas = $('#p-canvas'), pc = pCanvas.getContext('2d');
let pTables = null, ROWS = 12, GAP = 37;
const pegX = (row, i) => 260 + (i - row / 2) * GAP;
const pegY = row => 24 + row * (372 / ROWS);

function drawPlinko(dots = [], lit = new Set()) {
  pc.clearRect(0, 0, 520, 440);
  pc.fillStyle = '#f7f1e1';
  for (let r = 1; r <= ROWS; r++)
    for (let i = 0; i <= r; i++) { pc.beginPath(); pc.arc(pegX(r, i), pegY(r), ROWS > 13 ? 3 : 4, 0, 7); pc.fill(); }
  const mults = pTables?.[$('#p-risk').value][ROWS] || [];
  pc.font = `bold ${GAP < 34 ? 10 : 12}px system-ui`;
  pc.textAlign = 'center';
  mults.forEach((m, i) => {
    const x = pegX(ROWS, i);
    pc.fillStyle = lit.has(i) ? '#f7f1e1' : m >= 4 ? '#e5383b' : m >= 1 ? '#ffc43d' : '#4d7ea8';
    pc.fillRect(x - GAP / 2 + 1, 412, GAP - 2, 24);
    pc.fillStyle = '#10151c';
    pc.fillText(GAP < 34 ? String(m) : `×${m}`, x, 428);
  });
  pc.fillStyle = '#ffc43d';
  for (const [x, y] of dots) {
    pc.beginPath();
    pc.arc(x, y, ROWS > 13 ? 7 : 9, 0, 7);
    pc.fill();
  }
}

function setBoard() {
  ROWS = Number($('#p-rows').value);
  GAP = Math.min(44, 480 / (ROWS + 1));
  drawPlinko();
}
for (let n = 8; n <= 16; n++) $('#p-rows').append(new Option(String(n), n));
$('#p-rows').value = 12;
$('#p-rows').onchange = $('#p-risk').onchange = setBoard;

// Autant de billes qu'on veut : une seule boucle les anime toutes.
const balls = [], flashes = new Map();
let queued = 0, looping = false, line = Promise.resolve(), holding = 0, lastRain = 0;
const PER = 150;
const lockBoard = () => $('#p-rows').disabled = $('#p-risk').disabled = !!(queued || balls.length);

function launch(r) {
  // Points de passage : départ, un rebond par rangée, puis la case.
  const dx = Math.random() * 6 - 3;
  const points = [[260 + dx, 4]];
  let right = 0;
  r.path.forEach((bit, row) => { points.push([pegX(row, right) + dx, pegY(row) - 11]); right += bit; });
  points.push([pegX(ROWS, r.slot), 405]);
  balls.push({ ...r, points, began: performance.now() });
  if (!looping) { looping = true; requestAnimationFrame(animate); }
}

function land(b, now) {
  flashes.set(b.slot, now + 300);
  unlanded -= b.payout;
  paintBank();
  const [text, cls] = outcome(b.payout, b.stake);
  say('#p-result', `×${b.mult} : ${text}`, cls);
  if (b.mult >= 11 && now - lastRain > 2000) { lastRain = now; chipRain(); }
}

function animate(now) {
  const dots = [];
  for (let n = balls.length - 1; n >= 0; n--) {
    const b = balls[n], t = Math.max(0, (now - b.began) / PER), i = Math.floor(t);
    if (i >= b.points.length - 1) { balls.splice(n, 1); land(b, now); continue; }
    const k = t - i, [ax, ay] = b.points[i], [bx, by] = b.points[i + 1];
    dots.push([ax + (bx - ax) * k, ay + (by - ay) * k * k - Math.sin(k * Math.PI) * 9]);
  }
  for (const [slot, until] of flashes) if (now > until) flashes.delete(slot);
  drawPlinko(dots, new Set(flashes.keys()));
  looping = !!(balls.length || flashes.size);
  if (looping) requestAnimationFrame(animate);
  else lockBoard();
}

function drop() {
  const bet = { amount: amount(), rows: ROWS, risk: $('#p-risk').value };
  queued++;
  lockBoard();
  // Les mises partent l'une après l'autre pour que la bankroll reste dans l'ordre.
  line = line.then(async () => {
    try {
      const d = await api('casino/plinko', bet);
      if (d.me.round < me.round) return;
      unlanded += d.result.payout;
      setMe(d.me);
      launch(d.result);
    } catch (e) {
      stopHolding();
      toast(e.message);
    } finally {
      queued--;
      lockBoard();
    }
  });
}

function stopHolding() { clearInterval(holding); holding = 0; }
const dropButton = $('#p-drop');
dropButton.onpointerdown = e => {
  if (e.button) return;
  stopHolding();
  drop();
  holding = setInterval(() => { if (queued < 3) drop(); }, 140);
};
dropButton.onpointerup = dropButton.onpointerleave = dropButton.onpointercancel = stopHolding;
dropButton.oncontextmenu = e => e.preventDefault();
// Clavier (Entrée, Espace) : un clic sans pointeur.
dropButton.onclick = e => { if (!e.detail) drop(); };
window.addEventListener('blur', stopHolding);

/* ---------- Pile ou face ---------- */
let turns = 0;
$$('[data-side]').forEach(b => b.onclick = async () => {
  const buttons = $$('[data-side]');
  buttons.forEach(x => x.disabled = true);
  const d = await call('casino/coin', { amount: amount(), choice: b.dataset.side }, { deferred: true });
  if (d) {
    say('#f-result', 'La pièce tourne…');
    turns += 5;
    $('#coin').style.transform = `rotateY(${turns * 360 + (d.result.side === 'face' ? 180 : 0)}deg)`;
    await wait(1650);
    const [text, cls] = outcome(d.result.payout, d.result.stake);
    say('#f-result', `${d.result.side === 'face' ? 'Face' : 'Pile'} : ${text}`, cls);
    d.apply();
  }
  buttons.forEach(x => x.disabled = false);
});

/* ---------- Keno ---------- */
let nTables = null, nBusy = false;
const picks = new Set();
const tiles = Array.from({ length: 40 }, (_, i) => {
  const n = i + 1, b = el('button', '', String(n));
  b.onclick = () => {
    if (nBusy) return;
    if (picks.has(n)) picks.delete(n);
    else if (picks.size < 10) picks.add(n);
    else return toast('10 numéros maximum');
    nShow();
  };
  $('#n-grid').append(b);
  return b;
});

function nShow(hits = -1) {
  if (hits < 0) tiles.forEach((b, i) => b.className = picks.has(i + 1) ? 'pick' : '');
  const row = picks.size && nTables ? nTables[$('#n-risk').value][picks.size - 1] : [];
  $('#n-pays').replaceChildren(...row.map((m, i) => {
    const s = el('span', i === hits ? 'on' : '');
    s.append(el('b', '', `×${m}`), `${i} trouvé${i > 1 ? 's' : ''}`);
    return s;
  }));
}
$('#n-risk').onchange = () => nShow();
$('#n-clear').onclick = () => { if (nBusy) return; picks.clear(); nShow(); say('#n-result', ''); };
$('#n-auto').onclick = () => {
  if (nBusy) return;
  const wanted = picks.size || 10;
  picks.clear();
  while (picks.size < wanted) picks.add(1 + Math.floor(Math.random() * 40));
  nShow();
};
$('#n-play').onclick = async () => {
  if (!picks.size) return toast('Choisis au moins un numéro');
  nBusy = true;
  $('#n-play').disabled = true;
  const d = await call('casino/keno', { amount: amount(), picks: [...picks], risk: $('#n-risk').value }, { deferred: true });
  if (d) {
    nShow();
    say('#n-result', 'Tirage…');
    for (const n of d.result.drawn) { tiles[n - 1].classList.add('drawn'); await wait(110); }
    const r = d.result;
    nShow(r.hits);
    say('#n-result', `${r.hits} trouvé${r.hits > 1 ? 's' : ''}, ×${r.mult} : ${outcome(r.payout, r.stake)[0]}`, outcome(r.payout, r.stake)[1]);
    if (r.mult >= 15) chipRain();
    d.apply();
  }
  nBusy = false;
  $('#n-play').disabled = false;
};

/* ---------- Hi-Lo ---------- */
let hBusy = false;
function hRender(v) {
  const live = !!v && !v.over;
  $('#h-history').replaceChildren(...(v?.history || []).map(cardNode));
  $('#h-card').replaceChildren(...(v ? [cardNode(v.card)] : []));
  $$('[data-hilo]').forEach(b => {
    const o = v?.options[b.dataset.hilo];
    b.disabled = !live;
    if (o) b.replaceChildren(o.label, el('small', '', `${(o.chance * 100).toFixed(1)} %, ×${(v.mult * o.mult).toFixed(2)}`));
  });
  $('#h-start').disabled = live;
  $('#h-cash').disabled = !live || !v.wins;
  $('#h-cash').textContent = live && v.wins ? `Encaisser ${fmt(Math.floor(v.bet * v.mult))}` : 'Encaisser';
  if (!v) say('#h-result', 'As le plus bas, roi le plus haut');
  else if (v.over) say('#h-result', v.payout ? outcome(v.payout, v.bet)[0] : `Perdu : -${fmt(v.bet)}`, v.payout ? 'win' : 'lose');
  else say('#h-result', v.wins ? `×${v.mult.toFixed(2)}` : 'Plus haute ou plus basse ?');
}
async function hCall(path, body) {
  if (hBusy) return;
  hBusy = true;
  const d = await call(path, body);
  if (d) hRender(d.result);
  hBusy = false;
}
$('#h-start').onclick = () => hCall('casino/hilo/start', { amount: amount() });
$('#h-cash').onclick = () => hCall('casino/hilo/cashout');
$$('[data-hilo]').forEach(b => b.onclick = () => hCall('casino/hilo/play', { choice: b.dataset.hilo }));

/* ---------- Trading ---------- */
const xCanvas = $('#x-canvas'), xc = xCanvas.getContext('2d');
let xPosition = null, xSeenLiquidation = null, xBusy = false;
const price = v => v.toLocaleString(LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function drawChart(history, pos) {
  const w = 800, h = 300;
  let min = Math.min(...history), max = Math.max(...history);
  if (pos) { min = Math.min(min, pos.entry); max = Math.max(max, pos.entry); }
  const pad = (max - min) * 0.12 || 1;
  min -= pad; max += pad;
  const y = v => h - ((v - min) / (max - min)) * h;
  xc.clearRect(0, 0, w, h);
  xc.beginPath();
  history.forEach((v, i) => { const x = (i / (history.length - 1)) * w; i ? xc.lineTo(x, y(v)) : xc.moveTo(x, y(v)); });
  xc.strokeStyle = '#ffc43d';
  xc.lineWidth = 3;
  xc.stroke();
  if (!pos) return;
  for (const [v, color, label] of [[pos.entry, '#f7f1e1', 'Entrée'], [pos.liq, '#ff5d60', 'Liquidation']]) {
    const at = Math.max(2, Math.min(h - 2, y(v)));
    xc.setLineDash([8, 6]);
    xc.strokeStyle = xc.fillStyle = color;
    xc.lineWidth = 2;
    xc.beginPath(); xc.moveTo(0, at); xc.lineTo(w, at); xc.stroke();
    xc.setLineDash([]);
    xc.font = 'bold 15px system-ui';
    xc.fillText(`${tr(label)} ${price(v)}`, 8, at < 20 ? at + 17 : at - 6);
  }
}

function xRender(pos) {
  xPosition = pos;
  $$('[data-open]').forEach(b => b.disabled = !!pos);
  $('#x-close').disabled = !pos;
  if (!pos) return;
  const pnl = pos.equity - pos.bet;
  say('#x-result', `${pos.side === 'long' ? 'Long' : 'Short'} ×${pos.lev} : ${pnl >= 0 ? '+' : ''}${fmt(pnl)}`, pnl >= 0 ? 'win' : 'lose');
}

async function pollMarket() {
  if (xBusy || document.hidden || $('#page-casino').hidden || $('#game-futures').hidden) return;
  xBusy = true;
  try {
    const d = await api('futures');
    setMe(d.me);
    $('#x-price').textContent = price(d.price);
    xRender(d.position);
    drawChart(d.history, d.position);
    if (d.liquidated && d.liquidated.at !== xSeenLiquidation) {
      xSeenLiquidation = d.liquidated.at;
      say('#x-result', `Liquidé : -${fmt(d.liquidated.bet)}`, 'lose');
    }
  } catch { /* on réessaie au prochain passage */ }
  xBusy = false;
}
setInterval(pollMarket, 500);

const lev = $('#x-lev');
const showLev = () => $('#x-levv').textContent = `×${lev.value}`;
lev.oninput = showLev;
$$('[data-lev]').forEach(b => b.onclick = () => { lev.value = b.dataset.lev; showLev(); });
$$('[data-open]').forEach(b => b.onclick = async () => {
  const d = await call('casino/futures/open', { amount: amount(), side: b.dataset.open, lev: Number(lev.value) });
  if (d) xRender(d.result);
});
$('#x-close').onclick = async () => {
  const d = await call('casino/futures/close');
  if (!d) return;
  xRender(null);
  const [text, cls] = outcome(d.result.payout, d.result.bet);
  say('#x-result', `Position fermée : ${text}`, cls);
};

/* ---------- Nouvelle manche ---------- */
window.onRound = () => {
  stopHolding();
  balls.length = 0;
  unlanded = 0;
  flashes.clear();
  lockBoard();
  drawPlinko();
  flight = null;
  flightControls(false);
  $('#c-mult').textContent = '×1.00';
  cells.forEach(b => { b.textContent = ''; b.className = ''; b.disabled = true; });
  $('#m-start').disabled = false;
  $('#m-cash').disabled = true;
  $('#bj-deal').disabled = false;
  $$('[data-bj]').forEach(b => b.disabled = true);
  $('#bj-dealer').replaceChildren();
  $('#bj-player').replaceChildren();
  $('#bj-dv').textContent = $('#bj-pv').textContent = '';
  for (const id of ['#m-result', '#bj-result']) say(id, '');
  rBets.clear();
  drawBets();
  kRender(null);
  hRender(null);
  picks.clear();
  nShow();
  say('#n-result', '');
  xRender(null);
  say('#x-result', '');
};

(async () => {
  setBoard();
  try {
    const [games, m] = await Promise.all([api('games'), api('me')]);
    pTables = games.plinko;
    kTable = games.chicken;
    drawPlinko();
    kRender(m.active.chicken);
    nTables = games.keno;
    if (m.active.hilo) hRender(m.active.hilo);
  } catch (e) { toast(e.message); }
})();
