// Assalto Baso — the melee camera (client side only, no three.js): an over-the-shoulder third-person camera that
// stays out of the walls, the first-person option (T toggles, remembered), and the lock-on that eases the local
// view angles towards the locked foe (the angles then travel in the input record: net-safe, nothing in the sim).
// A mode plugs it with def.camera = meleeCamera; game.js calls it every frame with the camera state cs.
import { wrapA } from '../sim.js';

const KEY = 'baso_assalto_cam3';
export const CAM = { third: (() => { try { return localStorage.getItem(KEY) !== '0'; } catch { return true; } })(), dist: 3.1 };
export function toggleThird(on = !CAM.third) { CAM.third = on; try { localStorage.setItem(KEY, on ? '1' : '0'); } catch {} return on; }

export function meleeCamera(S, who, cs, game, dt) {
  const me = S.players[game.me];
  // lock-on: ease the local view towards the target (only for the local player, alive)
  if (who === me && me.alive && me.m?.lk >= 0 && !me.bot) {
    const q = S.players[me.m.lk];
    if (q?.alive) {
      const dx = q.x - me.x, dz = q.z - me.z, d = Math.hypot(dx, dz), ty = Math.atan2(-dx, -dz);
      const k = Math.min(1, dt * 9);
      game.yaw = wrapA(game.yaw + wrapA(ty - game.yaw) * k);
      const tp = Math.atan2(q.y + 1.2 - S.eye(me), Math.max(1, d)) - 0.12;
      game.pitch += (tp - game.pitch) * k * 0.6;
      cs.yaw = game.yaw; cs.pitch = game.pitch;
    }
  }
  if (!CAM.third || !who.alive || !cs.fp) return;
  // over the shoulder: behind and a little to the right, pulled in by the walls
  const yaw = cs.yaw, pitch = Math.max(-0.9, Math.min(0.75, cs.pitch));
  const c = Math.cos(pitch), fx = -Math.sin(yaw) * c, fy = Math.sin(pitch), fz = -Math.cos(yaw) * c, rx = Math.cos(yaw), rz = -Math.sin(yaw);
  const px = cs.x, py = cs.y + 0.12 - (who.cr || 0) * 0.2, pz = cs.z;
  const back = CAM.dist, sh = 0.62;
  let tx = px - fx * back + rx * sh, ty = py - fy * back + 0.38, tz = pz - fz * back + rz * sh;
  const ddx = tx - px, ddy = ty - py, ddz = tz - pz, L = Math.hypot(ddx, ddy, ddz);
  const hit = S.world.raycast(px, py, pz, ddx / L, ddy / L, ddz / L, L, 1, true);
  if (hit < L) { const k = Math.max(0.15, (hit - 0.25) / L); tx = px + ddx * k; ty = py + ddy * k; tz = pz + ddz * k; }
  const g = S.world.ground(tx, tz) + 0.3; if (ty < g) ty = g;
  cs.x = tx; cs.y = ty; cs.z = tz; cs.fp = false; cs.third = true;
}
