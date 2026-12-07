// Assalto Baso — the Zombi view plugin (three.js). attach(view, sim) returns { update, onEvent, dispose } and
// draws: the horde as instanced figures (one InstancedMesh per body part, colour per type, glowing eyes,
// shambling gait, arms forward, the boss with a top hat), rising from the ground and crumbling to dust when
// tagged out (no blood), esplosivo bellies that pulse; the fair's props: perk machines with neon tops, chalk
// outlines with the wall weapons, the mystery crate (spinning weapons while it rolls). Positions are eased so
// online guests (20 Hz snapshots) see smooth movement.
import * as THREE from 'three';
import { Inst } from '../view.js';
import { zombieParts, weaponModel, rbox } from '../models.js';
import { ZT, PERKS } from './zombi.js';
import { WEAPONS } from '../meta.js';

const COL = { normale: '#8fa88a', corridore: '#b4a27e', corazzato: '#a3a8ae', esplosivo: '#c9b25a', boss: '#7a62a0' };
const SKIN = { normale: '#a8bf98', corridore: '#c7b89a', corazzato: '#9a9890', esplosivo: '#d8c47a', boss: '#a48fc8' };
const TAU = Math.PI * 2;

function label(text, color) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 128; const g = c.getContext('2d');
  g.fillStyle = 'rgba(10,8,20,0.55)'; g.fillRect(0, 0, 512, 128);
  g.strokeStyle = color; g.lineWidth = 8; g.strokeRect(6, 6, 500, 116);
  g.fillStyle = color; g.font = 'bold 58px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 256, 68);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function chalk(w, h) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 128; const g = c.getContext('2d');
  g.strokeStyle = 'rgba(240,240,230,0.85)'; g.lineWidth = 6; g.setLineDash([14, 8]);
  g.strokeRect(10, 10, 236, 108);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; void w; void h; return t;
}

// a weapon model without the first-person hands (gloves and sleeves are told apart by their colours)
function bare(id, skin) {
  const g = weaponModel(id, skin, '#010203'), drop = [];
  g.traverse((o) => { if (o.isMesh && o.material?.color && ['010203', '2f343e'].includes(o.material.color.getHexString())) drop.push(o); });
  for (const o of drop) o.parent.remove(o);
  return g;
}

