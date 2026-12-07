// Assalto Baso — the drone view plugin (three.js). attach(view, sim) returns { update, onEvent, dispose } and draws:
// the quadcopters (recon, FPV, armed, racer) with spinning rotors, team-coloured LEDs and a lean into the flight
// direction; the UAV's delta wing; the EMP pucks with a pulsing field the size of their radius; the Guerra di droni
// relays (mast, dish, beacon, smoke when hurt); the time-trial rings (done / next / ahead). Positions are eased
// so online guests (20 Hz snapshots) see smooth movement; the drone the local player pilots is not drawn (the
// camera sits in it). Crashes and shot-down drones scatter plastic bits and a puff, never anything gory.
import * as THREE from 'three';
import { TEAMS, FFA_COLORS } from '../meta.js';

const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const GEO = {};
const geo = (k, f) => GEO[k] || (GEO[k] = f());

function teamColor(S, e) {
  if (e.team < 0 && e.owner < 0) return '#ffd23f';
  return S.ffa ? FFA_COLORS[Math.max(0, e.owner) % FFA_COLORS.length] : TEAMS[e.team & 1].color;
}

function quad(kind, color) {
  const g = new THREE.Group();
  const dark = new THREE.MeshStandardMaterial({ color: kind === 'fpv' ? '#2a2c32' : '#22262e', roughness: 0.5, metalness: 0.4 });
  const led = new THREE.MeshBasicMaterial({ color, toneMapped: false });
  const big = kind === 'striker' ? 1.3 : kind === 'recon' ? 1.1 : 0.9;
  const body = new THREE.Mesh(geo('qb', () => new THREE.BoxGeometry(0.2, 0.07, 0.26)), dark); g.add(body);
  const arms = geo('qa', () => new THREE.BoxGeometry(0.62, 0.02, 0.035));
  for (const a of [Math.PI / 4, -Math.PI / 4]) { const m = new THREE.Mesh(arms, dark); m.rotation.y = a; g.add(m); }
  const rot = [];
  const disc = geo('qd', () => new THREE.CircleGeometry(0.15, 14).rotateX(-Math.PI / 2));
  const rotMat = new THREE.MeshBasicMaterial({ color: '#cfd8e6', transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false });
  for (const [x, z] of [[0.22, 0.22], [-0.22, 0.22], [0.22, -0.22], [-0.22, -0.22]]) {
    const m = new THREE.Mesh(geo('qm', () => new THREE.CylinderGeometry(0.03, 0.03, 0.05, 8)), dark); m.position.set(x, 0.03, z); g.add(m);
    const r = new THREE.Mesh(disc, rotMat); r.position.set(x, 0.065, z); g.add(r); rot.push(r);
  }
  const front = new THREE.Mesh(geo('ql', () => new THREE.SphereGeometry(0.035, 8, 6)), led); front.position.set(0, 0, -0.14); g.add(front);
  const back = new THREE.Mesh(geo('ql'), new THREE.MeshBasicMaterial({ color: '#ff3a3a', toneMapped: false })); back.position.set(0, 0, 0.14); back.scale.setScalar(0.7); g.add(back);
  if (kind === 'fpv' || kind === 'racer') {
    const pay = new THREE.Mesh(geo('qp', () => new THREE.CylinderGeometry(0.045, 0.045, 0.2, 10).rotateX(Math.PI / 2)), new THREE.MeshStandardMaterial({ color: kind === 'fpv' ? '#7a2a22' : '#2a5a6a', roughness: 0.6 }));
    pay.position.set(0, -0.07, 0); g.add(pay);
    const tip = new THREE.Mesh(geo('qt', () => new THREE.ConeGeometry(0.045, 0.08, 10).rotateX(-Math.PI / 2)), led); tip.position.set(0, -0.07, -0.14); g.add(tip);
  } else {
    const cam = new THREE.Mesh(geo('qc', () => new THREE.SphereGeometry(0.05, 10, 8)), new THREE.MeshStandardMaterial({ color: '#10141c', roughness: 0.2, metalness: 0.6 })); cam.position.set(0, -0.06, -0.1); g.add(cam);
    if (kind === 'striker') { const gun = new THREE.Mesh(geo('qg', () => new THREE.BoxGeometry(0.04, 0.04, 0.22)), dark); gun.position.set(0.06, -0.08, -0.14); g.add(gun); }
  }
  g.scale.setScalar(big);
  g.userData.rot = rot;
  return g;
}

