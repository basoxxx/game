// Cingoli — procedural toy-like models: tanks (one look per archetype), pickup icons, board themes.
import * as THREE from 'three';
import { PICKS } from './meta.js';

// Board themes: a toy diorama on a table. Campaign rooms use one per six rooms.
export const THEMES = [
  { id: 'prato', name: 'Prato', bg: '#8ec9e8', floorA: '#7fb84a', floorB: '#72ab40', wall: '#5a6678', wallTop: '#8a98ac', crate: '#c98a3f', crateBand: '#7a4d1c', crateEdge: '#ffe27a', rim: '#5b4636', table: '#d8b98a' },
  { id: 'legno', name: 'Legno', bg: '#e9d6b4', floorA: '#d9a866', floorB: '#cc9a58', wall: '#6e4528', wallTop: '#a0714a', crate: '#8f5a2c', crateBand: '#5a3512', crateEdge: '#ffd23f', rim: '#4b3022', table: '#b7936a' },
  { id: 'sabbia', name: 'Sabbia', bg: '#7fd3e8', floorA: '#e6c887', floorB: '#dcbb77', wall: '#c4503c', wallTop: '#ec806a', crate: '#6a4c2e', crateBand: '#3e2a14', crateEdge: '#ffcf66', rim: '#8b6b3b', table: '#e8c98a' },
  { id: 'neve', name: 'Neve', bg: '#8fb1d8', floorA: '#a3bddb', floorB: '#94b1d2', wall: '#3f6a98', wallTop: '#7aa6d6', crate: '#d98b3a', crateBand: '#8a4f17', crateEdge: '#fff1b8', rim: '#46607d', table: '#c8dcf0' },
  { id: 'notte', name: 'Notte', bg: '#1b1840', floorA: '#3a3470', floorB: '#322d64', wall: '#e0529a', wallTop: '#ff86c3', crate: '#58d0ff', crateBand: '#1f7aa8', crateEdge: '#c8f6ff', rim: '#15122e', table: '#221d4a', night: true },
];
export const themeFor = (key) => THEMES[((key % THEMES.length) + THEMES.length) % THEMES.length];

const matCache = new Map();
export const lam = (color, o = {}) => { const k = color + JSON.stringify(o); let m = matCache.get(k); if (!m) { m = new THREE.MeshLambertMaterial({ color, flatShading: true, ...o }); matCache.set(k, m); } return m; };

const box = (w, h, d, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.castShadow = true; return m; };
const cyl = (rt, rb, h, seg, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat); m.position.set(x, y, z); m.castShadow = true; return m; };
const light = (hex, k) => { const c = new THREE.Color(hex); c.offsetHSL(0, 0, k); return '#' + c.getHexString(); };

// returns { g, tur, mats } — g faces +x; tur is the turret group (rotates independently); mats are the tintable body materials
export function makeTank(arche, color, accent, elite = false) {
  const g = new THREE.Group(), tur = new THREE.Group(), mats = [];
  const body = new THREE.MeshLambertMaterial({ color, flatShading: true }), dark = new THREE.MeshLambertMaterial({ color: accent || '#333', flatShading: true });
  const tread = new THREE.MeshLambertMaterial({ color: '#2b2c33', flatShading: true }), top = new THREE.MeshLambertMaterial({ color: light(color, 0.1), flatShading: true });
  mats.push(body, dark, tread, top);
  const long = arche === 'V' ? 0.98 : arche === 'R' ? 0.9 : 0.86, wide = arche === 'R' ? 0.66 : arche === 'V' ? 0.5 : 0.58;
  // hull + treads
  g.add(box(long, 0.22, wide, body, 0, 0.27, 0));
  g.add(box(long * 0.8, 0.07, wide * 0.8, top, 0, 0.4, 0));
  for (const s of [-1, 1]) {
    g.add(box(long + 0.1, 0.2, 0.17, tread, 0, 0.12, s * (wide / 2 + 0.06)));
    for (const e of [-1, 1]) { const w = cyl(0.12, 0.12, 0.18, 10, tread, e * long * 0.5, 0.12, s * (wide / 2 + 0.06)); w.rotation.x = Math.PI / 2; g.add(w); }
    g.add(box(long * 0.7, 0.05, 0.19, dark, 0, 0.23, s * (wide / 2 + 0.06)));
  }
  if (arche === 'V') { g.add(box(0.5, 0.025, 0.1, dark, -0.1, 0.405, 0)); }
  if (arche === 'R') { for (const s of [-1, 1]) g.add(box(0.5, 0.1, 0.1, dark, -0.1, 0.46, s * 0.26)); }
  if (arche === 'M') { const rack = cyl(0.17, 0.17, 0.07, 10, dark, -0.34, 0.47, 0); g.add(rack); g.add(cyl(0.1, 0.1, 0.08, 10, new THREE.MeshLambertMaterial({ color: '#ff3b3b', flatShading: true }), -0.34, 0.5, 0)); }
  if (arche === 'P') { const ant = cyl(0.012, 0.012, 0.5, 5, dark, -0.34, 0.65, 0.18); g.add(ant); g.add(new THREE.Mesh(new THREE.SphereGeometry(0.04, 6, 5), new THREE.MeshBasicMaterial({ color: '#ffe14d' }))); g.children[g.children.length - 1].position.set(-0.34, 0.92, 0.18); }
  // turret
  const tm = new THREE.MeshLambertMaterial({ color: light(color, 0.06), flatShading: true }); mats.push(tm);
  tur.position.y = 0.46;
  const baseR = arche === 'S' ? 0.3 : arche === 'R' ? 0.27 : 0.23;
  tur.add(cyl(baseR * 0.92, baseR, 0.16, 12, tm, 0, 0.08, 0));
  const dome = new THREE.Mesh(new THREE.SphereGeometry(baseR * 0.8, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), tm); dome.position.y = 0.16; dome.castShadow = true; tur.add(dome);
  const blen = arche === 'C' ? 0.78 : arche === 'R' ? 0.46 : arche === 'S' ? 0.5 : 0.58, brad = arche === 'R' ? 0.1 : arche === 'C' ? 0.04 : 0.058;
  const barrel = cyl(brad, brad * 1.15, blen, 10, dark, blen / 2 + 0.12, 0.12, 0); barrel.rotation.z = Math.PI / 2; tur.add(barrel);
  const tip = cyl(brad * 1.35, brad * 1.35, 0.07, 10, dark, blen + 0.12, 0.12, 0); tip.rotation.z = Math.PI / 2; tur.add(tip);
  if (arche === 'C') { const sc = cyl(0.04, 0.04, 0.26, 8, dark, 0.2, 0.28, 0.14); sc.rotation.z = Math.PI / 2; tur.add(sc); }
  if (arche === 'R') for (const s of [-1, 1]) { const pod = cyl(0.05, 0.05, 0.34, 8, dark, 0.22, 0.1, s * 0.2); pod.rotation.z = Math.PI / 2; tur.add(pod); }
  if (elite) { const ring = new THREE.Mesh(new THREE.TorusGeometry(baseR * 0.95, 0.035, 6, 14), new THREE.MeshLambertMaterial({ color: '#ffd23f', emissive: '#a67c00', flatShading: true })); ring.rotation.x = Math.PI / 2; ring.position.y = 0.17; tur.add(ring); const st = box(long * 0.9, 0.025, 0.07, new THREE.MeshLambertMaterial({ color: '#ffd23f', emissive: '#a67c00' }), 0, 0.41, 0); g.add(st); }
  g.add(tur);
  return { g, tur, mats, baseY: 0 };
}

