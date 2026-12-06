// Tavolo Baso · online rules for the turn games (pure, no DOM): the host validates every move against the
// real rules before it reaches the other player. Shared state: { moves: [encoded…], end: null | { resign: c } }.
// Colours are 0 (moves first: White / player 1) and 1; cfg.hostC is the host's colour, the guest has the other.
// Encoded moves: four = column 0-6, chess = UCI ('e2e4', 'e7e8q'), dama = 'path-…:caps.…'.
import { createTurns } from '../net/turns.js';
import { newFour, drop, canPlay, status as fourStatus } from './four/core.js';
import { Position, START_FEN } from './chess/core.js';
import { initial, legalMoves, play as damaPlay, status as damaStatus } from './dama/core.js';
import * as RV from './reversi/core.js';
import * as MU from './mulino/core.js';
import * as BG from './backgammon/core.js';
import { SIZE, FLEET, fleetValid, fire, allSunk } from './navale/core.js';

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
// Reversi: moves are square indices 0-63 (a forced pass is implicit, so the side to move comes from the rules,
// not from the parity of the list). Mulino: moveKey strings ('p5', '5-9', '5-9x12'; the removal is part of the move).
const rvReplay = (moves) => { const s = RV.newReversi(); for (const m of moves) if (!Number.isInteger(m) || !RV.play(s, m)) return null; return s; };
const muReplay = (moves) => { const s = MU.startMulino(); for (const k of moves) { const m = typeof k === 'string' && MU.findMove(s, k); if (!m) return null; MU.play(s, m); } return s; };
RULES.reversi = {
  turn: (moves) => { const s = rvReplay(moves); return !s || RV.status(s).over ? 0 : s.turn - 1; },
  check(moves, sq) {
    const s = rvReplay(moves); if (!s) return 'Partita non valida';
    if (RV.status(s).over) return 'La partita è finita';
    return Number.isInteger(sq) && sq >= 0 && sq < 64 && RV.flipsAt(s.b, sq, s.turn).length ? true : 'Mossa non valida';
  },
};
RULES.mulino = {
  turn: (moves) => { const s = muReplay(moves); return !s || MU.status(s).over ? 0 : s.turn - 1; },
  check(moves, k) {
    const s = muReplay(moves); if (!s) return 'Partita non valida';
    if (MU.status(s).over) return 'La partita è finita';
    return typeof k === 'string' && MU.findMove(s, k) ? true : 'Mossa non valida';
  },
};
// Backgammon: tokens (src/tavolo/backgammon/core.js): the first one carries the seed of the dice, then rolls, doubling
// cube answers and single checker steps; the side to act comes from replaying the list (a turn is many tokens).
RULES.backgammon = {
  turn: (moves) => BG.turnColour(moves),
  check(moves, t) {
    const s = BG.replay(moves); if (!s) return 'Partita non valida';
    if (s.result) return 'La partita è finita';
    return typeof t === 'string' && BG.legalToken(s, t) ? true : 'Mossa non valida';
  },
};
export const seatOfColor = (cfg, c) => (c === cfg.hostC ? 0 : 1);
export const colorOfSeat = (cfg, seat) => (seat === 0 ? cfg.hostC : 1 - cfg.hostC);

