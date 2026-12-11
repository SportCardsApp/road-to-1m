'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { createHmac, randomBytes, randomInt } = require('crypto');
const G = require('./games');
const P = require('./poker');
const store = require('./store');

const { GameError } = G;
const PORT = Number(process.env.PORT) || 3000;
const START = 10000, GOAL = 1000000, POKER_DAILY = 100000, DAY = 24 * 3600 * 1000;
// Derrière Render, Cloudflare écrit la vraie IP dans cet en-tête.
const IP_HEADER = process.env.IP_HEADER || (process.env.RENDER ? 'cf-connecting-ip' : '');

let db = { salt: randomBytes(16).toString('hex'), players: {}, fame: [] };
let dirty = false;
const tables = new Map();
const streams = new Set();

/* ---------- Joueurs (une bankroll par IP, remise à zéro toutes les 24 h) ---------- */
function clientIp(req) {
  const h = IP_HEADER && req.headers[IP_HEADER];
  return String(h || req.socket.remoteAddress || '?').split(',')[0].trim();
}
// On ne garde jamais l'IP en clair, seulement une empreinte.
const walletId = req => createHmac('sha256', db.salt).update(clientIp(req)).digest('hex').slice(0, 20);

function freshDay(now) {
  return { start: now, bankroll: START, poker: POKER_DAILY, bets: 0, best: START, won: false, game: {} };
}

function player(wid, now = Date.now()) {
  let p = db.players[wid];
  if (!p || now - p.start >= DAY) {
    p = db.players[wid] = { name: p?.name || '', ...freshDay(now) };
    dirty = true;
  }
  return p;
}

function cleanName(raw) {
  return String(raw || '').replace(/[^\p{L}\p{N} _.\-]/gu, '').trim().slice(0, 16);
}

function publicState(p) {
  return {
    name: p.name, bankroll: p.bankroll, poker: p.poker, bets: p.bets, best: p.best, won: p.won,
    resetIn: Math.max(0, p.start + DAY - Date.now()), goal: GOAL, start: START,
    active: {
      mines: p.game.mines ? G.minesView(p.game.mines) : null,
      blackjack: p.game.blackjack ? G.bjView(p.game.blackjack) : null,
      crash: p.game.crash ? { bet: p.game.crash.bet, auto: p.game.crash.auto, elapsed: Date.now() - p.game.crash.start } : null,
    },
  };
}

function ready(p) {
  if (!p.name) throw new GameError('Choisis un pseudo');
  if (p.won) throw new GameError('Million atteint ! Reviens après la remise à zéro');
}

function stake(p, amount) {
  p.bankroll -= amount;
  p.bets++;
  dirty = true;
}

function credit(p, amount, game) {
  p.bankroll += amount;
  p.best = Math.max(p.best, p.bankroll);
  dirty = true;
  if (!p.won && p.bankroll >= GOAL) {
    p.won = true;
    db.fame.push({ name: p.name, at: Date.now(), bets: p.bets, time: Date.now() - p.start, game, amount: p.bankroll });
  }
}

function settleCrash(p, cashout) {
  const g = p.game.crash;
  if (!g) return null;
  const end = G.crashSettle(g, Date.now(), cashout);
  if (!end) return null;
  delete p.game.crash;
  dirty = true;
  if (end.payout) credit(p, end.payout, 'Crash');
  return end;
}

/* ---------- Casino ---------- */
const casino = {
  roulette(p, b) {
    const r = G.roulette(b.bets, p.bankroll);
    stake(p, r.stake); credit(p, r.payout, 'Roulette');
    return r;
  },
  slots(p, b) {
    const r = G.slots(b.amount, p.bankroll);
    stake(p, r.stake); credit(p, r.payout, 'Machine à sous');
    return r;
  },
  'mines/start'(p, b) {
    if (p.game.mines) throw new GameError('Partie déjà en cours');
    const g = G.minesStart(b.amount, b.mines, p.bankroll);
    stake(p, g.bet); p.game.mines = g;
    return G.minesView(g);
  },
  'mines/pick'(p, b) {
    const g = p.game.mines;
    if (!g) throw new GameError('Aucune partie en cours');
    const r = G.minesPick(g, b.cell);
    dirty = true;
    if (!r.over) return G.minesView(g);
    delete p.game.mines;
    if (r.payout) credit(p, r.payout, 'Mines');
    return { ...G.minesView(g, true), payout: r.payout, hit: r.hit };
  },
  'mines/cashout'(p) {
    const g = p.game.mines;
    if (!g) throw new GameError('Aucune partie en cours');
    const payout = G.minesCashout(g);
    delete p.game.mines;
    credit(p, payout, 'Mines');
    return { ...G.minesView(g, true), payout };
  },
  'blackjack/start'(p, b) {
    if (p.game.blackjack) throw new GameError('Main déjà en cours');
    const { g, end } = G.bjStart(b.amount, p.bankroll);
    stake(p, g.bet);
    if (end) credit(p, end.payout, 'Blackjack');
    else p.game.blackjack = g;
    return { ...G.bjView(g, end), payout: end?.payout };
  },
  'blackjack/action'(p, b) {
    const g = p.game.blackjack;
    if (!g) throw new GameError('Aucune main en cours');
    const r = G.bjAction(g, b.action, p.bankroll);
    if (r.extra) p.bankroll -= r.extra;
    dirty = true;
    if (r.over) { delete p.game.blackjack; credit(p, r.payout, 'Blackjack'); }
    return { ...G.bjView(g, r.over ? r : null), payout: r.payout };
  },
  'crash/start'(p, b) {
    settleCrash(p);
    if (p.game.crash) throw new GameError('Vol déjà en cours');
    const g = G.crashStart(b.amount, b.auto, p.bankroll, Date.now());
    stake(p, g.bet); p.game.crash = g;
    return { bet: g.bet, auto: g.auto };
  },
  'crash/status'(p) {
    const end = settleCrash(p);
    return end ? { over: true, ...end } : { over: !p.game.crash };
  },
  'crash/cashout'(p) {
    if (!p.game.crash) throw new GameError('Aucun vol en cours');
    return { over: true, ...settleCrash(p, true) };
  },
};

