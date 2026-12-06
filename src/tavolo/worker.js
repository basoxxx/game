// Tavolo Baso — the computer opponents think here, off the main thread (chess engine, draughts, four in a row, reversi, mulino).
import { chooseMove, hintMove, positionFrom, mateKeys } from './chess/ai.js';
import { chooseDama, searchDama } from './dama/core.js';
import { chooseFour, searchFour } from './four/core.js';
import { chooseReversi, searchReversi } from './reversi/core.js';
import { cpuAction, hintAction } from './backgammon/core.js';
import { chooseMulino, searchMulino, moveKey, newMulino } from './mulino/core.js';

export function solve(job) {
  const { kind } = job;
  if (kind === 'chess') return chooseMove(job);
  if (kind === 'chess-hint') return hintMove(job);
  if (kind === 'chess-mate') { const p = positionFrom(job.startFen, job.history); return mateKeys(p, job.n).map((m) => p.uci(m)); }
  if (kind === 'dama') { const st = { b: Int8Array.from(job.b), side: job.side, quiet: 0, hist: [] }; return job.hint ? searchDama(st, { depth: 30, ms: 600 }) : chooseDama(st, job.level); }
  if (kind === 'four') { const s = { cells: Int8Array.from(job.cells), h: Int8Array.from(job.h), turn: job.turn, moves: job.moves.slice() }; return job.hint ? searchFour(s, { depth: 42, ms: 600 }).col : chooseFour(s, job.level); }
  if (kind === 'reversi') { const s = { b: Int8Array.from(job.b), turn: job.turn, moves: [], hist: [], passes: [] }; return job.hint ? searchReversi(s, { depth: 12, ms: 600, endgame: 12 }).sq : chooseReversi(s, job.level); }
  if (kind === 'mulino') {
    const s = newMulino(); s.pts = Int8Array.from(job.pts); s.turn = job.turn; s.hand = job.hand.slice(); s.quiet = job.quiet || 0;
    for (const k of job.seen || []) s.seen.set(k[0], k[1]);
    const m = job.hint ? searchMulino(s, { depth: 8, ms: 600 }).move : chooseMulino(s, job.level);
    return m ? moveKey(m) : null;
  }
  if (kind === 'backgammon') return job.hint ? hintAction(job.moves) : cpuAction(job.moves, job.level);
  throw new Error('lavoro sconosciuto ' + kind);
}
if (typeof self !== 'undefined' && typeof window === 'undefined' && typeof self.postMessage === 'function') {
  self.onmessage = (e) => {
    const { id, job } = e.data || {};
    try { self.postMessage({ id, ok: true, r: solve(job) }); } catch (err) { self.postMessage({ id, ok: false, err: String(err?.message || err) }); }
  };
}
