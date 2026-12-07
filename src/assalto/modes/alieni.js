// Assalto Baso — Alieni: the three alien modes (pure sim code, no three.js; the view plugin is alieni-view.js).
//   alieni     PvE co-op 1-4 (bot allies, or online): endless waves of aliens beaming down from portals at the Cittadella
//              (city block) or the Astronave (low gravity). Boss (the Camminatore) every 5th wave.
//   invasione  the campaign: short missions (defend the generator, board the ship and shut the cores down, hold the
//              antennas, face the walker). Missions are data in alieni-core.js (MISSIONS).
//   umani      PvP "Umani contro alieni": team 0 are humans, team 1 aliens with a cloak (E) and a jetpack (hold Jump).
//   The aliens: Drone sciame (fast flyers, swarm in numbers), Guerriero scudato (shield that energy weapons melt,
//   shoots telegraphed bolt bursts), Cecchino (laser lock, then a hit-scan shot, blinks away), Camminatore (boss: stomp,
//   missiles, a weak "core" on its back). They are made of light: tagged-out they dissolve (no blood, nothing left).
//   Pickups: Fucile al plasma, Raggio, Granate gravitazionali (the grenade slot: a well that pulls aliens in and
//   crushes them), cells of health, ammo. Gravity wells replace the frag (rules.fragBoom, a sim hook).
//   Anti-stall: an alien that makes no progress for 6 s is beamed back to a portal; snipers blink; flyers fly over.
import { WEAPONS, TICK } from '../meta.js';
import { gun, rayBox } from '../sim.js';
import { finish, WARM, spawnTeam, overByTarget } from './common.js';
import './alieni-maps.js';
import { ATYPES, AT, PHASES, ALIEN_GUNS, isAlienGun, PICKS, PICK_IDS, GRAV_NADE, ABIL, MISSIONS, missionOf, missionMax, waveCount, waveHp, shieldOf, walkScale, maxAlive, spawnGap, isBossWave, bossHp, boltDmg, snipeDmg, waveComp } from './alieni-core.js';
import { L_JUMP } from '../nav.js';

