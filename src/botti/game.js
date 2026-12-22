// Botti — the live game: three.js view of the deterministic sim (src/botti/sim.js), input, HUD, FX and sound.
// Toy-box look: a board on a table seen slightly tilted from the south, chunky flat-shaded Botti, juicy blasts.
// The view never changes the sim: it feeds it input records and drains its events.
// Online (o.net = { role: 'host'|'guest', room, me, order, names }): the host runs the sim and serves the guests
// (BtHost); a guest draws a mirror sim fed by snapshots (BtGuest, src/botti/online.js).
import * as THREE from 'three';
import { pixelRatio } from '../ui/quality.js';
import { FrameGuard } from '../ui/perfguard.js';
import { bsfx, sfx as uisfx } from '../ui/audio.js';
import { rumble } from '../ui/gamepad.js';
import { BottiSim, blankInput, idx } from './sim.js';
import { BottiInput, TouchPad } from './input.js';
import { W, H, CHARS, ITEMS, ENEMIES, BOSSES, WORLDS, levelStars } from './meta.js';
import { THEMES, WORLD_THEME, makeBot, makeCritter, makeBomb, itemTexture, softTexture, checkerTexture, lam } from './models.js';
import { Parts, Debris, Rings, Marks } from '../cingoli/fx.js';
import { BtHost, BtGuest } from './online.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const reduced = () => document.documentElement.classList.contains('reduce-motion');
const rgb = (hex) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };

export class BottiGame {
  constructor(root, opts) {
    this.root = root;
    this.o = { mode: 'battaglia', arena: 'classica', level: 1, rounds: 3, diff: 'normale', roundTime: 90, tier: 'high', volume: 0.6, touchUI: false, seats: [{ dev: 'kb1' }], ...opts };
    this.seed = this.o.seed ?? this.o.daily?.seed ?? ((Date.now() & 0xffffff) + 3);
    this.online = this.o.net || null; this.guest = this.online?.role === 'guest'; this.me = this.online?.me ?? 0;
    this.paused = false; this.over = false; this.ended = false; this.endT = 0; this.clock = 0; this.hold = false;
    this.pv = new Map(); this.ev2 = new Map(); this.bv = new Map(); this.iv = new Map(); this.shake = 0; this.bannerT = 0; this.cellSig = '';
    this.falls = []; this.snd = this.o.volume > 0; this.recs = [];
  }
  get battle() { return this.o.mode === 'battaglia' || this.o.mode === 'online'; }

  async start() {
    const o = this.o, root = this.root;
    const seats = o.seats.length ? o.seats : [{ dev: 'kb1' }];
    this.seatInfo = seats.map((s, i) => { const ch = s.char ?? i; return { dev: s.dev, char: ch, name: s.name || CHARS[ch % 4].name, color: CHARS[ch % 4].color, cpu: s.dev === 'cpu', remote: s.dev === 'remote' }; });
    const cfg = { seed: this.seed, mode: o.mode === 'online' ? 'battaglia' : o.mode, arena: o.arena, level: o.level, daily: o.daily, rounds: o.rounds, diff: o.diff, roundTime: o.roundTime, players: this.seatInfo.map((s) => ({ kind: s.cpu ? 'cpu' : 'human', name: s.name, char: s.char })) };
    this.sim = new BottiSim(cfg);
    this.humans = this.seatInfo.map((s, i) => (s.cpu || s.remote ? -1 : i)).filter((i) => i >= 0);
    root.innerHTML = `<canvas class="bt-cv"></canvas><div class="bt-hud ${o.touchUI ? 'touch' : ''}">
      <div class="bt-top"><div class="bt-title" id="bt-title"></div><div class="bt-mid" id="bt-mid"></div><div class="bt-right"><span class="bt-time" id="bt-time"></span><button class="bt-pausebtn" id="bt-pausebtn" aria-label="Pausa">II</button></div></div>
      <div class="bt-banner" id="bt-banner"></div><div class="bt-toast" id="bt-toast"></div>
      <div class="bt-bottom" id="bt-bottom"></div>
    </div>`;
    this.cv = root.querySelector('.bt-cv'); this.$ = (id) => root.querySelector('#' + id);
    const tier = this.tier = o.tier;
    const r = this.renderer = new THREE.WebGLRenderer({ canvas: this.cv, antialias: tier !== 'low', powerPreference: 'high-performance' });
    r.setPixelRatio(pixelRatio(1.75)); r.outputColorSpace = THREE.SRGBColorSpace;
    this.shadows = tier !== 'low';
    if (this.shadows) { r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap; }
    this.fxScale = tier === 'low' ? 0.5 : 1;
    this.guard = new FrameGuard([
      { fps: 42, run: () => { if (r.getPixelRatio() <= 1.001) return false; r.setPixelRatio(1); this.resize(); } },
      { fps: 34, run: () => { if (!this.shadows) return false; this.shadows = false; r.shadowMap.enabled = false; this.sun.castShadow = false; for (const v of this.pv.values()) v.blob.visible = true; this.scene.traverse((m) => { if (m.material) m.material.needsUpdate = true; }); } },
      { fps: 28, run: () => { this.fxScale = 0.4; } },
    ]);
    this.buildScene();
    const devs = this.seatInfo.map((s, i) => (this.online ? (i === this.me ? s.dev : 'remote') : s.dev));
    this.input = new BottiInput(devs, { onPause: () => this.togglePause(), live: () => !this.paused && !(this.over && performance.now() - this.overAt > 900) });
    if (devs.includes('touch')) { this.touch = this.input.touch = new TouchPad(root.querySelector('.bt-hud')); }
    this.$('bt-pausebtn').addEventListener('click', () => this.togglePause());
    this.onVis = () => { if (document.hidden && !this.paused && !this.over && !this.online) this.togglePause(true); };
    document.addEventListener('visibilitychange', this.onVis);
    this.recs = this.sim.players.map(() => blankInput());
    if (this.online) this.startNet();
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(root);
    this.resize();
    this.syncCells(true);
    this.sync(0.001);
    this.banner(...this.introText());
    this.last = performance.now(); this.loop = this.loop.bind(this); this.raf = requestAnimationFrame(this.loop);
    document.activeElement?.blur?.();
  }
  startNet() {
    const N = this.online;
    if (N.role === 'host') {
      this.net = new BtHost(N.room, this.sim, { order: N.order });
      this.net.onAway = (i, away) => this.toast(`${this.seatInfo[i].name} ${away ? 'si è disconnesso: gioca la CPU' : 'è tornato'}`, this.seatInfo[i].color);
      this.seatInfo.forEach((s, i) => { if (N.order[i] < 0) this.sim.autopilot(i, true); });
    } else {
      this.net = new BtGuest(N.room, this.sim, { me: this.me });
      this.net.onEnd = (r) => { if (this.ended) return; this.ended = true; this.over = true; this.overAt = performance.now(); this.o.onEnd?.(r); };
    }
  }

