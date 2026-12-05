// Rubamazzo — a simple game for kids, 2 to 4 players each for himself. Plug-in for Carte Baso
// (interface: src/carte/README.md). 40 Italian cards: 4 face up on the table, 3 in hand, dealt again
// when the hands are empty (the table is not refilled). A card equal to the top card of an opponent's
// pile steals the whole pile; otherwise it takes an equal card from the table; otherwise it is laid down.
// Taking or stealing is compulsory. At the end the most cards win.
import meta from './rubamazzo.meta.js';
import { makeDeck, shuffle, rank, clone, cardName } from '../core/cards.js';

const top = (a) => a[a.length - 1];
function setup(seed, opts) {
  const n = Math.max(2, Math.min(4, opts.n || 2));
  const s = { n, rng: seed >>> 0, teams: Array.from({ length: n }, (_, i) => [i]), dealer: opts.dealer ?? 0 };
  s.deck = shuffle(makeDeck('it40'), s);
  s.table = s.deck.splice(s.deck.length - 4, 4);
  s.hands = Array.from({ length: n }, () => []);
  s.piles = Array.from({ length: n }, () => []); // a player's mazzetto: the LAST card is the top one
  s.known = s.table.slice(); // every card that has been face up: the Difficile CPU counts with it
  dealHands(s);
  s.turn = (s.dealer + 1) % n; s.lastTaker = -1; s.over = false;
  return s;
}
function dealHands(s) {
  for (let k = 0; k < 3; k++) for (let i = 1; i <= s.n; i++) if (s.deck.length) s.hands[(s.dealer + i) % s.n].push(s.deck.pop());
}
function legalMoves(s, p) {
  if (s.over || p !== s.turn) return [];
  const out = [];
  for (const c of s.hands[p]) {
    const r = rank(c), cap = [];
    for (let q = 0; q < s.n; q++) if (q !== p && s.piles[q].length && rank(top(s.piles[q])) === r) cap.push({ card: c, steal: q, label: `Ruba il mazzetto di G${q + 1} (${s.piles[q].length} carte)`, show: [top(s.piles[q])] });
    for (const t of s.table) if (rank(t) === r) cap.push({ card: c, take: t, label: `Prendi ${cardName(t)}`, show: [t] });
    out.push(...(cap.length ? cap : [{ card: c, label: `Posa ${cardName(c)}` }]));
  }
  // taking is compulsory: if ANY card can take or steal, only those cards may be played
  const caps = out.filter((m) => m.steal != null || m.take);
  return caps.length ? caps : out;
}
function apply(s0, m) {
  const s = clone(s0), p = s.turn; delete s.say;
  s.hands[p].splice(s.hands[p].indexOf(m.card), 1); s.known.push(m.card);
  if (m.steal != null) {
    s.piles[p] = s.piles[p].concat(s.piles[m.steal], [m.card]); s.piles[m.steal] = []; s.lastTaker = p;
    s.say = { text: 'Rubamazzo!', cls: 'blue', chime: true };
  } else if (m.take) {
    s.table.splice(s.table.indexOf(m.take), 1); s.piles[p].push(m.take, m.card); s.lastTaker = p;
    if (!s.table.length) s.say = { text: 'Tavolo pulito!', cls: 'blue' };
  } else s.table.push(m.card);
  s.turn = (p + 1) % s.n;
  if (s.hands.every((h) => !h.length)) {
    if (s.deck.length) dealHands(s);
    else {
      if (s.lastTaker >= 0) { s.piles[s.lastTaker].push(...s.table); s.table = []; } // what is left goes to the last one who took
      s.over = true; s.turn = -1;
    }
  }
  return s;
}
const isOver = (s) => !!s.over;
function scores(s) {
  const cnt = s.piles.map((a) => a.length), best = Math.max(...cnt), lead = cnt.map((v, i) => (v === best ? i : -1)).filter((i) => i >= 0);
  const win = lead.length === 1 ? lead[0] : -1;
  return {
    points: cnt.map((_, i) => (i === win ? 1 : 0)),
    rows: [{ label: 'Carte nel mazzetto', values: cnt, best: win }],
    records: { carte: cnt[0] },
    note: win === -1 ? 'Parità: nessuno vince la mano.' : `${best} carte: bella partita!`,
    coins: win === 0 ? 2 : 0,
  };
}

