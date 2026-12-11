'use strict';
const test = require('node:test');
const assert = require('node:assert');
const G = require('./games');
const P = require('./poker');

const hand = s => s.split(' ').map(x => ({ v: '23456789TJQKA'.indexOf(x[0]) + 2, r: x[0], s: x[1] }));

test('classement des mains', () => {
  const order = ['Ah Kd 9s 7c 3h', 'Ah Ad 9s 7c 3h', 'Ah Ad 9s 9c 3h', 'Ah Ad As 9c 3h', 'Ah 2d 3s 4c 5h',
    '2h 3d 4s 5c 6h', 'Ah Jh 9h 7h 3h', 'Ah Ad As 9c 9h', 'Ah Ad As Ac 3h', '9h Th Jh Qh Kh'];
  const scores = order.map(h => P.evaluate(hand(h)).score);
  assert.deepStrictEqual(scores, [...scores].sort((a, b) => a - b));
  assert.strictEqual(P.evaluate(hand('2c 3d Ah Kh Qh Jh Th')).name, 'Quinte flush');
});

test('retour théorique de la machine à sous entre 90 et 100 %', () => {
  let rtp = 0;
  const W = G.SYMBOLS.reduce((a, x) => a + x.w, 0);
  for (const a of G.SYMBOLS) for (const b of G.SYMBOLS) for (const c of G.SYMBOLS)
    rtp += (a.w * b.w * c.w / W ** 3) * G.slotMultiplier([a.s, b.s, c.s]);
  assert.ok(rtp > 0.9 && rtp < 1, String(rtp));
});

test('roulette : paiements et mises refusées', () => {
  const r = G.roulette([{ type: 'number', value: 7, amount: 100 }, { type: 'red', amount: 100 }], 1000, () => 7);
  assert.strictEqual(r.payout, 3800);
  for (const bad of [[{ type: 'red', amount: -5 }], [{ type: 'red', amount: 600 }, { type: 'black', amount: 600 }], [{ type: '__proto__', amount: 1 }], []])
    assert.throws(() => G.roulette(bad, 1000), G.GameError);
});

test('mines et crash', () => {
  assert.ok(Math.abs(G.minesMultiplier(3, 1) - 0.97 * 25 / 22) < 1e-9);
  assert.strictEqual(G.crashPointFrom(0), 1);
  const g = { bet: 100, point: 3, auto: 2, start: 0 };
  assert.strictEqual(G.crashSettle(g, 60000).payout, 200);
  assert.strictEqual(G.crashSettle({ ...g, auto: null }, 60000).payout, 0);
});

function table(stacks) {
  const cashed = [];
  const t = new P.Table({ id: 't', name: 't' }, { stale: () => false, cashOut: s => cashed.push(s.stack) });
  stacks.forEach((buyIn, i) => t.sit({ sid: 's' + i, wid: 'w', name: 'J' + i, buyIn, epoch: 0 }, 0));
  return { t, cashed };
}

test('pots annexes', () => {
  const players = [{ total: 100, folded: false }, { total: 500, folded: false }, { total: 500, folded: false }, { total: 50, folded: true }];
  assert.deepStrictEqual(P.buildPots(players).map(p => [p.amount, p.eligible.length]), [[350, 3], [800, 2]]);
});

test('tête à tête : la petite blinde est au bouton et parle en premier', () => {
  const { t } = table([50000, 50000]);
  t.startHand(0);
  assert.strictEqual(t.toAct, t.button);
  assert.strictEqual(t.seats[t.button].bet, P.SB);
  t.act('s' + t.toAct, 'call', 0, 0);
  assert.strictEqual(t.phase, 'preflop'); // la grosse blinde a encore la parole
  t.act('s' + t.toAct, 'check', 0, 0);
  assert.strictEqual(t.phase, 'flop');
});

test('les jetons ne sont jamais créés ni perdus', () => {
  for (let run = 0; run < 3000; run++) {
    const stacks = Array.from({ length: 2 + (run % 5) }, () => 20000 + Math.floor(Math.random() * 80000));
    const { t, cashed } = table(stacks);
    t.startHand(0);
    let steps = 0;
    while (t.playing()) {
      assert.ok(++steps < 300, 'main bloquée');
      const p = t.seats[t.toAct];
      const max = p.bet + p.stack;
      const choices = ['fold', p.bet >= t.currentBet ? 'check' : 'call', p.bet >= t.currentBet ? 'check' : 'call'];
      if (!p.acted && max > t.currentBet) choices.push('raise');
      const a = choices[Math.floor(Math.random() * choices.length)];
      const to = Math.random() < 0.3 ? max : Math.min(max, t.currentBet + t.minRaise);
      if (Math.random() < 0.03) t.leave(p.sid, 0);
      else t.act(p.sid, a, to, 0);
    }
    const total = t.players().reduce((a, p) => a + p.stack, 0) + cashed.reduce((a, b) => a + b, 0);
    assert.strictEqual(total, stacks.reduce((a, b) => a + b, 0));
  }
});

test('les cartes des autres restent cachées', () => {
  const { t } = table([50000, 50000]);
  t.startHand(0);
  const v = t.view('s0');
  assert.deepStrictEqual(v.seats[1].cards, [null, null]);
  assert.ok(v.seats[0].cards[0].r);
  assert.deepStrictEqual(t.view('inconnu').seats[0].cards, [null, null]);
});

