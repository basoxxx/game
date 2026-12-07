// Assalto Baso — stealth rules (sim side, pure): how visible a fighter is (light, crouch, speed, smoke, attacking)
// and whether an observer notices them (distance scaled by visibility, field of view, line of sight, hearing).
// Night maps: the lanterns (map.lights) light the ground around them, the rest is in shadow (moonlight).
// Day maps: under a roof or in the bamboo it is shade (map.shade sets a floor for the whole map).
// Used by the ninja modes (bots perceive through it: def.bots.enemies) and by the guards of Infiltrazione.
import { wrapA } from '../sim.js';

export const SCFG = { range: 24, fov: 1.0, side: 1.65, hear: 6.5, fight: 12, moon: 0.22, memory: 2.5 };
export function lightAt(S, x, y, z) {
  const M = S.map;
  if (!M.night) {
    let l = M.shade ?? 1;
    // a roof overhead (boxes above within 8 m): shade
    if (S.world.raycast(x, y + 1.7, z, 0, 1, 0, 8, 1, true) < 8) l = Math.min(l, 0.55);
    return l;
  }
  let l = SCFG.moon;
  for (const [lx, ly, lz, , , R = 12] of M.lights || []) {
    const d = Math.hypot(lx - x, (ly - y - 1) * 0.6, lz - z); if (d > R * 0.75) continue;
    l = Math.max(l, 1.05 * (1 - d / (R * 0.75)) ** 0.7);
  }
  return Math.min(1, l);
}
// 0 (unseen) .. ~1.4 (running in the light, fighting)
export function visibility(S, q) {
  if (!q.alive) return 0;
  const ey = q.y + q.h * 0.6;
  if (S.smoked(q.x, ey, q.z, q.x + 0.01, ey, q.z + 0.01)) return 0;
  const sp = Math.hypot(q.vx, q.vz);
  let v = lightAt(S, q.x, q.y, q.z);
  v *= q.cr > 0.5 ? 0.55 : 1;
  v *= sp > 5 ? 1.3 : sp > 1.5 ? 1 : 0.85;
  if (q.m && (q.m.act === 1 || q.m.act === 2)) v += 0.35;
  return v;
}
// is q noisy right now (running steps, fighting) for an observer at distance d?
export function heard(S, q, d) {
  const sp = Math.hypot(q.vx, q.vz);
  if (q.m && (q.m.act === 2 || q.m.blk) && d < SCFG.fight) return true;
  if (q.ground && sp > 2.5 && q.cr < 0.5 && !q.inp?.walk && d < SCFG.hear * (sp > 5 ? 1.4 : 1)) return true;
  return q.spotted > 0 && d < SCFG.fight;
}
// does o notice q now? (instantaneous: callers keep a short memory)
export function detects(S, o, q, rangeK = 1) {
  if (!q.alive || !o.alive) return false;
  const dx = q.x - o.x, dz = q.z - o.z, d = Math.hypot(dx, dz);
  if (d < 1.2) return true;
  if (heard(S, q, d)) return true;
  const ang = Math.abs(wrapA(Math.atan2(-dx, -dz) - o.yaw));
  if (ang > SCFG.side) return false;
  const v = visibility(S, q); if (v <= 0.01) return false;
  const R = SCFG.range * rangeK * v * (ang > SCFG.fov ? 0.4 : 1);
  if (d > R) return false;
  return S.sees(o, q);
}
// a perception filter with memory for bots (def.bots.enemies): the enemies o has noticed in the last few seconds
export function noticed(S, o, list = S.enemies(o), rangeK = 1) {
  if (!o.alive) return [];
  const mem = ((S.det ||= [])[o.i] ||= {});
  const out = [];
  for (const q of list) {
    if (detects(S, o, q, rangeK)) mem[q.i] = S.t;   // the callers throttle (the bots perceive every 6 ticks)
    if (q.lastBy === o.i && S.t - q.lastHitT < 1) mem[q.i] = S.t;
    if (o.lastBy === q.i && S.t - o.lastHitT < 0.5) mem[q.i] = S.t;
    if (mem[q.i] != null && S.t - mem[q.i] < SCFG.memory) out.push(q);
  }
  return out;
}
// o has noticed p in the last `win` seconds (the takedown check: a guard that has seen you cannot be taken)
export const aware = (S, o, p, win = 1.2) => { const t = S.det?.[o.i]?.[p.i]; return t != null && S.t - t < win; };
