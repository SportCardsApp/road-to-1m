'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } = require('crypto');
const G = require('./games');
const P = require('./poker');
const store = require('./store');

const { GameError } = G;
const PORT = Number(process.env.PORT) || 3000;
const START = 100000, GOAL = 1000000, POKER_DAILY = 100000, DAY = 24 * 3600 * 1000;
// La bankroll casino ne repart que 10 minutes après avoir tout perdu. Après le million,
// on continue de jouer et le hall of fame garde le record.
// Les jetons poker sont rendus chaque jour.
const RESET = 10 * 60 * 1000;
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

// Partie finie : plus un jeton et rien en cours qui puisse en rapporter.
function checkEnd(p, now = Date.now()) {
  const playing = Object.keys(p.game).some(k => k !== 'liquidated');
  // Anciens millionnaires bloqués par le compte à rebours : ils peuvent rejouer.
  if (p.won && p.bankroll >= 1) delete p.endsAt;
  if (!p.endsAt && p.bankroll < 1 && !playing) {
    p.endsAt = now + RESET;
    dirty = true;
  }
}

// Nouvelle bankroll casino (aussi déclenchée par 5 appuis sur « Casino »).
function restart(p, now = Date.now()) {
  delete p.endsAt;
  delete p.fameId;
  Object.assign(p, { start: now, bankroll: START, bets: 0, best: START, won: false, game: {} });
  dirty = true;
}

function player(wid, now = Date.now()) {
  const p = db.players[wid] || (db.players[wid] = { name: '' });
  p.seen = now;
  if (p.start) checkEnd(p, now);
  if (!p.start || (p.endsAt && now >= p.endsAt)) restart(p, now);
  if (!p.pokerStart || now - p.pokerStart >= DAY) {
    Object.assign(p, { pokerStart: now, poker: POKER_DAILY });
    dirty = true;
  }
  return p;
}

function cleanName(raw) {
  return String(raw || '').replace(/[^\p{L}\p{N} _.\-]/gu, '').trim().slice(0, 16);
}

function publicState(p) {
  checkEnd(p);
  return {
    name: p.name, bankroll: p.bankroll, poker: p.poker, bets: p.bets, best: p.best, won: p.won,
    resetIn: p.endsAt ? Math.max(0, p.endsAt - Date.now()) : null, round: p.start, goal: GOAL, start: START,
    active: {
      mines: p.game.mines ? G.minesView(p.game.mines) : null,
      blackjack: p.game.blackjack ? G.bjView(p.game.blackjack) : null,
      hilo: p.game.hilo ? G.hiloView(p.game.hilo) : null,
      chicken: p.game.chicken ? G.chickenView(p.game.chicken) : null,
      crash: p.game.crash ? { bet: p.game.crash.bet, auto: p.game.crash.auto, elapsed: Date.now() - p.game.crash.start } : null,
    },
  };
}

function ready(p) {
  if (!p.name) throw new GameError('Choisis un pseudo');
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
    const wid = Object.keys(db.players).find(id => db.players[id] === p);
    p.fameId = randomBytes(6).toString('hex');
    db.fame.push({ id: p.fameId, wid, name: p.name, at: Date.now(), bets: p.bets, time: Date.now() - p.start, game, amount: p.bankroll, ath: p.best });
  }
  // Le record continue de monter au hall of fame après le million.
  const entry = p.fameId && db.fame.find(f => f.id === p.fameId);
  if (entry) entry.ath = Math.max(entry.ath, p.best);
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
const market = G.createMarket();

// Un sabot par joueur, gardé en mémoire (mélangé à neuf après un redémarrage).
const shoes = new Map();
function shoeOf(wid) {
  if (!shoes.has(wid)) shoes.set(wid, G.createShoe());
  return shoes.get(wid);
}