// cfg: { game, hostC }. cb: { onState(state, info), onReject(msg) }
export function tavoloTurns(room, cfg, cb) {
  const R = RULES[cfg.game];
  return createTurns(room, {
    turn: (s) => (s.end ? null : seatOfColor(cfg, R.turn ? R.turn(s.moves) : s.moves.length % 2)),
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

// ── Battaglia navale online: hidden information, so the host holds BOTH fleets and every seat only gets
// view(state, seat): its own sea (ships + shots received) and, of the enemy sea, the shots and the sunk
// ships (all of them once the game is over). Colours: 0 fires first. Moves: { place: [ships] } (once, while
// placing), { shot: [x, y] } on your turn, { resign: c }. A hit names the ship only when it sinks.
export const newNavaleState = () => ({ phase: 'place', fleets: [null, null], seas: [null, null], turn: 0, winner: null, end: null, shots: [0, 0], hits: [0, 0], last: null, n: 0 });
const plainSea = (ships) => ({ ships: ships.map((s) => ({ ...s, hits: 0, sunk: false })), shots: Array(SIZE * SIZE).fill(0), count: 0 });
export function navaleFleetOk(ships, noTouch) {
  if (!Array.isArray(ships) || ships.length !== FLEET.length) return false;
  const ids = new Set();
  for (const s of ships) {
    const f = FLEET.find((q) => q.id === s?.id);
    if (!f || ids.has(f.id) || s.len !== f.len || (s.dir !== 0 && s.dir !== 1) || !Number.isInteger(s.x) || !Number.isInteger(s.y)) return false;
    ids.add(f.id);
  }
  return fleetValid(ships, noTouch);
}
export function navaleView(s, c) {
  const o = 1 - c, en = s.seas[o];
  const last = s.last && { ...s.last, ship: s.last.result === 'sunk' ? s.last.ship : null };
  return { phase: s.phase, turn: s.turn, winner: s.winner, end: s.end, shots: s.shots.slice(), hits: s.hits.slice(), n: s.n, last, me: c,
    placed: s.fleets.map(Boolean), mine: s.seas[c] || null, fleet: s.fleets[c] || null,
    enemy: en ? { shots: en.shots, ships: en.ships.filter((x) => x.sunk || s.phase === 'over') } : null };
}
// cfg: { game: 'navale', hostC, noTouch, again }
export function navaleTurns(room, cfg, cb) {
  const noTouch = cfg.noTouch !== false;
  return createTurns(room, {
    turn: (s) => (s.phase === 'battle' ? seatOfColor(cfg, s.turn) : null),
    anyTurn: (mv) => mv?.resign != null || mv?.place != null,
    validate(s, mv, seat) {
      const c = colorOfSeat(cfg, seat);
      if (mv?.resign != null) return s.phase === 'over' ? 'La partita è finita' : mv.resign === c || 'Mossa non valida';
      if (mv?.place) { if (s.phase !== 'place' || s.fleets[c]) return 'Flotta già schierata'; return navaleFleetOk(mv.place, noTouch) || 'Flotta non valida'; }
      if (Array.isArray(mv?.shot)) {
        const [x, y] = mv.shot;
        if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= SIZE || y >= SIZE) return 'Mossa non valida';
        return s.seas[1 - c].shots[x + y * SIZE] ? 'Lì hai già sparato' : true;
      }
      return 'Mossa non valida';
    },
    apply(s, mv, seat) {
      const c = colorOfSeat(cfg, seat); s.n++;
      if (mv.resign != null) { s.phase = 'over'; s.winner = 1 - c; s.end = { resign: c }; s.last = null; return s; }
      if (mv.place) {
        const ships = mv.place.map(({ id, len, dir, x, y }) => ({ id, len, dir, x, y }));
        s.fleets[c] = ships; s.seas[c] = plainSea(ships);
        if (s.fleets[0] && s.fleets[1]) { s.phase = 'battle'; s.turn = 0; }
        return s;
      }
      const [x, y] = mv.shot, sea = s.seas[1 - c], r = fire(sea, x, y);
      s.shots[c]++; if (r.result !== 'miss') s.hits[c]++;
      s.last = { c, x, y, result: r.result, ship: r.ship ? { ...r.ship } : null, n: s.n };
      if (allSunk(sea)) { s.phase = 'over'; s.winner = c; }
      else if (r.result === 'miss' || !cfg.again) s.turn = 1 - c;
      return s;
    },
    view: (s, seat) => navaleView(s, colorOfSeat(cfg, seat)),
    onState: cb.onState, onReject: cb.onReject,
  });
}