  // ---------- scene
  buildScene() {
    const o = this.o, sim = this.sim;
    const thId = sim.adv ? WORLD_THEME[sim.world] || 'giardino' : (THEMES[o.arena] ? o.arena : 'classica');
    const th = this.theme = THEMES[thId];
    const scene = this.scene = new THREE.Scene();
    scene.background = new THREE.Color(th.bg); scene.fog = new THREE.Fog(th.bg, 40, 90);
    scene.add(new THREE.HemisphereLight('#ffffff', th.floorB, th.night ? 0.85 : 1.05));
    const sun = this.sun = new THREE.DirectionalLight(th.night ? '#ffc6a0' : '#fff3dc', th.night ? 1.4 : 1.75);
    sun.position.set(W / 2 - 7, 20, H / 2 + 9); sun.target.position.set(W / 2, 0, H / 2); scene.add(sun, sun.target);
    if (this.shadows) { sun.castShadow = true; sun.shadow.mapSize.set(this.tier === 'high' ? 2048 : 1024, this.tier === 'high' ? 2048 : 1024); const c = sun.shadow.camera; c.left = -12; c.right = 12; c.top = 12; c.bottom = -12; c.near = 4; c.far = 50; sun.shadow.bias = -0.0008; sun.shadow.normalBias = 0.03; }
    if (th.night) { const pl = new THREE.PointLight('#ff6a2a', 1.6, 30); pl.position.set(W / 2, 5, H / 2); scene.add(pl); }
    const table = new THREE.Mesh(new THREE.PlaneGeometry(140, 110), new THREE.MeshLambertMaterial({ color: th.table })); table.rotation.x = -Math.PI / 2; table.position.set(W / 2, -0.62, H / 2); table.receiveShadow = true; scene.add(table);
    const slab = new THREE.Mesh(new THREE.BoxGeometry(W + 0.6, 0.6, H + 0.6), lam(th.rim)); slab.position.set(W / 2, -0.31, H / 2); slab.castShadow = true; slab.receiveShadow = true; scene.add(slab);
    const tex = checkerTexture(th.floorA, th.floorB); tex.repeat.set(W / 2, H / 2);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshLambertMaterial({ map: tex })); floor.rotation.x = -Math.PI / 2; floor.position.set(W / 2, 0.001, H / 2); floor.receiveShadow = true; scene.add(floor);
    // walls: instanced blocks + caps (static ones once; fallen ones are added during the sudden death)
    const maxW = W * H;
    this.wallBody = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), lam(th.wall), maxW);
    this.wallCap = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), lam(th.wallTop), maxW);
    for (const m of [this.wallBody, this.wallCap]) { m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; scene.add(m); }
    // crates
    this.crateBody = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color: '#ffffff', flatShading: true }), maxW);
    this.crateBand = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), lam(th.band), maxW * 2);
    this.crateLid = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), lam(th.lid, { emissive: th.lid, emissiveIntensity: 0.15 }), maxW);
    for (const m of [this.crateBody, this.crateBand, this.crateLid]) { m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; scene.add(m); }
    // flames: one instanced mesh, coloured per cell
    this.flame = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.92, depthWrite: false }), maxW);
    this.flameCore = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: '#fff6c8', transparent: true, opacity: 0.95, depthWrite: false }), maxW);
    for (const m of [this.flame, this.flameCore]) { m.frustumCulled = false; m.renderOrder = 4; m.count = 0; scene.add(m); }
    // sudden death warnings
    this.warn = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.92, 0.92).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ff3040', transparent: true, opacity: 0.5, depthWrite: false }), 6); this.warn.count = 0; this.warn.renderOrder = 2; scene.add(this.warn);
    // door
    const door = this.door = new THREE.Group();
    const frame = lam('#7a5a3a'); { const m = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.9, 0.14), frame); m.position.set(-0.38, 0.45, 0); door.add(m); }
    { const m = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.9, 0.14), frame); m.position.set(0.38, 0.45, 0); door.add(m); }
    { const m = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.16, 0.18), frame); m.position.set(0, 0.92, 0); door.add(m); }
    this.portal = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.8), new THREE.MeshBasicMaterial({ color: '#3a3f52', side: THREE.DoubleSide })); this.portal.position.set(0, 0.42, 0); door.add(this.portal);
    this.doorPad = new THREE.Mesh(new THREE.CircleGeometry(0.45, 20).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#7dffb0', transparent: true, opacity: 0, depthWrite: false })); this.doorPad.position.y = 0.02; door.add(this.doorPad);
    door.visible = false; scene.add(door);
    // fx
    const big = this.tier === 'low' ? 0.5 : 1;
    this.smoke = new Parts(scene, Math.round(500 * big), false, { gravity: -0.6, drag: 1.6, order: 5 });
    this.sparks = new Parts(scene, Math.round(600 * big), true, { gravity: 5, drag: 2.4, order: 6 });
    this.debris = new Debris(scene, Math.round(160 * big)); this.rings = new Rings(scene, 16);
    this.blobTex = softTexture(); this.scorch = new Marks(scene, 40, '#ffffff', 0.012, 14, this.blobTex);
    // players
    this.sim.players.forEach((p, i) => this.addPlayerView(p, i));
    // camera
    this.cam = new THREE.PerspectiveCamera(36, 1, 0.5, 200);
    this.center = new THREE.Vector3(W / 2, 0, H / 2);
    this.buildWalls();
  }
  addPlayerView(p, i) {
    const s = this.seatInfo[i], mk = makeBot(s.char);
    mk.g.traverse((c) => { if (c.isMesh) c.castShadow = true; });
    const blob = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: this.blobTex, transparent: true, depthWrite: false })); blob.position.y = 0.015; blob.visible = !this.shadows; this.scene.add(blob);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.38, 0.47, 28).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: s.color, transparent: true, opacity: 0.85, depthWrite: false })); ring.position.y = 0.02; ring.renderOrder = 2; this.scene.add(ring);
    const shield = new THREE.Mesh(new THREE.IcosahedronGeometry(0.5, 1), new THREE.MeshBasicMaterial({ color: '#9fe9ff', transparent: true, opacity: 0.25, depthWrite: false, blending: THREE.AdditiveBlending })); shield.position.y = 0.38; shield.visible = false; mk.g.add(shield);
    this.scene.add(mk.g);
    this.pv.set(i, { ...mk, blob, ring, shield, lx: p.x, ly: p.y, walk: 0, yaw: 0, dead: false, deadT: 0, flash: 0 });
  }
  buildWalls() {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), pv = new THREE.Vector3(), sv = new THREE.Vector3(); let k = 0;
    const cells = this.sim.cells;
    this.wallSet = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (cells[idx(x, y)] !== 1) continue; this.wallSet[idx(x, y)] = 1;
      const edge = x === 0 || y === 0 || x === W - 1 || y === H - 1;
      this.wallBody.setMatrixAt(k, m.compose(pv.set(x + 0.5, 0.36, y + 0.5), q, sv.set(0.98, 0.72, 0.98)));
      this.wallCap.setMatrixAt(k, m.compose(pv.set(x + 0.5, 0.77, y + 0.5), q, sv.set(edge ? 0.98 : 0.84, 0.12, edge ? 0.98 : 0.84)));
      k++;
    }
    this.wallN = k; this.wallBody.count = this.wallCap.count = k; this.wallBody.instanceMatrix.needsUpdate = this.wallCap.instanceMatrix.needsUpdate = true;
    this.falls.length = 0;
  }
  // sudden-death block: drops from above
  addFall(x, y) {
    if (this.wallSet[idx(x, y)]) return; this.wallSet[idx(x, y)] = 1;
    const k = this.wallN++; this.wallBody.count = this.wallCap.count = this.wallN;
    this.falls.push({ k, x, y, t: 0 });
  }

  // ---------- layout and camera: the whole board fits between the HUD bars
  resize() {
    const w = this.root.clientWidth || innerWidth, h = this.root.clientHeight || innerHeight;
    this.Wpx = w; this.Hpx = h; this.renderer.setSize(w, h, false);
    this.cam.aspect = w / h; this.cam.updateProjectionMatrix();
    const hud = this.root.querySelector('.bt-hud'); hud.classList.toggle('portrait', h > w * 1.05); hud.classList.toggle('compact', w < 760 || h < 520);
    const k = (h * this.renderer.getPixelRatio()) / (2 * Math.tan((36 * Math.PI) / 360));
    for (const p of [this.smoke, this.sparks]) p.uScale.value = k;
    this.fitCamera();
  }
  fitCamera() {
    const portrait = this.Hpx > this.Wpx * 1.05;
    const el = (portrait ? 66 : 60) * Math.PI / 180, cam = this.cam, c = this.center;
    const hud = this.root.querySelector('.bt-hud'), topEl = hud?.querySelector('.bt-top'), botEl = hud?.querySelector('.bt-bottom');
    const top = Math.max(this.Hpx < 520 ? 34 : 50, topEl ? topEl.offsetHeight + 8 : 0);
    let bot = Math.max(8, botEl && !this.touch ? botEl.offsetHeight + 6 : 0); // with touch the card is not at the bottom
    if (this.touch && portrait) bot = Math.max(bot, this.Hpx * 0.24);
    else if (this.touch) bot = Math.max(bot, 12);
    const cp = [[0, 0], [W, 0], [0, H], [W, H]], hs = [0, 0.9];
    const shift = -(top - bot) / this.Hpx;
    cam.clearViewOffset();
    let lo = 6, hi = 120;
    const place = (d) => { cam.position.set(c.x, d * Math.sin(el), c.z + d * Math.cos(el)); cam.up.set(0, 1, 0); cam.lookAt(c); cam.updateMatrixWorld(); };
    const v = new THREE.Vector3();
    const side = portrait ? 0.985 : 0.96;
    const fits = (d) => {
      place(d); let mnx = 9, mxx = -9, mny = 9, mxy = -9;
      for (const [x, z] of cp) for (const y of hs) { v.set(x, y, z).project(cam); mnx = Math.min(mnx, v.x); mxx = Math.max(mxx, v.x); mny = Math.min(mny, v.y); mxy = Math.max(mxy, v.y); }
      return mnx > -side && mxx < side && mxy + shift < 1 - (top / this.Hpx) * 2 && mny + shift > -1 + (bot / this.Hpx) * 2;
    };
    for (let i = 0; i < 20; i++) { const mid = (lo + hi) / 2; if (fits(mid)) hi = mid; else lo = mid; }
    place(hi);
    cam.setViewOffset(this.Wpx, this.Hpx, 0, -(top - bot) / 2, this.Wpx, this.Hpx);
    this.base = cam.position.clone();
  }

  // ---------- input
  readInputs() {
    const sim = this.sim, out = this.recs;
    for (let i = 0; i < sim.players.length; i++) {
      const s = this.seatInfo[i];
      if (this.online) {
        if (i === this.me) this.input.read(i, out[i]);
        else if (this.net instanceof BtHost && this.online.order[i] >= 0) this.net.input(i, out[i]);
        else Object.assign(out[i], blankInput());
        continue;
      }
      if (s.cpu) continue;
      if (this.override?.[i]) { Object.assign(out[i], blankInput(), this.override[i]); continue; }
      this.input.read(i, out[i]);
    }
    if (this.paused && this.online) Object.assign(out[this.me], blankInput());
    return out;
  }
  togglePause(force) {
    if (this.over) return;
    this.paused = force ?? !this.paused;
    this.input.keys.clear();
    this.touch?.show(!this.paused);
    this.o.onPause?.(this.paused);
  }

  // ---------- frame
  loop(now) {
    this.raf = requestAnimationFrame(this.loop);
    const dt = Math.max(0, Math.min(0.05, (now - this.last) / 1000)); this.last = Math.max(this.last, now);
    if (this.hold) return;
    this.input.pollPause();
    if (!this.paused || this.online) for (let i = this.fastForward() ? 3 : 1; i > 0; i--) this.step(dt);
    this.render();
    if (!this.paused) this.guard.tick();
  }
  // battles: with every person out, the CPUs settle the round at triple speed instead of making them wait
  fastForward() {
    const S = this.sim, on = this.battle && !this.online && this.humans.length > 0 && S.state === 'play' && !this.humans.some((i) => S.players[i].alive);
    if (on !== !!this.ffwd) { this.ffwd = on; this.root.querySelector('.bt-hud')?.classList.toggle('ffwd', on); }
    return on;
  }
  // one step of everything but drawing (tests drive this directly)
  step(dt) {
    this.clock += dt;
    const sim = this.sim;
    if (this.guest) {
      const rec = this.readInputs()[this.me];
      this.net.sendInput(this.paused ? blankInput() : rec, dt);
      this.net.update(dt);
      for (const e of this.net.takeEvents()) this.onEvent(e);
    } else if (!this.ended && (!this.paused || this.online)) {
      const recs = this.readInputs();
      sim.step(dt, recs);
      if (sim.state === 'won' || sim.state === 'lost' || sim.state === 'over') { this.endT += dt; if (this.endT > (sim.state === 'won' ? 1.4 : 1.8)) this.finish(); }
    }
    if (!this.guest) { for (const e of sim.ev) { this.onEvent(e); this.net?.event(e); } sim.ev.length = 0; this.net?.update(dt); }
    this.sync(dt);
    this.hudUpdate();
  }

  // ---------- events -> fx and sound
  pan(x) { return Math.max(-1, Math.min(1, (x / W) * 2 - 1)) * 0.7; }
  S(f, ...a) { if (this.snd) try { bsfx[f](...a); } catch {} }
  pcol(i) { return this.seatInfo[i]?.color || '#ff7a1a'; }
  onEvent(e) {
    const fx = this.fxScale, sh = reduced() ? 0.3 : 1;
    switch (e.t) {
      case 'place': this.rings.add(e.x + 0.5, e.y + 0.5, 0.55, e.p >= 0 ? this.pcol(e.p) : '#ff6a2a', 0.25, 0.05); this.S('place', this.pan(e.x)); break;
      case 'boom': this.boom(e); this.S('boom', this.pan(e.x), e.chain || 0, e.r > 3 ? 1.2 : 1); this.shake = Math.min(1.2, Math.max(this.shake, 0.38 * sh) + 0.1 * sh * (e.chain || 0)); if (this.humans.length && !this.online) rumble(0.35, 120); break;
      case 'crate': {
        const th = this.theme;
        for (let k = 0; k < Math.ceil(8 * fx); k++) { const a = Math.random() * 6.28, s = 1.5 + Math.random() * 3; this.debris.emit(e.x + 0.5, 0.45, e.y + 0.5, Math.cos(a) * s, 3 + Math.random() * 3.5, Math.sin(a) * s, 0.12 + Math.random() * 0.14, k % 3 ? th.crate : th.band); }
        this.S('crate', this.pan(e.x)); break;
      }
      case 'item': { const I = ITEMS[e.item]; if (I) { this.rings.add(e.x + 0.5, e.y + 0.5, 0.7, I.color, 0.4, 0.06); for (let k = 0; k < Math.ceil(6 * fx); k++) { const c = rgb(I.color), a = Math.random() * 6.28; this.sparks.emit(e.x + 0.5, 0.4, e.y + 0.5, Math.cos(a) * 1.5, 2 + Math.random() * 2, Math.sin(a) * 1.5, c[0], c[1], c[2], 0.16, 0.5); } } break; }
      case 'burnItem': for (let k = 0; k < Math.ceil(6 * fx); k++) this.smoke.emit(e.x + 0.5, 0.4, e.y + 0.5, (Math.random() - 0.5) * 1.5, 1, (Math.random() - 0.5) * 1.5, 0.3, 0.3, 0.3, 0.3, 0.6, 0.6); this.S('burn', this.pan(e.x)); break;
      case 'pick': {
        const I = ITEMS[e.item]; this.rings.add(e.x + 0.5, e.y + 0.5, 0.9, I.color, 0.4, 0.06);
        for (let k = 0; k < Math.ceil(12 * fx); k++) { const c = rgb(I.color), a = Math.random() * 6.28; this.sparks.emit(e.x + 0.5, 0.5, e.y + 0.5, Math.cos(a) * 2.5, 2 + Math.random() * 2.5, Math.sin(a) * 2.5, c[0], c[1], c[2], 0.18, 0.5); }
        this.S('pick', this.pan(e.x), e.item);
        const v = this.pv.get(e.p); if (v) v.pop = 0.25;
        if (this.isLocalHuman(e.p)) this.toast(`${I.name}: ${I.desc}`, I.color);
        break;
      }
      case 'kick': this.S('kick', this.pan(e.x)); this.rings.add(e.x + 0.5, e.y + 0.5, 0.6, '#6dff7a', 0.2, 0.05); break;
      case 'stop': this.S('stop', this.pan(e.x)); break;
      case 'remote': this.S('remote'); break;
      case 'shield': { const v = this.pv.get(e.p); if (v) v.flash = 0.3; this.rings.add(e.x, e.y, 1.1, '#9fe9ff', 0.4, 0.3); this.S('shield', this.pan(e.x)); break; }
      case 'die': {
        const v = this.pv.get(e.p), col = this.pcol(e.p);
        for (let k = 0; k < Math.ceil(14 * fx); k++) { const a = Math.random() * 6.28, s = 2 + Math.random() * 4; this.debris.emit(e.x, 0.5, e.y, Math.cos(a) * s, 4 + Math.random() * 4, Math.sin(a) * s, 0.08 + Math.random() * 0.12, k % 3 === 0 ? '#c9a64a' : col, 2); }
        for (let k = 0; k < Math.ceil(10 * fx); k++) { const a = Math.random() * 6.28; this.sparks.emit(e.x, 0.6, e.y, Math.cos(a) * 3, 3 + Math.random() * 2, Math.sin(a) * 3, 1, 0.9, 0.4, 0.16, 0.5); }
        this.rings.add(e.x, e.y, 1.3, col, 0.5, 0.08);
        this.S('die', this.pan(e.x)); this.shake = Math.max(this.shake, 0.6 * sh);
        if (v) { v.dead = true; v.deadT = 0; }
        if (this.isLocalHuman(e.p)) rumble(0.9, 300);
        const nm = this.seatInfo[e.p]?.name;
        if (this.battle && nm) this.toast(e.by === e.p ? `${nm} si è fatto saltare!` : e.by >= 0 ? `${this.seatInfo[e.by]?.name || ''} ha preso ${nm}` : `${nm} schiacciato!`, col);
        break;
      }
      case 'respawn': { const v = this.pv.get(e.p); if (v) { v.dead = false; v.deadT = 0; } this.rings.add(e.x + 0.5, e.y + 0.5, 1, '#ffffff', 0.5, 0.05); break; }
      case 'edie': case 'bossDie': {
        const T = ENEMIES[e.type] || BOSSES[e.type], col = T?.color || '#fff', boss = e.t === 'bossDie';
        for (let k = 0; k < Math.ceil((boss ? 40 : 12) * fx); k++) { const a = Math.random() * 6.28, s = (boss ? 3 : 2) + Math.random() * 4; this.debris.emit(e.x, 0.5, e.y, Math.cos(a) * s, 4 + Math.random() * 5, Math.sin(a) * s, 0.08 + Math.random() * (boss ? 0.25 : 0.12), col, 2); }
        this.rings.add(e.x, e.y, boss ? 3 : 1.1, col, boss ? 0.9 : 0.4, 0.08);
        if (boss) { this.S('bossDie'); this.shake = Math.max(this.shake, 1.1 * sh); this.banner(`${BOSSES[e.type].name} è a pezzi!`, 'La porta è aperta', 2000, '#7dffb0'); rumble(1, 500); }
        else this.S('enemy', this.pan(e.x));
        break;
      }
      case 'ehit': case 'bossHit': { const v = this.ev2.get(e.id); if (v) v.flash = 0.25; if (e.t === 'bossHit') { this.S('bossHit', this.pan(e.x)); this.shake = Math.max(this.shake, 0.4 * sh); } break; }
      case 'summon': this.rings.add(e.x + 0.5, e.y + 0.5, 0.9, '#c9d6ff', 0.4, 0.05); this.S('summon', this.pan(e.x)); break;
      case 'charge': this.S('summon', this.pan(e.x)); break;
      case 'slam': this.S('slam', this.pan(e.x)); this.shake = Math.max(this.shake, 0.3 * sh); break;
      case 'door': this.rings.add(e.x + 0.5, e.y + 0.5, 1.2, '#ffffff', 0.5, 0.05); break;
      case 'allClear': this.banner('Nemici sconfitti!', 'Trova la porta sotto le casse', 1800, '#7dffb0'); break;
      case 'open': this.S('door'); this.banner('La porta è aperta!', 'Raggiungila per finire il livello', 1600, '#7dffb0'); break;
      case 'hurry': this.S('hurry'); this.banner('Morte improvvisa!', 'L’arena si stringe', 1600, '#ff5a5a'); break;
      case 'round': if (e.n > 1 || this.lastRound) { this.resetVisuals(); } this.lastRound = e.n; if (this.snd) try { bsfx.count(false); } catch {} this.banner(...this.introText()); break;
      case 'go': this.banner('Via!', '', 700); if (this.snd) try { bsfx.count(true); } catch {} break;
      case 'roundEnd': { const w = e.w, nm = w < 0 ? 'Pareggio!' : `${this.seatInfo[w]?.name} vince il round!`; this.banner(nm, this.scoreLine(e.wins), 2000, w >= 0 ? this.pcol(w) : null); if (w >= 0 && this.snd) try { uisfx.win?.(); } catch {} break; }
      case 'won': this.banner('Livello superato!', '', 1400, '#7dffb0'); try { if (this.snd) uisfx.win(); } catch {} break;
      case 'lost': this.banner('Niente più vite', '', 1400, '#ff6a6a'); break;
      default: break;
    }
  }
  isLocalHuman(i) { return this.online ? i === this.me : i >= 0 && !this.seatInfo[i]?.cpu; }
  boom(e) {
    const fx = this.fxScale, x = e.x + 0.5, z = e.y + 0.5, col = e.p >= 0 ? rgb(this.pcol(e.p)) : [1, 0.4, 0.1];
    this.rings.add(x, z, 1.5 + (e.chain ? 0.3 : 0), '#ffb347', 0.45, 0.1); this.rings.add(x, z, 0.9, '#fff3b0', 0.25, 0.15);
    for (let k = 0; k < Math.ceil(20 * fx); k++) { const a = Math.random() * 6.28, s = 1 + Math.random() * 3.5; this.sparks.emit(x, 0.5, z, Math.cos(a) * s, 1.5 + Math.random() * 4, Math.sin(a) * s, 1, 0.55 + Math.random() * 0.35, 0.15, 0.3 + Math.random() * 0.25, 0.4 + Math.random() * 0.3); }
    for (let k = 0; k < Math.ceil(10 * fx); k++) { const a = Math.random() * 6.28, s = Math.random() * 1.6; this.smoke.emit(x, 0.5, z, Math.cos(a) * s, 0.9 + Math.random(), Math.sin(a) * s, 0.3, 0.28, 0.27, 0.45, 1 + Math.random() * 0.6, 0.9); }
    // fire along the arms of the blast
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    (e.reach || [0, 0, 0, 0]).forEach((n, d) => {
      for (let s = 1; s <= n; s++) { const px = x + dirs[d][0] * s, pz = z + dirs[d][1] * s; for (let k = 0; k < Math.ceil(3 * fx); k++) this.sparks.emit(px + (Math.random() - 0.5) * 0.5, 0.4, pz + (Math.random() - 0.5) * 0.5, dirs[d][0] * 2 + (Math.random() - 0.5), 1 + Math.random() * 2, dirs[d][1] * 2 + (Math.random() - 0.5), 1, 0.5 + Math.random() * 0.3, 0.1, 0.28, 0.35); }
      if (n > 0) this.smoke.emit(x + dirs[d][0] * n, 0.4, z + dirs[d][1] * n, dirs[d][0], 0.8, dirs[d][1], 0.35, 0.33, 0.32, 0.4, 0.9, 0.7);
    });
    for (let k = 0; k < Math.ceil(4 * fx); k++) this.sparks.emit(x, 0.6, z, (Math.random() - 0.5) * 2, 3 + Math.random() * 2, (Math.random() - 0.5) * 2, col[0], col[1], col[2], 0.25, 0.4);
    this.scorch.add(x, z, 1.1, Math.random() * 6.28);
  }
  resetVisuals() {
    for (const [, v] of this.ev2) v.g.parent?.remove(v.g); this.ev2.clear();
    for (const [, v] of this.bv) v.g.parent?.remove(v.g); this.bv.clear();
    for (const [, v] of this.iv) v.g.parent?.remove(v.g); this.iv.clear();
    for (const v of this.pv.values()) { v.dead = false; v.deadT = 0; v.g.visible = true; v.g.position.y = 0; v.body.rotation.set(0, 0, 0); v.g.scale.setScalar(1); }
    this.debris.clear(); this.rings.clear(); this.scorch.clear();
    this.cellSig = ''; this.syncCells(true);
  }

  // ---------- HUD
  banner(text, sub = '', ms = 1500, color = null) {
    const el = this.$('bt-banner'); if (!el) return;
    el.innerHTML = `<b${color ? ` style="color:${color}"` : ''}>${esc(text)}</b>${sub ? `<span>${esc(sub)}</span>` : ''}`;
    el.classList.remove('on'); void el.offsetWidth; el.classList.add('on'); this.bannerT = ms / 1000;
  }
  toast(text, color) { const el = this.$('bt-toast'); if (!el) return; el.innerHTML = `<span style="--c:${color || '#fff'}">${esc(text)}</span>`; el.classList.remove('on'); void el.offsetWidth; el.classList.add('on'); this.toastT = 2; }
  introText() {
    const o = this.o, sim = this.sim;
    if (o.mode === 'avventura') { const B = sim.level.boss ? BOSSES[sim.level.boss.type] : null; return [`${WORLDS[sim.world].name} ${((o.level - 1) % 6) + 1}`, B ? `Boss: ${B.name}` : sim.name, 2000]; }
    if (o.mode === 'sfida') return ['Sfida del giorno', sim.twist ? `${sim.twist.name}: ${sim.twist.desc}` : '', 2400];
    return [`Round ${sim.round}`, this.scoreLine(), 1600];
  }
  scoreLine(w) { const wins = w || this.sim.wins; return this.seatInfo.map((s, i) => `${s.name} ${wins[i] ?? 0}`).join(' · '); }
  hudUpdate() {
    const sim = this.sim, o = this.o;
    const ps = sim.players.map((p) => `${p.alive ? 1 : 0}${p.bombs}${p.range}${p.speed}${p.kick ? 'k' : ''}${p.remote ? 'r' : ''}${p.shield ? 's' : ''}${p.lives}`).join('|');
    const key = `${sim.state}|${sim.round}|${Math.floor(sim.time)}|${ps}|${sim.wins.join()}|${sim.enemies.length}|${sim.doorOpen}|${sim.boss?.hp ?? ''}|${this.online ? this.online.away?.join() : ''}`;
    if (key === this.hudKey) return;
    this.hudKey = key;
    const stats = (p) => `<span class="st" title="Bombe">●${p.bombs}</span><span class="st" title="Fiamma">✹${p.range}</span>${p.speed ? `<span class="st" title="Velocità">»${p.speed}</span>` : ''}${p.kick ? '<em style="--c:#6dff7a">Calcio</em>' : ''}${p.remote ? '<em style="--c:#ff4fa0">Telecomando</em>' : ''}${p.shield ? '<em style="--c:#9fe9ff">Scudo</em>' : ''}`;
    if (this.battle) {
      this.$('bt-title').innerHTML = `<b>${esc(sim.name)}</b><span>${o.mode === 'online' ? 'Online' : 'Battaglia'} · primo a ${o.rounds}</span>`;
      this.$('bt-mid').innerHTML = this.seatInfo.map((s, i) => { const p = sim.players[i]; const pips = Array.from({ length: o.rounds }, (_, k) => `<i class="${k < sim.wins[i] ? 'on' : ''}"></i>`).join(''); return `<div class="bt-score ${p.alive ? '' : 'dead'} ${this.online && i === this.me ? 'me' : ''}" style="--c:${s.color}"><b>${esc(s.name)}</b><span>${pips}</span></div>`; }).join('');
      const left = Math.max(0, o.roundTime - sim.time);
      const tEl = this.$('bt-time'); tEl.textContent = sim.hurry ? '!!' : mmss(left); tEl.className = `bt-time ${left < 15 ? 'late' : ''}`;
      const show = this.online ? [this.me] : this.humans;
      this.$('bt-bottom').innerHTML = show.map((i) => { const s = this.seatInfo[i], p = sim.players[i]; return `<div class="bt-card ${p.alive ? '' : 'dead'}" style="--c:${s.color}"><i></i><b>${esc(s.name)}</b>${stats(p)}</div>`; }).join('');
    } else {
      const p = sim.players[0], alive = sim.enemies.filter((e) => e.alive).length;
      this.$('bt-title').innerHTML = o.mode === 'avventura' ? `<b>${esc(WORLDS[sim.world].name)} ${((o.level - 1) % 6) + 1}</b><span>${esc(sim.name)}</span>` : `<b>Sfida del giorno</b><span>${esc(sim.twist?.name || '')}</span>`;
      const boss = sim.enemies.find((e) => e.boss && e.alive);
      this.$('bt-mid').innerHTML = `<div class="bt-lives">${Array.from({ length: 3 }, (_, k) => `<i class="${k < p.lives ? 'on' : ''}">♥</i>`).join('')}</div>` + (boss ? `<div class="bt-boss"><b>${esc(BOSSES[boss.type].name)}</b><span><i style="width:${(boss.hp / boss.maxHp) * 100}%"></i></span></div>` : `<div class="bt-foes"><b>${alive}</b><span>${sim.doorOpen ? 'porta aperta!' : alive === 1 ? 'nemico' : 'nemici'}</span></div>`);
      const tEl = this.$('bt-time'); tEl.textContent = mmss(sim.time); tEl.className = `bt-time ${sim.par && sim.time > sim.par ? 'late' : ''}`;
      this.$('bt-bottom').innerHTML = `<div class="bt-card" style="--c:${this.seatInfo[0].color}"><i></i><b>${esc(this.seatInfo[0].name)}</b>${stats(p)}</div>`;
    }
    this.touch?.setAct(sim.players[this.me]?.remote);
    const topEl = this.root.querySelector('.bt-top'), botEl = this.root.querySelector('.bt-bottom');
    const hk = `${topEl?.offsetHeight}|${botEl?.offsetHeight}`; if (hk !== this.layoutKey) { this.layoutKey = hk; this.fitCamera(); }
  }

  // ---------- visuals follow the sim
  syncCells(force) {
    const cells = this.sim.cells; let sig = '';
    for (let i = 0; i < cells.length; i++) sig += cells[i] === 2 ? 'c' : cells[i] === 3 ? 'b' : cells[i] === 1 ? '#' : '.';
    if (!force && sig === this.cellSig) return; this.cellSig = sig;
    // walls: a new round rebuilds them, sudden-death blocks drop in (also on guests that missed an event)
    if (this.wallSet) {
      let gone = false; const add = [];
      for (let i = 0; i < cells.length; i++) { if (this.wallSet[i] && cells[i] !== 1) gone = true; else if (!this.wallSet[i] && cells[i] === 1) add.push(i); }
      if (gone || add.length > 30) this.buildWalls(); else for (const i of add) this.addFall(i % W, (i / W) | 0);
    }
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), pv = new THREE.Vector3(), sv = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), col = new THREE.Color(), th = this.theme; let k = 0, b = 0;
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i]; if (c !== 2 && c !== 3) continue;
      const x = i % W, y = (i / W) | 0, j = ((x * 7 + y * 13) % 5 - 2) * 0.02, burnt = c === 3, s = burnt ? 0.7 : 1;
      this.crateBody.setMatrixAt(k, m.compose(pv.set(x + 0.5, 0.4 * s, y + 0.5), q.setFromAxisAngle(up, j), sv.set(0.84 * s, 0.8 * s, 0.84 * s)));
      this.crateBody.setColorAt(k, col.set(burnt ? '#3a2a22' : th.crate));
      this.crateLid.setMatrixAt(k, m.compose(pv.set(x + 0.5, 0.82 * s, y + 0.5), q, sv.set(0.9 * s, 0.07, 0.9 * s)));
      this.crateBand.setMatrixAt(b++, m.compose(pv.set(x + 0.5, 0.4 * s, y + 0.5), q, sv.set(0.88 * s, 0.14 * s, 0.88 * s)));
      this.crateBand.setMatrixAt(b++, m.compose(pv.set(x + 0.5, 0.4 * s, y + 0.5), q.setFromAxisAngle(up, Math.PI / 4), sv.set(0.12, 0.78 * s, 1.1 * s)));
      q.identity(); k++;
    }
    this.crateBody.count = this.crateLid.count = k; this.crateBand.count = b;
    for (const mm of [this.crateBody, this.crateBand, this.crateLid]) mm.instanceMatrix.needsUpdate = true;
    if (this.crateBody.instanceColor) this.crateBody.instanceColor.needsUpdate = true;
  }
  sync(dt) {
    const sim = this.sim, clock = this.clock;
    const M = this.m4 || (this.m4 = new THREE.Matrix4()), Q = this.q4 || (this.q4 = new THREE.Quaternion()), P = this.p3 || (this.p3 = new THREE.Vector3()), Sv = this.s3 || (this.s3 = new THREE.Vector3()), C = this.c3 || (this.c3 = new THREE.Color());
    this.syncCells(false);
    // walls that fell (sudden death)
    for (const f of this.falls) {
      f.t += dt; const k = Math.min(1, f.t / 0.28), y = 0.36 + (1 - k * k) * 6;
      this.wallBody.setMatrixAt(f.k, M.compose(P.set(f.x + 0.5, y, f.y + 0.5), Q.identity(), Sv.set(0.98, 0.72, 0.98)));
      this.wallCap.setMatrixAt(f.k, M.compose(P.set(f.x + 0.5, y + 0.41, f.y + 0.5), Q, Sv.set(0.98, 0.12, 0.98)));
      if (k >= 1 && !f.done) { f.done = true; this.S('fall', this.pan(f.x)); this.shake = Math.max(this.shake, 0.12); for (let j = 0; j < Math.ceil(5 * this.fxScale); j++) { const a = Math.random() * 6.28; this.smoke.emit(f.x + 0.5, 0.1, f.y + 0.5, Math.cos(a) * 2, 0.4, Math.sin(a) * 2, 0.8, 0.78, 0.72, 0.3, 0.6, 0.8); } }
    }
    if (this.falls.length) { this.wallBody.instanceMatrix.needsUpdate = this.wallCap.instanceMatrix.needsUpdate = true; this.falls = this.falls.filter((f) => !f.done || f.t < 0.3); }
    // warnings for the next falling blocks
    let nw = 0;
    if (sim.hurry && sim.sdOrder) for (let k = 0; k < 4 && sim.sdi + k < sim.sdOrder.length; k++) { const i = sim.sdOrder[sim.sdi + k]; if (sim.cells[i] === 1) continue; this.warn.setMatrixAt(nw++, M.compose(P.set((i % W) + 0.5, 0.03, ((i / W) | 0) + 0.5), Q.identity(), Sv.setScalar(0.7 + 0.3 * Math.abs(Math.sin(clock * 9))))); }
    this.warn.count = nw; this.warn.instanceMatrix.needsUpdate = true;
    // flames
    let nf = 0;
    for (let i = 0; i < W * H; i++) {
      const t = sim.fire[i]; if (t <= 0) continue;
      const d = sim.fireDir[i], x = (i % W) + 0.5, z = ((i / W) | 0) + 0.5, k = Math.min(1, t / 0.55), pulse = 0.85 + 0.15 * Math.sin(clock * 40 + i), grow = Math.min(1, (0.55 - t) * 14 + 0.3);
      const h = (0.55 + 0.25 * k) * pulse, wv = Math.max(0.25, 0.82 * k * grow);
      let sx = wv, sz = wv;
      if (d & 4) { sx = sz = 0.95 * grow; } else if (d & 1) { sx = 1.02; sz = wv * 0.8; } else if (d & 2) { sz = 1.02; sx = wv * 0.8; }
      this.flame.setMatrixAt(nf, M.compose(P.set(x, h / 2, z), Q.identity(), Sv.set(sx, h, sz)));
      this.flame.setColorAt(nf, C.setRGB(1, 0.35 + 0.35 * k, 0.08));
      this.flameCore.setMatrixAt(nf, M.compose(P.set(x, h * 0.42, z), Q, Sv.set(sx * 0.55, h * 0.8, sz * 0.55)));
      nf++;
      if (Math.random() < 0.25 * this.fxScale) this.sparks.emit(x + (Math.random() - 0.5) * 0.6, 0.6, z + (Math.random() - 0.5) * 0.6, 0, 1.5 + Math.random(), 0, 1, 0.6, 0.15, 0.22, 0.3);
    }
    this.flame.count = this.flameCore.count = nf; this.flame.instanceMatrix.needsUpdate = this.flameCore.instanceMatrix.needsUpdate = true; if (this.flame.instanceColor) this.flame.instanceColor.needsUpdate = true;
    // players
    sim.players.forEach((p, i) => {
      const v = this.pv.get(i); if (!v) return;
      if (p.alive && v.dead && !sim.adv) v.dead = false;
      if (p.alive) {
        v.dead = false; v.g.visible = true;
        const moved = Math.hypot(p.x - v.lx, p.y - v.ly); v.lx = p.x; v.ly = p.y;
        const spd = moved / Math.max(dt, 1e-4);
        const want = Math.atan2(p.dx, p.dy); let dy = want - v.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); v.yaw += dy * Math.min(1, dt * 16);
        v.g.position.set(p.x, 0, p.y); v.g.rotation.y = v.yaw;
        if (spd > 0.5) v.walk += dt * spd * 4.2;
        const sw = spd > 0.5 ? Math.sin(v.walk) : 0;
        v.body.position.y = Math.abs(sw) * 0.06; v.body.rotation.z = sw * 0.08;
        v.feet[0].position.z = 0.02 + sw * 0.1; v.feet[1].position.z = 0.02 - sw * 0.1;
        v.key.rotation.z += dt * (2 + spd * 2);
        if (v.pop > 0) { v.pop -= dt; v.g.scale.setScalar(1 + Math.sin((0.25 - v.pop) / 0.25 * Math.PI) * 0.18); } else v.g.scale.setScalar(1);
        v.shield.visible = !!p.shield; if (p.shield) v.shield.scale.setScalar(1 + Math.sin(clock * 6) * 0.04);
        const blink = p.inv > 0 && Math.floor(clock * 12) % 2 === 0;
        v.body.visible = !blink;
        if (v.flash > 0) { v.flash -= dt; for (const m of v.mats) m.emissive?.setScalar(Math.max(0, v.flash * 3)); } else if (v.mats[0].emissive?.r > 0) for (const m of v.mats) m.emissive?.setScalar(0);
        v.blob.position.set(p.x, 0.015, p.y); v.blob.visible = !this.shadows;
        v.ring.visible = true; v.ring.position.set(p.x, 0.02, p.y);
        if (p.speed > 0 && spd > 2 && Math.random() < 0.3 * this.fxScale) this.smoke.emit(p.x, 0.08, p.y, 0, 0.3, 0, 0.85, 0.82, 0.75, 0.16, 0.35, 0.5);
      } else {
        v.ring.visible = false; v.blob.visible = false; v.shield.visible = false;
        if (!v.dead) { v.dead = true; v.deadT = 0; }
        v.deadT += dt;
        const t = v.deadT;
        if (t < 1.1) { v.g.visible = true; v.body.visible = true; v.g.position.y = Math.max(0, 2.4 * t - 3 * t * t) ; v.body.rotation.z = t * 9; v.g.scale.setScalar(Math.max(0.01, 1 - t * 0.8)); }
        else v.g.visible = false;
      }
    });
    // enemies
    const seen = new Set();
    for (const e of sim.enemies) {
      if (!e.alive) continue; seen.add(e.id);
      let v = this.ev2.get(e.id);
      if (!v) {
        const T = e.boss ? BOSSES[e.type] : ENEMIES[e.type];
        const mk = makeCritter(e.type, T?.color || '#ccc', e.boss);
        mk.g.traverse((c) => { if (c.isMesh) c.castShadow = true; });
        this.scene.add(mk.g); v = { ...mk, yaw: 0, flash: 0, born: 0, lx: e.x, ly: e.y }; this.ev2.set(e.id, v);
        if (sim.state === 'play') v.born = 0.01;
      }
      v.g.position.set(e.x, 0, e.y);
      if (e.dx || e.dy) { const want = Math.atan2(e.dx, e.dy); let d = want - v.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); v.yaw += d * Math.min(1, dt * 10); }
      v.g.rotation.y = v.yaw;
      const mv = Math.hypot(e.x - v.lx, e.y - v.ly) > 0.001; v.lx = e.x; v.ly = e.y;
      const bob = mv ? Math.abs(Math.sin(clock * 10 + e.id)) : 0;
      if (e.type === 'gnocco') { v.body.position.y = bob * 0.12; v.body.scale.y = 1 - bob * 0.1; }
      else if (e.type === 'zampa') { v.parts.forEach((l, k) => { l.rotation.x = Math.sin(clock * 20 + k) * 0.4; }); }
      else if (e.type === 'nebbia') { v.body.position.y = 0.1 + Math.sin(clock * 3 + e.id) * 0.06; }
      else if (e.type === 'pressa') { v.parts[0].position.y = 0.85 + Math.sin(clock * 6) * 0.1; }
      else if (e.type === 'magmone') { v.parts[0].scale.setScalar(1 + Math.sin(clock * 5) * 0.05); if (Math.random() < 0.2 * this.fxScale) this.sparks.emit(e.x + (Math.random() - 0.5) * 0.6, 1, e.y + (Math.random() - 0.5) * 0.6, 0, 1.5, 0, 1, 0.5, 0.1, 0.2, 0.5); }
      else if (e.type === 'pinguotto') { v.parts.forEach((w, k) => { w.rotation.x = Math.sin(clock * 12 + k * 3) * 0.3 * (mv ? 1 : 0.2); }); v.body.rotation.z = Math.sin(clock * 8) * 0.06 * (mv ? 1 : 0); }
      else v.body.position.y = bob * 0.05;
      if (e.dashing) v.body.rotation.x = 0.2; else v.body.rotation.x = 0;
      if (v.born > 0 && v.born < 0.4) { v.born += dt; v.g.scale.setScalar(Math.min(1, v.born / 0.4)); }
      const blink = e.inv > 0 && e.boss && Math.floor(clock * 14) % 2 === 0;
      v.body.visible = !blink;
      if (v.flash > 0) { v.flash -= dt; for (const m of v.mats) { m.emissive?.setRGB(v.flash * 4, v.flash * 4, v.flash * 4); } } else for (const m of v.mats) if (m.emissive?.r > 0) m.emissive.setScalar(0);
    }
    for (const [id, v] of this.ev2) if (!seen.has(id)) { v.g.parent?.remove(v.g); this.ev2.delete(id); }
    // bombs
    const bseen = new Set();
    for (const b of sim.bombs) {
      bseen.add(b.id);
      let v = this.bv.get(b.id);
      if (!v) { const mk = makeBomb(); mk.band.material = mk.band.material.clone(); mk.band.material.color.set(b.owner >= 0 ? this.pcol(b.owner) : '#ff6a2a'); mk.shell.material = mk.shell.material.clone(); this.scene.add(mk.g); v = { ...mk, t: 0 }; this.bv.set(b.id, v); }
      v.t += dt;
      const f = b.remote ? 1 : Math.max(0, Math.min(1, b.fuse / 2.4)), rate = 3 + (1 - f) * 14;
      const pulse = 1 + Math.sin(clock * rate) * (0.05 + (1 - f) * 0.07), pop = Math.min(1, v.t * 7);
      v.g.position.set(b.x, 0, b.y); v.g.scale.set(pulse * pop, (2 - pulse) * pop, pulse * pop);
      v.shell.material.emissiveIntensity = b.remote ? 0 : (1 - f) * 0.7 * (0.5 + 0.5 * Math.sin(clock * rate));
      v.led.visible = !!b.remote && Math.floor(clock * 4) % 2 === 0;
      v.spark.scale.setScalar(0.7 + Math.random() * 0.6);
      if (!b.remote && Math.random() < 0.5 * this.fxScale) this.sparks.emit(b.x + 0.06, 0.8, b.y, (Math.random() - 0.5) * 1.2, 1 + Math.random(), (Math.random() - 0.5) * 1.2, 1, 0.85, 0.4, 0.1, 0.25);
    }
    for (const [id, v] of this.bv) if (!bseen.has(id)) { v.g.parent?.remove(v.g); this.bv.delete(id); }
    // items
    const iseen = new Set();
    for (let i = 0; i < W * H; i++) {
      const it = sim.items[i]; if (!it) continue;
      iseen.add(i); let v = this.iv.get(i);
      if (v && v.it !== it) { v.g.parent?.remove(v.g); v = null; }
      if (!v) {
        const g = new THREE.Group(), I = ITEMS[it];
        const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.38, 0.08, 14), lam(I.color, { emissive: I.color, emissiveIntensity: 0.3 })); disc.position.y = 0.05; disc.castShadow = true; g.add(disc);
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: itemTexture(it), depthTest: true })); sp.scale.setScalar(0.62); sp.position.y = 0.55; sp.renderOrder = 7; g.add(sp);
        g.position.set((i % W) + 0.5, 0, ((i / W) | 0) + 0.5); this.scene.add(g); v = { g, sp, it, t: 0 }; this.iv.set(i, v);
      }
      v.t += dt; const k = Math.min(1, v.t * 4);
      v.sp.position.y = 0.55 + Math.sin(clock * 3 + i) * 0.07; v.sp.scale.setScalar(0.62 * (0.3 + 0.7 * (1 - (1 - k) ** 3)));
      v.g.children[0].rotation.y = clock * 1.5;
    }
    for (const [i, v] of this.iv) if (!iseen.has(i)) { v.g.parent?.remove(v.g); this.iv.delete(i); }
    // door
    const D = sim.door;
    this.door.visible = !!(D && D.shown);
    if (this.door.visible) {
      this.door.position.set(D.x + 0.5, 0, D.y + 0.5);
      const open = sim.doorOpen;
      this.portal.material.color.set(open ? (Math.floor(clock * 6) % 2 ? '#7dffb0' : '#c8ffe0') : '#3a3f52');
      this.doorPad.material.opacity = open ? 0.35 + 0.25 * Math.sin(clock * 5) : 0;
      if (open && Math.random() < 0.4 * this.fxScale) this.sparks.emit(D.x + 0.5 + (Math.random() - 0.5) * 0.6, 0.1, D.y + 0.5 + (Math.random() - 0.5) * 0.6, 0, 1.5, 0, 0.5, 1, 0.7, 0.14, 0.6);
    }
    // fx
    this.smoke.update(dt); this.sparks.update(dt); this.debris.update(dt); this.rings.update(dt); this.scorch.update(dt);
    if (this.bannerT > 0) { this.bannerT -= dt; if (this.bannerT <= 0) this.$('bt-banner')?.classList.remove('on'); }
    if (this.toastT > 0) { this.toastT -= dt; if (this.toastT <= 0) this.$('bt-toast')?.classList.remove('on'); }
  }

  render() {
    const cam = this.cam;
    if (this.base) {
      let sx = 0, sz = 0;
      if (this.shake > 0) { this.shake = Math.max(0, this.shake - 0.016 * 2.2); const a = this.shake * this.shake * 0.55, tt = this.clock * 50; sx = Math.sin(tt * 1.1) * a; sz = Math.cos(tt * 1.37) * a; }
      cam.position.set(this.base.x + sx, this.base.y, this.base.z + sz); cam.lookAt(this.center.x + sx, 0, this.center.z + sz); // the camera only slides: the board must not tilt
    }
    this.renderer.render(this.scene, cam);
  }

  // ---------- end
  finish() {
    if (this.ended) return; this.ended = true;
    const sim = this.sim, o = this.o;
    let r;
    if (this.battle) r = { mode: o.mode, winner: sim.winner, wins: sim.wins.slice(), seats: this.seatInfo.map((s) => ({ name: s.name, color: s.color, cpu: s.cpu, char: s.char })), kills: sim.players.map((p) => p.kills), rounds: o.rounds, round: sim.round, arena: sim.name, online: !!this.online };
    else {
      const won = sim.state === 'won', p = sim.players[0];
      r = { mode: o.mode, level: o.level, won, time: sim.time, par: sim.par, deaths: p.deaths, kills: p.kills, boss: !!sim.level.boss, daily: o.daily?.key, twist: sim.twist?.name };
      r.stars = won ? levelStars({ deaths: p.deaths, time: sim.time, par: sim.par }) : 0;
    }
    this.over = true; this.overAt = performance.now();
    if (this.net instanceof BtHost) this.net.end(r);
    this.o.onEnd?.(r);
  }
  destroy() {
    cancelAnimationFrame(this.raf);
    document.removeEventListener('visibilitychange', this.onVis);
    this.net?.dispose?.();
    this.input?.destroy(); this.ro?.disconnect();
    this.scene?.traverse((o) => { o.geometry?.dispose?.(); const m = o.material; if (m) (Array.isArray(m) ? m : [m]).forEach((x) => { if (x.map && !x.map.__keep) x.map.dispose?.(); x.dispose?.(); }); });
    this.renderer?.dispose(); this.renderer?.forceContextLoss?.();
    this.root.innerHTML = '';
  }
}
