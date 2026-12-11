'use strict';
// Texas Hold'em No Limit, 6 places.
const { randomInt } = require('crypto');
const { GameError } = require('./games');

const SEATS = 6, SB = 500, BB = 1000, MIN_BUY = 20000, MAX_BUY = 100000;
const TURN_MS = 30000, PAUSE_MS = 6000;
const BOT_NAMES = ['Gaston', 'Lulu', 'Marcel', 'Nina', 'Bob', 'Zoé', 'Raoul', 'Mimi'];
let botCount = 0;
const SUITS = ['♠', '♥', '♦', '♣'];
const NAMES = { 2: '2', 3: '3', 4: '4', 5: '5', 6: '6', 7: '7', 8: '8', 9: '9', 10: '10', 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };
const HANDS = ['Carte haute', 'Paire', 'Double paire', 'Brelan', 'Suite', 'Couleur', 'Full', 'Carré', 'Quinte flush'];

function newDeck() {
  const d = [];
  for (let v = 2; v <= 14; v++) for (const s of SUITS) d.push({ v, r: NAMES[v], s });
  for (let i = d.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [d[i], d[j]] = [d[j], d[i]];
  }
  return d;
}

// Score d'une main de 5 cartes : nombre comparable, la catégorie en tête.
function score5(c) {
  const counts = new Map();
  for (const x of c) counts.set(x.v, (counts.get(x.v) || 0) + 1);
  const groups = [...counts].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const flush = c.every(x => x.s === c[0].s);
  let straight = 0;
  if (groups.length === 5) {
    if (groups[0][0] - groups[4][0] === 4) straight = groups[0][0];
    else if (groups[0][0] === 14 && groups[1][0] === 5) straight = 5; // A-2-3-4-5
  }
  let cat;
  if (straight && flush) cat = 8;
  else if (groups[0][1] === 4) cat = 7;
  else if (groups[0][1] === 3 && groups[1][1] === 2) cat = 6;
  else if (flush) cat = 5;
  else if (straight) cat = 4;
  else if (groups[0][1] === 3) cat = 3;
  else if (groups[0][1] === 2 && groups[1][1] === 2) cat = 2;
  else if (groups[0][1] === 2) cat = 1;
  else cat = 0;
  const kick = straight ? [straight] : groups.map(g => g[0]);
  let s = cat;
  for (let i = 0; i < 5; i++) s = s * 15 + (kick[i] || 0);
  return s;
}

function evaluate(cards) {
  let best = -1;
  const n = cards.length;
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) for (let c = b + 1; c < n; c++)
    for (let d = c + 1; d < n; d++) for (let e = d + 1; e < n; e++) {
      const s = score5([cards[a], cards[b], cards[c], cards[d], cards[e]]);
      if (s > best) best = s;
    }
  return { score: best, name: HANDS[Math.floor(best / 15 ** 5)] };
}

// Découpe le pot en pot principal + pots annexes.
function buildPots(players) {
  const live = players.filter(p => !p.folded);
  const levels = [...new Set(live.map(p => p.total))].sort((a, b) => a - b);
  const pots = [];
  let prev = 0;
  for (const level of levels) {
    let amount = 0;
    for (const p of players) amount += Math.max(0, Math.min(p.total, level) - prev);
    if (amount) pots.push({ amount, eligible: live.filter(p => p.total >= level) });
    prev = level;
  }
  const rest = players.reduce((a, p) => a + Math.max(0, p.total - prev), 0);
  if (rest && pots.length) pots[pots.length - 1].amount += rest;
  return pots;
}

// Force approximative (0 à 1) de la main d'un robot. Il ne voit que ses cartes et le tableau.
function strength(hole, board) {
  const [hi, lo] = hole.map(c => c.v).sort((a, b) => b - a);
  if (!board.length) {
    if (hi === lo) return 0.55 + hi / 32;
    return (hi + lo) / 45 + (hole[0].s === hole[1].s ? 0.08 : 0) + (hi - lo === 1 ? 0.05 : 0);
  }
  const cat = Math.floor(evaluate([...hole, ...board]).score / 15 ** 5);
  const connects = hi === lo || board.some(c => c.v === hi || c.v === lo);
  if (cat === 0) return hi === 14 ? 0.22 : 0.12;
  if (cat === 1) return connects ? 0.5 + hi / 60 : 0.22;
  if (cat === 2) return connects ? 0.72 : 0.35;
  return 0.88;
}