function liquidations() {
  const now = Date.now();
  for (const p of Object.values(db.players)) {
    const g = p.game?.futures;
    if (!g || !G.futuresLiquidated(g, market.price)) continue;
    delete p.game.futures;
    p.game.liquidated = { at: now, bet: g.bet };
    checkEnd(p, now);
    dirty = true;
  }
}

const casino = {
  plinko(p, b) {
    const r = G.plinko(b.amount, b.rows, b.risk, p.bankroll);
    stake(p, r.stake); credit(p, r.payout, 'Plinko');
    return r;
  },
  keno(p, b) {
    const r = G.keno(b.amount, b.picks, b.risk, p.bankroll);
    stake(p, r.stake); credit(p, r.payout, 'Keno');
    return r;
  },
  'hilo/start'(p, b) {
    if (p.game.hilo) throw new GameError('Partie déjà en cours');
    const g = G.hiloStart(b.amount, p.bankroll);
    stake(p, g.bet); p.game.hilo = g;
    return G.hiloView(g);
  },
  'hilo/play'(p, b) {
    const g = p.game.hilo;
    if (!g) throw new GameError('Aucune partie en cours');
    const r = G.hiloPlay(g, b.choice);
    dirty = true;
    if (!r.over) return G.hiloView(g);
    delete p.game.hilo;
    return G.hiloView(g, r);
  },
  'hilo/cashout'(p) {
    const g = p.game.hilo;
    if (!g) throw new GameError('Aucune partie en cours');
    const payout = G.hiloCashout(g);
    delete p.game.hilo;
    credit(p, payout, 'Hi-Lo');
    return G.hiloView(g, { over: true, payout });
  },
  coin(p, b) {
    const r = G.coinFlip(b.amount, b.choice, p.bankroll);
    stake(p, r.stake); credit(p, r.payout, 'Pile ou face');
    return r;
  },
  'chicken/start'(p, b) {
    if (p.game.chicken) throw new GameError('Partie déjà en cours');
    const g = G.chickenStart(b.amount, b.level, p.bankroll);
    stake(p, g.bet); p.game.chicken = g;
    return G.chickenView(g);
  },
  'chicken/step'(p) {
    const g = p.game.chicken;
    if (!g) throw new GameError('Aucune partie en cours');
    const r = G.chickenStep(g);
    dirty = true;
    if (!r.over) return G.chickenView(g);
    delete p.game.chicken;
    if (r.payout) credit(p, r.payout, 'Poulet');
    return G.chickenView(g, r);
  },
  'chicken/cashout'(p) {
    const g = p.game.chicken;
    if (!g) throw new GameError('Aucune partie en cours');
    const payout = G.chickenCashout(g);
    delete p.game.chicken;
    credit(p, payout, 'Poulet');
    return G.chickenView(g, { over: true, payout });
  },
  'futures/open'(p, b) {
    if (p.game.futures) throw new GameError('Position déjà ouverte');
    const g = G.futuresOpen(b.amount, b.side, b.lev, p.bankroll, market.price);
    stake(p, g.bet); p.game.futures = g;
    return G.futuresView(g, market.price);
  },
  'futures/close'(p) {
    liquidations();
    const g = p.game.futures;
    if (!g) throw new GameError('Aucune position ouverte');
    const payout = Math.max(0, G.futuresEquity(g, market.price));
    delete p.game.futures;
    credit(p, payout, 'Trading BTC');
    return { payout, bet: g.bet };
  },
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
  'blackjack/start'(p, b, wid) {
    if (p.game.blackjack) throw new GameError('Main déjà en cours');
    const shoe = shoeOf(wid);
    const shuffled = shoe.prepare();
    const { g, end } = G.bjStart(b.amount, p.bankroll, shoe.draw);
    stake(p, g.bet);
    if (end) credit(p, end.payout, 'Blackjack');
    else p.game.blackjack = g;
    return { ...G.bjView(g, end), payout: end?.payout, left: shoe.left(), shuffled };
  },
  'blackjack/action'(p, b, wid) {
    const g = p.game.blackjack;
    if (!g) throw new GameError('Aucune main en cours');
    const shoe = shoeOf(wid);
    const r = G.bjAction(g, b.action, p.bankroll, shoe.draw);
    if (r.extra) p.bankroll -= r.extra;
    dirty = true;
    if (r.over) { delete p.game.blackjack; credit(p, r.payout, 'Blackjack'); }
    return { ...G.bjView(g, r.over ? r : null), payout: r.payout, left: shoe.left() };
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
  stale: s => !s.bot && player(s.wid).pokerStart !== s.epoch,
  cashOut(s) {
    if (s.bot) return;
    const p = player(s.wid);
    // Les jetons d'une journée expirée disparaissent avec elle.
    if (p.pokerStart === s.epoch) { p.poker += s.stack; dirty = true; }
    s.stack = 0;
  },
};

function addTable(id, name) {
  const t = new P.Table({ id, name, bots: true }, hooks);
  tables.set(id, t);
  return t;
}
for (let n = 1; n <= 3; n++) addTable('t' + n, `Table ${n}`);

// Joueurs en ligne : une personne par connexion internet (onglets et rechargements ne
// comptent pas en double), vue depuis 40 s. Les robots ne comptent pas.
const visitors = new Map();
function online(wid) {
  const now = Date.now();
  if (wid && (visitors.has(wid) || visitors.size < 5000)) visitors.set(wid, now);
  for (const [id, seen] of visitors) if (now - seen > 40000) visitors.delete(id);
  return visitors.size;
}

/* ---------- Admin : qui est en ligne, bannir ---------- */
// Le mot de passe vit uniquement dans la variable d'environnement ADMIN_KEY.
const ADMIN_KEY = process.env.ADMIN_KEY || '';
const digest = s => createHash('sha256').update(s).digest();
const failures = new Map();
const isBanned = wid => !!db.banned?.[wid];

function checkAdmin(req, wid) {
  if (ADMIN_KEY.length < 8) return [503, 'Admin désactivé : ajoute ADMIN_KEY (8 caractères minimum) dans Render'];
  const now = Date.now();
  const f = failures.get(wid);
  if (f && now - f.at < 600000 && f.count >= 10) return [429, 'Trop d’essais, attends 10 minutes'];
  let given = '';
  try { given = decodeURIComponent(String(req.headers['x-admin-key'] || '')); } catch { /* refusé plus bas */ }
  if (timingSafeEqual(digest(given), digest(ADMIN_KEY))) { failures.delete(wid); return null; }
  failures.set(wid, { at: now, count: f && now - f.at < 600000 ? f.count + 1 : 1 });
  return [401, 'Mot de passe incorrect'];
}

function adminState() {
  online();
  const here = [...visitors.keys()].filter(wid => !isBanned(wid));
  return {
    online: here.map(wid => {
      const p = db.players[wid] || {};
      return { wid, name: p.name, bankroll: p.bankroll, best: p.best, bets: p.bets, game: seatedWallet(wid) ? 'Poker' : p.lastGame };
    }),
    banned: Object.entries(db.banned || {}).map(([wid, b]) => ({ wid, ...b })),
  };
}

const seatedWallet = wid => [...tables.values()].some(t => t.players().some(s => s.wid === wid));

function setBan(wid, banned) {
  if (typeof wid !== 'string' || !/^[a-f0-9]{20}$/.test(wid)) throw new GameError('Joueur inconnu');
  db.banned ||= {};
  if (!banned) delete db.banned[wid];
  else {
    db.banned[wid] = { name: db.players[wid]?.name || '', at: Date.now() };
    for (const t of tables.values()) t.players().filter(s => s.wid === wid).forEach(s => t.leave(s.sid));
    broadcast();
  }
  dirty = true;
}

const seatedAt = sid => [...tables.values()].find(t => t.find(sid) >= 0);
const validSid = s => typeof s === 'string' && /^[a-f0-9]{32}$/.test(s);

function lobby(sid) {
  const all = [...tables.values()];
  return {
    seated: all.reduce((a, t) => a + t.humans(), 0),
    mine: seatedAt(sid)?.id || null,
    blinds: [P.SB, P.BB], minBuy: P.MIN_BUY, maxBuy: P.MAX_BUY,
  };
}

// Table au hasard, en priorité là où il y a déjà du monde. Toutes pleines : on en ouvre une.
function randomTable() {
  const open = [...tables.values()].filter(t => t.players().length < P.SEATS);
  const busy = open.filter(t => t.humans());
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
  t.sit({ sid: b.sid, wid, name, buyIn, epoch: p.pokerStart });
  t.fillBots(Date.now());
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
const FILES = { '/': 'index.html', '/admin': 'admin.html', '/admin.js': 'admin.js', '/app.js': 'app.js', '/i18n.js': 'i18n.js', '/ui.js': 'ui.js', '/extra.js': 'extra.js', '/style.css': 'style.css', '/display.woff2': 'display.woff2', '/text.woff2': 'text.woff2' };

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

  if (route === '/api/admin' || route === '/api/admin/ban') {
    const refused = checkAdmin(req, wid);
    if (refused) return send(res, refused[0], { error: refused[1] });
    if (route === '/api/admin/ban' && req.method === 'POST') {
      const b = await readBody(req);
      setBan(b.wid, !!b.banned);
    }
    return send(res, 200, adminState());
  }

  if (req.method === 'GET') {
    if (route === '/api/me') {
      const p = player(wid);
      const crash = settleCrash(p);
      return send(res, 200, { ...publicState(p), lastCrash: crash });
    }
    if (route === '/api/online') return send(res, 200, { online: online(wid) });
    if (route === '/api/futures') {
      const p = player(wid);
      return send(res, 200, {
        price: market.price, history: market.history,
        position: p.game.futures ? G.futuresView(p.game.futures, market.price) : null,
        liquidated: p.game.liquidated || null, me: publicState(p),
      });
    }
    if (route === '/api/games') return send(res, 200, { plinko: G.PLINKO, chicken: G.chickenTable(), keno: G.KENO });
    if (route === '/api/fame') {
      const now = Date.now();
      const today = Object.entries(db.players)
        .filter(([id, p]) => !isBanned(id) && p.name && p.bets && now - (p.seen || p.start) < DAY)
        .map(([, p]) => p)
        .sort((a, b) => b.best - a.best).slice(0, 15)
        .map(p => ({ name: p.name, best: p.best, bankroll: p.bankroll, bets: p.bets }));
      const fame = db.fame.filter(f => !isBanned(f.wid)).map(({ wid: _, ...f }) => ({ ...f, ath: f.ath || f.amount }))
        .sort((a, b) => b.ath - a.ath).slice(0, 100);
      return send(res, 200, { fame, today });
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
  if (isBanned(wid)) throw new GameError('Tu as été banni de ce site');
  const p = player(wid);
  let result;
  if (route === '/api/name') {
    const name = cleanName(body.name);
    if (name.length < 2) throw new GameError('Pseudo trop court');
    p.name = name;
    dirty = true;
    result = {};
  } else if (route === '/api/reset') {
    restart(p);
    result = {};
  } else if (route.startsWith('/api/casino/')) {
    const key = route.slice('/api/casino/'.length);
    if (!Object.hasOwn(casino, key)) return send(res, 404, { error: 'Introuvable' });
    ready(p);
    result = casino[key](p, body, wid);
    p.lastGame = key.split('/')[0];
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
  market.step();
  liquidations();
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
  for (const [id, p] of Object.entries(db.players)) if (now - (p.seen || p.start) > 7 * DAY) { delete db.players[id]; shoes.delete(id); }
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
