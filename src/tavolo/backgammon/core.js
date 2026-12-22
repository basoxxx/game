// Tavolo Baso · Backgammon (tavola reale) — pure rules + the computer, no DOM.
// Two players, 15 checkers each, two dice. Player 1 (White) moves from point 24 down to 1 and bears off from
// its home board (1-6); player 2 moves the other way (1 → 24). Board `b[1..24]` is signed: >0 player 1
// checkers, <0 player 2 checkers. A single hit checker goes to the bar and must come back in first.
// Optional doubling cube (1-64, standard rules without Crawford/Jacoby). Game result: 1 / 2 (gammon) /
// 3 (backgammon) times the cube.
//
// The whole game is a list of TOKENS (the shared move list online, the save format, the AI input):
//   's<seed>.<cube 0|1>' first token (the dice come from the seed: nothing hidden in backgammon)
//   'r' roll · 'd' double · 't' take · 'p' pass (drop) · '<from>><to>/<die>' one checker, from = 'b' (bar) | 1-24
//   and to = 'o' (off) | 1-24, both in the MOVER's own numbering (24 = its farthest point, 1 = its last).
// A turn ends by itself when the dice are used up or nothing can be played.
export const BG_LEVELS = [
  { id: 0, name: 'Principiante', sub: 'gioca d’istinto, senza guardare i rischi' },
  { id: 1, name: 'Esperto', sub: 'conteggio punti, blocchi e tiri scoperti' },
  { id: 2, name: 'Maestro', sub: 'guarda anche i dadi dell’avversario (expectimax)' },
];
const START = (() => { const b = Array(26).fill(0); b[24] = 2; b[13] = 5; b[8] = 3; b[6] = 5; b[1] = -2; b[12] = -5; b[17] = -3; b[19] = -5; return b; })();

// ── dice from a seed (deterministic and shared, so every device replays the same game)
function hash(a, b) { let h = (Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x7f4a7c15, 0xc2b2ae35)) >>> 0; h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d) >>> 0; h ^= h >>> 12; h = Math.imul(h, 0x297a2d39) >>> 0; h ^= h >>> 15; return h >>> 0; }
export const rollDice = (seed, n) => [(hash(seed, n * 2) % 6) + 1, (hash(seed, n * 2 + 1) % 6) + 1];

// ── board helpers in the mover's own numbering
const rel = (p, r) => (p === 1 ? r : 25 - r); // own point r -> absolute point
export const cnt = (L, p, r) => (p === 1 ? L.b[r] : -L.b[25 - r]); // >0 own, <0 enemy
const add = (L, p, r, d) => { if (p === 1) L.b[r] += d; else L.b[25 - r] -= d; };
const lite = (s) => ({ b: s.b.slice(), bar: s.bar.slice(), off: s.off.slice() });
export const pips = (L, p) => { let n = L.bar[p] * 25; for (let r = 1; r <= 24; r++) { const c = cnt(L, p, r); if (c > 0) n += c * r; } return n; };
const allHome = (L, p) => { if (L.bar[p]) return false; for (let r = 7; r <= 24; r++) if (cnt(L, p, r) > 0) return false; return true; };

// every single-checker step for die d: { from (25 = bar), to (0 = off), die, hit }
export function stepsFor(L, p, d) {
  const out = [];
  if (L.bar[p] > 0) { const to = 25 - d, c = cnt(L, p, to); if (c >= -1) out.push({ from: 25, to, die: d, hit: c === -1 }); return out; }
  const home = allHome(L, p);
  let top = 0; for (let r = 24; r >= 1; r--) if (cnt(L, p, r) > 0) { top = r; break; }
  for (let r = 24; r >= 1; r--) {
    if (cnt(L, p, r) <= 0) continue;
    const to = r - d;
    if (to >= 1) { const c = cnt(L, p, to); if (c >= -1) out.push({ from: r, to, die: d, hit: c === -1 }); }
    else if (home && (to === 0 || r === top)) out.push({ from: r, to: 0, die: d, hit: false });
  }
  return out;
}
function applyStep(L, p, st) {
  if (st.from === 25) L.bar[p]--; else add(L, p, st.from, -1);
  if (st.to === 0) { L.off[p]++; return; }
  if (cnt(L, p, st.to) === -1) { add(L, p, st.to, 1); L.bar[3 - p]++; } // the lone enemy checker goes to the bar
  add(L, p, st.to, 1);
}
export const key = (L) => L.b.join(',') + '|' + L.bar[1] + L.bar[2] + '|' + L.off[1] + L.off[2];
export const tokenOf = (st) => `${st.from === 25 ? 'b' : st.from}>${st.to === 0 ? 'o' : st.to}/${st.die}`;
const TOK = /^(b|\d{1,2})>(o|\d{1,2})\/([1-6])$/;
export function parseStep(t) { const m = TOK.exec(t); if (!m) return null; return { from: m[1] === 'b' ? 25 : +m[1], to: m[2] === 'o' ? 0 : +m[2], die: +m[3] }; }

