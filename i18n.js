'use strict';
// Version anglaise. Le site est écrit en français ; en anglais, on traduit les textes à l'affichage.
const LANG = (() => {
  const asked = new URLSearchParams(location.search).get('lang');
  try {
    if (asked === 'fr' || asked === 'en') localStorage.setItem('lang', asked);
    return localStorage.getItem('lang') || (navigator.language.startsWith('fr') ? 'fr' : 'en');
  } catch { return asked || (navigator.language.startsWith('fr') ? 'fr' : 'en'); }
})();
const LOCALE = LANG === 'en' ? 'en-US' : 'fr-FR';

const EN = Object.fromEntries(`
Joueurs en ligne|Players online
Remise à zéro|Reset
Ta bankroll|Your bankroll
Progression vers le million|Progress to one million
1 000 000|1,000,000
Remise à zéro dans|Resets in
Jusqu’à 36 fois la mise|Up to 36 times your bet
Bats le croupier|Beat the dealer
Machine à sous|Slots
Jackpot à 200 fois|200x jackpot
Évite les bombes|Avoid the bombs
Sors avant l’explosion|Cash out before the crash
Poulet|Chicken
Traverse la route|Cross the road
Difficulté|Difficulty
Rangées|Rows
Entre 8 et 16 rangées|Between 8 and 16 rows
Pile ou face|Coin flip
Presque le double|Almost double
Jusqu’à 1000 fois la mise|Up to 1000 times your bet
Plus haut ou plus bas|Higher or lower
Levier jusqu’à 1000|Up to 1000x leverage
Pose tes jetons sur le tapis|Place your chips on the table
Lancer la bille|Spin
Effacer les mises|Clear bets
Croupier|Dealer
Toi|You
Distribuer|Deal
Rester|Stand
Doubler|Double
Tourner|Spin
Trois identiques pour le jackpot|Three of a kind for the jackpot
7️⃣ ×200 · 💎 ×100 · ⭐ ×40 · 🔔 ×15 · 🍋 ×12 · 🍒 ×5 · deux 🍒 ×1,5|7️⃣ ×200 · 💎 ×100 · ⭐ ×40 · 🔔 ×15 · 🍋 ×12 · 🍒 ×5 · two 🍒 ×1.5
Jouer|Play
Encaisser|Cash out
Plus il y a de mines, plus ça paie|More mines, bigger payouts
Retrait auto à ×|Auto cash out at ×
aucun|none
Décoller|Take off
Facile|Easy
Moyen|Medium
Difficile|Hard
Traverser|Cross
Chaque voie passée fait monter le multiplicateur|Each lane you cross raises the multiplier
Fais le premier pas|Take the first step
Lâche une bille|Drop a ball
Lâcher la bille|Drop the ball
PILE|TAILS
FACE|HEADS
Pile|Tails
Face|Heads
Gagné, tu touches 1,96 fois la mise|Win and get 1.96 times your bet
La pièce tourne…|Flipping…
Risque|Risk
Classique|Classic
Faible|Low
Élevé|High
Choix au hasard|Quick pick
Effacer|Clear
Choisis de 1 à 10 numéros, 10 sont tirés sur 40|Pick 1 to 10 numbers, 10 are drawn out of 40
Choisis au moins un numéro|Pick at least one number
10 numéros maximum|10 numbers maximum
Tirage…|Drawing…
As le plus bas, roi le plus haut|Ace is low, King is high
Plus haute|Higher
Plus basse|Lower
Plus haute ou égale|Higher or same
Plus basse ou égale|Lower or same
Identique|Same
Passer la carte|Skip card
Plus haute ou plus basse ?|Higher or lower?
BTC fictif|Fake BTC
Mise = ta marge. À x1000, 0,09 % contre toi et c’est liquidé|Your bet is your margin. At 1000x, a 0.09% move against you liquidates you
Levier|Leverage
Long (ça monte)|Long (price up)
Short (ça baisse)|Short (price down)
Fermer la position|Close position
Entrée|Entry
Mise|Bet
Tapis|All in
Jetons poker du jour|Today's poker chips
Rejoindre une table au hasard|Join a random table
Jetons posés sur la table|Chips to bring to the table
Blindes 500 / 1 000, 6 places|Blinds 500 / 1,000, 6 seats
Quitter la table|Leave table
Se coucher|Fold
Suivre|Call
Montant de la relance|Raise amount
Relancer|Raise
Les plus gros records|Biggest records
Million le|1M on
Tous les millionnaires|All millionaires
Pseudo|Name
Le|Date
Temps|Time
Mises|Bets
Dernier jeu|Last game
La course en cours|Current race
Libre|Open
à prendre|up for grabs
Personne n’a encore atteint le million. La première place est libre.|Nobody has reached one million yet. First place is open.
Aucune mise aujourd’hui.|No bets yet.
Jetons fictifs, sans aucune valeur. Rien à acheter, rien à gagner à part la gloire.|Play chips with no value. Nothing to buy, nothing to win but glory.
Ton pseudo|Your name
Tu commences avec 100 000 jetons. Monte à 1 000 000, puis fais le plus gros record. Si tu perds tout, tu repars 10 minutes plus tard.|You start with 100,000 chips. Reach 1,000,000, then set the biggest record. If you lose it all, you restart 10 minutes later.
C'est parti|Let's go
Nouvelle manche : 100 000 jetons|New round: 100,000 chips
Sabot de 6 jeux|6-deck shoe
Sabot remélangé|Shoe reshuffled
Tu as été banni de ce site|You have been banned from this site
Clique, ou maintiens pour une pluie|Click, or hold for a ball rain
Million atteint ! Continue : ton record s’affiche au hall of fame.|One million reached! Keep going: your record shows in the hall of fame.
Tout perdu. Nouvelle bankroll après le compte à rebours.|Busted. New bankroll after the countdown.
Mise rendue|Bet returned
Pair|Even
Impair|Odd
Rouge|Red
Noir|Black
La bille tourne…|Spinning…
Pose une mise sur le tapis|Place a bet on the table
Pas assez de jetons|Not enough chips
Personne aux tables : des robots jouent avec toi.|Nobody at the tables: bots will play with you.
Tu as quitté la table|You left the table
En attente d’un autre joueur|Waiting for another player
À toi de jouer|Your turn
Choisis un pseudo|Choose a name
Partie déjà en cours|Game already running
Aucune partie en cours|No game running
Position déjà ouverte|Position already open
Aucune position ouverte|No open position
Main déjà en cours|Hand already running
Aucune main en cours|No hand running
Vol déjà en cours|Flight already running
Aucun vol en cours|No flight running
Toutes les tables sont complètes|All tables are full
Pas assez de jetons poker pour cette cave|Not enough poker chips for this buy-in
Session invalide, recharge la page|Invalid session, reload the page
Action inconnue|Unknown action
Requête trop grosse|Request too large
Requête invalide|Invalid request
Introuvable|Not found
Table introuvable|Table not found
Méthode refusée|Method not allowed
JSON attendu|JSON expected
Pseudo trop court|Name too short
Erreur serveur|Server error
Mise invalide|Invalid bet
Place au moins une mise|Place at least one bet
Mise inconnue|Unknown bet
Entre 1 et 24 mines|Between 1 and 24 mines
Ouvre au moins une case|Open at least one tile
Case invalide|Invalid tile
Retrait auto entre 1,01 et 1000|Auto cash out between 1.01 and 1000
Attends au moins x1,01|Wait for at least x1.01
Tu dépasses 21|Bust
Blackjack du croupier|Dealer blackjack
Gagné|You win
Égalité|Push
Perdu|You lose
Doubler uniquement avec 2 cartes|You can only double with 2 cards
Choisis pile ou face|Choose heads or tails
Difficulté inconnue|Unknown difficulty
Traverse au moins une voie|Cross at least one lane
Long ou short ?|Long or short?
Levier entre 1 et 1000|Leverage between 1 and 1000
Risque inconnu|Unknown risk
Choisis de 1 à 10 numéros|Pick 1 to 10 numbers
Gagne au moins une carte|Win at least one card
Choix inconnu|Unknown choice
Plus de cartes à passer|No more skips
Tu es déjà à cette table|You are already at this table
Table complète|Table full
Nouvelle main|New hand
Impossible de checker|You can't check
Rien à suivre|Nothing to call
Relance impossible : tu peux seulement suivre ou te coucher|You can't raise: only call or fold
Montant invalide|Invalid amount
`.trim().split('\n').map(line => line.split('|')));

