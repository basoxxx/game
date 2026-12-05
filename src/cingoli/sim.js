// Cingoli — deterministic tank-arena simulation. Pure JS (no DOM, no three.js): fixed 60 Hz ticks, one seeded
// PRNG, per-player input records { mx, my, ax, ay, tr, fire, mine } (the same record an online client would
// send), snapshot() / applySnapshot() for networking and tests. The view only reads it and drains `ev`.
//
// Modes: 'campagna' (one room, players = team 0 vs the AI tanks of the room), 'battaglia' / 'squadre'
// (rounds on an arena, first team to `rounds` wins), 'sfida' (a generated daily room, like the campaign).
import { W, H, TICK, ARCH, PLAYER, PICKS, PICK_IDS, DIFFS, rng, angDiff } from './meta.js';
import { campaignRoom, battleArena, dailyRoom } from './rooms.js';
import { aiThink } from './ai.js';

const TAU = Math.PI * 2;
export { angDiff };
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const idx = (x, y) => y * W + x;
const EMPTY = { mx: 0, my: 0, ax: 0, ay: 0, tr: 0, fire: false, mine: false };
export const blankInput = () => ({ mx: 0, my: 0, ax: 0, ay: 0, tr: 0, fire: false, mine: false });
const MAX_EV = 600;

// the path a shell would follow (points x,z,x,z...), ricocheting off walls, stopping at crates
export function rayPath(cells, x, y, a, bounces, maxLen) {
  const pts = [x, y]; let dx = Math.cos(a) * 0.1, dy = Math.sin(a) * 0.1, len = 0, nb = 0;
  x += Math.cos(a) * 0.62; y += Math.sin(a) * 0.62; len = 0.62; pts.push(x, y);
  const cell = (px, py) => { const cx = Math.floor(px), cy = Math.floor(py); return cx < 0 || cy < 0 || cx >= W || cy >= H ? 1 : cells[cy * W + cx]; };
  if (cell(x, y)) return pts;
  while (len < maxLen) {
    let nx = x + dx, ny = y + dy; const c = cell(nx, ny);
    if (c !== 0) {
      if (c === 2 || nb >= bounces) { pts.push(x, y); break; }
      const bx = cell(nx, y) !== 0, by = cell(x, ny) !== 0;
      if (bx || !by) dx = -dx; if (by || !bx) dy = -dy;
      nb++; pts.push(x, y); nx = x; ny = y;
    }
    x = nx; y = ny; len += 0.1;
    if (len >= maxLen) pts.push(x, y);
  }
  return pts;
}

export class CingoliSim {
  // o: { seed, mode, room, arena, daily (spec), players: [{ kind: 'human'|'cpu', team, name, aid }], rounds, diff }
  constructor(o = {}) {
    this.o = { seed: 1, mode: 'campagna', room: 1, arena: 0, rounds: 3, diff: 'normale', players: [{ kind: 'human', team: 0 }], ...o };
    this.mode = this.o.mode; this.diffK = (DIFFS[this.o.diff] || DIFFS.normale).k;
    this.rand = rng(this.o.seed);
    this.ev = []; this.tick = 0; this.time = 0; this.roundT = 0; this.round = 0; this.wins = [0, 0, 0, 0];
    this.twist = null; this.winner = -1; this.result = null; this.attempts = 1;
    const pl = this.o.players;
    this.battle = this.mode === 'battaglia' || this.mode === 'squadre';
    if (this.battle) {
      this.arena = battleArena(this.o.arena); this.base = this.arena.cells.slice(); this.name = this.arena.name;
    } else {
      this.room = this.mode === 'sfida' ? dailyRoom(this.o.daily) : campaignRoom(this.o.room);
      this.twist = this.room.twist || null; this.base = this.room.cells.slice(); this.name = this.room.name; this.par = this.room.par;
    }
    this.cells = this.base.slice();
    this.tanks = []; this.shells = []; this.mines = []; this.picks = []; this.nextId = 1;
    for (let i = 0; i < pl.length; i++) this.tanks.push(this.makePlayer(i, pl[i]));
    if (!this.battle) for (const e of this.room.enemies) this.tanks.push(this.makeEnemy(e));
    this.newRound(true);
  }

