// Festa Baso — 3D views of the later minigames: Pioggia di botti and Assalto dei guasti reuse Raffica's
// Guasti (one merged glowing geometry per type, src/raffica/models.js); Rigori is a small pitch with a goal.
import { THREE, partyScene, Figures, Confetti, mesh, lambert } from '../stage.js';
import { enemyGeometry, glowMaterial } from '../../raffica/models.js';
import { AS_KINDS } from '../mini/extra.js';

const C = (c) => new THREE.Color(c);
const faceRot = (dx, dz) => Math.atan2(dx, dz);
// a growable-free instanced mesh with per-instance colour
function inst(scene, geo, mat, max, color = true) {
  const m = new THREE.InstancedMesh(geo, mat, max); m.count = 0; m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  if (color) m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3).fill(1), 3);
  scene.add(m); return m;
}
const dm = new THREE.Object3D();
function put(m, k, x, y, z, ry = 0, s = 1, col = null, sy = s) {
  dm.position.set(x, y, z); dm.rotation.set(0, ry, 0); dm.scale.set(s, sy, s); dm.updateMatrix(); m.setMatrixAt(k, dm.matrix);
  if (col && m.instanceColor) m.instanceColor.setXYZ(k, col.r, col.g, col.b);
}
const done = (m, n) => { m.count = n; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; };
// expanding rings (shock waves, blasts): a small pool of flat rings that grow and fade
function ringPool(scene, k = 10) {
  const list = Array.from({ length: k }, () => { const r = mesh(new THREE.RingGeometry(0.82, 1, 48), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, depthWrite: false, side: THREE.DoubleSide }), 0, 0.12, 0, false); r.rotation.x = -Math.PI / 2; r.visible = false; scene.add(r); return { r, t: 1, R: 1, life: 0.5 }; });
  let i = 0;
  return {
    fire(x, z, R, color, life = 0.45) { const q = list[i = (i + 1) % list.length]; q.t = 0; q.R = R; q.life = life; q.r.position.set(x, 0.14, z); q.r.material.color.set(color); q.r.visible = true; },
    update(dt) { for (const q of list) { if (!q.r.visible) continue; q.t += dt / q.life; if (q.t >= 1) { q.r.visible = false; continue; } q.r.scale.setScalar(q.R * (0.3 + q.t * 0.7)); q.r.material.opacity = 1 - q.t; } },
  };
}