// ---------------------------------------------------------------- AI
// gain of a move in cards for me, and what I leave exposed (the top of my pile after it)
function evalMove(s, p, m, K, hand, level) {
  const r = rank(m.card);
  let gain = 0, pile = s.piles[p].length;
  if (m.steal != null) { gain = s.piles[m.steal].length + 1; pile += gain; }
  else if (m.take) { gain = 2; pile += 2; }
  let risk = 0;
  if (level === 'difficile') {
    // the others may hold the rank of the card I am leaving on top: the copies not yet seen / not in my hand
    const unseen = 40 - K.size, copies = ALLR[r].filter((c) => !K.has(c)).length;
    const others = s.hands.reduce((a, h, i) => a + (i === p ? 0 : h.length), 0); // cards the others hold right now
    risk = Math.min(1, (copies * others) / Math.max(unseen, 1));
  }
  if (m.steal == null && !m.take) return -risk * 2.5 - (s.table.length > 6 ? 0.2 : 0); // laying a card down: it may be taken
  return gain - risk * pile * (m.take ? 0.8 : 1);
}
const ALLR = {}; for (const c of makeDeck('it40')) (ALLR[rank(c)] ||= []).push(c);
function ai(s, p, level, r = Math.random) {
  const legal = legalMoves(s, p);
  if (level === 'facile' && r() < 0.6) return legal[Math.floor(r() * legal.length)];
  const K = new Set(s.known), hand = s.hands[p];
  for (const c of hand) K.add(c);
  let best = null, bv = -1e9;
  for (const m of legal) {
    const v = evalMove(s, p, m, K, hand, level) + r() * 0.01;
    if (v > bv) { bv = v; best = m; }
  }
  return best;
}

// ---------------------------------------------------------------- view
function view(s, viewer, ctx = {}) {
  const piles = [], P = ctx.portrait;
  piles.push({ id: 'deck', x: P ? 0.1 : s.n >= 3 ? 0.14 : 0.08, y: P ? 0.1 : 0.5, scale: P ? 0.72 : 0.9, z: 10, layout: 'stack', up: false, source: true, cards: s.deck.map((c) => ({ id: c })), label: s.deck.length ? String(s.deck.length) : '' });
  piles.push({ id: 'table', x: 0.5, y: P ? 0.5 : 0.48, layout: 'row', wrap: true, w: P ? 0.98 : 0.8, gap: 1.06, cards: s.table.map((c) => ({ id: c, up: true })), outline: !s.table.length && !s.over });
  for (let p = 0; p < s.n; p++) {
    piles.push({ id: `hand${p}`, seat: p, slot: 'hand', cards: s.hands[p].map((c) => ({ id: c, up: s.over || p === viewer })) });
    piles.push({ id: `won${p}`, seat: p, slot: 'side', layout: 'stack', up: false, cards: s.piles[p].map((c, i, a) => ({ id: c, up: i === a.length - 1 })) });
  }
  const seats = Array.from({ length: s.n }, (_, p) => ({ sub: s.piles[p].length ? `Mazzetto: ${s.piles[p].length}` : '' }));
  const hl = s.piles.filter((a) => a.length).map(top).filter((c) => s.hands[viewer]?.some((h) => rank(h) === rank(c)));
  return { piles, hl: s.over ? [] : hl, seats, mine: `hand${viewer}` };
}
const status = (s) => `Mazzo: ${s.deck.length} · tavolo: ${s.table.length} carte`;
const describe = (s, m) => m.label || cardName(m.card);

const RULES = `
<h3>Lo scopo</h3><p>Si gioca con 40 carte italiane, in 2, 3 o 4, ognuno per sé. Vince chi alla fine ha il <b>mazzetto più alto</b>, cioè più carte.</p>
<h3>Come si gioca</h3><p>Sul tavolo ci sono 4 carte scoperte e ognuno ha 3 carte in mano; quando le mani sono finite si distribuiscono altre 3 carte a testa (sul tavolo non se ne aggiungono).</p>
<p>A turno giochi una carta:</p>
<ul><li><b>Rubi</b> il mazzetto di un avversario se la tua carta è uguale a quella <i>in cima</i> al suo mazzetto: lo prendi tutto e metti la tua carta sopra.</li>
<li><b>Prendi</b> dal tavolo una carta dello stesso valore (un Re con un Re, un 7 con un 7…): la porti nel tuo mazzetto insieme alla tua.</li>
<li>Se non puoi fare né l’una né l’altra, <b>posi</b> la carta sul tavolo.</li></ul>
<p>Rubare o prendere è <b>obbligatorio</b>: se hai più possibilità scegli tu. Dopo aver rubato, il tuo mazzetto ha in cima la carta che hai appena giocato: stai attento, qualcuno potrebbe rubarlo a te!</p>
<h3>La fine</h3><p>Finite le carte, quelle rimaste sul tavolo vanno a chi ha preso per ultimo. Chi ha più carte vince la mano.</p>
<h3>La CPU</h3><p>A Facile gioca un po’ a caso, a Normale prende e ruba sempre il più possibile, a Difficile conta le carte uscite e cerca di non lasciare il mazzetto in pericolo.</p>`;

export default {
  ...meta,
  desc: 'Il gioco dei ragazzi: se la tua carta è uguale a quella in cima al mazzetto di un avversario, glielo rubi tutto! Altrimenti prendi dal tavolo.',
  players: [2, 4], decks: ['it40'],
  thumb: ['7d', '7s', '10c'],
  targets: [{ v: 1, label: 'Partita secca' }, { v: 2, label: 'Al meglio di 3' }, { v: 3, label: 'Al meglio di 5' }],
  defaultTarget: 1,
  records: { carte: 'Carte in una mano' },
  roundWord: 'Mano',
  undo: true,
  setup, legalMoves, apply, ai, isOver, scores, view, describe, status, rules: RULES,
  sounds: { play: 'play', trick: 'collect' },
};
