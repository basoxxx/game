// Assalto Baso — drone entities (pure sim code, built on vehicles/base.js: an Entity with no seats is a flying
// thing remotely piloted by its owner; the owner's body stays where it is, vulnerable).
//   Drone      quadcopter: velocity-target flight, box collisions, battery, link (range + jamming), crash rules
//   Recon      camera drone that marks enemies for its side            Fpv     one-shot explosive
//   Striker    armed quad (Guerra di droni)                            Racer   fast time-trial drone
//   Uav        circles the map on its own, reveals enemies in pulses   Jammer  EMP puck, disables enemy drones
//   Relay      the fixed objective of Guerra di droni, with a flak turret
// Deterministic: no randomness, no wall clock; all of it is stepped by DroneSys (system.js). On an online guest
// the mirror steps only its own piloted drone (prediction): no events, damage or blasts there (S.mirror).
import { Entity, Entities, registerVehicle } from '../vehicles/base.js';
import { rayBox, dirOf } from '../sim.js';
import { DCFG, GRAV, clamp } from './config.js';

const r2 = (v) => Math.round(v * 100) / 100;

export class Drone extends Entity {
  static kind = 'dr_recon';
  static cfgId = 'recon';
  static hp = DCFG.recon.hp;
  static size = DCFG.recon.size;
  static NET = [...Entity.NET, 'team', 'owner', 'bat', 'link', 'st', 'jt', 'm', 'arm'];
  constructor(S, o = {}) {
    super(S, o);
    const cfg = this.cfg = DCFG[this.constructor.cfgId];
    this.hp = this.maxHp = o.hp ?? cfg.hp;
    this.owner = o.owner ?? -1; this.bat = o.bat ?? cfg.bat; this.link = 1; this.st = 0; this.jt = 0; this.m = o.m || 0; this.arm = cfg.arm || 0;
    this.age = 0; this.lt = 0; this.gt = 0; this.crashed = false; this.slot = -1; this.bump = 0;
    this.c = { live: false, mx: 0, mz: 0, my: 0, yaw: this.yaw, pitch: 0, fire: false };
  }
  get side() { return this.S.ffa ? this.owner : this.team; }
  // the pilot's input record -> controls for this tick (copied: the record is reused by the caller)
  control(inp) {
    const c = this.c;
    c.live = true; c.mx = inp.mx || 0; c.mz = inp.mz || 0; c.my = inp.my || ((inp.jump ? 1 : 0) - (inp.crouch ? 1 : 0));
    c.yaw = inp.yaw; c.pitch = clamp(inp.pitch, -1.45, 1.45); c.fire = !!inp.fire;
  }
  // hit box centred on the drone (x/y/z is the centre for flying things)
  hitRay(ox, oy, oz, dx, dy, dz, max) {
    const [hx, h, hz] = this.constructor.size, hh = h / 2;
    const t = rayBox(ox, oy, oz, dx, dy, dz, this.x - hx, this.y - hh, this.z - hz, this.x + hx, this.y + hh, this.z + hz, max);
    return t < max ? t : null;
  }
  die(why, by = null) {
    if (!this.alive) return;
    this.alive = false; this.hp = 0;
    if (!this.S.mirror) this.S.ev.push({ k: 'drone', what: why, id: this.id, kind: this.cfg.id, x: r2(this.x), y: r2(this.y), z: r2(this.z), by: by?.i ?? -1, p: this.owner });
    this.destroyed(by);
  }
  destroyed(by) { this.S.drones?.onEnd(this, by); }
  damage(dmg, by, w) {
    if (!this.alive || this.S.mirror) return;
    this.hp -= dmg * (this.constructor.armour ?? 1);
    if (this.hp <= 0) { this.S.ev.push({ k: 'ent', what: 'destroyed', id: this.id, by: by?.i ?? -1, w }); this.die('down', by); }
  }
  // blast of an FPV: the explosion for players and entities, then extra damage for the hard targets
  detonate() {
    if (!this.alive) return;
    const S = this.S, cfg = this.cfg, owner = S.players[this.owner] || null;
    this.alive = false; this.hp = 0;
    if (S.mirror) return;
    S.ev.push({ k: 'drone', what: 'boom', id: this.id, kind: cfg.id, x: r2(this.x), y: r2(this.y), z: r2(this.z), p: this.owner });
    S.explode(this.x, this.y, this.z, cfg.dmg, cfg.radius, owner, 'fpv');
    for (const H of S.hittables) H.blast?.(this.x, this.y, this.z, cfg.extra, cfg.radius * 0.8, owner, 'fpv');
    this.destroyed(null);
  }
  step(dt, predicted = false) {
    if (!this.alive) return;
    const S = this.S, W = S.world, cfg = this.cfg, c = this.c, owner = S.players[this.owner];
    this.age += dt;
    // jamming and link
    if (!predicted) {
      if (S.drones.jammed(this)) this.jt += dt; else this.jt = Math.max(0, this.jt - dt * 0.6);
    }
    let link = 1;
    if (owner && cfg.range < 1e8) { const d = Math.hypot(owner.x - this.x, owner.y + 1.5 - this.y, owner.z - this.z); link = clamp((cfg.range - d) / (cfg.range * 0.25), 0, 1); }
    link = Math.min(link, clamp(1 - this.jt / 1.1, 0, 1));
    this.link = link;
    const speed = Math.hypot(this.vx, this.vy, this.vz);
    if (!predicted) {
      this.bat = Math.max(0, this.bat - dt * (1 + 0.6 * (cfg.vmax ? speed / cfg.vmax : 0)));
      if (link <= 0.02) this.lt += dt; else this.lt = Math.max(0, this.lt - dt);
      if (this.st === 0 && (this.bat <= 0 || this.lt > 1.0)) { this.st = 1; if (!S.mirror) S.ev.push({ k: 'drone', what: 'lost', id: this.id, kind: cfg.id, p: this.owner }); }
    }
    if (this.arm > 0) this.arm = Math.max(0, this.arm - dt);
    // controls
    let tx = 0, ty = 0, tz = 0;
    const live = c.live && this.st === 0 && link > 0.02;
    if (live) {
      const sy = Math.sin(c.yaw), cy = Math.cos(c.yaw), cp = cfg.fwd3d ? Math.cos(c.pitch) : 1;
      const fx = -sy * cp, fz = -cy * cp, fy = cfg.fwd3d ? Math.sin(c.pitch) : 0, rx = cy, rz = -sy;
      tx = (fx * c.mz + rx * c.mx) * cfg.vmax; tz = (fz * c.mz + rz * c.mx) * cfg.vmax; ty = fy * c.mz * cfg.vmax + c.my * cfg.vmax * cfg.climb;
      const hl = Math.hypot(tx, tz); if (hl > cfg.vmax) { tx *= cfg.vmax / hl; tz *= cfg.vmax / hl; }
      this.yaw = c.yaw; this.pitch = c.pitch;
    }
    if (this.st === 1) {
      this.vy -= GRAV * dt; const k = Math.exp(-0.4 * dt); this.vx *= k; this.vz *= k;
    } else {
      const a = cfg.acc * dt;
      this.vx += clamp(tx - this.vx, -a, a); this.vy += clamp(ty - this.vy, -a, a); this.vz += clamp(tz - this.vz, -a, a);
    }
    // an unlucky spawn inside a box: float up out of it
    const r = cfg.r;
    if (W.overlaps(this.x - r, this.y - r, this.z - r, this.x + r, this.y + r, this.z + r, 1) >= 0) this.y += 3 * dt;
    // movement with box collisions, axis by axis
    let impact = 0;
    const nx = this.x + this.vx * dt;
    if (W.overlaps(nx - r, this.y - r, this.z - r, nx + r, this.y + r, this.z + r, 1) >= 0) { impact = Math.max(impact, Math.abs(this.vx)); this.vx = 0; } else this.x = nx;
    const nz = this.z + this.vz * dt;
    if (W.overlaps(this.x - r, this.y - r, nz - r, this.x + r, this.y + r, nz + r, 1) >= 0) { impact = Math.max(impact, Math.abs(this.vz)); this.vz = 0; } else this.z = nz;
    const ny = this.y + this.vy * dt;
    if (W.overlaps(this.x - r, ny - r, this.z - r, this.x + r, ny + r, this.z + r, 1) >= 0) { impact = Math.max(impact, Math.abs(this.vy)); this.vy = 0; } else this.y = ny;
    const fl = W.ground(this.x, this.z) + 0.04;
    if (this.y - r < fl) { this.y = fl + r; if (this.vy < 0) { impact = Math.max(impact, -this.vy); this.vy = 0; } }
    const mw = S.map.W, md = S.map.D;
    if (this.x < 0.4) { this.x = 0.4; impact = Math.max(impact, Math.abs(this.vx)); this.vx = 0; } else if (this.x > mw - 0.4) { this.x = mw - 0.4; impact = Math.max(impact, Math.abs(this.vx)); this.vx = 0; }
    if (this.z < 0.4) { this.z = 0.4; impact = Math.max(impact, Math.abs(this.vz)); this.vz = 0; } else if (this.z > md - 0.4) { this.z = md - 0.4; impact = Math.max(impact, Math.abs(this.vz)); this.vz = 0; }
    if (this.y > 40) { this.y = 40; if (this.vy > 0) this.vy = 0; }
    if (predicted) return;
    // consequences
    if (impact > 3) this.bump = impact;
    if (this.st === 1) { if (impact > 0.4 || this.y - r <= fl + 0.01) this.die('crash'); return; }
    if (cfg.id === 'fpv') {
      if (this.arm <= 0 && (impact > 1.2 || (live && c.fire))) { this.detonate(); return; }
    } else if (cfg.id === 'racer') {
      if (impact > cfg.crashV) this.crashed = true;
    } else if (impact > cfg.crashV) {
      this.hp -= (impact - cfg.crashV) * 14;
      S.ev.push({ k: 'drone', what: 'bump', id: this.id, x: r2(this.x), y: r2(this.y), z: r2(this.z) });
      if (this.hp <= 0) { this.die('crash'); return; }
    }
    if (cfg.gun) this.shoot(dt, live && c.fire);
  }
  // the armed quad: a hitscan stream (players, drones, the objective); never through walls
  shoot(dt, fire) {
    this.gt = Math.max(0, this.gt - dt);
    if (!fire || this.gt > 0) return;
    const S = this.S, g = this.cfg.gun, owner = S.players[this.owner];
    this.gt = 1 / g.rate;
    const d = dirOf(this.yaw, this.pitch, {});
    const W = S.world;
    let best = W.raycast(this.x, this.y, this.z, d.x, d.y, d.z, g.range, 3, true), hitP = null, hitH = null, hid = -1;
    for (const q of S.players) {
      if (!q.alive || q === owner || (!S.ffa && q.team === this.team) || (S.ffa && q.i === this.owner)) continue;
      const t = rayBox(this.x, this.y, this.z, d.x, d.y, d.z, q.x - 0.3, q.y, q.z - 0.3, q.x + 0.3, q.y + q.h, q.z + 0.3, best);
      if (t < best) { best = t; hitP = q; hitH = null; }
    }
    for (const H of S.hittables) {
      const r = H.ray(this.x, this.y, this.z, d.x, d.y, d.z, best, owner);
      if (r && r.t < best) { best = r.t; hitP = null; hitH = H; hid = r.id; }
    }
    const L = Math.min(best, g.range);
    S.ev.push({ k: 'dshot', id: this.id, x: r2(this.x), y: r2(this.y), z: r2(this.z), ex: r2(this.x + d.x * L), ey: r2(this.y + d.y * L), ez: r2(this.z + d.z * L), p: this.owner });
    if (hitP) S.damage(hitP, g.dmg * 0.8, owner, 'dgun', false, hitP.x, hitP.y + 1, hitP.z, d.x, d.z);
    else if (hitH) hitH.damage(hid, g.dmg, owner, 'dgun');
  }
  pack() { return super.pack(); }
}
export class Recon extends Drone { static kind = 'dr_recon'; static cfgId = 'recon'; static hp = DCFG.recon.hp; static size = DCFG.recon.size; }
export class Fpv extends Drone { static kind = 'dr_fpv'; static cfgId = 'fpv'; static hp = DCFG.fpv.hp; static size = DCFG.fpv.size; }
export class Striker extends Drone { static kind = 'dr_striker'; static cfgId = 'striker'; static hp = DCFG.striker.hp; static size = DCFG.striker.size; }
export class Racer extends Drone { static kind = 'dr_racer'; static cfgId = 'racer'; static hp = DCFG.racer.hp; static size = DCFG.racer.size; }

