// Botti — procedural low-poly toy models: the four wind-up Botti, the adventure critters and bosses, bombs,
// power-up icons and the board themes (a toy box on a table). Flat-shaded, chunky, no textures but a few canvas icons.
import * as THREE from 'three';
import { CHARS, ITEMS } from './meta.js';

// themes: battle arenas use one each, adventure worlds one each
export const THEMES = {
  classica: { bg: '#9fd3ee', table: '#d9b98c', rim: '#6b4b34', floorA: '#8fcf5a', floorB: '#82c24e', wall: '#6f7c96', wallTop: '#9aa8c4', crate: '#d19a4e', band: '#8a5a22', lid: '#f2c46b' },
  giardino: { bg: '#a9e3c9', table: '#c9a77a', rim: '#5a4030', floorA: '#9ad26a', floorB: '#8cc45e', wall: '#3f8a4c', wallTop: '#67b46f', crate: '#e07a5f', band: '#9b4a35', lid: '#ffb199' },
  croce: { bg: '#f4d9b0', table: '#b88d5e', rim: '#4b3022', floorA: '#e3c48f', floorB: '#d8b780', wall: '#a2523f', wallTop: '#d0785f', crate: '#7c5a3a', band: '#4a321c', lid: '#c49a6a' },
  isole: { bg: '#8fd6f0', table: '#e6cf9c', rim: '#2f6d8a', floorA: '#f0dca0', floorB: '#e6d090', wall: '#3a8fb8', wallTop: '#6cc2e6', crate: '#c27b3a', band: '#7a4518', lid: '#ffcf80' },
  aperta: { bg: '#cdb8f0', table: '#bfa6d8', rim: '#4d3a6e', floorA: '#e9e2f5', floorB: '#ddd4ee', wall: '#7a5fb0', wallTop: '#a68ce0', crate: '#f2a03d', band: '#a35f12', lid: '#ffd27a' },
  fabbrica: { bg: '#b9c2cc', table: '#8d939c', rim: '#3a3f47', floorA: '#9aa3ad', floorB: '#8f98a3', wall: '#4b5563', wallTop: '#f2b134', crate: '#7f8fa3', band: '#4a5668', lid: '#c9d3df' },
  ghiaccio: { bg: '#cfe9ff', table: '#e8f4ff', rim: '#5d86b5', floorA: '#e6f3ff', floorB: '#d6ebfb', wall: '#6fa8dc', wallTop: '#b5dcff', crate: '#a9d8f5', band: '#5e9ccc', lid: '#ffffff', ice: true },
  vulcano: { bg: '#3b2430', table: '#2a1a22', rim: '#170d12', floorA: '#5c4148', floorB: '#523940', wall: '#2d2327', wallTop: '#ff6a2a', crate: '#7a5a4a', band: '#3e2a20', lid: '#ff9b5a', night: true },
};
export const WORLD_THEME = ['giardino', 'fabbrica', 'ghiaccio', 'vulcano'];

const matCache = new Map();
export const lam = (color, o = {}) => { const k = color + JSON.stringify(o); let m = matCache.get(k); if (!m) { m = new THREE.MeshLambertMaterial({ color, flatShading: true, ...o }); matCache.set(k, m); } return m; };
const mesh = (geo, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; return m; };
const shade = (hex, k) => { const c = new THREE.Color(hex); c.offsetHSL(0, 0, k); return '#' + c.getHexString(); };

