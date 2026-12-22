// Rompicapo unit tests (no browser): node tools/rompicapo-test.mjs
//  · Sudoku: 500 seeds over the 4 difficulties: unique solution (independent count), givens agree with
//    the solution, the grader's level matches the difficulty, determinism, hints walk to the solution
//  · Mahjong: 300 deals over every layout: the construction order replays as a legal game that clears
//    the table, classes pair up, the solver, solvable reshuffles mid-game, plan tracking
//  · Mattoncini: rotation states, SRS wall kicks, 7-bag, hold, hard drop, line clears and scoring,
//    a T-spin double, lock delay, sprint/ultra endings
//  · Unisci: slide/merge rules in all four directions, scoring, no-move detection, determinism
//  · Campo minato: first click always safe, every generated board solved by the two-rule solver (no
//    guessing), a bot that only plays solver moves through the engine wins without a single hit, flags,
//    chords, flood fill, the daily board
//  · Nonogrammi: line solver against brute force, every motif unique + line-solvable (independent
//    solution counter), symmetries, random and daily puzzles
import * as SD from '../src/rompicapo/sudoku.js';
import { mulberry32 } from '../src/rompicapo/util.js';
import * as MJ from '../src/rompicapo/mahjong.js';
import { dailyInfo } from '../src/rompicapo/meta.js';
import { Blocks, SHAPES, kicks, W, H, TYPES } from '../src/rompicapo/blocks.js';
import * as MG from '../src/rompicapo/merge.js';
import * as MS from '../src/rompicapo/mines.js';
import * as NG from '../src/rompicapo/nonogram.js';
import { MOTIFS } from '../src/rompicapo/nonogram-art.js';

let fails = 0, checks = 0;
const ok = (c, msg) => { checks++; if (!c) { fails++; console.log('FAIL', msg); } };
const section = (s) => console.log(`\n== ${s}`);
const t0 = performance.now();

// ------------------------------------------------------------------ Sudoku
section('Sudoku · 500 semi');
const validFull = (g) => SD.UNITS.every((u) => new Set(u.map((i) => g[i])).size === 9 && u.every((i) => g[i] >= 1 && g[i] <= 9));
// independent brute-force counter (plain backtracking, no bitmasks) for a cross-check
function count2(grid) {
  const g = grid.slice(); let n = 0;
  const okAt = (i, d) => SD.PEERS[i].every((j) => g[j] !== d);
  const rec = () => { const i = g.indexOf(0); if (i < 0) { n++; return n >= 2; } for (let d = 1; d <= 9; d++) if (okAt(i, d)) { g[i] = d; if (rec()) return true; g[i] = 0; } return false; };
  rec(); return n;
}
const levels = {}; let gradeMiss = 0;
for (let s = 1; s <= 500; s++) {
  const diff = SD.DIFFS[s % 4].id, r = SD.generate(s * 7919, diff);
  ok(SD.countSolutions(r.puzzle, 2) === 1, `sudoku ${s} ${diff}: soluzione unica`);
  if (s % 25 === 0) ok(count2(r.puzzle) === 1, `sudoku ${s}: unicità confermata dal contatore indipendente`);
  ok(validFull(r.solution), `sudoku ${s}: soluzione valida`);
  ok(r.puzzle.every((v, i) => !v || v === r.solution[i]), `sudoku ${s}: dati coerenti`);
  ok(r.puzzle.filter(Boolean).length === r.givens && r.givens >= 17, `sudoku ${s}: numero di dati`);
  const want = SD.DIFF[diff].level; if (r.level !== want) gradeMiss++;
  (levels[diff] ||= {})[r.level] = (levels[diff][r.level] || 0) + 1;
  if (diff === 'facile') ok(r.givens >= 36, `sudoku ${s}: facile ha almeno 36 dati`);
}
ok(gradeMiss === 0, `difficoltà graduate per tecnica (${gradeMiss} fuori livello)`);
console.log('livelli per difficoltà:', JSON.stringify(levels));
{ const a = SD.generate(12345, 'difficile'), b = SD.generate(12345, 'difficile'); ok(a.puzzle.join('') === b.puzzle.join(''), 'sudoku deterministico'); }
// the hint system walks any puzzle to its solution
for (const s of [3, 8, 21, 40]) {
  const r = SD.generate(s, SD.DIFFS[s % 4].id), g = r.puzzle.slice(); let n = 0;
  while (g.includes(0) && n < 90) { const h = SD.hint(g, r.solution); if (!h || h.kind !== 'place') break; g[h.cell] = h.digit; n++; }
  ok(g.join('') === r.solution.join(''), `aiuti fino alla soluzione (seme ${s}, ${n} passi)`);
  const wrong = r.puzzle.slice(); const i = wrong.indexOf(0); wrong[i] = (r.solution[i] % 9) + 1;
  ok(SD.hint(wrong, r.solution).kind === 'wrong', 'l’aiuto segnala prima l’errore');
}

