// Tressette — 2 players, or 4 in pairs. Plug-in for Carte Baso (interface: src/carte/README.md).
// 40 Italian cards, 10 each. Order 3 2 A Re Cavallo Fante 7 6 5 4; points in THIRDS (Asso 3 = one point,
// 3 / 2 / Re / Cavallo / Fante one third each), last trick +1 point, fractions of a point dropped.
// You must follow suit (with two players only once the stock is finished). Optional "accusi" at the
// first lead: Napoletana, tris and quaterna of 3 / 2 / A. The AI counts the cards at Difficile.
import meta from './tressette.meta.js';
import { makeDeck, shuffle, clone, nextPlayer, cardName, SUIT_NAME } from '../core/cards.js';

// fast parsers for the plain 40-card ids ('7d', '10b'): the AI playouts call these millions of times
const rank = (c) => (c.length === 3 ? 10 : c.charCodeAt(0) - 48);
const suit = (c) => c[c.length - 1];

const POW = { 3: 10, 2: 9, 1: 8, 10: 7, 9: 6, 8: 5, 7: 4, 6: 3, 5: 2, 4: 1 };
const TH = { 1: 3, 3: 1, 2: 1, 10: 1, 9: 1, 8: 1 };
export const power = (c) => POW[rank(c)];
export const thirds = (c) => TH[rank(c)] || 0;
const ALL = makeDeck('it40');
const SUITS = ['d', 'c', 's', 'b'];
const RANK_PL = { 1: 'Assi', 2: 'Due', 3: 'Tre' };
const teamOf = (s, p) => s.teams.findIndex((t) => t.includes(p));
// the player who takes the trick: highest card of the suit led
export function trickWinner(trick) {
  const ls = suit(trick[0].c); let best = trick[0];
  for (const t of trick.slice(1)) if (suit(t.c) === ls && power(t.c) > power(best.c)) best = t;
  return best.p;
}
// combinations a hand can accuse: Napoletana (A 2 3 of a suit, 3 points), tris (3 points) and quaterna
// (4 points) of Tre, Due or Asso
export function accusi(hand) {
  const out = [];
  for (const su of SUITS) {
    const c = [1, 2, 3].map((r) => `${r}${su}`);
    if (c.every((x) => hand.includes(x))) out.push({ id: `napoli-${su}`, pts: 3, cards: c, name: `Napoletana di ${SUIT_NAME[su]}` });
  }
  for (const r of [3, 2, 1]) {
    const c = hand.filter((x) => rank(x) === r);
    if (c.length === 4) out.push({ id: `quaterna-${r}`, pts: 4, cards: c, name: `Quaterna di ${RANK_PL[r]}` });
    else if (c.length === 3) out.push({ id: `tris-${r}`, pts: 3, cards: c, name: `Tris di ${RANK_PL[r]}` });
  }
  return out.sort((a, b) => b.pts - a.pts);
}