// every maximal sequence of steps from `L` with the dice in `left`: [{ steps, L }] (rules: use as many dice as
// possible; if only one can be played, the larger one when possible)
export function sequences(L, p, left) {
  const found = []; let max = 0;
  const dice = [...new Set(left)];
  const walk = (cur, rest, path) => {
    let any = false;
    for (const d of dice) {
      const i = rest.indexOf(d); if (i < 0) continue;
      const rr = rest.slice(); rr.splice(i, 1);
      for (const st of stepsFor(cur, p, d)) { any = true; const nx = lite(cur); applyStep(nx, p, st); walk(nx, rr, [...path, st]); }
    }
    if (!any) { if (path.length > max) max = path.length; found.push({ steps: path, L: cur }); }
  };
  walk(L, left.slice(), []);
  let list = found.filter((f) => f.steps.length === max);
  if (max === 1 && left.length === 2 && left[0] !== left[1]) {
    const big = Math.max(...left);
    if (list.some((f) => f.steps[0].die === big)) list = list.filter((f) => f.steps[0].die === big);
  }
  return max === 0 ? [] : list;
}
// the legal first steps (distinct) from a state with dice left
export function legalSteps(L, p, left) {
  const seen = new Set(), out = [];
  for (const f of sequences(L, p, left)) { const st = f.steps[0], k = tokenOf(st); if (!seen.has(k)) { seen.add(k); out.push(st); } }
  return out;
}
// all distinct complete turns (resulting positions) with the steps that make them
export function turnsOf(L, p, left) {
  const m = new Map();
  for (const f of sequences(L, p, left)) { const k = key(f.L); if (!m.has(k)) m.set(k, f); }
  return [...m.values()];
}

