// Assalto Baso — wheeled vehicle physics on terrain (a base class: jeep.js, blindo.js extend it; a tracked or
// walking vehicle can reuse contact() / collide logic and replace drive()).
// Per sub-step (the step is split so that nothing moves more than 0.2 m at once: no tunneling through walls):
//   contact   four wheel rays down to the heightfield and the walkable box tops (kerbs, ramps up to STEPV) give
//             the ground plane: height, pitch and roll targets ("suspension-ish": the body eases to the plane)
//   vertical  gravity; the ground pushes the body up at the speed it rises (crests launch it), never below it;
//             a hard landing hurts
//   drive     body-frame velocity: engine force fading towards top speed, brakes, reverse, rolling resistance
//             and drag, the slope's pull, bicycle-model steering with a speed-sensitive lock, a grip limit on
//             yaw rate (understeer) and on lateral speed (handbrake = drift)
//   collide   circles along the hull against the boxes: slide along walls, crash damage above 9 m/s
//   flip      airborne spin (blasts, mines, jumps) can leave it on its side or roof: it rights itself after a
//             few seconds (sooner when the driver holds the handbrake)
import { Vehicle } from './base.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const TAU = Math.PI * 2;
const wrap = (a) => { a = (a + Math.PI) % TAU; if (a < 0) a += TAU; return a - Math.PI; };