function setup(seed, opts) {
  const n = opts.n === 4 ? 4 : 2;
  const s = {
    n, rng: seed >>> 0, teams: n === 4 ? [[0, 2], [1, 3]] : [[0], [1]], dealer: opts.dealer ?? 0, accusi: opts.accusi !== false,
  };
  const deck = shuffle(ALL, s);
  s.hands = Array.from({ length: n }, () => []);
  for (let k = 0; k < 10; k++) for (let i = 1; i <= n; i++) s.hands[(s.dealer + i) % n].push(deck.pop());
  s.stock = deck; // two players: 20 cards to draw from (top = last); four players: empty
  s.turn = (s.dealer + 1) % n; s.lead = s.turn;
  s.trick = []; s.won = Array.from({ length: n }, () => []); s.last = null; s.tricks = 0; s.seen = [];
  s.led = Array.from({ length: n }, () => false); s.acc = Array.from({ length: n }, () => null); s.shown = Array.from({ length: n }, () => []);
  s.void = Array.from({ length: n }, () => []); s.lastWin = -1; s.over = false;
  return s;
}
// the cards a player may play: follow suit (two players: only when the stock is gone)
export function legalCards(s, p) {
  const h = s.hands[p];
  if (!s.trick.length || s.stock.length) return h.slice();
  const ls = suit(s.trick[0].c), f = h.filter((c) => suit(c) === ls);
  return f.length ? f : h.slice();
}
function legalMoves(s, p) {
  if (s.over || p !== s.turn) return [];
  const out = legalCards(s, p).map((c) => ({ card: c }));
  if (s.accusi && !s.trick.length && !s.led[p] && !s.acc[p]) for (const a of accusi(s.hands[p])) out.push({ acc: a.id, label: `Accusa ${a.name} (${a.pts} punti)` });
  return out;
}
function step(s, m) {
  const p = s.turn; delete s.say;
  if (m.acc) {
    const a = accusi(s.hands[p]).find((x) => x.id === m.acc);
    s.acc[p] = a; s.shown[p].push(...a.cards); s.say = { text: `${a.name}! +${a.pts}`, cls: 'blue', chime: true };
    return s;
  }
  const h = s.hands[p];
  h.splice(h.indexOf(m.card), 1);
  if (!s.trick.length) s.led[p] = true;
  else if (!s.stock.length && suit(m.card) !== suit(s.trick[0].c) && !s.void[p].includes(suit(s.trick[0].c))) s.void[p].push(suit(s.trick[0].c));
  s.trick.push({ p, c: m.card }); s.seen.push(m.card);
  if (s.trick.length < s.n) { s.turn = nextPlayer(p, s.n); return s; }
  const w = trickWinner(s.trick);
  s.won[w].push(...s.trick.map((t) => t.c));
  s.last = { trick: s.trick, w }; s.trick = []; s.tricks++; s.lastWin = w;
  if (s.stock.length) for (let k = 0; k < s.n; k++) { const q = (w + k) % s.n; if (s.stock.length) s.hands[q].push(s.stock.pop()); }
  s.turn = w; s.lead = w;
  if (s.hands.every((x) => !x.length)) { s.over = true; s.turn = -1; }
  return s;
}
const apply = (s, m) => step(clone(s), m);
function steps(s, m) {
  if (!m.card || s.trick.length !== s.n - 1) return [];
  const t = clone(s); const h = t.hands[t.turn]; h.splice(h.indexOf(m.card), 1); t.trick.push({ p: t.turn, c: m.card });
  t.turn = -1; t.pause = 900; t.winnerShow = trickWinner(t.trick); delete t.say;
  return [t];
}
const isOver = (s) => !!s.over;

// ---------------------------------------------------------------- scoring
// per side: thirds of the cards (+ 3 for the last trick), whole points = thirds / 3 dropped, + accusi
export function tally(s) {
  const cards = s.teams.map((t) => t.reduce((a, p) => a + s.won[p].reduce((b, c) => b + thirds(c), 0), 0));
  const last = s.teams.map((_, i) => (s.lastWin >= 0 && teamOf(s, s.lastWin) === i ? 3 : 0));
  const acc = s.teams.map((t) => t.reduce((a, p) => a + (s.acc[p]?.pts || 0), 0));
  const th = cards.map((v, i) => v + last[i]);
  return { cards, last, acc, th, pts: th.map((v, i) => Math.floor(v / 3) + acc[i]) };
}
const FR = ['', '⅓', '⅔'];
const fmt3 = (t) => `${Math.floor(t / 3) || (t % 3 ? '' : 0)}${FR[t % 3]}`;
function scores(s) {
  const T = tally(s);
  const win = T.pts[0] > T.pts[1] ? 0 : T.pts[1] > T.pts[0] ? 1 : -1;
  return {
    points: T.pts,
    rows: [
      { label: 'Carte prese', values: s.teams.map((t) => t.reduce((a, p) => a + s.won[p].length, 0)) },
      { label: 'Punti delle carte (terzi)', values: T.cards.map(fmt3) },
      { label: 'Ultima presa', values: T.last.map((v) => (v ? '+1' : '–')) },
      { label: 'Totale, senza frazioni', values: T.th.map((v) => `${fmt3(v)} → ${Math.floor(v / 3)}`) },
      ...(s.accusi ? [{ label: 'Accusi', values: T.acc.map((v, i) => (v ? `+${v} ${s.teams[i].map((p) => s.acc[p]?.name).filter(Boolean).join(', ')}` : '–')) }] : []),
    ],
    records: { punti: T.pts[0] },
    note: win === -1 ? 'Mano pari.' : T.pts[win] >= 12 ? 'Una mano da campioni!' : '',
    coins: win === 0 ? (T.pts[0] >= 10 ? 4 : 2) : 0,
  };
}