// ── the game
const tok0 = (seed, cube) => `s${seed >>> 0}.${cube ? 1 : 0}`;
export const newToken = (seed = (Math.random() * 4294967296) >>> 0, cube = false) => tok0(seed, cube);
export function newGame(token) {
  const m = /^s(\d+)\.([01])$/.exec(token || ''); if (!m) return null;
  const seed = +m[1] >>> 0, s = { b: START.slice(), bar: [0, 0, 0], off: [0, 0, 0], turn: 1, phase: 'move', dice: null, left: [], rollN: 0, seed, cubeOn: m[2] === '1', cube: 1, owner: 0, doubler: 0, moves: [token], hist: [], result: null, passed: null, ts: 1 };
  let d;
  do { d = rollDice(seed, s.rollN++); } while (d[0] === d[1]);
  s.turn = d[0] > d[1] ? 1 : 2; s.dice = [Math.max(...d), Math.min(...d)]; s.left = s.dice.slice(); s.opening = true;
  endIfStuck(s);
  return s;
}
export function cloneGame(s) { return { ...s, b: s.b.slice(), bar: s.bar.slice(), off: s.off.slice(), left: s.left.slice(), dice: s.dice && s.dice.slice(), moves: s.moves.slice(), hist: [], result: s.result && { ...s.result }, passed: s.passed && { ...s.passed } }; }
export const canDouble = (s) => s.cubeOn && s.phase === 'pre' && !s.result && s.cube < 64 && (s.owner === 0 || s.owner === s.turn);
export function legalTokens(s) {
  if (s.result) return [];
  if (s.phase === 'pre') return canDouble(s) ? ['r', 'd'] : ['r'];
  if (s.phase === 'offer') return ['t', 'p'];
  return legalSteps(s, s.turn, s.left).map(tokenOf);
}
const nextTurn = (s) => { s.turn = 3 - s.turn; s.phase = 'pre'; s.dice = null; s.left = []; s.opening = false; };
function endIfStuck(s) {
  if (s.result || s.phase !== 'move') return;
  if (!s.left.length || !legalSteps(s, s.turn, s.left).length) { if (s.left.length) s.passed = { p: s.turn, dice: s.dice && s.dice.slice() }; const p = s.turn; nextTurn(s); s.last = p; }
}
function finish(s, winner, why) {
  const loser = 3 - winner; let kind = 'single', mult = 1;
  if (why === 'win') {
    if (s.off[loser] === 0) {
      kind = 'gammon'; mult = 2;
      // backgammon: the loser still has a checker on the bar or in the winner's home board (the points the loser started on)
      let bg = s.bar[loser] > 0;
      for (let r = 19; r <= 24 && !bg; r++) if (cnt(s, loser, r) > 0) bg = true; // the winner's home = the loser's 19-24
      if (bg) { kind = 'backgammon'; mult = 3; }
    }
  } else { kind = why; }
  s.result = { winner, kind, mult, pts: why === 'drop' ? s.cube : s.cube * mult, cube: s.cube, why }; s.phase = 'over'; s.turn = winner;
}
export function legalToken(s, t) { return legalTokens(s).includes(t); }
// play one token (must be legal); returns the state (mutated)
export function play(s, t) {
  if (!legalToken(s, t)) throw new Error('backgammon: mossa illegale ' + t);
  const p = s.turn;
  if (t === 'r') {
    s.dice = rollDice(s.seed, s.rollN++); s.left = s.dice[0] === s.dice[1] ? [s.dice[0], s.dice[0], s.dice[0], s.dice[0]] : s.dice.slice(); s.phase = 'move'; s.passed = null; s.ts = s.moves.length + 1; s.hist = [];
    s.moves.push(t); endIfStuck(s); return s;
  }
  if (t === 'd') { s.phase = 'offer'; s.doubler = p; s.turn = 3 - p; s.moves.push(t); return s; }
  if (t === 't') { s.cube *= 2; s.owner = s.turn; s.turn = s.doubler; s.phase = 'pre'; s.moves.push(t); return s; }
  if (t === 'p') { s.moves.push(t); finish(s, s.doubler, 'drop'); return s; }
  const st = parseStep(t);
  s.hist.push({ b: s.b.slice(), bar: s.bar.slice(), off: s.off.slice(), left: s.left.slice(), passed: s.passed });
  applyStep(s, p, st);
  const i = s.left.indexOf(st.die); s.left.splice(i, 1);
  s.moves.push(t); s.passed = null;
  if (s.off[p] === 15) { finish(s, p, 'win'); return s; }
  endIfStuck(s);
  return s;
}
// take back the last checker step of the current turn
export function undoStep(s) {
  if (s.phase !== 'move' || !s.hist.length) return false;
  const h = s.hist.pop(); s.b = h.b; s.bar = h.bar; s.off = h.off; s.left = h.left; s.passed = h.passed; s.moves.pop(); return true;
}
// the token list as it was right after the last roll with which player p moved (null when there is none): taking
// back a finished turn. The dice come from the seed, so rolling again gives the same ones.
export function beforeTurn(moves, p) {
  const s = newGame(moves[0]); if (!s) return null;
  let roll = s.turn === p ? 1 : 0, cut = 0;
  for (let i = 1; i < moves.length; i++) {
    const t = moves[i], who = s.turn;
    if (t === 'r') roll = who === p ? i + 1 : 0;
    else if (who === p && roll && parseStep(t)) cut = roll;
    play(s, t);
  }
  return cut ? moves.slice(0, cut) : null;
}
let memo = null; // the last replay: the next one (one token longer, online validation) continues from it
export function replay(tokens) {
  let s, from = 1;
  if (memo && memo.t.length <= tokens.length && memo.t.every((x, i) => x === tokens[i])) { s = cloneGame(memo.s); from = memo.t.length; }
  else s = newGame(tokens[0]);
  if (!s) return null;
  try { for (let i = from; i < tokens.length; i++) play(s, tokens[i]); } catch { return null; }
  memo = { t: tokens.slice(), s: cloneGame(s) };
  return s;
}
export const status = (s) => (s.result ? { over: true, winner: s.result.winner, ...s.result } : { over: false });
export const turnColour = (moves) => { const s = replay(moves); return !s || s.result ? 0 : s.turn - 1; };
export function resignResult(s, loser) { const t = cloneGame(s); finish(t, 3 - loser, 'abbandono'); t.result.pts = Math.max(1, s.cube); return t.result; }

