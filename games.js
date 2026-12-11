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

function bjFinish(g) {
  const p = handValue(g.player);
  if (p <= 21 && !isBlackjack(g.player)) while (handValue(g.dealer) < 17) g.dealer.push(card());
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
  const end = isBlackjack(g.player) || isBlackjack(g.dealer) ? bjFinish(g) : null;
  return { g, end };
}

// bankroll = jetons encore disponibles. Renvoie { over, payout, result, extra }
function bjAction(g, action, bankroll) {
  if (action === 'hit') {
    g.player.push(card());
    return handValue(g.player) >= 21 ? bjFinish(g) : { over: false };
  }
  if (action === 'stand') return bjFinish(g);
  if (action === 'double') {
    if (g.player.length !== 2) throw new GameError('Doubler uniquement avec 2 cartes');
    const extra = g.bet;
    checkBet(extra, bankroll);
    g.bet *= 2;
    g.player.push(card());
    return { ...bjFinish(g), extra };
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
  bjStart, bjAction, bjView, handValue, card, RANKS, SUITS,
};