// ───────── Pioggia di botti
export function bombe(stage, sim, ctx) {
  const scene = partyScene(stage, { sky: '#ffcf9e', ground: '#c9a57a', size: 30 });
  const floor = mesh(new THREE.BoxGeometry(sim.W * 2 + 1, 0.3, sim.H * 2 + 1), lambert('#e8d6b0'), 0, -0.15, 0, false); scene.add(floor);
  const grid = new THREE.GridHelper(sim.W * 2, 12, '#c8b48c', '#c8b48c'); grid.scale.z = sim.H / sim.W; grid.position.y = 0.02; scene.add(grid);
  const wallM = lambert('#a0522d');
  for (const [w, d, x, z] of [[sim.W * 2 + 2, 0.6, 0, -sim.H - 0.8], [sim.W * 2 + 2, 0.6, 0, sim.H + 0.8], [0.6, sim.H * 2 + 2, -sim.W - 0.8, 0], [0.6, sim.H * 2 + 2, sim.W + 0.8, 0]]) scene.add(mesh(new THREE.BoxGeometry(w, 0.9, d), wallM, x, 0.3, z));
  const MAX = 90;
  const bombs = inst(scene, enemyGeometry('botto', '#ff3b3b'), glowMaterial(), MAX);
  const rings = inst(scene, new THREE.RingGeometry(0.9, 1, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ff2a2a', transparent: true, opacity: 0.85, depthWrite: false }), MAX, false);
  const fills = inst(scene, new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ff5a2a', transparent: true, opacity: 0.32, depthWrite: false }), MAX, false);
  const figs = new Figures(stage, scene, ctx.players, { scale: 2.3 });
  const fx = new Confetti(scene, 900), rp = ringPool(scene, 14), last = ctx.players.map(() => [0, 0, 0]);
  const white = C('#ffffff'), hot = C('#ffd0a0');
  return {
    scene,
    update(dt) {
      const t = stage.uTime.value; let k = 0;
      for (const b of sim.b) {
        if (k >= MAX) break;
        const age = b.f0 - b.fuse, drop = Math.max(0, 1 - age / 0.35), pulse = 1 + (b.fuse < 0.6 ? Math.sin(t * 40) * 0.08 : 0);
        put(bombs, k, b.x, drop * 14, b.y, t * 0.5 + b.id, 0.85 * pulse, b.fuse < 0.5 && Math.floor(t * 16) % 2 ? hot : white);
        put(rings, k, b.x, 0.06, b.y, 0, b.R); put(fills, k, b.x, 0.05, b.y, 0, b.R * Math.min(1, age / b.f0));
        k++;
      }
      done(bombs, k); done(rings, k); done(fills, k);
      sim.p.forEach((p, i) => {
        const dx = p.x - last[i][0], dz = p.y - last[i][1], mv = Math.hypot(dx, dz) > 0.002; if (mv) last[i][2] = faceRot(dx, dz); last[i][0] = p.x; last[i][1] = p.y;
        const hide = p.out >= 0 || (p.inv > 0 && Math.floor(t * 12) % 2 === 0 && sim.t > 1.2);
        figs.set(i, p.x, p.dash > 0 ? 0.4 : 0, p.y, last[i][2], mv ? 1 : 0, hide ? 0 : 1);
      });
      figs.commit(0);
      for (const e of sim.events.splice(0)) {
        if (e.type === 'boom') { fx.burst(e.x, 0.6, e.y, '#ff8a1f', 26, 7); fx.burst(e.x, 0.6, e.y, '#ffe14d', 12, 5); rp.fire(e.x, e.y, e.R, '#ffb347', 0.4); }
        if (e.type === 'hit' || e.type === 'out') fx.burst(e.x, 1.2, e.y, ctx.players[e.i].sc, e.type === 'out' ? 70 : 30, 6);
        if (e.type === 'dash') { const p = sim.p[e.i]; rp.fire(p.x, p.y, 1.2, ctx.players[e.i].sc, 0.25); }
      }
      fx.update(dt); rp.update(dt);
      stage.frame(0, 0, sim.W + 1.2, sim.H + 1.2, 1.0);
    },
    tags: () => sim.p.map((p) => [p.x, 3.4, p.y]),
    tagText: (i) => (sim.p[i].out >= 0 ? '<em class="bad">fuori</em>' : `<em>${'♥'.repeat(sim.p[i].lives)}</em>`),
  };
}

// ───────── Rigori
export function rigori(stage, sim, ctx) {
  const scene = partyScene(stage, { sky: '#9fd8ff', ground: '#2f9e44', size: 24 });
  for (let k = -7; k <= 7; k++) scene.add(mesh(new THREE.BoxGeometry(30, 0.04, 2), lambert(k % 2 ? '#37b24d' : '#2f9e44'), 0, 0.01, k * 2 + 1, false));
  const line = lambert('#ffffff'), L = (w, d, x, z) => scene.add(mesh(new THREE.BoxGeometry(w, 0.05, d), line, x, 0.04, z, false));
  L(30, 0.15, 0, sim.GY); L(0.15, 6, -9, sim.GY + 3); L(0.15, 6, 9, sim.GY + 3); L(18, 0.15, 0, sim.GY + 6);
  L(0.15, 2.4, -5.8, sim.GY + 1.2); L(0.15, 2.4, 5.8, sim.GY + 1.2); L(11.6, 0.15, 0, sim.GY + 2.4);
  const spot = mesh(new THREE.CircleGeometry(0.18, 16), new THREE.MeshBasicMaterial({ color: '#ffffff' }), 0, 0.05, sim.SY - 0.6, false); spot.rotation.x = -Math.PI / 2; scene.add(spot);
  // the goal: posts, crossbar, a see-through net
  const post = lambert('#ffffff'), GH = 2.4;
  for (const x of [-sim.GW, sim.GW]) scene.add(mesh(new THREE.CylinderGeometry(0.12, 0.12, GH, 10), post, x, GH / 2, sim.GY));
  const bar = mesh(new THREE.CylinderGeometry(0.12, 0.12, sim.GW * 2 + 0.24, 10), post, 0, GH, sim.GY); bar.rotation.z = Math.PI / 2; scene.add(bar);
  const net = mesh(new THREE.BoxGeometry(sim.GW * 2, GH, 1.6, 16, 6, 4), new THREE.MeshBasicMaterial({ color: '#ffffff', wireframe: true, transparent: true, opacity: 0.45 }), 0, GH / 2, sim.GY - 0.8, false); scene.add(net);
  // a little crowd stand behind the goal
  const stand = mesh(new THREE.BoxGeometry(26, 2.2, 3), lambert('#3a4a6a'), 0, 1.1, sim.GY - 4.2); scene.add(stand);
  const figs = new Figures(stage, scene, ctx.players, { scale: 2.3, extras: 14 });
  const fans = Array.from({ length: 14 }, (_, k) => C(['#ff4d6d', '#2f8cff', '#ffd23f', '#ffffff', '#2fd36b'][k % 5]));
  const balls = ctx.players.map((p) => { const b = mesh(new THREE.IcosahedronGeometry(0.32, 1), lambert('#ffffff'), 0, 0.32, 0); const band = mesh(new THREE.TorusGeometry(0.33, 0.06, 6, 20), new THREE.MeshBasicMaterial({ color: p.sc }), 0, 0, 0, false); b.add(band); scene.add(b); return b; });
  const aims = ctx.players.map((p) => { const g = new THREE.Group(); const r = mesh(new THREE.RingGeometry(0.38, 0.55, 28), new THREE.MeshBasicMaterial({ color: p.sc, side: THREE.DoubleSide }), 0, 1.2, 0, false); g.add(r); const d = mesh(new THREE.CircleGeometry(0.12, 12), new THREE.MeshBasicMaterial({ color: p.sc, side: THREE.DoubleSide }), 0, 1.2, 0, false); g.add(d); scene.add(g); return g; });
  const fx = new Confetti(scene);
  return {
    scene,
    update(dt) {
      const t = stage.uTime.value, K = sim.keeper, kp = sim.kp;
      for (let i = 0; i < sim.n; i++) {
        const s = sim.s[i];
        if (i === kp) {
          const dv = K.dive > 0 ? Math.sin((1 - K.dive / 0.26) * Math.PI) : 0;
          figs.set(i, K.x, 0.15 + dv * 0.7, sim.GY + 0.7, 0, Math.abs(K.vx) > 0.5 || K.dive > 0 ? 1 : 0.3, 1.05);
          balls[i].visible = false; aims[i].visible = false; continue;
        }
        const kick = s.ball ? Math.min(1, s.ball.t / 0.15) : 0;
        figs.set(i, s.at, 0, sim.SY + 0.3 - kick * 0.5, Math.PI, s.shot ? 0.2 : 0.5);
        const b = s.ball; balls[i].visible = true;
        if (b) { const u = Math.min(1, b.t / b.T); balls[i].position.set(b.x, 0.32 + Math.sin(u * Math.PI) * 1.1 + (b.done && s.res === 'goal' ? 0.4 : 0), b.y); balls[i].rotation.x -= dt * 18; }
        else balls[i].position.set(s.at, 0.32, sim.SY - 0.6);
        aims[i].visible = !s.shot && sim.ph === 'aim';
        aims[i].position.set(s.aim, 0, sim.GY + 0.05); aims[i].scale.setScalar(1 + Math.sin(t * 6 + i) * 0.08);
      }
      fans.forEach((c, k) => figs.extraSet(k, -12 + k * 1.85, 2.2 + Math.abs(Math.sin(t * 5 + k)) * 0.25, sim.GY - 4.2, 0, c, 0.4, 0.8));
      figs.commit(fans.length);
      for (const e of sim.events.splice(0)) {
        if (e.type === 'goal') { fx.burst(e.x, 1.2, sim.GY - 0.4, ctx.players[e.i].sc, 50, 6); fx.burst(e.x, 1.2, sim.GY - 0.4, '#ffd23f', 20, 5); }
        if (e.type === 'save') fx.burst(e.x, 1, sim.GY + 0.6, ctx.players[e.k].sc, 40, 5);
        if (e.type === 'wide') fx.burst(e.x, 0.6, sim.GY, '#cccccc', 10, 3);
      }
      fx.update(dt);
      if (stage.portrait) stage.frame(0, sim.GY / 2 + 1.5, sim.GW + 2.5, 8.5, 0.82); else stage.frame(0, sim.GY / 2 + 1.2, sim.GW + 5, 7.2, 0.72);
    },
    tags: () => sim.s.map((s, i) => (i === sim.kp ? [sim.keeper.x, 3.6, sim.GY + 0.7] : [s.at, 3.4, sim.SY + 0.3])),
    tagText: (i) => (i === sim.kp ? '<em>in porta</em>' : { goal: '<em>Gol!</em>', save: '<em class="bad">parata</em>', wide: '<em class="bad">fuori</em>' }[sim.s[i].res] || ''),
    top: () => `Rigore ${Math.min(sim.round + 1, sim.rounds)} di ${sim.rounds} · in porta G${sim.kp + 1}`,
  };
}

// ───────── Assalto dei guasti
export function assalto(stage, sim, ctx) {
  const scene = partyScene(stage, { sky: '#1d2233', ground: '#151925', size: 30, sun: 1.3 });
  const floor = mesh(new THREE.CylinderGeometry(sim.RA, sim.RA + 0.3, 0.4, 64), lambert('#3a4152'), 0, -0.2, 0, false); scene.add(floor);
  for (let k = 1; k <= 3; k++) { const r = mesh(new THREE.RingGeometry(sim.RA * k / 4 - 0.06, sim.RA * k / 4 + 0.06, 64), new THREE.MeshBasicMaterial({ color: '#4fd1ff', transparent: true, opacity: 0.25 }), 0, 0.02, 0, false); r.rotation.x = -Math.PI / 2; scene.add(r); }
  const rim = mesh(new THREE.TorusGeometry(sim.RA + 0.2, 0.35, 8, 72), new THREE.MeshBasicMaterial({ color: '#ff7a2b' }), 0, 0.2, 0, false); rim.rotation.x = Math.PI / 2; scene.add(rim);
  const emat = glowMaterial(), MAX = 80;
  const ens = AS_KINDS.map((K) => inst(scene, enemyGeometry(K.id, { rotella: '#ffb21f', botto: '#ff3b3b', ariete: '#ff5b2e' }[K.id]), emat, MAX));
  const shots = inst(scene, new THREE.SphereGeometry(0.16, 6, 5), new THREE.MeshBasicMaterial({ color: '#ffffff' }), 260);
  const figs = new Figures(stage, scene, ctx.players, { scale: 2.2 });
  const fx = new Confetti(scene, 900), rp = ringPool(scene, 10), pc = ctx.players.map((p) => C(p.sc).offsetHSL(0, 0, 0.15));
  const white = C('#ffffff'), flash = new THREE.Color(3, 3, 3);
  return {
    scene,
    update(dt) {
      const t = stage.uTime.value, cnt = [0, 0, 0];
      for (const e of sim.e) { if (e.dead) continue; const k = cnt[e.k]++; if (k >= MAX) continue; put(ens[e.k], k, e.x, e.k === 0 ? Math.abs(Math.sin(t * 9 + e.id)) * 0.15 : 0, e.y, -e.h, AS_KINDS[e.k].r * 1.15, e.flash > 0 ? flash : white); }
      ens.forEach((m, k) => done(m, Math.min(MAX, cnt[k])));
      let s = 0; for (const q of sim.sh) { if (s >= 260) break; put(shots, s, q.x, 1.0, q.y, 0, 1, pc[q.i]); s++; } done(shots, s);
      sim.p.forEach((p, i) => { const blink = p.inv > 0 && sim.t > 1.2 && Math.floor(t * 12) % 2 === 0; figs.set(i, p.x, 0, p.y, Math.atan2(Math.cos(p.aim), Math.sin(p.aim)), p.stun > 0 ? 0 : 0.8, blink ? 0.0 : 1); });
      figs.commit(0);
      for (const e of sim.events.splice(0)) {
        if (e.type === 'kill') fx.burst(e.x, 0.7, e.y, ['#ffb21f', '#ff3b3b', '#ff5b2e'][e.k], 12 + e.k * 8, 5);
        if (e.type === 'wave') { rp.fire(e.x, e.y, 4.2, ctx.players[e.i].sc, 0.4); fx.burst(e.x, 0.5, e.y, ctx.players[e.i].sc, 40, 8); }
        if (e.type === 'hit') { fx.burst(e.x, 1.2, e.y, '#ffffff', 30, 6); rp.fire(e.x, e.y, 1.6, '#ff3b3b', 0.3); }
      }
      fx.update(dt); rp.update(dt);
      stage.frame(0, 0, sim.RA + 1, sim.RA + 1, 1.05);
    },
    tags: () => sim.p.map((p) => [p.x, 3.3, p.y]),
    tagText: (i) => (sim.p[i].stun > 0 ? '<em class="bad">stordito</em>' : ''),
  };
}