// ── evaluation (from player p's side, positive = good)
const SHOT = [0, 11, 12, 14, 15, 15, 17, 6, 6, 5, 3, 2, 3]; // rolls (of 36) that hit a blot at distance 1..12 (direct, ignoring blocks)
export function evaluate(L, p, quiet = false) {
  const q = 3 - p;
  const mine = pips(L, p), his = pips(L, q);
  let sc = (his - mine) * 1.0;
  // contact: my farthest checker is beyond his farthest one (own numbering mirrored)
  let myTop = L.bar[p] ? 25 : 0, hisTop = L.bar[q] ? 25 : 0;
  for (let r = 24; r >= 1 && !myTop; r--) if (cnt(L, p, r) > 0) myTop = r;
  for (let r = 24; r >= 1 && !hisTop; r--) if (cnt(L, q, r) > 0) hisTop = r;
  const contact = myTop + hisTop > 25; // my top checker and his top checker still have to cross
  sc += (L.off[p] - L.off[q]) * 2;
  if (!contact) return sc;
  // his checker positions in my numbering: his own point r' is my 25 - r'
  const hisAt = []; for (let r = 1; r <= 24; r++) { const c = cnt(L, q, r); if (c > 0) hisAt.push(25 - r); }
  if (L.bar[q]) hisAt.push(0);
  let run = 0, best = 0;
  for (let r = 1; r <= 24; r++) {
    const c = cnt(L, p, r);
    if (c >= 2) { sc += r <= 6 ? 4.5 : r <= 12 ? 3.5 : 2; run++; best = Math.max(best, run); if (c > 4) sc -= (c - 4) * 1.2; } else run = 0;
    if (c === 1) {
      let shots = 0;
      for (const h of hisAt) { const d = r - h; if (d >= 1 && d <= 12) shots = Math.max(shots, SHOT[d]); }
      if (L.bar[q]) { const d = r; if (d <= 6) shots = Math.max(shots, SHOT[d] + 4); }
      if (quiet) sc -= 0.3; // after the enemy's reply it is my turn: blots can still be covered
      else if (shots) sc -= (shots / 36) * (30 - r + (r <= 6 ? 8 : 0));
      else sc -= 0.6;
    }
  }
  sc += best * best * 0.9;
  // enemy blots are worth hitting; his bar checkers cost him tempo; my own bar is bad
  sc += L.bar[q] * 12 - L.bar[p] * 12;
  // my home-board strength blocks his entry
  let block = 0; for (let r = 1; r <= 6; r++) if (cnt(L, p, r) >= 2) block++;
  sc += L.bar[q] * block * 3;
  // his blots in reach of my checkers
  for (let r = 1; r <= 24; r++) if (cnt(L, q, r) === 1) { const mr = 25 - r; let sh = 0; for (let x = mr + 1; x <= 24; x++) if (cnt(L, p, x) > 0) { const d = x - mr; if (d <= 12) sh = Math.max(sh, SHOT[d]); } sc += (sh / 36) * 6; }
  return sc;
}
const ALL_ROLLS = []; for (let a = 1; a <= 6; a++) for (let b = a; b <= 6; b++) ALL_ROLLS.push({ d: [a, b], w: a === b ? 1 : 2 });
// the value of position L (just after p's turn) with the enemy about to roll: expectation over his rolls of
// his best reply (by my static evaluation of the result)
function afterEnemy(L, p) {
  const q = 3 - p; let tot = 0;
  for (const { d, w } of ALL_ROLLS) {
    const left = d[0] === d[1] ? [d[0], d[0], d[0], d[0]] : d;
    const outs = turnsOf(L, q, left);
    let bestV = -Infinity, val = 0;
    if (!outs.length) val = evaluate(L, p, true);
    else for (const o of outs) { const v = evaluate(o.L, q); if (v > bestV) { bestV = v; val = evaluate(o.L, p, true); } } // he plays what is best for HIM
    tot += val * w;
  }
  return tot / 36;
}
// the AI plays one complete turn: returns the step tokens. level 0 noisy, 1 static evaluation, 2 expectimax (2-ply on the best candidates)
export function chooseTurn(s, level = 1, rnd = Math.random) {
  const p = s.turn, outs = turnsOf(s, p, s.left);
  if (!outs.length) return [];
  if (outs.length === 1) return outs[0].steps.map(tokenOf);
  let scored = outs.map((o) => ({ o, v: evaluate(o.L, p) }));
  if (level === 0) { scored.forEach((x) => { x.v += (rnd() - 0.5) * 70; }); }
  scored.sort((a, b) => b.v - a.v);
  if (level >= 2) {
    const top = scored.slice(0, 10);
    for (const x of top) x.v = afterEnemy(x.o.L, p) * 0.4 + x.v * 0.6;
    top.sort((a, b) => b.v - a.v); scored = top;
  }
  return scored[0].o.steps.map(tokenOf);
}
// a doubling decision from my numbers: race lead and contact (very simple, in the spirit of the 8-12-16 rule)
export function wantsDouble(s, p, level = 1) {
  if (!canDouble(s) || s.turn !== p) return false;
  const lead = pips(s, 3 - p) - pips(s, p), mine = pips(s, p);
  const ratio = lead / Math.max(1, mine);
  const need = level >= 2 ? 0.09 : 0.12;
  return ratio >= need && ratio < (level >= 2 ? 0.2 : 0.18) && lead >= 8; // a bigger lead: play on, the other side would drop
}
export function takesDouble(s, p, level = 1) {
  const q = 3 - p, deficit = pips(s, p) - pips(s, q), his = pips(s, q);
  const ratio = deficit / Math.max(1, his);
  const limit = level >= 2 ? 0.22 : level === 1 ? 0.2 : 0.3;
  if (level === 0) return ratio < limit || Math.random() < 0.3;
  return ratio < limit && !(s.bar[p] > 1);
}
// what the computer does with the token list `moves`: ['r'] | ['d'] | ['t'] | ['p'] | [steps...]
export function cpuAction(moves, level = 1, rnd = Math.random) {
  const s = replay(moves); if (!s || s.result) return [];
  if (s.phase === 'offer') return [takesDouble(s, s.turn, level) ? 't' : 'p'];
  if (s.phase === 'pre') return [wantsDouble(s, s.turn, level) && level > 0 ? 'd' : 'r'];
  return chooseTurn(s, level, rnd);
}
export function hintAction(moves) {
  const s = replay(moves); if (!s || s.result) return null;
  if (s.phase === 'move') return chooseTurn(s, 2)[0] || null;
  if (s.phase === 'offer') return takesDouble(s, s.turn, 2) ? 't' : 'p';
  return wantsDouble(s, s.turn, 2) ? 'd' : 'r';
}
// text for the move list: '24/18 13/11' style per step
export const stepText = (t) => { const st = parseStep(t); if (!st) return t === 'r' ? 'tira' : t === 'd' ? 'raddoppia' : t === 't' ? 'accetta' : t === 'p' ? 'rifiuta' : t.startsWith('s') ? 'inizio' : t; return `${st.from === 25 ? 'bar' : st.from}/${st.to === 0 ? 'fuori' : st.to}`; };
export const total = (s, p) => s.off[p];
