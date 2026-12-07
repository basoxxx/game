// Assalto Baso — the melee view plugin (three.js), loaded by every melee mode (def.view). attach(view, S) returns
// { update, onEvent, dispose } and draws:
//   · the fighters (the mode sets def.figures = false): instanced parts per style (ninja hood and sash, samurai
//     helmet with crest and shoulder plates, ronin straw hat, guard's flat hat), team colours, a walk cycle, and
//     the weapon in hand posed from the SAME blade geometry the sim uses for hits (bladeAt): windup, swing,
//     recovery, guard lines and stances, the bow drawn, spears and staves;
//   · slash trails, sparks on blocks, the bright ring of a parry, kiai rings, dodge dust, the grapple rope,
//     projectiles (shuriken, kunai, smoke bombs, arrows), the lock-on marker;
//   · defeats, never gory: a ninja vanishes in a cloud of smoke, samurai and the others kneel and vanish in petals;
//   · the first-person blade (view.vmScene) when the third-person camera is off (T toggles, melee/camera.js);
//   · the map's decorations (map.deco: roof ridges, wall caps, bamboo, blossom trees, lanterns, gates, banners)
//     and the mode's markers (def.markers(S, me): scrolls, zones, gongs, exits, flags);
//   · a DOM overlay over the HUD: stamina, weapons and ammo, guard / stance, incoming-blow arrows, the kiai cue.
// Sounds of the melee events go through msfx (src/ui/audio.js facade).
import * as THREE from 'three';
import { Inst } from '../view.js';
import { rbox } from '../models.js';
import { bladeAt, phases, kitOf, weaponOf, KITS, MELEE_WEAPONS, PROJECTILES, LINES, MCFG } from './core.js';
import { CAM, toggleThird } from './camera.js';
import { msfx } from '../../ui/audio.js';
import './melee.css';

const TAU = Math.PI * 2;
const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), V3 = new THREE.Vector3(), S3 = new THREE.Vector3(), DOWN = new THREE.Vector3(0, -1, 0), FWD = new THREE.Vector3(0, 0, -1), UP = new THREE.Vector3(0, 1, 0);
const C = new THREE.Color();
const ss = (x) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
const STYLE = {
  ninja: { body: '#24262e', skin: '#2b2d35', trim: 1, hat: null },
  samurai: { body: '#4a3a30', skin: '#e0c1a0', trim: 1, hat: 'kabuto' },
  ronin: { body: '#6b5a48', skin: '#d9b896', trim: 0.5, hat: 'kasa' },
  guardia: { body: '#5a5048', skin: '#d9b896', trim: 0.8, hat: 'jingasa' },
};
const ICON = { katana: '⚔', wakizashi: '🗡', yari: '↟', bastone: '|', yumi: '➶', shuriken: '✦', kunai: '➹', fumo: '●' };