const iconCache = {};
export function pickTexture(type) {
  if (iconCache[type]) return iconCache[type];
  const c = document.createElement('canvas'); c.width = c.height = 96; const x = c.getContext('2d'), col = PICKS[type].color;
  x.fillStyle = '#fff'; x.beginPath(); x.arc(48, 48, 44, 0, 7); x.fill(); x.fillStyle = col; x.beginPath(); x.arc(48, 48, 38, 0, 7); x.fill();
  x.strokeStyle = '#1b1b24'; x.fillStyle = '#fff'; x.lineWidth = 6; x.lineJoin = x.lineCap = 'round';
  if (type === 'tri') { for (const a of [-0.5, 0, 0.5]) { x.beginPath(); x.moveTo(48, 72); x.lineTo(48 + Math.sin(a) * 36, 72 - Math.cos(a) * 46); x.stroke(); } }
  else if (type === 'scudo') { x.beginPath(); x.moveTo(30, 28); x.lineTo(66, 28); x.lineTo(66, 52); x.quadraticCurveTo(66, 68, 48, 74); x.quadraticCurveTo(30, 68, 30, 52); x.closePath(); x.stroke(); x.fill(); }
  else if (type === 'mina') { x.beginPath(); x.arc(48, 50, 15, 0, 7); x.fill(); x.stroke(); for (let i = 0; i < 8; i++) { const a = (i / 8) * 6.283; x.beginPath(); x.moveTo(48 + Math.cos(a) * 17, 50 + Math.sin(a) * 17); x.lineTo(48 + Math.cos(a) * 27, 50 + Math.sin(a) * 27); x.stroke(); } }
  else if (type === 'turbo') { x.beginPath(); x.moveTo(54, 20); x.lineTo(34, 54); x.lineTo(48, 54); x.lineTo(42, 78); x.lineTo(64, 42); x.lineTo(50, 42); x.closePath(); x.stroke(); x.fill(); }
  else { x.beginPath(); x.moveTo(26, 66); x.lineTo(44, 30); x.lineTo(52, 56); x.lineTo(70, 24); x.stroke(); x.beginPath(); x.moveTo(60, 22); x.lineTo(72, 24); x.lineTo(68, 36); x.stroke(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return (iconCache[type] = t);
}
export function softTexture() {
  if (softTexture.t) return softTexture.t;
  const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(0,0,0,.55)'); g.addColorStop(0.6, 'rgba(0,0,0,.25)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); return (softTexture.t = t);
}
export function checkerTexture(a, b) {
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
  x.fillStyle = a; x.fillRect(0, 0, 128, 128); x.fillStyle = b; x.fillRect(0, 0, 64, 64); x.fillRect(64, 64, 64, 64);
  x.strokeStyle = 'rgba(0,0,0,.05)'; x.lineWidth = 2; x.strokeRect(1, 1, 126, 126);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; return t;
}
