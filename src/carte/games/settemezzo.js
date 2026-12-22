// Sette e mezzo — one to four players (hot-seat) against the CPU banker, 40 Italian cards. Plug-in for
// Carte Baso (interface: src/carte/README.md), same pattern as Blackjack: one framework ROUND = one hand,
// the bankrolls travel in the match totals (bank = START + totals), the banker plays inside apply().
// Cards 1-7 are worth their number, Fante / Cavallo / Re half a point, the Re di Denari is the "matta"
// (wild: it counts as the best value that does not go over). PLAY MONEY ONLY: fictional chips.
import meta from './settemezzo.meta.js';
import { makeDeck, shuffle, rank, clone, cardShort } from '../core/cards.js';
import { chipStack, chipFace, fmtChips, useChipStyle } from './poker/chips.js';
import { useStyle } from './poker/style.js';

export const MATTA = '10d', START_BANK = 1000, MIN_BET = 10, MAX_BET = 500, CHIPS = [10, 20, 50, 100, 500];
const ALL = makeDeck('it40');
const base = (c) => { const r = rank(c); return r >= 8 ? 0.5 : r; };
// value of a hand: the matta takes the highest of 7 6 5 4 3 2 1 ½ that keeps the hand at 7½ or less
export function value(cards) {
  let sum = 0, m = false;
  for (const c of cards) { if (c === MATTA) m = true; else sum += base(c); }
  if (!m) return { total: sum, bust: sum > 7.5, matta: null };
  for (const v of [7, 6, 5, 4, 3, 2, 1, 0.5]) if (sum + v <= 7.5) return { total: sum + v, bust: false, matta: v };
  return { total: sum + 0.5, bust: true, matta: 0.5 };
}
// "sette e mezzo reale": exactly 7½ with the first two cards
export const isReale = (cards) => cards.length === 2 && value(cards).total === 7.5;
export const fmtVal = (v) => (Number.isInteger(v) ? String(v) : `${Math.floor(v) || ''}½`);
const score = (cards) => { const v = value(cards); return v.bust ? -1 : isReale(cards) ? 7.6 : v.total; };

function carryOf(d) { return d && typeof d === 'object' ? { lastBet: d.lastBet || [] } : { lastBet: [] }; }
function setup(seed, opts) {
  const n = Math.max(1, Math.min(4, opts.n || 1)), C = carryOf(opts.dealer);
  const bank = Array.from({ length: n }, (_, p) => START_BANK + (opts.totals?.[p] || 0));
  const s = {
    n, teams: Array.from({ length: n }, (_, i) => [i]), rng: seed >>> 0, over: false, phase: 'bet', say: null,
    bank, bank0: bank.slice(), bet: bank.map(() => 0), lastBet: bank.map((_, p) => C.lastBet[p] || 0),
    out: bank.map((b) => b < MIN_BET), hands: bank.map(() => []), banker: [], holeUp: false, done: bank.map(() => false),
    res: bank.map(() => null), pay: bank.map(() => 0), thr: opts.soglia === 5 || opts.soglia === 6 ? opts.soglia : 5.5, log: [], hand: opts.round || 0,
  };
  s.deck = shuffle(ALL, s);
  s.turn = s.out.findIndex((o) => !o);
  if (s.turn < 0) { s.over = true; s.turn = -1; s.phase = 'done'; } // nobody can bet: the session is over
  return s;
}
export function moves(s, p = s.turn) {
  if (s.over || p !== s.turn) return [];
  const out = [];
  if (s.phase === 'bet') {
    const room = Math.min(s.bank[p], MAX_BET) - s.bet[p];
    for (const v of CHIPS) if (v <= room) out.push({ a: 'chip', v, label: String(v) });
    if (s.bet[p] > 0) out.push({ a: 'clear', label: 'Azzera' });
    if (s.lastBet[p] && s.lastBet[p] !== s.bet[p] && s.lastBet[p] <= Math.min(s.bank[p], MAX_BET)) out.push({ a: 'repeat', label: `Ripeti ${fmtChips(s.lastBet[p])}` });
    if (s.bet[p] >= MIN_BET) out.push({ a: 'ok', label: s.n > 1 ? 'Conferma' : 'Distribuisci', primary: true });
  } else if (s.phase === 'play') {
    out.push({ a: 'hit', label: 'Carta', primary: true }, { a: 'stand', label: 'Stai' });
  }
  return out;
}
const same = (a, b) => a.a === b.a && (a.v ?? null) === (b.v ?? null);
const nextActive = (s, from) => { for (let k = 1; k <= s.n; k++) { const q = from + k; if (q < s.n && !s.out[q]) return q; } return -1; };
const snap = (s, frames, pause) => { if (frames) frames.push(Object.assign(clone(s), { turn: -1, pause, say: null })); };