  // ---- construction
  makePlayer(i, p) {
    const cpu = p.kind === 'cpu', A = cpu ? ARCH[p.arche || 'D'] : null;
    const col = p.colors || null;
    return {
      id: i, pi: i, team: p.team ?? 0, human: !cpu, arche: cpu ? (p.arche || 'D') : null, elite: false, name: p.name || `G${i + 1}`,
      x: 2, y: 2, h: 0, t: 0, r: PLAYER.r, alive: true, hp: 1, maxhp: 1, cd: 0, shield: 0, tri: 0, speedT: 0, rimb: 0, mines: 0, mineCd: 0, mineHeld: false,
      vx: 0, vy: 0, aid: p.aid ?? 0, autoA: null, manT: 9, kills: 0, deaths: 0, shots: 0, inv: 0, color: col ? col[0] : null, accent: col ? col[1] : null,
      P: cpu ? this.scaled(A, false) : PLAYER, ai: cpu ? {} : null, bot: cpu,
    };
  }
  scaled(A, elite) {
    const k = this.diffK;
    return { ...A, reload: A.reload * (elite ? 0.75 : 1) * (1.25 - 0.5 * k), speed: A.speed * (elite ? 1.15 : 1) * (0.9 + 0.2 * k), err: A.err * (1.6 - 1.2 * k), react: A.react * (1.4 - 0.6 * k), dodge: A.dodge * (0.6 + 0.6 * k) };
  }
  makeEnemy(e) {
    const A = ARCH[e.a], elite = !!e.elite;
    return {
      id: this.nextId++ + 100, pi: -1, team: 1, human: false, arche: e.a, elite, name: A.name, x: e.x, y: e.y, h: 0, t: 0, r: elite ? 0.46 : 0.42,
      alive: true, hp: A.hp + (elite ? 1 : 0), maxhp: A.hp + (elite ? 1 : 0), cd: 1, shield: 0, tri: 0, speedT: 0, rimb: 0, mines: 99, mineCd: 3, mineHeld: false,
      vx: 0, vy: 0, aid: 0, autoA: null, manT: 9, kills: 0, deaths: 0, shots: 0, inv: 0, color: A.color, accent: A.accent,
      P: this.scaled(A, elite), ai: {}, bot: false,
    };
  }

  newRound(first) {
    this.cells = this.base.slice(); this.shells.length = 0; this.mines.length = 0; this.picks.length = 0;
    this.roundT = 0; this.state = 'intro'; this.stateT = this.battle ? 1.8 : 2.0; this.round++;
    const pls = this.tanks.filter((t) => t.pi >= 0), n = pls.length;
    for (const t of this.tanks) {
      const keep = t.pi < 0 ? null : t;
      t.alive = true; t.hp = t.maxhp; t.cd = t.pi < 0 ? 1 : 0; t.shield = 0; t.tri = 0; t.speedT = 0; t.rimb = 0; t.mineCd = t.pi < 0 ? 3 : 0; t.vx = t.vy = 0; t.inv = 0; t.autoA = null; t.mineHeld = false;
      if (t.pi >= 0) t.mines = 0; if (t.ai) t.ai = {};
      void keep;
    }
    if (this.battle) {
      const sp = this.arena.spawns, order = this.mode === 'squadre' ? [0, 3, 2, 1] : n === 2 ? [0, 1] : [0, 1, 2, 3];
      pls.forEach((t, i) => { const s = sp[order[i % order.length]], c = sp[0]; t.x = s[0]; t.y = s[1]; t.h = Math.atan2(H / 2 - t.y, W / 2 - t.x); t.t = t.h; void c; });
      this.picks.push({ id: this.nextId++, x: this.arena.spots[0][0], y: this.arena.spots[0][1], type: PICK_IDS[Math.floor(this.rand() * PICK_IDS.length)], t: 0 });
      this.pickT = 6;
    } else {
      const r = this.room;
      pls.forEach((t, i) => { t.x = r.player[0] + (i % 2) * 0.1; t.y = r.player[1] + i * 1.1; t.h = r.player[0] < W / 2 ? 0 : Math.PI; t.t = t.h; });
      let en = 0;
      for (const t of this.tanks) if (t.pi < 0) { const e = r.enemies[en++]; t.x = e.x; t.y = e.y; t.h = t.t = Math.atan2(r.player[1] - t.y, r.player[0] - t.x) + (this.rand() - 0.5) * 0.8; }
      for (const p of r.picks) this.picks.push({ id: this.nextId++, x: p.x, y: p.y, type: p.type, t: 0 });
      this.pickT = 1e9;
      const tw = this.twist;
      if (tw?.startTri) for (const t of pls) { t.tri = 40; t.shield = 40; }
      if (tw?.mines) {
        let k = 0, tries = 0;
        while (k < tw.mines && tries++ < 200) {
          const x = 2 + Math.floor(this.rand() * (W - 4)), y = 2 + Math.floor(this.rand() * (H - 4));
          if (this.cells[idx(x, y)] !== 0 || Math.hypot(x + 0.5 - r.player[0], y + 0.5 - r.player[1]) < 5) continue;
          this.mines.push({ id: this.nextId++, x: x + 0.5, y: y + 0.5, owner: -1, team: 1, age: 1, fuse: 9999, ownerIn: false }); k++;
        }
      }
    }
    this.ev.push({ t: 'round', n: this.round });
  }