/* ---------- Poker ---------- */
const hooks = {
  stale: s => player(s.wid).start !== s.epoch,
  cashOut(s) {
    const p = player(s.wid);
    // Les jetons d'une journée expirée disparaissent avec elle.
    if (p.start === s.epoch) { p.poker += s.stack; dirty = true; }
    s.stack = 0;
  },
};

function addTable(id, name) {
  const t = new P.Table({ id, name }, hooks);
  tables.set(id, t);
  return t;
}
for (let n = 1; n <= 3; n++) addTable('t' + n, `Table ${n}`);

const seatedAt = sid => [...tables.values()].find(t => t.find(sid) >= 0);
const validSid = s => typeof s === 'string' && /^[a-f0-9]{32}$/.test(s);

function lobby(sid) {
  const all = [...tables.values()];
  return {
    online: all.reduce((a, t) => a + t.players().length, 0),
    mine: seatedAt(sid)?.id || null,
    blinds: [P.SB, P.BB], minBuy: P.MIN_BUY, maxBuy: P.MAX_BUY,
  };
}

// Table au hasard, en priorité là où il y a déjà du monde. Toutes pleines : on en ouvre une.
function randomTable() {
  const open = [...tables.values()].filter(t => t.players().length < P.SEATS);
  const busy = open.filter(t => t.players().length);
  const pool = busy.length ? busy : open;
  if (pool.length) return pool[randomInt(pool.length)];
  if (tables.size >= 40) throw new GameError('Toutes les tables sont complètes');
  let n = 1;
  while (tables.has('t' + n)) n++;
  return addTable('t' + n, `Table ${n}`);
}

function joinTable(t, wid, p, b) {
  if (!p.name) throw new GameError('Choisis un pseudo');
  if (seatedAt(b.sid)) throw new GameError("Quitte d'abord ta table actuelle");
  const buyIn = b.buyIn;
  if (!Number.isSafeInteger(buyIn) || buyIn < P.MIN_BUY || buyIn > P.MAX_BUY) throw new GameError(`Cave entre ${P.MIN_BUY} et ${P.MAX_BUY}`);
  if (buyIn > p.poker) throw new GameError('Pas assez de jetons poker pour cette cave');
  // Deux joueurs avec le même pseudo à la table : on numérote.
  let name = p.name;
  for (let i = 2; t.players().some(s => s.name === name); i++) name = `${p.name.slice(0, 13)} ${i}`;
  t.sit({ sid: b.sid, wid, name, buyIn, epoch: p.start });
  p.poker -= buyIn;
  dirty = true;
}

function pokerPost(route, wid, p, b) {
  if (!validSid(b.sid)) throw new GameError('Session invalide, recharge la page');
  if (route === 'join') {
    const t = randomTable();
    joinTable(t, wid, p, b);
    return { table: t.id };
  }
  const t = seatedAt(b.sid);
  if (!t) throw new GameError("Tu n'es assis à aucune table");
  if (route === 'action') t.act(b.sid, b.action, b.to);
  else if (route === 'leave') t.leave(b.sid);
  else throw new GameError('Action inconnue');
  return {};
}

function push(s) {
  const t = tables.get(s.table);
  if (!t) return s.res.end();
  const seat = t.find(s.sid);
  if (seat >= 0) t.seats[seat].seen = Date.now();
  if (s.version === t.version) return;
  s.version = t.version;
  s.res.write(`data: ${JSON.stringify(t.view(s.sid))}\n\n`);
}
const broadcast = () => streams.forEach(push);

