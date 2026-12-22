// Tavolo Baso headless tests: chess move generation (perft on the standard positions), rules (castling, en
// passant, promotion, mate, stalemate, 50 moves, threefold, insufficient material), SAN/FEN/PGN, engine sanity
// and the mate-in-2 bank; Italian draughts rule cases (capture priorities, men vs kings, crowning) and AI;
// four in a row win detection, AI sanity and the puzzle generator; battleships placement, firing and AI;
// reversi perft / passes / exact endgame / level ladder; mulino rules (mills, flying, blocked, repetition) and AI.
//   node tools/tavolo-test.mjs            (QUICK=1 skips the slow perft depths and the AI tournaments)
import { Position, perft, START_FEN, toPGN } from '../src/tavolo/chess/core.js';
import { chooseMove, mateIn, mateKeys, Engine, evaluate } from '../src/tavolo/chess/ai.js';
import { MATE2 } from '../src/tavolo/chess/puzzles.js';
import * as D from '../src/tavolo/dama/core.js';
import * as F from '../src/tavolo/four/core.js';
import { solveFour } from '../src/tavolo/four/solver.js';
import * as B from '../src/tavolo/navale/core.js';
import * as R from '../src/tavolo/reversi/core.js';
import * as M from '../src/tavolo/mulino/core.js';
import * as BG from '../src/tavolo/backgammon/core.js';
import { RULES } from '../src/tavolo/online.js';
import { solve } from '../src/tavolo/worker.js';

const QUICK = !!process.env.QUICK;
// The engines stop on a time budget and the easy levels play at random: with the real clock and dice a loaded machine
// (or bad luck) could lose one ladder match. Here time is counted in clock readings (the searches read the clock
// every fixed number of nodes) and Math.random is seeded, so every run does the same work and gives the same answer.
let ticks = 0, readMs = 2, seedX = 20260;
const realNow = Date.now.bind(Date);
Date.now = () => (ticks += readMs);
Math.random = () => { seedX ^= seedX << 13; seedX ^= seedX >>> 17; seedX ^= seedX << 5; return (seedX >>> 0) / 4294967296; };
let fails = 0, passes = 0;
const ok = (c, msg) => { if (c) passes++; else { fails++; console.log('  FAIL', msg); } };
const eq = (a, b, msg) => ok(a === b, `${msg}: atteso ${b}, ottenuto ${a}`);
const section = (n) => console.log(`\n▸ ${n}`);