  // ---- queries
  cellAt(x, y) { const cx = Math.floor(x), cy = Math.floor(y); return cx < 0 || cy < 0 || cx >= W || cy >= H ? 1 : this.cells[idx(cx, cy)]; }
  solid(x, y) { return this.cellAt(x, y) !== 0; }
  // clear line for a shell (walls and crates block)
  los(x1, y1, x2, y2) {
    const d = Math.hypot(x2 - x1, y2 - y1), n = Math.ceil(d / 0.2);
    for (let i = 1; i < n; i++) { const k = i / n; if (this.cellAt(x1 + (x2 - x1) * k, y1 + (y2 - y1) * k) !== 0) return false; }
    return true;
  }
  // follow a shell fired from (x,y) at angle a through `bounces` ricochets; stops at the first tank, crate or after maxLen
  // returns { kind: 'tank'|'self'|'crate'|'none', t, len, nb }
  trace(owner, x, y, a, bounces, maxLen = 30, selfMargin = 0) {
    let dx = Math.cos(a) * 0.12, dy = Math.sin(a) * 0.12, len = 0, nb = 0;
    x += Math.cos(a) * 0.62; y += Math.sin(a) * 0.62; len = 0.62;
    if (this.solid(x, y)) return { kind: this.cellAt(x, y) === 2 ? 'crate' : 'wall', t: null, len, nb };
    const tanks = this.tanks;
    while (len < maxLen) {
      let nx = x + dx, ny = y + dy;
      const c = this.cellAt(nx, ny);
      if (c !== 0) {
        if (c === 2) return { kind: 'crate', t: null, len, nb };
        if (nb >= bounces) return { kind: 'wall', t: null, len, nb };
        const bx = this.solid(nx, y), by = this.solid(x, ny);
        if (bx || !by) dx = -dx; if (by || !bx) dy = -dy;
        nb++; nx = x; ny = y;
      }
      x = nx; y = ny; len += 0.12;
      for (let i = 0; i < tanks.length; i++) {
        const t = tanks[i]; if (!t.alive) continue;
        if (t === owner && nb === 0) continue;
        const rr = t.r + 0.08 + (t === owner ? selfMargin : 0); if ((t.x - x) * (t.x - x) + (t.y - y) * (t.y - y) < rr * rr) return { kind: t === owner ? 'self' : 'tank', t, len, nb };
      }
    }
    return { kind: 'none', t: null, len, nb };
  }
  liveEnemies(team) { return this.tanks.filter((t) => t.alive && t.team !== team); }
  shellsOf(t) { let n = 0; for (const s of this.shells) if (s.owner === t.id) n++; return n; }

