'use strict';
// Les 5 jeux. Tout le hasard est tiré ici, côté serveur.
const { randomInt } = require('crypto');

const rand = () => randomInt(0, 2 ** 47) / 2 ** 47;

class GameError extends Error {}

function checkBet(amount, bankroll) {
  if (!Number.isSafeInteger(amount) || amount < 1) throw new GameError('Mise invalide');
  if (amount > bankroll) throw new GameError('Pas assez de jetons');
}

/* ---------- Roulette européenne ---------- */
const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
const ROULETTE = {
  number: { mult: 36, win: (n, v) => n === v, valid: v => Number.isInteger(v) && v >= 0 && v <= 36 },
  red: { mult: 2, win: n => RED.has(n) },
  black: { mult: 2, win: n => n > 0 && !RED.has(n) },
  even: { mult: 2, win: n => n > 0 && n % 2 === 0 },
  odd: { mult: 2, win: n => n % 2 === 1 },
  low: { mult: 2, win: n => n >= 1 && n <= 18 },
  high: { mult: 2, win: n => n >= 19 },
  dozen: { mult: 3, win: (n, v) => n > 0 && Math.ceil(n / 12) === v, valid: v => [1, 2, 3].includes(v) },
  column: { mult: 3, win: (n, v) => n > 0 && ((n - 1) % 3) + 1 === v, valid: v => [1, 2, 3].includes(v) },
};

function roulette(bets, bankroll, draw = () => randomInt(37)) {
  if (!Array.isArray(bets) || !bets.length || bets.length > 60) throw new GameError('Place au moins une mise');
  let total = 0;
  for (const b of bets) {
    const def = b && Object.hasOwn(ROULETTE, b.type) ? ROULETTE[b.type] : null;
    if (!def || (def.valid && !def.valid(b.value))) throw new GameError('Mise inconnue');
    checkBet(b.amount, bankroll);
    total += b.amount;
  }
  checkBet(total, bankroll);
  const n = draw();
  let payout = 0;
  for (const b of bets) if (ROULETTE[b.type].win(n, b.value)) payout += b.amount * ROULETTE[b.type].mult;
  return { stake: total, payout, number: n, color: n === 0 ? 'green' : RED.has(n) ? 'red' : 'black' };
}

/* ---------- Machine à sous (retour théorique ~96 %) ---------- */
const SYMBOLS = [
  { s: '🍒', w: 7, three: 5 },
  { s: '🍋', w: 5, three: 12 },
  { s: '🔔', w: 4, three: 15 },
  { s: '⭐', w: 2, three: 40 },
  { s: '💎', w: 1, three: 100 },
  { s: '7️⃣', w: 1, three: 200 },
];
const TWO_CHERRIES = 1.5;
const TOTAL_W = SYMBOLS.reduce((a, x) => a + x.w, 0);

function reel() {
  let r = randomInt(TOTAL_W);
  for (const x of SYMBOLS) if ((r -= x.w) < 0) return x.s;
}

function slotMultiplier(reels) {
  if (reels[0] === reels[1] && reels[1] === reels[2]) return SYMBOLS.find(x => x.s === reels[0]).three;
  return reels.filter(s => s === '🍒').length === 2 ? TWO_CHERRIES : 0;
}

function slots(amount, bankroll) {
  checkBet(amount, bankroll);
  const reels = [reel(), reel(), reel()];
  const mult = slotMultiplier(reels);
  return { stake: amount, payout: Math.floor(amount * mult), reels, mult };
}

/* ---------- Mines (grille 5x5) ---------- */
function minesMultiplier(mines, picks) {
  let m = 0.97;
  for (let i = 0; i < picks; i++) m *= (25 - i) / (25 - mines - i);
  return picks === 0 ? 1 : m;
}

function minesStart(amount, mines, bankroll) {
  checkBet(amount, bankroll);
  if (!Number.isInteger(mines) || mines < 1 || mines > 24) throw new GameError('Entre 1 et 24 mines');
  const cells = [...Array(25).keys()];
  for (let i = 24; i > 0; i--) {
    const j = randomInt(i + 1);
    [cells[i], cells[j]] = [cells[j], cells[i]];
  }
  return { bet: amount, mines, bombs: cells.slice(0, mines), picked: [] };
}

function minesView(g, over) {
  return {
    bet: g.bet, mines: g.mines, picked: g.picked,
    mult: minesMultiplier(g.mines, g.picked.length),
    next: g.picked.length < 25 - g.mines ? minesMultiplier(g.mines, g.picked.length + 1) : null,
    bombs: over ? g.bombs : undefined, over: !!over,
  };
}

