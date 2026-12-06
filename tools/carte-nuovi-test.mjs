// Carte Baso — rule tests and soak for Sette e mezzo, Rubamazzo and Briscola a tre (headless).
//   node tools/carte-nuovi-test.mjs        (QUICK=1 for a shorter soak)
import { makeDeck, rank } from '../src/carte/core/cards.js';
import { simulate } from '../src/carte/core/match.js';
import SM, { value, isReale } from '../src/carte/games/settemezzo.js';
import RM from '../src/carte/games/rubamazzo.js';
import BR from '../src/carte/games/briscola.js';
import CU from '../src/carte/games/cucu.js';

const QUICK = !!process.env.QUICK;
let ok = 0, fail = 0;
const t = (name, fn) => { try { fn(); ok++; } catch (e) { fail++; console.error(`✗ ${name}\n   ${e.stack || e.message}`); } };
const eq = (a, b, msg = '') => { const A = JSON.stringify(a), B = JSON.stringify(b); if (A !== B) throw new Error(`${msg} atteso ${B}, ottenuto ${A}`); };
const yes = (v, msg) => { if (!v) throw new Error(msg || 'atteso vero'); };
const LV = ['facile', 'normale', 'difficile'];
const soak = (g, cfgs, N) => {
  let rounds = 0, matches = 0;
  for (const cfg of cfgs) for (let i = 0; i < N; i++) {
    const levels = Array.from({ length: cfg.n }, (_, p) => LV[(i + p) % 3]);
    const { M } = simulate(g, { ...cfg, seed: 31 * i + cfg.n, seats: levels.map((l) => ({ kind: 'cpu', level: l })) }, levels);
    yes(M.over, `${g.id} ${JSON.stringify(cfg)} ${i}: partita non finita`);
    eq(JSON.parse(JSON.stringify(M.state)), M.state); rounds += M.rounds.length; matches++;
  }
  console.log(`  ${g.id}: ${matches} partite, ${rounds} mani`);
};