  // ---- stepping
  step(dt, inputs = []) {
    this.acc = (this.acc || 0) + dt;
    let n = 0;
    while (this.acc >= TICK - 1e-9 && n < 8) { this.acc -= TICK; this.tickOnce(inputs); n++; }
    if (n === 8) this.acc = 0;
  }
  tickOnce(inputs) {
    this.tick++;
    if (this.ev.length > MAX_EV) this.ev.splice(0, this.ev.length - MAX_EV);
    const st = this.state;
    if (st === 'intro') { this.stateT -= TICK; if (this.stateT <= 0) { this.state = 'play'; this.ev.push({ t: 'go' }); } return; }
    if (st === 'between') { this.stateT -= TICK; this.stepShellsOnly(); if (this.stateT <= 0) { if (this.winner >= 0) { this.state = 'over'; this.ev.push({ t: 'over', team: this.winner }); } else this.newRound(false); } return; }
    if (st !== 'play') { if (this.stateT > -3) { this.stateT -= TICK; this.stepShellsOnly(); } return; }
    this.time += TICK; this.roundT += TICK;
    for (const t of this.tanks) {
      if (!t.alive) continue;
      let rec = EMPTY;
      if (t.human) rec = inputs[t.pi] || EMPTY;
      else { rec = t.rec || (t.rec = blankInput()); aiThink(this, t, rec); }
      this.stepTank(t, rec);
    }
    this.separate();
    this.stepShells();
    this.stepMines();
    this.stepPicks();
    this.checkEnd();
  }
  stepShellsOnly() { this.stepShells(); this.stepMines(); }

  stepTank(t, rec) {
    const P = t.P, dt = TICK;
    t.cd = Math.max(0, t.cd - dt); t.mineCd = Math.max(0, t.mineCd - dt); t.inv = Math.max(0, t.inv - dt);
    if (t.tri > 0) t.tri -= dt; if (t.speedT > 0) t.speedT -= dt; if (t.rimb > 0) t.rimb -= dt; if (t.shield > 0 && t.shield < 90) t.shield = Math.max(0, t.shield - dt);
    // hull: turn toward the wanted direction (reversing when it is behind), drive at full speed once aligned
    const m = Math.hypot(rec.mx, rec.my);
    let v = 0;
    if (m > 0.12) {
      let want = Math.atan2(rec.my, rec.mx), d = angDiff(t.h, want), sgn = 1;
      if (Math.abs(d) > 2.0 && t.pi >= 0) { want += Math.PI; d = angDiff(t.h, want); sgn = -1; }
      const turn = (t.pi >= 0 ? PLAYER.turn : (P.rot > 4.5 ? 7 : 4)) * dt;
      t.h += clamp(d, -turn, turn); if (t.h > Math.PI) t.h -= TAU; else if (t.h < -Math.PI) t.h += TAU;
      const sp = (t.pi >= 0 && !t.bot ? PLAYER.speed : P.speed) * (t.speedT > 0 ? 1.5 : 1) * (this.twist?.speedMul || 1);
      v = sgn * sp * Math.min(1, m) * Math.max(0, Math.cos(d)) ** 0.7;
    }
    const ox = t.x, oy = t.y;
    if (v !== 0) { this.moveCircle(t, Math.cos(t.h) * v * dt, Math.sin(t.h) * v * dt); }
    t.vx = (t.x - ox) / dt; t.vy = (t.y - oy) / dt;
    // turret
    const trs = (t.pi >= 0 && !t.bot ? PLAYER.rot : P.rot) * dt;
    let ta = null;
    const manual = Math.hypot(rec.ax, rec.ay) > 0.25;
    if (manual) { ta = Math.atan2(rec.ay, rec.ax); t.manT = 0; } else if (rec.tr) { t.t += rec.tr * trs * 0.55; t.manT = 0; } else t.manT += dt;
    if (t.pi >= 0 && !t.bot) {
      if (t.aid === 1 && manual) { const s = this.snapAim(t, ta); if (s != null) ta = s; }
      else if (t.aid === 2 && t.manT > 0.45) { if (this.tick % 12 === t.pi % 12 || t.autoA == null) t.autoA = this.autoTarget(t); if (t.autoA != null) ta = t.autoA; }
    }
    if (ta != null) { const d = angDiff(t.t, ta); t.t += clamp(d, -trs, trs); }
    if (t.t > Math.PI) t.t -= TAU; else if (t.t < -Math.PI) t.t += TAU;
    // fire / mine
    if (rec.fire && t.cd <= 0) this.fire(t);
    if (rec.mine && !t.mineHeld && t.mines > 0 && t.mineCd <= 0) this.layMine(t);
    t.mineHeld = !!rec.mine;
  }
  snapAim(t, a) {
    let best = null, bd = 0.11;
    for (const o of this.tanks) {
      if (!o.alive || o.team === t.team) continue;
      const d = Math.abs(angDiff(a, Math.atan2(o.y - t.y, o.x - t.x)));
      if (d < bd && this.los(t.x, t.y, o.x, o.y)) { bd = d; best = Math.atan2(o.y - t.y, o.x - t.x); }
    }
    return best;
  }
  // auto-aim for keyboard / touch seats: the closest enemy in view, else a ricochet to one, else null
  autoTarget(t) {
    let best = null, bd = 1e9;
    for (const o of this.tanks) {
      if (!o.alive || o.team === t.team) continue;
      const d = Math.hypot(o.x - t.x, o.y - t.y);
      if (d < bd && this.los(t.x, t.y, o.x, o.y)) { bd = d; best = o; }
    }
    if (best) return Math.atan2(best.y - t.y, best.x - t.x);
    return null;
  }