function minesCashout(g) {
  if (!g.picked.length) throw new GameError('Ouvre au moins une case');
  return Math.floor(g.bet * minesMultiplier(g.mines, g.picked.length));
}

// Renvoie { over, payout }
function minesPick(g, cell) {
  if (!Number.isInteger(cell) || cell < 0 || cell > 24 || g.picked.includes(cell)) throw new GameError('Case invalide');
  if (g.bombs.includes(cell)) return { over: true, payout: 0, hit: cell };
  g.picked.push(cell);
  if (g.picked.length === 25 - g.mines) return { over: true, payout: minesCashout(g) };
  return { over: false, payout: 0 };
}

/* ---------- Crash ---------- */
const CRASH_RATE = 0.00012; // par milliseconde : x2 vers 6 s, x100 vers 38 s
const crashMultAt = ms => Math.floor(Math.exp(CRASH_RATE * ms) * 100) / 100;
const crashPointFrom = u => Math.min(1000, Math.max(1, Math.floor((0.97 / (1 - u)) * 100) / 100));

function crashStart(amount, auto, bankroll, now) {
  checkBet(amount, bankroll);
  if (auto != null && !(Number.isFinite(auto) && auto >= 1.01 && auto <= 1000)) throw new GameError('Retrait auto entre 1,01 et 1000');
  return { bet: amount, auto: auto ?? null, point: crashPointFrom(rand()), start: now };
}

// État à l'instant "now" : null si le vol continue, sinon { payout, mult, crashed, point }
function crashSettle(g, now, wantCashout) {
  const m = crashMultAt(now - g.start);
  if (g.auto && g.auto <= g.point && m >= g.auto) return { payout: Math.floor(g.bet * g.auto), mult: g.auto, crashed: false, point: g.point };
  if (m >= g.point) return { payout: 0, mult: g.point, crashed: true, point: g.point };
  if (wantCashout) {
    if (m < 1.01) throw new GameError('Attends au moins x1,01');
    return { payout: Math.floor(g.bet * m), mult: m, crashed: false, point: g.point };
  }
  return null;
}

/* ---------- Blackjack (le croupier reste à 17, blackjack payé 3:2) ---------- */
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const SUITS = ['♠', '♥', '♦', '♣'];
const card = () => ({ r: RANKS[randomInt(13)], s: SUITS[randomInt(4)] });

// Sabot comme au casino : 6 jeux mélangés, remélangés quand il reste moins d'un quart des cartes.
const DECKS = 6, CUT = 78;
function createShoe(rnd = randomInt) {
  let cards = [];
  const shuffle = () => {
    cards = [];
    for (let d = 0; d < DECKS; d++) for (const r of RANKS) for (const s of SUITS) cards.push({ r, s });
    for (let i = cards.length - 1; i > 0; i--) {
      const j = rnd(i + 1);
      [cards[i], cards[j]] = [cards[j], cards[i]];
    }
  };
  shuffle();
  return {
    left: () => cards.length,
    // Avant chaque main. Renvoie true si on vient de remélanger.
    prepare() { if (cards.length >= CUT) return false; shuffle(); return true; },
    draw() { if (!cards.length) shuffle(); return cards.pop(); },
  };
}

function handValue(cards) {
  let total = 0, aces = 0;
  for (const c of cards) {
    if (c.r === 'A') { aces++; total += 11; }
    else total += ['J', 'Q', 'K'].includes(c.r) ? 10 : Number(c.r);
  }
  while (total > 21 && aces--) total -= 10;
  return total;
}
const isBlackjack = c => c.length === 2 && handValue(c) === 21;

function bjFinish(g, draw) {
  const p = handValue(g.player);
  if (p <= 21 && !isBlackjack(g.player)) while (handValue(g.dealer) < 17) g.dealer.push(draw());
  const d = handValue(g.dealer);
  let payout = 0, result;
  if (p > 21) result = 'Tu dépasses 21';
  else if (isBlackjack(g.player) && !isBlackjack(g.dealer)) { payout = Math.floor(g.bet * 2.5); result = 'Blackjack !'; }
  else if (isBlackjack(g.dealer) && !isBlackjack(g.player)) result = 'Blackjack du croupier';
  else if (d > 21 || p > d) { payout = g.bet * 2; result = 'Gagné'; }
  else if (p === d) { payout = g.bet; result = 'Égalité'; }
  else result = 'Perdu';
  return { over: true, payout, result };
}