const DT = TICK;
export const ACFG = { first: 5, pause: 9, respawn: 22, regenWait: 3.5, regen: 40, pickR: 1.35, pickRespawn: 35, drop: 0.11, dropLife: 25, stall: 6, hold: 8 };
const mmss = (s) => { s = Math.max(0, Math.ceil(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const r2 = (v) => Math.round(v * 100) / 100;
const AM = (S) => S.map.alieni;
const standing = (S) => S.players.filter((q) => q.alive);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// ───────── state
function blankAl(S, kind) {
  return {
    kind, wave: 0, left: 0, queue: [], bossDue: 0, state: 'pausa', stateT: ACFG.first, startT: 0, waveT: 0, spawnT: 0, best: 0, lvl: 1,
    A: [], aid: 1, B: [], bid: 1, W: [], wid: 1, P: [], pid: 1, obj: [], kills: 0, bossKills: 0, flow: null, flowT: 0, won: 0,
    mission: null, mi: 0, time: 0, done: 0,
  };
}
function initCoop(S, kind) {
  const M = AM(S);
  if (!M) throw new Error('mappa senza alieni');
  S.target = 0; S.timeLimit = 1e9; S.finish = () => finish(S);
  S.state = 'live'; S.stateT = 0; S.liveAt = 0;
  const al = S.al = blankAl(S, kind);
  S.grav = S.grav * (M.grav ?? 1);
  for (const q of M.pickups) al.P.push({ id: al.pid++, k: q.k, x: q.x, y: q.y ?? 0, z: q.z, on: 1, t: 0, fixed: 1 });
  S.players.forEach((p) => { p.team = 0; p.pts = 0; spawnCoop(S, p); });
  S.hittables.push(horde(S), coreTargets(S));
  if (kind === 'missione') {
    const mi = clamp(S.o.mission | 0, 0, MISSIONS.length - 1), m = missionOf(mi);
    al.mi = mi; al.mission = m; al.lvl = 2 + 2 * mi; al.state = 'missione'; al.spawnT = 3; al.time = m.time || 0;
    if (m.kind === 'difesa') al.obj.push({ kind: 'gen', x: M.gen.x, y: S.world.ground(M.gen.x, M.gen.z), z: M.gen.z, hp: 1600, max: 1600, prog: 0, done: 0, h: 2.6, w: 1.2, alive: true, zombie: false });
    if (m.kind === 'distruggi') M.cores.slice(0, m.cores).forEach((c) => al.obj.push({ kind: 'core', x: c.x, y: c.y, z: c.z, hp: 520, max: 520, prog: 0, done: 0, h: 1.6, w: 0.7, alive: true, zombie: true, spotted: 1, vx: 0, vz: 0 }));
    if (m.kind === 'cattura') M.ants.slice(0, m.zones).forEach((c) => al.obj.push({ kind: 'ant', x: c.x, y: S.world.ground(c.x, c.z), z: c.z, r: c.r, hp: 1, max: 1, prog: 0, done: 0, h: 3, w: 0.5, alive: true }));
    if (m.kind === 'boss') al.bossDue = 1;
  }
}
const gen = (S) => S.al.obj.find((o) => o.kind === 'gen' && o.hp > 0) || null;

function spawnCoop(S, p) {
  const M = AM(S), s = M.start[p.i % M.start.length], jit = p.i >= M.start.length ? 1.2 : 0;
  const cx = S.map.W / 2, cz = S.map.D / 2;
  S.spawnAt(p, s[0] + jit, null, s[1], Math.atan2(-(cx - s[0]), -(cz - s[1])));
  S.loadout(p);
  p.guns[0] = gun(p.bot ? 'grifone' : p.want || 'grifone'); p.cur = 0; p.frags = 1; p.smokes = 0; p.maxHp = 100; p.hp = 100; p.armour = 0; p.perks = [];
  p.alT = 0;
}
const refill = (p) => { for (const g of p.guns) if (g) g.res = WEAPONS[g.id].reserve; };

// ───────── wave scaling helpers re-exported for the tests
export { waveCount, waveHp, waveComp, isBossWave, bossHp, maxAlive, spawnGap, walkScale, shieldOf };

// ───────── nav flow without jump links (aliens cannot jump): reverse links cached on the nav
function flowWalk(N, sources, out) {
  out.fill(1e9);
  if (!N.revW) {
    N.revW = Array.from({ length: N.n }, () => []);
    for (let k = 0; k < N.n; k++) { const A = N.adj[k]; for (let j = 0; j < A.length; j += 4) if (!(A[j + 2] & L_JUMP)) N.revW[A[j]].push(k, A[j + 1]); }
  }
  const q = new Int32Array(N.n * 4 + 16); let qh = 0, qt = 0; const inq = new Uint8Array(N.n);
  for (const s of sources) if (s >= 0) { out[s] = 0; q[qt++] = s; }
  while (qh < qt) {
    const k = q[qh++ % q.length]; inq[k] = 0;
    const A = N.revW[k];
    for (let j = 0; j < A.length; j += 2) { const m = A[j], nd = out[k] + A[j + 1]; if (nd < out[m]) { out[m] = nd; if (!inq[m]) { inq[m] = 1; q[qt++ % q.length] = m; } } }
    if (qt - qh > q.length - 4) break;
  }
  return out;
}
function updateFlow(S) {
  const al = S.al; if (--al.flowT > 0 || !S.nav) return;
  al.flowT = 15;
  const src = standing(S).map((p) => S.nav.nearest(p.x, p.y, p.z));
  for (const o of al.obj) if (o.kind === 'gen' && o.hp > 0) src.push(S.nav.nearest(o.x, o.y, o.z));
  al.flow = flowWalk(S.nav, src, al.flow || new Float32Array(S.nav.n));
}

// ───────── aliens
function pickPortal(S) {
  const P = AM(S).portals, alive = standing(S);
  let tot = 0;
  const wt = P.map((po) => { const d = alive.length ? Math.min(...alive.map((p) => Math.hypot(p.x - po.x, p.z - po.z))) : 30; const k = d < 7 ? 0.05 : d < 18 ? 0.8 : d < 55 ? 2 : 1; tot += k; return k; });
  let r = S.rng() * tot;
  for (let i = 0; i < P.length; i++) { r -= wt[i]; if (r <= 0) return P[i]; }
  return P[P.length - 1];
}
function spawnA(S, type, po = pickPortal(S)) {
  const al = S.al, T = ATYPES[type], n = S.players.length, lvl = al.lvl;
  const hp = T.boss ? bossHp(Math.max(5, lvl), n) : Math.round(waveHp(lvl) * T.hp * (1 + 0.08 * (n - 1)));
  const sh = T.shield ? Math.round(shieldOf(lvl) * T.shield) : 0;
  const x = po.x + (S.rng() - 0.5) * 1.6, z = po.z + (S.rng() - 0.5) * 1.6;
  const a = {
    id: al.aid++, type, x, y: S.world.boxTop(x, z, 6, 0.3, 1), z, yaw: 0, vx: 0, vz: 0, hp, max: hp, sh, shMax: sh, hitT: -9, h: T.h, w: T.w,
    spd: T.boss ? T.spd : T.spd * (0.92 + S.rng() * 0.16) * (type === 'sciame' || type === 'guerriero' ? walkScale(lvl) : 1),
    ph: 'beam', t: 0, cd: 0.8 + S.rng() * 0.6, atk: 0, cd2: 0, burst: 0, node: -1, nodeT: 0, stuck: 0, lx: x, lz: z, chk: 0, los: false, losT: 0, noLos: 0, sdir: S.rng() < 0.5 ? -1 : 1, sdirT: 0,
    slam: 4, msl: 5, ax: 0, ay: 0, az: 0, stun: 0, lift: 0, portal: 0, alive: true, zombie: true, spotted: 1, dP: 99,
  };
  a.yaw = Math.atan2(-(S.map.W / 2 - x), -(S.map.D / 2 - z));
  al.A.push(a);
  S.ev.push({ k: 'al', t: 'rise', id: a.id, x, y: a.y, z, ty: AT.indexOf(type) });
  return a;
}
function rewind(S, a) {
  const po = pickPortal(S);
  a.x = po.x; a.z = po.z; a.y = S.world.boxTop(po.x, po.z, 6, 0.3, 1); a.ph = 'beam'; a.t = 0; a.stuck = 0; a.node = -1; a.lx = a.x; a.lz = a.z; a.vx = a.vz = 0;
  S.ev.push({ k: 'al', t: 'rise', id: a.id, x: a.x, y: a.y, z: a.z, ty: AT.indexOf(a.type) });
}
function nearestP(S, a) {
  let best = null, bd = 1e9;
  for (const p of S.players) { if (!p.alive) continue; const d = Math.hypot(p.x - a.x, p.z - a.z) + Math.abs(p.y - a.y) * 1.5; if (d < bd) { bd = d; best = p; } }
  return best;
}
function targetOf(S, a) {
  const p = nearestP(S, a), g = gen(S), T = ATYPES[a.type];
  if (g && (a.type === 'sciame' || T.boss)) {
    const dg = Math.hypot(g.x - a.x, g.z - a.z), dp = p ? Math.hypot(p.x - a.x, p.z - a.z) : 1e9;
    if (dg < dp * 1.1 + 3) return { x: g.x, y: g.y, z: g.z, o: g, d: dg };
  }
  if (!p) return null;
  return { x: p.x, y: p.y, z: p.z, p, d: Math.hypot(p.x - a.x, p.z - a.z) };
}
function hitTarget(S, t, dmg, from) {
  if (t.p) { const l = Math.max(0.01, Math.hypot(t.x - from.x, t.z - from.z)); S.damage(t.p, dmg, null, 'alieno', false, t.p.x, t.p.y + 1.2, t.p.z, (t.x - from.x) / l, (t.z - from.z) / l); }
  else if (t.o) hurtObj(S, t.o, dmg, null);
}
function moveA(S, a, mx, mz) {
  const W = S.world, r = a.type === 'camminatore' ? 0.9 : Math.min(0.32, a.w * 0.9), T = ATYPES[a.type], lo = T.fly ? 0.1 : 0.45, h = Math.min(1.8, T.box[1]);
  const free = (x, zz) => W.overlaps(x - r, a.y + lo, zz - r, x + r, a.y + h, zz + r, 1) < 0;
  if (mx && free(a.x + mx, a.z)) a.x += mx; else a.vx *= 0.5;
  if (mz && free(a.x, a.z + mz)) a.z += mz; else a.vz *= 0.5;
  const g = W.boxTop(a.x, a.z, a.y + 0.6, r - 0.05, 1);
  a.y = g >= a.y ? g : Math.max(g, a.y - 8 * DT);
}
function face(a, tx, tz, k = 1) { const ty = Math.atan2(-(tx - a.x), -(tz - a.z)), d = ((ty - a.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI; a.yaw += d * k; }
// where to: the next node down the flow field (the way round walls), straight at the target when close or off the graph
function chaseMove(S, a, t, dt, spd) {
  const al = S.al, N = S.nav, F = al.flow, T = ATYPES[a.type];
  let gx = t.x, gz = t.z, reach = true;
  if (N && F) {
    if (--a.nodeT <= 0 || a.node < 0) { a.node = N.nearest(a.x, a.y, a.z, 2); a.nodeT = 12 + (a.id % 7); }
    if (a.node >= 0 && F[a.node] < 1e8 && t.d > 2.2) {
      const A = N.adj[a.node]; let best = F[a.node], bm = -1;
      for (let j = 0; j < A.length; j += 4) { if (A[j + 2] & L_JUMP) continue; const m = A[j]; if (F[m] < best - 1e-3) { best = F[m]; bm = m; } }
      if (bm >= 0) { gx = N.x[bm]; gz = N.z[bm]; if (Math.hypot(gx - a.x, gz - a.z) < 0.45) a.node = bm; }
    } else if (a.node >= 0 && F[a.node] >= 1e8) reach = false;
  }
  const dx = gx - a.x, dz = gz - a.z, d = Math.hypot(dx, dz) || 1;
  a.vx += (dx / d * spd - a.vx) * Math.min(1, dt * 8); a.vz += (dz / d * spd - a.vz) * Math.min(1, dt * 8);
  moveA(S, a, a.vx * dt, a.vz * dt);
  // flyers rise towards a target on a platform the ground cannot reach
  if (T.fly && !reach) a.y = Math.max(S.world.boxTop(a.x, a.z, a.y + 0.6, 0.3, 1), a.y + clamp(t.y - a.y, -3 * dt, 3 * dt));
  face(a, a.x + a.vx, a.z + a.vz, Math.min(1, dt * 8));
  a.moving = true;
  if ((a.chk += dt) >= 1) {
    a.chk = 0;
    const moved = Math.hypot(a.x - a.lx, a.z - a.lz); a.lx = a.x; a.lz = a.z;
    if (moved < 0.3 && t.d > 3) { a.stuck++; a.node = -1; if (a.stuck >= ACFG.stall) rewind(S, a); } else a.stuck = 0;
  }
}
function strafe(S, a, t, dt, sp) {
  if ((a.sdirT -= dt) <= 0) { a.sdirT = 1.2 + S.rng() * 1.4; a.sdir = S.rng() < 0.5 ? -1 : 1; }
  const dx = t.x - a.x, dz = t.z - a.z, d = Math.hypot(dx, dz) || 1;
  a.vx += (-dz / d * a.sdir * sp - a.vx) * Math.min(1, dt * 6); a.vz += (dx / d * a.sdir * sp - a.vz) * Math.min(1, dt * 6);
  moveA(S, a, a.vx * dt, a.vz * dt); face(a, t.x, t.z, Math.min(1, dt * 10)); a.stuck = 0; a.chk = 0;
}
function refreshLos(S, a, t, dt) {
  if ((a.losT -= dt) > 0) return;
  a.losT = 0.2 + (a.id % 5) * 0.02;
  a.los = S.world.clear(a.x, a.y + 1.5, a.z, t.x, t.y + 1.3, t.z, 3);
  a.noLos = a.los ? 0 : a.noLos + 0.2;
}
function fireBolt(S, a, t, big = false, spread = 0.035) {
  const al = S.al, lvl = al.lvl, sp = big ? 14 : 20;
  const ox = a.x - Math.sin(a.yaw) * 0.5, oy = a.y + (big ? 3.9 : 1.55), oz = a.z - Math.cos(a.yaw) * 0.5;
  const tx = t.x + (t.p ? t.p.vx * 0.2 : 0), tz = t.z + (t.p ? t.p.vz * 0.2 : 0), ty = t.y + 1.2;
  let dx = tx - ox, dy = ty - oy, dz = tz - oz; const L = Math.hypot(dx, dy, dz) || 1;
  dx = dx / L + (S.rng() - 0.5) * spread * 2; dy = dy / L + (S.rng() - 0.5) * spread; dz = dz / L + (S.rng() - 0.5) * spread * 2;
  const M = Math.hypot(dx, dy, dz);
  al.B.push({ id: al.bid++, x: ox, y: oy, z: oz, vx: dx / M * sp, vy: dy / M * sp, vz: dz / M * sp, t: 0, big, dmg: big ? boltDmg(lvl) * 1.7 : boltDmg(lvl) });
  S.ev.push({ k: 'al', t: 'bolt', x: ox, y: oy, z: oz, big });
}
function stepA(S, a, dt) {
  const al = S.al, T = ATYPES[a.type];
  a.t += dt; if (a.cd > 0) a.cd -= dt; a.moving = false;
  if (a.ph === 'beam') { if (a.t >= (T.boss ? 1.6 : 0.9)) { a.ph = 'chase'; a.t = 0; } return; }
  if (a.shMax && a.sh < a.shMax && S.t - a.hitT > 3.5) { const was = a.sh; a.sh = Math.min(a.shMax, a.sh + a.shMax * 0.3 * dt); if (was <= 0 && a.sh > 0) S.ev.push({ k: 'al', t: 'shield', id: a.id, x: a.x, y: a.y + 1, z: a.z, up: 1 }); }
  if (a.stun > 0) { a.stun -= dt; a.lift = Math.min(1, a.lift + dt * 3); a.vx *= 0.8; a.vz *= 0.8; return; }
  a.lift = Math.max(0, a.lift - dt * 3);
  const t = targetOf(S, a);
  if (!t) { a.vx = a.vz = 0; return; }
  a.dP = t.d;
  if (a.type === 'sciame') aiSwarm(S, a, t, dt);
  else if (a.type === 'guerriero') aiWarrior(S, a, t, dt);
  else if (a.type === 'cecchino') aiSniper(S, a, t, dt);
  else aiWalker(S, a, t, dt);
}
function aiSwarm(S, a, t, dt) {
  const T = ATYPES.sciame, reach = (t.o ? 2.4 : 0.9) + T.w, lvl = S.al.lvl;
  if (a.atk > 0) {
    a.atk -= dt; a.vx *= 0.8; a.vz *= 0.8;
    if (a.atk <= 0) { a.cd = 0.9; if (t.d < reach + 0.7 && Math.abs(t.y + 0.9 - (a.y + 0.9)) < 1.8) hitTarget(S, t, T.dmg + Math.min(10, lvl * 0.6), a); }
    return;
  }
  if (t.d < reach && Math.abs(t.y - a.y) < 2.2) {
    a.vx = a.vz = 0; face(a, t.x, t.z);
    if (a.cd <= 0) { a.atk = 0.28; S.ev.push({ k: 'al', t: 'swing', id: a.id, x: a.x, y: a.y, z: a.z }); }
    return;
  }
  chaseMove(S, a, t, dt, a.spd * (1 + 0.22 * Math.sin(S.t * 5 + a.id)));
}
function aiWarrior(S, a, t, dt) {
  const lvl = S.al.lvl;
  refreshLos(S, a, t, dt);
  if (a.ph === 'charge') {
    face(a, t.x, t.z, Math.min(1, dt * 10)); a.vx *= 0.8; a.vz *= 0.8;
    if (a.t >= 0.55) { a.ph = 'fire'; a.t = 0; a.burst = 3; a.cd2 = 0; }
    return;
  }
  if (a.ph === 'fire') {
    face(a, t.x, t.z, Math.min(1, dt * 12)); a.cd2 -= dt;
    if (a.cd2 <= 0 && a.burst > 0) { fireBolt(S, a, t); a.burst--; a.cd2 = 0.17; }
    if (a.burst <= 0 && a.t > 0.25) { a.ph = 'chase'; a.t = 0; a.cd = Math.max(1.2, 2.8 - 0.07 * lvl) * (0.8 + S.rng() * 0.4); }
    return;
  }
  if (t.d < 1.9 && a.cd <= 0 && !t.o) { a.cd = 1.3; hitTarget(S, t, 16 + Math.min(10, lvl * 0.5), a); S.ev.push({ k: 'al', t: 'swing', id: a.id, x: a.x, y: a.y, z: a.z }); return; }
  if (a.los && t.d < 26 && t.d > 3 && a.cd <= 0) { a.ph = 'charge'; a.t = 0; S.ev.push({ k: 'al', t: 'charge', id: a.id, x: a.x, z: a.z }); return; }
  if (a.los && t.d < 15 && t.d > 5) strafe(S, a, t, dt, a.spd * 0.7);
  else if (a.los && t.d <= 5) { const dx = a.x - t.x, dz = a.z - t.z, d = Math.hypot(dx, dz) || 1; a.vx += (dx / d * a.spd * 0.8 - a.vx) * Math.min(1, dt * 6); a.vz += (dz / d * a.spd * 0.8 - a.vz) * Math.min(1, dt * 6); moveA(S, a, a.vx * dt, a.vz * dt); face(a, t.x, t.z, Math.min(1, dt * 10)); }
  else chaseMove(S, a, t, dt, a.spd);
}
function blinkSpot(S, t, vantage) {
  const N = S.nav; if (!N) return null;
  for (let i = 0; i < 18; i++) {
    const k = Math.floor(S.rng() * N.n), x = N.x[k], y = N.y[k], z = N.z[k], d = Math.hypot(x - t.x, z - t.z);
    if (d < 12 || d > 32 || y > 6) continue;
    if (vantage && !S.world.clear(x, y + 1.6, z, t.x, t.y + 1.3, t.z, 3)) continue;
    if (S.players.some((p) => p.alive && Math.hypot(p.x - x, p.z - z) < 8)) continue;
    return { x, y, z };
  }
  return null;
}
function doBlink(S, a, t, vantage = true) {
  const s = blinkSpot(S, t, vantage) || blinkSpot(S, t, false);
  if (!s) return false;
  S.ev.push({ k: 'al', t: 'blink', id: a.id, x: a.x, y: a.y, z: a.z, x1: s.x, y1: s.y, z1: s.z });
  a.x = s.x; a.y = s.y; a.z = s.z; a.lx = a.x; a.lz = a.z; a.node = -1; a.vx = a.vz = 0; a.stuck = 0; a.noLos = 0;
  return true;
}
function aiSniper(S, a, t, dt) {
  const lvl = S.al.lvl, dur = Math.max(0.95, 1.5 - 0.04 * lvl);
  refreshLos(S, a, t, dt);
  if (a.ph === 'aim') {
    face(a, t.x, t.z, Math.min(1, dt * 6)); a.vx = a.vz = 0;
    if (a.t < dur - 0.3) { a.ax = t.x; a.ay = t.y + 1.2; a.az = t.z; }
    if (!a.los && a.noLos > 0.8) { a.ph = 'chase'; a.t = 0; a.cd = 1.2; return; }
    if (a.t >= dur) {
      const ox = a.x, oy = a.y + 1.7, oz = a.z; let dx = a.ax - ox, dy = a.ay - oy, dz = a.az - oz; const L = Math.hypot(dx, dy, dz) || 1; dx /= L; dy /= L; dz /= L;
      const wall = S.world.raycast(ox, oy, oz, dx, dy, dz, 80, 3, true), maxd = Number.isFinite(wall) ? wall : 80;
      let hit = null, bt = maxd;
      for (const p of S.players) { if (!p.alive) continue; const q = rayBox(ox, oy, oz, dx, dy, dz, p.x - 0.4, p.y, p.z - 0.4, p.x + 0.4, p.y + p.h, p.z + 0.4, bt); if (q < bt) { bt = q; hit = p; } }
      S.ev.push({ k: 'al', t: 'snipe', id: a.id, x: ox, y: oy, z: oz, ex: ox + dx * bt, ey: oy + dy * bt, ez: oz + dz * bt });
      if (hit) S.damage(hit, snipeDmg(lvl), null, 'alieno', false, hit.x, hit.y + 1.3, hit.z, dx, dz);
      a.ph = 'blink'; a.t = 0;
    }
    return;
  }
  if (a.ph === 'blink') { a.vx = a.vz = 0; if (a.t >= 0.5) { if (!doBlink(S, a, t)) a.stuck = 0; a.ph = 'chase'; a.t = 0; a.cd = Math.max(2.2, 3.6 - 0.06 * lvl); } return; }
  // chase: find a line of sight at range, lock, shoot, blink away
  if (a.noLos > ACFG.hold && !a.los) { if (doBlink(S, a, t)) { a.cd = 0.5; return; } }
  if (a.los && t.d <= 9) { if (doBlink(S, a, t)) { a.cd = 0.8; return; } const dx = a.x - t.x, dz = a.z - t.z, d = Math.hypot(dx, dz) || 1; a.vx += (dx / d * a.spd - a.vx) * Math.min(1, dt * 6); a.vz += (dz / d * a.spd - a.vz) * Math.min(1, dt * 6); moveA(S, a, a.vx * dt, a.vz * dt); return; }
  if (a.los && t.d > 9 && t.d < 42 && a.cd <= 0) { a.ph = 'aim'; a.t = 0; S.ev.push({ k: 'al', t: 'lock', id: a.id, x: a.x, z: a.z, who: t.p ? t.p.i : -1 }); return; }
  if (a.los && t.d > 9 && t.d < 40) strafe(S, a, t, dt, a.spd * 0.45);
  else chaseMove(S, a, t, dt, a.spd);
}
function aiWalker(S, a, t, dt) {
  const lvl = S.al.lvl;
  refreshLos(S, a, t, dt);
  a.slam -= dt; a.msl -= dt;
  if (a.ph === 'stomp') {
    a.vx = a.vz = 0;
    if (a.t >= 1.0) {
      S.ev.push({ k: 'al', t: 'stomp', id: a.id, x: a.x, y: a.y, z: a.z });
      for (const q of S.players) {
        if (!q.alive) continue; const d = Math.hypot(q.x - a.x, q.z - a.z); if (d > 7 || q.y - a.y > 2.5) continue;
        const f = 1 - d / 7, l = Math.max(0.3, d); q.vx += (q.x - a.x) / l * 11 * f; q.vz += (q.z - a.z) / l * 11 * f; q.vy = Math.max(q.vy, 5 * f); q.ground = false;
        S.damage(q, 18 + lvl + 22 * f, null, 'alieno', false, q.x, q.y + 1, q.z, (q.x - a.x) / l, (q.z - a.z) / l);
      }
      const g = gen(S); if (g && Math.hypot(g.x - a.x, g.z - a.z) < 7) hurtObj(S, g, 140, null);
      a.ph = 'chase'; a.t = 0; a.slam = 5.5;
    }
    return;
  }
  if (a.ph === 'volley') {
    face(a, t.x, t.z, Math.min(1, dt * 4)); a.vx = a.vz = 0; a.cd2 -= dt;
    if (a.cd2 <= 0 && a.burst > 0) { fireBolt(S, a, t, true, 0.05); a.burst--; a.cd2 = 0.38; }
    if (a.burst <= 0 && a.t > 0.5) { a.ph = 'chase'; a.t = 0; a.msl = 8; }
    return;
  }
  if (t.d < 6.5 && a.slam <= 0) { a.ph = 'stomp'; a.t = 0; S.ev.push({ k: 'al', t: 'charge', id: a.id, x: a.x, z: a.z }); return; }
  if (t.d > 8 && a.msl <= 0 && a.los) { a.ph = 'volley'; a.t = 0; a.burst = 4; a.cd2 = 0.2; S.ev.push({ k: 'al', t: 'charge', id: a.id, x: a.x, z: a.z }); return; }
  chaseMove(S, a, t, dt, a.spd);
}
// aliens keep a little distance from each other
function separate(S, A) {
  for (let i = 0; i < A.length; i++) {
    const a = A[i]; if (a.ph === 'beam') continue;
    for (let j = i + 1; j < A.length; j++) {
      const b = A[j]; if (b.ph === 'beam') continue;
      const dx = b.x - a.x, dz = b.z - a.z, m = (a.w + b.w) * 1.3, d2 = dx * dx + dz * dz;
      if (d2 >= m * m || Math.abs(a.y - b.y) > 1.2) continue;
      const d = Math.sqrt(d2) || 0.01, push = (m - d) * 0.25, ux = d > 0.01 ? dx / d : 1, uz = d > 0.01 ? dz / d : 0;
      const ka = b.type === 'camminatore' ? 1.8 : a.type === 'camminatore' ? 0.2 : 1;
      moveA(S, a, -ux * push * ka, -uz * push * ka); moveA(S, b, ux * push * (2 - ka), uz * push * (2 - ka));
    }
  }
}

// ───────── damage
function hurtA(S, a, dmg, p, wid, head, x = a.x, y = a.y + a.h * 0.6, z = a.z) {
  if (S.mirror || a.hp <= 0 || a.ph === 'beam' || dmg <= 0) return;
  const T = ATYPES[a.type], W = WEAPONS[wid];
  let d = dmg;
  if (T.armour && !head) d *= T.armour;
  a.hitT = S.t;
  if (a.sh > 0) {
    const m = W?.shieldMul ?? 1, take = d * m;
    if (take <= a.sh) { a.sh -= take; if (p) p.pts += 2; S.ev.push({ k: 'hit', p: p ? p.i : -1, v: -1, dmg: Math.round(d), head: false, x, y, z, kill: false, zb: a.id, sh: 1 }); return; }
    d = (take - a.sh) / m; a.sh = 0;
    S.ev.push({ k: 'al', t: 'shield', id: a.id, x: a.x, y: a.y + 1, z: a.z, up: 0 });
  }
  a.hp -= d;
  const kill = a.hp <= 0;
  if (p && !kill) p.pts += 5;
  S.ev.push({ k: 'hit', p: p ? p.i : -1, v: -1, dmg: Math.round(d), head, x, y, z, kill, zb: a.id });
  if (kill) killA(S, a, p, head);
}
function removeA(S, a) { const al = S.al, k = al.A.indexOf(a); if (k >= 0) al.A.splice(k, 1); al.left = Math.max(0, al.left - 1); }
function killA(S, a, p, head) {
  const al = S.al, T = ATYPES[a.type];
  removeA(S, a); al.kills++; a.alive = false;
  if (p) { p.pts += T.pts; p.zk = (p.zk || 0) + 1; p.kills++; p.score++; if (head) p.heads++; }
  S.ev.push({ k: 'al', t: 'die', id: a.id, x: a.x, y: a.y, z: a.z, yaw: a.yaw, h: a.h, ty: AT.indexOf(a.type), p: p ? p.i : -1, head: !!head });
  if (T.boss) { al.bossKills++; for (const q of S.players) q.pts += 500; S.ev.push({ k: 'al', t: 'boss', p: p ? p.i : -1 }); }
  else if (al.kind !== 'pvp' && S.rng() < ACFG.drop) {
    const tot = PICK_IDS.reduce((s, k) => s + PICKS[k].w, 0); let r = S.rng() * tot, k = PICK_IDS[0];
    for (const id of PICK_IDS) { r -= PICKS[id].w; if (r <= 0) { k = id; break; } }
    al.P.push({ id: al.pid++, k, x: a.x, y: a.y, z: a.z, on: 1, t: 0, fixed: 0, life: ACFG.dropLife });
  }
}
function hurtObj(S, o, dmg, p) {
  if (S.mirror || o.hp <= 0 || dmg <= 0) return;
  o.hp = Math.max(0, o.hp - dmg);
  if (p) p.pts += 1;
  if (o.kind === 'core') {
    S.ev.push({ k: 'hit', p: p ? p.i : -1, v: -1, dmg: Math.round(dmg), head: false, x: o.x, y: o.y + 0.8, z: o.z, kill: o.hp <= 0, zb: -2 });
    if (o.hp <= 0) { o.alive = false; o.done = 1; S.al.done++; if (p) p.pts += 300; S.ev.push({ k: 'al', t: 'obj', kind: 'core', x: o.x, y: o.y, z: o.z, done: 1, left: S.al.obj.filter((q) => q.kind === 'core' && q.hp > 0).length }); }
  } else if (o.kind === 'gen' && o.hp <= 0) { o.alive = false; S.ev.push({ k: 'al', t: 'obj', kind: 'gen', x: o.x, y: o.y, z: o.z, done: 0, lost: 1 }); }
}
// the whole alien crowd as one hittable for the sim's rays and blasts
function horde(S) {
  return {
    enemy: true,
    ray(ox, oy, oz, dx, dy, dz, max) {
      let best = null, bt = max;
      const A = S.al.A;
      for (let i = 0; i < A.length; i++) {
        const a = A[i]; if (a.ph === 'beam') continue;
        const T = ATYPES[a.type], hb = T.hb, top = a.y + T.box[1], hy = top - hb, w = a.w;
        let t = rayBox(ox, oy, oz, dx, dy, dz, a.x - hb, hy - hb, a.z - hb, a.x + hb, hy + hb, a.z + hb, bt);
        if (t < bt) { bt = t; best = { t, id: i, head: true }; continue; }
        t = rayBox(ox, oy, oz, dx, dy, dz, a.x - w, a.y + T.box[0], a.z - w, a.x + w, hy - hb, a.z + w, bt);
        if (t < bt) { bt = t; best = { t, id: i, head: false }; }
      }
      return best;
    },
    damage(id, dmg, p, w, head, x, y, z) { const a = S.al.A[id]; if (a) hurtA(S, a, dmg, p, w, head, x, y, z); },
    blast(x, y, z, dmg, radius, owner) {
      for (const o of S.al.A.slice()) { const d = Math.hypot(o.x - x, o.y + 0.9 - y, o.z - z); if (d < radius) hurtA(S, o, dmg * 1.2 * (1 - d / radius), owner, 'frag', false); }
    },
  };
}
function coreTargets(S) {
  return {
    enemy: true,
    ray(ox, oy, oz, dx, dy, dz, max) {
      let best = null, bt = max;
      S.al.obj.forEach((o, i) => { if (o.kind !== 'core' || o.hp <= 0) return; const t = rayBox(ox, oy, oz, dx, dy, dz, o.x - 0.7, o.y, o.z - 0.7, o.x + 0.7, o.y + 1.6, o.z + 0.7, bt); if (t < bt) { bt = t; best = { t, id: i, head: false }; } });
      return best;
    },
    damage(id, dmg, p) { const o = S.al.obj[id]; if (o) hurtObj(S, o, dmg, p); },
    blast() {},
  };
}

// ───────── bolts, gravity wells, pickups
function stepBolts(S, dt) {
  const al = S.al, W = S.world;
  for (let k = al.B.length - 1; k >= 0; k--) {
    const b = al.B[k]; b.t += dt; b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
    let hit = b.t > 5 || W.overlaps(b.x - 0.1, b.y - 0.1, b.z - 0.1, b.x + 0.1, b.y + 0.1, b.z + 0.1, 1) >= 0 || b.y < W.ground(b.x, b.z);
    if (!hit) {
      for (const p of S.players) {
        if (!p.alive) continue;
        if (b.y > p.y - 0.1 && b.y < p.y + p.h + 0.1 && Math.hypot(b.x - p.x, b.z - p.z) < (b.big ? 0.8 : 0.5)) { const l = Math.hypot(b.vx, b.vz) || 1; S.damage(p, b.dmg, null, 'alieno', false, b.x, b.y, b.z, b.vx / l, b.vz / l); hit = true; break; }
      }
      const g = gen(S);
      if (!hit && g && Math.hypot(b.x - g.x, b.z - g.z) < 1.3 && b.y < g.y + 3) { hurtObj(S, g, b.dmg * 2.2, null); hit = true; }
    }
    if (!hit) continue;
    if (b.big) {
      S.ev.push({ k: 'boom', x: b.x, y: b.y, z: b.z, r: 3.2, w: 'alieno' });
      for (const p of S.players) { if (!p.alive) continue; const d = Math.hypot(p.x - b.x, p.y + 0.9 - b.y, p.z - b.z); if (d < 3.2) { const f = 1 - d / 3.2; S.damage(p, b.dmg * 0.8 * f, null, 'alieno', false, p.x, p.y + 1, p.z, 0, 0); } }
      const g = gen(S); if (g && Math.hypot(b.x - g.x, b.z - g.z) < 3.2) hurtObj(S, g, 120, null);
    } else S.ev.push({ k: 'al', t: 'bimp', x: b.x, y: b.y, z: b.z });
    al.B.splice(k, 1);
  }
}
// the frag grenade of the alien modes is a gravity grenade: a well that pulls everything of the other side in
function fragBoom(S, n, owner) {
  const al = S.al; if (!al) return false;
  al.W.push({ id: al.wid++, x: n.x, y: n.y + 0.3, z: n.z, t: 0, life: GRAV_NADE.life, r: GRAV_NADE.radius, own: owner ? owner.i : -1, team: owner ? owner.team : 0, hitT: 0 });
  S.ev.push({ k: 'al', t: 'well', x: n.x, y: n.y + 0.3, z: n.z });
  return true;
}
function stepWells(S, dt) {
  const al = S.al;
  for (let k = al.W.length - 1; k >= 0; k--) {
    const w = al.W[k]; w.t += dt; w.hitT -= dt;
    const own = S.players[w.own] || null, G = GRAV_NADE;
    if (al.kind !== 'pvp') {
      for (const a of al.A.slice()) {
        if (a.ph === 'beam') continue;
        const dx = w.x - a.x, dz = w.z - a.z, d = Math.hypot(dx, dz, (w.y - a.y) * 0.5); if (d > w.r) continue;
        const big = a.type === 'camminatore', f = 1 - d / w.r;
        if (!big) { a.stun = Math.max(a.stun, 0.2); const sp = (G.pull * f + 1.5) * dt, l = Math.max(0.2, Math.hypot(dx, dz)); if (l > 0.6) moveA(S, a, dx / l * sp, dz / l * sp); }
        else a.stun = Math.max(a.stun, 0.05);
        const dps = G.dps * (big ? 0.25 : 1) * (0.5 + f);
        hurtWell(S, a, dps * dt, own, w);
      }
    } else {
      for (const q of S.players) {
        if (!q.alive || q.team === w.team) continue;
        const dx = w.x - q.x, dz = w.z - q.z, d = Math.hypot(dx, dz); if (d > w.r) continue;
        const f = 1 - d / w.r, l = Math.max(0.3, d);
        q.vx += dx / l * 14 * f * dt; q.vz += dz / l * 14 * f * dt;
        if (w.hitT <= 0) S.damage(q, 6 + 8 * f, own, 'frag', false, q.x, q.y + 1, q.z, 0, 0);
      }
      if (w.hitT <= 0) w.hitT = 0.4;
    }
    if (w.t >= w.life) {
      S.ev.push({ k: 'al', t: 'wellend', x: w.x, y: w.y, z: w.z });
      if (al.kind !== 'pvp') for (const a of al.A.slice()) { if (a.ph === 'beam') continue; const d = Math.hypot(a.x - w.x, a.z - w.z); if (d < w.r * 0.7) hurtA(S, a, G.burst * (1 - d / (w.r * 0.7)) * (a.type === 'camminatore' ? 2 : 1) + 8, own, 'frag', false); }
      else for (const q of S.players) { if (!q.alive || q.team === w.team) continue; const d = Math.hypot(q.x - w.x, q.z - w.z); if (d < w.r * 0.6) S.damage(q, G.burst * (1 - d / (w.r * 0.6)), own, 'frag', false, q.x, q.y + 1, q.z, 0, 0); }
      al.W.splice(k, 1);
    }
  }
}
// continuous damage of a well: bypasses shields, a hit marker a few times a second
function hurtWell(S, a, dmg, p, w) {
  if (S.mirror || a.hp <= 0) return;
  a.hp -= dmg; a.hitT = S.t;
  if (a.hp <= 0) { killA(S, a, p, false); return; }
  if (w.hitT <= 0 && p) { w.hitT = 0.35; S.ev.push({ k: 'hit', p: p.i, v: -1, dmg: Math.round(dmg * 6), head: false, x: a.x, y: a.y + a.h * 0.6, z: a.z, kill: false, zb: a.id }); }
}
function canTake(p, k) {
  if (k === 'cura') return p.hp < p.maxHp;
  if (k === 'munizioni') return p.guns.some((g) => g && g.res < WEAPONS[g.id].reserve * 0.9);
  if (k === 'gravita') return p.frags < GRAV_NADE.max;
  return true;
}
export function giveAlienGun(S, p, id) {
  const cur = p.guns[0];
  if (cur && isAlienGun(cur.id)) { p.guns[0] = gun(id); }
  else { if (cur) p.guns[2] = cur; p.guns[0] = gun(id); }
  p.cur = 0; p.switchT = 0.5; p.reloadT = 0; p.shotN = 0;
  S.ev.push({ k: 'switch', p: p.i, s: 0 });
}
function giveItem(S, p, k) {
  if (k === 'plasma' || k === 'raggio') giveAlienGun(S, p, k);
  else if (k === 'gravita') p.frags = Math.min(GRAV_NADE.max, p.frags + 2);
  else if (k === 'cura') p.hp = Math.min(p.maxHp, p.hp + 60);
  else if (k === 'munizioni') refill(p);
}
function stepPickups(S, dt) {
  const al = S.al;
  for (let i = al.P.length - 1; i >= 0; i--) {
    const q = al.P[i];
    if (!q.on) { if (q.fixed) { q.t -= dt; if (q.t <= 0) q.on = 1; } else al.P.splice(i, 1); continue; }
    if (q.life != null && (q.life -= dt) <= 0) { al.P.splice(i, 1); continue; }
    for (const p of S.players) {
      if (!p.alive || Math.abs(p.y - q.y) > 1.8 || Math.hypot(p.x - q.x, p.z - q.z) > ACFG.pickR || !canTake(p, q.k)) continue;
      giveItem(S, p, q.k); q.on = 0; q.t = ACFG.pickRespawn;
      S.ev.push({ k: 'al', t: 'pick', p: p.i, x: q.x, y: q.y, z: q.z, what: q.k });
      break;
    }
  }
}

// ───────── co-op rules (waves and missions)
function startWave(S) {
  const al = S.al, n = S.players.length;
  al.wave++; al.state = 'ondata'; al.lvl = al.wave; al.waveT = S.t; if (al.wave === 1) al.startT = S.t;
  const comp = waveComp(al.wave, n), q = [];
  for (const ty of ['sciame', 'guerriero', 'cecchino']) for (let i = 0; i < comp[ty]; i++) q.push(ty);
  for (let i = q.length - 1; i > 0; i--) { const j = Math.floor(S.rng() * (i + 1)); [q[i], q[j]] = [q[j], q[i]]; }
  al.queue = q; al.bossDue = comp.camminatore; al.left = q.length + al.bossDue; al.spawnT = 1.5;
  for (const p of S.players) if (!p.alive) { spawnCoop(S, p); S.ev.push({ k: 'al', t: 'back', p: p.i }); }
  S.ev.push({ k: 'al', t: 'wave', n: al.wave, boss: al.bossDue });
  if (al.wave === 1) S.ev.push({ k: 'go' });
}
function waveTick(S, dt) {
  const al = S.al, n = S.players.length;
  if (al.state === 'pausa') { al.stateT -= dt; if (al.stateT <= 0) startWave(S); return; }
  al.spawnT -= dt;
  if (al.spawnT <= 0 && al.A.length < maxAlive(n)) {
    if (al.bossDue && S.t - al.waveT > 3) { spawnA(S, 'camminatore'); al.bossDue = 0; al.spawnT = 2; }
    else if (al.queue.length) { spawnA(S, al.queue.pop()); al.spawnT = spawnGap(al.wave) * (0.7 + S.rng() * 0.6) / (1 + 0.25 * (n - 1)); }
  }
  if (al.left <= 0 && !al.A.length && !al.queue.length && !al.bossDue) {
    al.state = 'pausa'; al.stateT = ACFG.pause; al.best = al.wave;
    S.ev.push({ k: 'al', t: 'clear', n: al.wave });
    for (const p of S.players) if (p.alive) { refill(p); p.hp = Math.min(p.maxHp, p.hp + 50); p.frags = Math.min(GRAV_NADE.max, p.frags + (p.frags < 2 ? 1 : 0)); }
  }
}
function pickMix(S, mix, later, frac) {
  const M = { ...mix }; if (later && frac > 0.4) for (const k in later) M[k] = (M[k] || 0) + later[k];
  const ks = Object.keys(M); let tot = 0; for (const k of ks) tot += M[k];
  let r = S.rng() * tot; for (const k of ks) { r -= M[k]; if (r <= 0) return k; }
  return ks[ks.length - 1];
}
function missionTick(S, dt) {
  const al = S.al, m = al.mission, n = S.players.length, sp = m.spawn;
  al.state = 'missione';
  // the stream of aliens
  al.spawnT -= dt;
  if (al.spawnT <= 0 && al.A.length < missionMax(m, n)) {
    if (al.bossDue && S.t > 3) { spawnA(S, 'camminatore'); al.bossDue = 0; al.spawnT = 3; }
    else {
      const frac = m.time ? 1 - al.time / m.time : S.t / 90;
      spawnA(S, pickMix(S, sp.mix, sp.later, frac));
      al.spawnT = sp.gap * (0.75 + S.rng() * 0.5) / (1 + 0.25 * (n - 1));
    }
  }
  if (m.kind === 'difesa') {
    al.time -= dt; const g = al.obj[0];
    if (g.hp <= 0) return missionEnd(S, false, 'Il generatore è stato distrutto');
    if (al.time <= 0) return missionEnd(S, true, '');
  } else if (m.kind === 'distruggi') {
    if (al.obj.every((o) => o.hp <= 0)) return missionEnd(S, true, '');
  } else if (m.kind === 'cattura') {
    for (const o of al.obj) {
      if (o.done) continue;
      const inside = S.players.some((p) => p.alive && Math.hypot(p.x - o.x, p.z - o.z) < o.r && Math.abs(p.y - o.y) < 4);
      const foes = al.A.filter((a) => a.ph !== 'beam' && Math.hypot(a.x - o.x, a.z - o.z) < o.r * 0.6).length;
      if (inside) o.prog += dt / m.hold * (foes ? 0.35 : 1); else o.prog = Math.max(0, o.prog - dt / m.hold * 0.35);
      if (o.prog >= 1) { o.prog = 1; o.done = 1; al.done++; S.ev.push({ k: 'al', t: 'obj', kind: 'ant', x: o.x, y: o.y, z: o.z, done: 1, left: al.obj.filter((q) => !q.done).length }); }
    }
    if (al.obj.every((o) => o.done)) return missionEnd(S, true, '');
  } else if (m.kind === 'boss') {
    if (!al.bossDue && !al.A.some((a) => a.type === 'camminatore') && al.bossKills > 0) return missionEnd(S, true, '');
  }
}
function missionEnd(S, won, why) {
  const al = S.al; if (S.state === 'over') return;
  al.won = won ? 1 : 0; al.why = why;
  S.ev.push({ k: 'al', t: won ? 'mwin' : 'mlose', why });
  finish(S);
}
const COOP = {
  respawnDelay: 1e9, spawnProtect: 1.5, needNav: true, friendly: false,
  init(S) { initCoop(S, S.mode === 'invasione' ? 'missione' : 'onde'); },
  frozen: (S) => S.state === 'over',
  fragBoom,
  tick(S, dt) {
    if (S.state === 'over') { S.stateT += dt; return; }
    const al = S.al;
    if (al.kind === 'missione') missionTick(S, dt); else waveTick(S, dt);
    if (S.state === 'over') return;
    updateFlow(S);
    for (let k = al.A.length - 1; k >= 0; k--) { const a = al.A[k]; if (a) stepA(S, a, dt); }
    separate(S, al.A);
    stepBolts(S, dt); stepWells(S, dt); stepPickups(S, dt);
    // bled-out players come back after a while if somebody is still standing
    for (const p of S.players) if (!p.alive && p.alT > 0) { p.alT -= dt; if (p.alT <= 0 && S.players.some((q) => q.alive)) { spawnCoop(S, p); S.ev.push({ k: 'al', t: 'back', p: p.i }); } }
    if (!S.players.some((q) => q.alive)) { if (al.kind === 'missione') missionEnd(S, false, 'Tutti fuori scena'); else finish(S); }
  },
  post(S) {
    for (const p of S.players) {
      if (!p.alive) continue;
      if (S.t - p.lastHitT > ACFG.regenWait && p.hp < p.maxHp) p.hp = Math.min(p.maxHp, p.hp + ACFG.regen * DT);
      if (p.bot && p.guns[0] && p.guns[0].res < 30) p.guns[0].res = 30;
      if (p.bot && p.frags < 1 && S.rng() < 0.002) p.frags = 1;
    }
  },
  spawn(S, p) { spawnCoop(S, p); },
  respawn: () => false,
  onKill(S, v) { if (S.state === 'live') { v.alT = ACFG.respawn; S.ev.push({ k: 'al', t: 'out', p: v.i }); } },
  result(S) {
    const al = S.al, base = { wave: al.wave, waves: al.best, akills: al.kills, boss: al.bossKills };
    if (al.kind === 'missione') return { mode: 'invasione', won: !!al.won, mission: al.mi, missionName: al.mission.name, why: al.why || '', time: Math.round(S.t), ...base };
    return { mode: 'alieni', ...base };
  },
};

// ───────── PvP: Umani contro alieni
const alien = (p) => p.team === 1;
function kitPvp(S, p) {
  if (alien(p)) {
    p.guns = [gun('plasma'), null, null]; p.cur = 0; p.frags = 1; p.smokes = 0; p.armour = 0; p.maxHp = ABIL.hp; p.hp = ABIL.hp;
  } else { S.loadout(p); p.frags = 1; p.smokes = 0; p.armour = 25; p.maxHp = 100; p.hp = 100; }
  p.cloakOn = 0; p.cloakE = ABIL.cloak; p.fuel = ABIL.fuelMax; p.botJet = 0;
}
function spawnPvp(S, p) { spawnTeam(S, p); kitPvp(S, p); }
const hiddenFrom = (S, p, viewer) => !!p.cloakOn && viewer && viewer.team !== p.team;
const UMANI = {
  respawnDelay: 4, spawnProtect: 1.5, friendly: false,
  init(S) {
    S.target = S.o.target || 30; S.timeLimit = 6 * 60; S.finish = () => finish(S);
    S.state = 'warm'; S.stateT = WARM;
    S.al = blankAl(S, 'pvp');
    S.grav = S.grav * (AM(S)?.grav ?? 1);
    for (const p of S.players) spawnPvp(S, p);
  },
  frozen(S) { return S.state === 'warm' || S.state === 'over'; },
  fragBoom,
  tick(S, dt) {
    if (S.state === 'warm') { S.stateT -= dt; if (S.stateT <= 0) { S.state = 'live'; S.liveAt = S.t; S.ev.push({ k: 'go' }); } }
    else if (S.state === 'over') S.stateT += dt;
    stepWells(S, dt);
    for (const p of S.players) {
      if (!alien(p)) continue;
      if (p.cloakOn) { p.cloakE -= dt; if (p.cloakE <= 0) { p.cloakE = 0; p.cloakOn = 0; S.ev.push({ k: 'al', t: 'cloak', p: p.i, on: 0 }); } }
      else if (p.cloakE < ABIL.cloak) p.cloakE = Math.min(ABIL.cloak, p.cloakE + dt * 0.9);
      if (!p.alive) continue;
      // bot aliens: cloak in the open, hop with the jetpack now and then
      if (p.bot && p.brain) {
        const foe = S.enemies(p).length;
        if (!p.cloakOn && foe && p.cloakE > 4 && S.rng() < 0.004) { p.cloakOn = 1; S.ev.push({ k: 'al', t: 'cloak', p: p.i, on: 1 }); }
        if (p.botJet <= 0 && p.fuel > 70 && S.rng() < 0.003) p.botJet = 0.6;
      }
    }
    overByTarget(S);
  },
  // E: the alien's cloak
  use(S, p, held, pressed) {
    if (!alien(p) || !pressed || S.state !== 'live') return;
    if (p.cloakOn) { p.cloakOn = 0; S.ev.push({ k: 'al', t: 'cloak', p: p.i, on: 0 }); }
    else if (p.cloakE > 1.5) { p.cloakOn = 1; S.ev.push({ k: 'al', t: 'cloak', p: p.i, on: 1 }); }
  },
  // hold Jump in the air: the jetpack
  thrust(S, p, inp, dt) {
    if (S.al?.kind !== 'pvp' || !alien(p)) return;
    if (p.ground) { p.fuel = Math.min(ABIL.fuelMax, (p.fuel ?? ABIL.fuelMax) + ABIL.fuelRegen * dt); return; }
    const want = inp.jump || p.botJet > 0, ceil = AM(S)?.ceil ?? 10;
    if (p.botJet > 0) p.botJet -= dt;
    if (want && p.fuel > 0 && p.y + p.h + 0.9 < ceil) { p.vy = Math.min(ABIL.vyMax, p.vy + ABIL.thrust * dt); p.fuel = Math.max(0, p.fuel - ABIL.fuelUse * dt); p.jetting = 1; }
    else { p.fuel = Math.min(ABIL.fuelMax, p.fuel + 5 * dt); p.jetting = 0; }
  },
  onFire(S, p) { if (p.cloakOn) { p.cloakOn = 0; S.ev.push({ k: 'al', t: 'cloak', p: p.i, on: 0 }); } },
  scaleDamage(S, v, k, dmg) { if (v.cloakOn && dmg > 0) { v.cloakOn = 0; S.ev.push({ k: 'al', t: 'cloak', p: v.i, on: 0 }); } return dmg; },
  noFigure: (S, p) => S.al?.kind === 'pvp' && p.team === 1,
  spawn: spawnPvp,
  respawn: (S) => S.state === 'live' || S.state === 'warm',
  onKill(S, v, k) {
    if (S.state !== 'live') return;
    v.cloakOn = 0;
    if (k) S.score[k.team]++; else S.score[1 - (v.team & 1)]++;
  },
  result(S) {
    const w = S.score[0] === S.score[1] ? -1 : S.score[0] > S.score[1] ? 0 : 1;
    return { mode: 'umani', winnerTeam: w, score: S.score.slice() };
  },
};

// ───────── bots
function botGoal(S, p, brain) {
  const al = S.al;
  if (al.kind === 'pvp') return brain.dmGoal();
  if (p.hp < 45) { const c = al.P.find((q) => q.on && q.k === 'cura' && Math.hypot(q.x - p.x, q.z - p.z) < 22 && Math.abs(q.y - p.y) < 1.5); if (c) return { x: c.x, y: c.y, z: c.z, r: 0.8 }; }
  const m = al.mission;
  if (m) {
    if (m.kind === 'distruggi') { const c = al.obj.filter((o) => o.hp > 0).sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0]; if (c) return { x: c.x, y: c.y, z: c.z, r: 5 }; }
    if (m.kind === 'cattura') { const c = al.obj.find((o) => !o.done); if (c) return { x: c.x + Math.cos(p.i * 2) * 1.5, y: c.y, z: c.z + Math.sin(p.i * 2) * 1.5, r: 1.5 }; }
    if (m.kind === 'difesa') { const g = al.obj[0]; if (g) { const a = p.i * 2.1 + Math.floor(S.t / 12) * 0.7; return { x: g.x + Math.cos(a) * 5, y: g.y, z: g.z + Math.sin(a) * 5, r: 1.8 }; } }
  }
  const lead = S.players.find((q) => q.human && q.alive) || S.players.find((q) => q.alive && q !== p);
  if (!lead) return brain.dmGoal();
  const a = p.i * 2.1 + Math.floor(S.t / 9) * 0.7, r = 3.2;
  return { x: lead.x + Math.cos(a) * r, y: lead.y, z: lead.z + Math.sin(a) * r, r: 1.8 };
}
const botEnemies = (S, p) => {
  if (S.al.kind === 'pvp') return S.enemies(p).filter((q) => !q.cloakOn || Math.hypot(q.x - p.x, q.z - p.z) < 5 || q.spotted > 0.8);
  return S.al.A.filter((a) => a.ph !== 'beam').concat(S.al.obj.filter((o) => o.kind === 'core' && o.hp > 0));
};

// ───────── HUD
const gunName = (id) => WEAPONS[id]?.name || id;
const hud = {
  intro(S) {
    const al = S.al;
    if (al.kind === 'pvp') return ['Umani contro alieni', 'Umani: fucili e armatura. Alieni: E per il mimetismo, tieni Salto in aria per il jetpack'];
    if (al.mission) return [al.mission.name, al.mission.brief];
    return ['Alieni', 'Sopravvivi alle ondate: raccogli le armi aliene e le granate gravitazionali'];
  },
  top(S, p) {
    const al = S.al; if (!al) return null;
    if (al.kind === 'pvp') return [String(S.score[0]), 'Umani', String(S.score[1]), 'Alieni', S.state === 'warm' ? mmss(S.stateT) : mmss((S.timeLimit || 0) - (S.t - (S.liveAt || 0))), `Primi a ${S.target}`];
    if (al.kind === 'missione') {
      const m = al.mission;
      if (m.kind === 'difesa') return [String(Math.max(0, Math.ceil(al.obj[0].hp / al.obj[0].max * 100))) + '%', 'generatore', String(al.A.length), 'alieni', mmss(al.time), m.name];
      if (m.kind === 'distruggi') return [String(al.obj.length - al.done), 'nuclei', String(al.A.length), 'alieni', mmss(S.t), m.name];
      if (m.kind === 'cattura') return [`${al.done}/${al.obj.length}`, 'antenne', String(al.A.length), 'alieni', mmss(S.t), m.name];
      return [al.bossKills ? '0' : '1', 'boss', String(al.A.length), 'alieni', mmss(S.t), m.name];
    }
    return [String(al.wave), 'ondata', String(al.left), 'alieni', mmss(S.t - (al.startT || 0)), al.state === 'pausa' ? 'Prossima ondata…' : 'Sopravvivi'];
  },
  prompt(S, p) { return S.al?.kind === 'pvp' && alien(p) && p.alive ? { text: '', touch: p.cloakOn ? 'Mostrati' : 'Mimetismo' } : null; },
  panel(S, me) {
    const al = S.al; if (!al) return '';
    const p = S.players[me]; let h = '';
    if (al.kind === 'pvp') {
      if (alien(p)) h += `<div class="as-alab"><b>Mimetismo</b><i style="--v:${Math.round((p.cloakE / ABIL.cloak) * 100)}%"></i><em>${p.cloakOn ? 'attivo · E per mostrarti' : 'E per sparire (sparare ti rivela)'}</em><b>Jetpack</b><i style="--v:${Math.round((p.fuel / ABIL.fuelMax) * 100)}%"></i><em>tieni Salto in aria</em></div>`;
      else h += '<div class="as-alab"><em>Gli alieni possono sparire: ascolta, e guarda i bagliori</em></div>';
      return h;
    }
    const boss = al.A.find((a) => a.type === 'camminatore');
    if (boss) h += `<div class="as-zboss"><b>Il Camminatore</b><i style="--v:${Math.max(0, Math.round((boss.hp / boss.max) * 100))}%"></i></div>`;
    if (al.mission?.kind === 'cattura') h += `<div class="as-alab">${al.obj.map((o, i) => `<b>Antenna ${i + 1}</b><i style="--v:${Math.round(o.prog * 100)}%"></i>`).join('')}</div>`;
    if (p.guns[0] && isAlienGun(p.guns[0].id)) h += `<div class="as-zperks"><span style="--c:${WEAPONS[p.guns[0].id].tint}">${gunName(p.guns[0].id)}</span></div>`;
    if (!p.alive && p.alT > 0) h += `<div class="as-zback">Rientri tra ${Math.ceil(p.alT)} s se un compagno resiste</div>`;
    if (al.state === 'pausa' && al.wave > 0) h += `<div class="as-zback">Ondata ${al.wave + 1} tra ${Math.ceil(al.stateT)}</div>`;
    return h;
  },
  tags(S, p) {
    const al = S.al; if (!al || al.kind === 'pvp') return null;
    const out = [];
    for (const q of al.P) if (q.on && Math.hypot(q.x - p.x, q.z - p.z) < 30) out.push({ x: q.x, y: q.y + 1.1, z: q.z, c: PICKS[q.k].color, label: PICKS[q.k].name, cls: 'obj' });
    for (const o of al.obj) {
      if (o.kind === 'gen') out.push({ x: o.x, y: o.y + 3.2, z: o.z, c: '#7dffd8', label: `Generatore ${Math.max(0, Math.ceil(o.hp / o.max * 100))}%`, cls: 'obj' });
      else if (o.kind === 'core' && o.hp > 0) out.push({ x: o.x, y: o.y + 2.2, z: o.z, c: '#ff7ad8', label: `Nucleo ${Math.ceil(o.hp / o.max * 100)}%`, cls: 'obj' });
      else if (o.kind === 'ant') out.push({ x: o.x, y: o.y + 4, z: o.z, c: o.done ? '#7dff8a' : '#ffd25a', label: o.done ? 'Antenna attiva' : `Antenna ${Math.round(o.prog * 100)}%`, cls: 'obj' });
    }
    return out;
  },
  radar(S, p) {
    const al = S.al; if (!al || al.kind === 'pvp') return null;
    const r = al.A.filter((a) => a.ph !== 'beam').map((a) => ({ x: a.x, z: a.z, c: a.type === 'camminatore' ? '#ff4040' : a.type === 'cecchino' ? '#ff7ad8' : '#9dffd8', r: a.type === 'camminatore' ? 5 : 2.2 }));
    for (const o of al.obj) if (o.hp > 0 || o.kind === 'ant') r.push({ x: o.x, z: o.z, c: '#ffd25a', r: 3.5 });
    return r;
  },
  event(S, e, me) {
    if (e.k === 'over') {
      const al = S.al;
      if (al.kind === 'pvp') return { banner: ['Fine partita', S.score[0] === S.score[1] ? 'Pareggio' : S.score[0] > S.score[1] ? 'Vincono gli umani' : 'Vincono gli alieni', 'big', 3] };
      if (al.kind === 'missione') return { banner: [al.won ? 'Missione compiuta!' : 'Missione fallita', al.why || al.mission.name, al.won ? 'good' : 'bad', 3] };
      return { banner: ['Fine della corsa', `Siete arrivati all’ondata ${al.wave}`, 'big', 3] };
    }
    if (e.k !== 'al') return null;
    const nm = (i) => (i === me ? 'Tu' : S.players[i]?.name || '');
    switch (e.t) {
      case 'wave': return { banner: [`Ondata ${e.n}`, e.boss ? 'Arriva il Camminatore!' : e.n === 1 ? 'Gli alieni scendono dai portali' : '', e.boss ? 'bad' : 'big', 2.6] };
      case 'clear': return { banner: ['Ondata superata', `La prossima tra ${ACFG.pause} secondi: raccogli armi e granate`, 'good', 2.6] };
      case 'out': return e.p === me ? { banner: ['Sei fuori scena', 'Rientri tra poco se un compagno resiste', 'bad', 2.4] } : { banner: [`${nm(e.p)} è fuori scena`, '', 'warn', 1.8] };
      case 'back': return e.p === me ? { banner: ['Sei di nuovo in campo', '', 'good', 1.6] } : { banner: null };
      case 'boss': return { banner: ['Il Camminatore si dissolve!', '+500 punti a tutti', 'good', 2.6] };
      case 'pick': return e.p === me ? { banner: [PICKS[e.what]?.name || '', e.what === 'gravita' ? 'G per lanciarla: un pozzo che inghiotte gli alieni' : '', 'good', 1.5] } : { banner: null };
      case 'obj': return e.kind === 'core' ? { banner: ['Nucleo spento!', e.left ? `Ne restano ${e.left}` : '', 'good', 2] } : e.kind === 'ant' ? { banner: ['Antenna attiva!', e.left ? `Ne resta ${e.left}` : '', 'good', 2] } : { banner: ['Generatore perso!', '', 'bad', 2.4] };
      case 'cloak': return e.p === me ? { banner: [e.on ? 'Mimetismo attivo' : 'Mimetismo disattivato', '', '', 1] } : { banner: null };
      case 'mwin': return { banner: null };
    }
    return { banner: null };
  },
};

// ───────── online: the aliens, bolts, wells, pickups, objectives and the alien players' abilities in the snapshots
const net = {
  snap(S) {
    const al = S.al;
    return {
      k: al.kind, w: al.wave, l: al.left, s: al.state, T: r2(al.stateT), st: r2(al.startT), kl: al.kills, bk: al.bossKills, tm: r2(al.time), dn: al.done, won: al.won, lv: al.lvl,
      A: al.A.map((a) => [a.id, AT.indexOf(a.type), r2(a.x), r2(a.y), r2(a.z), r2(a.yaw), Math.round(a.hp), Math.round(a.max), Math.round(a.sh), Math.round(a.shMax), PHASES.indexOf(a.ph), r2(a.t), r2(a.vx), r2(a.vz), a.atk > 0 ? 1 : 0, r2(a.lift), r2(a.ax), r2(a.ay), r2(a.az)]),
      B: al.B.map((b) => [b.id, r2(b.x), r2(b.y), r2(b.z), r2(b.vx), r2(b.vy), r2(b.vz), b.big ? 1 : 0]),
      W: al.W.map((w) => [w.id, r2(w.x), r2(w.y), r2(w.z), r2(w.t), w.life, w.r]),
      P: al.P.map((q) => [q.id, PICK_IDS.indexOf(q.k), r2(q.x), r2(q.y), r2(q.z), q.on, q.fixed]),
      O: al.obj.map((o) => [o.kind, r2(o.x), r2(o.y), r2(o.z), Math.round(o.hp), o.max, r2(o.prog), o.done, o.r || 0]),
      C: al.kind === 'pvp' ? S.players.map((p) => [p.cloakOn ? 1 : 0, r2(p.cloakE || 0), Math.round(p.fuel || 0), p.jetting ? 1 : 0]) : 0,
      Q: al.kind === 'pvp' ? 0 : S.players.map((p) => Math.round(p.alT || 0)),
    };
  },
  apply(S, d) {
    const al = S.al; if (!al || !d) return;
    al.wave = d.w; al.left = d.l; al.state = d.s; al.stateT = d.T; al.startT = d.st; al.kills = d.kl; al.bossKills = d.bk; al.time = d.tm; al.done = d.dn; al.won = d.won; al.lvl = d.lv;
    const old = new Map(al.A.map((a) => [a.id, a]));
    al.A = d.A.map(([id, ty, x, y, z, yaw, hp, max, sh, shMax, ph, t, vx, vz, atk, lift, ax, ay, az]) => {
      const T = ATYPES[AT[ty]] || ATYPES.sciame;
      const o = old.get(id) || { id, zombie: true, alive: true, spotted: 1 };
      return Object.assign(o, { type: T.id, x, y, z, yaw, hp, max, sh, shMax, ph: PHASES[ph] || 'chase', t, vx, vz, atk: atk ? 0.1 : 0, lift, ax, ay, az, h: T.h, w: T.w });
    });
    al.B = d.B.map(([id, x, y, z, vx, vy, vz, big]) => ({ id, x, y, z, vx, vy, vz, big: !!big, t: 0 }));
    al.W = d.W.map(([id, x, y, z, t, life, r]) => ({ id, x, y, z, t, life, r }));
    al.P = d.P.map(([id, k, x, y, z, on, fixed]) => ({ id, k: PICK_IDS[k] || 'cura', x, y, z, on, fixed }));
    al.obj = d.O.map(([kind, x, y, z, hp, max, prog, done, r]) => ({ kind, x, y, z, hp, max, prog, done, r, h: kind === 'gen' ? 2.6 : kind === 'core' ? 1.6 : 3, w: 0.7, alive: hp > 0, zombie: kind === 'core' }));
    if (d.C) d.C.forEach((c, i) => { const p = S.players[i]; if (p) { p.cloakOn = c[0]; p.cloakE = c[1]; p.fuel = c[2]; p.jetting = c[3]; } });
    if (d.Q) d.Q.forEach((q, i) => { const p = S.players[i]; if (p) p.alT = q; });
  },
};

const common = { players: [1, 4], music: 'orda', bots: { goal: botGoal, enemies: botEnemies }, hud, net, view: () => import('./alieni-view.js') };
export const alieni = { coop: true, id: 'alieni', name: 'Alieni', desc: 'Ondate di alieni di luce: armi al plasma, raggi e granate gravitazionali. Fino a 4 in co-op.', maps: ['cittadella', 'astronave'], setup: (S) => COOP.init(S), rules: COOP, ...common };
export const invasione = { coop: true, id: 'invasione', name: 'Invasione', desc: 'La campagna: missioni brevi tra l’isolato e l’astronave a gravità bassa.', maps: ['cittadella', 'astronave'], setup: (S) => COOP.init(S), rules: COOP, ...common };
export const umani = { id: 'umani', name: 'Umani contro alieni', desc: 'Squadre asimmetriche: gli alieni spariscono e volano, gli umani hanno armi e armatura.', maps: ['cittadella', 'astronave'], players: [2, 8], music: 'orda', teamNames: ['Umani', 'Alieni'], setup: (S) => UMANI.init(S), rules: UMANI, bots: { goal: botGoal, enemies: botEnemies }, hud, net, view: common.view };
export { COOP as ALIENI_RULES, UMANI as UMANI_RULES, hiddenFrom, MISSIONS };
