// Assalto Baso — Ultimo in Piedi view plugin (three.js + a little DOM), loaded through def.view by game.js.
// attach(view, sim, game) returns { update, onEvent, dispose } and draws:
//   • the cargo plane on its line (a boxy original design, four spinning propellers), until it leaves the island;
//   • parachutes over the gliding players (instanced canopies and lines);
//   • the floor loot near the camera as instanced items (guns, ammo boxes, armour, medkits, grenades) with a
//     glow disc in the rarity colour and a soft light pillar for rare guns; distance-culled by tier and refreshed
//     a few times a second;
//   • the zone wall: a tall translucent cylinder with moving bands at the edge of the circle;
//   • the big map (M, or the Mappa button on touch): the island, the circles, the plane's line, you and your
//     partner; click or tap to mark where to land (sent as the input's buy field 'm:x,z');
//   • keys 1-3 for the three weapon slots, 4 the knife, 5 the grenades; the "Vedi il risultato" button once out.
import * as THREE from 'three';
import { Inst } from '../view.js';
import { planeAt, planeU } from './flight.js';
import { RARITY, AMMO, itemColor } from './loot.js';
import { outside } from './zone.js';
import './royale.css';

const TAU = Math.PI * 2;
const C = new THREE.Color();
const tint = (geo, hex) => { const c = new THREE.Color(hex), n = geo.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; } geo.setAttribute('color', new THREE.BufferAttribute(a, 3)); return geo; };
function merge(list) {
  // a tiny merge (position, normal, colour) without index
  const parts = list.map((g) => (g.index ? g.toNonIndexed() : g));
  let n = 0; for (const g of parts) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3);
  let o = 0;
  for (const g of parts) { pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3); col.set(g.attributes.color.array, o * 3); o += g.attributes.position.count; }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return out;
}
const box = (w, h, d, x, y, z, col) => tint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), col);

// ───────── models
function planeModel() {
  const g = new THREE.Group();
  const body = '#7d8a78', dark = '#4b5448', stripe = '#e0a43a', glass = '#2b3a4a';
  const parts = [
    tint(new THREE.CylinderGeometry(2.1, 2.1, 22, 12).rotateX(Math.PI / 2), body),            // fuselage
    tint(new THREE.SphereGeometry(2.1, 12, 8, 0, TAU, 0, Math.PI / 2).rotateX(-Math.PI / 2).scale(1, 1, 1.6).translate(0, 0, -11), body),   // nose
    tint(new THREE.CylinderGeometry(2.1, 0.7, 7, 12).rotateX(Math.PI / 2).translate(0, 0.9, 14.5), body),  // tail cone
    box(30, 0.45, 4.2, 0, 1.9, -2, dark),                       // high wing
    box(10, 0.3, 2.6, 0, 1.4, 16.5, dark),                      // tailplane
    box(0.4, 5.2, 3.6, 0, 3.6, 16.6, body),                     // fin
    box(0.5, 1.3, 3.0, 0, 5.2, 16.9, stripe),
    box(4.3, 0.5, 18, 0, -0.4, 0, stripe).scale(1, 1, 1),       // belly stripe
    box(2.2, 0.8, 1.2, 0, 1.0, -12.6, glass),                   // cockpit glass
  ];
  for (const x of [-10, -5, 5, 10]) parts.push(tint(new THREE.CylinderGeometry(0.7, 0.8, 3.4, 10).rotateX(Math.PI / 2).translate(x, 1.4, -3.6), dark));
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.25, flatShading: true });
  g.add(new THREE.Mesh(merge(parts), mat));
  // the ramp at the back, open
  const ramp = new THREE.Mesh(box(3.4, 0.25, 4.5, 0, 0, 2.25, dark), mat); ramp.position.set(0, -1.6, 17.6); ramp.rotation.x = 0.45; g.add(ramp);
  const props = [];
  const pm = new THREE.MeshBasicMaterial({ color: '#d8dde2', transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false });
  for (const x of [-10, -5, 5, 10]) { const p = new THREE.Mesh(new THREE.CircleGeometry(1.9, 16), pm); p.position.set(x, 1.4, -5.4); g.add(p); props.push(p); }
  g.userData.props = props;
  g.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.frustumCulled = false; } });
  return g;
}
function lootGeometries() {
  const gun = merge([box(0.12, 0.16, 0.85, 0, 0.12, 0, '#3a3f48'), box(0.06, 0.06, 0.45, 0, 0.16, -0.6, '#2a2e34'), box(0.1, 0.22, 0.12, 0, -0.04, 0.12, '#30343b'), box(0.1, 0.14, 0.3, 0, 0.08, 0.5, '#5a4632')]);
  const ammo = merge([box(0.42, 0.24, 0.3, 0, 0.12, 0, '#ffffff'), box(0.44, 0.06, 0.32, 0, 0.2, 0, '#d8d8d8')]);
  const armour = merge([box(0.5, 0.6, 0.18, 0, 0.32, 0, '#ffffff'), box(0.16, 0.12, 0.2, -0.17, 0.66, 0, '#ffffff'), box(0.16, 0.12, 0.2, 0.17, 0.66, 0, '#ffffff')]);
  const med = merge([box(0.46, 0.3, 0.3, 0, 0.15, 0, '#f2f2f2'), box(0.48, 0.08, 0.32, 0, 0.2, 0, '#ff6b7d'), box(0.08, 0.32, 0.32, 0, 0.15, 0, '#ff6b7d')]);
  const nade = merge([tint(new THREE.IcosahedronGeometry(0.13, 1).translate(0, 0.14, 0), '#ffffff'), box(0.06, 0.08, 0.06, 0, 0.29, 0, '#888888')]);
  return { g: gun, a: ammo, c: armour, m: med, f: nade, s: nade };
}