// ---------------------------------------------------------------- Sette e mezzo
t('sette e mezzo: valore delle carte', () => {
  eq(value(['7s']).total, 7); eq(value(['10s']).total, 0.5); eq(value(['9c', '8b']).total, 1);
  eq(value(['7s', '10s']).total, 7.5); eq(value(['7s', '6c']).bust, true); eq(value(['5s', '3c']).total, 8);
});
t('sette e mezzo: la matta (Re di Denari)', () => {
  eq(value(['10d']).total, 7, 'da sola vale 7');
  eq(value(['10d', '3c']).total, 7, 'con un 3 vale 4: totale 7');
  eq(value(['10d', '7s']).total, 7.5, 'con un 7 vale mezzo: sette e mezzo'); eq(value(['10d', '7s']).matta, 0.5);
  eq(value(['10d', '6s', '1c']).total, 7.5, 'con 6 e 1 vale mezzo'); eq(value(['10d', '7s', '2c']).bust, true, 'non si può evitare di sballare');
  yes(isReale(['10d', '10s']), 'matta e figura: reale'); yes(isReale(['7s', '9c'])); yes(!isReale(['7s', '9c', '10s'])); yes(!isReale(['7s', '6c']));
  yes(!value(['10s']).matta, 'il Re di spade è una figura');
});
// a stacked deck: pop() takes from the END. Banker covered card first.
function stacked(cards, o = {}) {
  const s = SM.setup(1, { n: o.n || 1, soglia: o.soglia, totals: o.totals });
  s.deck = s.deck.filter((c) => !cards.includes(c)).concat(cards.slice().reverse());
  return s;
}
const mv = (s, a) => s.turn >= 0 && SM.legalMoves(s, s.turn).find((m) => m.a === a);
const bet = (s, v = 10) => { for (let p = 0; p < s.n; p++) { s = SM.apply(s, { a: 'chip', v }); s = SM.apply(s, { a: 'ok' }); } return s; };
t('sette e mezzo: puntata, pareggio al banco e pagamenti', () => {
  // player 7, banker 7: the banker wins ties
  let s = bet(stacked(['7s', '7d'])); eq(s.phase, 'play'); eq(s.bank[0], 990);
  s = SM.apply(s, { a: 'stand' }); eq(s.over, true); eq(s.res[0], 'lose'); eq(s.bank[0], 990, 'la puntata è persa'); eq(s.banker.length, 1, 'il banco ha 7: sta');
  // banker 4 draws the Asso (5) and a Re (5½) and stops: the player's 6 wins
  s = bet(stacked(['6s', '4d', '1c', '10s'])); s = SM.apply(s, { a: 'stand' });
  eq(s.banker, ['4d', '1c', '10s'], 'il banco pesca sotto il 5½'); eq(s.res[0], 'win'); eq(s.bank[0], 1010);
  // the threshold is an option: with 6 the banker draws on 5½
  s = bet(stacked(['6s', '4d', '1c', '10s', '2c'], { soglia: 6 })); s = SM.apply(s, { a: 'stand' }); eq(s.banker, ['4d', '1c', '10s', '2c']);
});
t('sette e mezzo: il banco sballa e paga', () => {
  let s = bet(stacked(['6s', '4d', '1c', '7s'])); s = SM.apply(s, { a: 'stand' });
  eq(s.banker, ['4d', '1c', '7s']); eq(s.res[0], 'win'); eq(s.bank[0], 1010);
  s = bet(stacked(['7s', '5d', '10c'])); s = SM.apply(s, { a: 'stand' }); eq(s.banker, ['5d', '10c']); eq(s.res[0], 'win');
});
t('sette e mezzo: sballo, reale e matta del giocatore', () => {
  let s = bet(stacked(['6s', '4d', '5c'])); s = SM.apply(s, { a: 'hit' });
  eq(s.hands[0], ['6s', '5c']); eq(s.res[0], 'bust'); eq(s.bank[0], 990); eq(s.over, true); eq(s.banker.length, 1, 'tutti sballati: il banco non pesca');
  s = bet(stacked(['7s', '4d', '10c', '2d'])); s = SM.apply(s, { a: 'hit' });
  yes(isReale(s.hands[0])); eq(s.done[0], true, '7½: si ferma da solo'); eq(s.over, true);
  eq(s.res[0], 'reale'); eq(s.bank[0], 1020, 'il reale paga doppio');
  s = bet(stacked(['10d', '4d', '3c'])); s = SM.apply(s, { a: 'hit' });
  eq(value(s.hands[0]).total, 7, 'la matta si adatta: 3 + 4');
});
t('sette e mezzo: più giocatori in fila, fiches finte e al verde', () => {
  let s = stacked(['7s', '6s', '4d', '1c'], { n: 2 });
  eq(s.turn, 0); s = bet(s); eq(s.phase, 'play'); eq(s.turn, 0);
  s = SM.apply(s, { a: 'stand' }); eq(s.turn, 1, 'tocca al secondo'); s = SM.apply(s, { a: 'stand' }); yes(s.over);
  eq(SM.scores(s).points.length, 2);
  const broke = SM.setup(3, { n: 2, totals: [-995, 0] }); eq(broke.out, [true, false]); eq(broke.turn, 1, 'chi è al verde salta');
  eq(SM.matchOver([-996], { target: 0 }, [1]), 1, 'sessione finita senza fiches');
  eq(SM.matchOver([10], { target: 3 }, [1, 2]), -1); eq(SM.matchOver([10], { target: 3 }, [1, 2, 3]), 0);
  // the first card of a player is hidden from the others
  const v = SM.view(bet(stacked(['7s', '6s', '4d', '1c'], { n: 2 })), 1, {});
  eq(v.piles.find((p) => p.id === 'hand0').cards.map((c) => c.up), [false], 'la carta coperta di G1 non si vede da G2');
  eq(v.piles.find((p) => p.id === 'hand1').cards.map((c) => c.up), [true]);
});
t('sette e mezzo: soak IA contro IA', () => {
  for (const o of [{ n: 1 }, { n: 3 }]) {
    const N = QUICK ? 10 : 40;
    soak(SM, [{ ...o, target: 20, options: { soglia: 5.5 } }, { ...o, target: 40, options: { soglia: 6 } }], N);
  }
  // money is conserved on every hand: sum of bank changes equals the sum of the net results
  for (let i = 0; i < 40; i++) {
    let s = SM.setup(i, { n: 3 }); const b0 = s.bank.slice();
    while (!SM.isOver(s)) s = SM.apply(s, SM.ai(s, s.turn, 'normale'));
    eq(s.bank.map((b, p) => b - b0[p]), SM.scores(s).points, 'il banco = punti');
  }
});