export function act(s, m, frames = null) {
  if (!moves(s).some((x) => same(x, m))) throw new Error(`settemezzo: mossa illegale ${JSON.stringify(m)} (${s.phase})`);
  const p = s.turn; s.say = null;
  switch (m.a) {
    case 'chip': s.bet[p] += m.v; return s;
    case 'clear': s.bet[p] = 0; return s;
    case 'repeat': s.bet[p] = s.lastBet[p]; return s;
    case 'ok': {
      s.bank[p] -= s.bet[p]; s.lastBet[p] = s.bet[p];
      const q = nextActive(s, p);
      if (q >= 0) { s.turn = q; return s; }
      return deal(s);
    }
    case 'hit': {
      s.hands[p].push(s.deck.pop());
      const v = value(s.hands[p]);
      if (v.bust) { s.done[p] = true; s.res[p] = 'bust'; s.say = { text: `Sballato! ${fmtVal(v.total)}`, cls: '' }; }
      else if (v.total === 7.5) { s.done[p] = true; s.say = { text: isReale(s.hands[p]) ? 'Sette e mezzo reale!' : 'Sette e mezzo!', chime: true }; }
      break;
    }
    case 'stand': s.done[p] = true; break;
  }
  if (!s.done[p]) return s;
  const q = nextActive(s, p);
  if (q >= 0) { s.turn = q; return s; }
  return bankerPlays(s, frames);
}
function deal(s) {
  for (let p = 0; p < s.n; p++) if (!s.out[p]) s.hands[p].push(s.deck.pop());
  s.banker.push(s.deck.pop());
  s.phase = 'play'; s.turn = s.out.findIndex((o) => !o);
  return s;
}
// the banker uncovers the first card and draws while under the threshold, if somebody is still in play
function bankerPlays(s, frames) {
  s.turn = -1; s.holeUp = true; s.phase = 'banker';
  snap(s, frames, 500);
  if (s.res.some((r, p) => !s.out[p] && r !== 'bust')) {
    while (!value(s.banker).bust && value(s.banker).total < s.thr) { s.banker.push(s.deck.pop()); snap(s, frames, 650); }
  }
  return settle(s);
}
// the banker wins every tie; a "reale" beats a plain 7½ and is paid double; a banker's reale takes double
export function settle(s) {
  const bv = value(s.banker), bs = score(s.banker), brale = isReale(s.banker);
  for (let p = 0; p < s.n; p++) {
    if (s.out[p]) continue;
    const h = s.hands[p], ps = score(h), preale = isReale(h), bet = s.bet[p];
    let net;
    if (s.res[p] === 'bust') { net = -bet; }
    else if (bv.bust || ps > bs) { s.res[p] = preale ? 'reale' : 'win'; net = bet * (preale ? 2 : 1); }
    else { s.res[p] = 'lose'; net = -(brale && !preale ? Math.min(bet * 2, bet + s.bank[p]) : bet); }
    s.pay[p] = net;
    s.bank[p] += s.bet[p] + net; // the stake was taken out at the bet: give it back plus the net result
    if (s.bank[p] < 0) s.bank[p] = 0;
  }
  s.phase = 'done'; s.over = true; s.turn = -1;
  const w = s.pay.filter((v, p) => !s.out[p] && v > 0).length;
  s.say = bv.bust ? { text: 'Il banco sballa!', cls: 'blue' } : brale ? { text: 'Il banco fa il reale!' } : w ? { text: s.n === 1 ? `+${fmtChips(s.pay[0])}` : `${w} vincit${w > 1 ? 'ori' : 'ore'}`, chime: true } : null;
  return s;
}
const apply = (s, m) => { const t = clone(s); act(t, m); return t; };
function steps(s, m) { const f = []; act(clone(s), m, f); return f; }
const legalMoves = (s, p) => moves(s, p).map((m) => (m.a === 'chip' ? { ...m, label: chipFace(m.v) } : m));
const isOver = (s) => !!s.over;