class Table {
  // hooks.cashOut(player) rend les jetons au portefeuille ; hooks.stale(player) = journée expirée
  constructor({ id, name, bots = false }, hooks, deckFn = newDeck) {
    Object.assign(this, { id, name, bots, hooks, deckFn });
    this.botAt = 0;
    this.seats = Array(SEATS).fill(null);
    this.phase = 'waiting';
    this.button = -1;
    this.board = [];
    this.toAct = -1;
    this.currentBet = 0;
    this.minRaise = BB;
    this.nextHandAt = 0;
    this.log = [];
    this.winners = [];
    this.version = 0;
    this.emptySince = Date.now();
  }

  players() { return this.seats.filter(Boolean); }
  inHand() { return this.players().filter(p => p.inHand); }
  humans() { return this.players().filter(p => !p.bot && !p.leaving).length; }
  find(sid) { return this.seats.findIndex(p => p && p.sid === sid); }
  say(msg) { this.log.push(msg); if (this.log.length > 12) this.log.shift(); }
  playing() { return !['waiting', 'showdown'].includes(this.phase); }

  next(from, pred) {
    for (let i = 1; i <= SEATS; i++) {
      const s = (from + i + SEATS) % SEATS;
      if (this.seats[s] && pred(this.seats[s])) return s;
    }
    return -1;
  }

  sit({ sid, wid, name, buyIn, epoch }, now = Date.now()) {
    if (this.find(sid) >= 0) throw new GameError('Tu es déjà à cette table');
    const seat = this.seats.indexOf(null);
    if (seat < 0) throw new GameError('Table complète');
    this.seats[seat] = { sid, wid, name, epoch, stack: buyIn, bet: 0, total: 0, hole: [], inHand: false, folded: false, allIn: false, acted: false, leaving: false, timeouts: 0, seen: now };
    this.say(`${name} s'assoit`);
    this.version++;
    if (this.phase === 'waiting') this.nextHandAt = now + 3000;
    return seat;
  }

  // Un joueur seul a 3 robots, à deux il en reste 1, à trois ou plus aucun.
  fillBots(now) {
    if (!this.bots || this.playing()) return;
    const humans = this.humans();
    const wanted = humans === 1 ? 3 : humans === 2 ? 1 : 0;
    const bots = () => this.seats.map((p, i) => (p && p.bot ? i : -1)).filter(i => i >= 0);
    for (const i of bots()) if (this.seats[i].stack < BB) this.remove(i);
    while (bots().length > wanted) this.remove(bots().pop());
    while (bots().length < wanted && this.seats.includes(null)) {
      const taken = new Set(this.players().map(p => p.name));
      let name;
      do name = `🤖 ${BOT_NAMES[randomInt(BOT_NAMES.length)]}`; while (taken.has(name));
      const seat = this.sit({ sid: `bot-${++botCount}`, name, buyIn: 50000 }, now);
      this.seats[seat].bot = true;
    }
  }

  botPlay(now) {
    const p = this.seats[this.toAct];
    const call = this.currentBet - p.bet;
    const pot = this.players().reduce((a, x) => a + x.total, 0);
    const s = strength(p.hole, this.board) + (randomInt(21) - 10) / 100;
    const max = p.bet + p.stack;
    if (s > 0.75 && !p.acted && max > this.currentBet && randomInt(2)) {
      const size = Math.max(this.minRaise, Math.round(pot / 2 / SB) * SB);
      return this.act(p.sid, 'raise', Math.min(max, this.currentBet + size), now);
    }
    if (call <= 0) return this.act(p.sid, 'check', undefined, now);
    const cheap = call <= BB * 2 && s > 0.25;
    this.act(p.sid, cheap || s > call / (pot + call) + 0.22 ? 'call' : 'fold', undefined, now);
  }

  remove(seat) {
    const p = this.seats[seat];
    if (!p) return;
    this.hooks.cashOut(p);
    this.seats[seat] = null;
    this.say(`${p.name} quitte la table`);
    if (!this.players().length) this.emptySince = Date.now();
    this.version++;
  }