function relayModel(color) {
  const g = new THREE.Group();
  const grey = new THREE.MeshStandardMaterial({ color: '#59616d', roughness: 0.6, metalness: 0.5 }), led = new THREE.MeshBasicMaterial({ color, toneMapped: false });
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 1.0, 0.5, 10), grey); base.position.y = 0.25; g.add(base);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.2, 2.1, 8), grey); mast.position.y = 1.5; g.add(mast);
  const dish = new THREE.Mesh(new THREE.SphereGeometry(0.55, 14, 8, 0, TAU, 0, Math.PI / 2.4), new THREE.MeshStandardMaterial({ color: '#d7dde6', roughness: 0.4, metalness: 0.3, side: THREE.DoubleSide }));
  dish.position.set(0, 2.5, 0); dish.rotation.x = -0.9; g.add(dish);
  const turret = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.22, 0.5), grey); turret.position.set(0, 2.2, 0); g.add(turret);
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), led); beacon.position.y = 2.75; g.add(beacon);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.05, 6, 24).rotateX(Math.PI / 2), led); ring.position.y = 0.52; g.add(ring);
  g.userData = { dish, beacon, ring };
  return g;
}

export function attach(view, S) {
  const scene = view.scene, group = new THREE.Group();
  scene.add(group);
  const items = new Map();       // id -> { g, kind, x, y, z, yaw, lean, ... }
  const fx = [];                 // transient rings and shards
  const C = new THREE.Color();
  // ───────── time-trial rings
  const ringMeshes = [];
  const crs = S.course;
  if (crs?.rings) {
    crs.rings.forEach((r, i) => {
      const m = new THREE.Mesh(new THREE.TorusGeometry(r.r, 0.11, 8, 36), new THREE.MeshBasicMaterial({ color: '#4ad8ff', transparent: true, opacity: 0.75, toneMapped: false, depthWrite: false }));
      m.position.set(r.x, r.y, r.z); m.rotation.set(r.pitch || 0, r.yaw, 0, 'YXZ'); group.add(m); ringMeshes.push(m);
      const a = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.7, 4).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.8, toneMapped: false }));
      a.position.set(0, 0, -0.1); m.add(a); a.visible = false; m.userData.arrow = a;
    });
  }
  const jamGeo = new THREE.RingGeometry(0.94, 1, 48).rotateX(-Math.PI / 2);
  const discGeo = new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2);
  function build(e) {
    const id = e.cfg.id, col = teamColor(S, e);
    let g;
    if (id === 'relay') g = relayModel(col);
    else if (id === 'uav') {
      g = new THREE.Group();
      const wing = new THREE.Mesh(new THREE.ConeGeometry(1.3, 2.6, 3).rotateX(-Math.PI / 2).scale(1, 0.12, 1), new THREE.MeshStandardMaterial({ color: '#8d96a4', roughness: 0.4, metalness: 0.5 }));
      g.add(wing);
      const l = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), new THREE.MeshBasicMaterial({ color: col, toneMapped: false })); l.position.y = 0.15; g.add(l);
      g.scale.setScalar(1.4);
    } else if (id === 'jammer') {
      g = new THREE.Group();
      const puck = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 0.16, 14), new THREE.MeshStandardMaterial({ color: '#30343c', roughness: 0.5, metalness: 0.5 })); g.add(puck);
      const top = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.22, 8), new THREE.MeshBasicMaterial({ color: col, toneMapped: false })); top.position.y = 0.14; g.add(top);
      const field = new THREE.Mesh(jamGeo, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.55, toneMapped: false, depthWrite: false })); field.position.y = 0.04; field.scale.set(e.R, 1, e.R); g.add(field);
      const fill = new THREE.Mesh(discGeo, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.07, toneMapped: false, depthWrite: false, side: THREE.DoubleSide })); fill.position.y = 0.03; fill.scale.set(e.R, 1, e.R); g.add(fill);
      g.userData = { field, fill, top };
    } else g = quad(id, col);
    group.add(g);
    return g;
  }
  const bits = (x, y, z, n, color, sp, life) => { C.set(color); view.parts.burst(x, y, z, n, C, sp, 0.07, life, -9); };
  function ringFx(x, y, z, r, color, T = 0.5) { fx.push({ x, y, z, r, T, t: 0, c: new THREE.Color(color), m: null }); }
  let tAcc = 0;
  return {
    update(v, dt) {
      tAcc += dt;
      const D = S.drones, mine = v.camState?.drone?.ent?.id ?? -1;
      if (D) {
        const seen = new Set();
        for (const e of D.list) {
          if (!e.alive) continue;
          seen.add(e.id);
          let it = items.get(e.id);
          if (!it) { it = { g: build(e), x: e.x, y: e.y, z: e.z, yaw: e.yaw, lean: 0, lx: e.x, lz: e.z, kind: e.cfg.id }; items.set(e.id, it); it.g.position.set(e.x, e.y, e.z); }
          const k = Math.min(1, dt * 16);
          if (Math.hypot(e.x - it.x, e.y - it.y, e.z - it.z) > 3) { it.x = e.x; it.y = e.y; it.z = e.z; } else { it.x += (e.x - it.x) * k; it.y += (e.y - it.y) * k; it.z += (e.z - it.z) * k; }
          const g = it.g;
          g.visible = e.id !== mine;
          g.position.set(it.x, it.y, it.z);
          const id = e.cfg.id;
          if (id === 'relay') {
            const U = g.userData;
            U.beacon.material.color.set(e.jt > 0.1 ? '#555a60' : teamColor(S, e)); U.beacon.scale.setScalar(1 + 0.25 * Math.sin(tAcc * 5 + e.id));
            if (e.tgt && e.jt < 0.1) U.dish.rotation.y += dt * 3; else U.dish.rotation.y += dt * 0.6;
            if (e.hp < e.maxHp * 0.5 && Math.random() < dt * 8) { C.set('#4a4a4a'); view.parts.emit(e.x + (Math.random() - 0.5) * 0.6, e.y + 2.2, e.z + (Math.random() - 0.5) * 0.6, 0, 1.6, 0, C, 0.5, 1.1, 0.5); }
            continue;
          }
          if (id === 'jammer') { const U = g.userData; U.field.material.opacity = 0.4 + 0.25 * Math.sin(tAcc * 6); U.fill.material.opacity = 0.05 + 0.03 * Math.sin(tAcc * 3); U.top.scale.y = 1 + 0.4 * Math.sin(tAcc * 9); g.rotation.y += dt; continue; }
          if (id === 'uav') { g.rotation.y = e.yaw; g.rotation.z = 0.25; continue; }
          // quad: yaw, lean into the flight, spin the rotors, tumble when the motors are off
          const fwd = (e.vx * -Math.sin(e.yaw) + e.vz * -Math.cos(e.yaw)), side = (e.vx * Math.cos(e.yaw) + e.vz * -Math.sin(e.yaw));
          it.yaw = e.yaw;
          g.rotation.set(clamp(-fwd * 0.04, -0.5, 0.5), e.yaw, clamp(-side * 0.04, -0.5, 0.5), 'YXZ');
          if (e.st === 1) { g.rotation.x += tAcc * 5; g.rotation.z += tAcc * 3; }
          const spin = e.st === 1 ? 6 : 70;
          for (const r of g.userData.rot) r.rotation.y += dt * spin;
          // a hurt drone smokes
          if (e.hp < e.maxHp * 0.4 && Math.random() < dt * 10) { C.set('#555'); view.parts.emit(e.x, e.y, e.z, 0, 0.8, 0, C, 0.3, 0.8, 0.2); }
        }
        for (const [id, it] of items) if (!seen.has(id)) { group.remove(it.g); items.delete(id); }
      }
      // time-trial rings
      if (crs?.rings) {
        ringMeshes.forEach((m, i) => {
          const d = i - crs.idx, mat = m.material, arrow = m.userData.arrow;
          if (d < 0) { mat.color.set('#4aff8a'); mat.opacity = 0.18; m.visible = true; arrow.visible = false; }
          else if (d === 0) { mat.color.set('#ffd23f'); mat.opacity = 0.95; m.scale.setScalar(1 + 0.04 * Math.sin(tAcc * 8)); arrow.visible = true; m.visible = true; }
          else if (d === 1) { mat.color.set('#4ad8ff'); mat.opacity = 0.7; m.scale.setScalar(1); arrow.visible = false; m.visible = true; }
          else { mat.color.set('#4ad8ff'); mat.opacity = 0.22; m.scale.setScalar(1); arrow.visible = false; m.visible = d < 5; }
        });
      }
      // transient rings (EMP launch)
      for (let k = fx.length - 1; k >= 0; k--) {
        const f = fx[k]; f.t += dt;
        if (!f.m) { f.m = new THREE.Mesh(jamGeo, new THREE.MeshBasicMaterial({ color: f.c, transparent: true, opacity: 0.8, toneMapped: false, depthWrite: false })); f.m.position.set(f.x, f.y, f.z); group.add(f.m); }
        const u = f.t / f.T;
        if (u >= 1) { group.remove(f.m); f.m.material.dispose(); fx.splice(k, 1); continue; }
        f.m.scale.set(f.r * u + 0.1, 1, f.r * u + 0.1); f.m.material.opacity = 0.8 * (1 - u);
      }
    },
    onEvent(v, e) {
      if (e.k === 'dshot') { v.tr.push({ x: e.x, y: e.y - 0.1, z: e.z, ex: e.ex, ey: e.ey, ez: e.ez, t: 0.07 }); return; }
      if (e.k !== 'drone') return;
      switch (e.what) {
        case 'launch': if (e.kind === 'jammer') ringFx(e.x, e.y, e.z, 16, '#ffd23f', 0.7); break;
        case 'crash': case 'down': case 'expire': bits(e.x, e.y, e.z, 12, '#8a909c', 3.5, 0.7); bits(e.x, e.y, e.z, 4, '#ff9a3a', 4, 0.35); break;
        case 'boom': bits(e.x, e.y, e.z, 10, '#ffb35a', 5, 0.5); break;
        case 'ping': ringFx(e.x, e.y, e.z, 30, '#5bf0ff', 0.6); break;
        case 'gate': break;
      }
    },
    dispose() { scene.remove(group); group.traverse((o) => { if (o.material) o.material.dispose?.(); }); for (const k in GEO) { GEO[k].dispose(); delete GEO[k]; } },
  };
}
