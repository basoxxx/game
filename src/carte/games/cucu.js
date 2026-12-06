// Cucù — the quick Italian game of one card: 2 to 6 players, 40 Italian cards, everybody has ONE face-down
// card and a few lives. Starting left of the dealer each player may keep the card or swap it with the
// player on his left, who must give it up unless he holds a Re: the Re is shown ("Cucù!") and the swap is
// refused. The dealer, last, may swap with the top of the stock instead (a Re drawn there is refused too).
// Lowest card (Asso lowest, Re highest) loses a life; ties lose together. Plug-in for Carte Baso
// (interface: src/carte/README.md): the round is ONE deal, the lives live in the match totals.
import meta from './cucu.meta.js';
import { makeDeck, shuffle, rank, clone, cardName } from '../core/cards.js';

const ALL = makeDeck('it40');
const isKing = (c) => rank(c) === 10;

function setup(seed, opts) {
  const n = Math.max(2, Math.min(6, opts.n || 3)), dealer = opts.dealer ?? 0, lives0 = opts.target || 3;
  const s = { n, rng: seed >>> 0, teams: Array.from({ length: n }, (_, i) => [i]), dealer, over: false, say: null };
  s.deck = shuffle(ALL, s);
  s.hands = Array.from({ length: n }, () => [s.deck.pop()]);
  s.rev = Array.from({ length: n }, () => false); // a Re that said "Cucù!" stays face up
  s.disc = []; // cards the dealer swapped away (face up)
  s.lives = Array.from({ length: n }, (_, p) => Math.max(0, lives0 + (opts.totals?.[p] || 0)));
  s.turn = (dealer + 1) % n;
  return s;
}
const isDealer = (s, p) => p === s.dealer;
function legalMoves(s, p) {
  if (s.over || p !== s.turn) return [];
  return [{ a: 'keep', label: 'Tieni la carta', primary: true }, isDealer(s, p) ? { a: 'draw', label: 'Cambia col mazzo' } : { a: 'swap', label: 'Scambia col vicino' }];
}
function apply(s0, m) {
  const s = clone(s0), p = s.turn; s.say = null;
  if (m.a === 'swap') {
    const q = (p + 1) % s.n;
    if (isKing(s.hands[q][0])) { s.rev[q] = true; s.say = { text: 'Cucù!', cls: 'blue', chime: true }; }
    else { const x = s.hands[p][0]; s.hands[p][0] = s.hands[q][0]; s.hands[q][0] = x; s.say = { text: 'Scambio!' }; }
  } else if (m.a === 'draw') {
    const c = s.deck.pop();
    if (isKing(c)) { s.disc.push(c); s.say = { text: 'Cucù dal mazzo!', cls: 'blue', chime: true }; }
    else { s.disc.push(s.hands[p][0]); s.hands[p][0] = c; s.say = { text: 'Cambio col mazzo' }; }
  }
  if (p === s.dealer) { s.over = true; s.turn = -1; settle(s); } else s.turn = (p + 1) % s.n;
  return s;
}
function settle(s) {
  const lo = Math.min(...s.hands.map((h) => rank(h[0])));
  s.losers = s.hands.map((h, p) => (rank(h[0]) === lo ? p : -1)).filter((p) => p >= 0);
  for (const p of s.losers) s.lives[p] = Math.max(0, s.lives[p] - 1);
  s.say = { text: s.losers.length === 1 ? `Perde G${s.losers[0] + 1}` : `Perdono ${s.losers.length}`, cls: s.losers.includes(0) ? '' : 'blue' };
}
const isOver = (s) => !!s.over;
function scores(s) {
  const L = s.losers || [];
  return {
    points: s.hands.map((_, p) => (L.includes(p) ? -1 : 0)),
    rows: [{ label: 'Carta', values: s.hands.map((h) => cardName(h[0])) }, { label: 'Vite rimaste', values: s.lives.map((v) => '♥'.repeat(v) || '—') }],
    records: { vite: s.lives[0] },
    note: L.length === s.n ? 'Tutti uguali: tutti perdono una vita.' : L.length === 1 ? `${cardName(s.hands[L[0]][0])}: la carta più bassa perde una vita.` : `Pari più bassi: perdono in ${L.length}.`,
    coins: L.includes(0) ? 0 : 2,
  };
}
// the match ends when somebody loses the last life: the most lives win (totals are minus the lives lost)
function matchOver(totals, cfg) {
  const target = cfg.target || 3;
  if (Math.min(...totals) > -target) return -1;
  const best = Math.max(...totals), top = totals.map((v, i) => (v === best ? i : -1)).filter((i) => i >= 0);
  return top.length === 1 ? top[0] : 'draw';
}