test('les robots complètent la table, jouent seuls et s’en vont avec le dernier joueur', () => {
  const P = require('./poker');
  const paid = [];
  const t = new P.Table({ id: 'b', name: 'B', bots: true }, { cashOut: p => paid.push(p.sid), stale: () => false });
  let now = 1000;
  t.sit({ sid: 'moi', wid: 'w', name: 'Moi', buyIn: 50000 }, now);
  t.fillBots(now);
  assert.equal(t.players().length, 4);
  let hands = 0, phase = t.phase;
  for (let i = 0; i < 4000 && hands < 40; i++) {
    now += 3000;
    const me = t.seats[t.find('moi')];
    if (!me) break;
    me.seen = now;
    if (t.playing() && t.seats[t.toAct] === me) t.act('moi', me.bet >= t.currentBet ? 'check' : 'fold', undefined, now);
    else t.tick(now);
    if (t.phase === 'showdown' && phase !== 'showdown') hands++;
    phase = t.phase;
  }
  assert.ok(hands >= 10, 'mains jouées : ' + hands);
  t.leave('moi', now);
  for (let i = 0; i < 400 && t.players().length; i++) { now += 3000; t.tick(now); }
  assert.equal(t.players().length, 0);
});

test('plinko, pile ou face, poulet : le retour reste sous 100 %', () => {
  const G2 = require('./games');
  const C = (n, k) => { let r = 1; for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i; return r; };
  for (const [risk, boards] of Object.entries(G2.PLINKO)) for (let rows = 8; rows <= 16; rows++) {
    assert.equal(boards[rows].length, rows + 1, risk + ' ' + rows);
    const rtp = boards[rows].reduce((a, m, i) => a + m * C(rows, i), 0) / 2 ** rows;
    assert.ok(rtp > 0.98 && rtp < 0.995, `${risk} ${rows} rangées : ${rtp}`);
  }
  assert.equal(G2.plinko(100, 16, 'difficile', 100, () => 0).payout, 100000);
  assert.throws(() => G2.plinko(100, 17, 'moyen', 100), G2.GameError);
  assert.equal(G2.coinFlip(100, 'face', 100, () => 1).payout, 196);
  assert.equal(G2.coinFlip(100, 'pile', 100, () => 1).payout, 0);
  const p = { facile: 0.9, moyen: 0.8, difficile: 0.65 };
  for (const [level, mults] of Object.entries(G2.chickenTable()))
    mults.forEach((m, i) => assert.ok(m * p[level] ** (i + 1) <= 0.96 + 1e-9 && m * p[level] ** (i + 1) > 0.93));
  const g = G2.chickenStart(100, 'difficile', 100);
  assert.equal(G2.chickenStep(g, 0.99).dead, true);
  assert.throws(() => G2.chickenStart(100, 'toString', 100), G2.GameError);
});

test('futures : gain, perte et liquidation', () => {
  const G2 = require('./games');
  const long = G2.futuresOpen(1000, 'long', 1000, 1000, 100000);
  assert.equal(G2.futuresEquity(long, 100100), 2000);
  assert.equal(G2.futuresLiquidated(long, 99910), true);
  assert.equal(G2.futuresLiquidated(long, 99950), false);
  const short = G2.futuresOpen(1000, 'short', 10, 1000, 100000);
  assert.equal(G2.futuresEquity(short, 99000), 1100);
  assert.throws(() => G2.futuresOpen(1000, 'long', 1001, 1000, 100000), G2.GameError);
});

test('keno : chaque barème de Stake rend environ 99 %', () => {
  const G2 = require('./games');
  const C = (n, k) => { let r = 1; for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i; return k < 0 || k > n ? 0 : r; };
  for (const [risk, table] of Object.entries(G2.KENO)) {
    assert.equal(table.length, 10);
    table.forEach((row, i) => {
      const n = i + 1;
      assert.equal(row.length, n + 1, risk + ' ' + n);
      const rtp = row.reduce((a, m, h) => a + (m * C(n, h) * C(40 - n, 10 - h)) / C(40, 10), 0);
      assert.ok(rtp > 0.98 && rtp < 0.995, `${risk} ${n} choix : ${rtp}`);
    });
  }
  const r = G2.keno(100, [1, 2], 'eleve', 100, () => 0);
  assert.deepEqual([r.hits, r.payout], [2, 1710]);
  assert.throws(() => G2.keno(100, [1, 1], 'moyen', 100), G2.GameError);
});

test('hi-lo : probabilités, multiplicateurs et issues', () => {
  const G2 = require('./games');
  assert.equal(G2.hiloOptions(1).high.mult.toFixed(2), '1.07');
  assert.equal(G2.hiloOptions(1).low.mult.toFixed(2), '12.87');
  assert.equal(G2.hiloOptions(7).high.mult.toFixed(2), '1.84');
  assert.equal(G2.hiloOptions(13).low.label, 'Plus basse');
  const card = v => () => ({ v, s: '♠' });
  const g = G2.hiloStart(1000, 1000, card(7));
  assert.throws(() => G2.hiloCashout(g), G2.GameError);
  assert.equal(G2.hiloPlay(g, 'high', card(7)).over, false);
  assert.equal(G2.hiloCashout(g), 1838);
  assert.equal(G2.hiloPlay(g, 'low', card(9)).over, true);
});

test('sabot : 6 jeux, aucune carte en trop, remélange au quart', () => {
  const G2 = require('./games');
  const shoe = G2.createShoe();
  const seen = {};
  for (let i = 0; i < 312; i++) { const c = shoe.draw(); seen[c.r + c.s] = (seen[c.r + c.s] || 0) + 1; }
  assert.equal(Object.keys(seen).length, 52);
  assert.ok(Object.values(seen).every(n => n === 6));
  const s2 = G2.createShoe();
  for (let i = 0; i < 234; i++) s2.draw();
  assert.equal(s2.prepare(), false);
  s2.draw();
  assert.equal(s2.prepare(), true);
  assert.equal(s2.left(), 312);
});
