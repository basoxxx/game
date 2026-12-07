// Assalto Baso — the vehicles view plugin (three.js): draws S.ents for any mode that uses vehicles. A mode's own
// view plugin calls attach(view, S) and forwards update / onEvent / dispose (see modes/conquista-view.js).
//   Models: VEHICLE_MODELS[kind] = (ctx) => { root, wheels?: [FL, FR, RL, RR], turrets?: { [seat]: { yaw: Object3D, pitch: Object3D } },
//     body?: [materials to char when wrecked], paint?(hex) } with ctx = { THREE, cls (the vehicle class), team colour, tier, rbox }.
//     A kind without a model gets a plain box hull on four wheels.
//   Every frame: pose from the display state (eased online), pitch / roll, wheel spin, steer and suspension
//   travel, turrets, team paint; smoke under half health, fire under a quarter, a charred wreck after the blast
//   (debris and a fireball, no gore), dust behind fast wheels; rockets with an exhaust trail, mines, the
//   pickups of the map (slowly turning) and the respawn pads (a ring in the team colour).
import * as THREE from 'three';
import { Inst } from '../view.js';
import { rbox } from '../models.js';
import { TEAMS } from '../meta.js';
import { MODELS } from './models.js';
import './vehicles.css';

export const VEHICLE_MODELS = { ...MODELS };   // the Grillo and the Tasso (models.js); other packages register theirs
export function registerVehicleModel(kind, build) { VEHICLE_MODELS[kind] = build; }
const C = new THREE.Color(), C2 = new THREE.Color();
const SMOKE = new THREE.Color('#8d8d8a'), DARK = new THREE.Color('#2e2b29'), FIRE = new THREE.Color('#ffb347'), FIRE2 = new THREE.Color('#ff6a20'), DUST = new THREE.Color('#b59c78');
const teamHex = (t) => (t === 0 || t === 1 ? TEAMS[t].color : '#c9c4b6');

function fallback({ cls, color }) {
  const [hx, h, hz] = cls.size, root = new THREE.Group(), WH = cls.WHEELS || { base: hz * 1.4, track: hx * 1.6, r: 0.4 };
  const body = new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.2 });
  const hull = new THREE.Mesh(rbox(hx * 2, h * 0.55, hz * 2, 0.12), body); hull.position.y = WH.r + h * 0.3; root.add(hull);
  const wm = new THREE.MeshStandardMaterial({ color: '#222', roughness: 0.9 }), wg = new THREE.CylinderGeometry(WH.r, WH.r, 0.3, 14).rotateZ(Math.PI / 2);
  const wheels = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz]) => { const w = new THREE.Mesh(wg, wm); w.position.set(sx * WH.track / 2, WH.r, sz * WH.base / 2); root.add(w); return w; });
  return { root, wheels, body: [body], paint: (hex) => body.color.set(hex) };
}