// ---------------------------------------------------------------- AI (tests, soak, hints): flat bet, stand on a small bust risk
function ai(s, p, level = 'normale') {
  const ms = moves(s, p), has = (a) => ms.find((m) => m.a === a);
  if (s.phase === 'bet') {
    if (s.bet[p] < MIN_BET && ms.some((m) => m.a === 'chip' && m.v === 10)) return { a: 'chip', v: 10 };
    return has('ok');
  }
  const h = s.hands[p], v = value(h);
  if (v.total >= 7.5) return has('stand');
  // the cards I cannot see: the deck, the banker's covered card, the covered first cards of the others
  const seen = new Set(h);
  for (let q = 0; q < s.n; q++) if (q !== p) for (const c of s.hands[q].slice(1)) seen.add(c);
  for (const c of s.banker.slice(1)) seen.add(c);
  const unk = ALL.filter((c) => !seen.has(c)), pb = unk.filter((c) => value([...h, c]).bust).length / unk.length;
  const lim = level === 'facile' ? 0.5 : level === 'difficile' ? 0.28 : 0.35;
  return v.total <= 3 || pb <= lim * (v.total < s.thr ? 1.15 : 1) ? has('hit') : has('stand');
}

// ---------------------------------------------------------------- scores
function scores(s) {
  const bv = value(s.banker);
  const rows = [{ label: `Banco: ${s.banker.map(cardShort).join(' ')} (${bv.bust ? `${fmtVal(bv.total)}, sballa` : fmtVal(bv.total)})${isReale(s.banker) ? ' · reale' : ''}`, values: s.hands.map(() => '') }];
  const lab = (p) => `${s.n > 1 ? `G${p + 1}` : 'La tua mano'}: ${s.hands[p].map(cardShort).join(' ')} (${fmtVal(value(s.hands[p]).total)})`;
  const tx = { win: 'Vinta', reale: 'Reale! doppio', lose: 'Persa', bust: 'Sballata' };
  for (let p = 0; p < s.n; p++) if (!s.out[p]) rows.push({ label: lab(p), values: s.hands.map((_, q) => (q === p ? `${tx[s.res[p]] || ''} ${s.pay[p] >= 0 ? '+' : '−'}${fmtChips(Math.abs(s.pay[p]))}` : '')) });
  rows.push({ label: 'Fiches finte', values: s.bank.map((b) => fmtChips(b)) });
  const net = s.bank.map((b, p) => b - s.bank0[p]);
  return {
    points: net.map((v, p) => (s.out[p] ? 0 : v)), rows,
    records: { banco: Math.max(...s.bank), vincita: Math.max(0, ...net) },
    coins: 0,
    note: `${s.n === 1 ? `${tx[s.res[0]] || 'Fuori gioco'}: ${net[0] >= 0 ? '+' : '−'}${fmtChips(Math.abs(net[0]))}.` : 'Mano chiusa.'} Fiches finte, solo per gioco.`,
  };
}
const nextDealer = (s) => ({ lastBet: s.lastBet.slice() });
// session: the chosen number of hands, or until nobody can cover the minimum bet
function matchOver(totals, cfg, rounds) {
  const banks = totals.map((t) => START_BANK + (t || 0));
  const done = banks.every((b) => b < MIN_BET) || (cfg.target > 0 && rounds.length >= cfg.target) || rounds.length >= 1000;
  if (!done) return -1;
  if (totals.length === 1) return totals[0] > 0 ? 0 : totals[0] === 0 ? 'draw' : 1;
  const max = Math.max(...totals), lead = totals.map((v, i) => (v === max ? i : -1)).filter((i) => i >= 0);
  return lead.length === 1 ? lead[0] : 'draw';
}