// a drone that flies by itself in circles over the map and reveals the enemy side in pulses
export class Uav extends Drone {
  static kind = 'dr_uav'; static cfgId = 'uav'; static hp = DCFG.uav.hp; static size = DCFG.uav.size;
  step(dt, predicted = false) {
    if (!this.alive || predicted) return;
    const S = this.S, M = S.map, R = Math.min(M.W, M.D) * 0.3, a = this.a0 + this.age * 0.4;
    this.age += dt; this.bat = Math.max(0, this.bat - dt);
    const nx = M.W / 2 + Math.cos(a) * R * 1.3, nz = M.D / 2 + Math.sin(a) * R;
    this.vx = (nx - this.x) / dt; this.vz = (nz - this.z) / dt; if (this.age < dt * 2) { this.vx = this.vz = 0; }
    this.x = nx; this.z = nz; this.y = 24; this.yaw = -a - Math.PI / 2; this.link = 1;
    if (this.bat <= 0) this.die('expire');
  }
}
// EMP puck on the ground: enemy drones inside its radius lose the link and fall
export class Jammer extends Drone {
  static kind = 'dr_jammer'; static cfgId = 'jammer'; static hp = DCFG.jammer.hp; static size = DCFG.jammer.size;
  get R() { return this.m ? 14 : this.cfg.rad; }
  step(dt, predicted = false) {
    if (!this.alive || predicted) return;
    this.age += dt; this.bat = Math.max(0, this.bat - dt);
    if (this.bat <= 0) this.die('expire');
  }
}
// the objective of Guerra di droni: hard, with a flak turret that shoots at enemy drones in range
export class Relay extends Drone {
  static kind = 'dr_relay'; static cfgId = 'relay'; static hp = DCFG.relay.hp; static size = DCFG.relay.size;
  hitRay(ox, oy, oz, dx, dy, dz, max) {
    const [hx, h, hz] = this.constructor.size;
    const t = rayBox(ox, oy, oz, dx, dy, dz, this.x - hx, this.y, this.z - hz, this.x + hx, this.y + h, this.z + hz, max);
    return t < max ? t : null;
  }
  damage(dmg, by, w) {
    if (w === 'dgun') dmg *= 0.2;           // guns scratch it; the FPV blast is what counts
    super.damage(dmg, by, w);
  }
  step(dt, predicted = false) {
    if (!this.alive || predicted) return;
    const S = this.S, F = this.cfg.flak;
    this.age += dt;
    if (S.drones.jammed(this)) this.jt += dt; else this.jt = Math.max(0, this.jt - dt * 2);
    this.gt = Math.max(0, this.gt - dt);
    if (this.jt > 0.05) return;
    // acquire the nearest enemy drone with a clear view every few ticks
    if (S.tick % 6 === (this.id % 6)) {
      let best = null, bd = F.range;
      for (const e of S.drones.set.list) {
        if (!e.alive || e === this || e.constructor.cfgId === 'relay' || e.constructor.cfgId === 'jammer') continue;
        if (S.ffa ? e.owner === this.owner : e.team === this.team) continue;
        const d = Math.hypot(e.x - this.x, e.y - (this.y + 2.2), e.z - this.z);
        if (d < bd && S.world.clear(this.x, this.y + 2.2, this.z, e.x, e.y, e.z, 1)) { bd = d; best = e; }
      }
      this.tgt = best ? best.id : 0;
    }
    const e = this.tgt ? S.drones.set.get(this.tgt) : null;
    if (!e || !e.alive) { this.tgt = 0; return; }
    e.damage(F.dps * dt, null, 'flak');
    if (this.gt <= 0) { this.gt = 0.18; S.ev.push({ k: 'dshot', id: this.id, x: r2(this.x), y: r2(this.y + 2.2), z: r2(this.z), ex: r2(e.x), ey: r2(e.y), ez: r2(e.z), p: -1 }); }
  }
}
export const DRONE_CLASSES = { recon: Recon, fpv: Fpv, striker: Striker, racer: Racer, uav: Uav, jammer: Jammer, relay: Relay };
for (const C of Object.values(DRONE_CLASSES)) registerVehicle(C);