export function attach(view, S) {
  const scene = view.scene, Z = S.map.zombi, hi = view.tier === 'high', group = new THREE.Group();
  scene.add(group);
  // ───────── the horde
  const P = zombieParts(), N = 72;
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.02, emissive: '#1e221b' });
  const F = {
    torso: new Inst(group, P.torso, mat, N, { shadow: hi }), head: new Inst(group, P.head, mat, N, { shadow: hi }),
    arm: new Inst(group, P.arm, mat, N * 2, { shadow: hi }), leg: new Inst(group, P.leg, mat, N * 2, { shadow: hi }),
    eye: new Inst(group, new THREE.BoxGeometry(0.06, 0.035, 0.02), new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }), N * 2),
    hat: new Inst(group, new THREE.CylinderGeometry(0.2, 0.22, 0.42, 14).translate(0, 0.21, 0), new THREE.MeshStandardMaterial({ color: '#1a1420', roughness: 0.5, metalness: 0.2 }), 4, { color: false }),
    glow: new Inst(group, new THREE.IcosahedronGeometry(0.12, 1), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), N, { order: 7 }),
  };
  const C = new THREE.Color(), C2 = new THREE.Color();
  const disp = new Map();       // id -> eased { x, y, z, yaw, ph, walk }
  const ghosts = [];            // crumbling figures
  const dust = new THREE.Color('#bdb3a0'), dust2 = new THREE.Color('#8a8478'), green = new THREE.Color('#b8ff7a');
  // ───────── props: perk machines, wall weapons, the crate
  const props = [];
  for (const pk of Z.perks) {
    const d = PERKS[pk.id]; if (!d) continue;
    const g = new THREE.Group();
    const body = new THREE.Mesh(rbox(1.0, 2.0, 0.7, 0.08), new THREE.MeshStandardMaterial({ color: '#2a2433', roughness: 0.35, metalness: 0.5 }));
    body.position.y = 1.0; g.add(body);
    const top = new THREE.Mesh(rbox(1.05, 0.32, 0.75, 0.06), new THREE.MeshStandardMaterial({ color: d.color, emissive: d.color, emissiveIntensity: 2.2, roughness: 0.3 }));
    top.position.y = 2.15; g.add(top);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.24), new THREE.MeshBasicMaterial({ map: label(d.name, d.color), transparent: true, toneMapped: false }));
    sign.position.set(0, 1.55, 0.36); g.add(sign);
    // face the open floor (towards the middle of the map)
    const mx = S.map.W / 2, mz = S.map.D / 2;
    g.position.set(pk.x, 0, pk.z); g.rotation.y = Math.atan2(mx - pk.x, mz - pk.z);
    if (hi) body.castShadow = true;
    if (view.tier !== 'low') { const L = new THREE.PointLight(d.color, 6, 6, 1.8); L.position.set(0, 2.6, 0.6); g.add(L); }
    group.add(g); props.push(g);
  }
  const wallDir = { n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0] };
  for (const b of Z.wallbuys) {
    const [dx, dz] = wallDir[b.wall] || [0, -1];
    const g = new THREE.Group();
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.65), new THREE.MeshBasicMaterial({ map: chalk(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }));
    g.add(plate);
    const gm = bare(b.w, 'base');
    gm.scale.setScalar(1.6); gm.rotation.y = Math.PI / 2; gm.position.set(0, -0.05, 0.08); g.add(gm);
    const price = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.22), new THREE.MeshBasicMaterial({ map: label(`${WEAPONS[b.w].name} · ${b.cost}`, '#f4f0e0'), transparent: true, toneMapped: false }));
    price.position.set(0, -0.48, 0.02); g.add(price);
    if (view.tier !== 'low') { const L = new THREE.PointLight('#fff1d0', 5, 4, 1.6); L.position.set(0, 0.5, 0.8); g.add(L); }
    // on the wall behind the floor point
    const tw = S.world.raycast(b.x, 1.45, b.z, dx, 0, dz, 4, 1, false), off = Number.isFinite(tw) ? tw - 0.03 : 1.05;
    g.position.set(b.x + dx * off, 1.45, b.z + dz * off); g.rotation.y = Math.atan2(-dx, -dz);
    group.add(g); props.push(g);
  }
  const crate = new THREE.Group();
  const cbox = new THREE.Mesh(rbox(1.6, 0.8, 0.9, 0.05), new THREE.MeshStandardMaterial({ color: '#6a4a2a', roughness: 0.8 }));
  cbox.position.y = 0.4; crate.add(cbox);
  const qm = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.3), new THREE.MeshBasicMaterial({ map: label('? ? ?', '#7dffd8'), transparent: true, toneMapped: false }));
  qm.position.set(0, 0.45, 0.46); crate.add(qm);
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.7, 14, 16, 1, true).translate(0, 7, 0), new THREE.MeshBasicMaterial({ color: '#7dffd8', transparent: true, opacity: 0.06, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }));
  crate.add(beam);
  group.add(crate);
  let shown = null, shownId = '', spinT = 0;
  const showGun = (id) => {
    if (shownId === id) return;
    if (shown) { crate.remove(shown); shown = null; }
    shownId = id; if (!id) return;
    shown = bare(id, 'oro'); shown.scale.setScalar(1.8); shown.position.y = 1.2; crate.add(shown);
  };

  return {
    update(V, dt) {
      const zb = S.zb; if (!zb) return;
      const t = V.t;
      // crate
      const cr = Z.crates[zb.crate.at];
      if (cr) { crate.position.set(cr.x, 0, cr.z); crate.rotation.y = cr.x < S.map.W / 2 ? Math.PI / 2 : -Math.PI / 2; if (Math.abs(cr.z - S.map.D / 2) > 18) crate.rotation.y = cr.z > S.map.D / 2 ? Math.PI : 0; }
      const st = zb.crate.st;
      if (st === 'roll') { spinT += dt; const list = ['zanzara', 'grifone', 'tuono', 'airone', 'vespa']; showGun(list[Math.floor(spinT * 9) % list.length]); }
      else if (st === 'ready') showGun(zb.crate.w);
      else showGun('');
      if (shown) { shown.rotation.y += dt * (st === 'roll' ? 6 : 1.5); shown.position.y = 1.15 + (st === 'roll' ? Math.min(0.5, spinT * 0.3) : 0.5) + Math.sin(t * 3) * 0.04; }
      if (st !== 'roll') spinT = 0;
      beam.visible = st !== 'idle'; beam.material.opacity = st === 'roll' ? 0.1 + 0.04 * Math.sin(t * 9) : 0.06;
      // the horde
      for (const k in F) F[k].begin();
      const seen = new Set();
      const ease = 1 - Math.exp(-dt * (S.mirror ? 14 : 30));
      for (const z of zb.Z) {
        seen.add(z.id);
        let d = disp.get(z.id);
        if (!d) { d = { x: z.x, y: z.y, z: z.z, yaw: z.yaw, ph: Math.random() * TAU, walk: 0, atk: 0 }; disp.set(z.id, d); }
        if (Math.hypot(d.x - z.x, d.z - z.z) > 3) { d.x = z.x; d.y = z.y; d.z = z.z; }
        const ox = d.x, oz = d.z;
        d.x += (z.x - d.x) * ease; d.y += (z.y - d.y) * ease; d.z += (z.z - d.z) * ease;
        d.yaw += (((z.yaw - d.yaw + Math.PI * 3) % TAU) - Math.PI) * ease;
        const sp = Math.hypot(d.x - ox, d.z - oz) / Math.max(1e-3, dt);
        d.walk += (Math.min(1, sp / 2.5) - d.walk) * Math.min(1, dt * 8);
        d.ph += dt * (2 + sp * 2.4);
        d.atk += ((z.atk > 0 ? 1 : 0) - d.atk) * Math.min(1, dt * 12);
        let rise = 1;
        if (z.ph === 'rise') rise = Math.min(1, z.t / (z.type === 'boss' ? 1.8 : 1.2));
        drawZ(z, d, rise, 1, 1, t);
      }
      for (const id of disp.keys()) if (!seen.has(id)) disp.delete(id);
      // crumbling: the figure sinks, widens and greys out while dust falls off it
      for (let k = ghosts.length - 1; k >= 0; k--) {
        const g = ghosts[k]; g.t += dt;
        const f = g.t / 0.9; if (f >= 1) { ghosts.splice(k, 1); continue; }
        if (Math.random() < dt * 30) { const e = 0.4 + Math.random() * 0.4; V.parts.burst(g.d.x + (Math.random() - 0.5) * 0.5, g.d.y + g.z.h * (1 - f) * Math.random(), g.d.z + (Math.random() - 0.5) * 0.5, 2, Math.random() < 0.5 ? dust : dust2, 0.8, 0.09 * e, 1.2, -3); }
        drawZ(g.z, g.d, 1, 1 - f * 0.85, 1 + f * 0.6, t, f);
      }
      for (const k in F) F[k].end();
    },
    onEvent(V, e) {
      if (e.k !== 'z') return;
      if (e.t === 'rise') { C.set('#4a3c30'); V.parts.burst(e.x, e.y + 0.1, e.z, 14, C, 2.4, 0.12, 0.9, -7); }
      else if (e.t === 'die') {
        const type = ZT[e.ty] || 'normale', d = disp.get(e.id) || { x: e.x, y: e.y, z: e.z, yaw: e.yaw, ph: 0, walk: 0, atk: 0 };
        disp.delete(e.id);
        ghosts.push({ t: 0, d: { ...d }, z: { type, h: e.h || 1.75, w: 0.3, ph: 'chase', atk: 0, t: 0 } });
        V.parts.burst(d.x, d.y + (e.h || 1.75) * 0.6, d.z, 34, dust, 2.2, 0.16, 1.4, -2.5);
        V.parts.burst(d.x, d.y + 0.3, d.z, 16, dust2, 1.2, 0.2, 1.8, -1);
        if (e.head) V.parts.burst(d.x, d.y + (e.h || 1.75), d.z, 10, green, 2, 0.07, 0.5, -4);
      } else if (e.t === 'plank') {
        const w = Z.windows.find((q) => q.id === e.w); if (w) { C.set('#a47a4a'); V.parts.burst(w.x, 1.2, w.z, e.up ? 4 : 9, C, e.up ? 1 : 3, 0.06, 0.6, -9); }
      } else if (e.t === 'slam') {
        V.rings.push({ x: e.x, y: e.y + 0.06, z: e.z, t: 0, T: 0.6, r: 5.5, c: new THREE.Color('#b08aff') });
        C.set('#6a5a50'); V.parts.burst(e.x, e.y + 0.2, e.z, 40, C, 6, 0.18, 0.9, -8);
        const dd = Math.hypot(e.x - V.camState.x, e.z - V.camState.z); V.shake = Math.max(V.shake, Math.max(0, 1 - dd / 14));
      } else if (e.t === 'door') {
        const d = Z.doors.find((x) => x.id === e.id);
        if (d) { C.set('#ffd25a'); V.parts.burst((d.box.a[0] + d.box.b[0]) / 2, 1.5, (d.box.a[2] + d.box.b[2]) / 2, 30, C, 3, 0.08, 0.8, -4); }
      } else if (e.t === 'perk' || e.t === 'revive' || e.t === 'back') {
        const p = S.players[e.p]; if (p) { C.set(e.t === 'perk' ? PERKS[e.id]?.color || '#ffffff' : '#7dff8a'); V.parts.burst(p.x, p.y + 1, p.z, 20, C, 2, 0.07, 0.7, 1); }
      } else if (e.t === 'cratemove') { C.set('#7dffd8'); const cr = Z.crates[e.at]; if (cr) V.parts.burst(cr.x, 1, cr.z, 30, C, 3, 0.08, 1, 2); }
    },
    dispose() { scene.remove(group); },
  };

  function drawZ(z, d, rise, sy, sxz, t, crumble = 0) {
    const type = z.type, big = type === 'boss' ? z.h / 1.75 : type === 'corazzato' ? 1.12 : 1, s = (z.h / 1.75) / big;
    const cy = Math.cos(d.yaw), syw = Math.sin(d.yaw);
    const base = d.y - (1 - rise) * z.h * 1.05, k = big;
    const W = (lx, ly, lz) => [d.x + (lx * cy + lz * syw) * k * sxz, base + ly * k * s * sy, d.z + (-lx * syw + lz * cy) * k * sxz];
    C.set(COL[type]); C2.set(SKIN[type]);
    if (crumble > 0) { C.lerp(dust, crumble); C2.lerp(dust, crumble); }
    const hip = 0.92, swing = Math.sin(d.ph) * 0.55 * d.walk, lean = 0.25 + 0.15 * d.walk + (type === 'corridore' ? 0.25 : 0);
    const lg = 0.5;
    for (const sd of [-1, 1]) { const [x, y, zz] = W(0.12 * sd, hip, 0); F.leg.put(x, y, zz, d.yaw, k * sxz, k * s * sy, k * sxz, C.r * lg * 1.3, C.g * lg * 1.3, C.b * lg * 1.3, sd * swing); }
    const sway = Math.sin(d.ph * 0.5) * 0.12;
    { const [x, y, zz] = W(0, hip + 0.33, 0); F.torso.put(x, y, zz, d.yaw + sway * 0.4, k * sxz, k * s * sy, k * sxz, C.r, C.g, C.b, -lean, sway); }
    const tilt = Math.sin(d.ph * 0.7 + z.t) * 0.25;
    { const [x, y, zz] = W(0, hip + 0.8, -0.08); F.head.put(x, y, zz, d.yaw, k * sxz, k * s * sy, k * sxz, C2.r, C2.g, C2.b, 0.15, tilt); }
    if (crumble < 0.5) {
      const eg = type === 'boss' ? [1, 0.35, 0.3] : type === 'esplosivo' ? [1, 0.75, 0.2] : [0.75, 1, 0.35], ei = 2.4 * (1 - crumble * 2);
      for (const sd of [-1, 1]) { const [x, y, zz] = W(0.07 * sd, hip + 0.82, -0.25); F.eye.put(x, y, zz, d.yaw, k, k, k, eg[0] * ei, eg[1] * ei, eg[2] * ei, 0.15, tilt); }
    }
    // arms reach forward (raised higher when swinging), uneven
    const reach = Math.PI / 2 - 0.25 + d.atk * 0.9 * Math.sin(t * 14) * 0.5 - d.atk * 0.4;
    for (const sd of [-1, 1]) { const [x, y, zz] = W(0.3 * sd, hip + 0.55, -0.02); F.arm.put(x, y, zz, d.yaw - sd * 0.08, k * sxz, k * s * sy, k * sxz, C2.r * 0.9, C2.g * 0.9, C2.b * 0.9, reach + sd * Math.sin(d.ph + sd) * 0.18, 0); }
    if (type === 'boss') { const [x, y, zz] = W(0, hip + 0.93, -0.08); F.hat.put(x, y, zz, d.yaw, k * sxz, k * s * sy, k * sxz); }
    if (type === 'esplosivo' && crumble === 0) {
      const pulse = z.atk > 0 ? 0.5 + 0.5 * Math.sin(t * 30) : 0.5 + 0.25 * Math.sin(t * 5);
      const [x, y, zz] = W(0, hip + 0.3, -0.18); F.glow.put(x, y, zz, 0, 1 + pulse * 0.4, 1 + pulse * 0.4, 1 + pulse * 0.4, 1.4 * pulse + 0.4, 0.8 * pulse + 0.2, 0.1);
    }
  }
}
