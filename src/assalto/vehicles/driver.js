// Assalto Baso — the bot driver: turns a goal { x, z, r, hold } into the drive seat's input record (the same
// record a human produces: mz throttle / reverse, mx steer, jump handbrake, sprint boost). Plans on the
// terrain nav's 'drive' layer when the sim has one (rules.nav = terrainNav), else drives straight; smooths the
// path (skips cells while the straight line is free), slows into bends, feels ahead with two whisker rays,
// reverses out when stuck and brakes on arrival. Deterministic: no randomness, no clock.
//   const D = new BotDriver(S); D.drive(vehicle, goal, inp, player)
import { wrapA } from '../sim.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export class BotDriver {
  constructor(S) { this.S = S; this.path = null; this.pi = 0; this.key = ''; this.replan = 0; this.stuck = 0; this.rev = 0; this.lx = 0; this.lz = 0; this.chk = 0; }
  plan(e, G) {
    const N = this.S.nav;
    this.path = null; this.pi = 0;
    if (!N?.layer) return;
    const a = N.nearest(e.x, e.y, e.z, 3, 'drive'), b = N.nearest(G.x, 0, G.z, 4, 'drive');
    const P = N.path(a, b, null, 'drive');
    if (!P) return;
    // smooth: keep a cell only when the straight line from the previous kept point is blocked
    const out = []; let ax = e.x, az = e.z;
    for (let k = 1; k < P.length; k++) {
      const i = P[k], nx = k + 1 < P.length ? N.x[P[k + 1]] : G.x, nz = k + 1 < P.length ? N.z[P[k + 1]] : G.z;
      if (!N.clearLine(ax, az, nx, nz, 'drive')) { out.push({ x: N.x[i], z: N.z[i] }); ax = N.x[i]; az = N.z[i]; }
    }
    out.push({ x: G.x, z: G.z });
    this.path = out;
  }
  drive(e, G, inp, p) {
    const S = this.S, dt = 1 / 60;
    inp.mx = 0; inp.mz = 0; inp.jump = false; inp.sprint = false; inp.fire = false; inp.ads = false; inp.use = false; inp.nade = false; inp.reload = false; inp.slot = -1; inp.next = 0; inp.crouch = false;
    inp.yaw = e.yaw; inp.pitch = -0.05;
    if (p) { inp.yaw = p.yaw + wrapA(e.yaw - p.yaw) * 0.2; }
    if (!G) { inp.jump = true; return inp; }
    if (e.flipped) { inp.jump = true; return inp; }
    // (re)plan when the goal moved or now and then
    const key = `${Math.round(G.x / 6)},${Math.round(G.z / 6)}`;
    if ((this.replan -= dt) <= 0 || key !== this.key) { this.key = key; this.replan = 3; this.plan(e, G); }
    const dGoal = Math.hypot(G.x - e.x, G.z - e.z), arrive = G.r ?? 6;
    if (dGoal < arrive) { inp.jump = e.speed > 0.5; inp.mz = 0; return inp; }
    let tx = G.x, tz = G.z;
    if (this.path) {
      const look = 5 + e.speed * 0.35;
      while (this.pi < this.path.length - 1 && Math.hypot(this.path[this.pi].x - e.x, this.path[this.pi].z - e.z) < look) this.pi++;
      tx = this.path[this.pi].x; tz = this.path[this.pi].z;
    }
    const want = Math.atan2(-(tx - e.x), -(tz - e.z));
    let err = wrapA(want - e.yaw);
    // whiskers: steer away from walls ahead
    const W = S.world, [hx, , hz] = e.constructor.size, reach = 4 + e.speed * 0.5, y = e.y + 0.9;
    let push = 0;
    for (const s of [-1, 1]) {
      const a = e.yaw + s * 0.3, dx = -Math.sin(a), dz = -Math.cos(a);
      const o = e.toWorld(s * hx * 0.8, -hz, {});
      const t = W.raycast(o.x, y, o.z, dx, 0, dz, reach, 1, false);
      if (t < reach) push -= s * (1 - t / reach);
    }
    err += push * 0.9;
    // stuck: pushing but not moving -> back off with the wheel the other way
    if ((this.chk += dt) >= 0.5) {
      this.chk = 0;
      const moved = Math.hypot(e.x - this.lx, e.z - this.lz); this.lx = e.x; this.lz = e.z;
      if (this.rev <= 0 && moved < 0.35 && dGoal > arrive) { if (++this.stuck >= 3) { this.stuck = 0; this.rev = 1.6; this.revSteer = err > 0 ? 1 : -1; } } else this.stuck = 0;
    }
    if (this.rev > 0) { this.rev -= dt; inp.mz = -1; inp.mx = this.revSteer; if (this.rev <= 0) this.replan = 0; return inp; }
    inp.mx = clamp(-err * 2.4, -1, 1);
    const sharp = Math.abs(err);
    inp.mz = sharp > 1.5 ? 0.3 : sharp > 0.7 ? 0.6 : 1;
    // slow into bends and near the goal
    const vmax = e.constructor.VMAX;
    if (e.speed > vmax * (sharp > 0.5 ? 0.45 : 0.8) || (dGoal < 25 && e.speed > 9)) { inp.mz = 0; if (e.speed > 10) inp.jump = sharp > 0.6; }
    inp.sprint = sharp < 0.2 && dGoal > 60;
    return inp;
  }
}