export function attach(view, S) {
  const scene = view.scene, hi = view.tier === 'high', low = view.tier === 'low', group = new THREE.Group();
  scene.add(group);
  const N = 32;
  // ───────── fighter parts (pivots: arms and legs hang from the top; blades grow along +y from the hilt)
  const fmat = new THREE.MeshStandardMaterial({ roughness: 0.7, metalness: 0.05 });   // per-instance colours (no vertex colours: the parts have none)
  const steel = new THREE.MeshStandardMaterial({ color: '#dfe6ee', roughness: 0.18, metalness: 0.95, emissive: '#30343a' });
  const geo = {
    torso: rbox(0.42, 0.6, 0.26, 0.06), head: new THREE.IcosahedronGeometry(0.135, 2),
    arm: new THREE.BoxGeometry(0.11, 0.56, 0.11).translate(0, -0.28, 0), leg: new THREE.BoxGeometry(0.15, 0.88, 0.17).translate(0, -0.44, 0),
    band: new THREE.CylinderGeometry(0.142, 0.142, 0.05, 14), belt: new THREE.CylinderGeometry(0.235, 0.235, 0.09, 12).scale(1, 1, 0.62),
    kabuto: new THREE.SphereGeometry(0.165, 14, 8, 0, TAU, 0, Math.PI / 2).scale(1, 0.9, 1), crest: new THREE.BoxGeometry(0.26, 0.12, 0.015).translate(0, 0.06, 0),
    kasa: new THREE.ConeGeometry(0.44, 0.2, 16).translate(0, 0.1, 0), jingasa: new THREE.ConeGeometry(0.3, 0.09, 14).translate(0, 0.045, 0),
    sode: new THREE.BoxGeometry(0.16, 0.2, 0.22), skirt: new THREE.CylinderGeometry(0.22, 0.3, 0.32, 10, 1, true).scale(1, 1, 0.7),
    blade: new THREE.BoxGeometry(0.03, 1, 0.012).translate(0, 0.5, 0), grip: new THREE.BoxGeometry(0.036, 1, 0.036).translate(0, 0.5, 0),
    tsuba: new THREE.CylinderGeometry(0.05, 0.05, 0.015, 10), shaft: new THREE.CylinderGeometry(0.02, 0.02, 1, 6).translate(0, 0.5, 0),
    bow: new THREE.TorusGeometry(0.7, 0.014, 5, 22, Math.PI * 0.8).rotateZ(Math.PI * 0.1),
  };
  const F = {
    torso: new Inst(group, geo.torso, fmat, N, { shadow: hi }), head: new Inst(group, geo.head, fmat, N, { shadow: hi }),
    arm: new Inst(group, geo.arm, fmat, N * 2, { shadow: hi }), leg: new Inst(group, geo.leg, fmat, N * 2, { shadow: hi }),
    band: new Inst(group, geo.band, fmat, N), belt: new Inst(group, geo.belt, fmat, N), kabuto: new Inst(group, geo.kabuto, fmat, N, { shadow: hi }),
    crest: new Inst(group, geo.crest, new THREE.MeshStandardMaterial({ color: '#e8c35a', roughness: 0.3, metalness: 0.9 }), N, { color: false }),
    kasa: new Inst(group, geo.kasa, fmat, N, { shadow: hi }), jingasa: new Inst(group, geo.jingasa, fmat, N), sode: new Inst(group, geo.sode, fmat, N * 2), skirt: new Inst(group, geo.skirt, fmat, N),
    blade: new Inst(group, geo.blade, steel, N, { color: false }), grip: new Inst(group, geo.grip, fmat, N * 2), tsuba: new Inst(group, geo.tsuba, fmat, N),
    shaft: new Inst(group, geo.shaft, fmat, N), bow: new Inst(group, geo.bow, fmat, N),
  };
  const eyes = new Inst(group, new THREE.BoxGeometry(0.15, 0.028, 0.02), new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }), N);
  const anim = S.players.map(() => ({ ph: Math.random() * 6, walk: 0, t: 0, key: -1, trail: [], flash: 0, kneel: 0 }));
  const ghosts = [];
  // ───────── trails: one ribbon buffer for every swing
  const TR = 14, maxV = N * TR * 6;
  const tpos = new Float32Array(maxV * 3), tcol = new Float32Array(maxV * 3), tg = new THREE.BufferGeometry();
  tg.setAttribute('position', new THREE.BufferAttribute(tpos, 3).setUsage(THREE.DynamicDrawUsage)); tg.setAttribute('color', new THREE.BufferAttribute(tcol, 3).setUsage(THREE.DynamicDrawUsage));
  const trail = new THREE.Mesh(tg, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
  trail.frustumCulled = false; trail.renderOrder = 7; group.add(trail);
  // ───────── projectiles, rope, lock marker
  const PJ = {
    shuriken: new Inst(group, new THREE.CylinderGeometry(0.12, 0.12, 0.012, 4), new THREE.MeshStandardMaterial({ color: '#c8d0d8', metalness: 0.9, roughness: 0.25 }), 48, { color: false }),
    kunai: new Inst(group, new THREE.BoxGeometry(0.035, 0.02, 0.3).translate(0, 0, -0.1), new THREE.MeshStandardMaterial({ color: '#9aa2aa', metalness: 0.85, roughness: 0.3 }), 24, { color: false }),
    fumo: new Inst(group, new THREE.SphereGeometry(0.08, 10, 8), new THREE.MeshStandardMaterial({ color: '#2a2a30', roughness: 0.6 }), 12, { color: false }),
    freccia: new Inst(group, new THREE.BoxGeometry(0.016, 0.016, 0.8).translate(0, 0, -0.3), new THREE.MeshStandardMaterial({ color: '#b08a5a', roughness: 0.6 }), 48, { color: false }),
  };
  const pdisp = new Map();
  const rope = new Inst(group, new THREE.BoxGeometry(1, 1, 1).translate(0, 0, -0.5), new THREE.MeshStandardMaterial({ color: '#2a2520', roughness: 0.9 }), N, { color: false });
  const lockM = new THREE.Mesh(new THREE.RingGeometry(0.22, 0.28, 4), new THREE.MeshBasicMaterial({ color: '#ff5a4a', transparent: true, opacity: 0.9, depthTest: false, toneMapped: false }));
  lockM.renderOrder = 12; lockM.visible = false; group.add(lockM);
  // ───────── decorations of the map (static, built once)
  buildDeco(group, S.map, view.tier);
  // ───────── markers of the mode
  const MK = {
    scroll: new Inst(group, new THREE.CylinderGeometry(0.09, 0.09, 0.5, 10).rotateZ(Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#f3e2b0', emissive: '#ffcc55', emissiveIntensity: 0.9, roughness: 0.6 }), 16, { color: false }),
    zone: new Inst(group, new THREE.RingGeometry(0.93, 1, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.75, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }), 16, { order: 6 }),
    fill: new Inst(group, new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.16, depthWrite: false, toneMapped: false }), 16, { order: 5 }),
    beam: new Inst(group, new THREE.CylinderGeometry(0.5, 0.5, 1, 14, 1, true).translate(0, 0.5, 0), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }), 16, { order: 7 }),
    gong: new Inst(group, new THREE.CylinderGeometry(0.5, 0.5, 0.06, 20).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#b98a3a', metalness: 0.85, roughness: 0.35 }), 8, { color: false }),
    post: new Inst(group, new THREE.BoxGeometry(0.12, 1, 0.12).translate(0, 0.5, 0), new THREE.MeshStandardMaterial({ color: '#5a3a26', roughness: 0.8 }), 32, { color: false }),
    cloth: new Inst(group, new THREE.BoxGeometry(0.7, 1.6, 0.03).translate(0.35, -0.8, 0), new THREE.MeshStandardMaterial({ roughness: 0.8, side: THREE.DoubleSide }), 16),
    // vision cones (Infiltrazione guards): a fan on the ground, built for a half-angle of 1 rad, scaled per guard
    cone: new Inst(group, new THREE.CircleGeometry(1, 18, Math.PI / 2 - 1, 2).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: low ? 0.1 : 0.14, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }), 24, { order: 5 }),
  };
  // ───────── first-person blade
  const vm = new THREE.Group(); view.vmScene.add(vm);
  const vmBlade = new THREE.Mesh(geo.blade, steel), vmGrip = new THREE.Mesh(geo.grip, new THREE.MeshStandardMaterial({ color: '#2a2224', roughness: 0.8 })), vmTsuba = new THREE.Mesh(geo.tsuba, new THREE.MeshStandardMaterial({ color: '#8a7040', metalness: 0.8, roughness: 0.4 }));
  const vmShaft = new THREE.Mesh(geo.shaft, new THREE.MeshStandardMaterial({ color: '#6a4a2c', roughness: 0.8 })), vmBow = new THREE.Mesh(geo.bow, new THREE.MeshStandardMaterial({ color: '#3a2a20', roughness: 0.6 }));
  const vmHand = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.09, 0.12), new THREE.MeshStandardMaterial({ color: '#3a3632', roughness: 0.9 }));
  const vmItem = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.01, 4), new THREE.MeshStandardMaterial({ color: '#c8d0d8', metalness: 0.9, roughness: 0.25 }));
  vm.add(vmBlade, vmGrip, vmTsuba, vmShaft, vmBow, vmHand, vmItem);
  // ───────── the DOM overlay
  let hudEl = null, ui = null, uiKey = '';
  const mkUI = () => {
    const host = document.querySelector('.as-hud'); if (!host) return;
    hudEl = host; host.classList.add('mel');
    const el = document.createElement('div'); el.className = 'mel-hud';
    el.innerHTML = `<div class="mel-inc l"></div><div class="mel-inc t"></div><div class="mel-inc r"></div>
      <div class="mel-ki">KIAI</div><div class="mel-dot"></div>
      <div class="mel-bot"><div class="mel-guard"><i></i><i></i><i></i><span></span></div><div class="mel-st"><b></b></div><div class="mel-ws"></div></div>
      <div class="mel-hint"></div>`;
    host.appendChild(el);
    ui = { el, inc: [...el.querySelectorAll('.mel-inc')], ki: el.querySelector('.mel-ki'), guard: el.querySelector('.mel-guard'), pips: [...el.querySelectorAll('.mel-guard i')], gl: el.querySelector('.mel-guard span'), st: el.querySelector('.mel-st'), stb: el.querySelector('.mel-st b'), ws: el.querySelector('.mel-ws'), hint: el.querySelector('.mel-hint'), dot: el.querySelector('.mel-dot') };
    ui.hint.textContent = matchMedia?.('(pointer: coarse)').matches ? '' : 'T: visuale · F: pesante · X: schivata · Z: aggancio';
  };
  const onKey = (e) => { if (e.code === 'KeyT' && !e.repeat && !e.ctrlKey && !e.metaKey && !(e.target?.tagName === 'INPUT')) toggleThird(); };
  addEventListener('keydown', onKey);

  const B = {}, B2 = {};
  // the pose of a fighter's weapon: hilt (h) and tip (t) in world space, from the sim state (eased on guests)
  function pose(p, a, o) {
    const m = p.m, w = weaponOf(p), K = kitOf(p);
    const yaw = m.act ? m.ay : p.yaw, fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
    const cy = p.y + 1.12 - 0.35 * (p.cr || 0) - a.kneel * 0.45;
    const len = (w.reach || 1.6) - 0.38;
    // rest / guard pose
    let hx = 0.16, hy = 0, hz = 0.32, dx, dy, dz;   // hilt offset (right, up, forward)
    if (K.stances) {
      const s = m.stance;
      if (s === 0) { hx = 0.06; hy = 0.42; hz = 0.22; dx = -0.05; dy = 0.92; dz = 0.4; }
      else if (s === 1) { hx = 0.04; hy = 0.05; hz = 0.36; dx = -0.04; dy = 0.38; dz = 0.92; }
      else { hx = 0.12; hy = -0.22; hz = 0.3; dx = 0.05; dy = -0.42; dz = 0.9; }
      if (m.blk) { hz += 0.08; hy += 0.05; }
    } else if (m.blk) {
      const g = m.guard;
      if (g === 0) { hx = -0.22; hy = 0.1; hz = 0.36; dx = -0.1; dy = 0.95; dz = 0.25; }
      else if (g === 2) { hx = 0.26; hy = 0.1; hz = 0.36; dx = 0.1; dy = 0.95; dz = 0.25; }
      else { hx = 0.3; hy = 0.5; hz = 0.3; dx = -0.97; dy = 0.12; dz = 0.18; }
    } else { dx = -0.08; dy = 0.72; dz = 0.66; }
    if (w.thrust || w.id === 'bastone') { hy = Math.min(hy, 0.05); dy *= 0.35; }
    const L = Math.hypot(dx, dy, dz);
    const rest = { hx: p.x + rx * hx + fx * hz, hy: cy + hy, hz: p.z + rz * hx + fz * hz, dx: (rx * dx + fx * dz) / L, dy: dy / L, dz: (rz * dx + fz * dz) / L };
    rest.tx = rest.hx + rest.dx * len; rest.ty = rest.hy + rest.dy * len; rest.tz = rest.hz + rest.dz * len;
    if (!m.act || m.act === 5 || w.type !== 'blade' && m.atk !== 3) return Object.assign(o, rest);
    const [tw, ta, tr] = phases(p), t = a.t;
    if (m.act === 1) { bladeAt(p, -0.32, B, m.line, m.atk, yaw); return mix(o, rest, B, ss(t / tw)); }
    if (m.act === 2) return Object.assign(o, bladeAt(p, Math.min(1, t / ta), B, m.line, m.atk, yaw));
    bladeAt(p, 1, B, m.line, m.atk, yaw); return mix(o, B, rest, ss(t / tr));
  }
  function mix(o, A, Bb, k) {
    for (const c of ['hx', 'hy', 'hz', 'tx', 'ty', 'tz']) o[c] = A[c] + (Bb[c] - A[c]) * k;
    const dx = o.tx - o.hx, dy = o.ty - o.hy, dz = o.tz - o.hz, l = Math.hypot(dx, dy, dz) || 1; o.dx = dx / l; o.dy = dy / l; o.dz = dz / l;
    return o;
  }
  // a part pointing from (x, y, z) along d with length scale k
  function putDir(I, x, y, z, dx, dy, dz, sx, sy, sz, r = 1, g = 1, b = 1, ref = DOWN) {
    V3.set(dx, dy, dz); if (V3.lengthSq() < 1e-8) V3.set(0, -1, 0); V3.normalize();
    Q.setFromUnitVectors(ref, V3); M4.compose(S3.set(x, y, z), Q, new THREE.Vector3(sx, sy, sz)); I.putM(M4, r, g, b);
  }
  const PO = {};
  function drawFighter(p, a, col, fade = 1, sink = 0) {
    const m = p.m, K = kitOf(p), st = STYLE[K.style] || STYLE.ninja, w = weaponOf(p);
    const yaw = m.act && m.act !== 5 ? m.ay : p.yaw, cy = Math.cos(yaw), sy = Math.sin(yaw);
    const kneel = a.kneel, base = p.y - sink;
    const hip = 0.92 - 0.3 * (p.cr || 0) - kneel * 0.45;
    const W = (lx, ly, lz) => [p.x + lx * cy + lz * sy, base + ly, p.z - lx * sy + lz * cy];
    C.set(st.body); const br = C.r * fade, bg = C.g * fade, bb = C.b * fade;
    const tr = col.r * st.trim + C.r * (1 - st.trim), tgc = col.g * st.trim + C.g * (1 - st.trim), tb = col.b * st.trim + C.b * (1 - st.trim);
    const fl = a.flash > 0 ? 1.8 : 1;
    // legs (kneel: one knee down)
    const swing = Math.sin(a.ph) * 0.65 * a.walk * (1 - kneel), lean = 0.06 + 0.12 * a.walk + (m.act === 2 ? 0.18 : 0) + kneel * 0.1;
    const air = p.ground ? 0 : 0.5;
    for (const s of [-1, 1]) { const [x, y, z] = W(0.12 * s, hip, 0); F.leg.put(x, y, z, yaw, 1, 1 - 0.2 * (p.cr || 0) - kneel * (s > 0 ? 0.45 : 0.1), 1, br * 0.8 * fl, bg * 0.8 * fl, bb * 0.8 * fl, s * swing - 0.5 * (p.cr || 0) - air * (s > 0 ? 0.9 : 0.2) + (kneel && s < 0 ? -1.2 : 0)); }
    const twist = m.act === 2 ? (m.line === 0 ? 0.4 : m.line === 2 ? -0.4 : 0) : 0;
    { const [x, y, z] = W(0, hip + 0.33, 0); F.torso.put(x, y, z, yaw + twist, 1, 1, 1, (K.style === 'ninja' ? br : tr * 0.8) * fl, (K.style === 'ninja' ? bg : tgc * 0.8) * fl, (K.style === 'ninja' ? bb : tb * 0.8) * fl, -lean); }
    { const [x, y, z] = W(0, hip + 0.12, 0); F.belt.put(x, y, z, yaw, 1, 1, 1, tr * fl, tgc * fl, tb * fl); }
    if (K.style === 'samurai' || K.style === 'guardia') { const [x, y, z] = W(0, hip - 0.02, 0); F.skirt.put(x, y, z, yaw, 1, 1, 1, tr * 0.7, tgc * 0.7, tb * 0.7); }
    C.set(st.skin);
    const hp = (p.pitch || 0) * 0.4, [hxw, hyw, hzw] = W(0, hip + 0.82, -0.04);
    F.head.put(hxw, hyw, hzw, yaw, 1, 1, 1, C.r * fade * fl, C.g * fade * fl, C.b * fade * fl, hp);
    if (K.style === 'ninja') {
      const [x, y, z] = W(0, hip + 0.86, -0.02); F.band.put(x, y, z, yaw, 1, 1, 1, tr, tgc, tb, hp);
      const [ex, ey, ez] = W(0, hip + 0.83, -0.125); eyes.put(ex, ey, ez, yaw, 1, 1, 1, 0.95 * fade, 0.92 * fade, 0.85 * fade, hp);
    } else if (st.hat === 'kabuto') {
      const [x, y, z] = W(0, hip + 0.85, -0.04); F.kabuto.put(x, y, z, yaw, 1, 1, 1, tr * 0.55, tgc * 0.55, tb * 0.55, hp);
      const [cx, cyy, cz] = W(0, hip + 0.97, -0.17); F.crest.put(cx, cyy, cz, yaw, 1, 1, 1, 1, 1, 1, hp);
      for (const s of [-1, 1]) { const [x2, y2, z2] = W(0.27 * s, hip + 0.56, 0); F.sode.put(x2, y2, z2, yaw, 1, 1, 1, tr * 0.8, tgc * 0.8, tb * 0.8, 0, s * 0.25); }
    } else if (st.hat === 'kasa') { const [x, y, z] = W(0, hip + 0.9, -0.04); F.kasa.put(x, y, z, yaw, 1, 1, 1, 0.78 * fade, 0.66 * fade, 0.42 * fade, hp * 0.5); }
    else if (st.hat === 'jingasa') { const [x, y, z] = W(0, hip + 0.93, -0.04); F.jingasa.put(x, y, z, yaw, 1, 1, 1, tr * 0.4, tgc * 0.4, tb * 0.4); }
    // the weapon and the arms that hold it
    const o = pose(p, a, PO);
    if (sink) { o.hy -= sink; o.ty -= sink; }
    const [shx, shy, shz] = W(0.27, hip + 0.58, 0), [slx, sly, slz] = W(-0.27, hip + 0.58, 0);
    const reachArm = (sx, sy2, sz, tx, ty, tz) => { const dx = tx - sx, dy = ty - sy2, dz = tz - sz, d = Math.hypot(dx, dy, dz); putDir(F.arm, sx, sy2, sz, dx, dy, dz, 1, Math.min(1.25, Math.max(0.55, d / 0.56)), 1, br * 0.9 * fl, bg * 0.9 * fl, bb * 0.9 * fl); };
    if (w.type === 'bow') {
      const [bx, by, bz] = W(-0.1, hip + 0.62, -0.55);
      F.bow.put(bx, by, bz, yaw + Math.PI / 2, 1, 1, 1, 0.25, 0.17, 0.12, 0, 0);
      reachArm(slx, sly, slz, bx, by, bz);
      const pull = m.draw > 0 ? Math.min(1, m.draw / (w.draw || 0.8)) : 0, [hx2, hy2, hz2] = W(0.05, hip + 0.62, -0.5 + pull * 0.42);
      reachArm(shx, shy, shz, hx2, hy2, hz2);
    } else if (w.type === 'throw') {
      const [hx2, hy2, hz2] = W(0.3, hip + 0.45 + (m.cd > 0 ? 0.4 : 0), -0.25 - (m.cd > 0 ? 0.25 : 0));
      reachArm(shx, shy, shz, hx2, hy2, hz2);
      const sw = Math.sin(a.ph) * 0.4 * a.walk; { const [x, y, z] = W(-0.27, hip + 0.58, 0); F.arm.put(x, y, z, yaw, 1, 1, 1, br * 0.9, bg * 0.9, bb * 0.9, -sw); }
    } else {
      const long = !!(w.thrust || w.id === 'bastone');
      reachArm(shx, shy, shz, o.hx, o.hy, o.hz);
      const two = K.style !== 'guardia' || long, back = long ? 0.45 : 0.16;
      if (two) reachArm(slx, sly, slz, o.hx - o.dx * back, o.hy - o.dy * back, o.hz - o.dz * back);
      else { const [x, y, z] = W(-0.27, hip + 0.58, 0); F.arm.put(x, y, z, yaw, 1, 1, 1, br * 0.9, bg * 0.9, bb * 0.9, 0.2); }
      const L = Math.hypot(o.tx - o.hx, o.ty - o.hy, o.tz - o.hz);
      if (long) {
        const sb = long ? 0.75 : 0;
        putDir(F.shaft, o.hx - o.dx * sb, o.hy - o.dy * sb, o.hz - o.dz * sb, o.dx, o.dy, o.dz, 1, L + sb - (w.thrust ? 0.3 : 0), 1, 0.42, 0.29, 0.17, UP);
        if (w.thrust) putDir(F.blade, o.tx - o.dx * 0.32, o.ty - o.dy * 0.32, o.tz - o.dz * 0.32, o.dx, o.dy, o.dz, 1.2, 0.32, 1, 1, 1, 1, UP);
      } else {
        putDir(F.blade, o.hx, o.hy, o.hz, o.dx, o.dy, o.dz, 1, L, 1, 1, 1, 1, UP);
        putDir(F.grip, o.hx - o.dx * 0.26, o.hy - o.dy * 0.26, o.hz - o.dz * 0.26, o.dx, o.dy, o.dz, 1, 0.26, 1, 0.12, 0.1, 0.1, UP);
        putDir(F.tsuba, o.hx, o.hy, o.hz, o.dx, o.dy, o.dz, 1, 1, 1, 0.55, 0.45, 0.25, UP);
      }
      return o;
    }
    return null;
  }

  return {
    update(V, dt) {
      if (!hudEl) mkUI();
      const me = V.me, t = V.t;
      for (const k in F) F[k].begin(); eyes.begin();
      let tv = 0;
      S.players.forEach((p, i) => {
        const a = anim[i];
        a.flash = Math.max(0, a.flash - dt);
        if (!p.m || !p.alive) { a.trail.length = 0; return; }
        const m = p.m;
        // the attack clock: the sim's on the host, eased locally between snapshots on guests
        const key = m.act * 10 + m.atk;
        if (!S.mirror || key !== a.key || Math.abs(a.t - m.t) > 0.15) a.t = m.t; else a.t += dt;
        a.key = key;
        const sp = Math.hypot(p.vx, p.vz);
        a.walk += ((p.ground ? Math.min(1, sp / 4.5) : 0.2) - a.walk) * Math.min(1, dt * 10);
        a.ph += sp * dt * 2.1;
        a.kneel += ((m.td > 0 && m.act === 5 ? 1 : 0) - a.kneel) * Math.min(1, dt * 10);
        const fpMe = i === me && V.fp;
        if (!fpMe) {
          const o = drawFighter(p, a, V.colors[i]);
          // trail samples while the blade is in its active phase
          if (o && m.act === 2) a.trail.push({ hx: o.hx + (o.tx - o.hx) * 0.4, hy: o.hy + (o.ty - o.hy) * 0.4, hz: o.hz + (o.tz - o.hz) * 0.4, tx: o.tx, ty: o.ty, tz: o.tz, age: 0, k: m.atk });
        } else if (m.act === 2) { const o = pose(p, a, PO); a.trail.push({ hx: o.hx + (o.tx - o.hx) * 0.4, hy: o.hy + (o.ty - o.hy) * 0.4, hz: o.hz + (o.tz - o.hz) * 0.4, tx: o.tx, ty: o.ty, tz: o.tz, age: 0, k: m.atk }); }
        for (const s of a.trail) s.age += dt;
        while (a.trail.length && (a.trail[0].age > 0.16 || a.trail.length > TR)) a.trail.shift();
        // ribbon
        for (let k = 1; k < a.trail.length && tv + 6 <= maxV; k++) {
          const s0 = a.trail[k - 1], s1 = a.trail[k], f0 = Math.max(0, 1 - s0.age / 0.16), f1 = Math.max(0, 1 - s1.age / 0.16);
          const c = s1.k === 4 ? [1, 0.45, 0.35] : s1.k === 2 ? [1, 0.9, 0.7] : [0.75, 0.85, 1];
          const P = [[s0.hx, s0.hy, s0.hz, f0 * 0.2], [s0.tx, s0.ty, s0.tz, f0], [s1.tx, s1.ty, s1.tz, f1], [s0.hx, s0.hy, s0.hz, f0 * 0.2], [s1.tx, s1.ty, s1.tz, f1], [s1.hx, s1.hy, s1.hz, f1 * 0.2]];
          for (const q of P) { tpos[tv * 3] = q[0]; tpos[tv * 3 + 1] = q[1]; tpos[tv * 3 + 2] = q[2]; tcol[tv * 3] = c[0] * q[3] * 0.7; tcol[tv * 3 + 1] = c[1] * q[3] * 0.7; tcol[tv * 3 + 2] = c[2] * q[3] * 0.7; tv++; }
        }
      });
      // defeated fighters: ninja → smoke, the others kneel then petals
      for (let k = ghosts.length - 1; k >= 0; k--) {
        const g = ghosts[k]; g.t += dt;
        if (g.t > g.T) { ghosts.splice(k, 1); continue; }
        const f = g.t / g.T;
        if (g.smoke) { if (f < 0.25) drawFighter(g.p, g.a, g.col, 1 - f * 3); }
        else { g.a.kneel = Math.min(1, g.t * 4); drawFighter(g.p, g.a, g.col, 1 - f * 0.5, f > 0.6 ? (f - 0.6) * 1.2 : 0); if (f > 0.55 && Math.random() < dt * 40) petal(V, g.p.x, g.p.y + 0.3 + Math.random(), g.p.z, 3); }
      }
      for (const k in F) F[k].end(); eyes.end();
      tg.setDrawRange(0, tv); tg.attributes.position.needsUpdate = true; tg.attributes.color.needsUpdate = true;
      // projectiles (extrapolated between snapshots)
      for (const k in PJ) PJ[k].begin();
      const seen = new Set();
      for (const o of S.mel?.proj || []) {
        seen.add(o.id);
        let d = pdisp.get(o.id); if (!d || d.sx !== o.x || d.sz !== o.z) { d = { sx: o.x, sz: o.z, age: 0 }; pdisp.set(o.id, d); }
        d.age = S.mirror ? Math.min(0.1, d.age + dt) : 0;
        const x = o.x + o.vx * d.age, y = o.y + o.vy * d.age, z = o.z + o.vz * d.age, I = PJ[o.kind] || PJ.shuriken;
        const hs = Math.hypot(o.vx, o.vz), ry = Math.atan2(-o.vx, -o.vz), rx = Math.atan2(o.vy, hs);
        if (o.kind === 'shuriken') I.put(x, y, z, o.rest ? 0.3 : t * 25, 1, 1, 1, 1, 1, 1, o.rest ? 1.2 : 0.1);
        else if (o.kind === 'fumo') I.put(x, y, z, t * 6, 1, 1, 1);
        else I.put(x, y, z, hs + Math.abs(o.vy) > 0.1 ? ry : (d.ry ?? 0), 1, 1, 1, 1, 1, 1, hs + Math.abs(o.vy) > 0.1 ? rx : (d.rx ?? 0));
        if (hs + Math.abs(o.vy) > 0.1) { d.ry = ry; d.rx = rx; }
      }
      for (const id of pdisp.keys()) if (!seen.has(id)) pdisp.delete(id);
      for (const k in PJ) PJ[k].end();
      // grapple ropes
      rope.begin();
      for (const p of S.players) {
        if (!p.alive || !p.m?.hk) continue;
        const sx = p.x, sy = p.y + 1.25, sz = p.z, dx = p.m.hx - sx, dy = p.m.hy - sy, dz = p.m.hz - sz, L = Math.hypot(dx, dy, dz);
        V3.set(dx / L, dy / L, dz / L); Q.setFromUnitVectors(FWD, V3); M4.compose(S3.set(sx, sy, sz), Q, new THREE.Vector3(0.018, 0.018, L)); rope.putM(M4);
      }
      rope.end();
      // lock-on marker
      const P0 = S.players[me], lq = P0?.alive && P0.m?.lk >= 0 ? S.players[P0.m.lk] : null;
      lockM.visible = !!lq?.alive;
      if (lockM.visible) { lockM.position.set(lq.x, lq.y + lq.h + 0.45 + Math.sin(t * 5) * 0.04, lq.z); lockM.quaternion.copy(V.cam.quaternion); lockM.rotateZ(t * 1.5); }
      // markers
      for (const k in MK) MK[k].begin();
      for (const q of S.def.markers?.(S, me) || []) {
        C.set(q.c || '#ffd25a');
        if (q.kind === 'scroll') { MK.scroll.put(q.x, q.y + 0.7 + Math.sin(t * 2 + q.x) * 0.08, q.z, t * 1.2); MK.beam.put(q.x, q.y, q.z, 0, 0.6, 3.5, 0.6, C.r * 0.6, C.g * 0.6, C.b * 0.6); }
        else if (q.kind === 'zone') { const r = q.r || 3; MK.zone.put(q.x, q.y + 0.05, q.z, 0, r, 1, r, C.r, C.g, C.b); MK.fill.put(q.x, q.y + 0.04, q.z, 0, r * Math.max(0.02, q.p ?? 1), 1, r * Math.max(0.02, q.p ?? 1), C.r, C.g, C.b); }
        else if (q.kind === 'exit') { MK.beam.put(q.x, q.y, q.z, 0, q.r || 1.6, 5, q.r || 1.6, C.r * 0.8, C.g * 0.8, C.b * 0.8); MK.zone.put(q.x, q.y + 0.05, q.z, 0, q.r || 1.6, 1, q.r || 1.6, C.r, C.g, C.b); }
        else if (q.kind === 'gong') { MK.post.put(q.x - 0.65, q.y, q.z, q.yaw || 0, 1, 2.1, 1); MK.post.put(q.x + 0.65, q.y, q.z, q.yaw || 0, 1, 2.1, 1); MK.gong.put(q.x, q.y + 1.2 + (q.hit ? Math.sin(t * 30) * 0.03 : 0), q.z, q.yaw || 0); }
        else if (q.kind === 'cone') { const r = q.r || 12, k = 0.6 + Math.min(1, q.p || 0) * 0.9; MK.cone.put(q.x, q.y + 0.07, q.z, q.yaw || 0, r * (q.fov || 1), 1, r, C.r * k, C.g * k, C.b * k); }
        else if (q.kind === 'flag') { MK.post.put(q.x, q.y, q.z, 0, 1, 3.6, 1); MK.cloth.put(q.x + 0.06, q.y + 3.5, q.z, q.yaw ?? t * 0.3, 1, 1, 1, C.r, C.g, C.b, 0, Math.sin(t * 2 + q.x) * 0.05); }
      }
      for (const k in MK) MK[k].end();
      // first-person blade
      updateVM(V, dt, t);
      // overlay
      if (ui) updateUI(V);
    },
    onEvent(V, e) {
      const P = V.parts, me = V.me, at = (x, z) => soundAt(V, x, z);
      if (e.k === 'kill') {
        const q = S.players[e.v]; if (!q?.m) return;
        const smoke = kitOf(q).style === 'ninja';
        const a = { ...anim[e.v], kneel: 0, trail: [] };
        ghosts.push({ p: { ...q, m: { ...q.m, act: 0, blk: 0 }, x: e.x, y: e.y, z: e.z, alive: true }, a, col: V.colors[e.v].clone(), t: 0, T: smoke ? 0.9 : 1.5, smoke });
        const [v, pn] = at(e.x, e.z);
        if (smoke) {
          C.set('#cfd2d6'); P.burst(e.x, e.y + 1, e.z, 40, C, 2.2, 0.55, 1.6, 0.8); C.set('#8f939a'); P.burst(e.x, e.y + 0.5, e.z, 24, C, 1.5, 0.7, 2.0, 0.5);
          if (v > 0.03) msfx.poof(pn);
        } else if (v > 0.03) setTimeout(() => msfx.petals(pn), 700);
        return;
      }
      if (e.k === 'hit' && e.v >= 0 && anim[e.v]) { anim[e.v].flash = 0.1; return; }
      if (e.k !== 'mel') return;
      const p = S.players[e.p];
      switch (e.t) {
        case 'sw': { if (!p) break; const [v, pn] = at(p.x, p.z); if (v > 0.03) msfx.swish(e.a === 2, v, pn); break; }
        case 'blk': case 'pblk': {
          C.set('#ffe9a8'); P.burst(e.x, e.y, e.z, 14, C, 5, 0.045, 0.25, -9); C.set('#ffffff'); P.burst(e.x, e.y, e.z, 4, C, 2, 0.12, 0.08, 0);
          V.flashes.push({ x: e.x, y: e.y, z: e.z, t: 0.06, s: 0.45 });
          const [v, pn] = at(e.x, e.z); if (v > 0.03) msfx.steel(v, pn);
          break;
        }
        case 'par': {
          C.set('#bfe4ff'); P.burst(e.x, e.y, e.z, 26, C, 6, 0.05, 0.35, -6); C.set('#ffffff'); P.burst(e.x, e.y, e.z, 6, C, 1.5, 0.22, 0.12, 0);
          V.flashes.push({ x: e.x, y: e.y, z: e.z, t: 0.1, s: 0.9 });
          V.rings.push({ x: e.x, y: e.y - 0.6, z: e.z, t: 0, T: 0.45, r: 2.2, c: new THREE.Color('#9fd8ff') });
          if (e.p === me || e.v === me) V.shake = Math.max(V.shake, 0.25);
          msfx.parry(at(e.x, e.z)[1]);
          break;
        }
        case 'brk': { C.set('#ffb070'); P.burst(e.x, e.y, e.z, 20, C, 4, 0.06, 0.4, -6); msfx.brk(at(e.x, e.z)[1]); if (e.v === me) V.shake = Math.max(V.shake, 0.4); break; }
        case 'clang': { C.set('#ffe0a0'); P.burst(e.x, e.y, e.z, 10, C, 4, 0.04, 0.2, -9); if (e.p === me) { msfx.steel(0.7, 0); V.shake = Math.max(V.shake, 0.15); } break; }
        case 'hit': {
          const [v, pn] = at(e.x, e.z);
          C.set('#ffffff'); P.burst(e.x, e.y, e.z, e.a >= 2 ? 10 : 5, C, 4, 0.035, 0.15, -4);
          if (v > 0.03) msfx.thud(v, pn, e.a >= 2);
          if (e.v === me) V.shake = Math.max(V.shake, e.a >= 2 ? 0.45 : 0.2);
          break;
        }
        case 'phit': { const [v, pn] = at(e.x, e.z); if (v > 0.03) msfx.thud(v * 0.7, pn); break; }
        case 'kiai': { if (!p) break; V.rings.push({ x: p.x, y: p.y + 0.08, z: p.z, t: 0, T: 0.5, r: 2.6, c: new THREE.Color('#ff6a4a') }); msfx.kiai(at(p.x, p.z)[1]); break; }
        case 'dg': { C.set('#b8a888'); P.burst(e.x, e.y + 0.1, e.z, 10, C, 2, 0.14, 0.5, 1); if (p) { const [v, pn] = at(p.x, p.z); if (v > 0.03) msfx.whoosh(v, pn); } break; }
        case 'dj': case 'wall': { if (!p) break; C.set('#dddddd'); P.burst(p.x, p.y + 0.1, p.z, 8, C, 1.5, 0.12, 0.4, 1); if (e.p === me) msfx.whoosh(0.6, 0); break; }
        case 'thr': { if (!p) break; const [v, pn] = at(p.x, p.z); if (v > 0.03) msfx.throw(e.kind, pn); break; }
        case 'stick': { C.set('#c8b89a'); P.burst(e.x, e.y, e.z, 4, C, 1.5, 0.05, 0.3, -8); const [v, pn] = at(e.x, e.z); if (v > 0.1) msfx.stick(pn); break; }
        case 'hook': { if (e.p === me) msfx.rope(e.on === 1); break; }
        case 'td': { V.rings.push({ x: e.x, y: e.y + 0.05, z: e.z, t: 0, T: 0.5, r: 1.4, c: new THREE.Color('#d8c8ff') }); const [v, pn] = at(e.x, e.z); if (v > 0.03) msfx.takedown(pn); break; }
        case 'stance': if (e.p === me) msfx.stance(); break;
        case 'ex': if (e.p === me) msfx.exhausted(); break;
        case 'fnt': if (e.p === me) msfx.whoosh(0.4, 0); break;
        case 'gong': case 'alarm': msfx.gong(1); break;
        case 'round': msfx.gong(0.7); break;
        case 'pick': if (e.p === me) msfx.pickup(); break;
        // samurai modes: a gate gives way (splinters, the gong), a wave or a gang leader arrives, the keep falls
        case 'gate': { C.set('#a07850'); P.burst(e.x, e.y, e.z, 40, C, 6, 0.12, 0.9, -9); msfx.brk(at(e.x, e.z)[1]); msfx.gong(0.8); V.shake = Math.max(V.shake, 0.3); break; }
        case 'keep': msfx.gong(1); break;
        case 'boss': msfx.kiai(0); break;
      }
    },
    dispose() {
      removeEventListener('keydown', onKey);
      scene.remove(group); view.vmScene.remove(vm);
      ui?.el.remove(); hudEl?.classList.remove('mel');
    },
  };

  function petal(V, x, y, z, n) { C.set(Math.random() < 0.5 ? '#f7b8cf' : '#ffe1ea'); V.parts.burst(x, y, z, n, C, 1.2, 0.07, 1.6, -1.1); }
  function soundAt(V, x, z) {
    const L = V.camState, dx = x - L.x, dz = z - L.z, d = Math.hypot(dx, dz);
    const v = Math.max(0, 1 - d / 40) ** 1.3, p = d < 0.5 ? 0 : Math.max(-1, Math.min(1, (dx * Math.cos(L.yaw) - dz * Math.sin(L.yaw)) / d));
    return [v, p * 0.8];
  }
  function updateVM(V, dt, t) {
    const p = S.players[V.me];
    const show = V.fp && p?.alive && p.m;
    vm.visible = !!show; if (!show) return;
    const a = anim[V.me], w = weaponOf(p), cs = V.camState;
    // the blade in camera space: the world pose relative to the eye, turned by -yaw, -pitch
    const o = pose(p, a, PO), ey = cs.y, cyw = Math.cos(cs.yaw), syw = Math.sin(cs.yaw), cp = Math.cos(cs.pitch), sp = Math.sin(cs.pitch);
    const loc = (x, y, z) => { const dx = x - cs.x, dy = y - ey, dz = z - cs.z; const lx = dx * cyw - dz * syw, lz = dx * syw + dz * cyw; return [lx, dy * cp - lz * sp, dy * sp + lz * cp]; };
    const bob = Math.sin(a.ph * 2) * 0.01 * a.walk;
    const off = [0.1, -0.3 + bob, 0.05];
    const blade = w.type === 'blade';
    vmBlade.visible = blade && !w.thrust && w.id !== 'bastone'; vmGrip.visible = vmBlade.visible; vmTsuba.visible = vmBlade.visible;
    vmShaft.visible = blade && !vmBlade.visible; vmBow.visible = w.type === 'bow'; vmItem.visible = w.type === 'throw'; vmHand.visible = true;
    if (blade) {
      const h = loc(o.hx, o.hy, o.hz), tp = loc(o.tx, o.ty, o.tz);
      for (let k = 0; k < 3; k++) { h[k] += off[k]; tp[k] += off[k]; }
      const d = new THREE.Vector3(tp[0] - h[0], tp[1] - h[1], tp[2] - h[2]), L = d.length(); d.normalize();
      Q.setFromUnitVectors(UP, d);
      for (const mm of [vmBlade, vmGrip, vmTsuba, vmShaft]) mm.quaternion.copy(Q);
      vmBlade.position.set(...h); vmBlade.scale.set(1, L, 1);
      vmGrip.position.set(h[0] - d.x * 0.26, h[1] - d.y * 0.26, h[2] - d.z * 0.26); vmGrip.scale.set(1, 0.26, 1);
      vmTsuba.position.set(...h);
      vmShaft.position.set(h[0] - d.x * 0.6, h[1] - d.y * 0.6, h[2] - d.z * 0.6); vmShaft.scale.set(1, L + 0.6, 1);
      vmHand.position.set(h[0] - d.x * 0.1, h[1] - d.y * 0.1, h[2] - d.z * 0.1); vmHand.quaternion.copy(Q);
    } else if (w.type === 'bow') {
      const pull = p.m.draw > 0 ? Math.min(1, p.m.draw / (w.draw || 0.8)) : 0;
      vmBow.position.set(-0.08, -0.12, -0.55); vmBow.rotation.set(0, Math.PI / 2, 0.1);
      vmHand.position.set(0.05, -0.15, -0.5 + pull * 0.3); vmHand.rotation.set(0, 0, 0);
    } else {
      const thrown = p.m.cd > 0 ? Math.min(1, p.m.cd * 3) : 0;
      vmItem.position.set(0.2, -0.22 + thrown * 0.1, -0.42 - thrown * 0.2); vmItem.rotation.set(Math.PI / 2, 0, t * (thrown ? 20 : 0.5));
      vmHand.position.set(0.22, -0.26, -0.38); vmHand.rotation.set(0, 0, 0);
    }
    if (V.vmScene.environment !== V.scene.environment) V.vmScene.environment = V.scene.environment;
  }
  function updateUI(V) {
    const p = S.players[V.me], m = p?.m;
    ui.el.style.display = p?.alive && m ? '' : 'none';
    if (!p?.alive || !m) return;
    const K = kitOf(p);
    // stamina
    const st = Math.max(0, m.st) / MCFG.stMax;
    ui.stb.style.width = `${(st * 100).toFixed(1)}%`;
    ui.st.classList.toggle('ex', m.ex > 0); ui.st.classList.toggle('low', st < 0.25);
    // guard / stance
    const names = K.stances ? LINES.stance : LINES.free, cur = K.stances ? m.stance : m.guard;
    ui.pips.forEach((el, k) => { el.classList.toggle('on', k === cur && (K.stances || m.blk)); });
    ui.guard.classList.toggle('stance', !!K.stances); ui.guard.classList.toggle('up', !!m.blk);
    ui.gl.textContent = K.stances ? `Guardia ${names[cur]}` : m.blk ? `Parata ${names[cur]}` : '';
    // kiai window
    ui.ki.classList.toggle('on', m.ki > 0); ui.ki.textContent = K.kiai || 'Kiai';
    // weapons and ammo (rebuilt when they change)
    const key = `${K.id}|${m.w}|${K.weapons.map((id) => { const w = MELEE_WEAPONS[id]; return w.proj ? m.ammo[PROJECTILES[w.proj].ammo] ?? 0 : ''; }).join(',')}|${m.hkCd > 0 ? 1 : 0}`;
    if (key !== uiKey) {
      uiKey = key;
      ui.ws.innerHTML = K.weapons.map((id, k) => { const w = MELEE_WEAPONS[id], n = w.proj ? m.ammo[PROJECTILES[w.proj].ammo] ?? 0 : null; return `<span class="${k === m.w ? 'on' : ''}${n === 0 ? ' out' : ''}"><em>${k + 1}</em>${ICON[id] || '•'} ${w.name}${n != null ? ` <b>${n}</b>` : ''}</span>`; }).join('') + (K.grapple ? `<span class="hook${m.hkCd > 0 ? ' out' : ''}"><em>R</em>⚓ Rampino</span>` : '');
    }
    // incoming blows: enemies near me in their windup, on the side the blow will land
    const inc = [0, 0, 0];
    for (const q of S.players) {
      if (q === p || !q.alive || !q.m || (!S.ffa && q.team === p.team)) continue;
      if (q.m.act !== 1 || Math.hypot(q.x - p.x, q.z - p.z) > 4) continue;
      const qs = !!kitOf(q).stances, l = qs === !!K.stances ? q.m.line : qs ? [1, 0, 2][q.m.line] : [1, 0, 2][q.m.line];
      inc[l] = Math.max(inc[l], q.m.atk === 2 ? 2 : 1);
    }
    ui.inc.forEach((el, k) => { el.className = `mel-inc ${'ltr'[k]}${inc[k] ? ' on' + (inc[k] === 2 ? ' heavy' : '') : ''}`; });
    ui.dot.style.display = V.fp || !CAM.third ? 'none' : '';
  }
}