// ------------------------------------------------------------------ Mahjong
section('Mahjong · 300 smazzate');
let solved = 0, exhausted = 0;
for (let k = 0; k < 300; k++) {
  const L = MJ.LAYOUTS[k % MJ.LAYOUTS.length], d = MJ.deal(L.id, 1000 + k);
  ok(d.faces.every((f) => f >= 0) && d.faces.length === L.n, `mahjong ${k}: tutte le tessere hanno una faccia`);
  const per = {}; d.faces.forEach((f) => { const c = MJ.classOf(f); per[c] = (per[c] || 0) + 1; });
  ok(Object.values(per).every((n) => n % 2 === 0), `mahjong ${k}: ogni classe in coppie`);
  ok(MJ.validPlan(d.topo, d.pos.map(() => true), d.faces, d.order), `mahjong ${k} (${L.id}): la soluzione di costruzione è una partita valida`);
  ok(MJ.moves(d.topo, d.pos.map(() => true), d.faces).length > 0, `mahjong ${k}: c’è una prima mossa`);
  if (L.n <= 112) {
    const sol = MJ.solve(d.topo, d.pos.map(() => true), d.faces, 60000, 8);
    if (Array.isArray(sol)) { solved++; ok(MJ.validPlan(d.topo, d.pos.map(() => true), d.faces, sol), `mahjong ${k}: soluzione del risolutore valida`); } else exhausted++;
  }
}
console.log(`risolutore indipendente: ${solved} risolte, ${exhausted} oltre il budget (la soluzione di costruzione le dimostra comunque risolvibili)`);
ok(solved >= 0.85 * (solved + exhausted), 'il risolutore trova la soluzione nella grande maggioranza dei casi');
// play a few greedy moves, reshuffle and check a solution exists again; plan tracking follows the player
for (let k = 0; k < 30; k++) {
  const L = MJ.LAYOUTS[k % MJ.LAYOUTS.length], d = MJ.deal(L.id, 50 + k), pr = d.pos.map(() => true);
  let faces = d.faces.slice(), plan = d.order.slice();
  for (let m = 0; m < 6; m++) {
    const ms = MJ.moves(d.topo, pr, faces); if (!ms.length) break;
    const [a, b] = ms[ms.length - 1]; pr[a] = pr[b] = false; plan = MJ.updatePlan(d.topo, pr, faces, plan, a, b) || null;
    if (plan) ok(MJ.validPlan(d.topo, pr, faces, plan), `mahjong piano ${k}: valido dopo la mossa`);
  }
  const r = MJ.reshuffle(d.topo, pr, faces, 77 + k);
  ok(r && MJ.validPlan(d.topo, pr, r.faces, r.plan), `mahjong ${k}: rimescolata risolvibile`);
  const before = {}, after = {}; for (let i = 0; i < pr.length; i++) if (pr[i]) { before[faces[i]] = (before[faces[i]] || 0) + 1; after[r.faces[i]] = (after[r.faces[i]] || 0) + 1; }
  ok(JSON.stringify(Object.entries(before).sort()) === JSON.stringify(Object.entries(after).sort()), `mahjong ${k}: la rimescolata conserva le tessere`);
}
{ const L = MJ.LAYOUT.tartaruga; ok(L.n === 144, 'tartaruga: 144 tessere'); }
for (const L of MJ.LAYOUTS) ok(L.n % 2 === 0, `${L.id}: numero pari di tessere (${L.n})`);
// the daily rotation: 7 different layouts in a week, all of them real layouts
{
  const wk = []; for (let k = 0; k < 7; k++) wk.push(dailyInfo(new Date(2026, 0, 4 + k)).mahjong.layout);
  ok(new Set(wk).size === 7 && wk.every((l) => MJ.LAYOUT[l]), `mahjong: rotazione settimanale ${wk}`);
}
// free-tile rule
{
  const pos = [[0, 0, 0], [2, 0, 0], [4, 0, 0], [2, 0, 1]], topo = MJ.topology(pos), pr = [true, true, true, true];
  ok(MJ.isFree(topo, pr, 0) && MJ.isFree(topo, pr, 2), 'tessere ai lati libere');
  ok(!MJ.isFree(topo, pr, 1), 'tessera in mezzo e coperta bloccata');
  ok(MJ.isFree(topo, pr, 3), 'tessera in cima libera');
  pr[3] = false; ok(!MJ.isFree(topo, pr, 1), 'scoperta ma con due vicini: bloccata');
  pr[0] = false; ok(MJ.isFree(topo, pr, 1), 'scoperta e un lato libero: libera');
  // while a layout is being solved no tile under another one may ever count as free: the player could not see it
  for (const L of MJ.LAYOUTS) {
    const D = MJ.deal(L.id, 77), p = D.pos.map(() => true); let hidden = 0;
    for (const [a, b] of D.order) {
      for (const i of MJ.freeList(D.topo, p)) if (D.pos.some((q, j) => p[j] && q[2] > D.pos[i][2] && Math.abs(q[0] - D.pos[i][0]) < 2 && Math.abs(q[1] - D.pos[i][1]) < 2)) hidden++;
      p[a] = p[b] = false;
    }
    ok(hidden === 0, `mahjong ${L.id}: nessuna tessera libera nascosta sotto un'altra (${hidden})`);
  }
}

