// Assalto Baso — the entity / vehicle framework. Vehicles, drones, mechs... are sim entities like the zombie
// horde: pure JS, deterministic, stepped by the mode, hit through S.hittables, carried online in the mode's
// net.snap/apply, drawn by a view plugin (vehicles/view.js). Nothing here touches three.js or the DOM.
// The full guide is the "Vehicles" section of ../ARCHITECTURE.md.
//
// Lifecycle inside a mode:
//   init(S):   S.ents = new Entities(S); S.ents.addPad({ kind: 'jeep', team: 0, x, z, yaw })   // or S.ents.add(new Jeep(S, {...}))
//   post(S,dt): S.ents.step(dt)                    // after the players moved (the riders' inputs of this tick)
//   use(S,p,held,pressed): if (pressed) S.ents.use(p)   // E: enter the nearest free seat / leave
//   net:       { snap: (S) => S.ents.pack(), apply: (S, d) => S.ents.unpack(d) }
// A seated player (p.ride = { ent, k, hidden }) does not walk: the sim calls S.ents.ride(p, inp) instead of
// move() (sim.stepPlayer), which keeps it on its seat and filters what its own weapon may do; the vehicle
// reads the seat's last input (p.inp) through mapInput() and moves in step().
//
// Seats: { dx, dy, dz (vehicle frame: x right, y up from the vehicle's bottom, z back), role: 'drive' | 'gun' |
// 'passenger', camera: 'third' | 'first', shoot (passenger may use its own weapons), hidden (inside the hull:
// bullets and blasts cannot reach the rider), weapon (a VWEAPONS id mounted on this seat), mount: [x, y, z]
// (pivot of that weapon), arc (max turret yaw off the hull, radians; omit = 360°), name }.
import { rayBox, EYE_CROUCH, H_CROUCH, H_STAND, R as PR, blankInput, dirOf } from '../sim.js';
import { TICK } from '../meta.js';
import { VWEAPONS, fireLauncher } from './weapons.js';
import { BotDriver } from './driver.js';

const r3 = (v) => Math.round(v * 1000) / 1000;
const TAU = Math.PI * 2;
const wrap = (a) => { a = (a + Math.PI) % TAU; if (a < 0) a += TAU; return a - Math.PI; };
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
// weapons that count as blasts against vehicles (the rest are bullets)
export const BLAST = new Set(['frag', 'razzo', 'tagliola', 'veicolo', 'bomba', 'esplosivo', 'urto']);

export class Entity {
  // kind: registry id (VEHICLE_TYPES key); id: unique per sim; x/y/z: position (y = bottom); yaw: heading
  // (yaw 0 faces -z, + turns left, like the players)
  constructor(S, o = {}) {
    this.S = S; this.id = o.id ?? 0; this.kind = this.constructor.kind;
    this.x = o.x || 0; this.y = o.y || 0; this.z = o.z || 0; this.yaw = o.yaw || 0; this.pitch = 0; this.roll = 0;
    this.vx = 0; this.vy = 0; this.vz = 0;
    this.hp = this.maxHp = o.hp ?? this.constructor.hp; this.team = o.team ?? -1; this.alive = true; this.gone = false;
    this.spotted = 0; this.lastBy = -1;
    // display state (eased on online guests, see Entities.frame) and the reconciliation error of a predicted vehicle
    this.dx = this.x; this.dy = this.y; this.dz = this.z; this.dyaw = this.yaw; this.err = { x: 0, y: 0, z: 0 }; this.age = 0;
  }
  // collision / hit volume: [halfX, height, halfZ] in the entity frame (an oriented box around x/z)
  static size = [1, 1.5, 1];
  static hp = 500;
  static kind = 'entity';
  // damage multipliers: bullets and blasts (BLAST weapons)
  static RESIST = { bullet: 1, blast: 1 };
  // numeric fields carried in the online snapshot, in order (rounded to mm)
  static NET = ['x', 'y', 'z', 'yaw', 'pitch', 'roll', 'vx', 'vy', 'vz', 'hp'];
  get h() { return this.constructor.size[1]; }           // bots aim at y + h * 0.6
  get vehicle() { return true; }
  step(dt) {}                                 // physics and AI; deterministic: use this.S.rng only
  // a world point in the entity frame (lx right, lz back) and back
  toLocal(x, z, o = {}) { const c = Math.cos(this.yaw), n = Math.sin(this.yaw), dx = x - this.x, dz = z - this.z; o.x = dx * c - dz * n; o.z = dx * n + dz * c; return o; }
  toWorld(lx, lz, o = {}) { const c = Math.cos(this.yaw), n = Math.sin(this.yaw); o.x = this.x + lx * c + lz * n; o.z = this.z - lx * n + lz * c; return o; }
  hitRay(ox, oy, oz, dx, dy, dz, max) {
    const [hx, h, hz] = this.constructor.size, c = Math.cos(this.yaw), n = Math.sin(this.yaw);
    const lx = (ox - this.x) * c - (oz - this.z) * n, lz = (ox - this.x) * n + (oz - this.z) * c;
    const ldx = dx * c - dz * n, ldz = dx * n + dz * c;
    const t = rayBox(lx, oy, lz, ldx, dy, ldz, -hx, this.y, -hz, hx, this.y + h, hz, max);
    return t < max ? t : null;
  }
  friendOf(p) { const S = this.S; return !!p && !S.ffa && !S.rules.friendly && this.team >= 0 && p.team === this.team; }
  resist(w) { const R = this.constructor.RESIST; return BLAST.has(w) ? R.blast : R.bullet; }
  damage(dmg, by, w, x = this.x, y = this.y + this.h * 0.6, z = this.z) {
    const S = this.S;
    if (!this.alive || S.mirror || !(dmg > 0)) return;
    if (by && this.friendOf(by) && w !== 'world') return;
    const d = dmg * this.resist(w);
    if (d <= 0) return;
    this.hp -= d; if (by) { this.lastBy = by.i; by.spotted = Math.max(by.spotted, 2); }
    const kill = this.hp <= 0;
    S.ev.push({ k: 'hit', p: by ? by.i : -1, v: -1, dmg: Math.round(d), head: false, x, y, z, kill, veh: this.id });
    if (kill) { this.hp = 0; this.alive = false; S.ev.push({ k: 'ent', what: 'destroyed', id: this.id, by: by?.i ?? -1, w, x: this.x, y: this.y, z: this.z }); this.destroyed(by, w); }
  }
  destroyed(by) {}                             // eject the seats, spawn wreck fx events...
  impulse() {}
  pack() { return [this.id, this.kind, (this.alive ? 1 : 0) | (this.gone ? 2 : 0), this.team, ...this.constructor.NET.map((k) => r3(this[k] || 0))]; }
  unpack(a) { this.alive = !!(a[2] & 1); this.gone = !!(a[2] & 2); this.team = a[3]; this.constructor.NET.forEach((k, j) => { this[k] = a[4 + j]; }); }
}