// ───────── map decorations (static)
function buildDeco(group, map, tier) {
  const D = map.deco || [], low = tier === 'low';
  if (!D.length) return;
  const count = (t) => D.filter((d) => d.t === t).length;
  const mat = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.75, ...o });
  const n = (t) => Math.max(1, count(t));
  const I = {
    ridge: new Inst(group, new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), mat('#ffffff'), n('ridge') + n('cap') * 1),
    stalk: new Inst(group, new THREE.CylinderGeometry(1, 1, 1, low ? 5 : 7).translate(0, 0.5, 0), mat('#8aa858', { roughness: 0.55 }), n('bam'), { shadow: tier === 'high' }),
    leaf: new Inst(group, new THREE.IcosahedronGeometry(1, 0), mat('#5f8a3e', { roughness: 0.9, flatShading: true }), n('bam') * 2),
    trunk: new Inst(group, new THREE.CylinderGeometry(0.14, 0.22, 1, 7).translate(0, 0.5, 0), mat('#5a4030'), n('tree') * 3, { shadow: tier === 'high' }),
    crown: new Inst(group, new THREE.IcosahedronGeometry(1, 1), mat('#ffffff', { roughness: 0.9, flatShading: true }), n('tree') * 4, { shadow: tier === 'high' }),
    glow: new Inst(group, new THREE.BoxGeometry(0.34, 0.26, 0.34), new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }), n('lan')),
    plan: new Inst(group, new THREE.SphereGeometry(0.22, 12, 8).scale(1, 1.35, 1), new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#ff9a50', emissiveIntensity: 1.4, roughness: 0.8 }), n('plan')),
    post: new Inst(group, new THREE.CylinderGeometry(0.2, 0.24, 1, 10).translate(0, 0.5, 0), mat('#c23a2c', { roughness: 0.5 }), n('torii') * 2 + n('flag')),
    beam: new Inst(group, new THREE.BoxGeometry(1, 1, 1), mat('#c23a2c', { roughness: 0.5 }), n('torii') * 2),
    cloth: new Inst(group, new THREE.BoxGeometry(0.6, 2.2, 0.03).translate(0.32, -1.1, 0), mat('#ffffff', { side: THREE.DoubleSide }), n('flag')),
  };
  for (const k in I) I[k].begin();
  const tint = (m, k = 1) => { const md = map.mats?.[m]; C.set(md ? md[0] : '#4b5260'); return [C.r * k, C.g * k, C.b * k]; };
  for (const d of D) {
    if (d.t === 'ridge') { const c = tint(d.m, 0.75); I.ridge.put((d.x0 + d.x1) / 2, d.y, (d.z0 + d.z1) / 2, 0, d.x1 - d.x0, 0.26, d.z1 - d.z0, ...c); }
    else if (d.t === 'cap') { const c = tint('tegole', 0.85); I.ridge.put((d.x0 + d.x1) / 2, d.y, (d.z0 + d.z1) / 2, 0, d.x1 - d.x0 + 0.3, 0.18, d.z1 - d.z0 + 0.3, ...c); }
    else if (d.t === 'bam') {
      const g = 0.85 + ((d.x * 13.7 + d.z * 7.1) % 1) * 0.3;
      I.stalk.put(d.x, 0, d.z, 0, d.r, d.h, d.r, g * 0.9, g, g * 0.8, (d.x % 1 - 0.5) * 0.06, (d.z % 1 - 0.5) * 0.06);
      if (!low || (d.x * 7 + d.z) % 3 < 1) for (let k = 0; k < 2; k++) I.leaf.put(d.x + (k - 0.5) * 0.4, d.h * (0.82 + k * 0.12), d.z, d.x + k, 0.7, 0.35, 0.7);
    } else if (d.t === 'tree') {
      const s = d.s || 1; C.set(d.c || '#f2b6c8');
      I.trunk.put(d.x, 0, d.z, 0, s, 2.6 * s, s);
      for (let k = 0; k < (low ? 2 : 4); k++) { const a = k * 2.1 + d.x, r = 0.6 * s; I.crown.put(d.x + Math.cos(a) * r * (k ? 1 : 0), (2.7 + (k ? 0.2 : 0.6)) * s, d.z + Math.sin(a) * r * (k ? 1 : 0), a, 1.1 * s, 0.85 * s, 1.1 * s, C.r, C.g, C.b); }
    } else if (d.t === 'lan') I.glow.put(d.x, d.y, d.z, 0, 1, 1, 1, map.night ? 3 : 1.4, map.night ? 2.2 : 1.2, map.night ? 1.2 : 0.8);
    else if (d.t === 'plan') { C.set(d.c || '#e04a3a'); I.plan.put(d.x, d.y, d.z, 0, 1, 1, 1, C.r, C.g, C.b); }
    else if (d.t === 'torii') {
      const w = d.w || 4, h = d.h || 4.2, ax = d.ax === 'z';
      for (const s of [-1, 1]) I.post.put(d.x + (ax ? 0 : s * w / 2), 0, d.z + (ax ? s * w / 2 : 0), 0, 1, h, 1);
      I.beam.put(d.x, h + 0.15, d.z, ax ? Math.PI / 2 : 0, w + 1.6, 0.3, 0.45); I.beam.put(d.x, h - 0.6, d.z, ax ? Math.PI / 2 : 0, w + 0.4, 0.22, 0.3);
    } else if (d.t === 'flag') { C.set(d.c || '#ffffff'); I.post.put(d.x, 0, d.z, 0, 0.3, d.h || 4, 0.3, 0.35, 0.25, 0.18); I.cloth.put(d.x + 0.05, (d.h || 4) - 0.2, d.z, d.yaw || 0, 1, 1, 1, C.r, C.g, C.b); }
  }
  for (const k in I) I[k].end();
}
export { KITS };
