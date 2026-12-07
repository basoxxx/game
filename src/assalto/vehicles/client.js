// Assalto Baso — the local player's side of riding a vehicle (called by game.js; reads the sim, never writes it):
//   rideInput(game, rec, dt)   per frame before the sim step: C (crouch / pad B / touch crouch) toggles the camera
//                              (chase <-> first person), the driver's free look swings back behind the vehicle when
//                              left alone, a seat with a weapon in the chase camera aims where the crosshair points
//                              (the ray from the camera is converged on the muzzle / the eye), the engine sound
//   rideCamera(game, dt)       the camera of the seat: e.camera(...) pulled in front of walls and above the terrain
//   rideStop(game)             leaving / end of the match: engine sound off
import { dirOf, wrapA } from '../sim.js';
import { engineStart, engineSet, engineStop } from '../../ui/audio.js';

const D = {};
function stopEngine(st) { if (st?.eng) { st.eng = false; try { engineStop(); } catch {} } }
export function rideStop(game) { stopEngine(game.vride); }

export function rideInput(game, rec, dt) {
  const S = game.sim, p = S.players[game.me], e = S.ents?.vehicleOf(p);
  const st = game.vride ||= { mode: 'third', crouch: false, idle: 0, eng: false, key: '', dist: 0 };
  if (!e || !p.alive) { stopEngine(st); return; }
  const k = p.ride.k, s = e.seat(k), key = `${e.id}:${k}`;
  if (st.key !== key) { st.key = key; st.mode = s.camera === 'first' ? 'first' : 'third'; st.idle = 0; }
  // the crouch button switches the camera (crouching means nothing on a seat)
  if (rec.crouch && !st.crouch) st.mode = st.mode === 'third' ? 'first' : 'third';
  st.crouch = rec.crouch; rec.crouch = false;
  // the driver's chase camera comes back behind the vehicle when the view is left alone
  const look = game.input?.look || { dyaw: 0, dpitch: 0 };
  if (look.dyaw || look.dpitch) st.idle = 0; else st.idle += dt;
  if (s.role === 'drive' && st.idle > 0.8 && e.speed > 3 && st.mode === 'third') {
    const back = e.vf < -1, f = Math.min(1, dt * 2.2);
    const ty = back ? e.dyaw + Math.PI : e.dyaw;
    game.yaw = wrapA(game.yaw + wrapA(ty - game.yaw) * f); game.pitch += (-0.14 - game.pitch) * f;
  }
  rec.yaw = game.yaw; rec.pitch = game.pitch;
  // chase camera with a weapon: converge the aim on what is under the crosshair
  const cam = game.vcam;
  if (cam && !cam.first && (s.role === 'gun' || s.shoot)) {
    dirOf(game.yaw, game.pitch, D);
    let t = S.world.raycast(cam.x, cam.y, cam.z, D.x, D.y, D.z, 350, 3, true);
    if (t === Infinity) t = 350;
    for (const H of S.hittables) { const r = H.ray(cam.x, cam.y, cam.z, D.x, D.y, D.z, t, p); if (r && r.t < t) t = r.t; }
    t = Math.max(t, 10);
    const tx = cam.x + D.x * t, ty = cam.y + D.y * t, tz = cam.z + D.z * t;
    const o = s.weapon ? e.mountPos(k) : e.seatPos(k);
    rec.yaw = Math.atan2(-(tx - o.x), -(tz - o.z)); rec.pitch = Math.atan2(ty - o.y, Math.hypot(tx - o.x, tz - o.z));
  }
  // engine
  if (s.role === 'drive' && game.o.sound !== false && !game.paused && !game.over) {
    if (!st.eng) { st.eng = true; try { engineStart('rally'); } catch {} }
    try { engineSet(Math.min(1, e.speed / (e.constructor.VMAX || 20)), { throttle: Math.abs(e.throttle), view: st.mode === 'first' ? 'cockpit' : 'chase', surface: 'gravel' }); } catch {}
  } else stopEngine(st);
}

export function rideCamera(game, dt) {
  const S = game.sim, p = S.players[game.me], e = S.ents?.vehicleOf(p);
  if (!e) return null;
  const st = game.vride ||= { mode: 'third', crouch: false, idle: 0, eng: false, key: '', dist: 0 };
  const k = p.ride.k, cam = e.camera(k, game.yaw, game.pitch, st.mode, st.cam ||= {});
  if (!cam.first) {
    // pull in front of walls / the hillside, ease back out
    const W = S.world, dx = cam.x - cam.px, dy = cam.y - cam.py, dz = cam.z - cam.pz, L = Math.hypot(dx, dy, dz) || 1;
    let t = W.raycast(cam.px, cam.py, cam.pz, dx / L, dy / L, dz / L, L, 3, true);
    const near = e.constructor.CAM?.near ?? 2;
    let want = t < L ? Math.max(near, t - 0.35) : L;
    st.dist = want < st.dist || !st.dist ? want : st.dist + (want - st.dist) * Math.min(1, dt * 3);
    const f = st.dist / L;
    cam.x = cam.px + dx * f; cam.y = cam.py + dy * f; cam.z = cam.pz + dz * f;
    cam.y = Math.max(cam.y, W.ground(cam.x, cam.z) + 0.4);
  }
  game.vcam = cam;
  return cam;
}
