// Assalto Baso — the drone layer of a sim (S.drones). One DroneSys per match that uses drones:
//   * the infantry gadgets of the existing modes (squadre, tutti, bomba, sfida), when the match option
//     `gadgets` is on: F uses the selected gadget (recon drone / FPV drone / EMP jammer), T cycles them;
//     while piloting F gives the body back (the drone hovers on its own); the gadgets have cooldowns
//   * the UAV reward in team modes (every 4th elimination): circles the map, reveals enemies in pulses
//   * the drone modes (Guerra di droni, Pilota di droni): `def.drones = true`, with `rules.droneInput(S, p, inp)`
//     (returns true when it consumed the input), `rules.droneStep(S, dt)` and `rules.droneEnd(S, e)` hooks
// A player who pilots (p.pilot = entity id) is frozen by the sim (S.frozen): the body stays where it is and can
// be shot. Marks (spotting) are per side: team in team modes, player index in free-for-all.
// Online: the host steps everything; D = { e: entities, g: gadget state per player, k: marks, m: mode extra } rides
// in the snapshot; the guest predicts its own piloted drone in the mirror (predict / own / settle).
import { TICK } from '../meta.js';
import { DroneSet, DRONE_CLASSES } from './entities.js';
import { GADGETS, LOCK, UAV, clamp } from './config.js';
import { botDrone } from './bot.js';

export const GADGET_MODES = ['squadre', 'tutti', 'bomba', 'sfida'];
const r1 = (v) => Math.round(v * 10) / 10;
const KIND_OF = ['recon', 'fpv'];

