// Torre Baso — three.js view: a neon tower of glowing slabs rising into a night sky. The camera follows the top
// of the tower; the slab slides above it, guide lines show where the last block ends, cut-off pieces tumble down.
import { THREE, Pool, Sparks, glowMat, neonMat } from './stage.js';
import { TorreSim, BLOCK_H } from './torre.js';
import { trailColor, skinOf } from './meta.js';

export const createSim = (o) => new TorreSim(o);
export const STAGE = { bg: '#07021a', fov: 32, bloom: [0.5, 0.4, 0.8] };
const fmt = (n) => Math.round(n).toLocaleString('it-IT');
const COL = ['#36e0ff', '#ff4fd8', '#ffd23f', '#7dff5a', '#a65bff', '#ff7a3d'];
const FIELD_H = 52, FIELD_W = 54, DEPTH = 7;

function backdrop() {
  const m = new THREE.ShaderMaterial({
    uniforms: { uT: { value: 0 }, uH: { value: 0 } },
    vertexShader: 'varying vec2 vU; void main(){ vU = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform float uT; uniform float uH; varying vec2 vU;
      float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      void main(){
        float alt = clamp(uH / 140.0, 0.0, 1.0);
        float y = vU.y / 60.0 + 0.5;
        vec3 low = mix(vec3(0.55, 0.06, 0.42), vec3(0.05, 0.02, 0.22), alt), high = mix(vec3(0.05, 0.0, 0.16), vec3(0.0, 0.0, 0.05), alt);
        vec3 c = mix(low, high, smoothstep(0.0, 1.0, y));
        vec2 g = vec2(vU.x * 0.9, vU.y * 0.9 + uH * 0.35);
        vec2 cell = floor(g / 3.0); float r = h21(cell);
        vec2 f = fract(g / 3.0) - 0.5; float tw = 0.5 + 0.5 * sin(uT * 2.0 + r * 40.0);
        c += vec3(1.0) * step(0.93, r) * smoothstep(0.18, 0.0, length(f - (vec2(h21(cell + 7.0), h21(cell + 3.0)) - 0.5) * 0.5)) * (0.4 + 0.6 * tw) * (0.35 + alt);
        float pd = length(vec2(vU.x + 30.0, vU.y - 12.0 + uH * 0.08));
        c += vec3(0.5, 0.25, 0.9) * smoothstep(8.0, 7.5, pd) * 0.3;
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  return new THREE.Mesh(new THREE.PlaneGeometry(260, 160), m);
}

export class View {
  constructor(host) { this.h = host; this.st = host.stage; this.camY = 0; this.seen = new Set(); this.bits = []; this.k = 0; this.flash = 0; }
  get sim() { return this.h.sim; }
  skin() { return skinOf(this.h.o.skins[this.h.turn] || 'neon'); }
  build() {
    const sc = this.st.scene, tier = this.h.o.tier;
    sc.add(new THREE.HemisphereLight('#c8c0ff', '#2a0a40', 1.2));
    const sun = new THREE.DirectionalLight('#ffffff', 1.5); sun.position.set(-20, 40, 60); sc.add(sun);
    this.bg = backdrop(); this.bg.position.z = -30; sc.add(this.bg);
    const w = this.world = new THREE.Group(); sc.add(w);
    this.blocks = new Pool(w, new THREE.BoxGeometry(1, 1, 1), neonMat(0.28, { roughness: 0.35, metalness: 0.2 }), 64);
    this.glow = new Pool(w, new THREE.BoxGeometry(1, 1, 1), glowMat(), 160);
    this.falls = new Pool(w, new THREE.BoxGeometry(1, 1, 1), neonMat(0.5), 24);
    this.stars = new Pool(w, new THREE.OctahedronGeometry(1, 0), glowMat(), 4);
    this.fx = new Sparks(w, tier === 'low' ? 500 : 1200);
    const g = new THREE.Mesh(new THREE.BoxGeometry(70, 3, 14), neonMat(0.25, { color: '#241046' })); g.position.set(0, -1.5, 0); w.add(g);
  }
  reset() { this.seen.clear(); this.bits.length = 0; this.camY = 0; }
  frame() { return { w: FIELD_W, h: FIELD_H, tilt: 0.04, pad: 0, cx: 0 }; }
  resized() { this.fx.setScale(this.st); this.bg.position.set(0, FIELD_H / 2, -30); }
  touchHTML() { return ''; }
  control(I) {
    let go = I.hit(0, 'a') || I.hit(0, 'up') || I.hit(0, 'down') || I.mouse.click > 0 || I.taps > 0;
    for (const id of I.ptrs.keys()) if (!this.seen.has(id)) { this.seen.add(id); go = true; }
    for (const id of [...this.seen]) if (!I.ptrs.has(id)) this.seen.delete(id);
    if (go) this.sim.tap();
  }
  // world y of the centre of block i (block 0 is the foundation)
  y(i) { return (i + 0.5) * BLOCK_H; }
  onEvent(e) {
    const h = this.h, fx = this.fx, c = COL[(e.hue ?? 0) % COL.length];
    switch (e.k) {
      case 'land': fx.burst(e.x, this.y(e.y) - 0.6, DEPTH / 2, c, 10, 18, 0.9, 0.4); h.snd.play('hit', 0.03); break;
      case 'cut': this.bits.push({ x: e.x, y: this.y(e.y), w: e.w, vy: 0, vx: e.side * 5, rot: 0, vr: e.side * -1.4, hue: e.hue, life: 2.2 }); break;
      case 'perfect': fx.burst(e.x, this.y(e.y), DEPTH / 2, '#ffffff', 22, 30, 1.1, 0.6); fx.burst(e.x, this.y(e.y), DEPTH / 2, c, 16, 24, 1, 0.7); this.flash = 1;
        h.pop(e.x, this.y(e.y) + 1.5, DEPTH / 2, e.grown ? 'Perfetto! più largo' : e.mult > 1 ? `Perfetto x${e.mult}` : 'Perfetto!', e.mult >= 3 ? 'big' : 'item'); h.snd.play('gate', 0.02, e.mult); break;
      case 'star': fx.burst(e.x, this.y(e.y) + 3, 1, '#ffe27a', 14, 26, 1, 0.5); h.pop(e.x, this.y(e.y) + 3, 3, '+' + e.pts, 'item'); h.snd.play('coin', 0.03); break;
      case 'miss': this.bits.push({ x: e.x, y: this.y(e.y), w: e.w, vy: 0, vx: 0, rot: 0, vr: 0.3, hue: e.hue, life: 2.5 }); this.st.kick(0.8); h.snd.play('crash'); break;
      case 'over': fx.burst(0, this.y(e.y), DEPTH / 2, '#ffffff', 40, 50, 1.4, 0.9); break;
    }
  }
  sync(dt) {
    const sim = this.sim, t = this.st.clock, n = sim.blocks.length;
    // the camera follows the top of the tower
    const target = 20 - (sim.height + 3) * BLOCK_H;
    this.camY = dt === 0 ? target : this.camY + (target - this.camY) * Math.min(1, dt * 3.2);
    this.world.position.y = this.camY;
    this.bg.material.uniforms.uT.value = t; this.bg.material.uniforms.uH.value = Math.max(0, -this.camY);
    this.flash = Math.max(0, this.flash - dt * 4);
    this.blocks.begin(); this.glow.begin();
    const first = Math.max(0, Math.floor((-this.camY - 6) / BLOCK_H) - 1);
    for (let i = first; i < n; i++) {
      const b = sim.blocks[i], c = COL[b.hue % COL.length], yy = this.y(i);
      this.blocks.add(b.x, yy, 0, b.w, BLOCK_H * 0.94, DEPTH, 0, c, 1);
      const isTop = i === n - 1 && !sim.over;
      this.glow.add(b.x, yy + BLOCK_H * 0.47, DEPTH / 2 + 0.05, b.w, 0.14, 0.14, 0, b.perfect ? '#ffffff' : c, isTop ? 1.3 + this.flash * 1.5 : 0.8);
    }
    // the sliding slab and guide lines from the edges of the last block
    const s = sim.slab, sy = this.y(n), top = sim.top, topY = this.y(n - 1) + BLOCK_H * 0.5;
    if (!sim.over) {
      const c = COL[s.hue % COL.length];
      this.blocks.add(s.x, sy, 0, s.w, BLOCK_H * 0.94, DEPTH, 0, c, 1.15);
      this.glow.add(s.x, sy + BLOCK_H * 0.47, DEPTH / 2 + 0.05, s.w, 0.18, 0.18, 0, '#ffffff', 2.2);
      for (const sd of [-1, 1]) this.glow.add(top.x + sd * top.w / 2, (topY + sy) / 2, DEPTH / 2, 0.14, sy - topY, 0.14, 0, '#ffffff', 0.7);
    }
    this.blocks.end(); this.glow.end();
    this.falls.begin();
    for (let i = this.bits.length - 1; i >= 0; i--) {
      const b = this.bits[i]; b.life -= dt; b.vy -= 60 * dt; b.y += b.vy * dt; b.x += b.vx * dt; b.rot += b.vr * dt;
      if (b.life <= 0) { this.bits.splice(i, 1); continue; }
      this.falls.add(b.x, b.y, 0, b.w, BLOCK_H * 0.94, DEPTH, b.rot, COL[b.hue % COL.length], 0.9 * Math.min(1, b.life));
    }
    this.falls.end();
    this.stars.begin();
    if (sim.star && !sim.star.got) this.stars.add(sim.star.x, sy + 4.2 + Math.sin(t * 3) * 0.5, 1, 1.4, 1.4, 0.7, t * 2, '#ffd84d', 2.4, 0, t * 3);
    this.stars.end();
    if (Math.random() < 0.3 && !sim.over) this.fx.emit(s.x + (Math.random() - 0.5) * s.w, sy - 0.8, DEPTH / 2, 0, -6, 0, trailColor(this.h.o.trail, this.h.o.skins[this.h.turn] || 'neon', this.k++), 0.8, 0.5);
    this.fx.update(dt);
  }
  hud() {
    const sim = this.sim, best = this.h.o.best || 0;
    return { l1: fmt(sim.score), l2: sim.mult > 1 ? `<span class="ar-mult">x${sim.mult}</span>` : '', c: sim.n === 0 && this.h.count <= 0 ? '<small>Pronto</small><b>Tocca per lasciar cadere</b>' : `<small>Piani</small><b>${sim.height}</b>`,
      r1: sim.streak >= 2 ? `<span class="ar-tag" style="border-color:#ffd23f">Serie ${sim.streak}</span>` : '', r2: `Record ${fmt(Math.max(best, sim.score))} · ${sim.stars} stelle` };
  }
}