// ---------------------------------------------------------------- Rubamazzo
t('rubamazzo: distribuzione', () => {
  for (const n of [2, 3, 4]) { const s = RM.setup(5, { n }); eq(s.table.length, 4); eq(s.hands.map((h) => h.length), Array(n).fill(3)); eq(s.deck.length, 40 - 4 - 3 * n); }
});
const rm = (o) => ({ ...RM.setup(1, { n: 2 }), ...o });
t('rubamazzo: prendere, rubare e posare (con obbligo)', () => {
  let s = rm({ table: ['5c', '9d'], hands: [['5d', '7s', '1b'], ['2c', '3c', '4c']], piles: [[], ['6d', '6c', '8s']], turn: 0, deck: [] });
  // 5d can take 5c; the other cards can only be laid down but taking is compulsory: only 5d may move
  eq(RM.legalMoves(s, 0).map((m) => [m.card, m.take ?? null]), [['5d', '5c']]);
  s = rm({ ...s, hands: [['8d', '7s', '1b'], ['2c']], piles: [[], ['6d', '6c', '8s']] }); // 8d equals the top of the opponent's pile
  eq(RM.legalMoves(s, 0).filter((m) => m.steal != null).length, 1); const x = RM.apply(s, RM.legalMoves(s, 0)[0]);
  eq(x.piles[0], ['6d', '6c', '8s', '8d'], 'il mazzetto rubato più la carta in cima'); eq(x.piles[1], []); eq(x.say.text, 'Rubamazzo!');
  // nothing to take: lay down
  s = rm({ table: ['5c'], hands: [['7s', '1b'], ['2c']], piles: [[], []], turn: 0, deck: [] });
  eq(RM.legalMoves(s, 0).map((m) => m.card), ['7s', '1b']); const y = RM.apply(s, { card: '7s' }); eq(y.table, ['5c', '7s']);
  // the same rank stays with the one who played it: a steal and a take on the same card give a choice
  s = rm({ table: ['8c'], hands: [['8d', '1b'], ['2c']], piles: [[], ['3d', '8s']], turn: 0, deck: [] });
  eq(RM.legalMoves(s, 0).length, 2);
});
t('rubamazzo: fine mano, carte rimaste e vincitore', () => {
  let s = rm({ table: ['5c', '9d'], hands: [['5d'], ['4s']], piles: [[], []], turn: 0, deck: [], lastTaker: -1 });
  s = RM.apply(s, { card: '5d', take: '5c' }); eq(s.lastTaker, 0); s = RM.apply(s, { card: '4s' }); eq(s.over, true);
  eq(s.piles[0].sort(), ['5c', '5d', '9d', '4s'].sort(), 'il resto del tavolo va a chi ha preso per ultimo'); eq(s.table, []);
  eq(RM.scores(s).points, [1, 0]);
  eq(RM.scores(rm({ piles: [['1d', '2d'], ['3d', '4d']] })).points, [0, 0], 'parità');
  let x = RM.setup(13, { n: 3 }); let k = 0; while (!RM.isOver(x) && k++ < 200) x = RM.apply(x, RM.ai(x, x.turn, 'difficile', () => 0.5));
  eq(x.piles.flat().length + x.table.length, 40, 'nessuna carta si perde');
});
t('rubamazzo: soak IA contro IA e livelli', () => {
  const N = QUICK ? 40 : 150;
  soak(RM, [2, 3, 4].map((n) => ({ n, target: 2 })), N);
  let a = 0, b = 0;
  for (let i = 0; i < (QUICK ? 120 : 400); i++) {
    const sw = i % 2, lv = sw ? ['facile', 'difficile'] : ['difficile', 'facile'];
    const { M } = simulate(RM, { n: 2, seed: 777 + i, target: 1, seats: lv.map((l) => ({ kind: 'cpu', level: l })) }, lv);
    if (M.winner === 'draw') continue; if ((M.winner === 0) !== !!sw) a++; else b++;
  }
  console.log(`  rubamazzo difficile-facile ${a}-${b}`); yes(a > b, `${a}-${b}`);
});

// ---------------------------------------------------------------- Briscola a tre
t('briscola a tre: 39 carte, 13 prese a testa', () => {
  const s = BR.setup(3, { n: 3, variant: 'tre' });
  eq(s.n, 3); eq(s.teams, [[0], [1], [2]]); eq(s.hands.map((h) => h.length), [3, 3, 3]); eq(s.deck.length, 39 - 9);
  yes(![...s.hands.flat(), ...s.deck].includes('2c'), 'il due di Coppe è fuori'); eq(s.deck[0], s.trump);
  let x = s; while (!BR.isOver(x)) x = BR.apply(x, BR.legalMoves(x, x.turn)[0]);
  eq(x.won.flat().length, 39); eq(x.tricks, 13);
  const sc = BR.scores(x); eq(sc.rows[0].values.reduce((a, b) => a + b, 0), 120, 'tutti i 120 punti');
  eq(sc.points.reduce((a, b) => a + b, 0) <= 1, true, 'un solo vincitore (o nessuno)');
  const tie = BR.scores({ ...x, won: [['1d', '3d', '10d', '9d', '8d', '1c'], ['1s', '3s', '10s', '9s', '8s', '1b'], []] }); eq(tie.points, [0, 0, 0], 'i primi a pari punti: patta');
});
t('briscola a tre: IA contro IA, anche a 2 e 4 invariata', () => {
  soak(BR, [{ variant: 'tre', n: 3, target: 2 }, { variant: 'due', n: 2, target: 2 }, { variant: 'coppie', n: 4, target: 2, options: { segnali: true } }], QUICK ? 10 : 40);
});

