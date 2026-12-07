// Assalto Baso — the entity / vehicle interface (a stub: no vehicle ships yet). Vehicles, drones, mechs...
// are sim entities like the zombie horde: pure JS, deterministic, stepped by a mode's rules.tick, hit through
// S.hittables, carried online in the mode's net.snap/apply, drawn by a view plugin (def.view). Nothing here
// touches three.js or the DOM.
//
// Lifecycle inside a mode (see ARCHITECTURE.md, "Add an entity / vehicle"):
//   init(S):   S.ents = new Entities(S); S.ents.add(new MyCar(S, { x, y, z, yaw }))   // also pushes the hittable
//   tick(S,dt): S.ents.step(dt)                    // after the sim moved the players
//   use(S,p):  S.ents.use(p)                       // E: enter the nearest free seat / leave
//   net:       { snap: (S) => S.ents.pack(), apply: (S, d) => S.ents.unpack(d) }
// A seated player is moved by the entity (the sim skips walking for p.ride != null: the mode returns
// speedMul 0 and the entity writes p.x/y/z each tick); its input record is routed through mapInput().
import { rayBox } from '../sim.js';

const r3 = (v) => Math.round(v * 1000) / 1000;

export class Entity {
  // kind: registry id (VEHICLE_TYPES key); id: unique per sim; x/y/z: position (y = bottom); yaw: heading
  constructor(S, o = {}) {
    this.S = S; this.id = o.id ?? 0; this.kind = this.constructor.kind;
    this.x = o.x || 0; this.y = o.y || 0; this.z = o.z || 0; this.yaw = o.yaw || 0; this.pitch = 0;
    this.vx = 0; this.vy = 0; this.vz = 0;
    this.hp = this.maxHp = o.hp ?? this.constructor.hp; this.team = o.team ?? -1; this.alive = true;
  }
  // collision / hit volume: [halfX, height, halfZ] (axis-aligned around x/z; override hitRay for shapes)
  static size = [1, 1.5, 1];
  static hp = 500;
  static kind = 'entity';
  // fields carried in the online snapshot, in order (numbers only; rounded to mm); the guest's mirror
  // interpolates x/y/z/yaw between snapshots like it does players
  static NET = ['x', 'y', 'z', 'yaw', 'pitch', 'vx', 'vy', 'vz', 'hp'];
  step(dt) {}                                 // physics and AI; deterministic: use this.S.rng only
  hitRay(ox, oy, oz, dx, dy, dz, max) {
    const [hx, h, hz] = this.constructor.size;
    const t = rayBox(ox, oy, oz, dx, dy, dz, this.x - hx, this.y, this.z - hz, this.x + hx, this.y + h, this.z + hz, max);
    return t < max ? t : null;
  }
  damage(dmg, by, w) {                         // by: the shooter (player) or null
    if (!this.alive) return;
    this.hp -= dmg * (this.constructor.armour ?? 1);
    if (this.hp <= 0) { this.hp = 0; this.alive = false; this.S.ev.push({ k: 'ent', what: 'destroyed', id: this.id, by: by?.i ?? -1, w }); this.destroyed(by); }
  }
  destroyed(by) {}                             // eject the seats, spawn wreck fx events...
  pack() { return [this.id, this.kind, this.alive ? 1 : 0, ...this.constructor.NET.map((k) => r3(this[k] || 0))]; }
  unpack(a) { this.alive = !!a[2]; this.constructor.NET.forEach((k, j) => { this[k] = a[3 + j]; }); }
}