export function attach(view, S) {
  const scene = view.scene, hi = view.tier === 'high', low = view.tier === 'low', group = new THREE.Group();
  scene.add(group);
  const models = new Map();       // entity id -> { m, kind, team, wreck }
  const tmp = [0, 0, 0, 0];
  // rockets, mines, pickups, pads
  const rocketI = new Inst(group, new THREE.CylinderGeometry(0.07, 0.09, 0.8, 8).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#6b7058', roughness: 0.5, metalness: 0.4 }), 16, { color: false });
  const flameI = new Inst(group, new THREE.SphereGeometry(0.16, 8, 6), new THREE.MeshBasicMaterial({ color: '#ffd080', transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), 16, { color: false, order: 7 });
  const mineI = new Inst(group, new THREE.CylinderGeometry(0.32, 0.36, 0.12, 14), new THREE.MeshStandardMaterial({ color: '#4c5240', roughness: 0.7, metalness: 0.3 }), 48);
  const ledI = new Inst(group, new THREE.SphereGeometry(0.05, 6, 4), new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }), 48);
  const pickG = new THREE.Group(); group.add(pickG);
  const picks = (S.ents?.pick || []).map((P) => {
    const g = new THREE.Group();
    const crate = new THREE.Mesh(rbox(1.1, 0.45, 0.6, 0.05), new THREE.MeshStandardMaterial({ color: P.kind === 'razzo' ? '#5d6b3a' : '#6a5a3a', roughness: 0.75 }));
    crate.position.y = 0.25; g.add(crate);
    const top = new THREE.Mesh(P.kind === 'razzo' ? new THREE.CylinderGeometry(0.09, 0.09, 1.0, 10).rotateZ(Math.PI / 2) : new THREE.CylinderGeometry(0.22, 0.24, 0.1, 12), new THREE.MeshStandardMaterial({ color: '#ffd25a', emissive: '#ffb020', emissiveIntensity: 0.6, roughness: 0.4 }));
    top.position.y = 0.62; g.add(top);
    g.position.set(P.x, P.y, P.z); pickG.add(g); return { g, top, P };
  });
  const pads = (S.ents?.pads || []).map((P) => {
    const m = new THREE.Mesh(new THREE.RingGeometry(2.3, 2.7, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: teamHex(P.team), transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, toneMapped: false }));
    m.position.set(P.x, S.world.ground(P.x, P.z) + 0.06, P.z); group.add(m); return m;
  });
  void pads;
  let fxT = 0;
  function model(e) {
    let M = models.get(e.id);
    if (M && M.kind === e.kind) return M;
    const cls = e.constructor, build = VEHICLE_MODELS[e.kind] || fallback;
    const m = build({ THREE, cls, color: teamHex(e.team), tier: view.tier, rbox });
    m.root.traverse((o) => { if (o.isMesh) { o.castShadow = hi; o.receiveShadow = false; } });
    group.add(m.root);
    M = { m, kind: e.kind, team: e.team, wreck: false, spin: 0, orig: (m.body || []).map((x) => x.color.clone()) };
    models.set(e.id, M);
    return M;
  }
  return {
    update(v, dt) {
      const E = S.ents; if (!E) return;
      const parts = v.parts, rate = low ? 0.35 : 1;
      fxT += dt;
      const tick = fxT >= 1 / 30; if (tick) fxT = 0;
      for (const e of E.list) {
        if (!e.seats) continue;
        const M = model(e), m = M.m, R = m.root;
        R.visible = !e.gone;
        if (e.gone) continue;
        const x = e.dx + e.err.x, y = e.dy + e.err.y, z = e.dz + e.err.z;
        R.position.set(x, y, z); R.rotation.set(e.pitch, e.dyaw, -e.roll, 'YXZ');
        // paint and wreck
        if (M.team !== e.team && m.paint) { m.paint(teamHex(e.team)); M.team = e.team; M.orig = (m.body || []).map((q) => q.color.clone()); }
        const wreck = !e.alive;
        if (wreck !== M.wreck) { M.wreck = wreck; (m.body || []).forEach((q, i) => { if (wreck) q.color.copy(DARK); else q.color.copy(M.orig[i]); }); }
        // wheels: spin, steer, travel
        if (m.wheels) {
          const r = e.constructor.WHEELS?.r || 0.4, vf = e.vf ?? (-Math.sin(e.yaw) * e.vx - Math.cos(e.yaw) * e.vz);
          M.spin -= (vf / r) * dt;
          if (S.mirror && e.contact) { e.contact(tmp); for (let i = 0; i < 4; i++) e.wh[i] = Math.max(-0.35, Math.min(0.35, tmp[i] - e.y)); }
          m.wheels.forEach((w, i) => {
            if (!w.userData.y0) w.userData.y0 = w.position.y;
            w.position.y = w.userData.y0 + Math.max(-0.3, Math.min(0.3, e.wh?.[i] || 0)) * 0.8;
            w.rotation.set(M.spin, i < 2 ? e.steer * (e.constructor.ENGINE?.steer || 0.5) : 0, 0, 'YXZ');
          });
        }
        // turrets
        if (m.turrets) for (const k in m.turrets) { const g = e.guns?.[k], T = m.turrets[k]; if (!g) continue; T.yaw.rotation.y = g.yaw - e.yaw; if (T.pitch) T.pitch.rotation.x = g.pitch; }
        if (!tick) continue;
        // smoke, fire, dust
        const top = y + e.h * 0.8, fx = -Math.sin(e.dyaw), fz = -Math.cos(e.dyaw), hz = e.constructor.size[2] * 0.55;
        const ex = x + fx * hz, ez = z + fz * hz;
        if (!e.alive) { if (Math.random() < 0.7 * rate) parts.emit(x + (Math.random() - 0.5), top, z + (Math.random() - 0.5), (Math.random() - 0.5) * 0.6, 2.2 + Math.random(), (Math.random() - 0.5) * 0.6, DARK, 1.1 + Math.random() * 0.8, 2.6, 0.4); }
        else if (e.burning) {
          if (Math.random() < 0.9 * rate) parts.emit(ex + (Math.random() - 0.5) * 0.6, top, ez + (Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.5, 1.6 + Math.random() * 1.2, (Math.random() - 0.5) * 0.5, Math.random() < 0.5 ? FIRE : FIRE2, 0.35 + Math.random() * 0.3, 0.5, 2);
          if (Math.random() < 0.7 * rate) parts.emit(ex, top + 0.3, ez, (Math.random() - 0.5) * 0.6, 2 + Math.random(), (Math.random() - 0.5) * 0.6, DARK, 0.9 + Math.random() * 0.6, 2.2, 0.5);
        } else if (e.smoking && Math.random() < 0.5 * rate) parts.emit(ex, top, ez, (Math.random() - 0.5) * 0.4, 1.4 + Math.random() * 0.6, (Math.random() - 0.5) * 0.4, SMOKE, 0.6 + Math.random() * 0.4, 1.8, 0.4);
        const sp = Math.hypot(e.vx, e.vz);
        if (sp > 6 && e.ground !== false && !low && Math.random() < Math.min(1, sp / 25)) {
          const bx = x - fx * e.constructor.size[2], bz = z - fz * e.constructor.size[2];
          C.copy(DUST); parts.emit(bx + (Math.random() - 0.5) * 1.5, y + 0.2, bz + (Math.random() - 0.5) * 1.5, -e.vx * 0.1, 0.6 + Math.random() * 0.5, -e.vz * 0.1, C, 0.7 + Math.random() * 0.5, 1.2, 0.2);
        }
      }
      for (const [id, M] of models) if (!E.get(id)) { group.remove(M.m.root); models.delete(id); }
      // rockets
      rocketI.begin(); flameI.begin();
      for (const r of E.rockets) {
        if (S.mirror) { r.x += r.vx * dt; r.y += r.vy * dt; r.z += r.vz * dt; }
        const sp = Math.hypot(r.vx, r.vy, r.vz) || 1, yw = Math.atan2(-r.vx, -r.vz), pt = Math.asin(Math.max(-1, Math.min(1, r.vy / sp)));
        rocketI.put(r.x, r.y, r.z, yw, 1, 1, 1, 1, 1, 1, pt);
        flameI.put(r.x - r.vx / sp * 0.5, r.y - r.vy / sp * 0.5, r.z - r.vz / sp * 0.5, 0, 1, 1, 1);
        if (tick) { C.set('#cfcac0'); parts.emit(r.x - r.vx / sp * 0.6, r.y, r.z - r.vz / sp * 0.6, (Math.random() - 0.5) * 0.3, 0.3, (Math.random() - 0.5) * 0.3, C, 0.45, 1.1, 0); }
      }
      rocketI.end(); flameI.end();
      // mines (a slow blink in the team colour once armed)
      mineI.begin(); ledI.begin();
      for (const mn of E.mines) {
        C.set(teamHex(mn.team));
        mineI.put(mn.x, mn.y + 0.06, mn.z, 0, 1, 1, 1, 0.8 + C.r * 0.2, 0.8 + C.g * 0.2, 0.8 + C.b * 0.2);
        const on = mn.arm <= 0 && Math.sin(v.t * 5 + mn.id) > 0.3; C2.copy(C).multiplyScalar(on ? 3 : 0.4);
        ledI.put(mn.x, mn.y + 0.14, mn.z, 0, 1, 1, 1, C2.r, C2.g, C2.b);
      }
      mineI.end(); ledI.end();
      for (const q of picks) { q.g.visible = !(q.P.t > 0); q.top.rotation.y += dt * 1.2; q.top.position.y = 0.62 + Math.sin(v.t * 2 + q.P.i) * 0.05; }
    },
    onEvent(v, e) {
      if (e.k !== 'ent') return;
      const P = v.parts;
      if (e.what === 'destroyed') {
        C.set('#ffb050'); P.burst(e.x, e.y + 1, e.z, 40, C, 9, 0.16, 0.8, -6);
        C.set('#3a3632'); P.burst(e.x, e.y + 1.2, e.z, 26, C, 4, 0.9, 2.4, 1);
        C.set('#6b675f'); P.burst(e.x, e.y + 0.8, e.z, 18, C, 7, 0.12, 1.4, -14);   // debris
      } else if (e.what === 'crash') { C.set('#ffe0a0'); P.burst(e.x, e.y, e.z, 10, C, 4, 0.05, 0.3, -9); C.set('#b9a888'); P.burst(e.x, e.y, e.z, 8, C, 2, 0.4, 0.9, 0); }
      else if (e.what === 'respawn') { C.set('#ffffff'); P.burst(e.x, e.y + 1, e.z, 24, C, 2.5, 0.12, 0.7, 2); v.rings.push({ x: e.x, y: e.y + 0.08, z: e.z, t: 0, T: 0.7, r: 3.5, c: new THREE.Color('#ffffff') }); }
      else if (e.what === 'launch') { C.set('#e8e2d6'); P.burst(e.x, e.y, e.z, 10, C, 1.5, 0.35, 0.8, 0); }
      else if (e.what === 'flip') { C.set('#b9a888'); P.burst(e.x, e.y, e.z, 14, C, 2.5, 0.5, 1, 0); }
    },
    dispose() { scene.remove(group); group.traverse((o) => { o.geometry?.dispose?.(); }); },
  };
}
