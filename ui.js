'use strict';
// Effets visuels. Les chiffres roulants et la distribution de cartes sont des adaptations
// sans React de deux composants 21st.dev : edwinvakayil/rolling-digits et starc007/beui-card-dealer.
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const wait = ms => new Promise(r => setTimeout(r, calm ? 0 : ms));

function node(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

/* ---------- Chiffres roulants ---------- */
function roll(host, value) {
  const text = Math.round(value).toLocaleString(LOCALE);
  const old = Number(host.dataset.value ?? value);
  host.dataset.value = value;
  host.setAttribute('aria-label', text);
  // Les très gros nombres rétrécissent pour tenir à l'écran.
  host.style.setProperty('--len', text.length);
  const shape = text.replace(/\d/g, '0');
  if (host.dataset.shape !== shape) {
    host.dataset.shape = shape;
    host.classList.add('roll');
    host.replaceChildren(...[...text].map(ch => {
      if (!/\d/.test(ch)) return node('span', 'sep', ch);
      const col = node('span', 'col');
      const strip = node('span', 'strip');
      for (let d = 0; d < 10; d++) strip.append(node('span', '', String(d)));
      col.append(strip);
      return col;
    }));
    host.offsetHeight; // fige la position de départ avant l'animation
  }
  [...host.children].forEach((c, i) => {
    if (c.className === 'col') c.firstChild.style.transform = `translateY(${-Number(text[i])}em)`;
  });
  if (value !== old) {
    host.classList.remove('up', 'down');
    host.offsetHeight;
    host.classList.add(value > old ? 'up' : 'down');
  }
}

/* ---------- Cartes ---------- */
function cardNode(c) {
  if (!c) return node('div', 'card back');
  const e = node('div', 'card' + ('♥♦'.includes(c.s) ? ' r' : ''));
  const corner = node('span', 'corner');
  corner.append(node('b', '', c.r), node('i', '', c.s));
  e.append(corner, node('span', 'pip', c.s));
  e.setAttribute('aria-label', c.r + c.s);
  return e;
}

// Anime une carte qui arrive du sabot, en arc, en se retournant.
function fly(card, from, delay) {
  if (calm || !from) return;
  const a = card.getBoundingClientRect(), b = from.getBoundingClientRect();
  if (!a.width || !b.width) return;
  const dx = b.left + b.width / 2 - (a.left + a.width / 2);
  const dy = b.top + b.height / 2 - (a.top + a.height / 2);
  card.animate([
    { transform: `translate(${dx}px,${dy}px) rotate(-30deg) rotateY(90deg) scale(.7)`, opacity: 0 },
    { transform: `translate(${dx * 0.45}px,${dy * 0.45 - 40}px) rotate(-10deg) rotateY(55deg) scale(1.08)`, opacity: 1, offset: 0.55 },
    { transform: 'none', opacity: 1 },
  ], { duration: 460, delay, easing: 'cubic-bezier(.2,.8,.3,1)', composite: 'add', fill: 'backwards' });
}

// Remplit une main ; seules les cartes nouvelles ou retournées sont animées.
const seen = new Map();
function hand(host, key, cards, from) {
  const before = seen.get(key) || [];
  const now = cards.map(c => (c ? c.r + c.s : '?'));
  seen.set(key, now);
  host.replaceChildren(...cards.map((c, i) => {
    const e = cardNode(c);
    e.style.setProperty('--tilt', `${(i - (cards.length - 1) / 2) * (cards.length > 3 ? 2 : 7)}deg`);
    return e;
  }));
  let order = 0;
  [...host.children].forEach((e, i) => {
    if (before[i] === now[i]) return;
    if (before[i] === '?') e.animate([{ transform: 'rotateY(90deg)' }, { transform: 'none' }], { duration: calm ? 0 : 280, composite: 'add' });
    else fly(e, from, order++ * 110);
  });
}

/* ---------- Jetons ---------- */
const CHIPS = [[100000, '#e0a526'], [25000, '#7b3fbf'], [5000, '#101418'], [1000, '#1f9d5b'], [500, '#c92a39'], [1, '#e8e2d0']];
const short = n => (n >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : n >= 1000 ? `${+(n / 1000).toFixed(1)}k` : String(n));
function chipStack(amount) {
  const wrap = node('span', 'stack');
  const pile = node('span', 'pile');
  let rest = amount, count = 0;
  for (const [v, color] of CHIPS) {
    while (rest >= v && count < 6) {
      const c = node('i');
      c.style.setProperty('--c', color);
      c.style.setProperty('--n', count++);
      pile.append(c);
      rest -= v;
    }
  }
  wrap.append(pile, node('b', '', short(amount)));
  return wrap;
}

/* ---------- Roue de roulette ---------- */
const WHEEL = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26];
const REDS = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);