// ---------------------------------------------------------------- view
const SM_CSS = `
.ct-root:has(.sm-tbl) .ct-acts { flex-wrap: wrap; justify-content: center; width: min(calc(100% - 16px), 760px); gap: 6px; bottom: 16px; }
.ct-root:has(.sm-tbl) .ct-acts .btn { min-height: 42px; box-shadow: 0 4px 12px rgba(0,0,0,.45); }
.ct-root:has(.sm-tbl) .ct-acts .btn:has(.chp-face) { padding: 2px; min-height: 0; border-radius: 50%; background: transparent; border: 0; box-shadow: none; }
.ct-root:has(.sm-tbl) .ct-acts .btn:has(.chp-face) .chp-face { --cs: 46px; }
.ct-root:has(.sm-tbl) .ct-acts .btn:has(.chp-face):hover .chp-face { transform: translateY(-3px); box-shadow: 0 6px 10px rgba(0,0,0,.5), 0 0 0 2px #ffd23f; }
.ct-root:has(.sm-tbl) .ct-acts .btn:has(.chp-face) .chp-face b { font-size: 13px; }
.sm-tot { display: inline-block; min-width: 26px; padding: 1px 8px; border-radius: 12px; background: rgba(0,0,0,.6); color: #fff; font: 800 14px/1.4 var(--display, sans-serif); text-align: center; white-space: nowrap; }
.sm-tot.bust { background: #b3202a; } .sm-tot.top { background: #c99a10; color: #111; }
.sm-lab { display: inline-flex; flex-direction: column; align-items: center; gap: 3px; white-space: nowrap; }
.sm-bet { font: 700 11px/1.2 var(--display, sans-serif); color: #ffd23f; text-shadow: 0 1px 2px #000; letter-spacing: .04em; }
.sm-res { font: 800 12px/1.3 var(--display, sans-serif); text-transform: uppercase; letter-spacing: .06em; color: #fff; text-shadow: 0 1px 2px #000; }
.sm-res.win, .sm-res.reale { color: #7dff9a; } .sm-res.lose, .sm-res.bust { color: #ff8a8a; }
.sm-felt { display: block; width: min(86vw, 640px); white-space: normal; text-align: center; font: 800 calc(var(--cw) * .15)/1.2 var(--display, sans-serif); letter-spacing: .14em; text-transform: uppercase; color: rgba(255,230,160,.55); }
.sm-felt small { display: block; font: 600 11px/1.4 var(--body, sans-serif); letter-spacing: .06em; color: rgba(255,255,255,.55); text-transform: none; }
.sm-spot { display: grid; place-items: center; width: calc(var(--cw) * .95); height: calc(var(--cw) * .95); border-radius: 50%; border: 2px dashed rgba(255,230,160,.45); color: rgba(255,230,160,.7); font: 700 12px/1.1 var(--display, sans-serif); text-transform: uppercase; letter-spacing: .08em; }
@media (max-height: 560px) and (min-aspect-ratio: 4/3) {
  .ct-root:has(.sm-tbl) .ct-acts { left: auto; right: 10px; transform: none; bottom: 10px; width: min(40vw, 360px); justify-content: flex-end; }
  .ct-root:has(.sm-tbl) .ct-acts .btn { min-height: 34px; padding: 6px 10px; font-size: 12.5px; }
  .ct-root:has(.sm-tbl) .ct-acts .btn:has(.chp-face) .chp-face { --cs: 38px; }
  .sm-felt small { display: none; }
}
`;
const tot = (v, cls = '') => `<span class="sm-tot ${v.bust ? 'bust' : v.total === 7.5 ? 'top' : ''} ${cls}">${v.bust ? `${fmtVal(v.total)} · sballa` : fmtVal(v.total)}</span>`;
function view(s, viewer, ctx = {}) {
  useChipStyle(); useStyle('carte-sm-css', SM_CSS);
  const P = !!ctx.portrait, piles = [];
  piles.push({ id: 'deck', anchor: 'table', x: P ? 0.86 : 0.9, y: P ? 0.09 : 0.14, rot: -8, scale: 0.62, layout: 'stack', up: false, source: true, cards: s.deck.map((c) => ({ id: c })), label: `${s.deck.length}` });
  // the banker: the first card is covered until he plays
  const bc = s.banker.map((c, i) => ({ id: c, up: i > 0 || s.holeUp }));
  const bShow = s.banker.length ? value(s.holeUp ? s.banker : s.banker.slice(1)) : null;
  piles.push({ id: 'banker', cls: 'sm-tbl', anchor: 'table', x: 0.5, y: P ? 0.2 : 0.2, layout: 'row', gap: 0.58, scale: P ? 0.8 : 0.85, w: 0.6, cards: bc, outline: !s.banker.length,
    label: bShow && (s.holeUp || s.banker.length > 1) ? `<span class="sm-lab"><b class="sm-res">Banco</b>${tot(bShow)}</span>` : '<span class="sm-lab"><b class="sm-res">Banco</b></span>' });
  piles.push({ id: 'felt', cls: 'marker', anchor: 'table', x: 0.5, y: P ? 0.38 : 0.42, cards: [], label: `<span class="sm-felt">Sette e mezzo<small>La matta è il Re di Denari · il banco vince le parità · il reale paga doppio</small><small>Fiches finte, solo per gioco</small></span>` });
  const k = s.n, hy = k === 1 ? (P ? 0.66 : 0.66) : P ? 0.66 : 0.66;
  for (let p = 0; p < s.n; p++) {
    const x = 0.5 + (p - (k - 1) / 2) * (k === 1 ? 0 : P ? 0.28 : 0.23), mine = p === viewer;
    const cards = s.hands[p].map((c, i) => ({ id: c, up: mine || i > 0 || s.over }));
    const vis = s.hands[p].length ? value(mine || s.over ? s.hands[p] : s.hands[p].slice(1)) : null;
    const resTxt = s.over ? { win: 'Vinta', reale: 'Reale', lose: 'Persa', bust: 'Sballata' }[s.res[p]] : s.res[p] === 'bust' ? 'Sballata' : '';
    const label = s.out[p] ? '<span class="sm-lab"><b class="sm-res lose">Al verde</b></span>'
      : `<span class="sm-lab">${vis ? `${tot(vis)}${!mine && !s.over && s.hands[p].length ? '<small class="sm-bet">+ coperta</small>' : ''}` : ''}${s.bet[p] ? `<b class="sm-bet">puntata ${fmtChips(s.bet[p])}${s.over ? ` · ${s.pay[p] >= 0 ? '+' : '−'}${fmtChips(Math.abs(s.pay[p]))}` : ''}</b>` : ''}${resTxt ? `<b class="sm-res ${s.res[p]}">${resTxt}</b>` : ''}</span>`;
    piles.push({ id: `hand${p}`, cls: s.turn === p ? 'sm-act' : '', anchor: 'table', x, y: hy, layout: 'row', gap: 0.5, scale: k >= 3 ? (P ? 0.55 : 0.7) : P ? 0.78 : 0.9, w: k === 1 ? 0.8 : 0.92 / k, cards, label });
  }
  if (s.phase === 'bet' && s.turn >= 0) piles.push({ id: 'spot', cls: 'chips', anchor: 'table', x: 0.5, y: P ? 0.5 : 0.52, cards: [], label: s.bet[s.turn] ? chipStack(s.bet[s.turn], { cls: 'pot big', note: s.n > 1 ? `puntata di G${s.turn + 1}` : 'puntata' }) : '<i class="sm-spot">Punta</i>' });
  return { piles, hl: [], seats: s.bank.map((b, p) => ({ sub: `<b class="pk-st">${fmtChips(b)}</b>&nbsp;fiches finte` })), mine: `hand${viewer}` };
}
function status(s) {
  const parts = [`Mano ${s.hand + 1}`];
  if (s.phase === 'bet') parts.push(s.n > 1 ? `puntata di G${s.turn + 1}: ${fmtChips(s.bet[s.turn])} (min ${MIN_BET}, max ${MAX_BET})` : `puntata ${fmtChips(s.bet[0])} (min ${MIN_BET}, max ${MAX_BET})`);
  if (s.phase === 'play') parts.push(`il banco chiede carta sotto ${fmtVal(s.thr)}`);
  return parts.join(' · ');
}