// ---------------------------------------------------------------- AI
// cards that cannot be in an opponent's hand: my own and everything already played
const gone = (s, p) => new Set([...s.hands[p], ...s.seen]);
// ... plus the announced combinations (known to be in somebody's hand)
const know = (s, p) => new Set([...gone(s, p), ...s.shown.flat()]);
// highest power of each suit among the cards NOT known (an opponent, or the stock, may hold them)
const BY_POWER = [3, 2, 1, 10, 9, 8, 7, 6, 5, 4];
function topUnknown(K) { // K: Set or array
  const has = Array.isArray(K) ? (c) => K.includes(c) : (c) => K.has(c), out = {};
  for (const su of SUITS) { out[su] = -1; for (const r of BY_POWER) if (!has(`${r}${su}`)) { out[su] = POW[r]; break; } }
  return out;
}
function pick(s, p, level, r, hard) {
  const legal = legalCards(s, p);
  if (legal.length === 1) return legal[0];
  if (level === 'facile' && r() < 0.5) return legal[Math.floor(r() * legal.length)];
  const K = hard ? gone(s, p) : s.hands[p], hi = topUnknown(K);
  const sure = (c) => power(c) > hi[suit(c)];
  const cnt = {}; for (const c of s.hands[p]) cnt[suit(c)] = (cnt[suit(c)] || 0) + 1;
  const cost = (c) => thirds(c) * 4 + power(c) * 0.6 + (sure(c) ? 3 : 0);
  const byCost = legal.slice().sort((a, b) => cost(a) - cost(b));
  if (!s.trick.length) {
    // lead: a sure winner first; otherwise the cheapest card of the longest suit
    const sures = legal.filter(sure).sort((a, b) => thirds(b) - thirds(a) || power(a) - power(b));
    if (sures.length) return sures[0];
    return legal.slice().sort((a, b) => (cost(a) - (cnt[suit(a)] || 0) * 0.9) - (cost(b) - (cnt[suit(b)] || 0) * 0.9))[0];
  }
  const ls = suit(s.trick[0].c);
  let best = s.trick[0]; for (const t of s.trick) if (suit(t.c) === ls && power(t.c) > power(best.c)) best = t;
  const onTable = s.trick.reduce((a, t) => a + thirds(t.c), 0), last = s.trick.length === s.n - 1;
  const mate = s.n === 4 && teamOf(s, best.p) === teamOf(s, p);
  if (mate) {
    if (last || sure(best.c)) return legal.slice().sort((a, b) => thirds(b) - thirds(a) || power(a) - power(b))[0]; // carico
    return byCost[0];
  }
  const winners = legal.filter((c) => suit(c) === ls && power(c) > power(best.c)).sort((a, b) => power(a) - power(b));
  if (winners.length) {
    const w = winners[0];
    if (onTable >= 1 || power(w) <= 5 || s.hands[p].length === 1 || (hard && last && thirds(w) >= 1)) return w;
  }
  return byCost[0];
}
// the whole round from the current state with everybody playing the plain heuristic: side thirds
function playout(x, r) {
  let guard = 80;
  while (!x.over && guard--) step(x, { card: pick(x, x.turn, 'normale', r, false) });
  return tally(x).th;
}
// the hands the others may hold: the unseen cards dealt at random (respecting what the table showed)
function determinize(s, p, r) {
  const K = know(s, p), pool0 = ALL.filter((c) => !K.has(c));
  const w = clone(s);
  for (let tries = 0; tries < 12; tries++) {
    const pool = shuffle(pool0, r);
    for (let q = 0; q < s.n; q++) if (q !== p) {
      const kn = s.shown[q].filter((c) => s.hands[q].includes(c)); // announced cards are known to be there
      w.hands[q] = kn.slice();
    }
    // fill: voids are respected by trying cards in a shuffled order
    let ok = true;
    for (let q = 0; q < s.n && ok; q++) if (q !== p) {
      const need = s.hands[q].length - w.hands[q].length;
      for (let k = 0; k < need; k++) {
        const i = pool.findIndex((c) => !s.void[q].includes(suit(c)));
        if (i < 0) { ok = false; break; }
        w.hands[q].push(pool.splice(i, 1)[0]);
      }
    }
    if (ok) { w.stock = pool.slice(); return w; }
    if (tries === 11) { // give up on the voids
      const pl = shuffle(pool0, r);
      for (let q = 0; q < s.n; q++) if (q !== p) { w.hands[q] = s.shown[q].filter((c) => s.hands[q].includes(c)); w.hands[q].push(...pl.splice(0, s.hands[q].length - w.hands[q].length)); }
      w.stock = pl; return w;
    }
  }
  return w;
}
function monteCarlo(s, p, r) {
  const legal = legalCards(s, p), my = teamOf(s, p);
  const total = Object.fromEntries(legal.map((c) => [c, 0]));
  const N = s.n === 4 ? 6 : 8;
  for (let it = 0; it < N; it++) {
    const w = determinize(s, p, r);
    for (const c of legal) {
      const x = clone(w); step(x, { card: c });
      const th = playout(x, r);
      total[c] += th[my] - Math.max(...th.filter((_, i) => i !== my));
    }
  }
  return legal.slice().sort((a, b) => total[b] - total[a])[0];
}
// two players, stock gone: the opponent's hand is exactly the unseen cards: full search
function solve(s, p) {
  const my = teamOf(s, p), opp = 1 - my;
  const K = gone(s, p), x = clone(s);
  x.hands[1 - p] = ALL.filter((c) => !K.has(c) && !s.hands[p].includes(c));
  const val = (t) => { const th = tally(t).th; return th[my] - th[opp]; };
  const go = (t) => {
    if (t.over) return val(t);
    const me = teamOf(t, t.turn) === my; let best = me ? -1e9 : 1e9;
    for (const c of legalCards(t, t.turn)) { const v = go(step(clone(t), { card: c })); if (me ? v > best : v < best) best = v; }
    return best;
  };
  let bc = null, bv = -1e9;
  for (const c of legalCards(x, p)) { const v = go(step(clone(x), { card: c })); if (v > bv) { bv = v; bc = c; } }
  return bc;
}
function ai(s, p, level, r = Math.random) {
  // always announce the best combination
  if (s.accusi && !s.trick.length && !s.led[p] && !s.acc[p]) { const a = accusi(s.hands[p])[0]; if (a) return { acc: a.id }; }
  if (level === 'difficile') {
    if (legalCards(s, p).length === 1) return { card: legalCards(s, p)[0] };
    if (s.n === 2 && !s.stock.length && s.hands[p].length <= 4 && s.hands[1 - p].length === s.hands[p].length) { const c = solve(s, p); if (c) return { card: c }; }
    return { card: monteCarlo(s, p, r) };
  }
  return { card: pick(s, p, level, r, false) };
}