export class Wheeled extends Vehicle {
  static kind = 'wheeled';
  // wheel base (front-rear axle distance), track (left-right), wheel radius
  static WHEELS = { base: 2.6, track: 1.6, r: 0.4 };
  // acc: engine (m/s²) · vmax / rev: top speed forward / reverse · brake (m/s²) · grip: lateral (m/s²) · steer: wheel
  // lock (rad) · drag (per v²) · roll: rolling resistance · boost: top speed factor with Shift · climb: slope pull factor
  static ENGINE = { acc: 9, vmax: 22, rev: 7, brake: 16, grip: 14, steer: 0.55, drag: 0.0015, roll: 0.5, boost: 1.2, climb: 1 };
  static STEPV = 0.55;      // box tops the wheels can roll onto
  static FLIP_T = 3;        // seconds on the side / roof before it rights itself (1.2 with the handbrake held)
  static get VMAX() { return this.ENGINE.vmax; }
  constructor(S, o = {}) {
    super(S, o);
    this.yr = 0; this.pr = 0; this.rr = 0; this.ground = true; this.vf = 0;
    if (o.y == null && S.world) this.y = this.dy = S.world.ground(this.x, this.z);
    this.wh = [0, 0, 0, 0];
  }
  // the four contact heights: FL, FR, RL, RR (written to this.wh relative to y for the view)
  contact(o) {
    const C = this.constructor, WH = C.WHEELS, W = this.S.world, c = Math.cos(this.yaw), n = Math.sin(this.yaw), hb = WH.base / 2, ht = WH.track / 2, top = this.y + C.STEPV;
    const L = [[-ht, -hb], [ht, -hb], [-ht, hb], [ht, hb]];
    for (let i = 0; i < 4; i++) { const [lx, lz] = L[i]; o[i] = W.boxTop(this.x + lx * c + lz * n, this.z - lx * n + lz * c, top, 0.22, 1); }
    return o;
  }
  // is the hull (circles along its length) inside a box at (x, z, yaw)?
  blocked(x, z, yaw) {
    const C = this.constructor, [hx, h, hz] = C.size, W = this.S.world, c = Math.cos(yaw), n = Math.sin(yaw), y0 = this.y + C.STEPV + 0.05, y1 = this.y + h;
    const k = Math.max(1, Math.round(hz / hx));
    for (let j = 0; j < k; j++) {
      const lz = k === 1 ? 0 : -hz + hx + (2 * (hz - hx) * j) / (k - 1), cx = x + lz * n, cz = z + lz * c;
      if (W.overlaps(cx - hx, y0, cz - hx, cx + hx, y1, cz + hx, 1) >= 0) return true;
    }
    return false;
  }
  impulse(dx, dz, power, spin = 0) {
    const m = this.constructor.MASS, l = Math.hypot(dx, dz) || 1;
    this.vx += (dx / l) * power * 0.5 / m; this.vz += (dz / l) * power * 0.5 / m; this.vy += power * 0.45 / m;
    this.rr += spin * power * 0.35 / m; this.pr += spin * power * 0.12 / m; this.ground = false;
  }
  step(dt) {
    const sp = Math.hypot(this.vx, this.vy, this.vz), n = clamp(Math.ceil((sp * dt) / 0.2), 1, 10), h = dt / n;
    for (let k = 0; k < n; k++) this.sub(h);
    const g = this.contact(this.cg || (this.cg = [0, 0, 0, 0]));
    for (let i = 0; i < 4; i++) this.wh[i] = clamp(g[i] - this.y, -0.5, 0.6);
  }
  sub(h) {
    const S = this.S, W = S.world, C = this.constructor, E = C.ENGINE, WH = C.WHEELS, grav = S.grav || 20;
    const g = this.contact(this.cg || (this.cg = [0, 0, 0, 0]));
    const gc = (g[0] + g[1] + g[2] + g[3]) / 4;
    const pitchT = Math.atan2((g[0] + g[1]) / 2 - (g[2] + g[3]) / 2, WH.base), rollT = Math.atan2((g[0] + g[2]) / 2 - (g[1] + g[3]) / 2, WH.track);
    // vertical: gravity, the ground pushes up (never below it)
    const was = this.ground;
    this.vy -= grav * h;
    let ny = this.y + this.vy * h;
    if (ny <= gc) {
      if (!was && this.vy < -11 && this.alive) this.damage((-this.vy - 11) * 30, null, 'urto');
      const vg = (gc - this.y) / h;
      ny = gc; this.vy = clamp(vg, 0, 12);
    }
    this.y = ny;
    this.ground = this.y - gc < 0.15;
    // orientation: follow the ground plane, spin freely in the air; on its side or roof it stays there a while
    const flipped = this.flipped;
    if (this.ground && !flipped) {
      const op = this.pitch, or = this.roll, f = Math.min(1, 12 * h);
      this.pitch += (pitchT - this.pitch) * f; this.roll += (rollT - this.roll) * f;
      this.pr = (this.pitch - op) / h; this.rr = (this.roll - or) / h;
    } else if (!this.ground) {
      this.pitch = wrap(this.pitch + this.pr * h); this.roll = wrap(this.roll + this.rr * h);
      this.pr *= 1 - 0.4 * h; this.rr *= 1 - 0.4 * h;
    }
    if (flipped && this.ground) {
      this.pr = this.rr = 0;
      this.flipT += h;
      const crew = this.seats.some((i) => i >= 0);
      if (this.flipT >= (this.brake && crew ? Math.min(1.2, C.FLIP_T) : C.FLIP_T) && this.alive) {
        this.flipT = 0; this.roll = 0; this.pitch = 0; this.y = gc + 0.4; this.vy = 3; this.ground = false;
        S.ev.push({ k: 'ent', what: 'flip', id: this.id, x: this.x, y: this.y, z: this.z });
      }
    } else if (!flipped) this.flipT = 0;
    // body-frame velocity
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    let vf = -s * this.vx - c * this.vz, vl = c * this.vx - s * this.vz;
    let yr = this.yr;
    if (this.ground && !flipped) {
      const t = this.alive ? this.throttle : 0, top = E.vmax * (this.boost ? E.boost : 1);
      if (t > 0.05) { if (vf < -0.5) vf = Math.min(0, vf + E.brake * t * h); else vf += E.acc * t * Math.max(0, Math.min(1, 1.6 * (1 - vf / top))) * h; }
      else if (t < -0.05) { if (vf > 0.5) vf = Math.max(0, vf + E.brake * t * h); else vf += E.acc * 0.7 * t * Math.max(0, 1 + vf / E.rev) * h; }
      const res = (E.roll + E.drag * vf * vf + (Math.abs(t) < 0.05 ? 1.2 : 0) + (this.brake ? E.brake * 0.8 : 0)) * h;
      vf = Math.abs(vf) <= res ? 0 : vf - Math.sign(vf) * res;
      vf -= grav * Math.sin(this.pitch) * E.climb * h;
      vl += grav * Math.sin(this.roll) * h;
      const lock = E.steer * (1 - 0.55 * Math.min(1, Math.abs(vf) / E.vmax));
      yr = (vf * Math.tan(this.steer * lock)) / WH.base;
      const maxYr = (E.grip * 1.15) / Math.max(2, Math.abs(vf)); yr = clamp(yr, -maxYr, maxYr);
      if (this.brake && Math.abs(vf) > 5) yr *= 1.3;
      const grip = E.grip * (this.brake ? 0.4 : 1) * h;
      vl = Math.abs(vl) <= grip ? 0 : vl - Math.sign(vl) * grip;
    } else if (this.ground) { vf *= 1 - 6 * h; vl *= 1 - 6 * h; yr = 0; }
    else { yr *= 1 - 0.5 * h; vf *= 1 - 0.02 * h; }
    this.vf = vf; this.yr = yr;
    // water: the engine drowns
    if (W.water > -50 && this.y < W.water - 0.7) { vf *= 1 - 2 * h; vl *= 1 - 2 * h; if (this.alive) { this.hp -= this.maxHp * 0.3 * h; if (this.hp <= 0) { this.hp = 0.01; this.lastBy = -1; } } }
    // back to world space in the old frame: the body turns, the velocity lags (the grip pulls it round next step)
    this.vx = -s * vf + c * vl; this.vz = -c * vf - s * vl;
    let yaw = wrap(this.yaw + yr * h);
    // move against the boxes (slide), inside the map
    const nx = this.x + this.vx * h, nz = this.z + this.vz * h;
    if (this.blocked(this.x, this.z, this.yaw)) { this.x = nx; this.z = nz; this.yaw = yaw; }
    else if (!this.blocked(nx, nz, yaw)) { this.x = nx; this.z = nz; this.yaw = yaw; }
    else {
      if (!this.blocked(this.x, this.z, yaw)) this.yaw = yaw; else this.yr = 0;
      let hit;
      if (!this.blocked(nx, this.z, this.yaw)) { this.x = nx; hit = Math.abs(this.vz); this.vz *= -0.15; }
      else if (!this.blocked(this.x, nz, this.yaw)) { this.z = nz; hit = Math.abs(this.vx); this.vx *= -0.15; }
      else { hit = Math.hypot(this.vx, this.vz); this.vx *= -0.2; this.vz *= -0.2; }
      if (hit > 9 && this.alive) {
        this.damage((hit - 9) * 22, null, 'urto');
        S.ev.push({ k: 'ent', what: 'crash', id: this.id, x: this.x, y: this.y + 0.8, z: this.z, v: hit });
      }
    }
    // never below the ground where it ended up (the vertical step used the ground before the move)
    const g2 = this.contact(this.cg), gc2 = (g2[0] + g2[1] + g2[2] + g2[3]) / 4;
    if (this.y < gc2) { this.vy = Math.max(this.vy, clamp((gc2 - this.y) / h, 0, 12)); this.y = gc2; this.ground = true; }
    const M = S.map, m = 1.5;
    if (this.x < m || this.x > M.W - m) { this.x = clamp(this.x, m, M.W - m); this.vx = 0; }
    if (this.z < m || this.z > M.D - m) { this.z = clamp(this.z, m, M.D - m); this.vz = 0; }
  }
}