const RULES = `
<p><b>Fiches finte, solo per gioco.</b> Si parte da 1.000 fiches finte a testa: non si comprano e non si convertono, servono solo a giocare. Il banco è la CPU.</p>
<h3>Lo scopo</h3><p>Si gioca con 40 carte italiane. Avvicinati a <b>sette e mezzo</b> senza superarlo (se ci riesci sei «sballato» e perdi la puntata). Le carte dall’Asso al 7 valgono il loro numero; <b>Fante, Cavallo e Re valgono mezzo punto</b>.</p>
<h3>La matta</h3><p>Il <b>Re di Denari</b> è la <b>matta</b>: vale quello che ti conviene (7, 6, 5, 4, 3, 2, 1 o mezzo), sempre il valore più alto che non ti fa sballare. Il sistema lo sceglie per te.</p>
<h3>Il giro</h3><p>Punti con le fiches (da 10 a 500). Ognuno riceve una carta <b>coperta</b>, che vede solo lui, e il banco una carta coperta. Poi, a turno, puoi chiedere <b>Carta</b> (scoperta) finché vuoi, oppure dire <b>Stai</b>. Con più giocatori sullo stesso dispositivo il telefono passa di mano: la tua prima carta non va fatta vedere.</p>
<h3>Il banco</h3><p>Dopo tutti i giocatori il banco scopre la sua carta e pesca finché ha meno di 5½ (la soglia è un’opzione). Se sballa, paga tutti i giocatori rimasti in gioco. Altrimenti paga chi ha un punteggio <b>più alto</b>: a pari punti vince il banco.</p>
<h3>Sette e mezzo reale</h3><p>Fare 7½ con le prime due carte (per esempio un 7 e una figura, o la matta e una figura) è il <b>sette e mezzo reale</b>: batte un normale 7½ e viene pagato <b>il doppio</b>. Se lo fa il banco, ogni giocatore che non ha il reale paga il doppio.</p>
<h3>La sessione</h3><p>Si gioca un numero di mani a scelta, oppure finché hai fiches. Chi resta senza fiches è «al verde» e salta le mani seguenti.</p>`;

export default {
  ...meta,
  desc: 'Arriva a sette e mezzo senza sballare contro il banco CPU: figure mezzo punto, il Re di Denari è la matta, il reale paga doppio. Fiches finte, solo per gioco.',
  players: [1, 4], decks: ['it40'],
  thumb: ['10d', '7s', '9c'],
  options: [
    { id: 'soglia', name: 'Il banco sta da', values: [{ v: 5, label: '5' }, { v: 5.5, label: '5½' }, { v: 6, label: '6' }], default: 5.5 },
  ],
  targets: [{ v: 10, label: '10 mani' }, { v: 20, label: '20 mani' }, { v: 0, label: 'Finché ho fiches' }],
  defaultTarget: 10,
  records: { banco: 'Banco massimo (finto)', vincita: 'Vincita in una mano' },
  undo: false, roundWord: 'Mano', noCpu: true,
  setup, legalMoves, apply, steps, ai, isOver, scores, view, status, nextDealer, matchOver, rules: RULES,
};
