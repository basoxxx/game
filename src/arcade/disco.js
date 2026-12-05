// Disco Baso — neon air hockey simulation (pure logic, deterministic from the seed and the inputs).
// Field: L x Wd units, x along the length (player 0 defends x = 0, player 1 defends x = L), y across.
// Each paddle is free to move inside its own half. Magic orbs appear on the centre line: the last player
// to touch the puck when it rolls over one gets the effect. First to `target` goals wins; at the time limit
// the leader wins, a tie goes to sudden death.
import { rng, clamp } from './rng.js';

export const L = 150, WD = 90, GAP = 22, PUCK_R = 2.4, PAD_R = 5, POST_R = 1.6, GOAL_DEPTH = 9;
export const LEVELS = [
  { name: 'Facile', vmax: 52, err: 8, react: 0.34, aim: 0 },
  { name: 'Medio', vmax: 78, err: 4, react: 0.2, aim: 0.5 },
  { name: 'Difficile', vmax: 108, err: 1.4, react: 0.1, aim: 1 },
];
export const ORBS = {
  largo: { name: 'Racchetta grande', color: '#3dffb0', good: true },
  muro: { name: 'Porta blindata', color: '#36e0ff', good: true },
  gelo: { name: 'Rivale rallentato', color: '#9fdcff', good: true },
};
const ORB_LIST = ['largo', 'muro', 'gelo', 'largo', 'gelo'];
export const FIL = 11;
const MAXV = 150, MINHIT = 24; // FIL: radius of the rounded corners (a puck can never get stuck in one)

