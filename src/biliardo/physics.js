// Biliardo Baso — ball physics (pure JS, no DOM / three.js). Deterministic: only + - * / and Math.sqrt
// (correctly rounded everywhere), so the same shot gives the same table on every browser and in node.
// Units: metres, seconds. Table plane x (length, head = -x) / z (width). Each ball: position, velocity and a
// 3D angular velocity (wx, wy = side spin, wz). Fixed step DT with exact time-of-impact for ball-ball and
// ball-cushion contacts inside the step; sliding / rolling friction with the classic 7/2 slip law, so follow,
// draw, stun and side spin come out of the model instead of being faked.
//   const s = new Sim(table, balls, pins);  s.strike(cueId, { dx, dz, v, a, b });  while (s.step()) {}
//   s.ev: [{ k: 'hit', a, b, t, sp } | { k: 'rail', a, t, sp } | { k: 'pot', a, p, t } | { k: 'pin', i, a, t }]
export const DT = 1 / 300;
export const G = 9.81;
const CLUSTER_EPS = 0.0012;
const MU_S = 0.2, MU_R = 0.016, MU_SP = 0.02, E_BALL = 0.95, E_RAIL = 0.78, MU_RAIL = 0.24;
export const VMAX = 7.2;

// table geometry: cushion segments (inward normal) and knuckle points at the pocket mouths
export function makeTable(kind) {
  const pool = kind !== 'carom';
  const L = pool ? 2.54 : 2.84, W = pool ? 1.27 : 1.42, R = pool ? 0.028575 : 0.0305;
  const hx = L / 2, hz = W / 2;
  const segs = [], pts = [], pockets = [];
  const seg = (ax, az, bx, bz, nx, nz) => { const dx = bx - ax, dz = bz - az, len = Math.sqrt(dx * dx + dz * dz); segs.push({ ax, az, bx, bz, nx, nz, tx: dx / len, tz: dz / len, len }); };
  if (pool) {
    const c = 0.084, s = 0.064; // corner mouth offsets along the rails, side half-mouth
    seg(-hx + c, -hz, -s, -hz, 0, 1); seg(s, -hz, hx - c, -hz, 0, 1);
    seg(-hx + c, hz, -s, hz, 0, -1); seg(s, hz, hx - c, hz, 0, -1);
    seg(-hx, -hz + c, -hx, hz - c, 1, 0); seg(hx, -hz + c, hx, hz - c, -1, 0);
    for (const q of segs) { pts.push([q.ax, q.az], [q.bx, q.bz]); }
    const o = 0.022;
    pockets.push({ x: -hx - o, z: -hz - o, r: 0.06, side: false }, { x: 0, z: -hz - 0.035, r: 0.062, side: true }, { x: hx + o, z: -hz - o, r: 0.06, side: false },
      { x: -hx - o, z: hz + o, r: 0.06, side: false }, { x: 0, z: hz + 0.035, r: 0.062, side: true }, { x: hx + o, z: hz + o, r: 0.06, side: false });
  } else {
    seg(-hx, -hz, hx, -hz, 0, 1); seg(-hx, hz, hx, hz, 0, -1); seg(-hx, -hz, -hx, hz, 1, 0); seg(hx, -hz, hx, hz, -1, 0);
  }
  return { kind: pool ? 'pool' : 'carom', pool, L, W, R, hx, hz, segs, pts, pockets, head: -L / 4, foot: L / 4, pinR: 0.0075 };
}

