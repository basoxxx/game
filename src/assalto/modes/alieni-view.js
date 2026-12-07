// Assalto Baso — the Alieni view plugin (three.js). attach(view, sim) returns { update, onEvent, dispose }.
// Draws, from the sim state only: the aliens as instanced primitives (drones that hover and flap, shielded warriors with
// a translucent shield, snipers with a laser, the walker boss with a glowing core), the alien team of Umani contro alieni
// (cloak = see-through ghost, jetpack flames), bolts, gravity wells, pickups, the portals, the generator / cores / antennas,
// the girders of the ship. Defeated aliens dissolve into light (no blood, nothing left behind). Positions are eased so
// online guests (20 Hz snapshots) see smooth movement.
import * as THREE from 'three';
import { Inst } from '../view.js';
import { ATYPES, PICKS, GRAV_NADE } from './alieni-core.js';
import { WEAPONS } from '../meta.js';

const TAU = Math.PI * 2;
const hex = (h) => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; };
const COL = {
  sciame: { body: hex('#1f4e5e'), glow: hex('#5ff0ff') },
  guerriero: { body: hex('#3a2f66'), skin: hex('#7f74c8'), glow: hex('#ff7ad8') },
  cecchino: { body: hex('#2a2a44'), skin: hex('#a89ad8'), glow: hex('#ff5b8a') },
  camminatore: { body: hex('#272c48'), skin: hex('#5a5f86'), glow: hex('#ff9a4a') },
};
const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), V3 = new THREE.Vector3(), S3 = new THREE.Vector3(), D3 = new THREE.Vector3(), FWD = new THREE.Vector3(0, 0, -1), C = new THREE.Color();