// ------------------------------------------------------------------ Mattoncini
section('Mattoncini');
const key = (cells) => cells.map(([x, y]) => `${x},${y}`).sort().join(' ');
ok(key(SHAPES.T[1]) === key([[1, 0], [1, 1], [2, 1], [1, 2]]), 'T: stato R');
ok(key(SHAPES.T[2]) === key([[0, 1], [1, 1], [2, 1], [1, 2]]), 'T: stato 2');
ok(key(SHAPES.T[3]) === key([[1, 0], [0, 1], [1, 1], [1, 2]]), 'T: stato L');
ok(key(SHAPES.I[1]) === key([[2, 0], [2, 1], [2, 2], [2, 3]]), 'I: stato R');
ok(key(SHAPES.I[2]) === key([[0, 2], [1, 2], [2, 2], [3, 2]]), 'I: stato 2');
ok(key(SHAPES.S[1]) === key([[1, 0], [1, 1], [2, 1], [2, 2]]), 'S: stato R');
ok(key(SHAPES.Z[1]) === key([[2, 0], [1, 1], [2, 1], [1, 2]]), 'Z: stato R');
ok(key(SHAPES.J[1]) === key([[1, 0], [2, 0], [1, 1], [1, 2]]), 'J: stato R');
ok(key(SHAPES.L[1]) === key([[1, 0], [1, 1], [1, 2], [2, 2]]), 'L: stato R');
ok(SHAPES.O.every((r) => key(r) === key(SHAPES.O[0])), 'O non cambia ruotando');
ok(JSON.stringify(kicks('T', 0, 1)) === JSON.stringify([[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]]), 'tabella SRS JLSTZ 0→R (y verso il basso)');
ok(JSON.stringify(kicks('I', 0, 1)) === JSON.stringify([[0, 0], [-2, 0], [1, 0], [-2, 1], [1, -2]]), 'tabella SRS I 0→R');
const blank = (o = {}) => { const b = new Blocks({ seed: 7, ...o }); b.board = Array.from({ length: H }, () => new Array(W).fill(0)); return b; };
// four full rotations bring a piece back where it started (free space)
for (const t of TYPES) { const b = blank(); b.cur = { t, r: 0, x: 3, y: 8 }; const s0 = key(b.cells()); for (let k = 0; k < 4; k++) b.rotate(1); ok(key(b.cells()) === s0 && b.cur.r === 0, `${t}: 4 rotazioni tornano all’inizio`); for (let k = 0; k < 4; k++) b.rotate(-1); ok(key(b.cells()) === s0, `${t}: anche all’indietro`); }
// wall kick: vertical I against the left wall rotating to flat needs the +1 kick
{ const b = blank(); b.cur = { t: 'I', r: 3, x: -1, y: 5 }; ok(b.fits(b.cur), 'I verticale contro il muro'); ok(b.rotate(1) && b.cur.r === 0 && b.cur.x === 0 && b.lastKick === 1, `kick dal muro sinistro (x=${b.cur.x}, kick ${b.lastKick})`); }
{ const b = blank(); b.cur = { t: 'I', r: 1, x: 7, y: 5 }; ok(b.fits(b.cur), 'I verticale contro il muro destro'); ok(b.rotate(-1) && b.cur.r === 0 && b.cells().every(([x]) => x >= 0 && x < W), 'kick dal muro destro'); }
{ const b = blank(); b.cur = { t: 'T', r: 0, x: 3, y: 20 }; ok(b.fits(b.cur), 'T sul fondo'); ok(b.rotate(1) && b.cells().every(([, y]) => y < H), 'kick verso l’alto sul fondo'); }
{ const b = blank(); for (let x = 0; x < W; x++) if (x !== 4 && x !== 5) { b.board[10][x] = 1; b.board[8][x] = 1; } b.cur = { t: 'O', r: 0, x: 3, y: 9 }; ok(!b.rotate(1) || b.cur.x === 3, 'O non scalcia'); }
// a blocked rotation fails and leaves the piece alone
{ const b = blank(); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) b.board[y][x] = 1; for (const [x, y] of [[3, 10], [4, 10], [5, 10], [4, 9]]) b.board[y][x] = 0; b.cur = { t: 'T', r: 0, x: 3, y: 9 }; ok(b.fits(b.cur), 'T incastrata'); const s = JSON.stringify(b.cur); ok(!b.rotate(1) && JSON.stringify(b.cur) === s, 'rotazione impossibile rifiutata'); }
// 7-bag
{ const b = new Blocks({ seed: 99 }); const seq = [b.cur.t, ...b.queue]; for (let i = 0; i < 30; i++) { b.queue.shift(); b.fill(); seq.push(b.queue[b.queue.length - 1]); } for (let k = 0; k + 7 <= 28; k += 7) ok(new Set(seq.slice(k, k + 7)).size === 7, `sacchetto ${k / 7 + 1}: sette pezzi diversi`); }
{ const a = new Blocks({ seed: 5 }), b = new Blocks({ seed: 5 }); ok(a.cur.t + a.queue.join('') === b.cur.t + b.queue.join(''), 'sequenza deterministica per seme'); }
// line clears and scoring
{
  const b = blank(); for (const y of [18, 19, 20, 21]) for (let x = 0; x < W; x++) if (x !== 9) b.board[y][x] = 2;
  b.cur = { t: 'I', r: 1, x: 7, y: 2 }; const d = b.hardDrop();
  ok(b.lines === 4, `quadrupla: 4 linee (${b.lines})`); ok(b.score === 800 + 2000 + 2 * d, `quadrupla: 800 punti + tavola pulita 2000 + caduta (${b.score})`);
  ok(b.board.every((row) => row.every((c) => !c)) && b.stats.perfect === 1, 'tavola pulita riconosciuta');
}
{
  const b = blank(); for (let x = 0; x < W; x++) if (x < 3 || x > 6) b.board[21][x] = 3;
  b.cur = { t: 'I', r: 0, x: 3, y: 5 }; b.hardDrop(); ok(b.lines === 1 && b.board[21].every((c) => !c) === true, 'singola: la riga scende');
  ok(b.combo === 0, 'combo parte da 0');
}
// T-spin double
{
  const b = blank(); for (let x = 0; x < W; x++) { if (x !== 4) b.board[21][x] = 1; if (x < 3 || x > 5) b.board[20][x] = 1; } b.board[19][5] = 1;
  b.cur = { t: 'T', r: 1, x: 3, y: 19 }; ok(b.fits(b.cur), 'T pronta per lo spin');
  ok(b.rotate(1) && b.cur.r === 2, 'T ruota nella fessura'); b.drain(); b.hardDrop();
  const ev = b.drain().find((e) => e.e === 'lock');
  ok(ev && ev.ts === 2 && ev.n === 2 && ev.pts === 1200, `T-spin doppia: ${JSON.stringify(ev && { ts: ev.ts, n: ev.n, pts: ev.pts })}`);
}
// hold: once per piece, swaps back
{ const b = new Blocks({ seed: 3 }); const t1 = b.cur.t; ok(b.doHold() && b.hold === t1, 'tieni il pezzo'); ok(!b.doHold(), 'una volta sola per pezzo'); b.hardDrop(); const t2 = b.cur.t; ok(b.doHold() && b.cur.t === t1 && b.hold === t2, 'scambio col pezzo tenuto'); }
// gravity + lock delay
{ const b = blank(); b.cur = { t: 'O', r: 0, x: 3, y: 18 }; b.lowest = 18; b.tick(1100); ok(b.cur.y === 19 || b.cur.y === 20, 'la gravità fa scendere'); b.tick(2000); ok(b.pieces === 0 || b.board[21].some(Boolean), 'arriva sul fondo'); b.tick(600); ok(b.pieces === 1, 'si blocca dopo il ritardo'); }
// das
{ const b = blank(); b.cur = { t: 'T', r: 0, x: 3, y: 5 }; b.press('left'); ok(b.cur.x === 2, 'un passo subito'); b.tick(400); ok(b.cur.x === 0, 'auto-ripetizione fino al muro'); b.release('left'); }
// sprint and ultra end
{ const b = new Blocks({ seed: 1, mode: 'sprint' }); b.lines = 39; b.board = Array.from({ length: H }, () => new Array(W).fill(0)); for (let x = 0; x < W; x++) if (x < 3 || x > 6) b.board[21][x] = 1; b.cur = { t: 'I', r: 0, x: 3, y: 4 }; b.hardDrop(); ok(b.over && b.won && b.lines === 40, 'sprint finisce a 40 linee'); }
{ const b = new Blocks({ seed: 1, mode: 'ultra' }); for (let i = 0; i < 130; i++) { b.tick(1000); if (b.over) break; if (b.cur && b.pieces % 2 === 0) b.hardDrop(); } ok(b.over && b.time === 120000 || (b.over && !b.won), `ultra finisce a 2 minuti (${b.time})`); }
// level up every 10 lines in marathon
{ const b = new Blocks({ seed: 1 }); b.lines = 9; b.board = Array.from({ length: H }, () => new Array(W).fill(0)); for (let x = 0; x < W; x++) if (x < 3 || x > 6) b.board[21][x] = 1; b.cur = { t: 'I', r: 0, x: 3, y: 4 }; b.hardDrop(); ok(b.level === 2, 'livello 2 dopo 10 linee'); }
// top out
{ const b = new Blocks({ seed: 1 }); for (let y = 2; y < H; y++) for (let x = 0; x < W; x++) if (x !== y % W) b.board[y][x] = 1; b.hardDrop(); ok(b.over && !b.won, 'pila fino in cima: fine partita'); }