export class Sim {
  // balls: [{ id, x, z, on }], pins: [{ x, z, red, up }] (5 birilli) or null
  constructor(table, balls, pins = null) {
    this.T = table; this.R = table.R;
    const n = this.n = balls.length;
    this.id = balls.map((b) => b.id);
    this.x = new Float64Array(n); this.z = new Float64Array(n); this.vx = new Float64Array(n); this.vz = new Float64Array(n);
    this.wx = new Float64Array(n); this.wy = new Float64Array(n); this.wz = new Float64Array(n);
    this.on = balls.map((b) => b.on !== false); this.mv = new Array(n).fill(false);
    balls.forEach((b, i) => { this.x[i] = b.x; this.z[i] = b.z; });
    this.pins = pins ? pins.map((p) => ({ ...p })) : null;
    this.t = 0; this.ev = []; this.steps = 0; this.moving = false;
  }
  idx(id) { return this.id.indexOf(id); }
  // cue strike: direction (dx, dz) (normalised here), speed v (m/s), tip offset a (side, + = right) and
  // b (+ = top / follow, - = bottom / draw) in [-1, 1] of the safe offset (0.6 of a radius)
  strike(cueId, s) {
    const i = this.idx(cueId), R = this.R;
    let dx = +s.dx || 0, dz = +s.dz || 0; const L = Math.sqrt(dx * dx + dz * dz) || 1; dx /= L; dz /= L;
    const v = Math.max(0.05, Math.min(VMAX, +s.v || 0));
    const a = Math.max(-1, Math.min(1, +s.a || 0)), b = Math.max(-1, Math.min(1, +s.b || 0));
    // linear impulse along the cue; angular impulse r x J with the tip at (a, b) * R / 2 off centre
    const k = 2.5 * (0.6 * b); // w * R / v of the rolling component (natural roll = 1 for b = 0.67)
    this.vx[i] = v * dx; this.vz[i] = v * dz;
    this.wz[i] = -k * v * dx / R; this.wx[i] = k * v * dz / R;
    this.wy[i] = -2.5 * (0.6 * a) * v / R;
    this.mv[i] = true; this.moving = true;
  }
  // advance one fixed step; false when everything is at rest
  step() {
    if (!this.moving) return false;
    const n = this.n, R = this.R, x = this.x, z = this.z, vx = this.vx, vz = this.vz;
    let rem = DT;
    for (let guard = 0; guard < 12 && rem > 1e-12; guard++) {
      // earliest contact inside the remaining step
      let tb = rem, kind = 0, A = -1, B = -1;
      for (let i = 0; i < n; i++) {
        if (!this.on[i] || !this.mv[i]) continue;
        for (let j = 0; j < n; j++) {
          if (j === i || !this.on[j] || (this.mv[j] && j < i)) continue;
          const t = ballToi(x[i] - x[j], z[i] - z[j], vx[i] - vx[j], vz[i] - vz[j], 2 * R);
          if (t >= 0 && t < tb) { tb = t; kind = 1; A = i; B = j; }
        }
        for (let s = 0; s < this.T.segs.length; s++) {
          const q = this.T.segs[s];
          const vn = vx[i] * q.nx + vz[i] * q.nz; if (vn >= 0) continue;
          const d0 = (x[i] - q.ax) * q.nx + (z[i] - q.az) * q.nz;
          if (d0 < R - 1e-9) continue; // already past the nose (in a pocket mouth)
          const t = (d0 - R) / -vn; if (t >= tb) continue;
          const px = x[i] + vx[i] * t - q.ax, pz = z[i] + vz[i] * t - q.az, u = px * q.tx + pz * q.tz;
          if (u < 0 || u > q.len) continue;
          tb = t; kind = 2; A = i; B = s;
        }
        for (let p = 0; p < this.T.pts.length; p++) {
          const P = this.T.pts[p];
          const t = ballToi(x[i] - P[0], z[i] - P[1], vx[i], vz[i], R);
          if (t >= 0 && t < tb) { tb = t; kind = 3; A = i; B = p; }
        }
      }
      for (let i = 0; i < n; i++) if (this.mv[i] && this.on[i]) { x[i] += vx[i] * tb; z[i] += vz[i] * tb; }
      this.t += tb; rem -= tb;
      if (kind === 0) break;
      if (kind === 1) this.collide(A, B);
      else if (kind === 2) { const q = this.T.segs[B]; this.cushion(A, q.nx, q.nz); }
      else { const P = this.T.pts[B]; const dx = x[A] - P[0], dz = z[A] - P[1], d = Math.sqrt(dx * dx + dz * dz) || 1; this.cushion(A, dx / d, dz / d); }
    }
    this.t += rem;
    // friction, spin, pockets, pins, sleep
    let any = false;
    const T = this.T;
    for (let i = 0; i < n; i++) {
      if (!this.on[i] || !this.mv[i]) continue;
      this.friction(i);
      if (x[i] < -T.hx || x[i] > T.hx || z[i] < -T.hz || z[i] > T.hz) {
        if (T.pool) { this.pot(i); continue; }
        // carom table: no openings, a numerical stray is put back on the cloth
        x[i] = Math.max(-T.hx + R, Math.min(T.hx - R, x[i])); z[i] = Math.max(-T.hz + R, Math.min(T.hz - R, z[i]));
      }
      if (this.pins) this.pinCheck(i);
      const sp = vx[i] * vx[i] + vz[i] * vz[i];
      if (sp < 1e-6 && Math.abs(this.wy[i]) < 0.8 && Math.abs(this.wx[i]) * R < 2e-3 && Math.abs(this.wz[i]) * R < 2e-3) {
        vx[i] = vz[i] = 0; this.wx[i] = this.wy[i] = this.wz[i] = 0; this.mv[i] = false;
      } else any = true;
    }
    this.steps++;
    if (this.t > 40) any = false; // safety net
    if (!any) for (let i = 0; i < n; i++) { if (this.mv[i]) { vx[i] = vz[i] = 0; this.wx[i] = this.wy[i] = this.wz[i] = 0; this.mv[i] = false; } }
    this.moving = any;
    return any;
  }
  friction(i) {
    const R = this.R, vx = this.vx, vz = this.vz;
    // contact-point slip u = v + w x (0, -R, 0)
    const ux = vx[i] + R * this.wz[i], uz = vz[i] - R * this.wx[i];
    const us = Math.sqrt(ux * ux + uz * uz);
    if (us > 1e-4) {
      const decel = MU_S * G, tRoll = us / (3.5 * decel);
      const dt = tRoll < DT ? tRoll : DT;
      const fx = -ux / us, fz = -uz / us;
      vx[i] += fx * decel * dt; vz[i] += fz * decel * dt;
      this.wx[i] += -2.5 * decel * fz * dt / R; this.wz[i] += 2.5 * decel * fx * dt / R;
      if (tRoll < DT) this.roll(i, DT - tRoll);
    } else this.roll(i, DT);
    const sd = 2.5 * MU_SP * G / R * DT;
    const wy = this.wy[i]; this.wy[i] = wy > sd ? wy - sd : wy < -sd ? wy + sd : 0;
  }
  roll(i, dt) {
    const R = this.R, vx = this.vx, vz = this.vz;
    const s = Math.sqrt(vx[i] * vx[i] + vz[i] * vz[i]);
    const d = MU_R * G * dt;
    if (s <= d) { vx[i] = vz[i] = 0; }
    else { const k = (s - d) / s; vx[i] *= k; vz[i] *= k; }
    this.wz[i] = -vx[i] / R; this.wx[i] = vz[i] / R;
  }
  // contact between i and j: every ball touching (or within a hair of) the pair joins the same impact and
  // the impulses are solved together (sequential impulses), so a rack spreads like real frozen balls
  collide(i, j) {
    const x = this.x, z = this.z, vx = this.vx, vz = this.vz, n = this.n, lim = 2 * this.R + CLUSTER_EPS, l2 = lim * lim;
    const set = [i, j], inSet = new Uint8Array(n); inSet[i] = inSet[j] = 1;
    const pairs = [];
    for (let q = 0; q < set.length && set.length < 24; q++) {
      const a = set[q];
      for (let b = 0; b < n; b++) {
        if (b === a || !this.on[b]) continue;
        const dx = x[b] - x[a], dz = z[b] - z[a], d2 = dx * dx + dz * dz;
        if (d2 > l2) continue;
        if (inSet[b] && pairs.some((p) => (p.a === b && p.b === a))) continue;
        if (!inSet[b]) { inSet[b] = 1; set.push(b); }
        const d = Math.sqrt(d2) || 1, nx = dx / d, nz = dz / d;
        const rel0 = (vx[a] - vx[b]) * nx + (vz[a] - vz[b]) * nz;
        pairs.push({ a, b, nx, nz, rel0, tgt: rel0 > 0 ? -E_BALL * rel0 : 0, P: 0 });
      }
    }
    for (let it = 0; it < 24; it++) {
      let worst = 0;
      for (const p of pairs) {
        const rel = (vx[p.a] - vx[p.b]) * p.nx + (vz[p.a] - vz[p.b]) * p.nz;
        let jj = 0.5 * (rel - p.tgt);
        const P1 = p.P + jj < 0 ? 0 : p.P + jj; jj = P1 - p.P; p.P = P1;
        if (jj === 0) continue;
        vx[p.a] -= jj * p.nx; vz[p.a] -= jj * p.nz; vx[p.b] += jj * p.nx; vz[p.b] += jj * p.nz;
        const aj = jj < 0 ? -jj : jj; if (aj > worst) worst = aj;
      }
      if (worst < 1e-7) break;
    }
    for (const p of pairs) {
      if (p.P <= 0) continue;
      // a touch of collision-induced throw on the object ball
      const tx = -p.nz, tz = p.nx, vt = (vx[p.a] - vx[p.b]) * tx + (vz[p.a] - vz[p.b]) * tz, cap = 0.035 * p.P;
      const th = Math.max(-cap, Math.min(cap, 0.03 * vt));
      vx[p.b] += th * tx; vz[p.b] += th * tz; vx[p.a] -= th * tx; vz[p.a] -= th * tz;
      this.mv[p.a] = this.mv[p.b] = true;
      this.ev.push({ k: 'hit', a: this.id[p.a], b: this.id[p.b], t: this.t, sp: p.P * 2 / (1 + E_BALL) });
    }
  }
  cushion(i, nx, nz) {
    const R = this.R, vx = this.vx, vz = this.vz;
    const vn = vx[i] * nx + vz[i] * nz; if (vn >= 0) return;
    const tx = nz, tz = -nx;
    let vt = vx[i] * tx + vz[i] * tz;
    // side spin grips the rubber: slip of the contact point along the cushion = vt - R wy
    const slip = vt - R * this.wy[i], lim = MU_RAIL * (1 + E_RAIL) * -vn;
    let dv = -slip / 3.5; if (dv > lim) dv = lim; else if (dv < -lim) dv = -lim;
    vt += dv; this.wy[i] -= 2.5 * dv / R;
    const vn2 = -E_RAIL * vn;
    vx[i] = vn2 * nx + vt * tx; vz[i] = vn2 * nz + vt * tz;
    // the rolling spin: its normal part mostly dies in the rubber
    const rx = -R * this.wz[i], rz = R * this.wx[i];
    const rn = rx * nx + rz * nz, rt = rx * tx + rz * tz;
    const rn2 = -0.25 * rn + 0.35 * vn2;
    const ax = rn2 * nx + rt * tx, az = rn2 * nz + rt * tz;
    this.wz[i] = -ax / R; this.wx[i] = az / R;
    this.ev.push({ k: 'rail', a: this.id[i], t: this.t, sp: -vn });
  }
  pot(i) {
    const T = this.T; let best = 0, bd = 1e9;
    T.pockets.forEach((p, k) => { const d = (p.x - this.x[i]) * (p.x - this.x[i]) + (p.z - this.z[i]) * (p.z - this.z[i]); if (d < bd) { bd = d; best = k; } });
    this.on[i] = false; this.mv[i] = false;
    this.vx[i] = this.vz[i] = 0; this.wx[i] = this.wy[i] = this.wz[i] = 0;
    this.ev.push({ k: 'pot', a: this.id[i], p: best, t: this.t });
  }
  pinCheck(i) {
    const lim = this.R + this.T.pinR, l2 = lim * lim;
    for (let k = 0; k < this.pins.length; k++) {
      const p = this.pins[k]; if (!p.up) continue;
      const dx = this.x[i] - p.x, dz = this.z[i] - p.z;
      if (dx * dx + dz * dz < l2) { p.up = false; p.by = this.id[i]; this.vx[i] *= 0.9; this.vz[i] *= 0.9; this.ev.push({ k: 'pin', i: k, a: this.id[i], t: this.t }); }
    }
  }
  run(maxSteps = 15000) { let k = 0; while (this.step() && ++k < maxSteps); return this; }
  balls() { return this.id.map((id, i) => ({ id, x: this.x[i], z: this.z[i], on: this.on[i] })); }
  energy() { let e = 0; for (let i = 0; i < this.n; i++) if (this.on[i]) e += this.vx[i] * this.vx[i] + this.vz[i] * this.vz[i] + 0.4 * this.R * this.R * (this.wx[i] * this.wx[i] + this.wy[i] * this.wy[i] + this.wz[i] * this.wz[i]); return 0.5 * e; }
}
// time until two circles (relative position d, relative velocity v) are `r` apart, approaching; -1 if never
function ballToi(dx, dz, vx, vz, r) {
  const a = vx * vx + vz * vz; if (a < 1e-14) return -1;
  const b = dx * vx + dz * vz; if (b >= 0) return -1;
  const c = dx * dx + dz * dz - r * r;
  if (c <= 0) return 0; // touching / overlapping and approaching
  const disc = b * b - a * c; if (disc < 0) return -1;
  return (-b - Math.sqrt(disc)) / a;
}
// quantise a shot so that it survives JSON exactly and the sim sees the same numbers everywhere
export function qShot(s) {
  const q = (v, k) => Math.round((+v || 0) * k) / k;
  let dx = +s.dx || 0, dz = +s.dz || 0; const L = Math.sqrt(dx * dx + dz * dz) || 1;
  return { dx: q(dx / L, 1e6), dz: q(dz / L, 1e6), v: q(Math.max(0.05, Math.min(VMAX, +s.v || 0)), 1e4), a: q(Math.max(-1, Math.min(1, s.a || 0)), 1e3), b: q(Math.max(-1, Math.min(1, s.b || 0)), 1e3) };
}
export const powerToSpeed = (p) => 0.12 + (VMAX - 0.12) * Math.pow(Math.max(0, Math.min(1, p)), 1.45);
export const speedToPower = (v) => Math.pow(Math.max(0, (v - 0.12) / (VMAX - 0.12)), 1 / 1.45);