function bjStart(amount, bankroll, draw = card) {
  checkBet(amount, bankroll);
  const g = { bet: amount, player: [draw(), draw()], dealer: [draw(), draw()] };
  const end = isBlackjack(g.player) || isBlackjack(g.dealer) ? bjFinish(g, draw) : null;
  return { g, end };
}

// bankroll = jetons encore disponibles. Renvoie { over, payout, result, extra }
function bjAction(g, action, bankroll, draw = card) {
  if (action === 'hit') {
    g.player.push(draw());
    return handValue(g.player) >= 21 ? bjFinish(g, draw) : { over: false };
  }
  if (action === 'stand') return bjFinish(g, draw);
  if (action === 'double') {
    if (g.player.length !== 2) throw new GameError('Doubler uniquement avec 2 cartes');
    const extra = g.bet;
    checkBet(extra, bankroll);
    g.bet *= 2;
    g.player.push(draw());
    return { ...bjFinish(g, draw), extra };
  }
  throw new GameError('Action inconnue');
}

function bjView(g, end) {
  return {
    bet: g.bet,
    player: g.player, playerValue: handValue(g.player),
    dealer: end ? g.dealer : [g.dealer[0], null],
    dealerValue: end ? handValue(g.dealer) : handValue([g.dealer[0]]),
    over: !!end, result: end?.result,
  };
}

module.exports = {
  GameError, roulette, slots, slotMultiplier, SYMBOLS, TWO_CHERRIES,
  minesStart, minesPick, minesCashout, minesView, minesMultiplier,
  crashStart, crashSettle, crashMultAt, crashPointFrom, CRASH_RATE,
  bjStart, bjAction, bjView, createShoe, handValue, card, RANKS, SUITS,
};

/* ---------- Plinko : 8 à 16 rangées, 3 difficultés (retour ~99 %) ---------- */
// Moitié gauche de chaque barème, du bord vers le centre ; la droite est symétrique.
const PLINKO_HALF = {
  facile: ['5.6 2.1 1.1 1 .5', '5.6 2 1.6 1 .7', '8.9 3 1.4 1.1 1 .5', '8.4 3 1.9 1.3 1 .7', '10 3 1.6 1.4 1.1 1 .5',
    '8.1 4 3 1.9 1.2 .9 .7', '7.1 4 1.9 1.4 1.3 1.1 1 .5', '15 8 3 2 1.5 1.1 1 .7', '16 9 2 1.4 1.4 1.2 1.1 1 .5'],
  moyen: ['13 3 1.3 .7 .4', '18 4 1.7 .9 .5', '22 5 2 1.4 .6 .4', '24 6 3 1.8 .7 .5', '33 11 4 2 1.1 .6 .3',
    '43 13 6 3 1.3 .7 .4', '58 15 7 4 1.9 1 .5 .2', '88 18 11 5 3 1.3 .5 .3', '110 41 10 5 3 1.5 1 .5 .3'],
  difficile: ['29 4 1.5 .3 .2', '43 7 2 .6 .2', '76 10 3 .9 .3 .2', '120 14 5.2 1.4 .4 .2', '170 24 8.1 2 .7 .2 .2',
    '260 37 11 4 1 .2 .2', '420 56 18 5 1.9 .3 .2 .2', '620 83 27 8 3 .5 .2 .2', '1000 130 26 9 4 2 .2 .2 .2'],
};
const PLINKO = Object.fromEntries(Object.entries(PLINKO_HALF).map(([risk, list]) => [risk, Object.fromEntries(list.map((text, i) => {
  const rows = i + 8, half = text.split(' ').map(Number);
  return [rows, [...half, ...half.slice(0, rows % 2 ? half.length : -1).reverse()]];
}))]));

function plinko(amount, rows, risk, bankroll, bit = () => randomInt(2)) {
  checkBet(amount, bankroll);
  if (!Object.hasOwn(PLINKO, risk)) throw new GameError('Difficulté inconnue');
  if (!Number.isInteger(rows) || rows < 8 || rows > 16) throw new GameError('Entre 8 et 16 rangées');
  const path = Array.from({ length: rows }, () => bit());
  const slot = path.reduce((a, b) => a + b, 0);
  const mult = PLINKO[risk][rows][slot];
  return { stake: amount, rows, risk, path, slot, mult, payout: Math.floor(amount * mult + 1e-6) };
}

/* ---------- Pile ou face (paie 1,96) ---------- */
function coinFlip(amount, choice, bankroll, bit = () => randomInt(2)) {
  checkBet(amount, bankroll);
  if (choice !== 'pile' && choice !== 'face') throw new GameError('Choisis pile ou face');
  const side = bit() ? 'face' : 'pile';
  return { stake: amount, side, payout: side === choice ? Math.floor(amount * 1.96) : 0 };
}