export class DroneSys {
  constructor(S) {
    this.S = S; this.set = new DroneSet(S); this.N = S.players.length;
    this.gadgets = !!S.o.gadgets && GADGET_MODES.includes(S.mode) && !S.rules.noGadgets;
    this.mk = new Float32Array(this.N * this.N);
    this.err = { x: 0, y: 0, z: 0 }; this.uav = {}; this.nscan = 0;
    for (const p of S.players) { p.gad = 0; p.gcd = [0, 0, 0]; p.uavK = 0; p.pingT = 0; }
  }
  get list() { return this.set.list; }
  sideOf(p) { return this.S.ffa ? p.i : p.team; }
  enemyOf(side, q) { return this.S.ffa ? q.i !== side : q.team !== side; }
  // ───────── input: gadget keys, piloting, bots
  input(p, inp) {
    const S = this.S;
    if (p.bot) botDrone(this, p, inp);
    if (!p.alive) { p.pilot = 0; return; }
    const edge = (bit, v) => { const was = p.prev & bit; if (v) p.prev |= bit; else p.prev &= ~bit; return v && !was; };
    const g1 = edge(32, inp.gad), g2 = edge(64, inp.gnext);
    if (!(S.rules.droneInput?.(S, p, inp, g1, g2))) {
      if (this.gadgets) {
        if (g2) { p.gad = (p.gad + 1) % 3; S.ev.push({ k: 'drone', what: 'sel', p: p.i, g: p.gad }); }
        if (g1) { if (p.pilot) { p.pilot = 0; S.ev.push({ k: 'drone', what: 'recall', p: p.i }); } else this.use(p); }
      }
    }
    if (p.pilot) {
      const e = this.set.get(p.pilot);
      if (e && e.alive && e.owner === p.i) {
        e.control(inp);
        if (e.cfg.id === 'recon' && inp.fire && p.pingT <= 0 && e.st === 0) this.ping(p, e);
      } else p.pilot = 0;
    }
  }
  // the recon drone's pulse: reveals the enemies near it through walls for a moment
  ping(p, e) {
    const S = this.S; p.pingT = 8; const side = this.sideOf(p);
    for (const q of S.players) if (q.alive && this.enemyOf(side, q) && Math.hypot(q.x - e.x, q.y - e.y, q.z - e.z) < 32) this.mark(q, side, 2.5);
    S.ev.push({ k: 'drone', what: 'ping', id: e.id, p: p.i, x: r1(e.x), y: r1(e.y), z: r1(e.z) });
  }
  activeOf(p, kind) { for (const e of this.set.list) if (e.alive && e.owner === p.i && e.cfg.id === kind) return e; return null; }
  deny(p, why) { this.S.ev.push({ k: 'drone', what: 'deny', p: p.i, why }); }
  use(p) {
    const S = this.S, k = p.gad;
    if (!p.alive || S.rules.frozen?.(S, p)) return;
    if (k === 2) {
      if (p.gcd[2] > 0) return this.deny(p, 'cd');
      const f = { x: -Math.sin(p.yaw), z: -Math.cos(p.yaw) };
      let x = p.x + f.x * 1.0, z = p.z + f.z * 1.0, y = p.y + 0.18;
      if (S.world.overlaps(x - 0.3, y - 0.15, z - 0.3, x + 0.3, y + 0.15, z + 0.3, 1) >= 0) { x = p.x; z = p.z; }
      this.spawn('jammer', p, { x, y, z });
      p.gcd[2] = GADGETS[2].cd;
      return;
    }
    const kind = KIND_OF[k], ex = this.activeOf(p, kind);
    if (ex) { if (ex.st === 0 && ex.link > 0.05) { p.pilot = ex.id; S.ev.push({ k: 'drone', what: 'take', id: ex.id, p: p.i }); } return; }
    if (p.gcd[k] > 0) return this.deny(p, 'cd');
    if (this.jammedAt(p.x, p.y + 1, p.z, this.sideOf(p))) return this.deny(p, 'jam');
    const x = p.x - Math.sin(p.yaw) * 0.5, z = p.z - Math.cos(p.yaw) * 0.5;
    let y = S.eye(p) + 0.35;
    if (S.world.overlaps(x - 0.3, y - 0.3, z - 0.3, x + 0.3, y + 0.3, z + 0.3, 1) >= 0) y = S.eye(p) - 0.1;
    const e = this.spawn(kind, p, { x, y, z, yaw: p.yaw });
    if (!e) return;
    p.gcd[k] = LOCK; p.pilot = e.id;
  }
  spawn(kind, p, o = {}) {
    const S = this.S, C = DRONE_CLASSES[kind];
    const e = new C(S, { ...o, owner: p ? p.i : -1, team: p ? p.team : o.team ?? -1 });
    this.set.add(e);
    if (!S.mirror) S.ev.push({ k: 'drone', what: 'launch', id: e.id, kind, p: e.owner, x: r1(e.x), y: r1(e.y), z: r1(e.z) });
    return e;
  }
  // ───────── per tick
  step(dt) {
    const S = this.S, P = S.players;
    for (const p of P) { if (p.pingT > 0) p.pingT -= dt; for (let k = 0; k < 3; k++) { const v = p.gcd[k]; if (v > 0 && v < LOCK / 2) p.gcd[k] = Math.max(0, v - dt); } }
    // an owner who is out of play loses his drones (not the UAV, the EMP pucks or the objective)
    if (!S.def.keepDrones) {
      for (const e of this.set.list) {
        if (!e.alive || e.owner < 0) continue;
        const id = e.cfg.id;
        if ((id === 'recon' || id === 'fpv' || id === 'striker') && !P[e.owner]?.alive) e.die('lost');
      }
    }
    this.set.step(dt);
    for (const e of this.set.list) e.c.live = false;
    if (S.tick % 6 === 0) this.scan();
    this.set.sweep();
    S.rules.droneStep?.(S, dt);
  }
  // spotting at 10 Hz: drones see the enemies in range with a clear line, the UAV pulses through everything
  scan() {
    const S = this.S, W = S.world;
    for (const e of this.set.list) {
      if (!e.alive || e.st || e.jt > 0.3) continue;
      const sp = e.cfg.spot; if (!sp || e.owner < 0 && e.team < 0) continue;
      const side = e.side, uav = e.cfg.id === 'uav', pulse = uav && (e.age % UAV.period) < 0.25;
      if (uav && !pulse) continue;
      for (const q of S.players) {
        if (!q.alive || !this.enemyOf(side, q)) continue;
        const d = Math.hypot(q.x - e.x, q.y - e.y, q.z - e.z);
        if (d > sp) continue;
        const cy = q.y + q.h * 0.6;
        if (uav || (W.clear(e.x, e.y, e.z, q.x, cy, q.z, 3) && !S.smoked(e.x, e.y, e.z, q.x, cy, q.z))) this.mark(q, side, uav ? UAV.mark : 1.2);
      }
    }
  }
  mark(q, side, dur) {
    const S = this.S, i = q.i * this.N + side;
    this.mk[i] = Math.max(this.mk[i], S.t + dur);
    // bots of that side learn where the enemy is
    for (const b of S.players) {
      if (!b.bot || !b.alive || !b.brain || this.sideOf(b) !== side) continue;
      if (!b.brain.tgt) { b.brain.last = { x: q.x, y: q.y, z: q.z }; b.brain.seenAt = S.t; }
    }
  }
  marked(q, side) { return this.mk[q.i * this.N + side] > this.S.t; }
  // ───────── jamming
  jammedAt(x, y, z, side) {
    for (const j of this.set.list) {
      if (!j.alive || j.cfg.id !== 'jammer') continue;
      if (this.S.ffa ? j.owner === side : j.team === side) continue;
      if (Math.hypot(j.x - x, j.y - y, j.z - z) < j.R) return true;
    }
    return false;
  }
  jammed(e) {
    const id = e.cfg.id;
    if (id === 'jammer' || id === 'uav') return false;
    return this.jammedAt(e.x, e.y, e.z, e.side);
  }
  // ───────── lifecycle hooks
  onSpawn(p) { p.pilot = 0; }
  onEnd(e, by) {
    const S = this.S, p = S.players[e.owner];
    if (p) {
      if (p.pilot === e.id) p.pilot = 0;
      const k = KIND_OF.indexOf(e.cfg.id);
      if (k >= 0 && this.gadgets) p.gcd[k] = GADGETS[k].cd;
    }
    S.rules.droneEnd?.(S, e, by);
  }
  onKill(v, k) {
    const S = this.S;
    v.pilot = 0;
    if (k && k !== v && !S.ffa && this.gadgets) { k.uavK++; if (k.uavK % UAV.kills === 0) this.callUav(k); }
  }
  callUav(p) {
    const S = this.S, ex = this.set.get(this.uav[p.team]);
    if (ex && ex.alive) { ex.bat = UAV.life; return; }
    const e = this.spawn('uav', p, { x: S.map.W / 2, y: UAV.alt, z: S.map.D / 2 });
    e.a0 = (p.i * 0.9) % 6.28; e.bat = UAV.life; this.uav[p.team] = e.id;
    S.ev.push({ k: 'drone', what: 'uav', team: p.team, p: p.i });
  }
  // ───────── what the local player sees
  camera(p) {
    const e = p.pilot ? this.set.get(p.pilot) : null;
    if (!e || !e.alive) return null;
    const cfg = e.cfg;
    return { x: e.x + this.err.x, y: e.y + this.err.y, z: e.z + this.err.z, fov: cfg.fov, ent: e, kind: cfg.id, bat: cfg.bat < 1e8 ? e.bat / cfg.bat : 1, link: e.link, jt: e.jt, speed: Math.hypot(e.vx, e.vy, e.vz) };
  }
  fpvLike(p) { const e = p.pilot ? this.set.get(p.pilot) : null; return !!e && e.cfg.fwd3d; }
  ease(dt) { const k = Math.exp(-dt * 10); this.err.x *= k; this.err.y *= k; this.err.z *= k; return this.err; }
  // radar dots and world tags: marked enemies, friendly drones, jammers, the UAV
  hud(p) {
    const S = this.S, side = this.sideOf(p), radar = [], tags = [];
    for (const q of S.players) {
      if (q === p || !q.alive || !this.enemyOf(side, q) || !this.marked(q, side)) continue;
      radar.push({ x: q.x, z: q.z, c: '#ff4a4a', r: 5 });
      tags.push({ x: q.x, y: q.y + q.h + 0.55, z: q.z, c: '#ff4a4a', label: '', cls: 'mk' });
    }
    for (const e of this.set.list) {
      if (!e.alive) continue;
      const mine = S.ffa ? e.owner === p.i : e.team === p.team, id = e.cfg.id;
      if (id === 'relay') { radar.push({ x: e.x, z: e.z, c: mine ? '#5bd0ff' : '#ffb347', r: 5 }); continue; }
      if (!mine) { if (id === 'jammer' || id === 'uav') radar.push({ x: e.x, z: e.z, c: '#ff9f43', r: 3 }); continue; }
      radar.push({ x: e.x, z: e.z, c: id === 'jammer' ? '#ffd23f' : '#5bf0ff', r: id === 'jammer' ? 4 : 3 });
      if (id !== 'racer') tags.push({ x: e.x, y: e.y + 0.4, z: e.z, c: id === 'jammer' ? '#ffd23f' : '#5bf0ff', label: e.cfg.short, cls: 'dr' });
    }
    return { radar, tags };
  }
  // events for the HUD of the local player; returns a banner or null
  hudEvent(e, me, H) {
    if (e.k !== 'drone') return null;
    const S = this.S, mine = S.players[me];
    switch (e.what) {
      case 'lost': if (e.p === me) H.banner('Segnale perso', 'Il drone cade', 'warn', 1.6); break;
      case 'down': if (e.by === me) H.banner('Drone abbattuto', '', 'good', 1.2); else if (e.p === me) H.banner('Il tuo drone è stato abbattuto', '', 'bad', 1.4); break;
      case 'uav': if (mine && (S.ffa ? false : e.team === mine.team)) H.banner('UAV in volo', 'I nemici vengono rivelati a intervalli', 'good', 2.2); break;
      case 'deny': if (e.p === me) H.banner(e.why === 'jam' ? 'Disturbo in corso: impossibile lanciare' : 'Non ancora pronto', '', 'warn', 1); break;
      case 'ping': if (e.p === me) H.banner('Impulso inviato', '', '', 0.8); break;
    }
    return null;
  }
  // ───────── network
  pack() {
    const S = this.S, k = [];
    for (let t = 0; t < this.N; t++) for (let s = 0; s < this.N; s++) { const v = this.mk[t * this.N + s] - S.t; if (v > 0) k.push([t, s, r1(v)]); }
    return { e: this.set.pack(), g: S.players.map((p) => [p.gad | 0, ...p.gcd.map((v) => (v >= LOCK / 2 ? -1 : r1(v)))]), k, m: S.rules.dronePack?.(S) ?? null };
  }
  unpack(d) {
    const S = this.S;
    if (!d) return;
    this.set.unpack(d.e);
    d.g?.forEach((row, i) => { const p = S.players[i]; if (!p) return; p.gad = row[0]; for (let k = 0; k < 3; k++) p.gcd[k] = row[1 + k] < 0 ? LOCK : row[1 + k]; });
    this.mk.fill(0);
    for (const [t, s, v] of d.k || []) this.mk[t * this.N + s] = S.t + v;
    if (d.m != null) S.rules.droneUnpack?.(S, d.m);
  }
  // guest prediction: the local pilot's own drone on the mirror, from the same input record
  predict(p, inp) {
    if (!p.pilot) return;
    const e = this.set.get(p.pilot);
    if (!e || !e.alive || e.owner !== p.i || e.st) return;
    e.control(inp); e.step(TICK, true); e.c.live = false;
  }
  own(me) { const p = this.S.players[me], e = p?.pilot ? this.set.get(p.pilot) : null; return e ? { id: e.id, x: e.x, y: e.y, z: e.z } : null; }
  settle(me, o) {
    const e = o ? this.set.get(o.id) : null;
    if (!e) { this.err.x = this.err.y = this.err.z = 0; return; }
    const dx = o.x - e.x, dy = o.y - e.y, dz = o.z - e.z;
    if (Math.hypot(dx, dy, dz) < 4) { this.err.x += dx; this.err.y += dy; this.err.z += dz; } else this.err.x = this.err.y = this.err.z = 0;
  }
}
export { clamp };