// ───────── the Botti: round tin body, big eyes, wind-up key, little feet, a hat per character.
// Faces +z (towards the camera) at rotation 0. Returns { g, body, key, feet, mats }
export function makeBot(ci) {
  const C = CHARS[ci % CHARS.length];
  const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
  const main = new THREE.MeshLambertMaterial({ color: C.color, flatShading: true }), belly = new THREE.MeshLambertMaterial({ color: shade(C.color, 0.18), flatShading: true });
  const acc = new THREE.MeshLambertMaterial({ color: C.accent, flatShading: true }), dark = lam('#262a33'), white = lam('#ffffff');
  const torso = mesh(new THREE.IcosahedronGeometry(0.3, 1), main, 0, 0.36, 0); torso.scale.set(1, 0.92, 0.95); body.add(torso);
  const tum = mesh(new THREE.IcosahedronGeometry(0.2, 1), belly, 0, 0.32, 0.13); tum.scale.set(1, 0.9, 0.55); body.add(tum);
  for (const s of [-1, 1]) {
    const eye = mesh(new THREE.SphereGeometry(0.085, 10, 8), white, s * 0.11, 0.46, 0.23); eye.scale.z = 0.6; body.add(eye);
    const pup = mesh(new THREE.SphereGeometry(0.042, 8, 6), dark, s * 0.11, 0.465, 0.28); body.add(pup);
    const arm = mesh(new THREE.CapsuleGeometry(0.045, 0.1, 3, 6), acc, s * 0.31, 0.32, 0.02); arm.rotation.z = s * 0.7; body.add(arm);
  }
  // wind-up key on the back
  const key = new THREE.Group(); key.position.set(0, 0.42, -0.3);
  key.add(mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.14, 6).rotateX(Math.PI / 2), lam('#c9a64a'), 0, 0, -0.05));
  for (const s of [-1, 1]) key.add(mesh(new THREE.BoxGeometry(0.1, 0.12, 0.025), lam('#e6c25a'), s * 0.06, 0, -0.12));
  body.add(key);
  // hats
  if (C.hat === 'cresta') for (let i = 0; i < 3; i++) { const c = mesh(new THREE.ConeGeometry(0.06, 0.16, 5), acc, 0, 0.66, 0.08 - i * 0.1); c.rotation.x = -0.3 + i * 0.25; body.add(c); }
  if (C.hat === 'antenne') for (const s of [-1, 1]) { const a = mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.22, 5), dark, s * 0.09, 0.72, 0); a.rotation.z = -s * 0.35; body.add(a); body.add(mesh(new THREE.SphereGeometry(0.045, 8, 6), new THREE.MeshBasicMaterial({ color: '#fff27a' }), s * 0.13, 0.83, 0)); }
  if (C.hat === 'foglia') { const l = mesh(new THREE.ConeGeometry(0.11, 0.3, 4), acc, 0.04, 0.74, -0.02); l.rotation.z = -0.5; l.scale.z = 0.35; body.add(l); body.add(mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.1, 5), lam('#6b4a2a'), 0, 0.66, 0)); }
  if (C.hat === 'fiocco') { for (const s of [-1, 1]) { const b = mesh(new THREE.ConeGeometry(0.09, 0.16, 4), acc, s * 0.09, 0.66, -0.02); b.rotation.z = s * Math.PI / 2; body.add(b); } body.add(mesh(new THREE.SphereGeometry(0.045, 8, 6), acc, 0, 0.66, -0.02)); }
  const feet = [-1, 1].map((s) => { const f = mesh(new THREE.BoxGeometry(0.13, 0.08, 0.18), dark, s * 0.12, 0.05, 0.02); g.add(f); return f; });
  return { g, body, key, feet, mats: [main, belly, acc] };
}