  leave(sid, now = Date.now()) {
    const seat = this.find(sid);
    if (seat < 0) return;
    const p = this.seats[seat];
    if (!this.playing() || !p.inHand) return this.remove(seat);
    p.leaving = true;
    if (!p.folded) {
      p.folded = true;
      this.say(`${p.name} se couche et part`);
      if (this.toAct === seat) this.advance(seat, now);
      else if (this.inHand().filter(x => !x.folded).length === 1) this.endHand(now);
    }
    this.version++;
  }

  commit(p, amount) {
    const a = Math.min(amount, p.stack);
    p.stack -= a; p.bet += a; p.total += a;
    if (p.stack === 0) p.allIn = true;
  }

  startHand(now) {
    this.seats.forEach((p, i) => {
      if (p && (p.stack <= 0 || p.leaving || this.hooks.stale(p))) this.remove(i);
    });
    this.board = [];
    this.winners = [];
    for (const p of this.players()) Object.assign(p, { bet: 0, total: 0, hole: [], inHand: false, folded: false, allIn: false, acted: false });
    if (this.players().length < 2) { this.phase = 'waiting'; this.toAct = -1; this.version++; return; }
    this.deck = this.deckFn();
    for (const p of this.players()) { p.inHand = true; p.hole = [this.deck.pop(), this.deck.pop()]; }
    this.button = this.next(this.button, () => true);
    const headsUp = this.players().length === 2;
    const sb = headsUp ? this.button : this.next(this.button, () => true);
    const bb = this.next(sb, () => true);
    this.commit(this.seats[sb], SB);
    this.commit(this.seats[bb], BB);
    this.currentBet = BB;
    this.minRaise = BB;
    this.phase = 'preflop';
    this.say('Nouvelle main');
    this.moveTurn(bb, now);
  }

  canAct(p) { return p.inHand && !p.folded && !p.allIn; }
  owes(p) { return this.canAct(p) && (!p.acted || p.bet < this.currentBet); }

  // Donne la parole au joueur suivant, ou passe à la rue suivante.
  moveTurn(from, now) {
    const able = this.players().filter(p => this.canAct(p));
    const alone = able.length === 1 && able[0].bet >= this.currentBet;
    const s = alone ? -1 : this.next(from, p => this.owes(p));
    if (s < 0) return this.nextStreet(now);
    this.toAct = s;
    this.deadline = now + TURN_MS;
    this.botAt = now + 900 + randomInt(1500);
    this.version++;
  }

  advance(from, now) {
    if (this.inHand().filter(p => !p.folded).length === 1) return this.endHand(now);
    this.moveTurn(from, now);
  }

  nextStreet(now) {
    for (const p of this.players()) { p.bet = 0; p.acted = false; }
    this.currentBet = 0;
    this.minRaise = BB;
    if (this.phase === 'river') return this.endHand(now);
    if (this.phase === 'preflop') { this.phase = 'flop'; this.board.push(this.deck.pop(), this.deck.pop(), this.deck.pop()); }
    else if (this.phase === 'flop') { this.phase = 'turn'; this.board.push(this.deck.pop()); }
    else { this.phase = 'river'; this.board.push(this.deck.pop()); }
    // S'il reste au plus un joueur avec des jetons, on déroule le tableau.
    if (this.players().filter(p => this.canAct(p)).length < 2) return this.nextStreet(now);
    this.moveTurn(this.button, now);
  }

  act(sid, action, to, now = Date.now()) {
    const seat = this.find(sid);
    if (seat < 0 || seat !== this.toAct || !this.playing()) throw new GameError("Ce n'est pas ton tour");
    const p = this.seats[seat];
    const call = this.currentBet - p.bet;
    if (action === 'fold') { p.folded = true; this.say(`${p.name} se couche`); }
    else if (action === 'check') {
      if (call > 0) throw new GameError('Impossible de checker');
      this.say(`${p.name} check`);
    } else if (action === 'call') {
      if (call <= 0) throw new GameError('Rien à suivre');
      this.commit(p, call);
      this.say(`${p.name} suit`);
    } else if (action === 'raise') {
      const max = p.bet + p.stack;
      if (p.acted) throw new GameError('Relance impossible : tu peux seulement suivre ou te coucher');
      if (!Number.isSafeInteger(to) || to > max || to <= this.currentBet) throw new GameError('Montant invalide');
      const size = to - this.currentBet;
      if (size < this.minRaise && to !== max) throw new GameError(`Relance minimum : ${this.currentBet + this.minRaise}`);
      this.commit(p, to - p.bet);
      this.currentBet = to;
      // Seule une relance complète rouvre les enchères.
      if (size >= this.minRaise) {
        this.minRaise = size;
        for (const x of this.players()) if (x !== p) x.acted = false;
      }
      this.say(p.allIn ? `${p.name} fait tapis (${to})` : `${p.name} relance à ${to}`);
    } else throw new GameError('Action inconnue');
    p.acted = true;
    p.timeouts = 0;
    this.version++;
    this.advance(seat, now);
  }

