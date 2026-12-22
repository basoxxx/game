// Assalto Baso — bots. Each bot fills the same input record a human produces (move, view yaw/pitch, buttons),
// so the sim treats them alike and online hosts run them unchanged. Perception every 100 ms (field of
// view, hearing shots, walls and smoke), a reaction time and an aim error that shrinks while tracking
// (by difficulty), burst control, strafing, preferred range per weapon, grenades at the last known spot,
// A* on the nav graph to the mode's goal (sites, the bomb, the last seen enemy, the zombie crowd...).
// Stuck detection: jump, then a new random goal. Deterministic: uses the sim's PRNG only.
import { WEAPONS, DIFFS, SHOP } from './meta.js';
import { wrapA, dirOf } from './sim.js';
import { L_JUMP } from './nav.js';

const PREF = { zanzara: 9, tuono: 5, grifone: 18, airone: 34, vespa: 12, lama: 1 };

export class Bot {
  constructor(S, p) { this.S = S; this.p = p; this.D = DIFFS[S.diff] || DIFFS.veterano; this.reset(); }
  reset() {
    this.tgt = null; this.react = 0; this.err = { y: 0, p: 0 }; this.path = null; this.pi = 0; this.goal = null; this.repath = 0;
    this.think0 = (this.p.i * 7) % 6; this.seenAt = -99; this.last = null; this.burst = 0; this.pause = 0; this.strafe = 1; this.strafeT = 0;
    this.stuckT = 0; this.lx = this.p.x; this.lz = this.p.z; this.aimHead = false; this.hold = 0; this.fireTog = 0; this.adsT = 0; this.bought = -1; this.crouchT = 0; this.nadeCd = 3;
  }
  hurt(k) { if (k && !this.tgt && k.alive && k !== this.p) { this.last = { x: k.x, y: k.y, z: k.z }; this.seenAt = this.S.t; this.turnTo = Math.atan2(-(k.x - this.p.x), -(k.z - this.p.z)); } }
  rnd() { return this.S.rng(); }
  // ───────── perception
  perceive() {
    const S = this.S, p = this.p, list = S.botEnemies ? S.botEnemies(S, p) : S.enemies(p);
    let best = null, bd = 1e9;
    const fy = p.yaw;
    for (const q of list) {
      const dx = q.x - p.x, dz = q.z - p.z, d = Math.hypot(dx, dz);
      if (d > 75) continue;
      const ang = Math.abs(wrapA(Math.atan2(-dx, -dz) - fy));
      const heard = (q.spotted > 0 && d < 28) || d < 5;
      if (ang > 1.1 && !heard && q !== this.tgt) continue;
      if (!(q.zombie ? S.world.clear(p.x, S.eye(p), p.z, q.x, q.y + q.h * 0.6, q.z, 3) : S.sees(p, q))) continue;
      const score = d + (q === this.tgt ? -6 : 0) + ang * 4;
      if (score < bd) { bd = score; best = q; }
    }
    if (best !== this.tgt) {
      if (best) { this.react = this.D.react * (0.75 + this.rnd() * 0.5) * (this.tgt ? 0.5 : 1); const e = this.D.aimErr * (1 + this.rnd()); this.err.y = (this.rnd() - 0.5) * 2 * e; this.err.p = (this.rnd() - 0.5) * e; this.aimHead = this.rnd() < this.D.head; }
      this.tgt = best;
    }
    if (best) { this.last = { x: best.x, y: best.y, z: best.z }; this.seenAt = S.t; }
  }
  think(inp) {
    const S = this.S, p = this.p, D = this.D, dt = 1 / 60;
    if (p.ride && S.ents?.botRide(this, inp)) return inp;   // driving a vehicle (vehicles/base.js)
    inp.fire = false; inp.ads = false; inp.jump = false; inp.reload = false; inp.use = false; inp.nade = false; inp.slot = -1; inp.next = 0; inp.buy = ''; inp.sprint = false; inp.walk = false;
    inp.crouch = this.crouchT > 0; if (this.crouchT > 0) this.crouchT -= dt;
    // shopping (Bomba)
    if (S.rules.canBuy?.(S, p) && this.bought !== S.round) { this.bought = S.round; this.shop(); }
    if (this.pendingBuy?.length) inp.buy = this.pendingBuy.shift();
    if ((S.tick + this.think0) % 6 === 0) this.perceive();
    if (this.tgt && !this.tgt.alive) this.tgt = null;
    const t = this.tgt;
    let yaw = p.yaw, pitch = p.pitch, mx = 0, mz = 0;
    // weapon housekeeping
    const g = S.curGun(p);
    const inf = S.rules.infAmmo || S.twist === 'nastro', ammo = (s) => { const q = p.guns[s]; return !!q && (q.mag > 0 || q.res > 0 || inf); };
    if (p.cur === 4) inp.slot = ammo(0) ? 0 : ammo(1) ? 1 : 3;
    else if (p.cur === 3) { if (ammo(0)) inp.slot = 0; else if (ammo(1)) inp.slot = 1; }
    else if (g && g.mag === 0 && g.res === 0 && !inf) inp.slot = p.cur === 0 && ammo(1) ? 1 : 3;
    else if (p.cur === 1 && ammo(0) && !t) inp.slot = 0;
    if (g && !t && g.mag < WEAPONS[g.id].mag * 0.45 && (g.res > 0 || S.rules.infAmmo)) inp.reload = true;
    if (g && g.mag === 0) inp.reload = true;
    if (t) {
      this.react -= dt;
      const ty = t.zombie ? t.y + t.h * (this.aimHead ? 0.88 : 0.6) : this.aimHead ? t.y + t.h - 0.2 : t.y + t.h * 0.55;
      const dx = t.x - p.x, dz = t.z - p.z, d = Math.hypot(dx, dz), ey = S.eye(p);
      // lead a little for moving targets (better bots)
      const lead = Math.min(0.15, d / 400) * (D === this.S && 0 ? 0 : 1);
      const ax = t.x + (t.vx || 0) * lead, az = t.z + (t.vz || 0) * lead;
      const wy = Math.atan2(-(ax - p.x), -(az - p.z)), wp = Math.atan2(ty - ey, d) - p.recP * 0.85 * (this.aimHead ? Math.min(1, D.track / 4) : 0.95);   // body shots stay on the body: the climb is not a free headshot
      // aim error decays while tracking
      const k = Math.exp(-D.track * dt); this.err.y *= k; this.err.p *= k;
      const dyaw = wrapA(wy + this.err.y - p.yaw), dpit = wp + this.err.p - p.pitch, mt = D.turn * dt * (this.react > 0 ? 0.6 : 1);
      yaw = p.yaw + Math.max(-mt, Math.min(mt, dyaw)); pitch = p.pitch + Math.max(-mt, Math.min(mt, dpit));
      const offA = Math.abs(wrapA(wy - yaw)) + Math.abs(wp - pitch);
      const tol = Math.atan2(0.42, Math.max(1, d)) + 0.01;
      const w = WEAPONS[S.curId(p)] || WEAPONS.vespa;
      if (w.scope && d > 10) { inp.ads = true; this.adsT += dt; } else this.adsT = 0;
      if (this.react <= 0 && offA < tol * (w.pellets > 1 ? 2 : 1) && (!w.scope || d < 10 || this.adsT > 0.35) && d < w.range) {
        if (w.melee) inp.fire = d < 2;
        else if (w.auto) {
          if (this.pause > 0) this.pause -= dt;
          else { inp.fire = true; if (p.firing) this.burst++; if (this.burst >= D.burst + (d < 10 ? 6 : 0)) { this.burst = 0; this.pause = 0.18 + this.rnd() * 0.25; } }
        } else { this.fireTog = (this.fireTog + 1) % 10; inp.fire = this.fireTog < 3; }
      }
      // movement while fighting: strafe, keep range
      this.strafeT -= dt; if (this.strafeT <= 0) { this.strafeT = 0.5 + this.rnd() * 0.9; this.strafe = this.rnd() < 0.5 ? -1 : 1; if (this.rnd() < 0.25 * D.strafe && d > 14) this.crouchT = 0.8; }
      const pref = PREF[w.id] ?? 15;
      let fwd = d > pref * 1.4 ? 1 : d < pref * 0.6 ? -0.7 : 0;
      if (t.zombie) fwd = d < 4 ? -1 : d > 10 ? 0.3 : -0.2;
      const sideW = D.strafe * (p.reloadT > 0 ? 1 : 0.8);
      // relative to the view
      mz = fwd; mx = this.strafe * sideW;
      if (p.reloadT > 0 && !t.zombie) { mz = -0.8; }
      // the bomb carrier does not stop for a far enemy: it keeps going to the site while it shoots
      if (p.bomb && d > 13 && S.botGoal) {
        const G = S.botGoal(S, p, this), mv = G && !G.buyWait && !G.use ? this.follow(G) : null;
        if (mv && !mv.stop) {
          const sy = Math.sin(yaw), cy = Math.cos(yaw), l = Math.hypot(mv.x, mv.z) || 1;
          mz = (-mv.x * sy - mv.z * cy) / l; mx = (mv.x * cy - mv.z * sy) / l; inp.jump = !!mv.jump;
        }
      }
      // obstacle: if blocked sideways flip strafe
      if (Math.hypot(p.vx, p.vz) < 0.3 && this.strafeT < 0.3) this.strafe = -this.strafe;
      this.stuckT = 0;
      if (p.hp < 30 && d < 12 && this.rnd() < 0.01) this.crouchT = 0.5;
    } else {
      // no target: travel along the path to the mode's goal
      const G = S.botGoal ? S.botGoal(S, p, this) : this.dmGoal();
      if (G && G.use) inp.use = true;
      if (G && G.buyWait) { /* stand still in spawn while buying */ }
      else if (G) {
        const mv = this.follow(G);
        if (mv) {
          const wantYaw = Math.atan2(-mv.x, -mv.z);
          const lookYaw = G.look != null && mv.near ? G.look : this.turnTo != null ? this.turnTo : wantYaw;
          const turn = D.turn * dt * 0.8;
          yaw = p.yaw + Math.max(-turn, Math.min(turn, wrapA(lookYaw - p.yaw)));
          pitch = p.pitch * 0.9;
          // move in world direction mv relative to the view
          const sy = Math.sin(yaw), cy = Math.cos(yaw);
          // forward f = (-sy, -cy), right r = (cy, -sy)
          mz = -mv.x * sy - mv.z * cy; mx = mv.x * cy - mv.z * sy;
          const l = Math.hypot(mx, mz) || 1; mx /= l; mz /= l;
          if (mv.stop) { mx = 0; mz = 0; }
          inp.jump = !!mv.jump;
          inp.sprint = !mv.near && mz > 0.8 && !G.walk && S.t - this.seenAt > 3;
          if (G.walk) inp.walk = true;
          if (G.crouch) inp.crouch = true;
          if (this.turnTo != null && Math.abs(wrapA(this.turnTo - p.yaw)) < 0.2) this.turnTo = null;
        }
      }
      // a grenade at the last spot an enemy was seen
      this.nadeCd -= dt;
      if (this.last && S.t - this.seenAt > 1 && S.t - this.seenAt < 4 && this.nadeCd <= 0 && p.frags > 0 && !S.rules.noNades) {
        this.nadeCd = 4;
        const d = Math.hypot(this.last.x - p.x, this.last.z - p.z);
        if (d > 8 && d < 24 && this.rnd() < D.nade) { yaw = Math.atan2(-(this.last.x - p.x), -(this.last.z - p.z)); pitch = 0.18 + d * 0.012; inp.nade = true; }
      }
    }
    inp.yaw = yaw; inp.pitch = Math.max(-1.2, Math.min(1.2, pitch)); inp.mx = mx; inp.mz = mz;
    // a mode may refine the decision (melee fighting, patrols...): S.def.bots.think(S, p, brain, inp)
    S.def.bots?.think?.(S, p, this, inp);
    S.rules.botTweak?.(S, this, inp);   // a mode's last word (gear, vehicles...)
    // stuck detection (moving but not getting anywhere)
    if ((S.tick + this.think0) % 30 === 0) {
      const moved = Math.hypot(p.x - this.lx, p.z - this.lz); this.lx = p.x; this.lz = p.z;
      if (!t && (Math.abs(mx) + Math.abs(mz)) > 0.5 && moved < 0.25) { this.stuckT += 0.5; inp.jump = true; if (this.stuckT > 1.5) { this.stuckT = 0; this.path = null; this.goal = null; this.wander = null; this.repath = 0; this.pi = 0; this.unstick = 1; } }
      else this.stuckT = 0;
    }
    return inp;
  }
  // deathmatch: go where the action was, else roam between random far nodes
  dmGoal() {
    const S = this.S, p = this.p, N = S.nav; if (!N) return null;
    if (this.last && S.t - this.seenAt < 6) return { x: this.last.x, y: this.last.y, z: this.last.z, r: 2 };
    if (!this.wander || Math.hypot(this.wander.x - p.x, this.wander.z - p.z) < 2.5 || this.unstick) {
      this.unstick = 0;
      // head towards the nearest enemy's area most of the time (keeps matches moving)
      const en = S.botEnemies ? S.botEnemies(S, p) : S.enemies(p);
      if (en.length && this.rnd() < 0.6) { const q = en[Math.floor(this.rnd() * en.length)]; this.wander = { x: q.x + (this.rnd() - 0.5) * 8, y: q.y, z: q.z + (this.rnd() - 0.5) * 8 }; }
      else { const k = Math.floor(this.rnd() * N.n); this.wander = { x: N.x[k], y: N.y[k], z: N.z[k] }; }
    }
    return { ...this.wander, r: 2.5 };
  }
  // path following: returns the desired world direction {x, z, jump, near}
  follow(G) {
    const S = this.S, p = this.p, N = S.nav;
    const dGoal = Math.hypot(G.x - p.x, G.z - p.z);
    if (dGoal < (G.r ?? 1.2) && Math.abs((G.y ?? p.y) - p.y) < 1.6) return { x: G.x - p.x || 0.0001, z: G.z - p.z, near: true, stop: true };
    if (!N) return { x: G.x - p.x, z: G.z - p.z };
    this.repath -= 1 / 60;
    const gk = `${Math.round(G.x)},${Math.round(G.z)},${Math.round(G.y ?? 0)}`;
    if (this.repath <= 0 || this.goalKey !== gk || (!this.path && !this.noPath)) {
      this.goalKey = gk; this.repath = 1.5 + this.rnd();
      const a = N.nearest(p.x, p.y, p.z), b = N.nearest(G.x, G.y ?? p.y, G.z, 4, true);
      this.path = N.path(a, b, S.doorClosed || null); this.pi = 1;
      this.noPath = !this.path;   // a failed search visits the whole graph: wait before the next one
      if (!this.path) { this.repath = 0.5; return { x: G.x - p.x, z: G.z - p.z }; }
    }
    const P = this.path;
    if (!P) return { x: G.x - p.x, z: G.z - p.z };
    // advance along the path
    while (this.pi < P.length) {
      const k = P[this.pi], d = Math.hypot(N.x[k] - p.x, N.z[k] - p.z);
      if (d < 0.6 && Math.abs(N.y[k] - p.y) < 1.2) this.pi++; else break;
    }
    // skip ahead when the next-next node is straight in line (smoother)
    if (this.pi + 1 < P.length) { const k2 = P[this.pi + 1]; if (Math.abs(N.y[k2] - p.y) < 0.4 && Math.hypot(N.x[k2] - p.x, N.z[k2] - p.z) < 1.6) this.pi++; }
    if (this.pi >= P.length) return { x: G.x - p.x, z: G.z - p.z, near: dGoal < 4 };
    const k = P[this.pi];
    let jump = false;
    if (N.y[k] - p.y > 0.5 && Math.hypot(N.x[k] - p.x, N.z[k] - p.z) < 1.4) jump = true;
    return { x: N.x[k] - p.x, z: N.z[k] - p.z, jump, near: dGoal < 4 };
  }
  shop() {
    const p = this.p, c = p.credits, S = this.S, list = [];
    const has = p.guns[0]?.id;
    if (!has) {
      if (c >= 4200 + 650 && this.rnd() < 0.25) list.push('airone');
      else if (c >= 2700 + 650) list.push('grifone');
      else if (c >= 1900) list.push(this.rnd() < 0.5 ? 'zanzara' : 'tuono');
    }
    const cost = (id) => SHOP.find((s) => s.id === id).cost;
    let left = c - list.reduce((s, id) => s + cost(id), 0);
    if (p.armour < 50 && left >= 650) { list.push('armour'); left -= 650; }
    if (left >= 300 && p.frags === 0) { list.push('frag'); left -= 300; }
    if (left >= 300 && p.smokes === 0 && this.rnd() < 0.5) list.push('smoke');
    this.pendingBuy = list;
    void S;
  }
}
export { dirOf, L_JUMP };