/* ---------- HTTP ---------- */
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2' };
const FILES = { '/': 'index.html', '/app.js': 'app.js', '/ui.js': 'ui.js', '/style.css': 'style.css', '/display.woff2': 'display.woff2', '/text.woff2': 'text.woff2' };

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let s = '';
    req.on('data', c => { s += c; if (s.length > 20000) { reject(new GameError('Requête trop grosse')); req.destroy(); } });
    req.on('end', () => {
      try {
        const v = JSON.parse(s || '{}');
        resolve(v && typeof v === 'object' ? v : {});
      } catch { reject(new GameError('Requête invalide')); }
    });
    req.on('error', reject);
  });
}

async function handle(req, res) {
  const url = new URL(req.url, 'http://x');
  const route = url.pathname;
  if (req.method === 'GET' && FILES[route]) {
    const file = FILES[route];
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)], 'Cache-Control': 'no-cache' });
    return fs.createReadStream(path.join(__dirname, file)).pipe(res);
  }
  if (!route.startsWith('/api/')) return send(res, 404, { error: 'Introuvable' });
  const wid = walletId(req);

  if (req.method === 'GET') {
    if (route === '/api/me') {
      const p = player(wid);
      const crash = settleCrash(p);
      return send(res, 200, { ...publicState(p), lastCrash: crash });
    }
    if (route === '/api/fame') {
      const now = Date.now();
      const today = Object.values(db.players)
        .filter(p => p.name && p.bets && now - p.start < DAY)
        .sort((a, b) => b.best - a.best).slice(0, 15)
        .map(p => ({ name: p.name, best: p.best, bankroll: p.bankroll, bets: p.bets }));
      return send(res, 200, { fame: db.fame.slice(-100).reverse(), today });
    }
    if (route === '/api/poker/lobby') return send(res, 200, lobby(url.searchParams.get('sid')));
    if (route === '/api/poker/stream') {
      const table = url.searchParams.get('table');
      const sid = url.searchParams.get('sid');
      const t = tables.get(table);
      if (!t || !validSid(sid)) return send(res, 404, { error: 'Table introuvable' });
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
      const s = { res, table, sid, version: -1 };
      streams.add(s);
      req.on('close', () => streams.delete(s));
      return push(s);
    }
    return send(res, 404, { error: 'Introuvable' });
  }

  if (req.method !== 'POST') return send(res, 405, { error: 'Méthode refusée' });
  // Exiger du JSON bloque les formulaires envoyés depuis un autre site.
  if (!String(req.headers['content-type']).startsWith('application/json')) return send(res, 415, { error: 'JSON attendu' });
  const body = await readBody(req);
  const p = player(wid);
  let result;
  if (route === '/api/name') {
    const name = cleanName(body.name);
    if (name.length < 2) throw new GameError('Pseudo trop court');
    p.name = name;
    dirty = true;
    result = {};
  } else if (route.startsWith('/api/casino/')) {
    const key = route.slice('/api/casino/'.length);
    if (!Object.hasOwn(casino, key)) return send(res, 404, { error: 'Introuvable' });
    ready(p);
    result = casino[key](p, body);
  } else if (route.startsWith('/api/poker/')) {
    result = pokerPost(route.slice('/api/poker/'.length), wid, p, body);
    broadcast();
  } else return send(res, 404, { error: 'Introuvable' });
  send(res, 200, { result, me: publicState(p) });
}

const server = http.createServer((req, res) => {
  handle(req, res).catch(e => {
    if (!(e instanceof GameError)) console.error(e);
    if (!res.headersSent) send(res, e instanceof GameError ? 400 : 500, { error: e instanceof GameError ? e.message : 'Erreur serveur' });
  });
});

/* ---------- Boucles ---------- */
function tick() {
  const now = Date.now();
  for (const [id, t] of tables) {
    try { t.tick(now); } catch (e) { console.error(e); }
    if (Number(id.slice(1)) > 3 && !t.players().length && now - t.emptySince > 600000) tables.delete(id);
  }
  broadcast();
}

async function flush() {
  if (!dirty) return;
  dirty = false;
  const now = Date.now();
  for (const [id, p] of Object.entries(db.players)) if (now - p.start > 7 * DAY) delete db.players[id];
  try { await store.save(db); } catch (e) { dirty = true; console.error(e.message); }
}

// À l'arrêt, les jetons posés sur les tables retournent aux joueurs.
async function shutdown() {
  for (const t of tables.values()) t.players().forEach(s => { s.stack += s.total; s.total = 0; hooks.cashOut(s); });
  await flush();
  process.exit(0);
}

async function main() {
  const saved = await store.load();
  if (saved) db = saved;
  else dirty = true;
  setInterval(tick, 500);
  setInterval(flush, 3000);
  setInterval(() => streams.forEach(s => s.res.write(': ping\n\n')), 20000);
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
  server.listen(PORT, () => console.log(`Road to 1M : http://localhost:${PORT}  (sauvegarde ${store.remote ? 'Supabase' : 'fichier local'})`));
}

main().catch(e => { console.error(e.message); process.exit(1); });
