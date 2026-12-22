// Assalto Baso — bots that use the drone gadgets. A bot fills the same input record a human does: F (gad) to launch
// or give the body back, then the drone's own controls (move, view yaw/pitch). Recon drones scout the enemy side
// for a few seconds, FPV drones dive on a known enemy, the EMP puck goes down when an enemy drone is close.
// The helpers `fly` and `pickWaypoint` are shared with the Guerra di droni bots (modes/droni.js).
import { clamp } from './config.js';

const BOT_TICK = 1 / 60;

// steer a drone `e` towards a point through the input record. FPV: the camera points where it flies; the
// others keep their camera level-ish and climb with `my`. Obstacles: when the straight line is blocked the
// aim point is lifted to the cruise height until the target is close, then it dives; a ray ahead is the backup.
export function fly(S, e, inp, tx, ty, tz, o = {}) {
  const W = S.world, cfg = e.cfg, cruise = o.cruise ?? 14;
  let ax = tx, ay = ty, az = tz;
  const h0 = Math.hypot(tx - e.x, tz - e.z);
  if (h0 > 7 && !o.direct && !W.clear(e.x, e.y, e.z, tx, ty, tz, 1)) ay = Math.max(ty, cruise);
  const dx = ax - e.x, dy = ay - e.y, dz = az - e.z, h = Math.hypot(dx, dz);
  const yaw = Math.atan2(-dx, -dz), pitch = Math.atan2(dy, Math.max(0.01, h));
  inp.mx = 0; inp.mz = 1; inp.my = 0; inp.fire = false;
  if (cfg.fwd3d) { inp.yaw = yaw; inp.pitch = clamp(pitch, -1.3, 1.3); }
  else {
    inp.yaw = yaw; inp.pitch = clamp(pitch * 0.5, -0.5, 0.35);
    inp.my = clamp(dy / 2.5, -1, 1);
    if (h < (o.stop ?? 3)) inp.mz = 0;
    else if (Math.abs(dy) > 4 && h < 10) inp.mz = 0.3;
  }
  // ray ahead along the velocity (or the heading): lift over what is in the way
  const sp = Math.hypot(e.vx, e.vy, e.vz), look = 3 + sp * 0.45;
  const ux = e.vx / (sp || 1), uy = e.vy / (sp || 1), uz = e.vz / (sp || 1);
  if (sp > 1.5 && W.raycast(e.x, e.y, e.z, ux, uy, uz, look, 1, true) < look) {
    if (cfg.fwd3d) inp.pitch = Math.min(1.35, Math.max(inp.pitch, 0.5) + 0.7); else { inp.my = 1; inp.mz = 0.2; }
    if (e.y > 17) inp.yaw += 0.8;
  }
  return Math.hypot(h, dy);
}

// a point of the enemy side to scout: the centroid of their spawns (team modes), a random ffa spawn otherwise
export function pickWaypoint(S, p) {
  const M = S.map;
  const list = S.ffa ? M.ffa : M.spawns[1 - (p.team & 1)];
  if (S.ffa) { const s = list[Math.floor(S.rng() * list.length)]; return { x: s[0], z: s[1] }; }
  let x = 0, z = 0; for (const s of list) { x += s[0]; z += s[1]; }
  return { x: x / list.length + (S.rng() - 0.5) * 8, z: z / list.length + (S.rng() - 0.5) * 8 };
}

export function botDrone(sys, p, inp) {
  const S = sys.S;
  inp.gad = false; inp.gnext = false; inp.my = 0;
  if (S.rules.droneBot) { S.rules.droneBot(S, p, inp); return; }
  if (!sys.gadgets || !p.alive) return;
  const b = p.bd || (p.bd = { plan: '', t: 0, tgt: -1, wp: null, from: 18 + S.rng() * 30 });   // no FPV in the opening seconds
  if (p.pilot) {
    const e = sys.set.get(p.pilot);
    if (!e || !e.alive) { p.pilot = 0; return; }
    inp.mx = 0; inp.mz = 0; inp.jump = false; inp.crouch = false; inp.fire = false;
    b.t -= BOT_TICK;
    const hurt = S.t - p.lastHitT < 1.2;
    if (b.plan === 'recon') {
      const near = S.enemies(p).some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 14);
      if (b.t <= 0 || e.bat < e.cfg.bat * 0.2 || hurt || near || e.st) { inp.gad = true; return; }
      const wp = b.wp;
      fly(S, e, inp, wp.x, 7, wp.z, { stop: 4 });
    } else if (b.plan === 'fpv') {
      const q = S.players[b.tgt];
      if (!q || !q.alive || b.t <= 0 || hurt || e.st) { inp.gad = true; return; }
      fly(S, e, inp, q.x, q.y + 0.9, q.z, { cruise: 13 });
      inp.fire = Math.hypot(q.x - e.x, q.y + 0.9 - e.y, q.z - e.z) < 1.6;
    } else inp.gad = true;
    return;
  }
  if ((S.tick + p.i * 5) % 20 !== 0 || S.rules.frozen?.(S, p)) return;
  const br = p.brain, known = br && S.t - br.seenAt < 4 && br.last;
  // EMP: an enemy drone is close
  if (p.gcd[2] <= 0) {
    const side = sys.sideOf(p);
    for (const e of sys.list) {
      if (!e.alive || e.cfg.id === 'jammer' || e.cfg.id === 'uav' || e.cfg.id === 'relay' || (S.ffa ? e.owner === p.i : e.team === p.team)) continue;
      if (Math.hypot(e.x - p.x, e.y - p.y, e.z - p.z) < 26 && !sys.jammedAt(e.x, e.y, e.z, side)) { p.gad = 2; inp.gad = true; return; }
    }
  }
  // FPV on a known, not too close, enemy
  if (p.gcd[1] <= 0 && S.t > b.from && known && !br.tgt && S.rng() < 0.4 && !sys.list.some((e) => e.alive && e.cfg.id === 'fpv' && (S.ffa || e.team === p.team))) {
    let q = null, bd = 7;
    for (const c of S.enemies(p)) { const d = Math.hypot(c.x - br.last.x, c.z - br.last.z); if (d < bd) { bd = d; q = c; } }
    const dist = q ? Math.hypot(q.x - p.x, q.z - p.z) : 0;
    if (q && dist > 12 && dist < 70) { p.gad = 1; inp.gad = true; b.plan = 'fpv'; b.tgt = q.i; b.t = 9; return; }
  }
  // recon when nothing is known
  if (p.gcd[0] <= 0 && !known && !(br && br.tgt) && S.rng() < 0.12) { p.gad = 0; inp.gad = true; b.plan = 'recon'; b.t = 10 + S.rng() * 4; b.wp = pickWaypoint(S, p); }
}