export function attach(view, S) {
  const scene = view.scene, hi = view.tier === 'high', low = view.tier === 'low', group = new THREE.Group(), map = S.map, A = map.alieni;
  scene.add(group);
  // ───────── pools: unit primitives composed into figures
  const N = low ? 48 : 96;
  const std = new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0.25, emissive: '#10101c' });
  const glowMat = new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
  const P = {
    sph: new Inst(group, new THREE.SphereGeometry(1, 14, 10), std, N * 5, { shadow: hi }),
    cyl: new Inst(group, new THREE.CylinderGeometry(0.5, 0.5, 1, 10), std, N * 6, { shadow: hi }),
    box: new Inst(group, new THREE.BoxGeometry(1, 1, 1), std, N * 4, { shadow: hi }),
    glow: new Inst(group, new THREE.SphereGeometry(1, 10, 8), glowMat, N * 5, { order: 7 }),
    shield: new Inst(group, new THREE.SphereGeometry(1, 16, 12), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }), N, { order: 6 }),
    ghost: new Inst(group, new THREE.SphereGeometry(1, 12, 9), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), 24, { order: 6 }),
    gem: new Inst(group, new THREE.OctahedronGeometry(1, 0), new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }), 40),
    beam: new Inst(group, new THREE.CylinderGeometry(1, 1, 1, 14, 1, true).translate(0, 0.5, 0), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }), 40, { order: 6 }),
    ring: new Inst(group, new THREE.RingGeometry(0.9, 1, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }), 40, { order: 7 }),
    line: new Inst(group, new THREE.BoxGeometry(1, 1, 1).translate(0, 0, -0.5), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), 64, { order: 8 }),
  };
  const disp = new Map();        // id -> eased { x, y, z, yaw, ph, walk }
  const ghosts = [];             // dissolving figures
  const lines = [];              // short-lived beams (plasma / beam shots, sniper shots)
  const pdisp = new Map();       // alien players: eased fuel for the jetpack flame
  // ───────── static decor: portals, girders
  const decor = [];
  const portalM = new THREE.MeshBasicMaterial({ color: '#7dffd8', transparent: true, opacity: 0.1, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
  for (const po of A.portals) {
    const pil = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.3, 14, 18, 1, true).translate(0, 7, 0), portalM.clone()); pil.position.set(po.x, S.world.ground(po.x, po.z), po.z); group.add(pil);
    const base = new THREE.Mesh(new THREE.RingGeometry(1.2, 1.5, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#7dffd8', transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })); base.position.set(po.x, 0.06, po.z); group.add(base);
    decor.push({ pil, base, x: po.x, z: po.z, flash: 0 });
  }
  if (A.girders) {
    const gm = new THREE.MeshStandardMaterial({ color: '#46566e', roughness: 0.5, metalness: 0.7 });
    for (const x of A.girders) { const g = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.6, map.D - 1), gm); g.position.set(x + 0.4, 8.5, map.D / 2); group.add(g); }
    const ribs = new THREE.Mesh(new THREE.BoxGeometry(map.W - 1, 0.35, 0.5), gm); for (const z of [map.D * 0.25, map.D * 0.75]) { const r = ribs.clone(); r.position.set(map.W / 2, 8.8, z); group.add(r); }
  }
  const tex = {};
  const label = (text, color) => {
    const c = document.createElement('canvas'); c.width = 256; c.height = 64; const g = c.getContext('2d');
    g.fillStyle = color; g.font = 'bold 34px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 128, 34);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  };
  void tex; void label;

  // ───────── helpers
  const put = (pool, d, cy, sy, lx, ly, lz, sx, sh, sz, c, rx = 0, rz = 0, k = 1, yaw = 0) => {
    const x = d.x + (lx * cy + lz * sy) * d.sxz, z = d.z + (-lx * sy + lz * cy) * d.sxz, y = d.y + ly * d.sy;
    P[pool].put(x, y, z, d.yaw + yaw, sx * d.sxz, sh * d.sy, sz * d.sxz, c[0] * k, c[1] * k, c[2] * k, rx, rz);
  };
  const lineTo = (x0, y0, z0, x1, y1, z1, th, r, g, b) => {
    D3.set(x1 - x0, y1 - y0, z1 - z0); const L = D3.length(); if (L < 0.01) return; D3.divideScalar(L);
    Q.setFromUnitVectors(FWD, D3); M4.compose(V3.set(x0, y0, z0), Q, S3.set(th, th, L)); P.line.putM(M4, r, g, b);
  };
  const boost = (c, f) => [c[0] + f * 2.6, c[1] + f * 2.8, c[2] + f * 3];
  // ───────── drawing one alien (a: state, d: eased pose, f: dissolve 0..1)
  function drawAlien(a, d, f = 0) {
    const T = a.type, cy = Math.cos(d.yaw), sy = Math.sin(d.yaw), t = view.t, col = COL[T] || COL.sciame, dis = f > 0;
    const bump = dis ? (c) => boost(c, f) : (c) => c;
    d.sxz = dis ? 1 - f * 0.75 : 1; d.sy = dis ? 1 + f * 0.9 : 1;
    let rise = 1; if (a.ph === 'beam') rise = Math.min(1, a.t / (T === 'camminatore' ? 1.6 : 0.9));
    if (rise < 1) { d.sxz *= 0.3 + 0.7 * rise; d.sy *= rise; }
    const sw = Math.sin(d.ph) * 0.5 * d.walk, atk = d.atk;
    if (T === 'sciame') {
      const bob = Math.sin(t * 3 + a.id) * 0.08, y0 = 0.85 + bob + a.lift * 0.7, flap = Math.sin(t * 34 + a.id) * 0.5;
      put('sph', d, cy, sy, 0, y0, 0, 0.27, 0.21, 0.3, bump(col.body));
      put('glow', d, cy, sy, 0, y0 + 0.02, -0.24, 0.1, 0.07, 0.05, bump([col.glow[0] * 2.4, col.glow[1] * 2.4, col.glow[2] * 2.4]));
      for (const s of [-1, 1]) put('box', d, cy, sy, 0.3 * s, y0 + 0.04, 0.02, 0.4, 0.025, 0.2, bump(col.body), 0, s * flap, 1);
      put('glow', d, cy, sy, 0, y0 - 0.2, 0, 0.36 + atk * 0.2, 0.03, 0.36 + atk * 0.2, bump([col.glow[0] * 1.1, col.glow[1] * 1.1, col.glow[2] * 1.1]));
      return;
    }
    if (T === 'guerriero' || T === 'cecchino') {
      const sn = T === 'cecchino', k = sn ? 0.82 : 1, hip = 0.95;
      for (const s of [-1, 1]) put('cyl', d, cy, sy, 0.14 * s * k, hip * 0.5, 0, 0.17 * k, hip, 0.17 * k, bump(col.body), sw * s, 0);
      put('sph', d, cy, sy, 0, hip + 0.45, 0, 0.3 * k, 0.5, 0.22 * k, bump(col.body), -0.1, 0);
      put('sph', d, cy, sy, 0, hip + 1.0, -0.03, 0.15, 0.2, 0.15, bump(col.skin));
      put('glow', d, cy, sy, 0, hip + 0.98, -0.12, 0.11, 0.045, 0.04, bump([col.glow[0] * 1.8, col.glow[1] * 1.8, col.glow[2] * 1.8]));
      const charge = a.ph === 'charge' || a.ph === 'fire' || a.ph === 'aim' ? 0.5 + 0.5 * Math.sin(t * 30) : 0;
      if (!sn) {
        for (const s of [-1, 1]) put('cyl', d, cy, sy, 0.3 * s, hip + 0.55, -0.22, 0.1, 0.5, 0.1, bump(col.skin), Math.PI / 2 + 0.1, 0);
        put('glow', d, cy, sy, 0.3, hip + 0.55, -0.52, 0.1 + charge * 0.1, 0.1 + charge * 0.1, 0.1 + charge * 0.1, bump([col.glow[0] * (1.5 + charge), col.glow[1] * (1.5 + charge), col.glow[2] * (1.5 + charge)]));
        if (a.shMax && a.sh > 0 && !dis) { const q = a.sh / a.shMax; P.shield.put(d.x - sy * 0.25 * 0, d.y + 1.2, d.z - 0.0, 0, 0.95, 1.2, 0.95, (0.3 + 0.7 * q) * 0.5, (0.9 + 0.1 * q) * 1.0, (0.9) * 0.9, 0, 0); }
      } else {
        put('cyl', d, cy, sy, 0.2, hip + 0.55, -0.55, 0.05, 1.3, 0.05, bump([0.08, 0.08, 0.12]), Math.PI / 2, 0);
        put('glow', d, cy, sy, 0.2, hip + 0.55, -1.2, 0.05 + charge * 0.05, 0.05 + charge * 0.05, 0.05 + charge * 0.05, bump([col.glow[0] * (1.5 + charge * 2), col.glow[1] * (1.5 + charge * 2), col.glow[2] * (1.5 + charge * 2)]));
        put('cyl', d, cy, sy, -0.2, hip + 0.55, -0.15, 0.07, 0.4, 0.07, bump(col.skin), Math.PI / 2, 0);
      }
      return;
    }
    // the Camminatore: a dome on four jointed legs, a core on the back, a cannon in front
    const sc = 1, ph = d.ph, pulse = 0.6 + 0.4 * Math.sin(t * 4), cg = a.ph === 'stomp' || a.ph === 'volley' ? 0.5 + 0.5 * Math.sin(t * 26) : 0;
    put('sph', d, cy, sy, 0, 3.65, 0, 1.5 * sc, 1.15, 1.6 * sc, bump(col.body));
    put('sph', d, cy, sy, 0, 3.0, 0, 1.2, 0.5, 1.3, bump(col.skin));
    put('box', d, cy, sy, 0, 3.55, -1.5, 0.5, 0.5, 1.2, bump(col.skin));
    put('glow', d, cy, sy, 0, 3.55, -2.15, 0.28 + cg * 0.2, 0.28 + cg * 0.2, 0.28 + cg * 0.2, bump([col.glow[0] * (1.6 + cg * 2), col.glow[1] * (1.6 + cg * 2), col.glow[2] * (1.6 + cg * 2)]));
    put('glow', d, cy, sy, 0, 4.55, 0.55, 0.62 * (0.8 + pulse * 0.3), 0.5 * (0.8 + pulse * 0.3), 0.62 * (0.8 + pulse * 0.3), bump([0.5 * (1.5 + pulse), 2.4 * (0.8 + pulse * 0.3), 1.9 * (0.8 + pulse * 0.3)]));
    let i = 0;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const sw2 = Math.sin(ph * 0.9 + i * Math.PI / 2 + (sz > 0 ? 1.6 : 0)) * 0.35 * d.walk; i++;
      put('cyl', d, cy, sy, 1.55 * sx, 2.25, 1.4 * sz + sw2 * 0.6, 0.5, 2.6, 0.5, bump(col.skin), sz * 0.0 + sw2 * 0.6, sx * 0.35);
      put('cyl', d, cy, sy, 2.1 * sx, 0.9, 1.5 * sz + sw2, 0.38, 1.9, 0.38, bump(col.body), sw2 * 0.3, sx * -0.18);
    }
  }

  return {
    update(V, dt) {
      const al = S.al; if (!al) return;
      const t = V.t, ease = 1 - Math.exp(-dt * (S.mirror ? 14 : 30));
      for (const k in P) P[k].begin();
      // portals: a gentle pulse, flash on arrival
      for (const o of decor) { o.flash = Math.max(0, o.flash - dt * 2.2); const a0 = 0.08 + 0.05 * Math.sin(t * 2 + o.x) + o.flash * 0.5; o.pil.material.opacity = a0; o.base.scale.setScalar(1 + 0.08 * Math.sin(t * 3 + o.z) + o.flash * 0.6); o.base.material.opacity = 0.45 + o.flash * 0.5; }
      // aliens
      const seen = new Set();
      for (const a of al.A) {
        seen.add(a.id);
        let d = disp.get(a.id);
        if (!d) { d = { x: a.x, y: a.y, z: a.z, yaw: a.yaw, ph: Math.random() * TAU, walk: 0, atk: 0, sxz: 1, sy: 1 }; disp.set(a.id, d); }
        if (Math.hypot(d.x - a.x, d.z - a.z) > 4) { d.x = a.x; d.y = a.y; d.z = a.z; }
        const ox = d.x, oz = d.z;
        d.x += (a.x - d.x) * ease; d.y += (a.y - d.y) * ease; d.z += (a.z - d.z) * ease;
        d.yaw += (((a.yaw - d.yaw + Math.PI * 3) % TAU) - Math.PI) * ease;
        const sp = Math.hypot(d.x - ox, d.z - oz) / Math.max(1e-3, dt);
        d.walk += (Math.min(1, sp / 2.5) - d.walk) * Math.min(1, dt * 8);
        d.ph += dt * (2 + sp * (a.type === 'camminatore' ? 1.0 : 2.4));
        d.atk += ((a.atk > 0 || a.ph === 'stomp' ? 1 : 0) - d.atk) * Math.min(1, dt * 12);
        drawAlien(a, d, 0);
        // the sniper's laser
        if (a.type === 'cecchino' && a.ph === 'aim') {
          const k = Math.min(1, a.t / 1.2), cy = Math.cos(d.yaw), sy = Math.sin(d.yaw);
          const mx = d.x + (0.2 * cy + -1.2 * sy), mz = d.z + (-0.2 * sy + -1.2 * cy), my = d.y + 1.5, dx = a.ax - mx, dy = a.ay - my, dz = a.az - mz, L = Math.hypot(dx, dy, dz) || 1;
          lineTo(mx, my, mz, mx + dx / L * 60, my + dy / L * 60, mz + dz / L * 60, 0.012 + 0.03 * k, 1.5 * (0.5 + k), 0.2, 0.5 * (0.5 + k));
        }
        if (a.type === 'camminatore' && Math.random() < dt * 4) { C.set('#7dffd8'); V.parts.emit(d.x + (Math.random() - 0.5) * 0.8, d.y + 4.8, d.z + (Math.random() - 0.5) * 0.8, 0, 1.2, 0, C, 0.07, 0.8, 0); }
      }
      for (const id of disp.keys()) if (!seen.has(id)) disp.delete(id);
      // dissolving figures
      for (let k = ghosts.length - 1; k >= 0; k--) {
        const g = ghosts[k]; g.t += dt;
        const f = g.t / 0.8; if (f >= 1) { ghosts.splice(k, 1); continue; }
        if (Math.random() < dt * 40) { C.set(Math.random() < 0.5 ? '#7dffd8' : '#ffffff'); V.parts.emit(g.d.x + (Math.random() - 0.5) * 0.7 * g.s, g.d.y + g.a.h * (1 - f) * Math.random(), g.d.z + (Math.random() - 0.5) * 0.7 * g.s, 0, 1.4 + Math.random(), 0, C, 0.1, 0.9, 0.5); }
        drawAlien(g.a, g.d, f);
        const bw = g.a.type === 'camminatore' ? 5 : 1.2;
        P.beam.put(g.d.x, g.d.y, g.d.z, 0, 0.35 * bw * (1 - f), 7 * (0.3 + f), 0.35 * bw * (1 - f), 0.4 * (1 - f), 1.3 * (1 - f), 1.1 * (1 - f));
      }
      // the alien team of the PvP mode (the base figure is skipped by rules.noFigure)
      if (al.kind === 'pvp') {
        const me = S.players[V.me];
        S.players.forEach((p, i) => {
          if (p.team !== 1) return;
          if (!p.alive) return;
          if (i === V.me && V.fp) return;
          const dd = Math.hypot(p.x - V.camState.x, p.z - V.camState.z);
          const friend = me && me.team === p.team;
          let vis = 1;
          if (p.cloakOn) vis = friend ? 0.4 : (dd < 4 || p.spotted > 0.6 ? 0.2 : 0);
          let d = pdisp.get(i); if (!d) { d = { fuel: p.fuel ?? 100, ph: 0, walk: 0 }; pdisp.set(i, d); }
          const sp = Math.hypot(p.vx, p.vz); d.walk += ((p.ground ? Math.min(1, sp / 4.5) : 0.3) - d.walk) * Math.min(1, dt * 10); d.ph += sp * dt * 2.1;
          const jet = !p.ground && ((p.jetting) || (p.fuel ?? 100) < d.fuel - 0.4); d.fuel = p.fuel ?? 100;
          const col = V.colors[i] ? [V.colors[i].r, V.colors[i].g, V.colors[i].b] : [0.3, 0.6, 1];
          const cy = Math.cos(p.yaw), sy = Math.sin(p.yaw);
          if (vis > 0) {
            if (vis >= 0.99) {
              const pose = { x: p.x, y: p.y, z: p.z, yaw: p.yaw, ph: d.ph, walk: d.walk, atk: 0, sxz: 1, sy: 1 };
              const body = COL.guerriero.body, skin = COL.guerriero.skin, hip = 0.92 - 0.3 * p.cr, sw = Math.sin(d.ph) * 0.6 * d.walk;
              for (const s of [-1, 1]) put('cyl', pose, cy, sy, 0.14 * s, hip * 0.5, 0, 0.17, hip, 0.17, body, sw * s, 0);
              put('sph', pose, cy, sy, 0, hip + 0.45, 0, 0.3, 0.5, 0.22, body, -0.1, 0);
              put('sph', pose, cy, sy, 0, hip + 0.98, -0.03, 0.15, 0.2, 0.15, skin, p.pitch * 0.5);
              put('glow', pose, cy, sy, 0, hip + 0.96, -0.12, 0.11, 0.045, 0.04, [3, 1, 2.5]);
              put('cyl', pose, cy, sy, 0.22, hip + 0.55, -0.35, 0.09, 0.7, 0.09, skin, Math.PI / 2 - p.pitch, 0);
              put('glow', pose, cy, sy, 0.22, hip + 0.55, -0.72, 0.09, 0.09, 0.09, [col[0] * 2 + 1, col[1] * 2 + 1.4, col[2] * 2 + 1.4]);
              put('box', pose, cy, sy, 0, hip + 0.55, 0.28, 0.32, 0.5, 0.18, [0.18, 0.18, 0.28]);
              put('glow', pose, cy, sy, 0, hip + 0.25, 0.4, 0.07, 0.04, 0.07, [col[0] * 2.4, col[1] * 2.4 + 0.6, col[2] * 2.4 + 0.6]);
            } else {
              const sc = vis * 0.35 + 0.65;
              P.ghost.put(p.x, p.y + 0.55, p.z, 0, 0.32 * sc, 0.55, 0.32 * sc, 0.5 + vis, 1.2, 1.3);
              P.ghost.put(p.x, p.y + 1.4, p.z, 0, 0.3, 0.38, 0.3, 0.5 + vis, 1.2, 1.3);
            }
          }
          if (jet) {
            C.set('#9fe8ff'); if (vis > 0.1 || friend) V.parts.emit(p.x - sy * -0.0 + (Math.random() - 0.5) * 0.2, p.y + 0.9, p.z + (Math.random() - 0.5) * 0.2, (Math.random() - 0.5) * 0.6, -3 - Math.random() * 2, (Math.random() - 0.5) * 0.6, C, 0.1, 0.45, 0);
            if (vis > 0.1) P.glow.put(p.x, p.y + 0.85, p.z, 0, 0.13, 0.3 + Math.random() * 0.15, 0.13, 0.6, 1.8, 2.6);
          }
        });
      }
      // bolts
      for (const b of al.B) {
        const s = b.big ? 0.32 : 0.12, c = b.big ? [3, 1.4, 0.4] : [3, 0.8, 2.4];
        P.glow.put(b.x, b.y, b.z, 0, s, s, s, c[0], c[1], c[2]);
        if (!low || Math.random() < 0.3) { C.set(b.big ? '#ffb060' : '#ff7ad8'); V.parts.emit(b.x, b.y, b.z, (Math.random() - 0.5) * 0.4, (Math.random() - 0.5) * 0.4, (Math.random() - 0.5) * 0.4, C, b.big ? 0.14 : 0.06, 0.35, 0); }
      }
      // gravity wells: a dark heart, converging rings, inward sparks
      for (const w of al.W) {
        const k = Math.min(1, w.t / 0.4), fade = Math.min(1, (w.life - w.t) / 0.6), r = w.r;
        P.sph.put(w.x, w.y, w.z, 0, 0.5 * k * fade, 0.5 * k * fade, 0.5 * k * fade, 0.02, 0.0, 0.05);
        P.glow.put(w.x, w.y, w.z, 0, 0.75 * k * fade, 0.75 * k * fade, 0.75 * k * fade, 0.9, 0.4, 2.4);
        for (let i = 0; i < 3; i++) { const ph = ((t * 0.9 + i / 3) % 1), rr = r * (1 - ph) * 0.95; P.ring.put(w.x, w.y - 0.2, w.z, t * 2 + i, rr, 1, rr, (0.5 + 1.2 * ph) * fade * 0.8, 0.3 * fade, 1.6 * fade * ph, 0.25 * Math.sin(t + i), 0.25 * Math.cos(t * 1.3 + i)); }
        if (Math.random() < dt * (low ? 30 : 80)) { const a2 = Math.random() * TAU, rr = r * (0.5 + Math.random() * 0.5); C.set('#b08aff'); V.parts.emit(w.x + Math.cos(a2) * rr, w.y + (Math.random() - 0.3) * 1.5, w.z + Math.sin(a2) * rr, -Math.cos(a2) * rr * 1.6, 0.5, -Math.sin(a2) * rr * 1.6, C, 0.08, 0.7, 0); }
      }
      // pickups: spinning gems with a thin column of light
      for (const q of al.P) {
        if (!q.on) continue;
        const c = PICKS[q.k] ? hex(PICKS[q.k].color) : [1, 1, 1], bob = Math.sin(t * 2.4 + q.x) * 0.1;
        P.gem.put(q.x, q.y + 0.9 + bob, q.z, t * 1.6, 0.26, 0.36, 0.26, c[0] * 2.2, c[1] * 2.2, c[2] * 2.2, 0.3 * Math.sin(t), 0);
        P.beam.put(q.x, q.y, q.z, 0, 0.4, 3.2, 0.4, c[0] * 0.8, c[1] * 0.8, c[2] * 0.8);
        P.ring.put(q.x, q.y + 0.05, q.z, 0, 0.7 + 0.08 * Math.sin(t * 3 + q.z), 1, 0.7 + 0.08 * Math.sin(t * 3 + q.z), c[0], c[1], c[2]);
      }
      // objectives
      for (const o of al.obj) {
        if (o.kind === 'gen') {
          const f = Math.max(0, o.hp / o.max), pul = 0.75 + 0.25 * Math.sin(t * 3);
          P.cyl.put(o.x, o.y + 1.2, o.z, 0, 1.5, 2.4, 1.5, 0.12, 0.16, 0.2);
          P.glow.put(o.x, o.y + 1.5, o.z, 0, 0.7 * pul, 1.1 * pul, 0.7 * pul, 0.4 + (1 - f) * 2.2, 2.4 * f + 0.3, 2 * f + 0.2);
          P.ring.put(o.x, o.y + 0.1, o.z, 0, 2.2, 1, 2.2, 0.3 + (1 - f) * 2, 1.6 * f, 1.4 * f);
          P.beam.put(o.x, o.y, o.z, 0, 0.9, 10 * (0.4 + 0.6 * f), 0.9, 0.3, 1.2 * f, 1 * f);
        } else if (o.kind === 'core' && o.hp > 0) {
          const f = o.hp / o.max;
          P.gem.put(o.x, o.y + 0.9 + Math.sin(t * 1.7 + o.x) * 0.12, o.z, t * 0.9, 0.62, 0.8, 0.62, 2.8, 0.6 + 1.2 * f, 2.6, 0.2, 0);
          P.ring.put(o.x, o.y + 0.05, o.z, 0, 1.8, 1, 1.8, 2, 0.5, 1.8);
          P.beam.put(o.x, o.y, o.z, 0, 0.5, 5, 0.5, 1.2, 0.3, 1.0);
        } else if (o.kind === 'ant') {
          const g = o.done ? [0.4, 2, 0.5] : [2, 1.6, 0.4], r = o.r || 4.5;
          P.box.put(o.x, o.y + 3, o.z, 0, 0.25, 6, 0.25, 0.2, 0.22, 0.28);
          P.glow.put(o.x, o.y + 6.1, o.z, 0, 0.35, 0.35, 0.35, g[0] * 1.5, g[1] * 1.5, g[2] * 1.5);
          P.ring.put(o.x, o.y + 0.08, o.z, 0, r, 1, r, g[0] * 0.5, g[1] * 0.5, g[2] * 0.5);
          if (o.prog > 0 && !o.done) P.ring.put(o.x, o.y + 0.1, o.z, 0, r * o.prog, 1, r * o.prog, 0.8, 2, 1);
          P.beam.put(o.x, o.y, o.z, 0, 0.3, 6 + 5 * o.prog, 0.3, g[0] * 0.6, g[1] * 0.6, g[2] * 0.6);
        }
      }
      // short beams (energy shots)
      for (let k = lines.length - 1; k >= 0; k--) {
        const l = lines[k]; l.t -= dt; if (l.t <= 0) { lines.splice(k, 1); continue; }
        const f = l.t / l.T; lineTo(l.x, l.y, l.z, l.ex, l.ey, l.ez, l.th * (0.4 + f), l.c[0] * f * 2, l.c[1] * f * 2, l.c[2] * f * 2);
      }
      for (const k in P) P[k].end();
    },
    onEvent(V, e) {
      if (e.k === 'shot') {
        const W = WEAPONS[e.w]; if (!W?.energy) return;
        const c = hex(W.tint), mine = e.p === V.me && V.fp;
        let sx = e.x, sy = e.y - 0.12, sz = e.z;
        if (mine) { const yw = V.camState.yaw; sx += Math.cos(yw) * 0.18 - Math.sin(yw) * 0.4; sz += -Math.sin(yw) * 0.18 - Math.cos(yw) * 0.4; sy -= 0.06; }
        lines.push({ x: sx, y: sy, z: sz, ex: e.ex, ey: e.ey, ez: e.ez, t: e.w === 'raggio' ? 0.05 : 0.09, T: e.w === 'raggio' ? 0.05 : 0.09, th: e.w === 'raggio' ? 0.035 : 0.05, c });
        if (e.w === 'plasma') { C.set(W.tint); V.parts.burst(e.ex, e.ey, e.ez, 3, C, 2, 0.06, 0.3, -4); }
        return;
      }
      if (e.k === 'kill') {
        const q = S.players[e.v];
        if (S.al?.kind === 'pvp' && q?.team === 1) { C.set('#7dffd8'); V.parts.burst(e.x, e.y + 1, e.z, 28, C, 2.4, 0.1, 0.9, 2); lines.push({ x: e.x, y: e.y, z: e.z, ex: e.x, ey: e.y + 8, ez: e.z, t: 0.5, T: 0.5, th: 0.5, c: [0.4, 1, 0.9] }); }
        return;
      }
      if (e.k === 'boom' && e.w === 'alieno') { C.set('#ff9a4a'); V.parts.burst(e.x, e.y, e.z, 20, C, 5, 0.12, 0.5, -3); return; }
      if (e.k !== 'al') return;
      switch (e.t) {
        case 'rise': {
          C.set('#7dffd8'); V.parts.burst(e.x, e.y + 0.2, e.z, 16, C, 2.4, 0.09, 0.8, 1);
          const o = decor.find((d) => Math.hypot(d.x - e.x, d.z - e.z) < 3); if (o) o.flash = 1;
          V.rings.push({ x: e.x, y: e.y + 0.06, z: e.z, t: 0, T: 0.6, r: 1.8, c: new THREE.Color('#7dffd8') });
          break;
        }
        case 'die': {
          const type = ['sciame', 'guerriero', 'cecchino', 'camminatore'][e.ty] || 'sciame', d0 = disp.get(e.id) || { x: e.x, y: e.y, z: e.z, yaw: e.yaw, ph: 0, walk: 0, atk: 0 };
          disp.delete(e.id);
          ghosts.push({ t: 0, s: type === 'camminatore' ? 4 : 1, d: { ...d0, sxz: 1, sy: 1 }, a: { id: e.id, type, h: e.h || 1.8, w: 0.3, ph: 'chase', atk: 0, t: 0, lift: 0, sh: 0, shMax: 0 } });
          C.set('#7dffd8'); V.parts.burst(d0.x, d0.y + (e.h || 1.8) * 0.5, d0.z, type === 'camminatore' ? 70 : 26, C, 2.6, 0.12, 1.0, 1.5);
          C.set('#ffffff'); V.parts.burst(d0.x, d0.y + (e.h || 1.8) * 0.6, d0.z, 10, C, 3.2, 0.07, 0.6, 0);
          V.rings.push({ x: d0.x, y: d0.y + 0.06, z: d0.z, t: 0, T: 0.7, r: type === 'camminatore' ? 7 : 1.7, c: new THREE.Color('#9dffd8') });
          if (type === 'camminatore') V.shake = Math.max(V.shake, 0.8);
          break;
        }
        case 'blink': {
          C.set('#ff7ad8'); V.parts.burst(e.x, e.y + 1, e.z, 16, C, 3, 0.08, 0.5, 0); V.parts.burst(e.x1, e.y1 + 1, e.z1, 16, C, 3, 0.08, 0.5, 0);
          lines.push({ x: e.x, y: e.y, z: e.z, ex: e.x, ey: e.y + 6, ez: e.z, t: 0.35, T: 0.35, th: 0.5, c: [2, 0.5, 1.6] }, { x: e.x1, y: e.y1, z: e.z1, ex: e.x1, ey: e.y1 + 6, ez: e.z1, t: 0.35, T: 0.35, th: 0.5, c: [2, 0.5, 1.6] });
          break;
        }
        case 'snipe': lines.push({ x: e.x, y: e.y, z: e.z, ex: e.ex, ey: e.ey, ez: e.ez, t: 0.2, T: 0.2, th: 0.07, c: [2.4, 0.5, 1.2] }); C.set('#ff7ad8'); V.parts.burst(e.ex, e.ey, e.ez, 8, C, 3, 0.07, 0.4, -4); break;
        case 'bimp': C.set('#ff7ad8'); V.parts.burst(e.x, e.y, e.z, 5, C, 2.5, 0.06, 0.3, -3); break;
        case 'stomp': {
          V.rings.push({ x: e.x, y: e.y + 0.06, z: e.z, t: 0, T: 0.7, r: 7, c: new THREE.Color('#ff9a4a') });
          C.set('#6a5a70'); V.parts.burst(e.x, e.y + 0.2, e.z, 44, C, 6, 0.18, 0.9, -8);
          const dd = Math.hypot(e.x - V.camState.x, e.z - V.camState.z); V.shake = Math.max(V.shake, Math.max(0, 1 - dd / 16));
          break;
        }
        case 'shield': C.set('#7dffd8'); V.parts.burst(e.x, e.y + 0.4, e.z, e.up ? 8 : 18, C, 2.5, 0.08, 0.5, 0); break;
        case 'well': V.rings.push({ x: e.x, y: e.y, z: e.z, t: 0, T: 0.5, r: GRAV_NADE.radius, c: new THREE.Color('#b08aff') }); break;
        case 'wellend': { C.set('#b08aff'); V.parts.burst(e.x, e.y, e.z, 40, C, 7, 0.12, 0.7, -2); V.rings.push({ x: e.x, y: e.y, z: e.z, t: 0, T: 0.4, r: GRAV_NADE.radius * 0.8, c: new THREE.Color('#ffffff') }); const dd = Math.hypot(e.x - V.camState.x, e.z - V.camState.z); V.shake = Math.max(V.shake, Math.max(0, 0.6 - dd / 20)); break; }
        case 'pick': { const c = PICKS[e.what]?.color || '#ffffff'; C.set(c); V.parts.burst(e.x, e.y + 0.9, e.z, 18, C, 2.4, 0.08, 0.7, 1); break; }
        case 'obj': { C.set(e.kind === 'core' ? '#ff7ad8' : e.kind === 'ant' ? '#7dff8a' : '#ff5b5b'); V.parts.burst(e.x, e.y + 1, e.z, 50, C, 5, 0.14, 1.1, -1); V.rings.push({ x: e.x, y: e.y + 0.1, z: e.z, t: 0, T: 0.7, r: 5, c: new THREE.Color(C) }); break; }
        case 'cloak': { const q = S.players[e.p]; if (q) { C.set('#9fe8ff'); V.parts.burst(q.x, q.y + 1, q.z, 14, C, 2, 0.06, 0.6, 0); } break; }
        case 'back': { const q = S.players[e.p]; if (q) { C.set('#7dffd8'); V.parts.burst(q.x, q.y + 1, q.z, 18, C, 2, 0.07, 0.7, 1); } break; }
        case 'wave': { for (const o of decor) o.flash = 1; break; }
      }
    },
    dispose() { scene.remove(group); },
  };
}
export { ATYPES };