export class Vehicle extends Entity {
  static kind = 'vehicle';
  static SEATS = [{ dx: -0.4, dy: 1.1, dz: 0, role: 'drive', camera: 'third' }];
  static NET = [...Entity.NET, 'throttle', 'steer', 'flipT', 'burnT'];
  // chase camera: distance behind, height of the pivot above the bottom, minimum distance
  static CAM = { dist: 6.5, up: 2.0, near: 2 };
  static WRECK = 6;          // seconds a wreck stays before it is cleared
  static BURN = 0.25;        // below this share of health the vehicle burns (and then blows up)
  static SMOKE = 0.5;        // below this it smokes
  static CREW_DMG = 220;     // damage to everyone aboard when it blows up
  static MASS = 1;           // vehicle-vehicle pushes
  static VMAX = 20;          // top speed (HUD, bots, sound)
  constructor(S, o = {}) {
    super(S, o);
    const SE = this.constructor.SEATS;
    this.seats = SE.map(() => -1); this.throttle = 0; this.steer = 0; this.brake = false; this.boost = false;
    this.flipT = 0; this.burnT = 0; this.wreckT = 0; this.idleT = 0; this.pad = o.pad ?? -1; this.home = o.team ?? -1;
    // mounted weapons: aim (world yaw / pitch), cooldown, heat, the seat's fire button
    this.guns = SE.map((s) => (s.weapon ? { yaw: this.yaw, pitch: 0, cd: 0, heat: 0, fire: false, ty: this.yaw, tp: 0, over: false } : null));
  }
  seat(k) { return this.constructor.SEATS[k]; }
  driverSeat() { return this.constructor.SEATS.findIndex((s) => s.role === 'drive'); }
  driver() { const k = this.driverSeat(); return k >= 0 && this.seats[k] >= 0 ? this.S.players[this.seats[k]] : null; }
  crew() { return this.seats.filter((i) => i >= 0).map((i) => this.S.players[i]); }
  freeSeat() { return this.seats.indexOf(-1); }
  get speed() { return Math.hypot(this.vx, this.vz); }
  get burning() { return this.alive && this.hp < this.maxHp * this.constructor.BURN; }
  get smoking() { return this.alive && this.hp < this.maxHp * this.constructor.SMOKE; }
  get flipped() { return Math.abs(this.roll) > 1.15 || Math.abs(this.pitch) > 1.15; }
  // who may sit: a crew of another team keeps you out; dead, wrecked or cleared vehicles take nobody
  canEnter(p, k = this.freeSeat()) {
    if (!this.alive || this.gone || !p.alive || k < 0 || k >= this.seats.length || this.seats[k] >= 0) return false;
    if (!this.S.ffa) for (const i of this.seats) if (i >= 0 && this.S.players[i]?.team !== p.team) return false;
    return true;
  }
  // the seat E picks: the driver's when free, else the first free one (a gun before a bench)
  bestSeat(p) {
    const SE = this.constructor.SEATS;
    let best = -1, bs = -1;
    SE.forEach((s, k) => { if (this.seats[k] >= 0) return; const sc = s.role === 'drive' ? 3 : s.role === 'gun' ? 2 : 1; if (sc > bs) { bs = sc; best = k; } });
    return this.canEnter(p, best) ? best : -1;
  }
  enter(p, k = this.bestSeat(p)) {
    if (!this.canEnter(p, k)) return false;
    this.seats[k] = p.i; p.ride = { ent: this.id, k, hidden: !!this.seat(k).hidden };
    if (this.seat(k).role === 'drive' || this.team < 0) this.team = p.team;
    p.cr = 1; p.h = H_CROUCH; p.vx = p.vy = p.vz = 0; p.ads = false; p.sprint = false;
    this.idleT = 0;
    this.S.ev.push({ k: 'ent', what: 'enter', id: this.id, p: p.i, seat: k });
    return true;
  }
  switchSeat(p, k) {
    const from = this.seats.indexOf(p.i);
    if (from < 0 || k === from || k < 0 || k >= this.seats.length || this.seats[k] >= 0) return false;
    this.seats[from] = -1; this.seats[k] = p.i; p.ride = { ent: this.id, k, hidden: !!this.seat(k).hidden };
    if (this.seat(k).role === 'drive') this.team = p.team;
    this.S.ev.push({ k: 'ent', what: 'seat', id: this.id, p: p.i, seat: k });
    return true;
  }
  nextSeat(from) { const n = this.seats.length; for (let j = 1; j < n; j++) { const k = (from + j) % n; if (this.seats[k] < 0) return k; } return -1; }
  // out of the vehicle: the first free spot beside it (left, right, behind, in front, on the roof)
  leave(p) {
    const k = this.seats.indexOf(p.i); if (k < 0) { if (p.ride?.ent === this.id) p.ride = null; return; }
    this.seats[k] = -1; p.ride = null;
    const W = this.S.world, [hx, h, hz] = this.constructor.size, s = this.seat(k), side = s.dx < 0 ? -1 : 1, o = {};
    const spots = [[side * (hx + 0.75), s.dz], [-side * (hx + 0.75), s.dz], [0, hz + 0.9], [0, -hz - 0.9], [side * (hx + 0.75), s.dz + 1.6], [side * (hx + 0.75), s.dz - 1.6]];
    let put = null;
    for (const [lx, lz] of spots) {
      this.toWorld(lx, lz, o);
      if (o.x < 0.5 || o.z < 0.5 || o.x > this.S.map.W - 0.5 || o.z > this.S.map.D - 0.5) continue;
      const g = W.boxTop(o.x, o.z, this.y + 1.2, PR, 1);
      if (W.overlaps(o.x - PR, g + 0.05, o.z - PR, o.x + PR, g + H_STAND, o.z + PR, 1) < 0) { put = { x: o.x, y: g, z: o.z }; break; }
    }
    if (!put) put = { x: this.x, y: this.y + h + 0.05, z: this.z };
    p.x = put.x; p.y = put.y; p.z = put.z; p.vx = this.vx * 0.3; p.vz = this.vz * 0.3; p.vy = 0; p.ground = true; p.cr = 0; p.h = H_STAND;
    if (this.seat(k).role === 'drive') { this.throttle = 0; this.steer = 0; this.brake = true; }
    if (this.guns[k]) this.guns[k].fire = false;
    this.S.ev.push({ k: 'ent', what: 'leave', id: this.id, p: p.i, seat: k });
  }
  // a seat's eye in the world (pitch and roll tilt it a little)
  seatPos(k, o = {}) {
    const s = this.constructor.SEATS[k], c = Math.cos(this.yaw), n = Math.sin(this.yaw);
    o.x = this.x + s.dx * c + s.dz * n; o.z = this.z - s.dx * n + s.dz * c;
    o.y = this.y + s.dy - s.dz * Math.sin(this.pitch) - s.dx * Math.sin(this.roll);
    return o;
  }
  // the pivot of a seat's mounted weapon
  mountPos(k, o = {}) {
    const s = this.constructor.SEATS[k], m = s.mount || [s.dx, s.dy, s.dz], c = Math.cos(this.yaw), n = Math.sin(this.yaw);
    o.x = this.x + m[0] * c + m[2] * n; o.z = this.z - m[0] * n + m[2] * c; o.y = this.y + m[1] - m[2] * Math.sin(this.pitch) - m[0] * Math.sin(this.roll);
    return o;
  }
  // the player's input record -> this seat's controls. Drive: W/S throttle (S brakes, then reverses), A/D steer,
  // Space handbrake, Shift boost. Gun: the view aims the mounted weapon, fire shoots. Passengers: nothing here.
  mapInput(k, inp) {
    const s = this.constructor.SEATS[k];
    if (s.role === 'drive') { this.throttle = clamp(inp.mz, -1, 1); this.steer = clamp(-inp.mx, -1, 1); this.brake = !!inp.jump; this.boost = !!inp.sprint; }
    const g = this.guns[k];
    if (g) { g.ty = inp.yaw; g.tp = inp.pitch; g.fire = !!inp.fire; }
  }
  // no driver: engine idle, handbrake on
  idle() { this.throttle = 0; this.steer = 0; this.brake = true; this.boost = false; }
  // camera hook for the view: where a seated player's camera goes (read-only on the sim). mode: 'third' | 'first'.
  // Uses the display position (eased online). Returns { x, y, z, yaw, pitch, fp, aim, px, py, pz } (p* = the orbit pivot).
  camera(k, aimYaw, aimPitch, mode = 'third', o = {}) {
    const s = this.constructor.SEATS[k], C = this.constructor.CAM, dx = this.dx + this.err.x, dy = this.dy + this.err.y, dz = this.dz + this.err.z;
    const aim = s.role === 'gun' || !!s.shoot;
    const cy = Math.cos(this.dyaw), sy = Math.sin(this.dyaw);
    if (mode === 'first' || s.camera === 'first' && mode !== 'third') {
      const m = s.weapon ? (s.mount || [s.dx, s.dy, s.dz]) : [s.dx, s.dy, s.dz], up = s.weapon ? 0.45 : 0;
      o.x = dx + m[0] * cy + m[2] * sy; o.z = dz - m[0] * sy + m[2] * cy; o.y = dy + m[1] + up; o.yaw = aimYaw; o.pitch = aimPitch; o.fp = !s.weapon && !!s.shoot; o.aim = aim; o.first = true;
      o.px = o.x; o.py = o.y; o.pz = o.z; return o;
    }
    // orbit around a pivot above the hull (a gunner orbits its turret)
    const m = s.weapon && s.mount ? s.mount : [0, C.up, 0];
    const px = dx + m[0] * cy + m[2] * sy, pz = dz - m[0] * sy + m[2] * cy, py = dy + Math.max(m[1] + 0.6, C.up);
    const back = C.dist, c = Math.cos(aimYaw), n = Math.sin(aimYaw), pc = Math.cos(aimPitch);
    o.px = px; o.py = py; o.pz = pz;
    o.x = px + n * back * pc; o.z = pz + c * back * pc; o.y = py - Math.sin(aimPitch) * back + 0.4;
    o.yaw = aimYaw; o.pitch = aimPitch; o.fp = false; o.aim = aim; o.first = false;
    return o;
  }
  // mounted weapons: slew towards the seat's aim (within the arc), fire with heat
  stepGuns(dt) {
    const SE = this.constructor.SEATS;
    for (let k = 0; k < SE.length; k++) {
      const g = this.guns[k]; if (!g) continue;
      const W = VWEAPONS[SE[k].weapon]; if (!W) continue;
      const pi = this.seats[k];
      if (pi < 0) { g.fire = false; g.ty = g.yaw; g.tp = g.pitch * 0.98; }
      let ty = g.ty;
      if (SE[k].arc != null) { const rel = clamp(wrap(ty - this.yaw), -SE[k].arc, SE[k].arc); ty = this.yaw + rel; }
      const mt = W.turn * dt;
      g.yaw = wrap(g.yaw + clamp(wrap(ty - g.yaw), -mt, mt));
      g.pitch = clamp(g.pitch + clamp(g.tp - g.pitch, -mt, mt), W.pitch[0], W.pitch[1]);
      if (g.cd > 0) g.cd -= dt;
      g.heat = Math.max(0, g.heat - W.cool * dt);
      if (g.over && g.heat < 0.35) g.over = false;
      if (g.fire && pi >= 0 && !g.over && g.cd <= 0 && !this.S.frozen(this.S.players[pi])) this.fireGun(k, W, g);
    }
  }
  fireGun(k, W, g) {
    const S = this.S, p = S.players[this.seats[k]]; if (!p || !p.alive) return;
    g.cd += 1 / W.rate; if (g.cd < 0) g.cd = 0.5 / W.rate;
    g.heat += W.heat; if (g.heat >= 1) { g.over = true; S.ev.push({ k: 'ent', what: 'overheat', id: this.id, p: p.i }); }
    const o = this.mountPos(k), d = dirOf(g.yaw, g.pitch, {}), L = W.len || 1.2;
    const ox = o.x + d.x * L, oy = o.y + d.y * L, oz = o.z + d.z * L;
    if (W.launch) { W.launch(S, p, this, ox, oy, oz, g); return; }
    const a = S.rng() * TAU, r = W.spread * Math.sqrt(S.rng()), dd = dirOf(g.yaw + Math.cos(a) * r, g.pitch + Math.sin(a) * r, {});
    const n0 = S.ev.length;
    p.shots++; p.spotted = 1.5;
    S.hitscan(p, ox, oy, oz, dd.x, dd.y, dd.z, W, 1, true);
    for (let i = n0; i < S.ev.length; i++) if (S.ev[i].k === 'shot') S.ev[i].veh = this.id;
  }
  // damage states: smoke, then fire (the health drains until it blows up)
  tickState(dt) {
    if (this.burning) {
      this.burnT += dt;
      this.hp -= this.maxHp * 0.045 * dt;
      if (this.hp <= 0) {
        const S = this.S, q = this.lastBy >= 0 ? S.players[this.lastBy] : null, by = q && !this.friendOf(q) ? q : null;
        this.hp = 0; this.alive = false;
        S.ev.push({ k: 'ent', what: 'destroyed', id: this.id, by: by?.i ?? -1, w: 'veicolo', x: this.x, y: this.y, z: this.z });
        this.destroyed(by, 'veicolo');
      }
    } else this.burnT = 0;
    this.spotted = this.speed > 3 || this.throttle ? 1 : Math.max(0, this.spotted - dt);
    if (!this.seats.some((i) => i >= 0)) this.idleT += dt; else this.idleT = 0;
  }
  // it blows up: a blast around it, everyone aboard is thrown out (and tagged out), the wreck stays a while
  destroyed(by) {
    const S = this.S, C = this.constructor;
    this.wreckT = C.WRECK; this.burnT = 0; this.throttle = 0; this.steer = 0;
    for (const p of this.crew()) {
      this.leave(p);
      if (S.mirror) continue;
      p.inv = 0;
      S.damage(p, C.CREW_DMG, by && by !== p ? by : null, 'veicolo', false, p.x, p.y + 1, p.z);
    }
    this.guns.forEach((g) => { if (g) g.fire = false; });
    if (by && !S.mirror) { by.score += 2; by.vkills = (by.vkills || 0) + 1; }
    if (!S.mirror) S.explode(this.x, this.y + 1, this.z, 95, 6.5, by || null, 'veicolo', 6);
    this.vy = Math.max(this.vy, 4); this.roll += (S.rng() - 0.5) * 0.6;
  }
  // a fresh vehicle on its pad
  reset(x, y, z, yaw, team = this.home) {
    this.x = this.dx = x; this.y = this.dy = y; this.z = this.dz = z; this.yaw = this.dyaw = yaw; this.pitch = this.roll = 0;
    this.vx = this.vy = this.vz = 0; this.hp = this.maxHp; this.alive = true; this.gone = false; this.team = team; this.lastBy = -1;
    this.flipT = 0; this.burnT = 0; this.wreckT = 0; this.idleT = 0; this.idle();
    for (const pi of this.seats) if (pi >= 0) { const p = this.S.players[pi]; if (p) p.ride = null; }
    this.seats.fill(-1);
    this.guns.forEach((g) => { if (g) Object.assign(g, { yaw, pitch: 0, ty: yaw, tp: 0, cd: 0, heat: 0, fire: false, over: false }); });
    this.err.x = this.err.y = this.err.z = 0;
  }
  pack() { return [...super.pack(), this.seats.slice(), this.guns.map((g) => (g ? [r3(g.yaw), r3(g.pitch), Math.round(g.heat * 100) / 100, g.over ? 1 : 0] : 0))]; }
  unpack(a) {
    super.unpack(a);
    const n = 4 + this.constructor.NET.length;
    if (Array.isArray(a[n])) this.seats = a[n].slice();
    const G = a[n + 1];
    if (Array.isArray(G)) G.forEach((g, k) => { const m = this.guns[k]; if (g && m) { m.yaw = g[0]; m.pitch = g[1]; m.heat = g[2]; m.over = !!g[3]; } });
  }
}