// ───────── adventure critters and bosses. Returns { g, body, parts[], mats }
export function makeCritter(type, color, boss = false) {
  const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
  const main = new THREE.MeshLambertMaterial({ color, flatShading: true, transparent: type === 'nebbia', opacity: type === 'nebbia' ? 0.78 : 1 });
  const dark = lam('#262a33'), white = lam('#ffffff'), parts = [];
  const eyes = (y, z, sp = 0.1, r = 0.07) => { for (const s of [-1, 1]) { body.add(mesh(new THREE.SphereGeometry(r, 8, 6), white, s * sp, y, z)); body.add(mesh(new THREE.SphereGeometry(r * 0.5, 6, 5), dark, s * sp, y, z + r * 0.6)); } };
  if (type === 'gnocco') {
    const b = mesh(new THREE.IcosahedronGeometry(0.28, 1), main, 0, 0.3, 0); b.scale.set(1, 0.8, 1); body.add(b);
    const spring = mesh(new THREE.TorusGeometry(0.12, 0.03, 5, 10).rotateX(Math.PI / 2), lam('#b0b6c2'), 0, 0.08, 0); body.add(spring); parts.push(spring);
    eyes(0.36, 0.2);
  } else if (type === 'zampa') {
    body.add(mesh(new THREE.IcosahedronGeometry(0.2, 0), main, 0, 0.26, 0));
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2 + 0.3, l = mesh(new THREE.BoxGeometry(0.3, 0.04, 0.04), dark, Math.cos(a) * 0.2, 0.16, Math.sin(a) * 0.2); l.rotation.y = -a; l.rotation.z = 0.5; body.add(l); parts.push(l); }
    eyes(0.32, 0.15, 0.07, 0.06);
  } else if (type === 'segugio') {
    const b = mesh(new THREE.BoxGeometry(0.34, 0.24, 0.46), main, 0, 0.26, 0); body.add(b);
    body.add(mesh(new THREE.BoxGeometry(0.28, 0.24, 0.24), main, 0, 0.42, 0.22));
    for (const s of [-1, 1]) { const e = mesh(new THREE.BoxGeometry(0.06, 0.18, 0.12), dark, s * 0.16, 0.44, 0.2); e.rotation.z = s * 0.3; body.add(e); parts.push(e); }
    body.add(mesh(new THREE.SphereGeometry(0.05, 6, 5), dark, 0, 0.42, 0.36));
    for (const [x, z] of [[-0.12, -0.15], [0.12, -0.15], [-0.12, 0.15], [0.12, 0.15]]) body.add(mesh(new THREE.BoxGeometry(0.08, 0.14, 0.08), dark, x, 0.07, z));
    eyes(0.5, 0.33, 0.08, 0.05);
  } else if (type === 'nebbia') {
    const b = mesh(new THREE.ConeGeometry(0.3, 0.6, 7, 1, true), main, 0, 0.36, 0); b.rotation.x = Math.PI; body.add(b);
    body.add(mesh(new THREE.SphereGeometry(0.3, 8, 6, 0, Math.PI * 2, 0, Math.PI / 2), main, 0, 0.58, 0));
    eyes(0.6, 0.24, 0.1, 0.06);
  } else if (type === 'corazza') {
    const sh = mesh(new THREE.SphereGeometry(0.32, 9, 6, 0, Math.PI * 2, 0, Math.PI / 2), main, 0, 0.12, 0); sh.scale.set(1, 0.9, 1.2); body.add(sh);
    body.add(mesh(new THREE.BoxGeometry(0.02, 0.3, 0.7), dark, 0, 0.28, 0));
    body.add(mesh(new THREE.SphereGeometry(0.14, 8, 6), dark, 0, 0.2, 0.36));
    for (const s of [-1, 1]) { const h = mesh(new THREE.ConeGeometry(0.03, 0.16, 4), dark, s * 0.06, 0.3, 0.46); h.rotation.x = 1.2; body.add(h); }
    eyes(0.25, 0.44, 0.07, 0.04);
  } else if (type === 'cavolo') {
    const b = mesh(new THREE.IcosahedronGeometry(0.55, 1), main, 0, 0.6, 0); body.add(b);
    for (let i = 0; i < 7; i++) { const a = (i / 7) * Math.PI * 2, lf = mesh(new THREE.SphereGeometry(0.32, 6, 4, 0, Math.PI), lam(shade(color, -0.12)), Math.cos(a) * 0.38, 0.45, Math.sin(a) * 0.38); lf.rotation.y = -a + Math.PI / 2; lf.rotation.x = -0.5; body.add(lf); }
    for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2, c = mesh(new THREE.ConeGeometry(0.07, 0.22, 4), lam('#ffd23f'), Math.cos(a) * 0.2, 1.2, Math.sin(a) * 0.2); body.add(c); }
    eyes(0.75, 0.45, 0.18, 0.11);
  } else if (type === 'pressa') {
    body.add(mesh(new THREE.BoxGeometry(1.1, 0.5, 1.0), main, 0, 0.3, 0));
    const pis = mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.7, 10), lam('#c7ccd6'), 0, 0.85, 0); body.add(pis); parts.push(pis);
    body.add(mesh(new THREE.BoxGeometry(1.2, 0.12, 1.1), lam('#f2b134'), 0, 1.22, 0));
    for (let i = -2; i <= 2; i++) body.add(mesh(new THREE.BoxGeometry(0.12, 0.08, 0.02), dark, i * 0.2, 0.4, 0.51));
    eyes(0.5, 0.52, 0.25, 0.1);
  } else if (type === 'pinguotto') {
    const b = mesh(new THREE.IcosahedronGeometry(0.5, 1), main, 0, 0.55, 0); b.scale.set(0.9, 1.15, 0.9); body.add(b);
    const bel = mesh(new THREE.IcosahedronGeometry(0.38, 1), white, 0, 0.5, 0.16); bel.scale.set(0.9, 1.1, 0.7); body.add(bel);
    const beak = mesh(new THREE.ConeGeometry(0.1, 0.25, 5), lam('#ffb02e'), 0, 0.8, 0.48); beak.rotation.x = Math.PI / 2; body.add(beak);
    for (const s of [-1, 1]) { const w = mesh(new THREE.BoxGeometry(0.08, 0.45, 0.3), main, s * 0.48, 0.55, 0); w.rotation.z = s * 0.3; body.add(w); parts.push(w); }
    body.add(mesh(new THREE.CylinderGeometry(0.3, 0.35, 0.2, 8), lam('#ff4d6d'), 0, 1.15, 0));
    eyes(0.92, 0.36, 0.14, 0.08);
  } else if (type === 'magmone') {
    const pot = mesh(new THREE.CylinderGeometry(0.6, 0.5, 0.75, 9), lam('#2d2327'), 0, 0.42, 0); body.add(pot);
    const lava = mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.06, 9), new THREE.MeshBasicMaterial({ color: '#ffb23a' }), 0, 0.8, 0); body.add(lava); parts.push(lava);
    for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2 + 0.4; body.add(mesh(new THREE.IcosahedronGeometry(0.12, 0), main, Math.cos(a) * 0.3, 0.9, Math.sin(a) * 0.3)); }
    for (const s of [-1, 1]) body.add(mesh(new THREE.TorusGeometry(0.12, 0.04, 5, 8), lam('#4a3a40'), s * 0.62, 0.6, 0));
    eyes(0.55, 0.58, 0.2, 0.1);
  }
  if (boss) g.scale.setScalar(1.0);
  return { g, body, parts, mats: [main] };
}

