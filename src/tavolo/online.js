// Tavolo Baso · online rules for the turn games (pure, no DOM): the host validates every move against the
// real rules before it reaches the other player. Shared state: { moves: [encoded…], end: null | { resign: c } }.
// Colours are 0 (moves first: White / player 1) and 1; cfg.hostC is the host's colour, the guest has the other.
// Encoded moves: four = column 0-6, chess = UCI ('e2e4', 'e7e8q'), dama = 'path-…:caps.…'.
import { createTurns } from '../net/turns.js';
import { newFour, drop, canPlay, status as fourStatus } from './four/core.js';
import { Position, START_FEN } from './chess/core.js';
import { initial, legalMoves, play as damaPlay, status as damaStatus } from './dama/core.js';

export const damaKey = (m) => m.path.join('-') + ':' + m.caps.join('.');
export const RULES = {
  four: {
    check(moves, c) {
      const s = newFour();
      for (const x of moves) drop(s, x);
      if (fourStatus(s).over) return 'La partita è finita';
      return Number.isInteger(c) && canPlay(s, c) ? true : 'Colonna piena';
    },
  },
  chess: {
    check(moves, u) {
      const p = new Position(START_FEN);
      for (const x of moves) { const m = p.parse(x); if (!m) return 'Partita non valida'; p.make(m); }
      if (p.status().over) return 'La partita è finita';
      return typeof u === 'string' && /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(u) && p.parse(u) ? true : 'Mossa non valida';
    },
  },
  dama: {
    check(moves, k) {
      const st = initial();
      for (const x of moves) { const m = legalMoves(st).find((q) => damaKey(q) === x); if (!m) return 'Partita non valida'; damaPlay(st, m); }
      if (damaStatus(st).over) return 'La partita è finita';
      return legalMoves(st).some((q) => damaKey(q) === k) ? true : 'Mossa non valida';
    },
  },
};
export const seatOfColor = (cfg, c) => (c === cfg.hostC ? 0 : 1);
export const colorOfSeat = (cfg, seat) => (seat === 0 ? cfg.hostC : 1 - cfg.hostC);

// cfg: { game, hostC }. cb: { onState(state, info), onReject(msg) }
export function tavoloTurns(room, cfg, cb) {
  const R = RULES[cfg.game];
  return createTurns(room, {
    turn: (s) => (s.end ? null : seatOfColor(cfg, s.moves.length % 2)),
    anyTurn: (mv) => mv?.resign != null,
    validate(s, mv, seat) {
      if (mv?.resign != null) return s.end ? 'La partita è finita' : mv.resign === colorOfSeat(cfg, seat) || 'Mossa non valida';
      return R.check(s.moves, mv?.m);
    },
    apply(s, mv) { if (mv.resign != null) s.end = { resign: mv.resign }; else s.moves.push(mv.m); return s; },
    onState: cb.onState, onReject: cb.onReject,
  });
}
export const newOnlineState = () => ({ moves: [], end: null });
