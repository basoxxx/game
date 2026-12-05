// Carte Baso — Tressette rules, accusi, scoring and AI tests (headless).
//   node tools/carte-tressette-test.mjs        (QUICK=1 for a shorter soak)
import { makeDeck, suit } from '../src/carte/core/cards.js';
import { simulate, newMatch, legalFor, play, endRound } from '../src/carte/core/match.js';
import G, { power, thirds, trickWinner, accusi, legalCards, tally } from '../src/carte/games/tressette.js';

const QUICK = !!process.env.QUICK;
let ok = 0, fail = 0;
const t = (name, fn) => { try { fn(); ok++; } catch (e) { fail++; console.error(`✗ ${name}\n   ${e.stack || e.message}`); } };
const eq = (a, b, msg = '') => { const A = JSON.stringify(a), B = JSON.stringify(b); if (A !== B) throw new Error(`${msg} atteso ${B}, ottenuto ${A}`); };
const yes = (v, msg) => { if (!v) throw new Error(msg || 'atteso vero'); };
const blank = (o = {}) => ({ ...G.setup(1, { n: 2, accusi: true }), ...o });

t('forza e punti delle carte', () => {
  const order = [3, 2, 1, 10, 9, 8, 7, 6, 5, 4];
  for (let i = 1; i < order.length; i++) yes(power(`${order[i - 1]}d`) > power(`${order[i]}d`), `ordine ${order[i - 1]} > ${order[i]}`);
  eq(makeDeck('it40').reduce((a, c) => a + thirds(c), 0), 32, '32 terzi nel mazzo');
  eq(thirds('1c'), 3); eq(thirds('3c'), 1); eq(thirds('7c'), 0); eq(thirds('10c'), 1);
});
t('presa: solo il seme di mano', () => {
  eq(trickWinner([{ p: 0, c: '4d' }, { p: 1, c: '3c' }]), 0, 'il tre di un altro seme non prende');
  eq(trickWinner([{ p: 0, c: '1d' }, { p: 1, c: '2d' }]), 1, 'il due batte l’asso');
  eq(trickWinner([{ p: 0, c: '10d' }, { p: 1, c: '9d' }, { p: 2, c: '3b' }, { p: 3, c: '1d' }]), 3);
});
t('distribuzione', () => {
  const a = G.setup(5, { n: 2, dealer: 0 }); eq(a.hands.map((h) => h.length), [10, 10]); eq(a.stock.length, 20); eq(new Set([...a.hands.flat(), ...a.stock]).size, 40);
  const b = G.setup(5, { n: 4, dealer: 1 }); eq(b.hands.map((h) => h.length), [10, 10, 10, 10]); eq(b.stock.length, 0); eq(b.teams, [[0, 2], [1, 3]]); eq(b.turn, 2);
});
t('obbligo di rispondere: in due solo a mazzo finito', () => {
  const s = blank({ hands: [['4d', '5c'], ['3d', '7c', '1s']], trick: [{ p: 0, c: '6d' }], turn: 1, stock: ['2b'] });
  eq(legalCards(s, 1).length, 3, 'col mazzo ogni carta è lecita');
  eq(legalCards({ ...s, stock: [] }, 1), ['3d'], 'senza mazzo si risponde al seme');
  eq(legalCards({ ...s, stock: [], hands: [['4d'], ['7c', '1s']] }, 1).length, 2, 'senza il seme si scarta liberamente');
  const q = G.setup(3, { n: 4 }); let x = q; const c0 = G.legalMoves(x, x.turn).find((m) => m.card).card; x = G.apply(x, { card: c0 });
  const must = x.hands[x.turn].filter((c) => suit(c) === suit(c0));
  if (must.length) yes(G.legalMoves(x, x.turn).filter((m) => m.card).every((m) => suit(m.card) === suit(c0)), 'a quattro si risponde sempre al seme');
});
t('pescata: prima chi ha preso', () => {
  let s = blank({ hands: [['3d', '4s'], ['5d', '6s']], trick: [], turn: 0, stock: ['7b', '8b', '9b', '1b'], lead: 0, led: [true, true], acc: [null, null] });
  s = G.apply(s, { card: '3d' }); s = G.apply(s, { card: '5d' });
  eq(s.turn, 0); eq(s.hands[0].length, 2); eq(s.hands[1].length, 2); yes(s.hands[0].includes('1b') && s.hands[1].includes('9b'), 'il vincitore pesca per primo');
  eq(s.stock, ['7b', '8b']);
});
t('punti in terzi, frazioni scartate e ultima presa', () => {
  // side 0 wins cards worth 7 thirds + last trick (3): 10 thirds -> 3 points; side 1: 25 thirds -> 8 points
  const s = blank({ won: [['3d', '2d', '10d', '9d', '8d', '3c', '2c', '5s'], []], lastWin: 0, acc: [null, null] });
  s.won[1] = makeDeck('it40').filter((c) => !s.won[0].includes(c));
  const T = tally(s);
  eq(T.cards, [7, 25], 'terzi'); eq(T.th, [10, 25]); eq(T.pts, [3, 8], 'punti senza frazioni');
  const sc = G.scores(s); eq(sc.points, [3, 8]); eq(sc.points[0] + sc.points[1] + 0 <= 12, true);
  // a full-deck round: every hand adds up to 35 thirds
  let x = G.setup(9, { n: 2 }); while (!G.isOver(x)) x = G.apply(x, G.legalMoves(x, x.turn).find((m) => m.card));
  eq(tally(x).th.reduce((a, b) => a + b, 0), 35, '32 terzi + 3 dell’ultima presa');
});
t('accusi: riconoscimento', () => {
  eq(accusi(['1d', '2d', '3d', '4c']).map((a) => a.id), ['napoli-d']);
  eq(accusi(['3d', '3c', '3s', '4c']).map((a) => [a.id, a.pts]), [['tris-3', 3]]);
  eq(accusi(['3d', '3c', '3s', '3b']).map((a) => [a.id, a.pts]), [['quaterna-3', 4]]);
  eq(accusi(['2d', '2c', '1s', '1b', '4d']), [], 'due più due non è un accuso');
  eq(accusi(['1d', '2d', '3d', '1c', '1s']).map((a) => a.id).sort(), ['napoli-d', 'tris-1'].sort());
});
t('accusi: una volta sola, solo a chi apre, punti e carte mostrate', () => {
  let s = blank({ hands: [['1d', '2d', '3d', '4c', '5c'], ['6c', '7c', '8c', '9c', '10c']], stock: [], turn: 0, trick: [] });
  const ms = G.legalMoves(s, 0); yes(ms.some((m) => m.acc === 'napoli-d'), 'accuso offerto'); yes(!G.legalMoves(s, 1).length);
  s = G.apply(s, { acc: 'napoli-d' });
  eq(s.turn, 0, 'dopo l’accuso si gioca ancora'); eq(s.acc[0].pts, 3); eq(s.shown[0].length, 3);
  yes(!G.legalMoves(s, 0).some((m) => m.acc), 'una sola volta');
  const v = G.view(s, 1, {}); eq(v.piles.find((p) => p.id === 'hand0').cards.filter((c) => c.up).length, 3, 'l’avversario vede le carte accusate');
  eq(v.seats[0].sub.includes('Napoletana'), true);
  // the 3 points are added at the end of the hand
  let x = G.apply(s, { card: '4c' }); yes(!G.legalMoves(x, 1).some((m) => m.acc), 'chi risponde non accusa');
  const sc = G.scores({ ...x, won: [[], []], lastWin: -1 }); eq(sc.points, [3, 0]);
  // without the option nothing is offered
  yes(!G.legalMoves(blank({ accusi: false, hands: [['1d', '2d', '3d'], ['4d']], turn: 0, stock: [] }), 0).some((m) => m.acc));
});
t('mano a quattro: la coppia somma i punti', () => {
  let s = G.setup(11, { n: 4 }); while (!G.isOver(s)) s = G.apply(s, G.legalMoves(s, s.turn).find((m) => m.card));
  const T = tally(s); eq(T.th.length, 2); eq(T.th[0] + T.th[1], 35);
  eq(s.won.flat().length, 40);
});