// ───────── bomb: a dark round bomb with a band in the owner's colour, a fuse and a spark
export function makeBomb() {
  const g = new THREE.Group();
  const shell = mesh(new THREE.IcosahedronGeometry(0.3, 1), new THREE.MeshLambertMaterial({ color: '#2b2e3a', flatShading: true, emissive: '#ff3010', emissiveIntensity: 0 }), 0, 0.3, 0);
  const band = mesh(new THREE.TorusGeometry(0.29, 0.045, 5, 14).rotateX(Math.PI / 2), new THREE.MeshLambertMaterial({ color: '#ffffff', flatShading: true }), 0, 0.3, 0);
  const cap = mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.09, 8), lam('#7c8294'), 0, 0.6, 0);
  const fuse = mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.14, 5), lam('#d9c39a'), 0.03, 0.69, 0); fuse.rotation.z = -0.4;
  const spark = new THREE.Mesh(new THREE.SphereGeometry(0.06, 6, 5), new THREE.MeshBasicMaterial({ color: '#ffe27a' })); spark.position.set(0.06, 0.77, 0);
  const led = new THREE.Mesh(new THREE.SphereGeometry(0.05, 6, 5), new THREE.MeshBasicMaterial({ color: '#ff3b6b' })); led.position.set(0, 0.36, 0.29); led.visible = false;
  g.add(shell, band, cap, fuse, spark, led);
  return { g, shell, band, spark, led };
}