  endHand(now) {
    const players = this.inHand();
    const live = players.filter(p => !p.folded);
    const pot = players.reduce((a, p) => a + p.total, 0);
    this.winners = [];
    if (live.length === 1) {
      live[0].stack += pot;
      this.winners.push({ name: live[0].name, amount: pot, hand: null });
      this.say(`${live[0].name} remporte ${pot}`);
    } else {
      while (this.board.length < 5) this.board.push(this.deck.pop());
      const ranks = new Map(live.map(p => [p, evaluate([...p.hole, ...this.board])]));
      const won = new Map();
      for (const { amount, eligible } of buildPots(players)) {
        const best = Math.max(...eligible.map(p => ranks.get(p).score));
        const tied = eligible.filter(p => ranks.get(p).score === best)
          .sort((a, b) => this.distance(a) - this.distance(b));
        const share = Math.floor(amount / tied.length);
        let rest = amount - share * tied.length;
        for (const p of tied) {
          const gain = share + (rest-- > 0 ? 1 : 0);
          p.stack += gain;
          won.set(p, (won.get(p) || 0) + gain);
        }
      }
      for (const [p, amount] of won) {
        this.winners.push({ name: p.name, amount, hand: ranks.get(p).name });
        this.say(`${p.name} gagne ${amount} (${ranks.get(p).name})`);
      }
    }
    this.shown = live.length > 1;
    this.phase = 'showdown';
    this.toAct = -1;
    for (const p of players) { p.total = 0; p.bet = 0; }
    this.finalPot = pot;
    this.nextHandAt = now + PAUSE_MS;
    this.version++;
  }

  distance(p) { return (this.seats.indexOf(p) - this.button - 1 + SEATS) % SEATS; }

  tick(now) {
    if (this.playing()) {
      const p = this.seats[this.toAct];
      if (p?.bot) {
        if (now >= this.botAt) this.botPlay(now);
      } else if (p && now >= this.deadline) {
        const timeouts = p.timeouts + 1;
        this.act(p.sid, p.bet >= this.currentBet ? 'check' : 'fold', undefined, now);
        p.timeouts = timeouts;
        if (timeouts >= 2) this.leave(p.sid, now);
      }
      return;
    }
    // Entre deux mains : on libère les places des joueurs partis depuis 45 s.
    this.seats.forEach((p, i) => { if (p && !p.bot && now - p.seen > 45000) this.remove(i); });
    this.fillBots(now);
    if (this.phase === 'showdown' && now >= this.nextHandAt) this.startHand(now);
    else if (this.phase === 'waiting' && this.players().length >= 2 && now >= this.nextHandAt) this.startHand(now);
  }

  view(sid) {
    const me = this.find(sid);
    const pot = this.phase === 'showdown' ? this.finalPot : this.players().reduce((a, p) => a + p.total, 0);
    return {
      id: this.id, name: this.name,
      phase: this.phase, board: this.board, pot, button: this.button, toAct: this.toAct,
      timeLeft: this.playing() ? Math.max(0, this.deadline - Date.now()) : 0,
      currentBet: this.currentBet, minRaiseTo: this.currentBet + this.minRaise,
      me, sb: SB, bb: BB, winners: this.winners, log: this.log,
      seats: this.seats.map((p, i) => p && {
        name: p.name, stack: p.stack, bet: p.bet, folded: p.folded, allIn: p.allIn, inHand: p.inHand, acted: p.acted,
        cards: !p.inHand || (p.folded && i !== me) ? [] :
          i === me || (this.phase === 'showdown' && this.shown && !p.folded) ? p.hole : [null, null],
      }),
    };
  }
}

module.exports = { Table, evaluate, buildPots, newDeck, SEATS, SB, BB, MIN_BUY, MAX_BUY, TURN_MS };