// the set of drones of a sim: hittable that spares the shooter's own side, blasts likewise, cleaning of the dead
export class DroneSet extends Entities {
  hittable() {
    const L = this.list, S = this.S;
    const friend = (e, p) => (p ? (S.ffa ? e.owner === p.i : e.team === p.team) : false);
    return {
      enemy: true,
      ray(ox, oy, oz, dx, dy, dz, max, p) {
        let best = null, bt = max;
        for (let i = 0; i < L.length; i++) {
          const e = L[i]; if (!e.alive || friend(e, p)) continue;
          const t = e.hitRay(ox, oy, oz, dx, dy, dz, bt);
          if (t != null && t < bt) { bt = t; best = { t, id: i, head: false }; }
        }
        return best;
      },
      damage(id, dmg, p, w) { L[id]?.damage(dmg, p, w); },
      blast(x, y, z, dmg, radius, owner, w) {
        for (const e of L) {
          if (!e.alive || friend(e, owner)) continue;
          const d = Math.hypot(e.x - x, (e.constructor.cfgId === 'relay' ? e.y + 1.2 : e.y) - y, e.z - z);
          if (d < radius) e.damage(dmg * (1 - d / radius), owner, w);
        }
      },
    };
  }
  // the host is authoritative: a guest's list mirrors the packet (drones missing from it are gone)
  unpack(arr) {
    super.unpack(arr);
    if (!Array.isArray(arr)) return;
    const keep = new Set(arr.map((a) => a[0]));
    for (let i = this.list.length - 1; i >= 0; i--) if (!keep.has(this.list[i].id)) this.list.splice(i, 1);
  }
  sweep() { for (let i = this.list.length - 1; i >= 0; i--) { const e = this.list[i]; if (!e.alive && (e.deadT = (e.deadT || 0) + 1) > 240) this.list.splice(i, 1); } }
}