// ---- soak: every level pairing, both variants, with and without accusi
const LV = ['facile', 'normale', 'difficile'];
t('partite IA contro IA senza mosse illegali', () => {
  const N = QUICK ? 6 : 30; let rounds = 0, tot = 0;
  for (const [variant, n] of [['due', 2], ['coppie', 4]]) for (let i = 0; i < N; i++) {
    const levels = Array.from({ length: n }, (_, p) => LV[(i + p + (i % 3)) % 3]);
    const target = i % 4 === 0 ? 31 : 21;
    const { M } = simulate(G, { variant, n, seed: 400 + i, target, options: { accusi: i % 3 !== 0 }, seats: levels.map((l) => ({ kind: 'cpu', level: l })) }, levels);
    yes(M.over, `${variant} ${i}: partita non finita`); yes(Math.max(...M.totals) >= target);
    rounds += M.rounds.length; tot++;
    eq(JSON.parse(JSON.stringify(M.state)), M.state);
  }
  console.log(`  tressette: ${tot} partite, ${rounds} mani`);
});
t('partita completa dal controller con salvataggio JSON a metà', () => {
  const cfg = { variant: 'due', n: 2, seed: 77, target: 21, seats: [{ kind: 'human' }, { kind: 'cpu', level: 'normale' }] };
  const M = newMatch(G, cfg);
  const M2 = JSON.parse(JSON.stringify(M)); eq(M2.state, M.state);
  yes(legalFor(G, M).length > 0);
  play(G, M, legalFor(G, M).find((m) => m.card)); // a legal move goes through
});

// ---- AI strength: the levels are ordered
function duel(a, b, N, variant = 'due', n = 2) {
  let wa = 0, wb = 0, pa = 0, pb = 0;
  for (let i = 0; i < N; i++) {
    const swap = i % 2, lv = Array.from({ length: n }, (_, p) => ((p % 2 === 0) !== !!swap ? a : b));
    const { M } = simulate(G, { variant, n, seed: 9000 + i, target: 21, options: { accusi: false } }, lv);
    const wA = (M.winner % 2 === 0) !== !!swap; if (M.winner === 'draw') continue;
    if (wA) wa++; else wb++;
    pa += M.totals[swap ? 1 : 0]; pb += M.totals[swap ? 0 : 1];
  }
  return [wa, wb, pa, pb];
}
t('Normale batte Facile', () => { const [a, b, pa, pb] = duel('normale', 'facile', QUICK ? 40 : 120); console.log(`  tressette normale-facile ${a}-${b} (punti ${pa}-${pb})`); yes(a > b * 1.3, `${a}-${b}`); });
t('Difficile batte Normale', () => { const [a, b, pa, pb] = duel('difficile', 'normale', QUICK ? 24 : 60); console.log(`  tressette difficile-normale ${a}-${b} (punti ${pa}-${pb})`); yes(a >= b, `${a}-${b}`); });
t('a coppie: Normale batte Facile', () => { const [a, b] = duel('normale', 'facile', QUICK ? 30 : 80, 'coppie', 4); console.log(`  tressette coppie normale-facile ${a}-${b}`); yes(a > b, `${a}-${b}`); });

console.log(`${ok} ok, ${fail} falliti`);
process.exit(fail ? 1 : 0);