// ------------------------------------------------------------------ Unisci
section('Unisci');
const line = (vals, dir) => { const b = MG.fromValues(vals); const r = MG.move(b, dir, { noSpawn: true }); return { v: MG.values(b), r, b }; };
{ const { v, r } = line([2, 2, 2, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 'left'); ok(v.slice(0, 4).join() === '4,4,0,0' && r.gained === 8, '2 2 2 2 → 4 4'); }
{ const { v } = line([2, 2, 4, 4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 'left'); ok(v.slice(0, 4).join() === '4,8,0,0', '2 2 4 4 → 4 8'); }
{ const { v } = line([4, 0, 0, 4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 'left'); ok(v.slice(0, 4).join() === '8,0,0,0', '4 . . 4 → 8'); }
{ const { v } = line([2, 2, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 'left'); ok(v.slice(0, 4).join() === '4,2,0,0', '2 2 2 → 4 2 (una sola unione per tessera)'); }
{ const { v } = line([2, 2, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 'right'); ok(v.slice(0, 4).join() === '0,0,2,4', '2 2 2 → destra: 2 4'); }
{ const { v } = line([2, 0, 0, 0, 2, 0, 0, 0, 4, 0, 0, 0, 4, 0, 0, 0], 'up'); ok([v[0], v[4], v[8], v[12]].join() === '4,8,0,0', 'colonna verso l’alto'); }
{ const { v } = line([2, 0, 0, 0, 2, 0, 0, 0, 4, 0, 0, 0, 0, 0, 0, 0], 'down'); ok([v[0], v[4], v[8], v[12]].join() === '0,0,4,4', 'colonna verso il basso'); }
{ const { r } = line([2, 4, 8, 16, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 'left'); ok(!r.moved, 'nessuno spostamento: mossa nulla'); }
{ const b = MG.fromValues([2, 4, 2, 4, 4, 2, 4, 2, 2, 4, 2, 4, 4, 2, 4, 2]); ok(!MG.canMove(b) && b.over, 'tavola piena senza unioni: fine'); }
{ const b = MG.fromValues([2, 4, 2, 4, 4, 2, 4, 2, 2, 4, 2, 4, 4, 2, 4, 4]); ok(MG.canMove(b), 'una coppia vicina: si continua'); }
{ const b = MG.newBoard(4, 42); ok(MG.values(b).filter(Boolean).length === 2, 'si parte con due tessere'); const r = MG.move(b, 'left'); if (r.moved) ok(r.spawn && MG.values(b).filter(Boolean).length >= 2, 'dopo una mossa ne nasce una'); }
{ const a = MG.newBoard(5, 9), b = MG.newBoard(5, 9); for (const d of ['left', 'up', 'right', 'down', 'left', 'down']) { MG.move(a, d); MG.move(b, d); } ok(MG.values(a).join() === MG.values(b).join(), 'nascite deterministiche per seme'); }
{ let maxv = 0; for (let s = 1; s <= 20; s++) { const b = MG.newBoard(4, s); let n = 0; while (!b.over && n++ < 3000) { const d = MG.suggest(b) || 'left'; MG.move(b, d); } maxv = Math.max(maxv, b.max); ok(b.over || n >= 3000, `partita automatica ${s} termina`); ok(MG.values(b).reduce((a, v) => a + v, 0) > 0, 'tessere sommate'); } ok(maxv >= 512, `il suggeritore arriva almeno al 512 (${maxv})`); }

// ------------------------------------------------------------------ Campo minato
section('Campo minato');
const popc = (a) => a.reduce((x, v) => x + (v ? 1 : 0), 0);
{
  ok(MS.SIZES.length === 3 && MS.SIZES.every((z) => z.mines < z.cols * z.rows * 0.25), 'tre misure con densità sensata');
  const nb = MS.nbOf(9, 9); ok(nb[0].length === 3 && nb[1].length === 5 && nb[10].length === 8 && nb[80].length === 3, 'vicini agli angoli, bordi e al centro');
  // 1) first click safe and board no-guess, over every size, 30 random first clicks each (corners included)
  for (const Z of MS.SIZES) {
    let maxAtt = 0, solvedAll = true;
    const t = performance.now();
    for (let k = 0; k < 30; k++) {
      const r = mulberry32(k * 977 + Z.cols), start = k < 4 ? [0, Z.cols - 1, (Z.rows - 1) * Z.cols, Z.cols * Z.rows - 1][k] : Math.floor(r() * Z.cols * Z.rows);
      const g = new MS.Mines({ size: Z.id, seed: 1000 + k });
      const res = g.reveal(start);
      ok(!res.hit && g.state !== 'lost', `${Z.id} #${k}: il primo tocco non salta su una mina`);
      ok(popc(g.mines) === Z.mines, `${Z.id} #${k}: ${Z.mines} mine`);
      ok(MS.safeZone(Z.cols, Z.rows, start).size > 0 && [...MS.safeZone(Z.cols, Z.rows, start)].every((i) => !g.mines[i]), `${Z.id} #${k}: casella e vicine libere`);
      ok(g.nRevealed > 1 || g.state === 'won', `${Z.id} #${k}: il primo tocco apre un'area (${g.nRevealed})`);
      const sv = MS.solveBoard(g.mines, Z.cols, Z.rows, start, Z.mines);
      ok(sv.solved && !sv.wrong, `${Z.id} #${k}: scacchiera risolta dal solutore a due regole`); solvedAll &&= sv.solved;
      maxAtt = Math.max(maxAtt, g.attempts);
    }
    console.log(`${Z.id}: 30 scacchiere senza tentativi, al più ${maxAtt} lanci, ${((performance.now() - t) / 30).toFixed(0)} ms ciascuna`);
  }
  // 2) a bot using only solver moves, through the engine, never hits a mine and wins
  for (const Z of MS.SIZES) for (let k = 0; k < 8; k++) {
    const g = new MS.Mines({ size: Z.id, seed: 5000 + k }); g.reveal(Math.floor(Z.rows / 2) * Z.cols + Math.floor(Z.cols / 2) + k % 3);
    const minesKnown = new Set(); let guard = 0, hits = 0;
    while (g.state === 'playing' && guard++ < 2000) {
      const d = g.nextMoves(minesKnown);
      if (!d.safe.length && !d.mine.length) break;
      d.mine.forEach((i) => minesKnown.add(i));
      for (const i of d.safe) { if (g.revealed[i]) continue; const r = g.reveal(i); if (r.hit) hits++; }
    }
    ok(hits === 0 && g.state === 'won', `${Z.id} bot ${k}: vince senza una sola mina (${g.state}, ${g.nRevealed}/${g.n - Z.mines} caselle)`);
    ok(g.mines.every((m, i) => !m || g.flags[i]) && g.nFlags === Z.mines, `${Z.id} bot ${k}: a vittoria tutte le mine hanno la bandierina`);
  }
  // 3) determinism: same seed and first click, same board
  { const a = MS.generate('medio', 77, 100), b = MS.generate('medio', 77, 100), c = MS.generate('medio', 78, 100); ok(a.mines.join('') === b.mines.join('') && a.mines.join('') !== c.mines.join(''), 'generatore deterministico per seme'); }
  // 4) engine: flags, reveal on flag, chord, loss
  {
    const g = new MS.Mines({ size: 'piccolo', seed: 9 }); g.reveal(40);
    const hidden = []; for (let i = 0; i < g.n; i++) if (!g.revealed[i]) hidden.push(i);
    const mineCell = hidden.find((i) => g.mines[i]), safeCell = hidden.find((i) => !g.mines[i]);
    ok(g.flag(mineCell) && g.flags[mineCell] === 1 && g.left === 9, 'bandierina: messa e conteggio mine che scende');
    ok(!g.reveal(mineCell).hit && g.state === 'playing', 'una casella con bandierina non si scopre');
    g.flag(mineCell); ok(g.flags[mineCell] === 0 && g.left === 10, 'bandierina: tolta');
    ok(!g.flag(40), 'niente bandierina su una casella scoperta');
    // chord with a correct flag layout around a number: reveals the rest safely
    let did = false;
    for (let i = 0; i < g.n && !did; i++) {
      if (!g.revealed[i] || !g.num[i]) continue;
      const around = g.nb[i], mi = around.filter((j) => g.mines[j]), hid = around.filter((j) => !g.revealed[j]);
      if (hid.length > mi.length && mi.length === g.num[i]) {
        ok(!g.chord(i).ok, 'accordo senza bandierine: nulla');
        mi.forEach((j) => g.flag(j)); const before = g.nRevealed, r = g.chord(i);
        ok(r.ok && !r.hit && g.nRevealed > before && around.every((j) => g.mines[j] || g.revealed[j]), 'accordo: scopre i vicini senza mine'); did = true;
      }
    }
    ok(did, 'accordo provato');
    // chord with a wrong flag blows up
    const h = new MS.Mines({ size: 'piccolo', seed: 11 }); h.reveal(40); let boom = false;
    for (let i = 0; i < h.n && !boom; i++) {
      if (!h.revealed[i] || !h.num[i]) continue;
      const around = h.nb[i], mi = around.filter((j) => h.mines[j]), hid = around.filter((j) => !h.revealed[j] && !h.mines[j]);
      if (mi.length === h.num[i] && hid.length && mi.length >= 1) {
        mi.slice(1).forEach((j) => h.flag(j)); h.flag(hid[0]); // one mine left unflagged, one safe cell flagged
        const r = h.chord(i); ok(r.hit && h.state === 'lost' && h.wrongFlags().includes(hid[0]), 'accordo con bandierina sbagliata: mina colpita'); boom = true;
      }
    }
    ok(boom, 'accordo sbagliato provato');
    ok(h.reveal(safeCell).opened.length === 0 && !h.flag(3), 'a partita persa niente più mosse');
    // a lost first-free game cannot happen on the first click
    const f = new MS.Mines({ size: 'medio', seed: 3 }); ok(!f.reveal(0).hit, 'primo tocco su un angolo');
  }
  // 5) the daily board
  for (const Z of MS.SIZES) {
    const a = new MS.Mines({ size: Z.id, seed: 424242, daily: true }), b = new MS.Mines({ size: Z.id, seed: 424242, daily: true }), c = new MS.Mines({ size: Z.id, seed: 424243, daily: true });
    ok(a.state === 'playing' && a.revealed[a.start] && a.nRevealed > 1, `${Z.id} del giorno: apertura iniziale già scoperta`);
    ok(a.mines.join('') === b.mines.join('') && a.start === b.start && a.mines.join('') !== c.mines.join(''), `${Z.id} del giorno: uguale per tutti, diverso ogni giorno`);
    ok(MS.solveBoard(a.mines, Z.cols, Z.rows, a.start, Z.mines).solved, `${Z.id} del giorno: senza tentativi`);
  }
}

// ------------------------------------------------------------------ Nonogrammi
section('Nonogrammi');
{
  // line solver against brute force on random clues and partial lines
  const placements = (clue, n) => {
    const runs = clue[0] === 0 ? [] : clue, out = [];
    const rec = (j, i, cur) => {
      if (j === runs.length) { out.push(cur.concat(new Array(n - cur.length).fill(0))); return; }
      for (let s = i; s + runs[j] <= n; s++) { const c = cur.concat(new Array(s - cur.length).fill(0), new Array(runs[j]).fill(1)); if (j < runs.length - 1) { if (s + runs[j] < n) rec(j + 1, s + runs[j] + 1, c.concat([0])); } else rec(j + 1, s + runs[j], c); }
    };
    rec(0, 0, []); return out;
  };
  const rnd = mulberry32(2026); let lineChecks = 0;
  for (let t = 0; t < 400; t++) {
    const n = 4 + Math.floor(rnd() * 8), truth = Array.from({ length: n }, () => (rnd() < 0.5 ? 1 : 0)), clue = NG.lineClue(truth);
    const line = truth.map((v) => (rnd() < 0.35 ? v : -1));
    const all = placements(clue, n).filter((pl) => line.every((v, i) => v === -1 || v === pl[i]));
    const want = Array.from({ length: n }, (_, i) => (all.every((pl) => pl[i] === 1) ? 1 : all.every((pl) => pl[i] === 0) ? 0 : -1));
    const got = NG.solveLine(clue, line); lineChecks++;
    ok(got && got.join() === want.join(), `solutore di riga = forza bruta (${clue} su ${line})`);
  }
  ok(NG.solveLine([3], [-1, -1, -1, -1, -1]).join() === '-1,-1,1,-1,-1', 'riga [3] su 5: il centro è sicuro');
  ok(NG.solveLine([5], [-1, -1, -1, -1, -1]).join() === '1,1,1,1,1' && NG.solveLine([0], [-1, -1, -1]).join() === '0,0,0', 'riga piena e riga vuota');
  ok(NG.solveLine([2, 1], [1, 0, 1, -1]) === null && NG.solveLine([1, 1], [-1, 1, -1]) === null && NG.solveLine([1, 1], [-1, 0, -1, -1]) !== null, 'contraddizioni riconosciute');
  ok(NG.lineClue([0, 0, 0]).join() === '0' && NG.lineClue([1, 1, 0, 1]).join() === '2,1', 'indizi di riga');

  // independent solution counter: rows enumerated, columns tracked as (run index, current run, done)
  const countSol = (rows, cols, n, limit = 2) => {
    const rowPl = rows.map((c) => placements(c, n)), colRuns = cols.map((c) => (c[0] === 0 ? [] : c));
    let count = 0;
    const st = cols.map(() => ({ j: 0, cur: 0 })); // j = completed runs, cur = current open run length
    const rec = (r) => {
      if (count >= limit) return;
      if (r === n) { for (let c = 0; c < n; c++) { const { j, cur } = st[c]; const runs = colRuns[c]; if (cur ? (j + 1 !== runs.length || runs[j] !== cur) : j !== runs.length) return; } count++; return; }
      for (const pl of rowPl[r]) {
        const saved = st.map((x) => ({ ...x })); let good = true;
        for (let c = 0; c < n && good; c++) {
          const x = st[c], runs = colRuns[c];
          if (pl[c]) { x.cur++; if (x.j >= runs.length || x.cur > runs[x.j]) good = false; }
          else if (x.cur) { if (x.cur !== runs[x.j]) good = false; else { x.j++; x.cur = 0; } }
        }
        if (good) rec(r + 1);
        st.forEach((x, c) => { x.j = saved[c].j; x.cur = saved[c].cur; });
        if (count >= limit) return;
      }
    };
    rec(0); return count;
  };
  let motifs = 0;
  for (const Z of NG.SIZES) {
    const list = MOTIFS[Z.id], names = new Set();
    ok(list.length >= (Z.n === 5 ? 10 : 8), `${Z.id}: almeno ${Z.n === 5 ? 10 : 8} disegni (${list.length})`);
    list.forEach((m, idx) => {
      ok(!names.has(m.name), `${Z.id}: nome ripetuto ${m.name}`); names.add(m.name);
      ok(m.art.length === Z.n && m.art.every((r) => r.length === Z.n && /^[.#]+$/.test(r)), `${Z.id} ${m.name}: forma ${Z.n}×${Z.n}`);
      const p = NG.puzzleOf(Z.id, idx), fill = popc(p.grid) / (Z.n * Z.n);
      ok(fill >= 0.2 && fill <= 0.8, `${Z.id} ${m.name}: riempimento ${(fill * 100).toFixed(0)}%`);
      const r = NG.solveNono(p.rows, p.cols, Z.n);
      ok(r.solved && !r.contradiction && r.grid.every((v, i) => v === p.grid[i]), `${Z.id} ${m.name}: risolvibile per sola logica, soluzione = disegno`);
      if (Z.n <= 10) ok(countSol(p.rows, p.cols, Z.n) === 1, `${Z.id} ${m.name}: soluzione unica (contatore indipendente)`);
      else if (idx % 3 === 0) ok(countSol(p.rows, p.cols, Z.n) === 1, `${Z.id} ${m.name}: soluzione unica (contatore indipendente)`);
      motifs++;
    });
  }
  // symmetries keep the puzzle solvable, and four turns bring the picture back
  for (const Z of NG.SIZES) for (let idx = 0; idx < Math.min(4, MOTIFS[Z.id].length); idx++) for (let t = 0; t < 8; t++) {
    const p = NG.puzzleOf(Z.id, idx, t); ok(NG.solveNono(p.rows, p.cols, Z.n).solved, `${Z.id} ${p.name} simmetria ${t}: ancora risolvibile`);
  }
  { const g = NG.parseArt(MOTIFS.s5[0].art); ok(NG.transform(g, 5, 0).join() === g.join() && NG.transform(NG.transform(g, 5, 1), 5, 1).join() === g.join() && NG.transform(NG.transform(g, 5, 4), 5, 4).join() === g.join(), 'simmetrie: identità e involuzioni'); }
  // random + daily puzzles
  for (const Z of NG.SIZES) {
    for (let k = 1; k <= 12; k++) {
      const p = NG.randomPuzzle(Z.id, k * 31 + Z.n), q = NG.randomPuzzle(Z.id, k * 31 + Z.n);
      ok(p.grid.join() === q.grid.join(), `${Z.id} casuale ${k}: deterministico`);
      const r = NG.solveNono(p.rows, p.cols, Z.n); ok(r.solved && r.grid.every((v, i) => v === p.grid[i]), `${Z.id} casuale ${k}: risolvibile per logica`);
      if (Z.n <= 10) ok(countSol(p.rows, p.cols, Z.n) === 1, `${Z.id} casuale ${k}: soluzione unica`);
    }
    const a = NG.dailyPuzzle(Z.id, 20260101), b = NG.dailyPuzzle(Z.id, 20260101);
    ok(a.grid.join() === b.grid.join() && NG.solveNono(a.rows, a.cols, Z.n).solved, `${Z.id} del giorno: deterministico e risolvibile`);
    const kinds = new Set(Array.from({ length: 40 }, (_, d) => { const x = NG.dailyPuzzle(Z.id, d); return `${x.idx}.${x.t}`; })); ok(kinds.size >= 12, `${Z.id} del giorno: varietà (${kinds.size} diversi in 40 giorni)`);
  }
  // board checking helpers
  { const p = NG.puzzleOf('s5', 0), cur = Array.from(p.grid); ok(NG.satisfies(cur, 5, p.rows, p.cols), 'soluzione soddisfa gli indizi'); cur[1] = cur[1] ? 0 : 1; ok(!NG.satisfies(cur, 5, p.rows, p.cols), 'una cella sbagliata: non soddisfa');
    ok(NG.lineDone([1, 1, 0, 2, 1], [2, 1]) && !NG.lineDone([1, 0, 0, 1, 1], [2, 1]), 'riga completata (le X non contano come piene)'); }
  console.log(`${motifs} disegni verificati · ${lineChecks} righe contro forza bruta`);
}

// ------------------------------------------------------------------ Ponti (Hashiwokakero)
{
  const PT = await import('../src/rompicapo/ponti.js');
  const t1 = performance.now(); let total = 0, guessy = 0;
  for (const S of PT.SIZES) {
    for (let seed = 1; seed <= 25; seed++) {
      const p = PT.generate(S.id, seed * 104729 + 17); total++;
      // exactly ONE solution, confirmed by a fresh run of the complete solver (limit 3, so a second one would show)
      ok(PT.countSolutions(p) === 1, `ponti ${S.id} #${seed}: soluzione unica`);
      // the stored solution is valid: sums, no crossing, connected, within the grid
      const e = new PT.Ponti({ size: S.id, seed: seed * 104729 + 17 }); e.fill();
      ok(e.solved && e.nDone === e.isl.length, `ponti ${S.id} #${seed}: la soluzione risolve`);
      ok(e.edges.every((ed, ei) => !(e.v[ei] > 0 && ed.cross.some((x) => e.v[x] > 0))), `ponti ${S.id} #${seed}: nessun incrocio`);
      ok(p.islands.every((s) => s.r >= 0 && s.r < p.rows && s.c >= 0 && s.c < p.cols && s.n >= 1 && s.n <= 8), `ponti ${S.id} #${seed}: numeri 1-8 dentro la griglia`);
      if (p.guesses > 0) guessy++;
      // determinism: the same seed gives the same puzzle
      if (seed <= 3) { const q = PT.generate(S.id, seed * 104729 + 17); ok(JSON.stringify(q.islands) === JSON.stringify(p.islands) && JSON.stringify(q.sol) === JSON.stringify(p.sol), `ponti ${S.id} #${seed}: deterministico`); }
    }
  }
  ok(guessy > 0, `ponti: i livelli più duri richiedono qualche deduzione in più (${guessy}/${total} con ricerca)`);
  console.log(`ponti: ${total} mappe generate e verificate in ${((performance.now() - t1) / 1000).toFixed(1)} s`);
  // the solver itself: a hand-made ambiguous puzzle has 2 solutions, an impossible one has 0
  {
    const amb = [{ r: 0, c: 0, n: 3 }, { r: 0, c: 2, n: 3 }, { r: 2, c: 0, n: 3 }, { r: 2, c: 2, n: 3 }];
    ok(PT.solve(3, 3, amb).count === 2, 'solver: un quadrato di quattro 3 ha due soluzioni (non unico)');
    const imp = [{ r: 0, c: 0, n: 3 }, { r: 0, c: 2, n: 1 }];
    ok(PT.solve(3, 1, imp).count === 0 || PT.solve(3, 3, imp).count === 0, 'solver: impossibile = nessuna soluzione');
    const two = [{ r: 0, c: 0, n: 2 }, { r: 0, c: 3, n: 2 }];
    ok(PT.solve(4, 1, two).count === 1, 'solver: due isole con un ponte doppio');
  }
  // the engine: bridges cycle 0-1-2-0, crossings are refused, errors and hints work
  {
    const g = new PT.Ponti({ size: 'facile', seed: 42 });
    const ei = g.P.sol.findIndex((x) => x > 0), ed = g.edges[ei];
    ok(g.cycle(ei).v === 1 && g.cycle(ei).v === 2 && g.cycle(ei).v === 0, 'ponti: 0 → 1 → 2 → 0');
    g.v[ei] = 1; const cr = ed.cross[0];
    if (cr !== undefined) ok(g.cycle(cr).ok === false && g.v[cr] === 0, 'ponti: un ponte che incrocia è rifiutato'); else ok(true, 'ponti: (nessun incrocio possibile su questo bordo)');
    g.v[ei] = 0; g.hist.length = 0;
    // a wrong bridge is detected and the hint says so
    const bad = g.P.sol.findIndex((x) => x === 0); if (bad >= 0 && !g.blocked(bad)) { g.cycle(bad); ok(g.wrong().includes(bad) && g.hint().kind === 'wrong' && g.hint().edge === bad, 'ponti: ponte sbagliato riconosciuto e segnalato dall’aiuto'); g.undo(); ok(g.v[bad] === 0 && !g.wrong().length, 'ponti: annulla'); }
    // hints always lead to the solution: following them from an empty board solves it
    let steps = 0; while (!g.solved && steps < 200) { const h = g.hint(); if (!h) break; if (h.kind === 'wrong') g.set(h.edge, g.P.sol[h.edge]); else g.cycle(h.edge); steps++; }
    ok(g.solved && steps <= g.P.sol.reduce((a, b) => a + b, 0), `ponti: seguendo l’aiuto si risolve in ${steps} passi`);
    g.reset(); ok(!g.v.some((x) => x) && !g.solved, 'ponti: svuota');
    // all islands complete but not connected is not a win (two separate pairs)
    const sep = new PT.Ponti({ size: 'facile', seed: 7 }); sep.fill(); ok(sep.connected(), 'ponti: la soluzione è un unico gruppo');
  }
  // the difficulty ladder: easy boards fall to propagation alone
  { let easy = 0; for (let s = 1; s <= 20; s++) if (PT.propagationOnly(7, 7, PT.generate('facile', s * 31).islands)) easy++; ok(easy === 20, `ponti: tutte le mappe facili si risolvono per sola deduzione (${easy}/20)`); }
  // the daily: stable for a date, a real size, different seeds on different days, all seven puzzles present
  {
    const a = dailyInfo(new Date(2026, 11, 7)), b = dailyInfo(new Date(2026, 11, 7)), c = dailyInfo(new Date(2026, 11, 8));
    ok(a.ponti.seed === b.ponti.seed && a.ponti.size === b.ponti.size && a.ponti.seed !== c.ponti.seed, 'ponti: sfida del giorno stabile per data');
    const wk = new Set(); for (let k = 0; k < 7; k++) wk.add(dailyInfo(new Date(2026, 0, 4 + k)).ponti.size); ok(wk.size === 3 && [...wk].every((x) => PT.SIZE[x]), `ponti: la settimana usa le tre difficoltà (${[...wk]})`);
    const gd = PT.generate(a.ponti.size, a.ponti.seed), gd2 = PT.generate(a.ponti.size, a.ponti.seed); ok(PT.countSolutions(gd) === 1 && JSON.stringify(gd.sol) === JSON.stringify(gd2.sol), 'ponti: il puzzle del giorno è unico e uguale per tutti');
  }
}

// ------------------------------------------------------------------ games left half way, hints, touch
section('Partite lasciate a metà');
{
  const PT = await import('../src/rompicapo/ponti.js');
  // campo minato: play, save, load (through JSON, as localStorage does), go on and win with the same board
  for (const size of ['piccolo', 'medio', 'grande']) {
    const g = new MS.Mines({ size, seed: 77 }); ok(g.save() === null, `campo ${size}: niente da salvare prima del primo tocco`);
    g.reveal(30); const m0 = g.nextMoves(); (m0.mine || []).slice(0, 2).forEach((i) => g.flag(i));
    const h = MS.Mines.load(JSON.parse(JSON.stringify({ ...g.save(), size, seed: 77 })));
    ok(h.revealed.join() === g.revealed.join() && h.flags.join() === g.flags.join() && h.mines.join() === g.mines.join() && h.left === g.left && h.nRevealed === g.nRevealed, `campo ${size}: ripreso identico`);
    const known = new Set(); let guard = 0; while (h.state === 'playing' && guard++ < 2000) { const d = h.nextMoves(known); d.mine.forEach((i) => known.add(i)); d.safe.forEach((i) => { if (h.flags[i]) h.flag(i); h.reveal(i); }); if (!d.safe.length && !d.mine.length) break; }
    ok(h.state === 'won', `campo ${size}: la partita ripresa si vince`);
  }
  { let threw = false; try { MS.Mines.load({ size: 'piccolo', seed: 1, mines: '01', rev: '', flags: '' }); } catch { threw = true; } ok(threw, 'campo: un salvataggio rovinato non viene accettato'); }
  // ponti: the same, plus the undo of «Svuota» and the neighbour in a direction
  {
    const g = new PT.Ponti({ size: 'medio', seed: 9 }); g.P.sol.forEach((x, ei) => { if (ei % 2) for (let k = 0; k < x; k++) g.cycle(ei); });
    const h = new PT.Ponti({ size: 'medio', seed: 9 }); ok(h.load(JSON.parse(JSON.stringify(g.save()))) && h.v.join() === g.v.join(), 'ponti: ripreso identico');
    ok(!new PT.Ponti({ size: 'facile', seed: 9 }).load(g.save()), 'ponti: un salvataggio di un’altra mappa non viene accettato');
    const before = g.v.join(); g.reset(); ok(!g.v.some((x) => x), 'ponti: svuota'); g.undo(); ok(g.v.join() === before, 'ponti: «Annulla» dopo «Svuota» rimette i ponti');
    ok(g.isl.every((_, i) => [[1, 0], [-1, 0], [0, 1], [0, -1]].every(([dx, dy]) => { const j = g.toward(i, dx, dy); if (j < 0) return true; const a = g.isl[i], b = g.isl[j]; return g.edgeOf(i, j) >= 0 && (dx ? a.r === b.r && Math.sign(b.c - a.c) === dx : a.c === b.c && Math.sign(b.r - a.r) === dy); })), 'ponti: vicino in una direzione');
  }
  // nonogrammi: following the hints alone solves every drawing, and each one is proved by the line it names
  {
    let solved = 0, proved = 0, all = 0;
    for (const Z of NG.SIZES) for (let k = 0; k < 6; k++) {
      const P = NG.puzzleOf(Z.id, k), cur = new Uint8Array(Z.n * Z.n); let guard = 0;
      while (!NG.satisfies(cur, Z.n, P.rows, P.cols) && guard++ < 400) { const h = NG.nextHint(cur, P); if (!h || h.wrong) break; all++; if (h.line) proved++; if (!P.grid[h.i]) break; cur[h.i] = 1; }
      if (NG.satisfies(cur, Z.n, P.rows, P.cols)) solved++;
    }
    ok(solved === 18, `nonogrammi: seguendo l’aiuto si finisce (${solved}/18)`); ok(proved === all, `nonogrammi: ogni aiuto è dimostrato da una riga o colonna (${proved}/${all})`);
    const P = NG.puzzleOf('s5', 0), cur = new Uint8Array(25), bad = P.grid.findIndex((v) => !v); cur[bad] = 1; const h = NG.nextHint(cur, P); ok(h.wrong && h.i === bad, 'nonogrammi: prima l’errore da correggere');
  }
  // mattoncini: dragging down follows the soft drop's rules
  { const b = new Blocks({ seed: 3 }); const y = b.cur.y; b.rotate(1); ok(b.softStep() && b.cur.y === y + 1 && b.score === 1 && !b.lastRot, 'mattoncini: un passo giù col dito'); while (b.softStep()); ok(b.onGround() && b.pieces === 0, 'mattoncini: il dito non blocca il pezzo'); }
}

console.log(`\n${checks - fails}/${checks} controlli ok · ${((performance.now() - t0) / 1000).toFixed(1)} s`);
process.exit(fails ? 1 : 0);