export function attach(view, S, game) {
  const scene = view.scene, tier = view.tier, hi = tier === 'high', low = tier === 'low', group = new THREE.Group();
  scene.add(group);
  const B = S.br, me = view.me ?? 0, Lg = B.loot;
  B.local = !game?.online;
  // duo colours on the figures
  if (B.duo) S.players.forEach((p, i) => { const c = S.def.hud.color(S, i); if (c && view.colors?.[i]) view.colors[i].set(c); });
  // ───────── the plane
  const plane = planeModel(); group.add(plane);
  // ───────── parachutes
  const canopyGeo = new THREE.SphereGeometry(2.6, 14, 6, 0, TAU, 0, Math.PI * 0.32).scale(1.25, 0.9, 0.85);
  const canopy = new Inst(group, canopyGeo, new THREE.MeshStandardMaterial({ roughness: 0.8, side: THREE.DoubleSide }), S.players.length, { shadow: hi });
  const lines = new Inst(group, new THREE.CylinderGeometry(0.012, 0.012, 1, 3).translate(0, 0.5, 0), new THREE.MeshBasicMaterial({ color: '#2a2a2a' }), S.players.length * 4, { color: false });
  const pack = new Inst(group, new THREE.BoxGeometry(0.42, 0.5, 0.2), new THREE.MeshStandardMaterial({ color: '#4b5448', roughness: 0.9 }), S.players.length, { color: false });
  // ───────── loot
  const LG = lootGeometries();
  const lmat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.15, emissive: '#111111' });
  const maxItems = low ? 90 : hi ? 260 : 170, range = low ? 32 : hi ? 70 : 50;
  const items = {}; for (const k of ['g', 'a', 'c', 'm', 'f']) items[k] = new Inst(group, LG[k], lmat, maxItems, { shadow: false });
  const disc = new Inst(group, new THREE.CircleGeometry(0.55, 20).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), maxItems, { order: 6 });
  const pillar = new Inst(group, new THREE.CylinderGeometry(0.22, 0.32, 1, 10, 1, true).translate(0, 0.5, 0), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }), 60, { order: 6 });
  let vis = [], visT = 0, visRev = -1, cx0 = 1e9, cz0 = 1e9;
  // ───────── the zone wall
  const zoneMat = new THREE.ShaderMaterial({
    uniforms: { uT: { value: 0 }, uC: { value: new THREE.Color('#4aa3ff') } },
    vertexShader: 'varying vec2 vUv; varying float vY; void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vY = w.y; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: 'uniform float uT; uniform vec3 uC; varying vec2 vUv; varying float vY; void main(){ float band = 0.5 + 0.5 * sin(vY * 0.45 - uT * 2.0); float stripe = smoothstep(0.92, 1.0, fract(vUv.x * 160.0 + uT * 0.05)); float fade = 1.0 - smoothstep(20.0, 140.0, vY); float a = (0.16 + 0.14 * band + 0.25 * stripe) * fade; gl_FragColor = vec4(uC * (1.0 + stripe), a); }',
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, toneMapped: false,
  });
  const wall = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 160, low ? 64 : 128, 1, true).translate(0, 60, 0), zoneMat);
  wall.frustumCulled = false; wall.renderOrder = 5; wall.visible = false; group.add(wall);
  // ───────── DOM: the big map, the touch button, the result button, the keys
  const root = game?.root, dom = [];
  let mapOn = false, mapEl = null, mapCv = null;
  const ui = (html, cls) => { const d = document.createElement('div'); d.className = cls; d.innerHTML = html; root.appendChild(d); dom.push(d); return d; };
  const mapSize = () => Math.floor(Math.min(root.clientWidth * 0.92, root.clientHeight * 0.86, 900));
  function drawMap() {
    if (!mapOn || !mapCv) return;
    const n = mapSize(); if (mapCv.width !== n) { mapCv.width = n; mapCv.height = n; }
    const g = mapCv.getContext('2d'), M = S.map, k = n / M.W, img = game.hud?.mapImg;
    g.clearRect(0, 0, n, n);
    if (img) g.drawImage(img.c, 0, 0, img.c.width, img.c.height, 0, 0, n, n * M.D / M.W);
    g.font = `600 ${Math.max(11, n / 60)}px system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const pl of M.places) { g.fillStyle = 'rgba(0,0,0,0.55)'; g.fillText(pl.name, pl.x * k + 1, pl.z * k + 1); g.fillStyle = '#fff6dc'; g.fillText(pl.name, pl.x * k, pl.z * k); }
    const Z = B.zone;
    if (Z.st !== 'idle') {
      g.strokeStyle = 'rgba(90,170,255,0.95)'; g.lineWidth = 3; g.beginPath(); g.arc(Z.x * k, Z.z * k, Math.max(1, Z.r * k), 0, TAU); g.stroke();
      if (Z.st === 'wait') { g.setLineDash([8, 6]); g.strokeStyle = '#ffffff'; g.lineWidth = 2; g.beginPath(); g.arc(Z.nx * k, Z.nz * k, Math.max(1, Z.nr * k), 0, TAU); g.stroke(); g.setLineDash([]); }
    }
    const P = B.plane, u = planeU(S);
    if (u < 1) {
      g.setLineDash([6, 8]); g.strokeStyle = 'rgba(255,214,90,0.85)'; g.lineWidth = 3; g.beginPath(); g.moveTo(P.ax * k, P.az * k); g.lineTo(P.bx * k, P.bz * k); g.stroke(); g.setLineDash([]);
      const at = planeAt(S); g.save(); g.translate(at.x * k, at.z * k); g.rotate(Math.atan2(P.dz, P.dx)); g.fillStyle = '#ffd25a'; g.beginPath(); g.moveTo(10, 0); g.lineTo(-7, -7); g.lineTo(-3, 0); g.lineTo(-7, 7); g.closePath(); g.fill(); g.restore();
    }
    const p = S.players[me];
    if (p.brMark) { const [x, y] = [p.brMark[0] * k, p.brMark[1] * k]; g.fillStyle = '#ffd25a'; g.strokeStyle = '#1a1a1a'; g.lineWidth = 2; g.beginPath(); g.moveTo(x, y); g.arc(x, y - 14, 7, Math.PI * 0.8, Math.PI * 2.2); g.closePath(); g.fill(); g.stroke(); }
    for (const q of S.players) {
      if (!q.alive || q.brPh === 0) continue;
      const mate = q !== p && !S.ffa && q.team === p.team;
      if (q !== p && !mate) continue;
      const x = q.x * k, y = q.z * k;
      if (q === p) { g.save(); g.translate(x, y); g.rotate(-(game.yaw ?? q.yaw)); g.fillStyle = '#ffffff'; g.strokeStyle = '#000'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(0, -9); g.lineTo(6, 6); g.lineTo(0, 3); g.lineTo(-6, 6); g.closePath(); g.fill(); g.stroke(); g.restore(); }
      else { g.fillStyle = S.def.hud.color(S, q.i) || '#7dff8a'; g.beginPath(); g.arc(x, y, 5, 0, TAU); g.fill(); }
    }
  }
  function setMark(x, z) {
    const p = S.players[me];
    const xi = Math.round(Math.max(0, Math.min(S.map.W, x))), zi = Math.round(Math.max(0, Math.min(S.map.D, z)));
    if (p.brMark && Math.hypot(p.brMark[0] - xi, p.brMark[1] - zi) < 12) { p.brMark = null; game.pendingBuy = 'm:'; }
    else { p.brMark = [xi, zi]; game.pendingBuy = `m:${xi},${zi}`; }
    drawMap();
  }
  function showMap(on) {
    if (!root || on === mapOn) return;
    mapOn = on;
    if (on) {
      mapEl = ui(`<div class="br-map-card"><canvas></canvas><div class="br-map-hint">${game.o?.touchUI ? 'Tocca per segnare dove atterrare · ' : 'Clicca per segnare dove atterrare · M o Esc per chiudere · '}il cerchio bianco è la prossima zona</div><button class="btn br-map-x" data-brmap="x">Chiudi</button></div>`, 'br-map');
      mapCv = mapEl.querySelector('canvas');
      const stop = (e) => e.stopPropagation();
      mapEl.addEventListener('mousedown', stop); mapEl.addEventListener('touchstart', stop, { passive: true }); mapEl.addEventListener('pointerdown', stop);
      mapEl.addEventListener('click', (e) => {
        if (e.target.closest('[data-brmap="x"]')) { showMap(false); return; }
        if (e.target !== mapCv) return;
        const r = mapCv.getBoundingClientRect(), k = S.map.W / r.width;
        setMark((e.clientX - r.left) * k, (e.clientY - r.top) * k);
      });
      game.modal = true; game.input?.unlock?.();
      drawMap();
    } else {
      game.modal = false;
      mapEl?.remove(); const j = dom.indexOf(mapEl); if (j >= 0) dom.splice(j, 1); mapEl = null; mapCv = null;
    }
  }
  const onKey = (e) => {
    if (!root?.isConnected || e.target?.closest?.('input, textarea') || game.over) return;
    const c = e.code;
    if (c === 'KeyM') { e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat && !game.paused) { const was = mapOn; showMap(!mapOn); if (was && !game.o?.noLock && !game.o?.touchUI) try { root.requestPointerLock?.()?.catch?.(() => {}); } catch {} } return; }
    if (mapOn && c === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); showMap(false); return; }
    if (/^Digit[1-5]$/.test(c) && !e.repeat && !game.paused && !game.hud?.buyOn) {
      e.preventDefault(); e.stopImmediatePropagation();
      if (game.input) game.input.slot = [0, 1, 2, 3, 4][+c.slice(5) - 1];
    }
  };
  if (root) window.addEventListener('keydown', onKey, true);
  let mapBtn = null;
  if (root && game.o?.touchUI) {
    mapBtn = ui('<button class="as-tb br-mapbtn" aria-label="Mappa">Mappa</button>', 'br-touch');
    mapBtn.addEventListener('click', (e) => { e.stopPropagation(); showMap(!mapOn); });
  }
  const onHud = (e) => { const b = e.target.closest?.('[data-br]'); if (!b) return; if (b.dataset.br === 'result' && !game.online && !game.over) game.end(); };
  root?.addEventListener('click', onHud);   // the HUD is built after the plugins: listen on the root
  let outsideOn = false;

  // ───────── per frame
  const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), Sc = new THREE.Vector3(), E = new THREE.Euler();
  let t = 0, mapT = 0;
  function update(v, dt) {
    t += dt;
    const cam = v.cam.position;
    // plane
    const u = planeU(S), at = planeAt(S, u), P = B.plane;
    const flying = S.state === 'warm' || u < 1 || S.t - P.t0 < P.len / (24 * B.k) + 6;
    plane.visible = flying;
    if (flying) {
      // past the end of the line it keeps going (and climbs away)
      const extra = Math.max(0, (S.t - P.t0) * 24 * B.k - P.len);
      plane.position.set(at.x + P.dx * extra, at.y + 3 + extra * 0.08, at.z + P.dz * extra);
      plane.rotation.set(0, Math.atan2(-P.dx, -P.dz), Math.sin(t * 0.7) * 0.02, 'YXZ');
      for (const pr of plane.userData.props) pr.rotation.z += dt * 40;
    }
    // parachutes and packs
    canopy.begin(); lines.begin(); pack.begin();
    for (const p of S.players) {
      if (!p.alive || (p.brPh !== 1 && p.brPh !== 2)) continue;
      if (Math.hypot(p.x - cam.x, p.z - cam.z) > 400) continue;
      const yaw = p.yaw;
      if (p.brPh === 2) {
        C.set(S.def.hud.color?.(S, p.i) || ['#e8743b', '#3f7bff', '#3fcf6a', '#ffd23f', '#d65bff', '#2fd6d0'][p.i % 6]);
        canopy.put(p.x, p.y + 4.4, p.z, yaw, 1, 1, 1, C.r, C.g, C.b);
        for (const [sx, sz] of [[-1.9, -0.9], [1.9, -0.9], [-1.9, 0.9], [1.9, 0.9]]) {
          const cy = Math.cos(yaw), sy = Math.sin(yaw), ax = p.x + sx * cy + sz * sy, az = p.z - sx * sy + sz * cy;
          V.set(ax - p.x, 3.4, az - p.z); const L = V.length(); V.normalize();
          Q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), V); M4.compose(Sc.set(p.x, p.y + 1.3, p.z), Q, new THREE.Vector3(1, L, 1)); lines.putM(M4);
        }
      }
      E.set(0, yaw, 0); Q.setFromEuler(E); V.set(Math.sin(yaw) * 0.22, 1.25, Math.cos(yaw) * 0.22); M4.compose(V.add(Sc.set(p.x, p.y, p.z)), Q, Sc.set(1, 1, 1)); pack.putM(M4);
    }
    canopy.end(); lines.end(); pack.end();
    // loot near the camera
    visT -= dt;
    const moved = Math.hypot(cam.x - cx0, cam.z - cz0) > 4;
    if (visT <= 0 || moved || visRev !== Lg.rev) {
      visT = 0.25; visRev = Lg.rev; cx0 = cam.x; cz0 = cam.z;
      vis = [];
      const lim = maxItems;
      Lg.near(cam.x, cam.z, range, (it, d2) => { vis.push([d2, it]); return false; });
      if (vis.length > lim) { vis.sort((a, b) => a[0] - b[0]); vis.length = lim; }
    }
    for (const k in items) items[k].begin();
    disc.begin(); pillar.begin();
    for (const [, it] of vis) {
      if (!Lg.it[it.id]) continue;
      const k = it.k === 's' ? 'f' : it.k, col = itemColor(it);
      C.set(col);
      const spin = t * 0.9 + it.id * 1.7, bob = 0.06 + Math.sin(t * 2 + it.id) * 0.04;
      const white = it.k === 'g' || it.k === 'm';
      const r = white ? 1 : C.r, g = white ? 1 : C.g, b = white ? 1 : C.b;
      items[k].put(it.x, it.y + bob, it.z, spin, 1, 1, 1, r, g, b);
      if (it.k === 'g' || it.k === 'c') { disc.put(it.x, it.y + 0.03, it.z, 0, 1, 1, 1, C.r * 0.9, C.g * 0.9, C.b * 0.9); }
      if (it.k === 'g' && it.r >= 2 && !low) pillar.put(it.x, it.y, it.z, 0, 1, 2.4 + it.r * 0.4, 1, C.r, C.g, C.b);
    }
    for (const k in items) items[k].end();
    disc.end(); pillar.end();
    // the zone wall
    const Z = B.zone;
    wall.visible = Z.st !== 'idle' && Z.r > 0.5;
    if (wall.visible) { wall.position.set(Z.x, -10, Z.z); wall.scale.set(Z.r, 1, Z.r); zoneMat.uniforms.uT.value = t; }
    // outside the zone: a tint on the screen
    const p = S.players[me], out = p.alive && p.brPh === 3 && outside(Z, p.x, p.z);
    if (out !== outsideOn && root) { outsideOn = out; root.classList.toggle('br-outside', out); }
    if (mapOn) { mapT -= dt; if (mapT <= 0) { mapT = 0.2; drawMap(); } }
    if (mapBtn) mapBtn.classList.toggle('hide', !!game.over);
  }
  function onEvent(v, e) {
    if (e.k !== 'br') return;
    if (e.t === 'drop' && e.p === me && mapOn) showMap(false);
  }
  function dispose() {
    window.removeEventListener('keydown', onKey, true);
    root?.removeEventListener('click', onHud);
    for (const d of dom) d.remove();
    root?.classList.remove('br-outside');
    if (game) game.modal = false;
    group.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose?.(); });
    scene.remove(group);
  }
  void RARITY; void AMMO;
  return { update, onEvent, dispose };
}