export class Vehicle extends Entity {
  static kind = 'vehicle';
  // seats: offsets in the vehicle frame (x right, z back), the eye height, and what the seat controls
  // ('drive' | 'gun' | 'passenger'); camera: 'first' | 'third'
  static SEATS = [{ dx: -0.4, dy: 1.1, dz: 0, role: 'drive', camera: 'third' }];
  static NET = [...Entity.NET, 'throttle', 'steer'];
  constructor(S, o) { super(S, o); this.seats = this.constructor.SEATS.map(() => -1); this.throttle = 0; this.steer = 0; }
  freeSeat() { return this.seats.indexOf(-1); }
  enter(p, k = this.freeSeat()) { if (k < 0 || this.seats[k] >= 0) return false; this.seats[k] = p.i; p.ride = { ent: this.id, k }; this.S.ev.push({ k: 'ent', what: 'enter', id: this.id, p: p.i, seat: k }); return true; }
  leave(p) { const k = this.seats.indexOf(p.i); if (k < 0) return; this.seats[k] = -1; p.ride = null; const s = this.seatPos(k); p.x = s.x + Math.cos(this.yaw) * 1.6; p.z = s.z - Math.sin(this.yaw) * 1.6; p.y = this.y; this.S.ev.push({ k: 'ent', what: 'leave', id: this.id, p: p.i }); }
  seatPos(k) {
    const s = this.constructor.SEATS[k], c = Math.cos(this.yaw), n = Math.sin(this.yaw);
    return { x: this.x + s.dx * c + s.dz * n, y: this.y + s.dy, z: this.z - s.dx * n + s.dz * c };
  }
  // input mapping: the player's ordinary input record -> this seat's controls. Default: W/S throttle,
  // A/D steer, mouse aims the seat's gun, fire shoots, jump = handbrake / climb, crouch = descend.
  mapInput(k, inp) {
    const role = this.constructor.SEATS[k].role;
    if (role === 'drive') { this.throttle = inp.mz; this.steer = -inp.mx; this.brake = !!inp.jump; }
    return { role, aimYaw: inp.yaw, aimPitch: inp.pitch, fire: !!inp.fire, alt: !!inp.ads };
  }
  // camera hook for the view: where the seated player's camera goes. Read-only on the sim.
  camera(k, aimYaw, aimPitch) {
    const s = this.constructor.SEATS[k], e = this.seatPos(k);
    if (s.camera === 'first') return { x: e.x, y: e.y, z: e.z, yaw: aimYaw, pitch: aimPitch, fov: 0 };
    const back = 6, up = 2.2, c = Math.cos(aimYaw), n = Math.sin(aimYaw);
    return { x: this.x + n * back * Math.cos(aimPitch), y: this.y + up - Math.sin(aimPitch) * back, z: this.z + c * back * Math.cos(aimPitch), yaw: aimYaw, pitch: aimPitch, fov: 0 };
  }
  pack() { return [...super.pack(), this.seats]; }
  unpack(a) { super.unpack(a); this.seats = a[a.length - 1]; }
}

// the registry other packages add their types to: VEHICLE_TYPES.jeep = Jeep (class extends Vehicle, static kind = 'jeep')
export const VEHICLE_TYPES = {};
export function registerVehicle(cls) { VEHICLE_TYPES[cls.kind] = cls; }

// the set of entities of a sim: stepping, E to enter/leave, the hittable for shots and blasts, net pack/unpack
export class Entities {
  constructor(S) {
    this.S = S; this.list = []; this.nid = 1;
    S.hittables.push(this.hittable());
  }
  add(e) { e.id = e.id || this.nid++; this.list.push(e); return e; }
  get(id) { return this.list.find((e) => e.id === id); }
  step(dt) {
    for (const e of this.list) {
      if (!e.alive) continue;
      if (e.seats) e.seats.forEach((pi, k) => { if (pi >= 0) { const p = this.S.players[pi]; if (p.inp) e.mapInput(k, p.inp); } });
      e.step(dt);
      if (e.seats) e.seats.forEach((pi, k) => { if (pi >= 0) { const p = this.S.players[pi], s = e.seatPos(k); p.x = s.x; p.y = s.y - 1.62; p.z = s.z; } });
    }
  }
  use(p) {
    if (p.ride) { this.get(p.ride.ent)?.leave(p); return true; }
    let best = null, bd = 3;
    for (const e of this.list) { if (!e.alive || !e.seats || e.freeSeat() < 0) continue; const d = Math.hypot(e.x - p.x, e.z - p.z); if (d < bd) { bd = d; best = e; } }
    return best ? best.enter(p) : false;
  }
  hittable() {
    const L = this.list;
    return {
      enemy: true,
      ray(ox, oy, oz, dx, dy, dz, max) { let best = null, bt = max; for (let i = 0; i < L.length; i++) { if (!L[i].alive) continue; const t = L[i].hitRay(ox, oy, oz, dx, dy, dz, bt); if (t != null && t < bt) { bt = t; best = { t, id: i, head: false }; } } return best; },
      damage(id, dmg, p, w) { L[id]?.damage(dmg, p, w); },
      blast(x, y, z, dmg, radius, owner, w) { for (const e of L) { if (!e.alive) continue; const d = Math.hypot(e.x - x, e.y - y, e.z - z); if (d < radius) e.damage(dmg * (1 - d / radius), owner, w); } },
    };
  }
  pack() { return this.list.map((e) => e.pack()); }
  unpack(arr) {
    for (const a of arr || []) {
      let e = this.get(a[0]);
      if (!e) { const C = VEHICLE_TYPES[a[1]]; if (!C) continue; e = new C(this.S, { id: a[0] }); this.list.push(e); }
      e.unpack(a);
    }
  }
}