// ---------------------------------------------------------------- view
function view(s, viewer, ctx = {}) {
  const piles = [], P = ctx.portrait, reveal = s.over;
  if (s.n === 2) piles.push({ id: 'deck', x: P ? 0.1 : 0.08, y: P ? 0.12 : 0.5, scale: P ? 0.72 : 0.9, z: 10, layout: 'stack', up: false, source: true, cards: s.stock.map((c) => ({ id: c })), label: s.stock.length ? String(s.stock.length) : '' });
  for (let p = 0; p < s.n; p++) {
    piles.push({ id: `hand${p}`, seat: p, slot: 'hand', cards: s.hands[p].map((c) => ({ id: c, up: reveal || p === viewer || s.shown[p].includes(c) })) });
    piles.push({ id: `won${p}`, seat: p, slot: 'side', layout: 'stack', up: false, cards: s.won[p] });
  }
  for (const t of s.trick) piles.push({ id: `play${t.p}`, seat: t.p, slot: 'play', cards: [{ id: t.c, up: true }], z: 50 + s.trick.indexOf(t) });
  const hl = s.winnerShow != null ? s.trick.filter((t) => t.p === s.winnerShow).map((t) => t.c) : [];
  const seats = Array.from({ length: s.n }, (_, p) => ({ sub: s.acc[p] ? `${s.acc[p].name} (+${s.acc[p].pts})` : '' }));
  return { piles, hl, seats, mine: `hand${viewer}` };
}
const describe = (s, m) => (m.card ? cardName(m.card) : m.label);
function status(s) {
  const lead = s.trick.length ? ` · seme: ${SUIT_NAME[suit(s.trick[0].c)]}` : '';
  return (s.n === 2 ? (s.stock.length ? `Mazzo: ${s.stock.length} carte · si può non rispondere` : 'Mazzo finito · rispondi al seme') : 'Rispondi al seme') + lead;
}