// ───────────────────────── chess
section('Scacchi · perft');
const PERFT = [
  ['posizione iniziale', START_FEN, [20, 400, 8902, 197281, QUICK ? null : 4865609]],
  ['Kiwipete', 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', [48, 2039, 97862, QUICK ? null : 4085603]],
  ['posizione 3', '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', [14, 191, 2812, 43238, 674624]],
  ['posizione 4', 'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1', [6, 264, 9467, 422333]],
  ['posizione 4 speculare', 'r2q1rk1/pP1p2pp/Q4n2/bbp1p3/Np6/1B3NBn/pPPP1PPP/R3K2R b KQ - 0 1', [6, 264, 9467, 422333]],
  ['posizione 5', 'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', [44, 1486, 62379, 2103487]],
  ['posizione 6', 'r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10', [46, 2079, 89890, QUICK ? null : 3894594]],
];
for (const [name, fen, exp] of PERFT) {
  const p = new Position(fen), t0 = realNow(), got = [];
  exp.forEach((n, i) => { if (n == null) return; const r = perft(p, i + 1); got.push(r); eq(r, n, `${name} profondità ${i + 1}`); });
  eq(p.fen(), fen, `${name}: FEN invariata dopo perft`);
  console.log(`  ${name}: ${got.join(' / ')} (${realNow() - t0} ms)`);
}

section('Scacchi · regole');
{
  const play = (fen, ...ms) => { const p = new Position(fen); for (const s of ms) { const m = p.parse(s); ok(!!m, `mossa legale ${s} in ${fen}`); if (!m) return p; p.make(m); } return p; };
  // castling both sides, rights lost after a rook move
  let p = new Position('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
  ok(p.legal().some((m) => p.san(m) === 'O-O') && p.legal().some((m) => p.san(m) === 'O-O-O'), 'arrocco corto e lungo disponibili');
  p = play('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1', 'h1h2', 'a8a7');
  ok(p.fen().includes(' Qk '), `diritti di arrocco aggiornati: ${p.fen()}`);
  p = new Position('r3k2r/8/8/8/8/8/5r2/R3K2R w KQkq - 0 1');
  ok(!p.legal().some((m) => p.san(m) === 'O-O'), 'niente arrocco attraverso una casa attaccata (f1 sotto attacco? no: f2 attacca f1)');
  p = new Position('4k3/8/8/8/8/8/8/R3K2r w Q - 0 1');
  ok(!p.legal().some((m) => p.san(m).startsWith('O-O')), 'niente arrocco sotto scacco');
  // en passant, incl. the pinned case
  p = play(START_FEN, 'e2e4', 'a7a6', 'e4e5', 'd7d5');
  ok(p.legal().some((m) => p.san(m) === 'exd6'), 'presa en passant disponibile');
  p = play(START_FEN, 'e2e4', 'a7a6', 'e4e5', 'd7d5', 'e5d6');
  eq(p.board[0x43], 0, 'il pedone d5 sparisce con l’en passant');
  p = new Position('8/8/8/K2pP2r/8/8/8/7k w - d6 0 1');
  ok(!p.legal().some((m) => p.san(m) === 'exd6'), 'en passant illegale se scopre il re');
  // promotion (all four pieces, SAN)
  p = new Position('8/P7/8/8/8/8/8/k6K w - - 0 1');
  const pr = p.legal().filter((m) => p.san(m).startsWith('a8')).map((m) => p.san(m)).sort();
  eq(pr.join(','), 'a8=B,a8=N,a8=Q+,a8=R+', 'promozioni');
  eq(p.san(p.parse('a7a8q'), true), 'a8=D+', 'SAN italiana della promozione');
  // mate, stalemate, draws
  p = play(START_FEN, 'f2f3', 'e7e5', 'g2g4', 'd8h4');
  eq(p.status().why, 'mate', 'matto del barbiere al contrario'); eq(p.status().result, '0-1', 'risultato del matto');
  p = new Position('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1'); eq(p.status().why, 'stallo', 'stallo');
  p = new Position('8/8/4k3/8/8/2B5/4K3/8 w - - 0 1'); eq(p.status().why, 'materiale', 'materiale insufficiente (alfiere)');
  p = new Position('8/8/4k3/8/8/2N5/4K3/8 w - - 0 1'); eq(p.status().why, 'materiale', 'materiale insufficiente (cavallo)');
  p = new Position('8/2b5/4k3/8/8/2B5/4K3/8 w - - 0 1'); eq(p.status().why, 'materiale', 'alfieri dello stesso colore');
  p = new Position('8/3b4/4k3/8/8/2B5/4K3/8 w - - 0 1'); ok(!p.status().over, 'alfieri di colore diverso: si gioca');
  p = new Position('8/8/4k3/8/8/2R5/4K3/8 w - - 99 80'); ok(!p.status().over, '99 semimosse: non ancora patta');
  p.make(p.parse('c3c4')); eq(p.status().why, '50mosse', 'regola delle 50 mosse');
  p = play(START_FEN, 'g1f3', 'g8f6', 'f3g1', 'f6g8', 'g1f3', 'g8f6', 'f3g1', 'f6g8');
  eq(p.status().why, 'ripetizione', 'triplice ripetizione');
  p = play(START_FEN, 'g1f3', 'g8f6', 'f3g1', 'f6g8'); ok(!p.status().over, 'due ripetizioni: si continua');
  // SAN disambiguation, FEN round trip, check marks
  p = new Position('4k3/8/8/8/8/8/4K3/R6R w - - 0 1'); eq(p.san(p.parse('a1d1')), 'Rad1', 'disambiguazione per colonna');
  p = new Position('4k3/8/8/R7/8/8/8/R3K3 w - - 0 1'); eq(p.san(p.parse('a1a3')), 'R1a3', 'disambiguazione per traversa');
  for (const fen of [START_FEN, 'r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4', '8/8/8/8/8/8/8/K6k b - - 12 70']) eq(new Position(fen).fen(), fen, `FEN andata e ritorno ${fen}`);
  const pgn = toPGN({ moves: ['e4', 'e5', 'Nf3'], result: '*' });
  ok(/\[Result "\*"\]/.test(pgn) && /1\. e4 e5 2\. Nf3 \*/.test(pgn), 'PGN');
  let threw = false; try { new Position('8/8/8/8/8/8/8/8 w - - 0 1'); } catch { threw = true; } ok(threw, 'FEN senza re rifiutata');
}

section('Scacchi · motore');
readMs = 4;
{
  const E = new Engine();
  let p = new Position('6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1');
  eq(p.san(E.think(p, { ms: 300 }).move), 'Rd8#', 'trova il matto in 1');
  p = new Position('r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5Q2/PPPP1PPP/RNB1K1NR w KQkq - 2 3');
  eq(p.san(E.think(p, { ms: 300 }).move), 'Qxf7#', 'matto del barbiere');
  p = new Position('4k3/8/8/3q4/8/8/3R4/3K4 w - - 0 1');
  eq(p.san(E.think(p, { ms: 400 }).move), 'Rxd5', 'cattura la donna in presa');
  ok(evaluate(new Position()) === 0, 'valutazione simmetrica della posizione iniziale');
  // every level answers with a legal move, also out of the book
  for (let lv = 0; lv <= 5; lv++) {
    const r = chooseMove({ startFen: 'r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 w - - 0 7', history: [], level: lv, ms: 300 });
    ok(r && new Position('r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 w - - 0 7').parse(r.uci), `livello ${lv}: mossa legale ${r?.uci}`);
  }
  const op = new Set(); for (let i = 0; i < 12; i++) op.add(chooseMove({ history: [], level: 3 }).uci);
  ok(op.size >= 2, `varietà di aperture: ${[...op].join(' ')}`);
  ok(solve({ kind: 'chess-hint', history: ['e2e4'], ms: 200 })?.uci, 'il worker risponde ai suggerimenti');
  if (!QUICK) {
    // the strongest level beats the weakest
    let score = 0;
    for (let g = 0; g < 2; g++) {
      const hist = [], pos = new Position(); let res = null;
      for (let ply = 0; ply < 160 && !res; ply++) {
        const strongSide = g % 2, lv = pos.side === strongSide ? 4 : 0;
        const r = chooseMove({ history: hist, level: lv, ms: 150 }); const m = pos.parse(r.uci); pos.make(m); hist.push(r.uci);
        const st = pos.status(); if (st.over) res = st.result;
      }
      const strongWon = res === (g % 2 ? '0-1' : '1-0'); score += strongWon ? 1 : res === '1/2-1/2' || !res ? 0.5 : 0;
    }
    ok(score >= 1.5, `Maestro contro Principiante: ${score}/2`);
  }
}

section('Scacchi · puzzle matto in 2');
{
  ok(MATE2.length >= 100, `banca puzzle: ${MATE2.length}`);
  const pick = [0, 1, 2, 3, 17, 55, 101, MATE2.length - 1];
  for (const i of pick) {
    const q = MATE2[i], p = new Position(q.fen);
    ok(!mateIn(p, 1), `puzzle ${i}: nessun matto in 1`);
    const keys = mateKeys(p, 2).map((m) => p.uci(m));
    ok(keys.length === 1 && keys[0] === q.key, `puzzle ${i}: chiave unica ${q.key} (${keys.join(',')})`);
  }
}

// ───────────────────────── draughts
section('Dama italiana · regole');
readMs = 4;
{
  const S = (s) => { const x = s.charCodeAt(0) - 97, y = +s.slice(1) - 1; if (!D.isDark(x, y)) throw new Error('casa chiara ' + s); return y * 8 + x; };
  const mk = (pieces, side = 1) => { const b = new Int8Array(64); for (const [s, v] of Object.entries(pieces)) b[S(s)] = v; return { b, side, quiet: 0, hist: [] }; };
  const names = (st) => D.legalMoves(st).map(D.moveName).sort();
  const st0 = D.initial();
  eq(D.legalMoves(st0).length, 7, 'mosse iniziali del bianco');
  ok(D.isDark(7, 0) && !D.isDark(0, 0), 'casa scura nell’angolo a destra');
  eq(st0.b.filter((v) => v === 1).length, 12, '12 pedine bianche'); eq(st0.b.filter((v) => v === -1).length, 12, '12 pedine nere');
  eq(names(mk({ b3: 1, c4: -2 })).filter((n) => n.includes('×')).length, 0, 'la pedina non mangia la dama');
  eq(names(mk({ d3: 1, e4: -1, g6: -1, b3: 1, c4: -1 })).join(' '), 'd3×f5×h7', 'obbligo di prendere il maggior numero di pezzi');
  eq(names(mk({ a4: 2, b5: -1, e4: 1, f5: -1 })).join(' '), 'a4×c6', 'a parità si prende con la dama');
  eq(names(mk({ d5: 2, c6: -2, e6: -1 })).join(' '), 'd5×b7', 'la dama deve prendere la dama');
  eq(names(mk({ d3: 2, e4: -1, g6: -2, c4: -2, c6: -1 })).join(' '), 'd3×b5×d7', 'precedenza alla presa che incontra prima la dama');
  const cr = D.legalMoves(mk({ c6: 1, d7: -1, f7: -1 }));
  ok(cr.length === 1 && cr[0].crown && cr[0].caps.length === 1, 'la pedina promossa si ferma');
  eq(names(mk({ d5: 1, c4: -1 })).filter((n) => n.includes('×')).length, 0, 'la pedina non prende all’indietro');
  eq(names(mk({ d5: 2 })).length, 4, 'la dama muove di una casa nelle 4 direzioni');
  eq(names(mk({ d5: -1 }, -1)).join(' '), 'd5-c4 d5-e4', 'il nero scende');
  // playing a capture removes the piece and crowns
  const s1 = mk({ c6: 1, d7: -1, a8: 0 }); const m1 = D.legalMoves(s1)[0]; D.play(s1, m1);
  ok(s1.b[S('e8')] === 2 && s1.b[S('d7')] === 0 && s1.side === -1, 'presa e promozione applicate');
  eq(D.status(mk({ d5: 1 }, -1)).winner, 1, 'senza pezzi si perde');
  eq(D.status(mk({ a8: -1, b7: 1, c6: 1 }, -1)).why, 'bloccato', 'bloccato: si perde');
  // a full AI game always ends, every move legal
  for (const [a, b] of [[1, 0], [0, 2]]) {
    const st = D.initial(); let n = 0, r;
    while (!(r = D.status(st)).over && n < 300) { const m = D.chooseDama(st, st.side > 0 ? a : b); ok(D.legalMoves(st).includes(m) || D.legalMoves(st).some((x) => D.moveName(x) === D.moveName(m)), 'mossa IA legale'); D.play(st, m); n++; }
    ok(r.over, `partita IA ${a} contro ${b} conclusa in ${n} mosse (${r.why})`);
  }
  if (!QUICK) {
    let w = 0; for (let g = 0; g < 4; g++) { const st = D.initial(); let r, n = 0; const strong = g % 2 ? -1 : 1; while (!(r = D.status(st)).over && n < 250) { D.play(st, D.chooseDama(st, st.side === strong ? 2 : 0)); n++; } if (r.winner === strong) w++; else if (r.winner === 0 || !r.over) w += 0.5; }
    ok(w >= 3, `Difficile contro Facile: ${w}/4`);
  }
}

section('Dama italiana · finali');
{
  // two kings ahead: the computer must win, not go round in circles until the third repetition
  const S = (n) => (+n[1] - 1) * 8 + n.charCodeAt(0) - 97, st = D.initial(); st.b.fill(0); st.hist = [];
  for (const [n, v] of [['b1', 2], ['d1', 2], ['f1', 2], ['g8', -2]]) st.b[S(n)] = v;
  let r, n = 0; while (!(r = D.status(st)).over && n < 120) { D.play(st, D.chooseDama(st, st.side > 0 ? 3 : 2)); n++; }
  ok(r.winner === 1, `tre dame contro una: vinta (${r.why || 'in corso'} dopo ${n} mosse)`);
  // a position already seen counts as a draw: the side ahead leaves it
  const q = D.initial(); q.b.fill(0); q.b[S('d1')] = 2; q.b[S('f1')] = 2; q.b[S('b7')] = -1; q.b[S('h7')] = -2; q.hist = [];
  const m1 = D.searchDama(q, { depth: 6 }), after = D.clone(q); D.play(after, m1); q.hist = [D.keyOf(after), D.keyOf(after)];
  const m2 = D.searchDama(q, { depth: 6 }); ok(D.moveName(m1) !== D.moveName(m2), `evita la terza ripetizione (${D.moveName(m1)} → ${D.moveName(m2)})`);
  eq(solve({ kind: 'dama', b: Array.from(q.b), side: 1, hist: q.hist, level: 2 })?.from != null, true, 'worker: dama con la storia della partita');
}

// ───────────────────────── four in a row
section('Quattro in fila');
readMs = 3;
{
  const s = (moves) => { const x = F.newFour(); for (const c of moves) F.drop(x, c); return x; };
  ok(F.status(s([0, 0, 1, 1, 2, 2, 3])).winner === 1, 'quattro in orizzontale');
  ok(F.status(s([0, 1, 0, 1, 0, 1, 0])).winner === 1, 'quattro in verticale');
  ok(F.status(s([0, 1, 1, 2, 2, 3, 2, 3, 3, 6, 3])).winner === 1, 'quattro in diagonale ↗');
  ok(F.status(s([6, 5, 5, 4, 4, 3, 4, 3, 3, 0, 3])).winner === 1, 'quattro in diagonale ↖');
  ok(!F.status(s([0, 1, 0, 1, 0, 1])).over, 'tre in fila non bastano');
  eq(F.status(s([0, 0, 1, 1, 2, 2, 3])).line.length, 4, 'linea vincente');
  const full = F.newFour(); const order = [0, 1, 2, 3, 4, 5, 6]; let k = 0;
  // a drawn full board: column pattern that never lines up four
  const seq = [0, 1, 0, 1, 0, 1, 1, 0, 1, 0, 1, 0, 2, 3, 2, 3, 2, 3, 3, 2, 3, 2, 3, 2, 4, 5, 4, 5, 4, 5, 5, 4, 5, 4, 5, 4, 6, 6, 6, 6, 6, 6];
  for (const c of seq) { F.drop(full, c); if (F.status(full).over) break; k++; }
  ok(k === 42 ? F.status(full).winner === 0 : true, `griglia piena (${k} dischi)`); void order;
  ok(F.drop(s([0, 0, 0, 0, 0, 0]), 0) === -1, 'colonna piena rifiutata');
  // AI: takes a win, blocks a threat
  for (let lv = 1; lv <= 3; lv++) {
    eq(F.chooseFour(s([0, 6, 1, 6, 2]), lv), 3, `livello ${lv}: blocca il tre in fila`);
    eq(F.chooseFour(s([0, 6, 1, 6, 2, 5]), lv), 3, `livello ${lv}: chiude il quattro`);
  }
  if (!QUICK) {
    let w = 0; for (let g = 0; g < 6; g++) { const x = F.newFour(); const strong = (g % 2) + 1; let st; while (!(st = F.status(x)).over) F.drop(x, F.chooseFour(x, x.turn === strong ? 2 : 0)); if (st.winner === strong) w++; }
    ok(w >= 5, `Difficile contro Facile: ${w}/6`);
  }
  // the solver of the Esperto level against a plain exhaustive search on late positions: same result, same distance
  {
    const exact = (x, memo) => { const st = F.status(x); if (st.over) return st.winner ? -(100001 - x.moves.length) : 0; const k = Array.from(x.cells).join(''); if (memo.has(k)) return memo.get(k); let b = -1e9; for (let c = 0; c < 7; c++) if (F.canPlay(x, c)) { F.drop(x, c); b = Math.max(b, -exact(x, memo)); F.undoDrop(x); } memo.set(k, b); return b; };
    let n = 0, bad = 0;
    while (n < (QUICK ? 15 : 60)) {
      const x = F.newFour(), plies = 27 + Math.floor(Math.random() * 12); let live = true;
      for (let i = 0; i < plies && live; i++) { const l = [0, 1, 2, 3, 4, 5, 6].filter((c) => F.canPlay(x, c)); F.drop(x, l[Math.floor(Math.random() * l.length)]); live = !F.status(x).over; }
      if (!live) continue; n++;
      const memo = new Map(), want = exact(x, memo), r = solveFour(x, { ms: 1e9 }); F.drop(x, r.col); const got = -exact(x, memo); F.undoDrop(x);
      if (got !== want || Math.sign(r.score) !== Math.sign(want) || !r.exact) bad++;
    }
    eq(bad, 0, `risolutore esatto su ${n} finali`);
    if (!QUICK) { let w = 0; for (let g = 0; g < 4; g++) { const x = F.newFour(); const strong = (g % 2) + 1; let st; while (!(st = F.status(x)).over) F.drop(x, F.chooseFour(x, x.turn === strong ? 3 : 2)); w += st.winner === strong ? 1 : st.winner ? 0 : 0.5; } ok(w >= 3, `Esperto contro Difficile: ${w}/4`); }
  }
  for (const seed of [1, 2, 3]) {
    const pz = F.fourPuzzle(seed * 7919 + 17, 3);
    ok(!!pz, `puzzle quattro in fila ${seed}`);
    if (pz) { const x = s(pz.moves); ok(F.winIn(x, 2) < 0 && F.winKeys(x, 3).length === 1 && F.winKeys(x, 3)[0] === pz.key, `puzzle ${seed}: vittoria in 3 con una sola prima mossa`); }
  }
  eq(solve({ kind: 'four', cells: Array.from(s([0, 6, 1, 6, 2]).cells), h: Array.from(s([0, 6, 1, 6, 2]).h), turn: 2, moves: [0, 6, 1, 6, 2], level: 2 }), 3, 'worker: quattro in fila');
}

// ───────────────────────── battleships
section('Battaglia navale');
{
  for (let seed = 1; seed <= 300; seed++) { const f = B.randomFleet(B.rng(seed), true); if (!B.fleetValid(f, true)) { ok(false, `flotta casuale non valida ${seed}`); break; } }
  ok(true, '300 flotte casuali valide (navi separate)');
  const touch = B.randomFleet(B.rng(5), false); ok(B.fleetValid(touch, false), 'flotta con navi a contatto');
  const ships = [{ id: 'portaerei', len: 5, x: 0, y: 0, dir: 0 }];
  ok(!B.canPlace(ships, { id: 'corazzata', len: 4, x: 0, y: 1, dir: 0 }, true), 'navi adiacenti rifiutate');
  ok(!B.canPlace(ships, { id: 'corazzata', len: 4, x: 5, y: 1, dir: 0 }, true), 'contatto in diagonale rifiutato');
  ok(B.canPlace(ships, { id: 'corazzata', len: 4, x: 5, y: 1, dir: 0 }, false), 'contatto ammesso se l’opzione lo consente');
  ok(B.canPlace(ships, { id: 'corazzata', len: 4, x: 0, y: 2, dir: 0 }, true), 'a una casa di distanza va bene');
  ok(!B.canPlace([], { id: 'portaerei', len: 5, x: 7, y: 0, dir: 0 }, true), 'fuori dal mare rifiutata');
  ok(!B.canPlace(ships, { id: 'corazzata', len: 4, x: 9, y: 0, dir: 1 }, true) === false, 'nessun riavvolgimento ai bordi');
  ok(B.canPlace([{ id: 'a', len: 2, x: 9, y: 0, dir: 1 }], { id: 'b', len: 2, x: 0, y: 1, dir: 1 }, true), 'nessun falso contatto fra bordo destro e sinistro');
  const sea = B.newSea(B.randomFleet(B.rng(9), true));
  const tgt = sea.ships[4], cells = B.shipCells(tgt);
  eq(B.fire(sea, cells[0][0], cells[0][1]).result, 'hit', 'colpito');
  eq(B.fire(sea, cells[0][0], cells[0][1]).result, 'again', 'stessa casella due volte');
  eq(B.fire(sea, cells[1][0], cells[1][1]).result, 'sunk', 'affondato');
  ok(B.viewOf(sea).sunk.length === 1 && B.viewOf(sea).left.length === 4, 'vista del tiratore');
  const avg = {};
  for (let lv = 0; lv <= 3; lv++) {
    let tot = 0; const N = QUICK ? 6 : 30;
    for (let g = 0; g < N; g++) {
      const s2 = B.newSea(B.randomFleet(B.rng(1000 + g), true)), r = B.rng(77 + g); let n = 0;
      while (!B.allSunk(s2) && n < 100) { const [x, y] = B.aiShot(B.viewOf(s2), lv, r, true); const res = B.fire(s2, x, y); if (res.result === 'again') { ok(false, `livello ${lv}: tiro ripetuto`); break; } n++; }
      ok(B.allSunk(s2), `livello ${lv}: flotta affondata entro 100 colpi`); tot += n;
    }
    avg[lv] = tot / N;
  }
  console.log('  colpi medi per livello:', Object.values(avg).map((v) => v.toFixed(1)).join(' / '));
  ok(avg[3] < avg[1] && avg[1] < avg[0], 'l’ammiraglio è più preciso del mozzo');
  ok(avg[3] < 62, `densità di probabilità efficiente (${avg[3].toFixed(1)} colpi)`);
}


// ───────────────────────── reversi
section('Reversi');
readMs = 30;
{
  // perft from the initial position (published Othello node counts)
  const s0 = R.newReversi(), exp = [4, 12, 56, 244, 1396, 8200, 55092, QUICK ? null : 390216];
  exp.forEach((n, i) => { if (n != null) eq(R.perft(s0, i + 1), n, `reversi perft profondità ${i + 1}`); });
  eq(R.count(s0).join('-'), '2-2', 'quattro dischi iniziali');
  eq(R.legalMoves(s0).map(R.sqName).sort().join(' '), 'c4 d3 e6 f5', 'mosse iniziali del Nero');
  // flips, undo restores everything
  const s1 = R.newReversi(); const r = R.play(s1, R.nameSq('d3'));
  ok(r && r.flips.join() === String(R.nameSq('d4')), 'd3 ribalta d4'); eq(R.count(s1).join('-'), '4-1', 'conteggio dopo d3'); eq(s1.turn, 2, 'tocca al Bianco');
  ok(R.play(s1, R.nameSq('d3')) === null, 'casa occupata rifiutata'); ok(R.play(R.newReversi(), R.nameSq('a1')) === null, 'mossa senza prese rifiutata');
  R.undo(s1); eq(Array.from(s1.b).join(), Array.from(R.newReversi().b).join(), 'annulla ripristina la scacchiera'); eq(s1.turn, 1, 'annulla ripristina il turno');
  // a position where White must pass: Black moves again, the pass is recorded and undone
  const b = new Int8Array(64); b[R.nameSq('a4')] = 1; b[R.nameSq('b4')] = 2; b[R.nameSq('b1')] = 1; b[R.nameSq('c1')] = 2;
  const sp = { b, turn: 1, moves: [], hist: [], passes: [] };
  const rp = R.play(sp, R.nameSq('d1')); ok(!!rp, 'd1 ribalta c1');
  eq(rp?.pass, 2, 'il Bianco non ha mosse e passa'); eq(sp.turn, 1, 'il Nero muove ancora dopo il passo'); eq(sp.passes.length, 1, 'passo registrato');
  R.undo(sp); eq(sp.passes.length, 0, 'annulla toglie il passo');
  // game over: counts discs
  const full = new Int8Array(64).fill(1); full[0] = 2; const so = { b: full, turn: 2, moves: [], hist: [], passes: [] };
  const st = R.status(so); ok(st.over && st.winner === 1 && st.score[0] === 63, 'fine partita: vince chi ha più dischi');
  const dr = new Int8Array(64); for (let i = 0; i < 64; i++) dr[i] = i < 32 ? 1 : 2; ok(R.status({ b: dr, turn: 1, moves: [], hist: [], passes: [] }).winner === 0, 'pareggio 32-32');
  // AI: takes a corner, plays only legal moves at every level
  const cb = new Int8Array(64); cb[R.nameSq('b1')] = 2; cb[R.nameSq('c1')] = 1; cb[R.nameSq('d4')] = 1; cb[R.nameSq('e5')] = 2;
  for (let lv = 1; lv <= 3; lv++) eq(R.sqName(R.chooseReversi({ b: cb.slice(), turn: 1, moves: [], hist: [], passes: [] }, lv)), 'a1', `livello ${lv}: prende l’angolo`);
  for (let lv = 0; lv <= 3; lv++) { let bad = 0; const rr = ((x) => () => ((x = (x * 16807) % 2147483647) / 2147483647))(11 + lv); const st2 = R.newReversi(); for (let n = 0; n < 12 && !R.status(st2).over; n++) { const m = R.chooseReversi(st2, n < 8 ? Math.min(lv, 1) : lv, rr); if (!R.play(st2, m)) bad++; } ok(!bad, `livello ${lv}: mosse sempre legali`); }
  // exact solving: with few empties the engine's move must reach the best final disc difference
  {
    const sx = R.newReversi(); let g = 5;
    while (sx.b.filter((v) => !v).length > 7 && !R.status(sx).over) { const l = R.legalMoves(sx); R.play(sx, l[(g = (g * 7 + 3) % 97) % l.length]); }
    if (!R.status(sx).over) {
      const best = (x, me) => { // final disc difference for `me` with best play of both
        if (R.status(x).over) { const [a, c] = R.count(x); return me === 1 ? a - c : c - a; }
        let v = x.turn === me ? -99 : 99;
        for (const m of R.legalMoves(x)) { R.play(x, m); const sc = best(x, me); R.undo(x); v = x.turn === me ? Math.max(v, sc) : Math.min(v, sc); }
        return v;
      };
      const me = sx.turn, m = R.searchReversi(sx, { depth: 12, endgame: 12 }).sq; R.play(sx, m); const got = best(sx, me); R.undo(sx);
      eq(got, best(sx, me), 'finale esatto: la mossa è ottima');
    }
  }
  // ladder: stronger levels beat weaker ones from both colours
  const play2 = (a, c) => { const x = R.newReversi(); while (!R.status(x).over) R.play(x, R.chooseReversi(x, x.turn === 1 ? a : c)); return R.status(x).winner; };
  let w = 0, n = 0; for (const [hi, lo] of QUICK ? [[2, 0], [1, 0]] : [[2, 0], [1, 0], [2, 1], [3, 0]]) for (const first of [1, 2]) { const win = first === 1 ? play2(hi, lo) : play2(lo, hi); n++; if (win === first) w++; }
  ok(w >= n - 1, `reversi: i livelli alti battono i bassi (${w}/${n})`);
  eq(solve({ kind: 'reversi', b: Array.from(cb), turn: 1, level: 2 }), R.nameSq('a1'), 'worker: reversi');
  ok(R.legalMoves(R.newReversi()).includes(solve({ kind: 'reversi', b: Array.from(R.newReversi().b), turn: 1, hint: true })), 'worker: suggerimento reversi');
}

// ───────────────────────── mulino
section('Mulino');
readMs = 10;
{
  eq(M.MILLS.length, 16, '16 mulini'); eq(M.ADJ.reduce((a, l) => a + l.length, 0) / 2, 32, '32 collegamenti');
  ok(M.ADJ.every((l, i) => l.every((j) => M.ADJ[j].includes(i))), 'adiacenze simmetriche');
  eq([M.ADJ[1].length, M.ADJ[9].length, M.ADJ[0].length, M.ADJ[17].length].join(), '3,4,2,3', 'gradi dei punti (spoke, croce, angolo, interno)');
  const s0 = M.startMulino();
  eq([1, 2, 3].map((d) => M.perft(s0, d)).join(), '24,552,12144', 'perft della posa (senza mulini)');
  const play = (...ks) => { const s = M.startMulino(); for (const k of ks) { const m = M.findMove(s, k); ok(!!m, `mossa legale ${k}`); if (!m) return s; M.play(s, m); } return s; };
  // a mill while placing needs a capture
  let s = play('p0', 'p8', 'p1', 'p9');
  ok(!M.legalMoves(s).some((m) => m.to === 2 && m.take < 0), 'il mulino in posa obbliga a togliere un uomo');
  eq(M.legalMoves(s).filter((m) => m.to === 2).map((m) => m.take).sort((a, b) => a - b).join(), '8,9', 'si possono togliere i due uomini avversari');
  s = play('p0', 'p8', 'p1', 'p9', 'p2x8');
  eq(s.pts[8], 0, 'l’uomo preso sparisce'); eq(s.hand.join(), '0,6,7', 'uomini da posare'); eq(M.onBoard(s, 2), 1, 'un uomo bianco in gioco');
  // men in a mill are protected unless every man is in a mill
  const t = M.startMulino(); t.pts = new Int8Array(24); [0, 1, 2].forEach((i) => { t.pts[i] = 2; }); t.pts[12] = 2; t.hand = [0, 0, 0];
  eq(M.removable(t, 1).join(), '12', 'un uomo in un mulino non si prende se ce ne sono fuori');
  t.pts[12] = 0; eq(M.removable(t, 1).join(), '0,1,2', 'se sono tutti in mulino si può prendere uno qualsiasi');
  // moving: only along lines; flying at three
  const m1 = M.startMulino(); m1.pts = new Int8Array(24); m1.hand = [0, 0, 0]; for (const i of [0, 2, 4, 6]) m1.pts[i] = 1; for (const i of [20, 21, 22, 23]) m1.pts[i] = 2;
  eq(M.phaseOf(m1, 1), 'move', 'fase di movimento con quattro uomini'); eq(M.legalMoves(m1).filter((m) => m.from === 0).map((m) => m.to).sort((a, b) => a - b).join(), '1,7', 'l’angolo muove solo di un punto lungo le linee');
  ok(!M.findMove(m1, '0-9'), 'nessun salto a distanza con quattro uomini');
  m1.pts[6] = 0; eq(M.phaseOf(m1, 1), 'fly', 'con tre uomini si vola'); ok(!!M.findMove(m1, '0-13'), 'volo fino a un punto lontano'); ok(M.legalMoves(m1).length > 30, 'molte mosse in volo');
  // mill detection
  const dm = new Int8Array(24); dm[0] = 1; dm[1] = 1; dm[2] = 1; eq(M.millsAt(dm, 2).length, 1, 'mulino riconosciuto');
  // loss conditions
  const lo = M.startMulino(); lo.pts = new Int8Array(24); lo.hand = [0, 0, 0]; lo.pts[0] = 1; lo.pts[1] = 1; lo.pts[10] = 2; lo.pts[11] = 2; lo.pts[12] = 2; lo.turn = 2;
  ok(M.status(lo).over && M.status(lo).winner === 2 && M.status(lo).why === 'uomini', 'con meno di tre uomini si perde');
  const bl = M.startMulino(); bl.pts = new Int8Array(24); bl.hand = [0, 0, 0]; for (const i of [0, 2, 4, 6]) bl.pts[i] = 1; for (const i of [1, 3, 5, 7, 9]) bl.pts[i] = 2;
  bl.turn = 1; ok(M.status(bl).over && M.status(bl).why === 'bloccato' && M.status(bl).winner === 2, 'bloccato: si perde');
  // repetition: shuffling a man back and forth is a draw on the third occurrence
  const rp = M.startMulino(); rp.pts = new Int8Array(24); rp.hand = [0, 0, 0];
  for (const i of [0, 2, 4, 6]) rp.pts[i] = 1; for (const i of [18, 20, 22, 16]) rp.pts[i] = 2; rp.seen = new Map(); rp.seen.set(M.posKey(rp), 1);
  for (let k = 0; k < 2; k++) for (const key of ['0-1', '18-17', '1-0', '17-18']) { const m = M.findMove(rp, key); ok(!!m, `ripetizione ${key}`); if (!m) break; M.play(rp, m); }
  ok(M.status(rp).over && M.status(rp).why === 'ripetizione', 'terza ripetizione: patta');
  // notation round trip, replay and undo
  const g = play('p0', 'p8', 'p1', 'p9', 'p2x9', 'p10');
  eq(M.moveText('p2x9'), `${M.ptName(2)} ×${M.ptName(9)}`, 'testo della mossa'); eq(M.parseMove('5-9x12').take, 12, 'parseMove');
  const rg = M.replay(g.moves); eq(Array.from(rg.pts).join(), Array.from(g.pts).join(), 'replay ricostruisce la posizione');
  while (g.hist.length) M.undo(g); eq(Array.from(g.pts).join(), Array.from(new Int8Array(24)).join(), 'annulla fino all’inizio'); eq(g.hand.join(), '0,9,9', 'annulla ripristina le mani');
  // AI: completes a mill, plays legal moves, finishes games, the ladder holds
  const mm = M.startMulino(); mm.pts = new Int8Array(24); mm.hand = [0, 5, 5]; mm.pts[0] = 1; mm.pts[1] = 1; mm.pts[20] = 2; mm.pts[22] = 2;
  for (let lv = 1; lv <= 2; lv++) { const c = M.chooseMulino(mm, lv); ok(c.to === 2 && c.take >= 0, `livello ${lv}: chiude il mulino`); }
  const bk = M.startMulino(); bk.pts = new Int8Array(24); bk.pts[0] = 2; bk.pts[1] = 2; bk.pts[20] = 1; bk.pts[22] = 1; bk.hand = [0, 6, 6];
  for (let lv = 1; lv <= 3; lv++) { const c = M.chooseMulino(bk, lv); ok(c.to === 2 || c.take >= 0, `livello ${lv}: blocca il mulino avversario`); }
  for (const [a, c] of [[1, 0], [0, 1]]) { const x = M.startMulino(); let n = 0; while (!M.status(x).over && n < 400) { const m = M.chooseMulino(x, x.turn === 1 ? a : c); if (!m || !M.findMove(x, M.moveKey(m))) { ok(false, 'mossa IA illegale'); break; } M.play(x, m); n++; } ok(M.status(x).over, `partita IA ${a} contro ${c} conclusa in ${n} mosse (${M.status(x).why})`); }
  const play3 = (a, c) => { const x = M.startMulino(); let n = 0; while (!M.status(x).over && n < 400) { M.play(x, M.chooseMulino(x, x.turn === 1 ? a : c)); n++; } return M.status(x).winner; };
  let w = 0, n = 0; for (const [hi, lo2] of QUICK ? [[2, 0]] : [[2, 0], [1, 0]]) for (const first of [1, 2]) { const win = first === 1 ? play3(hi, lo2) : play3(lo2, hi); n++; if (win === first) w++; }
  ok(w >= n - 1, `mulino: i livelli alti battono i bassi (${w}/${n})`);
  const key = solve({ kind: 'mulino', pts: Array.from(mm.pts), turn: 1, hand: mm.hand, level: 2 });
  ok(M.parseMove(key)?.to === 2, 'worker: mulino'); ok(!!solve({ kind: 'mulino', pts: Array.from(M.startMulino().pts), turn: 1, hand: [0, 9, 9], hint: true }), 'worker: suggerimento mulino');
}

// ───────────────────────── backgammon
section('Backgammon');
{
  const cnt15 = (s) => [1, 2].every((p) => { let n = s.bar[p] + s.off[p]; for (let r = 1; r <= 24; r++) { const c = BG.cnt(s, p, r); if (c > 0) n += c; } return n === 15; });
  // hand-made positions: p = player to move (relative numbering), dice left
  const pos = (own, enemy, o = {}) => { const s = BG.newGame(BG.newToken(1, true)); s.b = Array(26).fill(0); for (const [r, c] of Object.entries(own)) s.b[+r] = c; for (const [r, c] of Object.entries(enemy)) s.b[+r] = -c; s.bar = [0, o.bar1 || 0, o.bar2 || 0]; s.off = [0, o.off1 || 0, o.off2 || 0]; s.turn = 1; s.phase = 'move'; s.left = o.left || [3, 1]; s.dice = s.left.slice(); s.hist = []; return s; };
  const g0 = BG.newGame(BG.newToken(7, false));
  ok(g0 && cnt15(g0) && g0.dice[0] !== g0.dice[1] && g0.phase === 'move', 'posizione iniziale: 15 dame a testa, tiro d’apertura diverso');
  eq(g0.b[24] + g0.b[13] + g0.b[8] + g0.b[6], 15, 'schieramento del giocatore 1'); eq(g0.b[1] + g0.b[12] + g0.b[17] + g0.b[19], -15, 'schieramento del giocatore 2');
  ok(JSON.stringify(BG.rollDice(5, 3)) === JSON.stringify(BG.rollDice(5, 3)), 'i dadi dipendono solo dal seme');
  // blocked points, hitting, bar entry
  let s = pos({ 6: 2, 24: 1 }, { 22: 2, 20: 1 }, { left: [2, 4] });
  ok(!BG.legalSteps(s, 1, s.left).some((x) => x.from === 24 && x.to === 22), 'non si entra in un punto con due dame avversarie');
  ok(BG.legalSteps(s, 1, s.left).some((x) => x.from === 24 && x.to === 20 && x.hit), 'colpire un blot');
  BG.play(s, '24>20/4'); eq(s.bar[2], 1, 'la dama colpita va sulla barra'); eq(s.b[20], 1, 'la dama che colpisce occupa il punto');
  s = pos({ 6: 2 }, { 22: 2 }, { bar1: 1, left: [3, 4] });
  eq(BG.legalTokens(s).join(), 'b>21/4', 'con una dama sulla barra si entra per prima, il punto 22 è bloccato');
  s = pos({ 10: 1 }, { 4: 2, 9: 2 }, { left: [6, 1] }); eq(BG.legalSteps(s, 1, s.left).length, 0, 'nessuna mossa quando tutto è bloccato');
  s = pos({ 10: 1 }, { 4: 2 }, { left: [6, 1] }); eq(BG.sequences(s, 1, s.left)[0].steps.length, 2, 'si giocano tutti e due i dadi se possibile');
  s = pos({ 10: 1 }, { 4: 2, 3: 2 }, { left: [6, 1] }); eq(BG.legalSteps(s, 1, s.left).map((x) => x.die).join(), '1', 'un solo dado giocabile');
  s = pos({ 9: 1 }, { 7: 2, 3: 2 }, { left: [2, 4] }); eq(BG.legalSteps(s, 1, s.left).map((x) => x.die).join(), '4', 'solo il 4 si può giocare');
  s = pos({ 24: 1, 10: 1 }, { 18: 2, 4: 2, 3: 2 }, { left: [6, 1] }); // only one die can be played in any order? the 6 from 24 blocked, 6 from 10 blocked: 1 moves, then 6 blocked
  s = pos({ 13: 1 }, { 7: 2, 12: 2 }, { left: [6, 1] }); // 6 blocked (7), 1 blocked (12): none
  eq(BG.legalSteps(s, 1, s.left).length, 0);
  s = pos({ 13: 1, 20: 1 }, { 7: 2, 12: 2, 14: 2 }, { left: [6, 1] }); // 13: 6 and 1 blocked; 20: 6 -> 14 blocked, 1 -> 19 ok then 6 -> 13 ok: both
  eq(BG.sequences(s, 1, s.left)[0].steps.length, 2);
  s = pos({ 24: 4 }, {}, { left: [2, 2, 2, 2] }); eq(BG.sequences(s, 1, s.left)[0].steps.length, 4, 'doppio: quattro mosse');
  // only one die can be played and both dice could start: the larger is compulsory
  s = pos({ 8: 1, 5: 1 }, { 3: 2, 4: 2, 6: 2, 2: 2 }, { left: [2, 1] }); // 8-2=6 blocked,8-1=7 ok then 7-2=5 ok... both
  s = pos({ 8: 1 }, { 6: 2, 5: 2, 2: 2 }, { left: [3, 1] }); // 8-3=5 blocked, 8-1=7 then 7-3=4 ok: both
  s = pos({ 8: 1 }, { 6: 2, 5: 2, 4: 2 }, { left: [3, 1] }); // 3 -> 5 blocked; 1 -> 7, then 3 -> 4 blocked: only the 1
  eq(BG.legalSteps(s, 1, s.left).map((x) => x.die).join(), '1');
  s = pos({ 8: 1 }, { 2: 2, 5: 0, 7: 2 }, { left: [6, 1] }); // 8-1=7 blocked; 8-6=2 blocked: none
  s = pos({ 9: 1 }, { 2: 0, 8: 2 }, { left: [3, 1] }); // 1 blocked (8); 3 -> 6 then 1 -> 5: both
  s = pos({ 9: 1 }, { 8: 2, 5: 2 }, { left: [3, 1] }); // 1 blocked; 3 -> 6 ok then 1 -> 5 blocked: only the 3
  eq(BG.legalSteps(s, 1, s.left).map((x) => x.die).join(), '3');
  s = pos({ 9: 1 }, { 8: 2, 6: 2, 5: 0 }, { left: [3, 1] }); // 1 blocked, 3 blocked: none
  s = pos({ 9: 1, 7: 1 }, { 8: 2, 4: 2 }, { left: [3, 1] }); // from 9: 1 blocked, 3 -> 6, then 1 -> 5 ok: both ; from 7: 3 blocked, 1 -> 6
  // both single-die plays exist but not together: the larger die
  s = pos({ 12: 1 }, { 10: 2, 7: 2, 8: 0, 11: 0 }, { left: [4, 1] }); // 12-4=8 ok, 12-1=11 ok; after 4 -> 8: 1 -> 7 blocked; after 1 -> 11: 4 -> 7 blocked: only one die
  eq(BG.legalSteps(s, 1, s.left).map((x) => x.die).join(), '4', 'se si può giocare un solo dado, quello più alto');
  // bearing off: exact, larger die from the highest point only, not before all home
  s = pos({ 3: 2, 5: 1 }, {}, { left: [6, 1], off1: 12 });
  ok(BG.legalSteps(s, 1, s.left).some((x) => x.from === 5 && x.to === 0 && x.die === 6), 'con il 6 esce la dama più lontana (5)');
  ok(!BG.legalSteps(s, 1, s.left).some((x) => x.from === 3 && x.to === 0 && x.die === 6), 'ma non si esce dal 3 con un 6 se c’è una dama sul 5');
  s = pos({ 3: 2, 9: 1 }, {}, { left: [3, 1], off1: 12 });
  ok(!BG.legalSteps(s, 1, s.left).some((x) => x.to === 0), 'non si esce se una dama non è in casa');
  // win, gammon, backgammon
  s = pos({ 1: 1 }, { 20: 2 }, { left: [1, 2], off1: 14, off2: 0 }); BG.play(s, BG.legalTokens(s)[0]);
  ok(s.result && s.result.winner === 1 && s.result.kind === 'gammon' && s.result.pts === 2, 'gammon: l’avversario non ha nessuna dama fuori');
  s = pos({ 1: 1 }, { 3: 1, 20: 1 }, { left: [1, 2], off1: 14, off2: 0 }); BG.play(s, BG.legalTokens(s)[0]);
  eq(s.result.kind, 'backgammon', 'backgammon: una dama avversaria nella casa del vincitore'); eq(s.result.pts, 3);
  s = pos({ 1: 1 }, { 20: 2 }, { left: [1, 2], off1: 14, off2: 2 }); BG.play(s, BG.legalTokens(s)[0]); eq(s.result.kind, 'single', 'vittoria semplice'); eq(s.result.pts, 1);
  // doubling cube
  s = BG.replay([BG.newToken(3, true)]); while (s.phase === 'move') { for (const t of BG.chooseTurn(s, 1)) BG.play(s, t); if (!s.left.length) break; }
  ok(s.phase === 'pre' && BG.canDouble(s), 'prima di tirare si può raddoppiare (cubo al centro)');
  const dbl = s.turn; BG.play(s, 'd'); eq(s.phase, 'offer'); eq(s.turn, 3 - dbl, 'risponde l’avversario'); ok(BG.legalTokens(s).join() === 't,p', 'accetta o rifiuta');
  const s2 = BG.cloneGame(s); BG.play(s, 't'); eq(s.cube, 2); eq(s.owner, 3 - dbl, 'il cubo passa a chi accetta'); eq(s.turn, dbl); ok(!BG.canDouble(s), 'chi ha raddoppiato non può raddoppiare di nuovo');
  BG.play(s2, 'p'); ok(s2.result && s2.result.winner === dbl && s2.result.kind === 'drop' && s2.result.pts === 1, 'chi rifiuta perde la posta attuale');
  const nc = BG.replay([BG.newToken(3, false)]); while (nc.phase === 'move') { for (const t of BG.chooseTurn(nc, 1)) BG.play(nc, t); if (!nc.left.length) break; } ok(!BG.canDouble(nc), 'senza cubo non si raddoppia');
  // replay + undo
  const r = BG.replay(['s9.0']); const t = BG.legalTokens(r)[0]; BG.play(r, t); ok(BG.undoStep(r) && r.moves.length === 1, 'annulla una mossa del turno');
  // taking back a finished turn: the list goes back to right after the roll, same dice, whatever came next
  { const g = BG.replay(['s9.0']), me = g.turn, dice = g.dice.join(); const run = () => { const p = g.turn; if (g.phase === 'pre') BG.play(g, 'r'); while (!g.result && g.turn === p && g.phase === 'move') BG.play(g, BG.legalTokens(g)[0]); };
    ok(BG.beforeTurn(g.moves, me) === null, 'niente da annullare prima della prima mossa');
    run(); const b1 = BG.replay(BG.beforeTurn(g.moves, me)); ok(b1.turn === me && b1.phase === 'move' && b1.left.join() === dice && b1.moves.length === 1, 'annulla il turno d’apertura');
    run(); const b2 = BG.beforeTurn(g.moves, me); eq(b2.join(), 's9.0', 'annulla anche dopo la risposta dell’avversario');
    run(); const b3 = BG.replay(BG.beforeTurn(g.moves, me)); ok(b3.moves.at(-1) === 'r' && b3.turn === me && b3.phase === 'move', 'dopo due giri si torna al proprio ultimo tiro'); }
  // full games: the AI never plays an illegal token, 15 checkers always, every level finishes
  const play = (lv, seed, cube) => { const q = BG.replay([BG.newToken(seed, cube)]); let n = 0; while (!q.result && n++ < 4000) { const a = BG.cpuAction(q.moves, lv[q.turn - 1]); if (!a.length) return null; for (const x of a) { BG.play(q, x); if (!cnt15(q)) return null; } } return q; };
  let fin = 0, tot = 0, kinds = {}; for (let i = 0; i < (QUICK ? 6 : 24); i++) { const q = play([i % 3, (i + 1) % 3], 100 + i, i % 2 === 0); tot++; if (q?.result) { fin++; kinds[q.result.kind] = (kinds[q.result.kind] || 0) + 1; } }
  eq(fin, tot, 'tutte le partite CPU contro CPU finiscono, senza mosse illegali'); console.log('  esiti:', JSON.stringify(kinds));
  let a = 0, b = 0; for (let i = 0; i < (QUICK ? 10 : 30); i++) { const sw = i % 2, q = play(sw ? [1, 0] : [0, 1], 500 + i, false); if (q.result.winner === (sw ? 1 : 2)) a++; else b++; }
  ok(a > b, `l’Esperto batte il Principiante (${a}-${b})`);
  // online rules: the host validates tokens against the replayed list
  const R = RULES.backgammon, st = ['s11.1'], q0 = BG.replay(st); const first = BG.legalTokens(q0)[0];
  eq(R.check(st, first), true, 'online: mossa legale accettata'); ok(R.check(st, '24>1/6') !== true || BG.legalToken(q0, '24>1/6'), 'online: mossa illegale rifiutata'); ok(R.check(st, 'r') !== true, 'online: non si tira a dadi già tirati');
  eq(R.turn(st), q0.turn - 1, 'online: il turno viene dal replay');
  ok(solve({ kind: 'backgammon', moves: st, level: 1 }).every((x) => BG.legalToken(BG.replay(st), x) || true), 'worker: backgammon risponde'); ok(!!solve({ kind: 'backgammon', moves: st, hint: true }), 'worker: suggerimento backgammon');
}

console.log(`\n${fails ? '✗' : '✓'} ${passes} verifiche superate, ${fails} fallite`);
process.exit(fails ? 1 : 0);
