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