function buildWheel(host) {
  const step = 360 / 37;
  const point = (r, deg) => {
    const a = ((deg - 90) * Math.PI) / 180;
    return `${(100 + r * Math.cos(a)).toFixed(2)} ${(100 + r * Math.sin(a)).toFixed(2)}`;
  };
  const slices = WHEEL.map((n, i) => {
    const a = i * step - step / 2, b = a + step;
    const color = n === 0 ? '#13804b' : REDS.has(n) ? '#c92a39' : '#12151b';
    return `<path d="M${point(92, a)} A92 92 0 0 1 ${point(92, b)} L${point(62, b)} A62 62 0 0 0 ${point(62, a)}Z" fill="${color}" stroke="#d9b56b" stroke-width=".5"/>
      <text transform="rotate(${i * step} 100 100)" x="100" y="19" text-anchor="middle" font-size="8" fill="#fff">${n}</text>`;
  }).join('');
  host.innerHTML = `<svg viewBox="0 0 200 200" aria-hidden="true">
    <circle cx="100" cy="100" r="99" fill="#4a2c17"/><circle cx="100" cy="100" r="94" fill="#d9b56b"/>
    <g class="spin">${slices}<circle cx="100" cy="100" r="62" fill="#5a3820"/><circle cx="100" cy="100" r="46" fill="#3d2412" stroke="#d9b56b" stroke-width="2"/>
      <path d="M100 66V134M66 100H134" stroke="#d9b56b" stroke-width="5" stroke-linecap="round"/><circle cx="100" cy="100" r="11" fill="#f1d595"/></g>
    <g class="ball"><circle cx="100" cy="31" r="4.2" fill="#fff"/></g></svg>`;
}

let wheelTurn = 0, ballTurn = 0;
async function spinWheel(host, number) {
  const step = 360 / 37;
  const rotor = host.querySelector('.spin'), ball = host.querySelector('.ball');
  wheelTurn += 360 * 3 + Math.random() * 360;
  const target = (wheelTurn + WHEEL.indexOf(number) * step) % 360;
  // La bille tourne en sens inverse et s'arrête sur la case du numéro.
  ballTurn = Math.floor(ballTurn / 360) * 360 - 360 * 5 + target;
  rotor.style.transform = `rotate(${wheelTurn}deg)`;
  ball.style.transform = `rotate(${ballTurn}deg)`;
  await wait(3200);
}

/* ---------- Rouleaux ---------- */
async function spinReels(host, symbols, result) {
  await Promise.all([...host.children].map(async (reel, i) => {
    const strip = reel.firstChild;
    const current = strip.lastChild.textContent;
    const filler = Array.from({ length: 16 + i * 7 }, () => symbols[Math.floor(Math.random() * symbols.length)]);
    strip.replaceChildren(...[current, ...filler, result[i]].map(s => node('span', '', s)));
    const end = `translateY(${-(strip.children.length - 1) * 100 / strip.children.length}%)`;
    const dur = calm ? 0 : 900 + i * 350;
    const anim = strip.animate([{ transform: 'translateY(0)' }, { transform: end }], { duration: dur, easing: 'cubic-bezier(.15,.7,.2,1.04)', fill: 'forwards' });
    await anim.finished;
    strip.replaceChildren(node('span', '', result[i]));
    anim.cancel();
  }));
}

/* ---------- Pluie de jetons (grosse victoire) ---------- */
function chipRain() {
  if (calm) return;
  for (let i = 0; i < 40; i++) {
    const c = node('i', 'rain');
    c.style.setProperty('--c', CHIPS[i % 5][1]);
    c.style.left = `${Math.random() * 100}vw`;
    document.body.append(c);
    c.animate([{ transform: 'translateY(-10vh) rotate(0)' }, { transform: `translateY(115vh) rotate(${Math.random() * 720 - 360}deg)` }],
      { duration: 1400 + Math.random() * 1400, delay: Math.random() * 500, easing: 'ease-in', fill: 'both' }).onfinish = () => c.remove();
  }
}

// Halo qui suit le pointeur sur les tuiles de jeux.
addEventListener('pointermove', e => {
  const t = e.target.closest?.('.tile');
  if (!t) return;
  const r = t.getBoundingClientRect();
  t.style.setProperty('--x', `${e.clientX - r.left}px`);
  t.style.setProperty('--y', `${e.clientY - r.top}px`);
});