/* ---------- Le poulet qui traverse ---------- */
const CHICKEN = { facile: 0.9, moyen: 0.8, difficile: 0.65 }; // chance de passer chaque voie
const LANES = 10;
const chickenMult = (level, n) => (n ? Math.floor((0.96 / CHICKEN[level] ** n) * 100) / 100 : 1);
const chickenTable = () => Object.fromEntries(Object.keys(CHICKEN).map(k => [k, Array.from({ length: LANES }, (_, i) => chickenMult(k, i + 1))]));

function chickenStart(amount, level, bankroll) {
  checkBet(amount, bankroll);
  if (!Object.hasOwn(CHICKEN, level)) throw new GameError('Difficulté inconnue');
  return { bet: amount, level, step: 0 };
}
const chickenView = (g, extra = {}) => ({ bet: g.bet, level: g.level, step: g.step, mult: chickenMult(g.level, g.step), over: false, ...extra });
function chickenCashout(g) {
  if (!g.step) throw new GameError('Traverse au moins une voie');
  return Math.floor(g.bet * chickenMult(g.level, g.step));
}
// Renvoie { over, payout, dead }
function chickenStep(g, u = rand()) {
  if (u >= CHICKEN[g.level]) return { over: true, payout: 0, dead: true };
  g.step++;
  if (g.step === LANES) return { over: true, payout: chickenCashout(g), dead: false };
  return { over: false, payout: 0, dead: false };
}

/* ---------- Futures sur un BTC fictif ---------- */
// Marche aléatoire sans tendance, sans aucun lien avec le vrai bitcoin.
function createMarket(start = 100000) {
  const gauss = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
  const m = { price: start, history: [start] };
  m.step = () => {
    m.price = Math.round(m.price * (1 + 0.00015 * gauss()) * 100) / 100;
    m.history.push(m.price);
    if (m.history.length > 160) m.history.shift();
  };
  for (let i = 0; i < 159; i++) m.step();
  return m;
}
function futuresOpen(amount, side, lev, bankroll, price) {
  checkBet(amount, bankroll);
  if (side !== 'long' && side !== 'short') throw new GameError('Long ou short ?');
  if (!Number.isInteger(lev) || lev < 1 || lev > 1000) throw new GameError('Levier entre 1 et 1000');
  return { bet: amount, side, lev, entry: price };
}
const futuresEquity = (g, price) => Math.floor(g.bet * (1 + (g.side === 'long' ? 1 : -1) * g.lev * (price / g.entry - 1)) + 1e-6);
// Liquidé quand il ne reste plus que 10 % de la mise.
const futuresLiquidated = (g, price) => futuresEquity(g, price) <= g.bet * 0.1;
const futuresView = (g, price) => ({
  ...g, equity: Math.max(0, futuresEquity(g, price)),
  liq: g.entry * (1 - ((g.side === 'long' ? 1 : -1) * 0.9) / g.lev),
});

Object.assign(module.exports, {
  PLINKO, plinko, coinFlip, chickenTable, chickenStart, chickenStep, chickenCashout, chickenView,
  createMarket, futuresOpen, futuresEquity, futuresLiquidated, futuresView,
});

/* ---------- Keno : 40 numéros, 10 tirés, 1 à 10 choix (barèmes de Stake Originals) ---------- */
// Ligne n = multiplicateur pour 0, 1, … n numéros trouvés avec n choix.
const rows = s => s.split('|').map(r => r.trim().split(/\s+/).map(Number));
const KENO = {
  classique: rows(`0 3.96 | 0 1.9 4.5 | 0 1 3.1 10.4 | 0 .8 1.8 5 22.5 | 0 .25 1.4 4.1 16.5 36 | 0 0 1 3.68 7 16.5 40 | 0 0 .47 3 4.5 14 31 60 |
    0 0 0 2.2 4 13 22 55 70 | 0 0 0 1.55 3 8 15 44 60 85 | 0 0 0 1.4 2.25 4.5 8 17 50 80 100`),
  faible: rows(`.7 1.85 | 0 2 3.8 | 0 1.1 1.38 26 | 0 0 2.2 7.9 90 | 0 0 1.5 4.2 13 300 | 0 0 1.1 2 6.2 100 700 | 0 0 1.1 1.6 3.5 15 225 700 |
    0 0 1.1 1.5 2 5.5 39 100 800 | 0 0 1.1 1.3 1.7 2.5 7.5 50 250 1000 | 0 0 1.1 1.2 1.3 1.8 3.5 13 50 250 1000`),
  moyen: rows(`.4 2.75 | 0 1.8 5.1 | 0 0 2.8 50 | 0 0 1.7 10 100 | 0 0 1.4 4 14 390 | 0 0 0 3 9 180 710 | 0 0 0 2 7 30 400 800 |
    0 0 0 2 4 11 67 400 900 | 0 0 0 2 2.5 5 15 100 500 1000 | 0 0 0 1.6 2 4 7 26 100 500 1000`),
  eleve: rows(`0 3.96 | 0 0 17.1 | 0 0 0 81.5 | 0 0 0 10 259 | 0 0 0 4.5 48 450 | 0 0 0 0 11 350 710 | 0 0 0 0 7 90 400 800 |
    0 0 0 0 5 20 270 600 900 | 0 0 0 0 4 11 56 500 800 1000 | 0 0 0 0 3.5 8 13 63 500 800 1000`),
};