// ---------------------------------------------------------------- Cucù
// a hand-made deal: hands = one card each (player 0 plays first when the dealer is the last seat)
function cucu(hands, o = {}) { const s = CU.setup(1, { n: hands.length, dealer: hands.length - 1, target: 3 }); s.hands = hands.map((c) => [c]); s.deck = o.deck || ['4d', '5d', '6d']; return s; }
t('cucù: scambio, Re che rifiuta, mazziere col mazzo', () => {
  let s = cucu(['3c', '9s', '5d']);
  eq(CU.legalMoves(s, 0).map((m) => m.a), ['keep', 'swap']); eq(CU.legalMoves(s, 1), [], 'non è il suo turno');
  s = CU.apply(s, { a: 'swap' }); eq(s.hands.map((h) => h[0]), ['9s', '3c', '5d'], 'scambio col vicino di sinistra'); eq(s.turn, 1);
  s = cucu(['3c', '10s', '5d']); s = CU.apply(s, { a: 'swap' });
  eq(s.hands.map((h) => h[0]), ['3c', '10s', '5d'], 'il Re rifiuta'); eq(s.rev, [false, true, false]); eq(s.say.text, 'Cucù!');
  s = CU.apply(s, { a: 'keep' }); eq(CU.legalMoves(s, 2).map((m) => m.a), ['keep', 'draw'], 'il mazziere pesca');
  const d = CU.apply(s, { a: 'draw' }); eq(d.hands[2][0], '6d'); eq(d.disc, ['5d']); yes(d.over);
  const k = CU.apply(cucu(['3c', '9s', '2d'], { deck: ['3d', '10c'] }), { a: 'keep' }); const kd = CU.apply(CU.apply(k, { a: 'keep' }), { a: 'draw' });
  eq(kd.hands[2][0], '2d', 'un Re dal mazzo non vale'); eq(kd.disc, ['10c']);
});
t('cucù: perde la carta più bassa, i pari perdono insieme, le vite', () => {
  let s = cucu(['3c', '9s', '5d']); for (let k = 0; k < 3; k++) s = CU.apply(s, { a: 'keep' });
  yes(CU.isOver(s)); eq(s.losers, [0]); eq(s.lives, [2, 3, 3]); eq(CU.scores(s).points, [-1, 0, 0]);
  s = cucu(['3c', '3s', '5d']); for (let k = 0; k < 3; k++) s = CU.apply(s, { a: 'keep' }); eq(s.losers, [0, 1], 'asso < ... pari');
  s = cucu(['1c', '10s', '1d']); for (let k = 0; k < 3; k++) s = CU.apply(s, { a: 'keep' }); eq(s.losers, [0, 2], 'due Assi insieme');
  eq(CU.matchOver([-2, 0, -1], { target: 3 }), -1); eq(CU.matchOver([-3, -1, 0], { target: 3 }), 2); eq(CU.matchOver([-3, 0, 0], { target: 3 }), 'draw');
  eq(CU.setup(5, { n: 3, target: 3, totals: [-2, 0, -3] }).lives, [1, 3, 0], 'le vite vengono dai totali');
});
t('cucù: IA legale, tiene il Re e non scambia con un Re scoperto', () => {
  let s = cucu(['10c', '4s', '5d']); eq(CU.ai(s, 0, 'normale', Math.random).a, 'keep');
  s = cucu(['1c', '10s', '5d']); s.rev[1] = true; eq(CU.ai(s, 0, 'difficile', Math.random).a, 'keep', 'Re scoperto alla sinistra');
  s = cucu(['1c', '4s', '5d']); eq(CU.ai(s, 0, 'normale', Math.random).a, 'swap', 'un Asso va cambiato');
});
t('cucù: soak IA contro IA a 2-6 giocatori', () => { soak(CU, [2, 3, 4, 5, 6].map((n) => ({ n, target: 3 })), QUICK ? 15 : 60); });
t('cucù: nessuna carta nascosta nella vista di un altro', () => {
  const s = CU.setup(9, { n: 4, target: 3 });
  const v = CU.view(s, 0, {}), up = v.piles.filter((p) => p.id.startsWith('hand')).flatMap((p) => p.cards.filter((c) => c.up).map((c) => c.id));
  eq(up, [s.hands[0][0]], 'solo la mia carta è scoperta');
});

console.log(`${ok} ok, ${fail} falliti`);
process.exit(fail ? 1 : 0);
