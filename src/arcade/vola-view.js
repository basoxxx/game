// Vola Baso — three.js view: a side-on neon night, Baso the winged blob flapping between glowing gate pillars
// over a scrolling grid, with parallax towers, stars to collect and power-up orbs. The camera is fixed:
// the world scrolls past the hero, who sits at 28% of the visible width. One button: any tap / click / key.
import { THREE, Pool, Sparks, glowMat, litMat, neonMat, glowTex } from './stage.js';
import { VolaSim, H, HERO_R, POWERS } from './vola.js';
import { skinOf, trailColor } from './meta.js';

export const createSim = (o) => new VolaSim(o);
export const STAGE = { bg: '#09021a', fov: 34, bloom: [0.8, 0.5, 0.66] };
const fmt = (n) => Math.round(n).toLocaleString('it-IT');
const GATEC = ['#7dff5a', '#36e0ff', '#ff4fd8', '#ffd23f', '#a65bff', '#3dffb0'];
const hash = (i) => { const s = Math.sin(i * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };

function backdrop() {
  const m = new THREE.ShaderMaterial({
    uniforms: { uT: { value: 0 }, uScroll: { value: 0 } },
    vertexShader: 'varying vec2 vU; void main(){ vU = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform float uT; uniform float uScroll; varying vec2 vU;
      void main(){
        float y = vU.y + 50.0;
        vec3 sky = mix(vec3(0.03, 0.0, 0.10), vec3(0.42, 0.05, 0.42), smoothstep(100.0, 8.0, y));
        // a slow retro sun with stripes
        float sd = length(vec2(vU.x - 20.0, y - 40.0));
        float stripe = step(0.0, sin(y * 1.6 - uT * 0.4) * 0.5 + (y - 14.0) * 0.03);
        sky += vec3(1.0, 0.45, 0.35) * smoothstep(26.0, 24.0, sd) * stripe * 0.55;
        // ground: neon grid scrolling with the world
        float g = 0.0;
        if (y < 0.0) {
          float gx = abs(fract((vU.x + uScroll) / 8.0) - 0.5), gy = abs(fract(y / 6.0) - 0.5);
          g = smoothstep(0.46, 0.5, gx) + smoothstep(0.44, 0.5, gy);
          sky = mix(vec3(0.02, 0.0, 0.06), vec3(0.8, 0.1, 0.7) * 0.5, g * 0.55);
        }
        float edge = smoothstep(2.0, 0.0, abs(y));
        sky += vec3(1.0, 0.2, 0.4) * edge * 0.9;
        float top = smoothstep(98.5, 100.0, y) * (1.0 - smoothstep(100.0, 100.8, y)) * 0.6; sky += vec3(0.3, 0.6, 1.0) * top;
        gl_FragColor = vec4(sky, 1.0);
      }`,
  });
  return new THREE.Mesh(new THREE.PlaneGeometry(600, 260), m);
}

export class View {
  constructor(host) { this.h = host; this.st = host.stage; this.k = 0; this.Wv = 160; this.hx = 45; this.seen = new Set(); this.scroll = 0; }
  get sim() { return this.h.sim; }
  skin() { return skinOf(this.h.o.skins[this.h.turn] || 'neon'); }
  build() {
    const sc = this.st.scene, tier = this.h.o.tier, skin = this.skin();
    sc.add(new THREE.HemisphereLight('#c8c0ff', '#2a0a40', 1.3));
    const sun = new THREE.DirectionalLight('#ffffff', 1.4); sun.position.set(-30, 40, 120); sc.add(sun);
    this.bg = backdrop(); this.bg.position.z = -14; sc.add(this.bg);
    this.towersFar = new Pool(sc, new THREE.BoxGeometry(1, 1, 1), neonMat(0.5), 40);
    this.towersNear = new Pool(sc, new THREE.BoxGeometry(1, 1, 1), neonMat(0.5), 30);
    this.pillars = new Pool(sc, new THREE.BoxGeometry(1, 1, 1), neonMat(0.4, { roughness: 0.3, metalness: 0.3 }), 60);
    this.glow = new Pool(sc, new THREE.BoxGeometry(1, 1, 1), glowMat(), 80);
    this.stars = new Pool(sc, new THREE.OctahedronGeometry(1, 0), glowMat(), 160);
    this.orbs = new Pool(sc, new THREE.SphereGeometry(1, 16, 12), glowMat(), 12);
    this.orbRings = new Pool(sc, new THREE.TorusGeometry(1.5, 0.16, 6, 22), glowMat(), 12);
    // the hero
    const g = this.hero = new THREE.Group(), body = litMat({ color: skin.c[0], emissive: skin.c[0], emissiveIntensity: 0.25, roughness: 0.4 });
    const b = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), body); b.scale.set(1.05, 0.95, 0.95); g.add(b);
    const belly = new THREE.Mesh(new THREE.SphereGeometry(0.7, 14, 10), litMat({ color: skin.c[1], roughness: 0.5 })); belly.position.set(0.15, -0.25, 0.5); belly.scale.set(1, 0.9, 0.7); g.add(belly);
    for (const z of [-1, 1]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.26, 10, 8), litMat({ color: '#ffffff', emissive: '#ffffff', emissiveIntensity: 0.3 })); e.position.set(0.55, 0.28, z * 0.38); g.add(e); const pu = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), litMat({ color: '#10061a' })); pu.position.set(0.76, 0.28, z * 0.4); g.add(pu); }
    const beak = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.5, 8), litMat({ color: '#ffb21f', emissive: '#ff8a1f', emissiveIntensity: 0.4 })); beak.rotation.z = -Math.PI / 2; beak.position.set(1.05, -0.05, 0); g.add(beak);
    this.wings = [-1, 1].map((z) => { const p = new THREE.Group(); p.position.set(-0.15, 0.1, z * 0.85); const w = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), glowMat({ color: new THREE.Color(skin.c[2]).multiplyScalar(1.1), transparent: true, opacity: 0.8 })); w.scale.set(0.9, 0.12, 0.7); w.position.set(-0.6, 0, z * 0.2); p.add(w); g.add(p); return p; });
    this.aura = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex('#ffffff', 'rgba(255,255,255,0)'), color: skin.c[2], blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.25 })); this.aura.scale.set(3.2, 3.2, 1); this.aura.position.z = -0.3; g.add(this.aura);
    this.bubble = new THREE.Mesh(new THREE.SphereGeometry(1.6, 18, 12), new THREE.MeshBasicMaterial({ color: '#36e0ff', transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false })); this.bubble.visible = false; g.add(this.bubble);
    g.scale.setScalar(HERO_R); sc.add(g);
    this.fx = new Sparks(sc, tier === 'low' ? 500 : 1200);
  }
  reset() { const skin = this.skin(); this.hero.children[0].material.color.set(skin.c[0]); this.hero.children[0].material.emissive.set(skin.c[0]); this.seen.clear(); }
  frame(w, h) {
    const asp = w / Math.max(1, h), port = h > w;
    this.Wv = Math.max(72, Math.min(210, asp * 114)); this.hx = this.Wv * (port ? 0.34 : 0.27);
    return { w: this.Wv, h: H, tilt: 0.02, pad: 1, padTop: 10, padBottom: 6 };
  }
  resized() { this.fx.setScale(this.st); this.bg.position.x = this.Wv / 2; this.bg.position.y = H / 2; }
  touchHTML() { return ''; }
  control(I) {
    const sim = this.sim; let go = I.hit(0, 'a') || I.hit(0, 'up') || I.mouse.click > 0 || I.taps > 0;
    for (const id of I.ptrs.keys()) if (!this.seen.has(id)) { this.seen.add(id); go = true; }
    for (const id of [...this.seen]) if (!I.ptrs.has(id)) this.seen.delete(id);
    if (go) sim.flap();
  }
  X(x) { return x - this.sim.dist + this.hx; }
  onEvent(e) {
    const h = this.h, fx = this.fx, sim = this.sim, x = this.X(e.x);
    switch (e.k) {
      case 'flap': fx.burst(this.hx - 1, e.y - 2, 0, '#ffffff', 5, 14, 0.8, 0.35, -8); h.snd.play('whoosh', 0.07); break;
      case 'pass': if (e.perfect) { h.pop(x, e.y, 3, e.mult > 1 ? `Perfetto x${e.mult}` : 'Perfetto!', e.mult >= 3 ? 'big' : 'item'); fx.burst(x, e.y, 1, '#ffe27a', 18, 36, 1.2, 0.6); h.snd.play('coin', 0.04); } else h.snd.play('tick', 0.04); if (e.n % 10 === 0) { h.banner(`${e.n} cancelli!`, '', 1.1, 'small'); } break;
      case 'star': fx.burst(x, e.y, 1, '#ffe27a', 8, 22, 1, 0.4); h.snd.play('coin', 0.03); break;
      case 'power': { const P = POWERS[e.type]; fx.burst(x, e.y, 1, P.color, 36, 44, 1.6, 0.8); h.pop(x, e.y + 5, 3, P.name, 'item'); h.snd.play('power'); break; }
      case 'shield': fx.burst(this.hx, sim.hero.y, 1, '#36e0ff', 40, 50, 1.6, 0.8); this.st.kick(0.7); h.snd.play('hurt'); h.banner('Scudo rotto!', '', 1, 'small'); break;
      case 'crash': fx.burst(this.hx, sim.hero.y, 1, this.skin().c[2], 60, 60, 2, 1); fx.burst(this.hx, sim.hero.y, 1, '#ffffff', 20, 40, 1.4, 0.6); this.st.kick(1); h.snd.play('crash'); break;
    }
  }
  sync(dt) {
    const sim = this.sim, t = this.st.clock, hr = sim.hero, hx = this.hx, Wv = this.Wv;
    if (sim.state === 'play') this.scroll = sim.dist;
    const U = this.bg.material.uniforms; U.uT.value = t; U.uScroll.value = -this.scroll + 0;
    // parallax towers
    const tower = (pool, par, n, w0, hgt, z, tint, k) => {
      pool.begin();
      const span = (Wv + 120), step = span / n, off = (this.scroll * par) % step;
      const base = Math.floor((this.scroll * par) / step);
      for (let i = -1; i <= n; i++) {
        const idx = base + i, hsh = hash(idx * 3.7 + z), x = i * step - off + step * 0.5 - 10, wd = w0 * (0.7 + hsh * 0.9), ht = hgt * (0.5 + hash(idx + z) * 1.1);
        pool.add(x, ht / 2 - 2, z, wd, ht, wd, 0, tint[Math.abs(idx) % tint.length], k);
      }
      pool.end();
    };
    tower(this.towersFar, 0.18, 22, 9, 46, -10, ['#3b1a6e', '#1b3a7a', '#5a1a6a'], 0.7);
    tower(this.towersNear, 0.42, 14, 12, 30, -6, ['#7a1f8f', '#1f6aa0', '#a02a7a'], 0.8);
    // gates
    this.pillars.begin(); this.glow.begin();
    for (const g of sim.gates) {
      const x = this.X(g.x); if (x < -12 || x > Wv + 12) continue;
      const y = sim.gateY(g), lo = y - g.gap / 2, hi = y + g.gap / 2, c = g.sway ? '#ff7a3d' : GATEC[g.hue], w = g.w;
      this.pillars.add(x, (lo - 40) / 2 + 0, 0, w, lo + 40, 4, 0, c, 1);
      this.pillars.add(x, (hi + H + 40) / 2, 0, w, H + 40 - hi, 4, 0, c, 1);
      for (const [yy, s] of [[lo, 1], [hi, -1]]) { this.pillars.add(x, yy - s * 1.6, 0.2, w + 2.2, 3.2, 4.4, 0, c, 0.9); this.glow.add(x, yy, 2.4, w + 2.6, 0.5, 0.5, 0, c, 1.6); }
      this.glow.add(x - w / 2 - 0.1, (lo - 40) / 2, 2.2, 0.4, lo + 40, 0.4, 0, c, 1.0); this.glow.add(x + w / 2 + 0.1, (lo - 40) / 2, 2.2, 0.4, lo + 40, 0.4, 0, c, 1.0);
      this.glow.add(x - w / 2 - 0.1, (hi + H + 40) / 2, 2.2, 0.4, H + 40 - hi, 0.4, 0, c, 1.0); this.glow.add(x + w / 2 + 0.1, (hi + H + 40) / 2, 2.2, 0.4, H + 40 - hi, 0.4, 0, c, 1.0);
    }
    this.pillars.end(); this.glow.end();
    // stars and orbs
    this.stars.begin();
    for (const s of sim.stars) { if (s.got) continue; const x = this.X(s.x); if (x < -6 || x > Wv + 6) continue; this.stars.add(x, s.y, 0.5, s.r, s.r, s.r * 0.5, t * 2 + s.x, '#ffd84d', 2.4, 0, t * 3 + s.x); }
    this.stars.end();
    this.orbs.begin(); this.orbRings.begin();
    for (const o of sim.orbs) { if (o.got) continue; const x = this.X(o.x); if (x < -8 || x > Wv + 8) continue; const c = POWERS[o.type].color, bob = Math.sin(t * 3 + o.x) * 0.8; this.orbs.add(x, o.y + bob, 0.5, 1.7, 1.7, 1.7, 0, c, 1.8); this.orbRings.add(x, o.y + bob, 0.5, 1, 1, 1, 0, c, 2.2, Math.PI / 2 + Math.sin(t * 2) * 0.5, t * 3); }
    this.orbs.end(); this.orbRings.end();
    // hero
    const bob = sim.state === 'ready' ? Math.sin(t * 4) * 1.2 : 0, ang = Math.max(-0.7, Math.min(0.55, hr.vy / 90));
    this.hero.position.set(hx, hr.y + bob, 1); this.hero.rotation.z = sim.state === 'ready' ? 0 : ang;
    const flap = sim.state === 'ready' ? Math.sin(t * 14) * 0.5 : hr.wing * 1.2 + Math.sin(t * 9) * 0.12;
    this.wings.forEach((w, i) => { w.rotation.x = (i ? -1 : 1) * (0.2 + flap * 0.9); });
    this.hero.visible = !sim.over && (hr.inv <= 0 || Math.sin(t * 40) > 0);
    this.bubble.visible = !!hr.shield; this.bubble.scale.setScalar(1 + Math.sin(t * 6) * 0.05);
    this.aura.material.opacity = 0.2 + (sim.fx.doppio > 0 ? 0.3 : 0) + (sim.fx.magnete > 0 ? 0.2 : 0);
    if (sim.state === 'play' && !sim.over) this.fx.emit(hx - 2.2, hr.y + bob, 0, -sim.speed * 0.45 + (Math.random() - 0.5) * 4, (Math.random() - 0.5) * 6, 0, trailColor(this.h.o.trail, this.h.o.skins[this.h.turn] || 'neon', this.k++), 1, 0.45);
    // ambient dust
    if (Math.random() < 0.25) this.fx.emit(Wv + 4, Math.random() * H, -4, -sim.speed * 0.9, 0, 0, '#ff9ae8', 0.7, 2.2);
    this.fx.update(dt);
  }
  hud() {
    const sim = this.sim, best = this.h.o.best || 0;
    const fx = [['scudo', sim.hero.shield > 0], ['magnete', sim.fx.magnete > 0], ['lento', sim.fx.lento > 0], ['doppio', sim.fx.doppio > 0], ['piuma', sim.fx.piuma > 0]].filter((q) => q[1]).map(([k]) => `<span class="ar-tag" style="border-color:${POWERS[k].color}">${POWERS[k].name}${sim.fx[k] > 0 ? ` ${Math.ceil(sim.fx[k])}` : ''}</span>`).join('');
    return { l1: fmt(sim.score), l2: sim.mult > 1 ? `<span class="ar-mult">x${sim.mult}</span>` : '', c: sim.state === 'ready' && this.h.count <= 0 ? '<small>Pronto</small><b>Tocca per volare</b>' : `<small>Cancelli</small><b>${sim.gatesPassed}</b>`, r1: fx, r2: `Record ${fmt(Math.max(best, sim.score))} · ${sim.coins} stelle` };
  }
}