const RULES = `
<h3>Lo scopo</h3><p>Si gioca con 40 carte italiane, 10 a testa (in due le altre 20 restano nel mazzo). Vince la partita chi per primo arriva a <b>21 punti</b> (o 31, a scelta), sommando i punti di ogni mano.</p>
<h3>Forza delle carte</h3><p>In ogni seme l’ordine è: <b>Tre, Due, Asso, Re, Cavallo, Fante, 7, 6, 5, 4</b>. Non c’è briscola: prende la carta più alta <i>del seme giocato per primo</i>.</p>
<h3>Il valore delle carte</h3><ul><li><b>Asso</b>: 1 punto</li><li><b>Tre, Due, Re, Cavallo, Fante</b>: un terzo di punto ciascuno</li><li>7, 6, 5, 4: nessun punto</li></ul>
<p>Chi fa l’<b>ultima presa</b> guadagna 1 punto. A fine mano si sommano i terzi di ogni lato e <b>le frazioni si scartano</b> (7 punti e due terzi valgono 7).</p>
<h3>Come si gioca</h3><p>Chi è di mano gioca una carta, gli altri devono rispondere <b>dello stesso seme</b> se ne hanno; altrimenti scartano quello che vogliono. Chi prende apre la mano successiva. In due, finché c’è il mazzo si può rispondere con qualsiasi carta: dopo ogni presa pesca prima chi ha vinto. Quando il mazzo è finito scatta l’obbligo di rispondere al seme.</p>
<h3>A coppie</h3><p>In quattro si gioca due contro due, i compagni uno di fronte all’altro: i punti della coppia si sommano e non c’è mazzo da cui pescare.</p>
<h3>Gli accusi</h3><p>Se l’opzione è attiva, quando tocca a te aprire una mano (la prima volta che giochi per primo) puoi <b>accusare</b> prima di giocare:</p>
<ul><li><b>Napoletana</b>: Asso, Due e Tre dello stesso seme, 3 punti</li><li><b>Tris</b>: tre Tre, tre Due o tre Assi, 3 punti</li><li><b>Quaterna</b>: quattro Tre, Due o Assi, 4 punti</li></ul>
<p>Si può accusare una sola combinazione per mano e le carte accusate vengono mostrate a tutti.</p>
<h3>La CPU</h3><p>A Facile gioca d’istinto. A Normale sceglie con criterio quando prendere e quando scartare. A Difficile conta le carte uscite e quelle accusate, ricorda i semi che non hai e simula le mani possibili; a fine mano, in due, conosce esattamente le tue carte.</p>
<h3>Comandi</h3><p>Tocca o trascina una carta per giocarla; per accusare usa il pulsante sopra le carte. Da tastiera <span class="kbd">←</span> <span class="kbd">→</span> e <span class="kbd">Invio</span>.</p>`;

export default {
  ...meta,
  desc: 'Il gioco di prese per eccellenza: rispondi al seme, il Tre comanda, i punti si contano in terzi. Accusi, partita a 21 o 31, in due o a coppie.',
  players: [2, 4], decks: ['it40'],
  thumb: ['3d', '2c', '1s'],
  variants: [
    { id: 'due', name: 'A due', desc: 'Testa a testa, con il mazzo da cui pescare.', players: [2, 2] },
    { id: 'coppie', name: 'A coppie', desc: 'Quattro giocatori, due contro due, senza mazzo.', players: [4, 4], teams: true },
  ],
  options: [{ id: 'accusi', name: 'Accusi', values: [{ v: true, label: 'Sì' }, { v: false, label: 'No' }], default: true }],
  targets: [{ v: 21, label: 'A 21 punti' }, { v: 31, label: 'A 31 punti' }],
  defaultTarget: 21,
  records: { punti: 'Punti in una mano' },
  roundWord: 'Mano',
  undo: 'facile',
  setup, legalMoves, apply, steps, ai, isOver, scores, view, describe, status, rules: RULES,
  sounds: { play: 'play', trick: 'collect' },
};