// ───────── power-up icons (canvas sprites)
const iconCache = new Map();
export function itemTexture(it) {
  if (iconCache.has(it)) return iconCache.get(it);
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
  const I = ITEMS[it];
  x.fillStyle = '#fff'; x.beginPath(); x.roundRect(8, 8, 112, 112, 26); x.fill();
  x.fillStyle = I.color; x.beginPath(); x.roundRect(16, 16, 96, 96, 20); x.fill();
  x.strokeStyle = '#ffffff'; x.fillStyle = '#ffffff'; x.lineWidth = 9; x.lineCap = 'round'; x.lineJoin = 'round';
  if (it === 1) { x.fillStyle = '#1d2030'; x.beginPath(); x.arc(60, 70, 28, 0, 7); x.fill(); x.strokeStyle = '#ffe27a'; x.beginPath(); x.moveTo(76, 48); x.quadraticCurveTo(86, 34, 96, 36); x.stroke(); x.fillStyle = '#fff'; x.font = 'bold 38px sans-serif'; x.fillText('+', 46, 84); }
  if (it === 2) { x.fillStyle = '#fff3b0'; x.beginPath(); x.moveTo(64, 22); x.bezierCurveTo(98, 56, 92, 104, 64, 106); x.bezierCurveTo(36, 104, 30, 70, 50, 52); x.bezierCurveTo(52, 66, 58, 70, 62, 72); x.bezierCurveTo(58, 52, 60, 36, 64, 22); x.fill(); }
  if (it === 3) { x.beginPath(); x.moveTo(30, 84); x.lineTo(96, 84); x.lineTo(96, 70); x.lineTo(64, 62); x.lineTo(56, 40); x.lineTo(36, 40); x.closePath(); x.fill(); x.strokeStyle = '#ffffff'; for (let i = 0; i < 3; i++) { x.beginPath(); x.moveTo(26, 96 + i * 0); x.stroke(); } x.lineWidth = 6; x.beginPath(); x.moveTo(40, 98); x.lineTo(46, 104); x.lineTo(52, 98); x.lineTo(58, 104); x.lineTo(64, 98); x.lineTo(70, 104); x.lineTo(76, 98); x.stroke(); }
  if (it === 4) { x.beginPath(); x.moveTo(36, 30); x.lineTo(54, 30); x.lineTo(56, 74); x.lineTo(92, 78); x.lineTo(92, 98); x.lineTo(36, 98); x.closePath(); x.fill(); x.fillStyle = '#1d2030'; x.beginPath(); x.arc(100, 46, 12, 0, 7); x.fill(); }
  if (it === 5) { x.beginPath(); x.roundRect(42, 40, 44, 70, 10); x.fill(); x.fillStyle = I.color; x.beginPath(); x.arc(64, 62, 10, 0, 7); x.fill(); x.strokeStyle = '#fff'; x.lineWidth = 6; x.beginPath(); x.moveTo(64, 40); x.lineTo(64, 22); x.stroke(); x.beginPath(); x.arc(64, 22, 14, Math.PI * 1.2, Math.PI * 1.8); x.stroke(); }
  if (it === 6) { x.fillStyle = '#3a6fd8'; x.beginPath(); x.moveTo(64, 24); x.lineTo(98, 36); x.quadraticCurveTo(96, 86, 64, 106); x.quadraticCurveTo(32, 86, 30, 36); x.closePath(); x.fill(); x.strokeStyle = '#fff'; x.stroke(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; iconCache.set(it, t); return t;
}
export function softTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d');
  const g = x.createRadialGradient(32, 32, 2, 32, 32, 30); g.addColorStop(0, 'rgba(0,0,0,0.55)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64); const t = new THREE.CanvasTexture(c); return t;
}
export function checkerTexture(a, b) {
  const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d');
  x.fillStyle = a; x.fillRect(0, 0, 64, 64); x.fillStyle = b; x.fillRect(0, 0, 32, 32); x.fillRect(32, 32, 32, 32);
  x.fillStyle = 'rgba(255,255,255,0.06)'; x.fillRect(0, 0, 64, 2); x.fillRect(0, 0, 2, 64);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.NearestFilter; t.colorSpace = THREE.SRGBColorSpace; return t;
}