function keno(amount, picks, risk, bankroll, rnd = randomInt) {
  checkBet(amount, bankroll);
  if (!Object.hasOwn(KENO, risk)) throw new GameError('Risque inconnu');
  if (!Array.isArray(picks) || picks.length < 1 || picks.length > 10 || new Set(picks).size !== picks.length
    || !picks.every(n => Number.isInteger(n) && n >= 1 && n <= 40)) throw new GameError('Choisis de 1 à 10 numéros');
  const pool = Array.from({ length: 40 }, (_, i) => i + 1);
  const drawn = Array.from({ length: 10 }, () => pool.splice(rnd(pool.length), 1)[0]);
  const hits = picks.filter(n => drawn.includes(n)).length;
  const mult = KENO[risk][picks.length - 1][hits];
  return { stake: amount, drawn, hits, mult, payout: Math.floor(amount * mult + 1e-6) };
}

/* ---------- Hi-Lo : as le plus bas, roi le plus haut, paquet infini, 99 % de retour ---------- */
const hiloDraw = () => ({ v: randomInt(13) + 1, s: SUITS[randomInt(4)] });

function hiloOptions(v) {
  const high = v === 1 ? { label: 'Plus haute', wins: n => n > 1, n: 12 }
    : v === 13 ? { label: 'Identique', wins: n => n === 13, n: 1 }
      : { label: 'Plus haute ou égale', wins: n => n >= v, n: 14 - v };
  const low = v === 13 ? { label: 'Plus basse', wins: n => n < 13, n: 12 }
    : v === 1 ? { label: 'Identique', wins: n => n === 1, n: 1 }
      : { label: 'Plus basse ou égale', wins: n => n <= v, n: v };
  for (const o of [high, low]) { o.chance = o.n / 13; o.mult = 0.99 / o.chance; }
  return { high, low };
}

function hiloStart(amount, bankroll, draw = hiloDraw) {
  checkBet(amount, bankroll);
  return { bet: amount, card: draw(), mult: 1, wins: 0, skips: 0, history: [] };
}

function hiloView(g, extra = {}) {
  const face = c => ({ r: RANKS[c.v - 1], s: c.s });
  const options = Object.fromEntries(Object.entries(hiloOptions(g.card.v)).map(([k, o]) => [k, { label: o.label, chance: o.chance, mult: o.mult }]));
  return { bet: g.bet, card: face(g.card), history: g.history.map(face), mult: g.mult, wins: g.wins, skips: g.skips, options, over: false, ...extra };
}

function hiloCashout(g) {
  if (!g.wins) throw new GameError('Gagne au moins une carte');
  return Math.floor(g.bet * g.mult + 1e-6);
}

// choice : 'high', 'low' ou 'skip'. Renvoie { over, payout }
function hiloPlay(g, choice, draw = hiloDraw) {
  if (!['high', 'low', 'skip'].includes(choice)) throw new GameError('Choix inconnu');
  if (choice === 'skip' && g.skips >= 52) throw new GameError('Plus de cartes à passer');
  const option = hiloOptions(g.card.v)[choice];
  const next = draw();
  g.history = [...g.history, g.card].slice(-8);
  g.card = next;
  if (choice === 'skip') { g.skips++; return { over: false, payout: 0 }; }
  if (!option.wins(next.v)) return { over: true, payout: 0 };
  g.wins++;
  g.mult *= option.mult;
  return { over: false, payout: 0 };
}

Object.assign(module.exports, { KENO, keno, hiloOptions, hiloStart, hiloPlay, hiloCashout, hiloView });