  moveCircle(t, dx, dy) {
    t.x += dx; this.pushOut(t);
    t.y += dy; this.pushOut(t);
  }
  pushOut(t) {
    const r = t.r;
    for (let pass = 0; pass < 2; pass++) {
      const x0 = Math.floor(t.x - r), x1 = Math.floor(t.x + r), y0 = Math.floor(t.y - r), y1 = Math.floor(t.y + r);
      for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) {
        if (cx >= 0 && cy >= 0 && cx < W && cy < H && this.cells[idx(cx, cy)] === 0) continue;
        const px = clamp(t.x, cx, cx + 1), py = clamp(t.y, cy, cy + 1), dx = t.x - px, dy = t.y - py, d2 = dx * dx + dy * dy;
        if (d2 >= r * r) continue;
        if (d2 > 1e-9) { const d = Math.sqrt(d2), k = (r - d) / d; t.x += dx * k; t.y += dy * k; }
        else { const l = t.x - cx, rr = cx + 1 - t.x, u = t.y - cy, b = cy + 1 - t.y, m = Math.min(l, rr, u, b); if (m === l) t.x = cx - r; else if (m === rr) t.x = cx + 1 + r; else if (m === u) t.y = cy - r; else t.y = cy + 1 + r; }
      }
    }
  }
  separate() {
    const T = this.tanks;
    for (let i = 0; i < T.length; i++) {
      const a = T[i]; if (!a.alive) continue;
      for (let j = i + 1; j < T.length; j++) {
        const b = T[j]; if (!b.alive) continue;
        const dx = b.x - a.x, dy = b.y - a.y, rr = a.r + b.r, d2 = dx * dx + dy * dy;
        if (d2 >= rr * rr) continue;
        const d = Math.sqrt(d2) || 0.001, k = (rr - d) / d;
        const wa = a.P.speed === 0 && !a.human ? 0 : 1, wb = b.P.speed === 0 && !b.human ? 0 : 1, ws = wa + wb || 1;
        const nx = dx * k, ny = dy * k;
        a.x -= nx * (wa / ws); a.y -= ny * (wa / ws); b.x += nx * (wb / ws); b.y += ny * (wb / ws);
        this.pushOut(a); this.pushOut(b);
      }
    }
  }

  // ---- shells
  fire(t) {
    const P = t.P, n = t.tri > 0 ? 3 : 1;
    const max = (t.pi >= 0 && !t.bot ? PLAYER.maxShells : 3) + (t.tri > 0 ? 2 : 0);
    if (this.shellsOf(t) + n > max) return;
    // computer-driven tanks never fire a shot that would come straight back at them or at a team mate
    if (!t.human) {
      const bb = (t.pi >= 0 && !t.bot ? PLAYER.bounce : P.bounce) + (t.rimb > 0 ? 2 : 0) + (this.twist?.bounce || 0);
      for (let k = 0; k < n; k++) { const r = this.trace(t, t.x, t.y, t.t + (n === 3 ? (k - 1) * 0.2 : 0), bb, 36, 0.6); if (r.kind === 'self' || (r.kind === 'tank' && r.t.team === t.team)) return; }
    }
    const bounce = (t.pi >= 0 && !t.bot ? PLAYER.bounce : P.bounce) + (t.rimb > 0 ? 2 : 0) + (this.twist?.bounce || 0);
    const speed = (t.pi >= 0 && !t.bot ? PLAYER.shell : P.shell) * (this.twist?.shellMul || 1);
    t.cd = (t.pi >= 0 && !t.bot ? PLAYER.reload : P.reload) * (t.tri > 0 ? 1.15 : 1);
    for (let k = 0; k < n; k++) {
      const a = t.t + (n === 3 ? (k - 1) * 0.2 : 0), mx = t.x + Math.cos(a) * 0.62, my = t.y + Math.sin(a) * 0.62;
      this.ev.push({ t: 'shot', id: t.id, x: mx, y: my, a, rocket: !!P.rocket });
      if (this.solid(mx, my)) { if (this.cellAt(mx, my) === 2) this.breakCrate(Math.floor(mx), Math.floor(my), t); this.ev.push({ t: 'puff', x: mx, y: my }); continue; }
      this.shells.push({ id: this.nextId++, owner: t.id, team: t.team, x: mx, y: my, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, b: bounce, nb: 0, age: 0, rocket: !!P.rocket });
    }
    t.shots++;
    // recoil
    t.x -= Math.cos(t.t) * 0.03; t.y -= Math.sin(t.t) * 0.03; this.pushOut(t);
  }
  stepShells() {
    const S = this.shells;
    for (let i = S.length - 1; i >= 0; i--) {
      const s = S[i]; if (s.dead) { S.splice(i, 1); continue; }
      s.age += TICK;
      const sp = Math.hypot(s.vx, s.vy), n = Math.max(1, Math.ceil((sp * TICK) / 0.1));
      for (let k = 0; k < n && !s.dead; k++) {
        const nx = s.x + (s.vx * TICK) / n, ny = s.y + (s.vy * TICK) / n, c = this.cellAt(nx, ny);
        if (c !== 0) {
          if (c === 2) { this.breakCrate(Math.floor(nx), Math.floor(ny), this.tanks.find((t) => t.id === s.owner)); this.killShell(s, nx, ny); break; }
          if (s.nb >= s.b) { this.killShell(s, s.x, s.y); break; }
          const bx = this.solid(nx, s.y), by = this.solid(s.x, ny);
          if (bx || !by) s.vx = -s.vx; if (by || !bx) s.vy = -s.vy;
          s.nb++; this.ev.push({ t: 'bounce', x: s.x, y: s.y, a: Math.atan2(s.vy, s.vx) });
          continue;
        }
        s.x = nx; s.y = ny;
        // tanks
        for (const t of this.tanks) {
          if (!t.alive) continue;
          if (t.id === s.owner) { if (s.nb === 0) continue; } else if (t.team === s.team) continue;
          const rr = t.r * 0.92 + 0.08;
          if ((t.x - s.x) ** 2 + (t.y - s.y) ** 2 < rr * rr) { this.hitTank(t, s.owner, s.x, s.y, s.vx, s.vy, s.rocket); this.killShell(s, s.x, s.y, true); break; }
        }
        if (s.dead) break;
        // shell vs shell
        for (const o of S) {
          if (o === s || o.dead || o.owner === s.owner && o.age < 0.2) continue;
          if ((o.x - s.x) ** 2 + (o.y - s.y) ** 2 < 0.045) { o.dead = true; this.ev.push({ t: 'clash', x: s.x, y: s.y }); this.killShell(s, s.x, s.y, true); if (o.rocket) this.explode(o.x, o.y, 0.9, o.owner); break; }
        }
      }
      if (!s.dead && s.age > 5.5) this.killShell(s, s.x, s.y);
      if (s.dead) S.splice(i, 1);
    }
  }
  killShell(s, x, y, silent) {
    if (s.dead) return; s.dead = true;
    if (s.rocket) this.explode(x, y, 1.0, s.owner);
    else if (!silent) this.ev.push({ t: 'puff', x, y });
  }
  breakCrate(cx, cy, by) {
    if (cx < 0 || cy < 0 || cx >= W || cy >= H || this.cells[idx(cx, cy)] !== 2) return;
    this.cells[idx(cx, cy)] = 0;
    this.ev.push({ t: 'crate', x: cx + 0.5, y: cy + 0.5 });
    const drop = this.battle ? 0.24 : this.mode === 'sfida' ? 0.15 : 0.1;
    if (this.rand() < drop && this.picks.length < 4) this.picks.push({ id: this.nextId++, x: cx + 0.5, y: cy + 0.5, type: PICK_IDS[Math.floor(this.rand() * PICK_IDS.length)], t: 0 });
    void by;
  }
  hitTank(t, by, x, y, vx = 0, vy = 0, rocket = false) {
    if (!t.alive || t.inv > 0) return;
    if (t.shield > 0) { t.shield = 0; t.inv = 0.6; this.ev.push({ t: 'shield', id: t.id, x: t.x, y: t.y }); return; }
    t.hp--; this.ev.push({ t: 'hit', id: t.id, x, y, vx, vy });
    if (t.hp > 0) { t.inv = 0.35; return; }
    t.alive = false; t.deaths++;
    const k = this.tanks.find((o) => o.id === by);
    if (k && k !== t && k.team !== t.team) k.kills++;
    this.ev.push({ t: 'die', id: t.id, x: t.x, y: t.y, by, vx, vy });
    void rocket;
  }
  explode(x, y, r, owner) {
    this.ev.push({ t: 'boom', x, y, r });
    for (const t of this.tanks) if (t.alive && Math.hypot(t.x - x, t.y - y) < r + t.r * 0.6) this.hitTank(t, owner, t.x, t.y, t.x - x, t.y - y, true);
    for (let cy = Math.floor(y - r); cy <= Math.floor(y + r); cy++) for (let cx = Math.floor(x - r); cx <= Math.floor(x + r); cx++) if (this.cells[idx(clamp(cx, 0, W - 1), clamp(cy, 0, H - 1))] === 2 && Math.hypot(cx + 0.5 - x, cy + 0.5 - y) < r + 0.5) this.breakCrate(cx, cy);
    for (const m of this.mines) if (!m.boom && Math.hypot(m.x - x, m.y - y) < r) m.fuse = Math.min(m.fuse, 0.12);
    for (const s of this.shells) if (!s.dead && Math.hypot(s.x - x, s.y - y) < r * 0.8) { s.dead = true; this.ev.push({ t: 'puff', x: s.x, y: s.y }); }
  }

  // ---- mines
  layMine(t) {
    if (this.mines.filter((m) => m.owner === t.id).length >= 3 || !t.human && t.mines <= 0) return;
    if (t.pi >= 0 || t.bot) t.mines--;
    t.mineCd = 0.5;
    this.mines.push({ id: this.nextId++, x: t.x - Math.cos(t.h) * 0.1, y: t.y - Math.sin(t.h) * 0.1, owner: t.id, team: t.team, age: 0, fuse: 11, ownerIn: true });
    this.ev.push({ t: 'mine', x: t.x, y: t.y });
  }
  stepMines() {
    const M = this.mines;
    for (let i = M.length - 1; i >= 0; i--) {
      const m = M[i]; m.age += TICK; m.fuse -= TICK;
      let trig = m.fuse <= 0;
      if (!trig && m.age > 0.9) {
        for (const t of this.tanks) {
          if (!t.alive) continue;
          const d = Math.hypot(t.x - m.x, t.y - m.y);
          if (t.id === m.owner && m.ownerIn) { if (d > 0.95) m.ownerIn = false; continue; }
          if (d < 0.62) { trig = true; break; }
        }
      }
      if (trig) { M.splice(i, 1); this.explode(m.x, m.y, 1.6, m.owner); }
    }
  }

  // ---- pickups
  stepPicks() {
    for (let i = this.picks.length - 1; i >= 0; i--) {
      const p = this.picks[i]; p.t += TICK;
      for (const t of this.tanks) {
        if (!t.alive || t.pi < 0) continue;
        if (Math.hypot(t.x - p.x, t.y - p.y) < 0.62) { this.apply(t, p.type); this.picks.splice(i, 1); this.ev.push({ t: 'pick', id: t.id, x: p.x, y: p.y, type: p.type }); break; }
      }
    }
    if (this.battle) {
      this.pickT -= TICK;
      if (this.pickT <= 0) {
        this.pickT = 7 + this.rand() * 4;
        if (this.picks.length < 3) {
          const s = this.arena.spots[Math.floor(this.rand() * this.arena.spots.length)];
          if (!this.picks.some((p) => Math.hypot(p.x - s[0], p.y - s[1]) < 1)) { this.picks.push({ id: this.nextId++, x: s[0], y: s[1], type: PICK_IDS[Math.floor(this.rand() * PICK_IDS.length)], t: 0 }); this.ev.push({ t: 'drop', x: s[0], y: s[1] }); }
        }
      }
    }
  }
  apply(t, type) {
    const P = PICKS[type];
    if (type === 'tri') t.tri = P.dur; else if (type === 'scudo') t.shield = P.dur; else if (type === 'mina') t.mines = Math.min(5, t.mines + 2);
    else if (type === 'turbo') t.speedT = P.dur; else if (type === 'rimb') t.rimb = P.dur;
  }

  // ---- end of round / room
  checkEnd() {
    if (this.battle) {
      const teams = new Set(this.tanks.filter((t) => t.alive).map((t) => t.team));
      const timeout = this.roundT > 95;
      if (teams.size > 1 && !timeout) return;
      const win = teams.size === 1 && !timeout ? [...teams][0] : -1;
      if (win >= 0) this.wins[win]++;
      this.state = 'between'; this.stateT = 2.3; this.lastWinner = win;
      this.ev.push({ t: 'roundEnd', team: win });
      const target = this.o.rounds;
      this.winner = -1;
      for (let k = 0; k < 4; k++) if (this.wins[k] >= target) this.winner = k;
      return;
    }
    const foes = this.tanks.some((t) => t.alive && t.team !== 0), mine = this.tanks.some((t) => t.alive && t.team === 0);
    if (!foes) { this.state = 'won'; this.stateT = 0; this.result = { won: true, time: this.time, kills: this.tanks.filter((t) => t.team === 0).reduce((s, t) => s + t.kills, 0) }; this.ev.push({ t: 'won' }); }
    else if (!mine) { this.state = 'lost'; this.stateT = 0; this.result = { won: false, time: this.time }; this.ev.push({ t: 'lost' }); }
  }

  // ---- bots / tools
  // make a seat run on the AI (tests, cover, CPU fill-in on a disconnect)
  autopilot(i, on = true) { const t = this.tanks[i]; if (!t) return; t.human = !on; t.bot = on; if (on) { t.ai = t.ai || {}; t.arche = t.arche || 'D'; t.P = this.scaled(ARCH.D, false); } }

  // ---- networking / persistence
  snapshot() {
    return JSON.parse(JSON.stringify({
      tick: this.tick, time: this.time, roundT: this.roundT, state: this.state, stateT: this.stateT, round: this.round, wins: this.wins, winner: this.winner, rng: this.rand.get(), nextId: this.nextId, pickT: this.pickT, acc: this.acc || 0,
      cells: Array.from(this.cells), shells: this.shells, mines: this.mines, picks: this.picks,
      tanks: this.tanks.map((t) => ({ id: t.id, x: t.x, y: t.y, h: t.h, t: t.t, alive: t.alive, hp: t.hp, cd: t.cd, shield: t.shield, tri: t.tri, speedT: t.speedT, rimb: t.rimb, mines: t.mines, mineCd: t.mineCd, vx: t.vx, vy: t.vy, kills: t.kills, deaths: t.deaths, inv: t.inv, ai: t.ai, manT: t.manT, autoA: t.autoA, mineHeld: t.mineHeld, shots: t.shots, team: t.team })),
    }));
  }
  applySnapshot(s) {
    this.tick = s.tick; this.time = s.time; this.roundT = s.roundT; this.state = s.state; this.stateT = s.stateT; this.round = s.round; this.wins = s.wins.slice(); this.winner = s.winner;
    this.rand.set(s.rng); this.nextId = s.nextId; this.pickT = s.pickT; this.acc = s.acc; this.cells = Uint8Array.from(s.cells);
    this.shells = s.shells.map((x) => ({ ...x })); this.mines = s.mines.map((x) => ({ ...x })); this.picks = s.picks.map((x) => ({ ...x }));
    for (const ts of s.tanks) { const t = this.tanks.find((o) => o.id === ts.id); if (t) { const { id, ...rest } = ts; void id; Object.assign(t, JSON.parse(JSON.stringify(rest))); } }
  }
  hash() { const str = JSON.stringify(this.snapshot()); let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
}