// Noms des mains de poker, utilisés dans des phrases.
const HANDS_EN = {
  'Carte haute': 'High card', Paire: 'Pair', 'Double paire': 'Two pair', Brelan: 'Three of a kind', Suite: 'Straight',
  Couleur: 'Flush', Full: 'Full house', 'Carré': 'Four of a kind', 'Quinte flush': 'Straight flush',
};
const hand_ = h => HANDS_EN[h] || h;
const colour = { rouge: 'red', noir: 'black', vert: 'green' };

// Phrases qui contiennent des valeurs.
const PATTERNS = [
  [/^Sabot : (\d+) cartes$/, 'Shoe: $1 cards'],
  [/^(\d+) en ligne$/, '$1 online'],
  [/^(\d+) joueurs? aux tables$/, (m, n) => `${n} player${n > 1 ? 's' : ''} at the tables`],
  [/^Total misé : (.+)$/, 'Total bet: $1'],
  [/^Mise : (.+)$/, 'Bet: $1'],
  [/^(\d+) à (\d+)$/, '$1 to $2'],
  [/^Encaisser (.+)$/, 'Cash out $1'],
  [/^Encaissé : (.+)$/, 'Cashed out: $1'],
  [/^(×[\d.]+), prochaine case (×[\d.]+)$/, '$1, next tile $2'],
  [/^Case (\d+)$/, 'Tile $1'],
  [/^Écrasé : (.+)$/, 'Splat: $1'],
  [/^Perdu : (.+)$/, 'You lose: $1'],
  [/^Liquidé : (.+)$/, 'Liquidated: $1'],
  [/^Liquidation (.+)$/, 'Liquidation $1'],
  [/^Entrée (.+)$/, 'Entry $1'],
  [/^Position fermée : (.+)$/, (m, r) => `Position closed: ${tr(r)}`],
  [/^(\d+) (rouge|noir|vert) : (.+)$/, (m, n, c, r) => `${n} ${colour[c]}: ${tr(r)}`],
  [/^(Pile|Face) : (.+)$/, (m, s, r) => `${tr(s)}: ${tr(r)}`],
  [/^(\d+) trouvés?$/, (m, n) => `${n} hit${n > 1 ? 's' : ''}`],
  [/^(\d+) trouvés?, (×[\d.]+) : (.+)$/, (m, n, x, r) => `${n} hit${n > 1 ? 's' : ''}, ${x}: ${tr(r)}`],
  [/^(×[\d.]+|(?:Long|Short) ×\d+) : (.+)$/, (m, a, r) => `${a}: ${tr(r)}`],
  [/^(.+) \((\+.+|-.+|Mise rendue)\)$/, (m, a, b) => `${tr(a)} (${tr(b)})`],
  [/^Au tour de (.+) \((\d+) s\)$/, "$1's turn ($2 s)"],
  [/^À toi de jouer \((\d+) s\)$/, 'Your turn ($1 s)'],
  [/^(.+) \+([\d,]+) \((.+)\)$/, (m, name, n, h) => `${name} +${n} (${hand_(h)})`],
  [/^(.+) mises, (.+)$/, '$1 bets, $2'],
  [/^(.+) s'assoit$/, '$1 sits down'],
  [/^(.+) quitte la table$/, '$1 leaves the table'],
  [/^(.+) se couche et part$/, '$1 folds and leaves'],
  [/^(.+) se couche$/, '$1 folds'],
  [/^(.+) check$/, '$1 checks'],
  [/^(.+) suit$/, '$1 calls'],
  [/^(.+) fait tapis \((\d+)\)$/, '$1 is all in ($2)'],
  [/^(.+) relance à (\d+)$/, '$1 raises to $2'],
  [/^(.+) remporte (\d+)$/, '$1 takes $2'],
  [/^(.+) gagne (\d+) \((.+)\)$/, (m, name, n, h) => `${name} wins ${n} (${hand_(h)})`],
  [/^Cave entre (\d+) et (\d+)$/, 'Buy-in between $1 and $2'],
  [/^Relance minimum : (\d+)$/, 'Minimum raise: $1'],
];

function tr(text) {
  if (LANG !== 'en') return text;
  const key = text.trim();
  if (!key) return text;
  let out = Object.hasOwn(EN, key) ? EN[key] : null;
  if (out === null) {
    const found = PATTERNS.find(([re]) => re.test(key));
    if (!found) return text;
    out = key.replace(found[0], found[1]);
  }
  return text.replace(key, () => out);
}

(() => {
  document.documentElement.lang = LANG;
  const button = document.createElement('button');
  button.id = 'lang';
  button.type = 'button';
  button.textContent = LANG === 'en' ? 'FR' : 'EN';
  button.setAttribute('aria-label', LANG === 'en' ? 'Passer en français' : 'Switch to English');
  button.onclick = () => {
    const next = LANG === 'en' ? 'fr' : 'en';
    try { localStorage.setItem('lang', next); } catch { /* le paramètre d'adresse suffit */ }
    location.search = '?lang=' + next;
  };
  document.querySelector('.who').append(button);
  if (LANG !== 'en') return;

  // Les pseudos ne se traduisent jamais.
  const NAMES = '#pseudo, .seat b, .step:not(.empty) b, #today td:first-child:not([colspan]), #fame td:first-child:not([colspan])';
  const SPECIAL = { 'n-play': 'Draw', 'bj-hit': 'Hit' };
  const done = new WeakMap();
  const translate = node => {
    const parent = node.parentElement;
    if (!parent || parent.closest('script, style') || parent.closest(NAMES)) return;
    if (done.get(node) === node.data) return;
    const special = parent.id === 'n-play' ? SPECIAL['n-play'] : parent.dataset.bj === 'hit' ? SPECIAL['bj-hit'] : null;
    const out = special || tr(node.data);
    done.set(node, out);
    if (out !== node.data) node.data = out;
  };
  const attributes = el => {
    for (const a of ['title', 'placeholder', 'aria-label']) {
      const v = el.getAttribute(a);
      if (v && tr(v) !== v) el.setAttribute(a, tr(v));
    }
  };
  const walk = root => {
    if (root.nodeType === Node.TEXT_NODE) return translate(root);
    if (root.nodeType !== Node.ELEMENT_NODE) return;
    attributes(root);
    root.querySelectorAll('[title], [placeholder], [aria-label]').forEach(attributes);
    const it = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = it.nextNode(); n; n = it.nextNode()) translate(n);
  };
  walk(document.body);
  new MutationObserver(list => {
    for (const m of list) {
      if (m.type === 'characterData') translate(m.target);
      else if (m.type === 'attributes') attributes(m.target);
      else m.addedNodes.forEach(walk);
    }
  }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['title', 'placeholder', 'aria-label'] });
})();
