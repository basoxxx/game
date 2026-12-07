// Assalto Baso — Ultimo in Piedi: the flyover and the drop. Pure JS, deterministic, no DOM.
// A cargo plane crosses the island on a straight line (random for the seed). Everyone starts on board
// (p.brPh = 0); a press of jump or E drops you, so does reaching the spot you marked on the map, and the end of
// the line drops whoever is left. Free fall (1) is fast and steerable; the parachute (2) opens by itself near
// the ground (or with a press of jump) and glides slowly; landing on the ground or a roof starts the match on
// foot (3). Run by the sim's rules.locomotion hook for every player, on the host and in the guest's prediction
// (the guest only moves: phase changes come from the host).
import { R } from '../sim.js';

export const PLANE = { y: 150, speed: 24, margin: 600 };
export const FALL = { vy: -17, dive: -26, vh: 17, open: 42, cvy: -5, cvh: 8.5 };

export function planeInit(S) {
  const M = S.map, cx = M.W / 2, cz = M.D / 2, a = S.rng() * Math.PI * 2, off = (S.rng() - 0.5) * 200;
  const dx = Math.cos(a), dz = Math.sin(a), nx = -dz, nz = dx;
  const L = PLANE.margin;
  return { ax: cx - dx * L + nx * off, az: cz - dz * L + nz * off, bx: cx + dx * L + nx * off, bz: cz + dz * L + nz * off, dx, dz, len: 2 * L, y: PLANE.y, t0: 0, gone: false };
}
// where the plane is: u = 0..1 along the line
export function planeU(S) { const B = S.br, P = B.plane; return Math.max(0, Math.min(1, (S.t - P.t0) * PLANE.speed * B.k / P.len)); }
export function planeAt(S, u = planeU(S)) { const P = S.br.plane; return { x: P.ax + (P.bx - P.ax) * u, z: P.az + (P.bz - P.az) * u, y: P.y, u }; }
// the point of the line nearest to (x, z), as u
export function uNear(P, x, z) { const t = ((x - P.ax) * P.dx + (z - P.az) * P.dz) / P.len; return Math.max(0, Math.min(1, t)); }

// leave the plane
export function drop(S, p) {
  const P = S.br.plane;
  p.brPh = 1; p.vy = 0; p.vx = P.dx * PLANE.speed * 0.45; p.vz = P.dz * PLANE.speed * 0.45; p.ground = false;
  S.ev.push({ k: 'br', t: 'drop', p: p.i });
}
const approach = (v, t, a) => (v < t ? Math.min(t, v + a) : Math.max(t, v - a));

// one tick of a player who is not on foot yet; returns true when it handled the movement
export function fly(S, p, inp) {
  const ph = p.brPh;
  if (!(ph < 3)) return false;
  const W = S.world, dt = 1 / 60, M = S.map;
  const jumpP = !!inp.jump && !(p.brJ & 1), useP = !!inp.use && !(p.brJ & 2);
  p.brJ = (inp.jump ? 1 : 0) | (inp.use ? 2 : 0);
  p.cr = 0; p.sprint = false; p.ads = false;
  if (ph === 0) {
    const at = planeAt(S);
    p.x = at.x; p.z = at.z; p.y = at.y - 2.5; p.vy = 0; p.ground = false;
    p.vx = S.br.plane.dx * PLANE.speed * S.br.k; p.vz = S.br.plane.dz * PLANE.speed * S.br.k;
    if (S.mirror || S.state !== 'live') return true;
    const mark = p.brMark;
    const atMark = mark && at.u >= uNear(S.br.plane, mark[0], mark[1]) - 0.004;
    if ((jumpP || useP) && at.u > 0.02) drop(S, p);
    else if (atMark || at.u >= 0.985) drop(S, p);
    return true;
  }
  // steering: the player's stick relative to the view (bots: towards their target)
  let wx = 0, wz = 0;
  if (p.bot && p.brT) {
    const dx = p.brT[0] - p.x, dz = p.brT[1] - p.z, d = Math.hypot(dx, dz);
    if (d > 2) { const k = Math.min(1, d / 25); wx = dx / d * k; wz = dz / d * k; }
  } else {
    const sy = Math.sin(p.yaw), cy = Math.cos(p.yaw), mx = inp.mx || 0, mz = inp.mz || 0;
    wx = mx * cy - mz * sy; wz = -mx * sy - mz * cy;
    const l = Math.hypot(wx, wz); if (l > 1) { wx /= l; wz /= l; }
  }
  const g = W.boxTop(p.x, p.z, p.y + 0.02, R - 0.02, 1), above = p.y - Math.max(g, M.waterY ?? -1e9);
  if (ph === 1) {
    const dive = (inp.mz || 0) > 0.5 && p.pitch < -0.7;
    p.vy = approach(p.vy, dive ? FALL.dive : FALL.vy, 30 * dt);
    p.vx = approach(p.vx, wx * FALL.vh, 14 * dt); p.vz = approach(p.vz, wz * FALL.vh, 14 * dt);
    if (!S.mirror && (above < FALL.open || (jumpP && above < PLANE.y - 20))) { p.brPh = 2; S.ev.push({ k: 'br', t: 'chute', p: p.i }); }
  } else {
    p.vy = approach(p.vy, FALL.cvy, 40 * dt);
    p.vx = approach(p.vx, wx * FALL.cvh, 9 * dt); p.vz = approach(p.vz, wz * FALL.cvh, 9 * dt);
  }
  // over the open sea, low: the wind pushes you back towards the island
  if (above < 70 && W.ground(p.x, p.z) < -1.5) { const cx = M.W / 2 - p.x, cz = M.D / 2 - p.z, l = Math.hypot(cx, cz) || 1; p.vx += cx / l * 12 * dt; p.vz += cz / l * 12 * dt; }
  S.slide(p, p.vx * dt, 0, false); S.slide(p, p.vz * dt, 2, false);
  p.x = Math.max(4, Math.min(M.W - 4, p.x)); p.z = Math.max(4, Math.min(M.D - 4, p.z));
  const ny = p.y + p.vy * dt;
  let g2 = W.boxTop(p.x, p.z, p.y + 0.02, R - 0.02, 1);
  // a narrow top (a tree trunk, a post, the edge of a roof): slip off it instead of landing there
  if (ny <= g2 && g2 > W.ground(p.x, p.z) + 1.2) {
    for (const [ox, oz] of [[0.9, 0], [-0.9, 0], [0, 0.9], [0, -0.9]]) {
      if (W.boxTop(p.x + ox, p.z + oz, p.y + 0.02, 0.05, 1) < g2 - 1) { S.slide(p, ox * 0.6, 0, false); S.slide(p, oz * 0.6, 2, false); g2 = W.boxTop(p.x, p.z, p.y + 0.02, R - 0.02, 1); break; }
    }
  }
  if (ny <= g2) {
    p.y = g2; p.vy = 0;
    if (!S.mirror) { p.brPh = 3; p.ground = true; p.vx *= 0.3; p.vz *= 0.3; S.ev.push({ k: 'br', t: 'land', p: p.i, x: Math.round(p.x), z: Math.round(p.z) }); S.ev.push({ k: 'land', p: p.i, v: 6 }); }
    else p.ground = true;
  } else { p.y = ny; p.ground = false; }
  return true;
}