export class DiscoSim {
  constructor(o = {}) {
    this.o = { seed: 1, players: 1, level: 1, target: 5, timeLimit: 120, puckSpeed: 1, orbMul: 1, scoreMul: 1, autoLevel: 2, god: false, ...o };
    this.o.level = clamp(Math.round(this.o.level) || 0, 0, 2);
    this.r = rng(this.o.seed);
    this.L = L; this.W = WD;
    this.time = 0; this.over = false; this.result = null; this.events = []; this.auto = false;
    this.goals = [0, 0]; this.state = 'serve'; this.stateT = 1.1; this.sudden = false; this.rally = 0; this.maxRally = 0; this.last = -1; this.orbsTaken = 0; this.terr = [0, 0];
    this.pad = [0, 1].map((p) => ({ x: p ? L - 14 : 14, y: WD / 2, vx: 0, vy: 0, big: 0, slow: 0 }));
    this.input = [0, 1].map(() => ({ tx: null, ty: null, ax: 0, ay: 0 }));
    this.cpu = [0, 1].map(() => ({ t: 0, plan: null, err: 0 }));
    this.barrier = [0, 0];
    this.puck = { x: L / 2, y: WD / 2, vx: 0, vy: 0, r: PUCK_R };
    this.orb = null; this.orbT = this.r.range(6, 10) / this.o.orbMul; this.stall = 0; this.serveTo = this.r() < 0.5 ? 0 : 1;
    this.hits = [0, 0]; this.bonus = 0;
  }
  // live score of player 0 (goals and paddle hits), plus the win bonus once the match is over
  get score() { return Math.round((this.goals[0] * 100 + this.hits[0] * 5) * this.o.scoreMul + this.bonus); }
  ev(k, x, y, extra) { this.events.push({ k, x, y, ...extra }); }
  padR(p) { return PAD_R * (this.pad[p].big > 0 ? 1.45 : 1); }
  gap() { return GAP + (this.sudden ? clamp((this.time - this.o.timeLimit - 6) * 0.5, 0, 10) : 0); }
  gapOpen(p) { return !(this.barrier[p] > 0); }
  // ---------- computer player (also the autopilot for the tests): works in a frame where its own goal is at u = 0
  think(p, dt) {
    const c = this.cpu[p], K = LEVELS[this.autoFor(p)], s = p ? -1 : 1, P = this.puck, pd = this.pad[p];
    c.t -= dt; if (c.t > 0 && c.plan) return;
    c.t = K.react;
    const U = (x) => (p ? L - x : x), hu = 13, pu = U(P.x), pvu = s * P.vx, rr = this.padR(p) + P.r;
    let tu, ty;
    c.err = (this.r() * 2 - 1) * K.err;
    const slow = Math.hypot(P.vx, P.vy) < 70;
    if (pvu < -3 && pu > hu && !(K.aim && slow && pu < L / 2 - 2)) {
      // the puck comes at me: be on its line when it reaches my home line (bouncing off the side walls)
      const t = (pu - hu) / -pvu; let y = P.y + P.vy * t; const a = P.r, b = WD - P.r, w = b - a;
      y = ((((y - a) % (2 * w)) + 2 * w) % (2 * w)); if (y > w) y = 2 * w - y; y += a;
      tu = hu; ty = y + c.err;
    } else if (pu < L / 2 - 2) {
      // my half and not coming at me: go behind the puck and strike it towards a corner of their goal
      const aimY = WD / 2 + (this.r() < 0.5 ? -1 : 1) * this.gap() * 0.7 * K.aim + (1 - K.aim) * (this.r() * 2 - 1) * 20;
      const dx = L - pu, dy = aimY - P.y, d = Math.hypot(dx, dy) || 1;
      const bu = pu - (dx / d) * rr * 0.9, by = P.y - (dy / d) * rr * 0.9; // the spot right behind the puck
      const pdU = U(pd.x);
      if (pdU < pu - 1.2 && Math.abs(pd.y - P.y) < rr * 1.6) { tu = pu + (dx / d) * 6; ty = P.y + (dy / d) * 6 + c.err * 0.4; } // lined up: hit through it
      else { tu = Math.max(PAD_R, bu - 4); ty = by + c.err * 0.3; }
    } else {
      tu = hu + (1 - K.aim) * 4; ty = WD / 2 + (P.y - WD / 2) * (0.35 + K.aim * 0.2) + c.err * 0.5;
    }
    c.plan = { x: p ? L - tu : tu, y: ty };
  }
  autoFor(p) { return p === 0 ? this.o.autoLevel : this.o.level; }
  movePaddle(p, dt) {
    const pd = this.pad[p], I = this.input[p], cpu = (p === 1 && this.o.players === 1) || this.auto;
    let tx = null, ty = null, vmax = 86;
    if (cpu) { this.think(p, dt); const K = LEVELS[this.autoFor(p)]; tx = this.cpu[p].plan.x; ty = this.cpu[p].plan.y; vmax = K.vmax; }
    else if (I.tx != null || I.ty != null) { tx = I.tx ?? pd.x; ty = I.ty ?? pd.y; vmax = 170; }
    if (pd.slow > 0) vmax *= 0.5;
    let dx = 0, dy = 0;
    if (tx != null) { const ex = tx - pd.x, ey = ty - pd.y, d = Math.hypot(ex, ey); if (d > 0.05) { const sp = Math.min(vmax, d / Math.max(dt, 1e-4)); dx = (ex / d) * sp; dy = (ey / d) * sp; } }
    else { dx = clamp(I.ax, -1, 1) * vmax; dy = clamp(I.ay, -1, 1) * vmax; }
    // a little inertia: the paddle reaches the wanted speed in ~0.06 s
    const k = 1 - Math.exp(-dt / 0.045);
    const nvx = pd.vx + (dx - pd.vx) * k, nvy = pd.vy + (dy - pd.vy) * k;
    const r = this.padR(p), lo = p ? L / 2 + r + 1.5 : r + 0.5, hi = p ? L - r - 0.5 : L / 2 - r - 1.5;
    const ox = pd.x, oy = pd.y;
    pd.x = clamp(pd.x + nvx * dt, lo, hi); pd.y = clamp(pd.y + nvy * dt, r + 0.5, WD - r - 0.5);
    pd.vx = (pd.x - ox) / dt; pd.vy = (pd.y - oy) / dt;
    if (pd.big > 0) pd.big -= dt; if (pd.slow > 0) pd.slow -= dt;
    if (this.barrier[p] > 0) this.barrier[p] -= dt;
  }
  // ---------- puck
  serve() {
    const P = this.puck, to = this.serveTo, a = (this.r() * 2 - 1) * 0.55, sp = 40 * this.o.puckSpeed;
    P.x = L / 2; P.y = WD / 2 + (this.r() * 2 - 1) * 14; P.vx = (to ? 1 : -1) * Math.cos(a) * sp; P.vy = Math.sin(a) * sp;
    this.state = 'play'; this.last = -1; this.rally = 0; this.stall = 0; this.ev('serve', P.x, P.y);
  }
  bounceOff(cx, cy, cr, cvx, cvy, e) {
    const P = this.puck, dx = P.x - cx, dy = P.y - cy, d = Math.hypot(dx, dy), min = cr + P.r;
    if (d >= min || d < 1e-6) return false;
    const nx = dx / d, ny = dy / d;
    P.x = cx + nx * min; P.y = cy + ny * min;
    const rv = (P.vx - cvx) * nx + (P.vy - cvy) * ny;
    if (rv < 0) { P.vx -= (1 + e) * rv * nx; P.vy -= (1 + e) * rv * ny; }
    return true;
  }
  stepPuck(dt) {
    const P = this.puck, sp = Math.hypot(P.vx, P.vy);
    if (sp > MAXV * this.o.puckSpeed) { P.vx *= MAXV * this.o.puckSpeed / sp; P.vy *= MAXV * this.o.puckSpeed / sp; }
    const n = clamp(Math.ceil((sp * dt + 6) / 1.6), 1, 24), h = dt / n;
    for (let i = 0; i < n; i++) {
      P.x += P.vx * h; P.y += P.vy * h;
      // side walls
      if (P.y < P.r) { P.y = P.r; if (P.vy < 0) { P.vy = -P.vy * 0.96; this.ev('wall', P.x, 0); } }
      else if (P.y > WD - P.r) { P.y = WD - P.r; if (P.vy > 0) { P.vy = -P.vy * 0.96; this.ev('wall', P.x, WD); } }
      // end walls, goal mouths and the pocket behind them
      for (const e of [0, 1]) {
        const gx = e ? L : 0, inward = e ? -1 : 1, open = this.gapOpen(e), cy = WD / 2;
        const depth = (P.x - gx) * inward; // > 0 inside the field
        const G = this.gap(), inMouth = Math.abs(P.y - cy) < G;
        if (!open || !inMouth) {
          if (depth < P.r && depth > -P.r * 2) { P.x = gx + inward * P.r; if (P.vx * inward < 0) { P.vx = -P.vx * 0.96; this.ev('wall', gx, P.y); } }
        } else if (depth < P.r) {
          // inside the mouth: posts at the corners, side walls of the pocket
          for (const sy of [-1, 1]) if (this.bounceOff(gx, cy + sy * G, POST_R, 0, 0, 0.9)) this.ev('wall', gx, P.y);
          if (depth < 0) { const lim = G - P.r; if (P.y < cy - lim) { P.y = cy - lim; P.vy = Math.abs(P.vy) * 0.8; } else if (P.y > cy + lim) { P.y = cy + lim; P.vy = -Math.abs(P.vy) * 0.8; } }
          if (depth < -GOAL_DEPTH) { P.x = gx + inward * -GOAL_DEPTH; P.vx = Math.abs(P.vx) * inward * 0.5; }
        }
      }
      // rounded corners
      for (const cx of [FIL, L - FIL]) for (const cy of [FIL, WD - FIL]) {
        if ((cx < L / 2 ? P.x < cx : P.x > cx) && (cy < WD / 2 ? P.y < cy : P.y > cy)) {
          const dx = P.x - cx, dy = P.y - cy, d = Math.hypot(dx, dy), mx = FIL - P.r;
          if (d > mx) { const nx = dx / d, ny = dy / d; P.x = cx + nx * mx; P.y = cy + ny * mx; const vn = P.vx * nx + P.vy * ny; if (vn > 0) { P.vx -= 1.94 * vn * nx; P.vy -= 1.94 * vn * ny; this.ev('wall', P.x, P.y); } }
        }
      }
      // paddles
      for (const p of [0, 1]) {
        const pd = this.pad[p], r = this.padR(p);
        if (this.bounceOff(pd.x, pd.y, r, pd.vx, pd.vy, 0.92)) {
          const v = Math.hypot(P.vx, P.vy);
          if (v < MINHIT * this.o.puckSpeed) { const k = MINHIT * this.o.puckSpeed / (v || 1); const nx = P.x - pd.x, ny = P.y - pd.y, d = Math.hypot(nx, ny) || 1; if (v < 1e-3) { P.vx = nx / d * MINHIT; P.vy = ny / d * MINHIT; } else { P.vx *= k; P.vy *= k; } }
          this.last = p; this.hits[p]++; this.rally++; this.maxRally = Math.max(this.maxRally, this.rally);
          this.ev('hit', P.x, P.y, { p, v: Math.min(1, Math.hypot(P.vx, P.vy) / 110) });
          // the paddle cannot squash the puck into a wall or a corner: keep the puck in the field and push the paddle back
          P.y = clamp(P.y, P.r, WD - P.r);
          if (!this.gapOpen(P.x < L / 2 ? 0 : 1) || Math.abs(P.y - WD / 2) >= this.gap()) P.x = clamp(P.x, P.r, L - P.r);
          const d = Math.hypot(P.x - pd.x, P.y - pd.y) || 1, m = r + P.r - d;
          if (m > 0.01) {
            const nx = (P.x - pd.x) / d, ny = (P.y - pd.y) / d;
            pd.x = clamp(pd.x - nx * m, p ? L / 2 + r + 1.5 : r + 0.5, p ? L - r - 0.5 : L / 2 - r - 1.5); pd.y = clamp(pd.y - ny * m, r + 0.5, WD - r - 0.5);
            // still jammed (corner): put the puck in front of the paddle, towards the middle of the field
            if (Math.hypot(P.x - pd.x, P.y - pd.y) < r + P.r - 0.01) { P.x = clamp(pd.x + (p ? -1 : 1) * (r + P.r + 0.3), P.r, L - P.r); P.vx = (p ? -1 : 1) * 30; }
          }
        }
      }
      // magic orb
      const O = this.orb;
      if (O && this.last >= 0 && Math.hypot(P.x - O.x, P.y - O.y) < P.r + O.r) this.takeOrb(O);
      // goals
      if (P.x < -P.r) { this.score_(1); return; }
      if (P.x > L + P.r) { this.score_(0); return; }
    }
    const k = Math.exp(-0.1 * dt); P.vx *= k; P.vy *= k;
    // a dead puck gets a nudge towards the middle
    if (Math.hypot(P.vx, P.vy) < 5) { this.stall += dt; if (this.stall > 2) { this.stall = 0; const d = P.x < L / 2 ? 1 : -1; P.vx = d * 26; P.vy = (this.r() * 2 - 1) * 16; this.ev('nudge', P.x, P.y); } } else this.stall = 0;
  }
  takeOrb(O) {
    const p = this.last, type = O.type; this.orb = null; this.orbsTaken++;
    if (type === 'largo') this.pad[p].big = 8;
    else if (type === 'muro') this.barrier[p] = 6;
    else if (type === 'gelo') this.pad[1 - p].slow = 4;
    this.ev('orb', O.x, O.y, { p, type });
    this.orbT = this.r.range(8, 15) / this.o.orbMul;
  }
  score_(p) {
    if (this.o.god && p === 1 && !this.sudden) { this.puck.x = L / 2; this.puck.vx = 30; return; }
    this.goals[p]++; this.state = 'goal'; this.stateT = 1.5; this.serveTo = 1 - p;
    this.ev('goal', this.puck.x, this.puck.y, { p, goals: [...this.goals] });
    this.puck.vx = this.puck.vy = 0; this.rally = 0;
    if (this.goals[p] >= this.o.target || this.sudden) this.finish(p);
  }
  finish(winner) {
    if (this.over) return;
    this.over = true; this.state = 'end';
    const m = this.goals[0] - this.goals[1], left = Math.max(0, this.o.timeLimit - this.time);
    if (winner === 0) this.bonus = Math.round((600 + (this.o.players === 1 ? this.o.level : 1) * 250 + Math.max(0, m) * 120 + Math.round(left * 3)) * this.o.scoreMul);
    this.result = { game: 'disco', score: this.score, win: winner === 0, winner, goals: [...this.goals], time: Math.round(this.time), rally: this.maxRally, orbs: this.orbsTaken, level: this.o.level, players: this.o.players };
    this.ev('end', this.puck.x, this.puck.y, { winner });
  }
  step(dt) {
    if (this.over) return;
    dt = Math.min(dt, 0.05);
    for (const p of [0, 1]) this.movePaddle(p, dt);
    if (this.state === 'serve') { this.stateT -= dt; this.puck.x = L / 2; this.puck.vx = this.puck.vy = 0; if (this.stateT <= 0) this.serve(); return; }
    if (this.state === 'goal') { this.stateT -= dt; if (this.stateT <= 0 && !this.over) { this.state = 'serve'; this.stateT = 1; this.puck.x = L / 2; this.puck.y = WD / 2; } return; }
    this.time += dt;
    // live score preview for the HUD
    this.stepPuck(dt);
    if (this.state === 'play') this.terr[this.puck.x > L / 2 ? 0 : 1] += dt; // time spent attacking: the overtime tie-break
    // orbs
    if (this.orb) { this.orb.t += dt; if (this.orb.t > 12) this.orb = null; }
    else { this.orbT -= dt; if (this.orbT <= 0 && this.state === 'play') { this.orb = { x: L / 2 + this.r.range(-14, 14), y: this.r.range(16, WD - 16), r: 3.4, type: this.r.pick(ORB_LIST), t: 0 }; this.ev('orbspawn', this.orb.x, this.orb.y); } }
    if (!this.over && this.time >= this.o.timeLimit && !this.sudden) {
      if (this.goals[0] !== this.goals[1]) this.finish(this.goals[0] > this.goals[1] ? 0 : 1);
      else { this.sudden = true; this.ev('sudden', L / 2, WD / 2); }
    }
    // overtime that nobody breaks (two perfect defences): the one who attacked more wins after a minute
    if (!this.over && this.sudden && this.time >= this.o.timeLimit + 60) this.finish(this.terr[0] >= this.terr[1] ? 0 : 1);
  }
}