// ---------------------------------------------------------------- AI: expected value over the cards I cannot see
function ai(s, p, level = 'normale', r = Math.random) {
  const mine = rank(s.hands[p][0]), L = legalMoves(s, p);
  const keep = L.find((m) => m.a === 'keep'), other = L.find((m) => m.a !== 'keep');
  if (mine === 10) return keep;
  const seen = new Set([s.hands[p][0], ...(level === 'difficile' ? s.disc : [])]);
  s.rev.forEach((v, q) => { if (v) seen.add(s.hands[q][0]); });
  const unk = ALL.filter((c) => !seen.has(c)), nk = unk.filter((c) => !isKing(c));
  if (!nk.length) return keep;
  const mean = nk.reduce((a, c) => a + rank(c), 0) / nk.length;
  // a revealed Re on my left cannot be swapped with
  if (other.a === 'swap' && s.rev[(p + 1) % s.n]) return keep;
  if (level === 'facile') return r() < 0.25 ? (r() < 0.5 ? keep : other) : mine <= 5 ? other : keep;
  // the swap partner (or the stock) is a random unseen card but a Re refuses: swapping pays below the mean of the others
  const margin = level === 'difficile' ? 0.35 : 0;
  return mine < mean - margin ? other : keep;
}

// ---------------------------------------------------------------- view
function view(s, viewer, ctx = {}) {
  const piles = [], P = ctx.portrait;
  piles.push({ id: 'deck', x: P ? 0.12 : 0.4, y: P ? 0.1 : 0.5, scale: P ? 0.72 : 0.9, z: 10, layout: 'stack', up: false, source: true, cards: s.deck.map((c) => ({ id: c })), label: s.deck.length ? String(s.deck.length) : '' });
  piles.push({ id: 'disc', x: P ? 0.3 : 0.6, y: P ? 0.1 : 0.5, scale: P ? 0.72 : 0.9, layout: 'stack', up: true, cards: s.disc.slice(-3).map((c) => ({ id: c })), outline: !s.disc.length });
  for (let p = 0; p < s.n; p++) piles.push({ id: `hand${p}`, seat: p, slot: 'hand', cards: s.hands[p].map((c) => ({ id: c, up: s.over || p === viewer || s.rev[p] })) });
  const seats = Array.from({ length: s.n }, (_, p) => ({ sub: `${'♥'.repeat(s.lives[p]) || 'fuori'}${p === s.dealer ? ' · mazziere' : ''}` }));
  return { piles, seats, mine: `hand${viewer}` };
}
const status = (s) => `Mazzo: ${s.deck.length} carte · il mazziere gioca per ultimo`;
const describe = (s, m) => m.label;

const RULES = `
<h3>Lo scopo</h3><p>Si gioca con 40 carte italiane, da 2 a 6 giocatori, ognuno per sé. Ognuno ha <b>una sola carta coperta</b> e alcune <b>vite</b> (3 o 5). Alla fine di ogni mano chi ha la <b>carta più bassa</b> perde una vita: vince chi resta con più vite quando qualcuno le finisce.</p>
<h3>Il valore delle carte</h3><p>L’Asso è la più bassa, poi 2, 3… 7, Fante, Cavallo e il <b>Re</b> la più alta. I semi non contano. Se ci sono carte uguali tra le più basse, perdono tutte una vita.</p>
<h3>Come si gioca</h3><p>Guardi la tua carta. A turno, partendo da chi siede dopo il mazziere:</p>
<ul><li><b>Tieni</b> la carta;</li><li>oppure la <b>scambi</b> con quella del giocatore alla tua sinistra, che deve darti la sua. Ma se ha un <b>Re</b> lo scopre e dice «<b>Cucù!</b>»: lo scambio è rifiutato e tieni la tua carta (il Re resta scoperto).</li></ul>
<p>Il <b>mazziere</b>, che gioca per ultimo, può tenere la carta o cambiarla con la prima del mazzo; se pesca un Re non vale e tiene la sua.</p>
<h3>La CPU</h3><p>A Facile gioca d’istinto; a Normale fa i conti con le carte che non vede e scambia se la sua è sotto la media; a Difficile è più prudente e conta anche gli scarti del mazziere.</p>`;

export default {
  ...meta,
  desc: 'Una carta in mano, poche vite: tieni o scambia col vicino, ma attenzione al Re che dice «Cucù!». Partite lampo da 2 a 6 giocatori.',
  players: [2, 6], decks: ['it40'],
  thumb: ['10s', '1d', '5c'],
  targets: [{ v: 3, label: '3 vite' }, { v: 5, label: '5 vite' }],
  defaultTarget: 3,
  records: { vite: 'Vite rimaste in una mano' },
  roundWord: 'Mano',
  undo: true,
  setup, legalMoves, apply, ai, isOver, scores, view, describe, status, matchOver, rules: RULES,
  sounds: { play: 'play', trick: 'collect' },
};