// the registry other packages add their types to: VEHICLE_TYPES.jeep = Jeep (class extends Vehicle, static kind = 'jeep')
export const VEHICLE_TYPES = {};
export function registerVehicle(cls) { VEHICLE_TYPES[cls.kind] = cls; return cls; }

// circles along a vehicle's length (collisions between vehicles and with players): [lz, radius]
function circles(e) {
  const [hx, , hz] = e.constructor.size, n = Math.max(1, Math.round(hz / hx)), out = [];
  for (let k = 0; k < n; k++) out.push(n === 1 ? 0 : -hz + hx + (2 * (hz - hx) * k) / (n - 1));
  return out;
}

// the set of entities of a sim: stepping, E to enter/leave, pads and respawns, collisions, rockets, mines,
// pickups and lock-on, the hittable for shots and blasts, net pack/unpack, guest prediction of a driven vehicle
export class Entities {
  constructor(S) {
    this.S = S; this.list = []; this.nid = 1; this.pads = []; this.rockets = []; this.mines = []; this.pick = []; this.rid = 1;
    this.locks = new Map(); this.fin = blankInput(); this.frameT = -1;
    S.ents = this;
    S.hittables.push(this.hittable());
  }
  add(e) { e.id = e.id || this.nid++; this.nid = Math.max(this.nid, e.id + 1); this.list.push(e); return e; }
  get(id) { for (const e of this.list) if (e.id === id) return e; return null; }
  // a respawn pad: { kind, team, x, z, yaw, delay = 25 } -> its vehicle now, a fresh one `delay` s after it is lost
  addPad(pad) {
    const C = VEHICLE_TYPES[pad.kind]; if (!C) throw new Error(`veicolo sconosciuto: ${pad.kind}`);
    const P = { delay: 25, yaw: 0, team: -1, ...pad, i: this.pads.length, t: 0 };
    const y = this.S.world.ground(P.x, P.z);
    const e = this.add(new C(this.S, { x: P.x, y, z: P.z, yaw: P.yaw, team: P.team, pad: P.i }));
    P.ent = e.id; this.pads.push(P);
    return e;
  }
  vehicleOf(p) { return p.ride ? this.get(p.ride.ent) : null; }
  // ───────── per tick (after the players moved)
  step(dt) {
    const S = this.S, P = S.players;
    for (const e of this.list) {
      if (!e.alive) { if (!e.gone) { e.wreckT -= dt; e.vx *= 0.96; e.vz *= 0.96; e.step?.(dt); if (e.wreckT <= 0) { e.gone = true; S.ev.push({ k: 'ent', what: 'gone', id: e.id }); } } continue; }
      if (e.seats) {
        // riders who are out of play leave their seat
        e.seats.forEach((pi, k) => { if (pi < 0) return; const p = P[pi]; if (!p || !p.alive || p.ride?.ent !== e.id) { e.seats[k] = -1; if (p && p.ride?.ent === e.id) p.ride = null; } });
        if (e.driverSeat() < 0 || e.seats[e.driverSeat()] < 0) e.idle?.();
        e.seats.forEach((pi, k) => { if (pi >= 0 && P[pi].inp) e.mapInput(k, P[pi].inp); });
      }
      e.tickState?.(dt);
      if (!e.alive) continue;
      e.step(dt);
      e.stepGuns?.(dt);
      if (e.alive) this.placeRiders(e);
    }
    this.collide(dt);
    this.stepPads(dt);
    this.stepLocks(dt);
    this.stepRockets(dt);
    this.stepMines(dt);
    this.stepPickups(dt);
  }
  placeRiders(e) {
    if (!e.seats) return;
    const o = {};
    e.seats.forEach((pi, k) => {
      if (pi < 0) return;
      const p = this.S.players[pi]; e.seatPos(k, o);
      p.x = o.x; p.y = o.y - EYE_CROUCH; p.z = o.z; p.vx = e.vx; p.vy = e.vy; p.vz = e.vz; p.cr = 1; p.h = H_CROUCH; p.ground = true;
    });
  }
  // the sim's hook for a seated player (instead of walking): seat changes (1-4 / next), stay on the seat; returns
  // the input its own weapon sees (crew seats do not shoot personal weapons)
  ride(p, inp) {
    const e = this.get(p.ride.ent);
    if (!e || !e.alive || e.seats.indexOf(p.i) < 0) { p.ride = null; p.cr = 0; return inp; }
    let k = p.ride.k;
    let want = -1;
    if (inp.slot >= 0) want = [0, 1, -1, 2, 3][inp.slot] ?? -1;
    else if (inp.next) want = e.nextSeat(k);
    if (want >= 0 && want !== k && e.switchSeat(p, want)) k = want;
    const o = e.seatPos(k);
    p.x = o.x; p.y = o.y - EYE_CROUCH; p.z = o.z; p.vx = e.vx; p.vy = e.vy; p.vz = e.vz; p.cr = 1; p.h = H_CROUCH; p.ground = true; p.sprint = false;
    const f = this.fin; Object.assign(f, inp); f.slot = -1; f.next = 0; f.nade = false;
    if (!e.seat(k).shoot) { f.fire = false; f.ads = false; f.reload = false; }
    return f;
  }
  // online guest: its own seat predicted on the mirror (the vehicle it drives is stepped locally)
  predictRide(p, inp) {
    const f = this.ride(p, inp);
    const e = p.ride ? this.get(p.ride.ent) : null; if (!e) return f;
    const k = p.ride.k, s = e.seat(k);
    e.mapInput(k, inp);
    if (s.role === 'drive') { e.step(TICK); this.placeRiders(e); }
    else if (e.guns[k]) { const g = e.guns[k], W = VWEAPONS[s.weapon], mt = (W?.turn || 3) / 60; g.yaw = wrap(g.yaw + clamp(wrap(g.ty - g.yaw), -mt, mt)); g.pitch = clamp(g.pitch + clamp(g.tp - g.pitch, -mt, mt), W?.pitch?.[0] ?? -0.4, W?.pitch?.[1] ?? 0.8); }
    return f;
  }
  // AsGuest hooks around a snapshot: remember the driven vehicle, then turn the jump into an eased error
  preSnap(me) {
    const p = this.S.players[me], e = p?.ride ? this.get(p.ride.ent) : null;
    if (!e || e.seat(p.ride.k)?.role !== 'drive') return null;
    return { id: e.id, x: e.x, y: e.y, z: e.z, yaw: e.yaw };
  }
  postSnap(me, before) {
    if (!before) return;
    const e = this.get(before.id), p = this.S.players[me]; if (!e) return;
    if (p.ride?.ent !== e.id) return;
    const ex = before.x - e.x, ey = before.y - e.y, ez = before.z - e.z;
    if (Math.hypot(ex, ey, ez) < 4) { e.err.x += ex; e.err.y += ey; e.err.z += ez; } else e.err.x = e.err.y = e.err.z = 0;
    e.age = 0; e.dx = e.x; e.dy = e.y; e.dz = e.z;
    e.dyaw = e.yaw;
  }
  // per rendered frame (game.present): display positions. Host: the sim state. Guest: the driven vehicle is the
  // predicted state plus an easing error; the others are extrapolated from their last snapshot and eased.
  frame(dt, me = -1) {
    const S = this.S;
    if (this.frameT === S.t && dt > 0 && !S.mirror) return;
    this.frameT = S.t;
    const mine = me >= 0 && S.players[me]?.ride ? S.players[me].ride : null;
    for (const e of this.list) {
      if (!S.mirror) { e.dx = e.x; e.dy = e.y; e.dz = e.z; e.dyaw = e.yaw; continue; }
      const k = Math.exp(-dt * 10); e.err.x *= k; e.err.y *= k; e.err.z *= k;
      if (mine && mine.ent === e.id && e.seat?.(mine.k)?.role === 'drive') { e.dx = e.x; e.dy = e.y; e.dz = e.z; e.dyaw = e.yaw; continue; }
      e.age = Math.min(0.3, e.age + dt);
      const tx = e.x + e.vx * e.age, ty = e.y + Math.max(0, e.vy) * e.age * 0.5, tz = e.z + e.vz * e.age;
      if (Math.hypot(tx - e.dx, tz - e.dz) > 6) { e.dx = tx; e.dy = ty; e.dz = tz; e.dyaw = e.yaw; }
      const f = Math.min(1, dt * 14);
      e.dx += (tx - e.dx) * f; e.dy += (ty - e.dy) * f; e.dz += (tz - e.dz) * f; e.dyaw += wrap(e.yaw - e.dyaw) * f;
    }
    // riders sit on the displayed vehicles (guest)
    if (S.mirror) for (const e of this.list) {
      if (!e.seats || !e.alive) continue;
      const ox = e.x, oy = e.y, oz = e.z, oyw = e.yaw, o = {};
      e.x = e.dx + e.err.x; e.y = e.dy + e.err.y; e.z = e.dz + e.err.z; e.yaw = e.dyaw;
      e.seats.forEach((pi, k) => { if (pi < 0 || pi === me) return; const p = S.players[pi]; if (!p) return; e.seatPos(k, o); p.x = o.x; p.y = o.y - EYE_CROUCH; p.z = o.z; p.cr = 1; p.h = H_CROUCH; });
      e.x = ox; e.y = oy; e.z = oz; e.yaw = oyw;
    }
  }
  // E: leave the vehicle you ride, or enter the closest one you can (within reach of its hull)
  use(p) {
    if (p.ride) { this.get(p.ride.ent)?.leave(p); if (p.ride) p.ride = null; return true; }
    const e = this.near(p);
    return e ? e.enter(p) : false;
  }
  // the vehicle within reach of p (hull distance < 1.6 m) that p could enter
  near(p, reach = 1.6) {
    let best = null, bd = reach;
    const o = {};
    for (const e of this.list) {
      if (!e.alive || e.gone || !e.seats || e.bestSeat(p) < 0) continue;
      const [hx, h, hz] = e.constructor.size; e.toLocal(p.x, p.z, o);
      if (p.y > e.y + h + 0.5 || p.y < e.y - 1.5) continue;
      const d = Math.hypot(Math.max(0, Math.abs(o.x) - hx), Math.max(0, Math.abs(o.z) - hz));
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }
  // ───────── collisions: vehicles against vehicles (pushed apart, crash damage), players pushed out of hulls,
  // enemies hit by a fast vehicle are knocked out ('veicolo')
  collide() {
    const S = this.S, L = this.list.filter((e) => !e.gone && e.seats), o = {};
    for (let a = 0; a < L.length; a++) for (let b = a + 1; b < L.length; b++) {
      const A = L[a], B = L[b];
      const ra = A.constructor.size[0], rb = B.constructor.size[0];
      if (Math.hypot(A.x - B.x, A.z - B.z) > A.constructor.size[2] + B.constructor.size[2] + 0.5) continue;
      if (Math.abs(A.y - B.y) > Math.max(A.h, B.h)) continue;
      for (const la of circles(A)) for (const lb of circles(B)) {
        const pa = A.toWorld(0, la, {}), pb = B.toWorld(0, lb, {});
        const dx = pb.x - pa.x, dz = pb.z - pa.z, d = Math.hypot(dx, dz), m = ra + rb;
        if (d >= m) continue;
        const nx = d > 1e-4 ? dx / d : 1, nz = d > 1e-4 ? dz / d : 0, pen = m - d;
        const ma = A.alive ? A.constructor.MASS : 50, mb = B.alive ? B.constructor.MASS : 50, ka = mb / (ma + mb), kb = ma / (ma + mb);
        A.x -= nx * pen * ka; A.z -= nz * pen * ka; B.x += nx * pen * kb; B.z += nz * pen * kb;
        const rv = (B.vx - A.vx) * nx + (B.vz - A.vz) * nz;
        if (rv < 0) {
          const j = -rv * 1.3;
          A.vx -= nx * j * ka; A.vz -= nz * j * ka; B.vx += nx * j * kb; B.vz += nz * j * kb;
          if (-rv > 7) { const dmg = (-rv - 7) * 14; A.damage(dmg * ka * 2, B.driver(), 'urto'); B.damage(dmg * kb * 2, A.driver(), 'urto'); S.ev.push({ k: 'ent', what: 'crash', id: A.id, x: (pa.x + pb.x) / 2, y: A.y + 0.8, z: (pa.z + pb.z) / 2, v: -rv }); }
        }
      }
    }
    for (const e of L) {
      if (!e.alive && e.gone) continue;
      const [hx, h, hz] = e.constructor.size;
      for (const p of S.players) {
        if (!p.alive || p.ride) continue;
        if (p.y > e.y + h - 0.2 || p.y + p.h < e.y + 0.1) continue;
        e.toLocal(p.x, p.z, o);
        const ex = hx + PR - Math.abs(o.x), ez = hz + PR - Math.abs(o.z);
        if (ex <= 0 || ez <= 0) continue;
        // the hull's speed at that point, towards the player
        const vel = (e.vx * (p.x - e.x) + e.vz * (p.z - e.z)) / Math.max(0.5, Math.hypot(p.x - e.x, p.z - e.z));
        let lx = o.x, lz = o.z;
        if (ex < ez) lx = Math.sign(o.x || 1) * (hx + PR + 0.01); else lz = Math.sign(o.z || 1) * (hz + PR + 0.01);
        const w = e.toWorld(lx, lz, {});
        if (S.world.overlaps(w.x - PR, p.y + 0.05, w.z - PR, w.x + PR, p.y + p.h, w.z + PR, 1) < 0) { p.x = w.x; p.z = w.z; }
        if (vel > 4 && e.alive && !S.mirror) {
          const drv = e.driver();
          if (!(drv && !S.ffa && drv.team === p.team && !S.rules.friendly)) {
            p.vx += e.vx * 0.6; p.vz += e.vz * 0.6; p.vy = Math.max(p.vy, 3); p.ground = false;
            S.damage(p, vel * 13, drv && drv !== p ? drv : null, 'veicolo', false, p.x, p.y + 1, p.z);
          }
        }
      }
    }
  }
  // ───────── pads: a lost vehicle comes back after the pad's delay; one left empty far away for long goes home
  stepPads(dt) {
    const S = this.S;
    for (const P of this.pads) {
      const e = this.get(P.ent); if (!e) continue;
      if (!e.alive || e.gone) {
        if (!e.alive && !e.gone) continue;
        P.t += dt;
        if (P.t >= P.delay) {
          // wait for a clear pad
          const busy = S.players.some((q) => q.alive && !q.ride && Math.hypot(q.x - P.x, q.z - P.z) < 3) || this.list.some((o) => o !== e && o.alive && Math.hypot(o.x - P.x, o.z - P.z) < 4);
          if (busy) continue;
          P.t = 0; e.reset(P.x, S.world.ground(P.x, P.z), P.z, P.yaw, P.team);
          S.ev.push({ k: 'ent', what: 'respawn', id: e.id, x: P.x, y: e.y, z: P.z });
        }
      } else {
        P.t = 0;
        const far = Math.hypot(e.x - P.x, e.z - P.z) > 30;
        if (e.idleT > (far ? 60 : 1e9) || (e.flipped && e.idleT > 20)) { e.reset(P.x, S.world.ground(P.x, P.z), P.z, P.yaw, P.team); S.ev.push({ k: 'ent', what: 'respawn', id: e.id, x: P.x, y: e.y, z: P.z }); }
      }
    }
  }
  // ───────── lock-on: a player aiming a launcher (ADS) at an enemy vehicle for LOCK_T seconds locks it
  stepLocks(dt) {
    const S = this.S, d = {}, o = {};
    for (const p of S.players) {
      const g = p.alive && !p.ride && p.cur === 2 ? p.guns[2] : null, W = g ? VWEAPONS[g.id] : null;
      if (!W?.lock || !p.ads || p.switchT > 0) { if (this.locks.has(p.i)) this.locks.delete(p.i); continue; }
      const ey = S.eye(p); dirOf(p.yaw, p.pitch, d);
      let best = null, ba = W.lock.cone;
      for (const e of this.list) {
        if (!e.alive || e.gone || e.friendOf(p) || !e.seats) continue;
        e.toWorld(0, 0, o); const cy = e.y + e.h * 0.5, dx = o.x - p.x, dy = cy - ey, dz = o.z - p.z, L = Math.hypot(dx, dy, dz);
        if (L > W.lock.range || L < 4) continue;
        const a = Math.acos(clamp((dx * d.x + dy * d.y + dz * d.z) / L, -1, 1));
        if (a < ba && S.world.clear(p.x, ey, p.z, o.x, cy, o.z, 3)) { ba = a; best = e; }
      }
      const cur = this.locks.get(p.i);
      if (!best) { if (cur) this.locks.delete(p.i); continue; }
      if (cur && cur.id === best.id) { const was = cur.t; cur.t += dt; if (was < W.lock.time && cur.t >= W.lock.time) S.ev.push({ k: 'ent', what: 'lock', p: p.i, id: best.id }); }
      else this.locks.set(p.i, { id: best.id, t: 0 });
    }
  }
  // the vehicle p has locked (null while still acquiring)
  lockOf(p, need = true) { const L = this.locks.get(p.i), g = p.guns[2], W = g ? VWEAPONS[g.id] : null; if (!L) return null; if (need && (!W?.lock || L.t < W.lock.time)) return null; return { e: this.get(L.id), t: L.t, full: W?.lock ? L.t / W.lock.time : 0 }; }
  // touch auto-fire: never with a mine in hand, and the launcher only once it has locked a vehicle
  autoFireOk(p) { const g = !p.ride && p.cur === 2 ? p.guns[2] : null, W = g ? VWEAPONS[g.id] : null; if (!W) return true; return !!W.lock && !!this.lockOf(p); }
  lockedBy(e) { for (const [pi, L] of this.locks) { const p = this.S.players[pi], W = VWEAPONS[p?.guns[2]?.id]; if (L.id === e.id && W?.lock && L.t >= W.lock.time) return p; } return null; }
  // ───────── rockets (projectiles of the launcher and of vehicle weapons): homing when locked
  launch(owner, x, y, z, dx, dy, dz, o = {}) {
    if (this.S.mirror) return null;
    const sp = o.speed || 48;
    const r = { id: this.rid++, owner: owner ? owner.i : -1, team: owner ? owner.team : -1, x, y, z, vx: dx * sp, vy: dy * sp, vz: dz * sp, t: 0, lock: o.lock ?? 0, dmg: o.dmg ?? 420, blast: o.blast ?? 110, r: o.radius ?? 4, w: o.w || 'razzo', veh: o.veh ?? 0, turn: o.turn ?? 2.2 };
    this.rockets.push(r);
    this.S.ev.push({ k: 'ent', what: 'launch', p: r.owner, x, y, z, w: r.w, lock: r.lock });
    return r;
  }
  stepRockets(dt) {
    const S = this.S, W = S.world;
    for (let k = this.rockets.length - 1; k >= 0; k--) {
      const r = this.rockets[k];
      r.t += dt;
      const T = r.lock ? this.get(r.lock) : null;
      if (T && T.alive && r.t > 0.2) {
        const sp = Math.hypot(r.vx, r.vy, r.vz), tx = T.x - r.x, ty = T.y + T.h * 0.45 - r.y, tz = T.z - r.z, tl = Math.hypot(tx, ty, tz) || 1;
        const f = Math.min(1, r.turn * dt);
        r.vx += (tx / tl * sp - r.vx) * f; r.vy += (ty / tl * sp - r.vy) * f; r.vz += (tz / tl * sp - r.vz) * f;
        const l2 = Math.hypot(r.vx, r.vy, r.vz) || 1; r.vx *= sp / l2; r.vy *= sp / l2; r.vz *= sp / l2;
      } else r.vy -= 1.5 * dt;
      const sp = Math.hypot(r.vx, r.vy, r.vz), dist = sp * dt, ux = r.vx / sp, uy = r.vy / sp, uz = r.vz / sp;
      let hit = W.raycast(r.x, r.y, r.z, ux, uy, uz, dist, 3, true), ent = null, pl = null;
      if (hit === Infinity) hit = dist + 1;
      for (const e of this.list) { if (!e.alive || e.gone || e.id === r.veh) continue; const t = e.hitRay(r.x, r.y, r.z, ux, uy, uz, Math.min(hit, dist)); if (t != null && t < hit) { hit = t; ent = e; } }
      for (const q of S.players) {
        if (!q.alive || q.i === r.owner || q.ride?.hidden) continue;
        const t = rayBox(r.x, r.y, r.z, ux, uy, uz, q.x - 0.35, q.y, q.z - 0.35, q.x + 0.35, q.y + q.h, q.z + 0.35, Math.min(hit, dist));
        if (t < hit) { hit = t; pl = q; ent = null; }
      }
      if (hit <= dist || r.t > 5 || r.y < -20) {
        const t = Math.min(hit, dist), x = r.x + ux * t, y = r.y + uy * t, z = r.z + uz * t;
        this.rockets.splice(k, 1);
        const owner = r.owner >= 0 ? S.players[r.owner] : null;
        if (ent) ent.damage(r.dmg, owner, r.w, x, y, z);
        if (pl) S.damage(pl, r.blast * 0.6, owner, r.w, false, x, y, z);
        S.explode(x - ux * 0.2, y - uy * 0.2, z - uz * 0.2, r.blast, r.r, owner, r.w, 4);
        continue;
      }
      r.x += r.vx * dt; r.y += r.vy * dt; r.z += r.vz * dt;
    }
  }
  fireLauncher(p) { return fireLauncher(this, p); }
  // ───────── anti-vehicle mines: armed after a moment, set off by an enemy hull over them (not by people)
  placeMine(p) {
    const S = this.S; if (S.mirror) return null;
    const d = dirOf(p.yaw, 0, {}), x = p.x + d.x * 0.9, z = p.z + d.z * 0.9;
    const y = S.world.boxTop(x, z, p.y + 0.6, 0.15, 1);
    const mine = { id: this.rid++, owner: p.i, team: p.team, x, y, z, arm: 1.5 };
    const own = this.mines.filter((m) => m.owner === p.i);
    if (own.length >= 4) this.mines.splice(this.mines.indexOf(own[0]), 1);
    if (this.mines.length >= 40) this.mines.shift();
    this.mines.push(mine);
    S.ev.push({ k: 'ent', what: 'mine', p: p.i, x, y, z });
    return mine;
  }
  stepMines(dt) {
    const S = this.S, o = {};
    for (let k = this.mines.length - 1; k >= 0; k--) {
      const m = this.mines[k];
      if (m.arm > 0) { m.arm -= dt; continue; }
      for (const e of this.list) {
        if (!e.alive || e.gone || !e.seats || (m.team >= 0 && e.team === m.team && !S.ffa && e.crew().length)) continue;
        if (Math.abs(m.y - e.y) > 1.5) continue;
        const [hx, , hz] = e.constructor.size; e.toLocal(m.x, m.z, o);
        if (Math.abs(o.x) > hx + 0.3 || Math.abs(o.z) > hz + 0.3) continue;
        this.mines.splice(k, 1);
        const owner = S.players[m.owner] || null;
        e.damage(650, owner && !e.friendOf(owner) ? owner : null, 'tagliola', m.x, m.y + 0.3, m.z);
        e.impulse?.(0, 0, 7, (S.rng() - 0.5) * 2);
        S.explode(m.x, m.y + 0.3, m.z, 70, 3.5, owner, 'tagliola', 5);
        break;
      }
    }
  }
  // ───────── pickups on the map: { kind: weapon id in slot 2 (razzo, tagliola), x, z, every = 30 }
  addPickup(pk) { const P = { every: 30, ...pk, i: this.pick.length, t: 0, y: this.S.world.ground(pk.x, pk.z) }; this.pick.push(P); return P; }
  stepPickups(dt) {
    const S = this.S;
    for (const P of this.pick) {
      if (P.t > 0) { P.t -= dt; continue; }
      for (const p of S.players) {
        if (!p.alive || p.ride || Math.hypot(p.x - P.x, p.z - P.z) > 1.4 || Math.abs(p.y - P.y) > 1.5) continue;
        const g = p.guns[2], W = VWEAPONS[P.kind];
        if (g && g.id === P.kind && g.mag + g.res >= W.mag + W.reserve) continue;
        p.guns[2] = { id: P.kind, mag: W.mag, res: W.reserve, r: 0 };
        P.t = P.every;
        S.ev.push({ k: 'ent', what: 'pickup', p: p.i, w: P.kind, i: P.i });
        if (p.bot || p.cur === 2) { /* bots pick it up and switch when it matters */ } else S.select(p, 2);
        break;
      }
    }
  }
  // ───────── bots: the mode's goal decides where; this drives the seat. Returns true when the input is filled
  // (a driver), false to let the bot's usual brain aim and shoot (gunners, passengers who shoot).
  botRide(brain, inp) {
    const S = this.S, p = brain.p, e = this.get(p.ride.ent);
    if (!e || !e.alive) { p.ride = null; return false; }
    const k = p.ride.k, s = e.seat(k);
    // bail out of a burning or overturned vehicle
    if ((e.burning && S.rng() < 0.05) || (e.flipped && e.flipT > 1.5)) { e.leave(p); return false; }
    if (s.role === 'drive') {
      const G = S.rules.vehicleGoal?.(S, p, e, brain) || null;
      brain.driver ||= new BotDriver(S);
      brain.driver.drive(e, G, inp, p);
      return true;
    }
    // a passenger without a driver gets out once the vehicle has stopped; and moves to a free gun or the wheel
    if (s.role !== 'gun') {
      const dk = e.driverSeat();
      if (dk >= 0 && e.seats[dk] < 0 && e.speed < 1) { if (S.rng() < 0.3) e.switchSeat(p, dk); else e.leave(p); return false; }
      const gk = e.seats.findIndex((pi, j) => pi < 0 && e.seat(j).role === 'gun');
      if (gk >= 0 && !s.shoot) e.switchSeat(p, gk);
    }
    if (S.rules.passengerOut?.(S, p, e, brain)) { e.leave(p); return false; }
    return false;
  }
  // ───────── shots and blasts
  hittable() {
    const L = this.list;
    return {
      enemy: true,
      ray(ox, oy, oz, dx, dy, dz, max, p) {
        let best = null, bt = max;
        for (let i = 0; i < L.length; i++) {
          const e = L[i]; if (!e.alive || e.gone) continue;
          if (p && p.ride?.ent === e.id) continue;
          const t = e.hitRay(ox, oy, oz, dx, dy, dz, bt);
          if (t != null && t < bt) { bt = t; best = { t, id: i, head: false, friend: e.friendOf(p) }; }
        }
        return best;
      },
      damage(id, dmg, p, w, head, x, y, z) { L[id]?.damage(dmg, p, w, x, y, z); },
      blast(x, y, z, dmg, radius, owner, w) {
        for (const e of L) {
          if (!e.alive || e.gone) continue;
          const [hx, h, hz] = e.constructor.size, o = e.toLocal(x, z, {});
          const d = Math.hypot(Math.max(0, Math.abs(o.x) - hx), Math.max(0, y - (e.y + h), e.y - y), Math.max(0, Math.abs(o.z) - hz));
          if (d >= radius) continue;
          const f = 1 - d / radius;
          e.damage(dmg * f * 1.4, owner, BLAST.has(w) ? w : 'frag', x, y, z);
          e.impulse?.(e.x - x, e.z - z, f * radius * 0.9, (e.S.rng() - 0.5) * f * 2);
        }
      },
    };
  }
  // ───────── net
  pack() {
    const r2 = (v) => Math.round(v * 100) / 100;
    return {
      V: this.list.map((e) => e.pack()),
      R: this.rockets.map((r) => [r.id, r2(r.x), r2(r.y), r2(r.z), r2(r.vx), r2(r.vy), r2(r.vz), r.lock, r.owner]),
      M: this.mines.map((m) => [m.id, m.team, r2(m.x), r2(m.y), r2(m.z), m.arm > 0 ? 0 : 1, m.owner]),
      P: this.pick.map((P) => (P.t > 0 ? Math.ceil(P.t) : 0)),
      L: [...this.locks].map(([pi, L]) => [pi, L.id, r2(L.t)]),
      D: this.pads.map((P) => r2(P.t)),
    };
  }
  unpack(d) {
    if (!d) return;
    const S = this.S;
    const arr = Array.isArray(d) ? d : d.V || [];
    const riders = new Map();
    for (const a of arr) {
      let e = this.get(a[0]);
      if (!e) { const C = VEHICLE_TYPES[a[1]]; if (!C) continue; e = new C(S, { id: a[0] }); this.add(e); }
      e.unpack(a); e.age = 0;
      if (e.seats) e.seats.forEach((pi, k) => { if (pi >= 0) riders.set(pi, { ent: e.id, k, hidden: !!e.seat(k).hidden }); });
    }
    for (const p of S.players) { const r = riders.get(p.i); if (r) { if (!p.ride || p.ride.ent !== r.ent || p.ride.k !== r.k) p.ride = r; } else if (p.ride) p.ride = null; }
    if (Array.isArray(d)) return;
    const old = new Map(this.rockets.map((r) => [r.id, r]));
    this.rockets = (d.R || []).map(([id, x, y, z, vx, vy, vz, lock, owner]) => Object.assign(old.get(id) || { id, t: 0 }, { x, y, z, vx, vy, vz, lock, owner }));
    this.mines = (d.M || []).map(([id, team, x, y, z, armed, owner]) => ({ id, team, x, y, z, arm: armed ? 0 : 1, owner }));
    (d.P || []).forEach((t, i) => { if (this.pick[i]) this.pick[i].t = t; });
    this.locks = new Map((d.L || []).map(([pi, id, t]) => [pi, { id, t }]));
    (d.D || []).forEach((t, i) => { if (this.pads[i]) this.pads[i].t = t; });
  }
}
