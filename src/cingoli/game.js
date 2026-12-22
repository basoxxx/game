// Cingoli — the live game: three.js view of the deterministic sim (src/cingoli/sim.js), input, HUD, FX, sound.
// Toy-diorama look: chunky flat-shaded tanks on a table board, soft shadows, juicy shells and debris.
// The view never changes the sim: it feeds it input records and drains its events.
// Online (o.net = { role: 'host'|'guest', room, me, order, names }): the host runs the sim and serves the guests
// (CgHost); a guest draws a mirror sim fed by snapshots (CgGuest, src/cingoli/online.js).
import * as THREE from 'three';
import { pixelRatio } from '../ui/quality.js';
import { FrameGuard } from '../ui/perfguard.js';
import { tsfx as csfx, sfx as uisfx } from '../ui/audio.js';
import { rumble } from '../ui/gamepad.js';
import { CingoliSim, blankInput, rayPath } from './sim.js';
import { CingoliInput, TouchSticks, aidOf } from './input.js';
import { W, H, ARCH, PLAYER, PICKS, MODES, SEAT_COLORS, SEAT_NAMES, TEAM_NAMES, roomStars } from './meta.js';
import { THEMES, themeFor, makeTank, pickTexture, softTexture, checkerTexture, lam } from './models.js';
import { Parts, Debris, Rings, Marks } from './fx.js';
import { CgHost, CgGuest } from './online.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const SQUAD_COLORS = [['#3d8bff', '#1c4fb3'], ['#17c3d6', '#0b7886'], ['#ff4d5a', '#a8202e'], ['#ff9a3d', '#b45a0a']];
const reduced = () => document.documentElement.classList.contains('reduce-motion');
const rgb = (hex) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };

export class CingoliGame {
  constructor(root, opts) {
    this.root = root;
    this.o = { mode: 'campagna', room: 1, arena: 0, rounds: 3, diff: 'normale', tier: 'high', volume: 0.6, guide: true, touchUI: false, seats: [{ dev: 'mouse' }], attempt: 1, ...opts };
    this.seed = this.o.seed ?? this.o.daily?.seed ?? ((Date.now() & 0xffffff) + 5);
    this.paused = false; this.over = false; this.ended = false; this.endT = 0; this.clock = 0; this.hold = false;
    this.tv = new Map(); this.pv = new Map(); this.mv = new Map(); this.shake = 0; this.flashT = 0; this.rot = false;
    this.online = this.o.net || null; this.guest = this.online?.role === 'guest'; this.me = this.online?.me ?? 0;
    this.recs = []; this.sx = [1, 0]; this.sy = [0, 1]; this.snd = this.o.volume > 0; this.bannerT = 0; this.crateSig = -1; this.lastRound = -1;
  }

  async start() {
    const o = this.o, root = this.root, battle = o.mode === 'battaglia' || o.mode === 'squadre';
    const seats = o.seats.length ? o.seats : [{ dev: 'mouse' }];
    const sq = o.mode === 'squadre';
    this.seatInfo = seats.map((s, i) => {
      const team = battle ? (sq ? (i < 2 ? 0 : 1) : i) : 0;
      const col = battle ? (sq ? SQUAD_COLORS[i] : SEAT_COLORS[i]) : SEAT_COLORS[0];
      return { dev: s.dev, team, color: col[0], accent: col[1], name: s.name || (sq ? `${TEAM_NAMES[team]} ${(i % 2) + 1}` : SEAT_NAMES[i]), cpu: s.dev === 'cpu', remote: s.dev === 'remote' };
    });
    this.sim = new CingoliSim({
      seed: this.seed, mode: o.mode, room: o.room, arena: o.arena, daily: o.daily, rounds: o.rounds, diff: o.diff,
      players: this.seatInfo.map((s) => ({ kind: s.cpu ? 'cpu' : 'human', team: s.team, name: s.name, aid: aidOf(s.dev), colors: [s.color, s.accent] })),
    });
    this.battle = battle; this.humans = this.seatInfo.map((s, i) => (s.cpu || s.remote ? -1 : i)).filter((i) => i >= 0);
    root.innerHTML = `<canvas class="cg-cv"></canvas><div class="cg-hud ${o.touchUI ? 'touch' : ''}">
      <div class="cg-top"><div class="cg-title" id="cg-title"></div><div class="cg-mid" id="cg-mid"></div><div class="cg-right"><span class="cg-time" id="cg-time"></span><button class="cg-pausebtn" id="cg-pausebtn" aria-label="Pausa">II</button></div></div>
      <div class="cg-banner" id="cg-banner"></div>
      <div class="cg-seats" id="cg-seats"></div>
    </div>`;
    this.cv = root.querySelector('.cg-cv'); this.$ = (id) => root.querySelector('#' + id);
    const tier = this.tier = o.tier;
    const r = this.renderer = new THREE.WebGLRenderer({ canvas: this.cv, antialias: tier !== 'low', powerPreference: 'high-performance' });
    r.setPixelRatio(pixelRatio(1.75)); r.outputColorSpace = THREE.SRGBColorSpace;
    this.shadows = tier !== 'low';
    if (this.shadows) { r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap; }
    this.guard = new FrameGuard([
      { fps: 42, run: () => { if (r.getPixelRatio() <= 1.001) return false; r.setPixelRatio(1); this.resize(); } },
      { fps: 34, run: () => { if (!this.shadows) return false; this.shadows = false; r.shadowMap.enabled = false; this.sun.castShadow = false; for (const v of this.tv.values()) v.blob.visible = true; this.scene.traverse((m) => { if (m.material) m.material.needsUpdate = true; }); } },
      { fps: 28, run: () => { this.fxScale = 0.4; } },
    ]);
    this.fxScale = tier === 'low' ? 0.5 : 1;
    this.buildScene();
    this.toWorld = (x, y) => [this.sx[0] * x + this.sy[0] * y, this.sx[1] * x + this.sy[1] * y];
    this.input = new CingoliInput(this.seatInfo.map((s) => s.dev), { cv: this.cv, pick: (cx, cy) => this.pickWorld(cx, cy), onPause: () => this.togglePause(), live: () => !this.paused && !(this.over && performance.now() - this.overAt > 900) });
    if (this.seatInfo.some((s) => s.dev === 'touch')) { this.touch = this.input.touch = new TouchSticks(root.querySelector('.cg-hud')); }
    this.$('cg-pausebtn').addEventListener('click', () => this.togglePause());
    this.onVis = () => { if (document.hidden && !this.paused && !this.over && !this.online) this.togglePause(true); };
    document.addEventListener('visibilitychange', this.onVis);
    this.recs = this.sim.tanks.map(() => blankInput());
    if (this.online) this.startNet();
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(root);
    this.resize();
    this.syncCrates(true);
    this.sync(0.001);
    this.banner(...this.introText());
    this.last = performance.now(); this.loop = this.loop.bind(this); this.raf = requestAnimationFrame(this.loop);
    document.activeElement?.blur?.();
  }

  startNet() {
    const N = this.online;
    if (N.role === 'host') {
      this.net = new CgHost(N.room, this.sim, { order: N.order });
      this.net.onAway = (i, away) => this.toast(`${this.seatInfo[i].name} ${away ? 'si è disconnesso: guida la CPU' : 'è tornato'}`, this.seatInfo[i].color);
    } else {
      this.net = new CgGuest(N.room, this.sim, { me: this.me });
      this.net.onEnd = (r) => { if (this.ended) return; this.ended = true; this.over = true; this.overAt = performance.now(); this.o.onEnd?.(r); };
    }
  }

  // ---------- scene
  buildScene() {
    const o = this.o, sim = this.sim;
    const th = this.theme = o.mode === 'campagna' ? themeFor(Math.floor((o.room - 1) / 6)) : o.mode === 'sfida' ? themeFor(sim.room.level + (o.daily?.layout || 0)) : themeFor(o.arena + 1);
    const scene = this.scene = new THREE.Scene();
    scene.background = new THREE.Color(th.bg); scene.fog = new THREE.Fog(th.bg, 42, 90);
    scene.add(new THREE.HemisphereLight('#ffffff', th.floorB, th.night ? 0.9 : 1.05));
    const sun = this.sun = new THREE.DirectionalLight(th.night ? '#c9b8ff' : '#fff1d6', th.night ? 1.3 : 1.7);
    sun.position.set(W / 2 - 9, 22, H / 2 + 7); sun.target.position.set(W / 2, 0, H / 2); scene.add(sun, sun.target);
    if (this.shadows) { sun.castShadow = true; sun.shadow.mapSize.set(this.tier === 'high' ? 2048 : 1024, this.tier === 'high' ? 2048 : 1024); const c = sun.shadow.camera; c.left = -17; c.right = 17; c.top = 12; c.bottom = -12; c.near = 5; c.far = 60; sun.shadow.bias = -0.0008; sun.shadow.normalBias = 0.03; }
    // table + slab + floor
    const table = new THREE.Mesh(new THREE.PlaneGeometry(160, 120), new THREE.MeshLambertMaterial({ color: th.table })); table.rotation.x = -Math.PI / 2; table.position.set(W / 2, -0.52, H / 2); table.receiveShadow = true; scene.add(table);
    const slab = new THREE.Mesh(new THREE.BoxGeometry(W + 0.7, 0.5, H + 0.7), new THREE.MeshLambertMaterial({ color: th.rim, flatShading: true })); slab.position.set(W / 2, -0.26, H / 2); slab.castShadow = true; scene.add(slab);
    const tex = checkerTexture(th.floorA, th.floorB); tex.repeat.set(W / 2, H / 2);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshLambertMaterial({ map: tex })); floor.rotation.x = -Math.PI / 2; floor.position.set(W / 2, 0, H / 2); floor.receiveShadow = true; scene.add(floor);
    // walls (instanced boxes + lighter caps)
    const cells = sim.base, walls = [];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (cells[y * W + x] === 1) walls.push([x, y]);
    const wm = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color: th.wall, flatShading: true }), walls.length);
    const cap = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color: th.wallTop, flatShading: true }), walls.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), pv = new THREE.Vector3(), sv = new THREE.Vector3();
    walls.forEach(([x, y], i) => {
      const edge = x === 0 || y === 0 || x === W - 1 || y === H - 1;
      wm.setMatrixAt(i, m.compose(pv.set(x + 0.5, 0.36, y + 0.5), q, sv.set(0.98, 0.72, 0.98)));
      cap.setMatrixAt(i, m.compose(pv.set(x + 0.5, 0.76, y + 0.5), q, sv.set(edge ? 0.98 : 0.86, 0.14, edge ? 0.98 : 0.86)));
    });
    for (const mm of [wm, cap]) { mm.castShadow = true; mm.receiveShadow = true; scene.add(mm); }
    // crates
    const maxC = 90;
    this.crateBody = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color: th.crate, flatShading: true }), maxC);
    this.crateBand = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color: th.crateBand, flatShading: true }), maxC * 2);
    this.crateLid = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color: th.crateEdge || '#ffd23f', emissive: th.crateEdge || '#ffd23f', emissiveIntensity: 0.35, flatShading: true }), maxC);
    for (const mm of [this.crateBody, this.crateBand, this.crateLid]) { mm.castShadow = true; mm.receiveShadow = true; mm.frustumCulled = false; scene.add(mm); }
    // shells, rockets, mines
    this.shellMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.075, 0.075, 0.5, 8).rotateZ(Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffffff' }), 80); this.shellMesh.frustumCulled = false;
    this.rocketMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.07, 0.07, 0.42, 8).rotateZ(Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffffff' }), 20); this.rocketMesh.frustumCulled = false;
    this.mineBase = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.3, 0.34, 0.1, 12), lam('#3a3d46'), 24); this.mineLed = new THREE.InstancedMesh(new THREE.SphereGeometry(0.08, 8, 6), new THREE.MeshBasicMaterial({ color: '#ffffff' }), 24);
    for (const mm of [this.shellMesh, this.rocketMesh, this.mineBase, this.mineLed]) { mm.frustumCulled = false; scene.add(mm); }
    this.mineBase.castShadow = true;
    // fx
    const big = this.tier === 'low' ? 0.5 : 1;
    this.smoke = new Parts(scene, Math.round(500 * big), false, { gravity: -0.5, drag: 1.4, order: 5 });
    this.sparks = new Parts(scene, Math.round(500 * big), true, { gravity: 6, drag: 2.5, order: 6 });
    this.debris = new Debris(scene, Math.round(140 * big)); this.rings = new Rings(scene, 12);
    this.scorch = new Marks(scene, 24, '#ffffff', 0.012, 60, softTexture()); this.treads = new Marks(scene, 260, '#000000', 0.014, 3.2); this.treads.stretch = 2.4; this.treads.mesh.material.opacity = 0.22;
    // strips: aim guide + enemy lasers
    const sg = new THREE.BoxGeometry(1, 0.03, 0.06);
    const gm = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.38, depthWrite: false }), lm = new THREE.MeshBasicMaterial({ color: '#ff3b3b', transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending });
    this.guideStrips = Array.from({ length: 24 }, () => { const s = new THREE.Mesh(sg, gm); s.visible = false; s.renderOrder = 3; scene.add(s); return s; });
    this.laserStrips = Array.from({ length: 32 }, () => { const s = new THREE.Mesh(sg, lm); s.visible = false; s.renderOrder = 3; scene.add(s); return s; });
    // tanks
    const blobTex = softTexture();
    for (const t of sim.tanks) {
      const A = t.arche, color = t.color || '#3d8bff', accent = t.accent || '#1c4fb3';
      const mk = makeTank(A && t.pi < 0 ? A : A === 'D' ? 'D' : null, color, accent, t.elite);
      const grp = new THREE.Group(); grp.add(mk.g); grp.scale.setScalar(1.18);
      mk.g.traverse((c) => { if (c.isMesh) c.castShadow = true; });
      const blob = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 1.6).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false })); blob.position.y = 0.02; blob.visible = !this.shadows; blob.scale.setScalar(1.2); scene.add(blob);
      let ring = null;
      if (t.pi >= 0) { ring = new THREE.Mesh(new THREE.RingGeometry(0.74, 0.9, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: t.human ? 0.95 : 0.55, depthWrite: false, side: THREE.DoubleSide })); ring.position.y = 0.03; ring.renderOrder = 2; scene.add(ring); }
      // the player's ring is the magazine too: four arcs, one per shell still in the barrel (four in flight at most)
      let ammo = null, ammoOn = null, ammoOff = null;
      if (ring && t.human && (!this.online || t.pi === this.me)) {
        scene.remove(ring); ring.geometry.dispose(); ammoOn = ring.material; ammoOff = ring.material.clone(); ammoOff.opacity = 0.16;
        ring = new THREE.Group(); scene.add(ring);
        const n = PLAYER.maxShells, gap = 0.22;
        ammo = Array.from({ length: n }, (_, k) => { const a = new THREE.Mesh(new THREE.RingGeometry(0.72, 0.92, 9, 1, Math.PI / 2 + (k / n) * Math.PI * 2 + gap / 2, (Math.PI * 2) / n - gap).rotateX(-Math.PI / 2), ammoOn); a.renderOrder = 2; ring.add(a); return a; });
      }
      const shield = new THREE.Mesh(new THREE.SphereGeometry(0.66, 14, 10), new THREE.MeshBasicMaterial({ color: '#7de8ff', transparent: true, opacity: 0.28, depthWrite: false, blending: THREE.AdditiveBlending })); shield.position.y = 0.3; shield.visible = false; grp.add(shield);
      scene.add(grp);
      this.tv.set(t.id, { t, g: grp, body: mk.g, tur: mk.tur, mats: mk.mats, blob, ring, ammo, ammoOn, ammoOff, shield, recoil: 0, flash: 0, dead: false, deadT: 0, lastX: t.x, lastY: t.y, trail: 0, laser: false, popped: null, speed: 0 });
    }
    // camera
    this.cam = new THREE.PerspectiveCamera(34, 1, 1, 200);
    this.center = new THREE.Vector3(W / 2, 0, H / 2);
    this.ray = new THREE.Raycaster(); this.v2 = new THREE.Vector2(); this.plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.4); this.hit = new THREE.Vector3();
  }

  // ---------- layout and camera: the whole board always fits; portrait turns the board 90 degrees
  resize() {
    const w = this.root.clientWidth || innerWidth, h = this.root.clientHeight || innerHeight;
    this.Wpx = w; this.Hpx = h; this.renderer.setSize(w, h, false);
    this.cam.aspect = w / h; this.cam.updateProjectionMatrix();
    this.rot = w / h < 0.95;
    this.sx = this.rot ? [0, -1] : [1, 0]; this.sy = this.rot ? [1, 0] : [0, 1];
    const hud = this.root.querySelector('.cg-hud'); hud.classList.toggle('portrait', h > w); hud.classList.toggle('compact', w < 760 || h < 520);
    const k = (h * this.renderer.getPixelRatio()) / (2 * Math.tan((34 * Math.PI) / 360));
    for (const p of [this.smoke, this.sparks]) p.uScale.value = k;
    this.fitCamera();
  }
  fitCamera() {
    const el = (this.rot ? 78 : 58) * Math.PI / 180, cam = this.cam, c = this.center;
    // space for the HUD in pixels: the measured top bar (portrait wraps it to two rows) and the bottom bar
    const hud = this.root.querySelector('.cg-hud'), topEl = hud?.querySelector('.cg-top');
    const top = Math.max(this.Hpx < 520 ? 34 : 52, topEl ? topEl.offsetHeight : 0) + 4, bot = this.seatBarH();
    hud?.style.setProperty('--cg-top', `${top}px`);
    const cp = [[0, 0], [W, 0], [0, H], [W, H]], hs = [0, 0.8];
    const shift = -(top - bot) / this.Hpx; // NDC shift that re-centres the board between the two bars (view offset below)
    cam.clearViewOffset();
    let lo = 8, hi = 120;
    const place = (d) => { cam.position.set(c.x + this.sy[0] * d * Math.cos(el), d * Math.sin(el), c.z + this.sy[1] * d * Math.cos(el)); cam.up.set(0, 1, 0); cam.lookAt(c); cam.updateMatrixWorld(); };
    const v = new THREE.Vector3();
    const fits = (d) => {
      place(d); let mnx = 9, mxx = -9, mny = 9, mxy = -9;
      for (const [x, z] of cp) for (const y of hs) { v.set(x, y, z).project(cam); mnx = Math.min(mnx, v.x); mxx = Math.max(mxx, v.x); mny = Math.min(mny, v.y); mxy = Math.max(mxy, v.y); }
      return mnx > -0.97 && mxx < 0.97 && mxy + shift < 1 - (top / this.Hpx) * 2 && mny + shift > -1 + (bot / this.Hpx) * 2;
    };
    for (let i = 0; i < 18; i++) { const mid = (lo + hi) / 2; if (fits(mid)) hi = mid; else lo = mid; }
    this.camD = hi; this.camEl = el; place(hi);
    const dy = (top - bot) / 2; // board moves down by dy px
    cam.setViewOffset(this.Wpx, this.Hpx, 0, -dy, this.Wpx, this.Hpx);
    this.base = cam.position.clone();
  }
  seatBarH() { const n = this.humans?.length || 1; return this.battle ? (this.Hpx < 520 ? 34 : 46) : this.o.touchUI ? 8 : (this.Hpx < 520 ? 30 : 42) + (n > 1 ? 0 : 0); }
  pickWorld(cx, cy) {
    const r = this.cv.getBoundingClientRect(); this.v2.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(this.v2, this.cam);
    return this.ray.ray.intersectPlane(this.plane, this.hit) ? [this.hit.x, this.hit.z] : null;
  }

  // ---------- input
  readInputs() {
    const sim = this.sim, out = this.recs;
    for (const t of sim.tanks) {
      if (t.pi < 0 || !t.human) continue;
      if (this.online && t.pi !== this.me) { if (this.net instanceof CgHost) this.net.input(t.pi, out[t.pi]); continue; }
      if (this.override?.[t.pi]) { Object.assign(out[t.pi], blankInput(), this.override[t.pi]); continue; }
      this.input.read(t.pi, out[t.pi], t, this.toWorld);
    }
    // online the game never stops: a paused player's tank just stands still
    if (this.paused && this.online && out[this.me]) Object.assign(out[this.me], blankInput());
    return out;
  }
  togglePause(force) {
    if (this.over) return;
    this.paused = force ?? !this.paused;
    this.input.keys.clear(); this.input.mouse.l = this.input.mouse.r = false;
    this.touch?.show(!this.paused);
    this.o.onPause?.(this.paused);
  }

  // ---------- frame
  loop(now) {
    this.raf = requestAnimationFrame(this.loop);
    const dt = Math.max(0, Math.min(0.05, (now - this.last) / 1000)); this.last = Math.max(this.last, now);
    if (this.hold) return;
    if (!this.paused || this.online) {
      // a kill freezes the action for a blink (only the clock slows down: the ticks stay the same); online never
      const k = this.hitstop > 0 && !this.online && !reduced() ? 0.12 : 1; if (this.hitstop > 0) this.hitstop -= dt;
      const n = this.fastForward() ? 3 : 1;
      for (let i = 0; i < n; i++) this.step(dt * k);
    } else this.readInputs();
    this.render();
    if (!this.paused) this.guard.tick();
  }
  // battles: with every person out, the CPUs settle the round at triple speed instead of making them wait
  fastForward() {
    const S = this.sim, on = this.battle && !this.online && this.humans.length > 0 && S.state === 'play' && !this.humans.some((i) => S.tanks.some((t) => t.pi === i && t.alive));
    if (on !== !!this.ffwd) { this.ffwd = on; this.root.querySelector('.cg-hud')?.classList.toggle('ffwd', on); }
    return on;
  }
  // one deterministic step of everything but drawing (tests drive this directly)
  step(dt) {
    this.clock += dt;
    const sim = this.sim;
    if (this.guest) {
      const t = sim.tanks[this.me], rec = this.input.read(this.me, this.recs[this.me], t, this.toWorld);
      this.net.sendInput(this.paused || this.ended || !t?.alive ? blankInput() : rec, t?.aid ?? 0, dt);
      this.net.update();
      for (const e of this.net.takeEvents()) sim.ev.push(e);
    } else if ((!this.paused || this.online) && !this.ended) {
      const recs = this.readInputs();
      sim.step(dt, recs);
      if (sim.state === 'won' || sim.state === 'lost' || sim.state === 'over') { this.endT += dt; if (this.endT > (sim.state === 'over' ? 1.2 : sim.state === 'won' ? 1.1 : 1.5)) this.finish(); }
    }
    if (this.net instanceof CgHost) { for (const e of sim.ev) this.net.event(e); if (!this.ended) this.net.update(dt); }
    this.events();
    this.sync(dt);
    this.hudUpdate();
  }

  // ---------- events -> fx and sound
  pan(x) { return Math.max(-1, Math.min(1, (x / W) * 2 - 1)) * 0.7; }
  S(f, ...a) { if (this.snd) try { csfx[f](...a); } catch {} }
  events() {
    const sim = this.sim, ev = sim.ev;
    if (!ev.length) return;
    const fx = this.fxScale, sh = reduced() ? 0.35 : 1;
    for (const e of ev) {
      switch (e.t) {
        case 'shot': {
          const v = this.tv.get(e.id); if (v) v.recoil = 1;
          const dx = Math.cos(e.a), dz = Math.sin(e.a);
          for (let k = 0; k < Math.ceil(6 * fx); k++) { const s = 4 + Math.random() * 7, sp = (Math.random() - 0.5) * 0.9; this.sparks.emit(e.x, 0.5, e.y, Math.cos(e.a + sp) * s, Math.random() * 1.5, Math.sin(e.a + sp) * s, 1, 0.78, 0.3, 0.22, 0.18); }
          for (let k = 0; k < Math.ceil(3 * fx); k++) this.smoke.emit(e.x + dx * 0.1, 0.5, e.y + dz * 0.1, dx * 1.6 + (Math.random() - 0.5), 0.4, dz * 1.6 + (Math.random() - 0.5), 0.9, 0.9, 0.88, 0.2, 0.6, 0.5);
          this.sparks.emit(e.x, 0.5, e.y, 0, 0, 0, 1, 0.95, 0.6, e.rocket ? 1.5 : 1.15, 0.1); this.sparks.emit(e.x + dx * 0.25, 0.5, e.y + dz * 0.25, dx * 2, 0, dz * 2, 1, 0.8, 0.3, 0.8, 0.09); this.rings.add(e.x, e.y, 0.55, '#ffe9a0', 0.14, 0.5);
          this.S('shot', this.pan(e.x), e.rocket); if (v && v.t.pi >= 0) this.shake = Math.max(this.shake, 0.05 * sh);
          break;
        }
        case 'bounce': {
          for (let k = 0; k < Math.ceil(8 * fx); k++) { const a = e.a + (Math.random() - 0.5) * 1.4, s = 2 + Math.random() * 5; this.sparks.emit(e.x, 0.35, e.y, Math.cos(a) * s, 1 + Math.random() * 2, Math.sin(a) * s, 1, 0.95, 0.6, 0.16, 0.25); }
          this.rings.add(e.x, e.y, 0.35, '#fff3b0', 0.22, 0.4); this.S('bounce', this.pan(e.x)); break;
        }
        case 'puff': for (let k = 0; k < Math.ceil(4 * fx); k++) this.smoke.emit(e.x, 0.3, e.y, (Math.random() - 0.5) * 1.6, 0.8, (Math.random() - 0.5) * 1.6, 0.85, 0.85, 0.82, 0.18, 0.5, 0.5); this.sparks.emit(e.x, 0.3, e.y, 0, 0.5, 0, 1, 0.9, 0.5, 0.5, 0.08); break;
        case 'clash': for (let k = 0; k < Math.ceil(8 * fx); k++) { const a = Math.random() * 6.28, s = 2 + Math.random() * 4; this.sparks.emit(e.x, 0.4, e.y, Math.cos(a) * s, Math.random() * 2, Math.sin(a) * s, 1, 1, 0.8, 0.15, 0.25); } this.rings.add(e.x, e.y, 0.5, '#ffffff', 0.25, 0.4); this.S('clash', this.pan(e.x)); break;
        case 'crate': {
          const th = this.theme;
          for (let k = 0; k < Math.ceil(9 * fx); k++) { const a = Math.random() * 6.28, s = 1.5 + Math.random() * 3.5; this.debris.emit(e.x, 0.4, e.y, Math.cos(a) * s, 3 + Math.random() * 3, Math.sin(a) * s, 0.14 + Math.random() * 0.14, k % 3 ? th.crate : th.crateBand); }
          for (let k = 0; k < Math.ceil(7 * fx); k++) { const a = Math.random() * 6.28; this.smoke.emit(e.x, 0.3, e.y, Math.cos(a) * 1.4, 0.8, Math.sin(a) * 1.4, 0.82, 0.7, 0.5, 0.4, 0.7, 0.9); }
          this.S('crate', this.pan(e.x)); this.shake = Math.max(this.shake, 0.08 * sh); break;
        }
        case 'hit': { const v = this.tv.get(e.id); if (v) v.flash = 0.18; for (let k = 0; k < Math.ceil(10 * fx); k++) { const a = Math.random() * 6.28, s = 2 + Math.random() * 4; this.sparks.emit(e.x, 0.4, e.y, Math.cos(a) * s, 1 + Math.random() * 2, Math.sin(a) * s, 1, 0.6, 0.2, 0.2, 0.3); } this.S('hit', this.pan(e.x)); this.shake = Math.max(this.shake, 0.18 * sh); break; }
        case 'shield': { const v = this.tv.get(e.id); if (v) v.flash = 0.2; this.rings.add(e.x, e.y, 1.1, '#7de8ff', 0.4, 0.4); this.S('shield', this.pan(e.x)); break; }
        case 'boom': this.explosion(e.x, e.y, e.r); this.S('boom', this.pan(e.x), e.r > 1.3 ? 1 : 0.7); this.shake = Math.max(this.shake, 0.35 * sh); break;
        case 'die': {
          const v = this.tv.get(e.id), t = v?.t;
          this.explosion(e.x, e.y, 1.1);
          const col = t?.color || '#888';
          for (let k = 0; k < Math.ceil(12 * fx); k++) { const a = Math.random() * 6.28, s = 2 + Math.random() * 5; this.debris.emit(e.x, 0.5, e.y, Math.cos(a) * s, 4 + Math.random() * 4, Math.sin(a) * s, 0.12 + Math.random() * 0.16, k % 3 === 0 ? '#2b2c33' : col, 2.2); }
          for (let k = 0; k < Math.ceil(10 * fx); k++) this.smoke.emit(e.x + (Math.random() - 0.5) * 0.5, 0.5, e.y + (Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 1.5, 1.5 + Math.random(), (Math.random() - 0.5) * 1.5, 0.18, 0.17, 0.17, 0.5, 1.6, 0.9);
          this.S('die', this.pan(e.x)); this.shake = Math.max(this.shake, 0.6 * sh); this.hitstop = 0.07;
          if (t && t.pi >= 0 && !t.bot && (!this.online || t.pi === this.me)) { rumble(0.8, 260); this.killer = this.killerName(e); }
          break;
        }
        case 'pick': { const P = PICKS[e.type]; this.rings.add(e.x, e.y, 1.0, P.color, 0.45, 0.4); for (let k = 0; k < Math.ceil(10 * fx); k++) { const a = Math.random() * 6.28, c = rgb(P.color); this.sparks.emit(e.x, 0.4, e.y, Math.cos(a) * 3, 2 + Math.random() * 2, Math.sin(a) * 3, c[0], c[1], c[2], 0.2, 0.5); } this.S('pick', this.pan(e.x)); const v = this.tv.get(e.id); if (v && v.t.pi >= 0 && (!this.online || v.t.pi === this.me)) this.toast(`${P.name}: ${P.desc}`, P.color); break; }
        case 'mine': this.rings.add(e.x, e.y, 0.5, '#ff8a3d', 0.3, 0.1); this.S('mine', this.pan(e.x)); break;
        case 'drop': this.rings.add(e.x, e.y, 1.3, '#ffffff', 0.7, 0.4); this.S('drop'); break;
        case 'round': this.lastRound = e.n; this.resetVisuals(); if (this.snd) try { csfx.count(); } catch {} this.banner(...this.introText()); break;
        case 'go': this.banner('Via!', '', 700); this.S('go'); break;
        case 'roundEnd': {
          const w = e.team; const nm = w < 0 ? 'Pareggio!' : this.o.mode === 'squadre' ? `Vincono i ${TEAM_NAMES[w]}!` : `${this.seatInfo[w]?.name || SEAT_NAMES[w]} vince il round!`;
          this.banner(nm, this.scoreLine(), 2000, w >= 0 ? this.seatColor(w) : null); break;
        }
        case 'won': this.banner('Stanza superata!', '', 1400, '#6dff7a'); try { if (this.snd) uisfx.win(); } catch {} break;
        case 'lost': this.banner('Distrutto!', this.killer || '', 1400, '#ff6a6a'); break;
        case 'over': break;
        default: break;
      }
    }
    ev.length = 0;
  }
  // who got the player, for the defeat banner
  killerName(e) {
    if (e.by === e.id) return 'Autogol: era roba tua';
    const k = this.sim.tanks.find((t) => t.id === e.by);
    return !k ? 'Una mina di troppo' : k.pi >= 0 ? `Colpito da ${this.seatInfo[k.pi]?.name || 'un compagno'}` : `Colpito da: ${ARCH[k.arche]?.name || 'nemico'}`;
  }
  seatColor(team) { const s = this.seatInfo.find((x) => x.team === team); return s?.color; }
  scoreLine() { const sim = this.sim; return this.o.mode === 'squadre' ? `${TEAM_NAMES[0]} ${sim.wins[0]} - ${sim.wins[1]} ${TEAM_NAMES[1]}` : this.seatInfo.map((s, i) => `${s.name} ${sim.wins[i]}`).join(' · '); }
  explosion(x, z, r) {
    const fx = this.fxScale;
    this.rings.add(x, z, r * 1.5, '#ffb347', 0.5, 0.15); this.rings.add(x, z, r * 0.9, '#fff3b0', 0.3, 0.2);
    for (let k = 0; k < Math.ceil(26 * fx); k++) { const a = Math.random() * 6.28, s = (0.8 + Math.random() * 3.2) * r; this.sparks.emit(x, 0.4 + Math.random() * 0.4, z, Math.cos(a) * s, 1 + Math.random() * 3, Math.sin(a) * s, 1, 0.45 + Math.random() * 0.4, 0.1, 0.34 + Math.random() * 0.3, 0.45 + Math.random() * 0.3); }
    for (let k = 0; k < Math.ceil(12 * fx); k++) { const a = Math.random() * 6.28, s = Math.random() * 2 * r; this.smoke.emit(x, 0.4, z, Math.cos(a) * s, 0.6 + Math.random(), Math.sin(a) * s, 0.25, 0.23, 0.22, 0.45, 1.1 + Math.random() * 0.6, 0.8); }
    this.scorch.add(x, z, r * 1.5, Math.random() * 6.28);
  }
  resetVisuals() {
    for (const v of this.tv.values()) { v.dead = false; v.deadT = 0; v.popped = null; v.flash = 0; v.tur.visible = true; v.g.position.y = 0; v.g.rotation.set(0, 0, 0); for (const m of v.mats) if (m.userData.orig != null) m.color.set(m.userData.orig); v.body.rotation.set(0, 0, 0); v.tur.position.set(0, 0.46, 0); v.lastX = v.t.x; v.lastY = v.t.y; }
    for (const p of this.pv.values()) p.g.parent?.remove(p.g); this.pv.clear();
    this.debris.clear(); this.rings.clear(); this.scorch.clear(); this.treads.clear(); this.syncCrates(true);
  }

  // ---------- HUD
  banner(text, sub = '', ms = 1500, color = null) {
    const el = this.$('cg-banner'); if (!el) return;
    el.innerHTML = `<b${color ? ` style="color:${color}"` : ''}>${esc(text)}</b>${sub ? `<span>${esc(sub)}</span>` : ''}`;
    el.classList.remove('on'); void el.offsetWidth; el.classList.add('on'); this.bannerT = ms / 1000;
  }
  toast(text, color) { const el = this.$('cg-seats'); if (!el) return; this.toastText = text; this.toastT = 1.6; this.toastColor = color; }
  introText() {
    const o = this.o, sim = this.sim;
    if (o.mode === 'campagna') { const names = [...new Set(sim.tanks.filter((t) => t.pi < 0).map((t) => ARCH[t.arche].name))]; return [`Stanza ${o.room}`, names.join(' · '), 2000]; }
    if (o.mode === 'sfida') return ['Sfida del giorno', sim.twist ? `${sim.twist.name}: ${sim.twist.desc}` : '', 2400];
    return [`Round ${sim.round}`, this.scoreLine(), 1800];
  }
  hudUpdate() {
    const sim = this.sim, o = this.o;
    const key = `${sim.state}|${sim.round}|${Math.floor(sim.time)}|${sim.tanks.map((t) => (t.alive ? 1 : 0) + (t.tri > 0 ? 't' : '') + (t.shield > 0 ? 's' : '') + (t.speedT > 0 ? 'v' : '') + (t.rimb > 0 ? 'r' : '') + t.mines).join('')}|${sim.wins.join()}|${this.toastT > 0 ? this.toastText : ''}`;
    this.touch?.setMines(sim.tanks.find((t) => t.pi >= 0 && this.seatInfo[t.pi]?.dev === 'touch' && t.alive)?.mines || 0);
    if (key === this.hudKey) { this.toastT -= 0; return; }
    this.hudKey = key;
    const alive = sim.tanks.filter((t) => t.pi < 0 && t.alive).length, total = sim.tanks.filter((t) => t.pi < 0).length;
    this.$('cg-title').innerHTML = o.mode === 'campagna' ? `<b>Stanza ${o.room}</b><span>${esc(sim.room.lay)}</span>` : o.mode === 'sfida' ? `<b>Sfida del giorno</b><span>${esc(sim.twist?.name || '')}</span>` : `<b>${esc(sim.name)}</b><span>${o.mode === 'squadre' ? 'Squadre' : 'Battaglia'} · primo a ${o.rounds}</span>`;
    const mid = this.$('cg-mid');
    if (this.battle) {
      const teams = o.mode === 'squadre' ? [0, 1] : this.seatInfo.map((_, i) => i);
      mid.innerHTML = teams.map((tm) => { const s = this.seatInfo.find((x) => x.team === tm), nm = o.mode === 'squadre' ? TEAM_NAMES[tm] : s.name; const pips = Array.from({ length: o.rounds }, (_, k) => `<i class="${k < sim.wins[tm] ? 'on' : ''}"></i>`).join(''); const dead = !sim.tanks.some((t) => t.team === tm && t.alive); return `<div class="cg-score ${dead ? 'dead' : ''}" style="--c:${s.color}"><b>${esc(nm)}</b><span>${pips}</span></div>`; }).join('');
    } else {
      mid.innerHTML = `<div class="cg-foes"><b>${alive}</b><span>/ ${total} nemici</span></div>`;
    }
    const topEl = this.root.querySelector('.cg-top'); if (topEl && this.topH !== topEl.offsetHeight) { this.topH = topEl.offsetHeight; this.fitCamera(); }
    const tEl = this.$('cg-time');
    if (this.battle) tEl.textContent = '';
    else { const par = sim.par || 0; tEl.textContent = mmss(sim.time); tEl.className = `cg-time ${par && sim.time > par ? 'late' : ''}`; tEl.title = par ? `Tempo par ${mmss(par)}` : ''; }
    const seatsEl = this.$('cg-seats');
    const chip = (t) => { const c = []; if (t.tri > 0) c.push(['tri', t.tri]); if (t.shield > 0) c.push(['scudo', t.shield < 90 ? t.shield : 0]); if (t.speedT > 0) c.push(['turbo', t.speedT]); if (t.rimb > 0) c.push(['rimb', t.rimb]); if (t.mines > 0) c.push(['mina', 0, t.mines]); return c.map(([k, s, n]) => `<em style="--c:${PICKS[k].color}">${PICKS[k].name}${n ? ` ×${n}` : s ? ` ${Math.ceil(s)}` : ''}</em>`).join(''); };
    const hs = sim.tanks.filter((t) => t.pi >= 0 && (!this.battle ? true : true));
    seatsEl.innerHTML = (this.toastT > 0 ? `<div class="cg-toast" style="--c:${this.toastColor}">${esc(this.toastText)}</div>` : '') + hs.map((t) => { const s = this.seatInfo[t.pi]; const ch = chip(t); return `<div class="cg-seat ${t.alive ? '' : 'dead'} ${ch ? '' : 'idle'}" style="--c:${s.color}"><i></i><b>${esc(s.name)}${s.cpu ? ' · CPU' : ''}</b>${ch}</div>`; }).join('');
  }

  // ---------- visuals follow the sim
  syncCrates(force) {
    const cells = this.sim.cells; let n = 0, sig = 0;
    for (let i = 0; i < cells.length; i++) if (cells[i] === 2) { n++; sig += i * 3 + 1; }
    if (!force && sig === this.crateSig) return; this.crateSig = sig;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), pv = new THREE.Vector3(), sv = new THREE.Vector3(); let k = 0, b = 0;
    for (let i = 0; i < cells.length && k < 90; i++) if (cells[i] === 2) {
      const x = i % W, y = (i / W) | 0, j = ((x * 7 + y * 13) % 5 - 2) * 0.012;
      this.crateBody.setMatrixAt(k, m.compose(pv.set(x + 0.5, 0.42, y + 0.5), q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), j), sv.set(0.86, 0.84, 0.86)));
      this.crateBand.setMatrixAt(b++, m.compose(pv.set(x + 0.5, 0.43, y + 0.5), q, sv.set(0.9, 0.16, 0.9)));
      this.crateLid.setMatrixAt(k, m.compose(pv.set(x + 0.5, 0.865, y + 0.5), q, sv.set(0.93, 0.07, 0.93)));
      this.crateBand.setMatrixAt(b++, m.compose(pv.set(x + 0.5, 0.9, y + 0.5), q, sv.set(0.7, 0.05, 0.7)));
      k++;
    }
    this.crateBody.count = this.crateLid.count = k; this.crateBand.count = b; this.crateBody.instanceMatrix.needsUpdate = this.crateBand.instanceMatrix.needsUpdate = this.crateLid.instanceMatrix.needsUpdate = true;
    void n;
  }
  sync(dt) {
    const sim = this.sim, clock = this.clock;
    this.syncCrates(false);
    // tanks
    for (const v of this.tv.values()) {
      const t = v.t;
      if (v.mats[0].userData.orig == null) for (const m of v.mats) m.userData.orig = '#' + m.color.getHexString();
      const g = v.g;
      if (t.alive && v.dead) { // back for a new round (online the snapshot may arrive after the 'round' event)
        v.dead = false; v.deadT = 0; v.popped = null; v.flash = 0; v.tur.visible = true; v.g.position.y = 0; v.g.rotation.set(0, 0, 0); for (const m of v.mats) if (m.userData.orig != null) m.color.set(m.userData.orig); v.body.rotation.set(0, 0, 0); v.tur.position.set(0, 0.46, 0); v.lastX = t.x; v.lastY = t.y;
      }
      if (t.alive) {
        g.position.set(t.x, 0, t.y); v.body.rotation.y = -t.h; v.tur.rotation.y = -(t.t - t.h);
        v.recoil = Math.max(0, v.recoil - dt * 9); v.tur.position.x = -v.recoil * 0.12;
        const moved = Math.hypot(t.x - v.lastX, t.y - v.lastY); v.speed = moved / Math.max(dt, 0.0001);
        v.trail += moved;
        if (v.trail > 0.42 && this.tier !== 'low') { v.trail = 0; const c = Math.cos(t.h), s = Math.sin(t.h); for (const sd of [-1, 1]) this.treads.add(t.x - s * sd * 0.34 * -1, t.y + c * sd * 0.34 * -1, 0.14, -t.h); }
        v.lastX = t.x; v.lastY = t.y;
        // bob + speed dust
        v.body.position.y = Math.sin(clock * 24 + t.id) * 0.008 * Math.min(1, v.speed / 3);
        if (v.speed > 4 && Math.random() < 0.3 * this.fxScale) this.smoke.emit(t.x - Math.cos(t.h) * 0.45, 0.12, t.y - Math.sin(t.h) * 0.45, 0, 0.3, 0, 0.8, 0.78, 0.7, 0.18, 0.4, 0.6);
        v.shield.visible = t.shield > 0 && (t.shield > 2 || Math.floor(clock * 8) % 2 === 0);
        if (v.shield.visible) { const k = 1 + Math.sin(clock * 6) * 0.03; v.shield.scale.setScalar(k); }
        if (v.flash > 0) { v.flash -= dt; for (const m of v.mats) m.emissive?.setScalar(Math.max(0, v.flash * 4)); } else if (v.mats[0].emissive?.r > 0) for (const m of v.mats) m.emissive?.setScalar(0);
        if (t.inv > 0 && !this.shadows) { /* blink */ }
        if (t.speedT > 0 && Math.random() < 0.5 * this.fxScale) this.sparks.emit(t.x - Math.cos(t.h) * 0.5, 0.2, t.y - Math.sin(t.h) * 0.5, 0, 0.4, 0, 0.4, 1, 0.5, 0.18, 0.3);
        if (t.tri > 0 && Math.random() < 0.15) this.sparks.emit(t.x, 0.9, t.y, (Math.random() - 0.5), 1, (Math.random() - 0.5), 1, 0.85, 0.2, 0.14, 0.4);
        v.blob.position.set(t.x, 0.02, t.y); v.blob.visible = !this.shadows;
        if (v.ring) { v.ring.visible = true; v.ring.position.set(t.x, 0.03, t.y); if (v.ammo) { const left = Math.max(0, PLAYER.maxShells - sim.shellsOf(t)); v.ammo.forEach((a, k) => { a.material = k < left ? v.ammoOn : v.ammoOff; }); } }
      } else {
        if (!v.dead) { v.dead = true; v.deadT = 0; for (const m of v.mats) m.color.set('#2a2a2e'); v.popped = { vy: 5, vx: (Math.random() - 0.5) * 3, vz: (Math.random() - 0.5) * 3, ry: (Math.random() - 0.5) * 8, y: 0.46, x: 0, z: 0 }; v.shield.visible = false; v.blob.visible = false; if (v.ring) v.ring.visible = false; }
        v.deadT += dt; const p = v.popped;
        if (p && v.deadT < 1.4) { p.vy -= 16 * dt; p.y += p.vy * dt; p.x += p.vx * dt; p.z += p.vz * dt; if (p.y < 0.2) { p.y = 0.2; p.vy *= -0.3; p.vx *= 0.6; p.vz *= 0.6; p.ry *= 0.6; } v.tur.position.set(p.x, p.y, p.z); v.tur.rotation.y += p.ry * dt; v.tur.rotation.z = 0.15; }
        if (v.deadT < 4.5 && Math.random() < 0.25 * this.fxScale) this.smoke.emit(t.x + (Math.random() - 0.5) * 0.3, 0.5, t.y + (Math.random() - 0.5) * 0.3, 0, 1.2, 0, 0.16, 0.16, 0.16, 0.3, 1.2, 0.5);
        if (v.deadT < 1.5 && Math.random() < 0.3) this.sparks.emit(t.x, 0.5, t.y, (Math.random() - 0.5) * 2, 2, (Math.random() - 0.5) * 2, 1, 0.5, 0.1, 0.22, 0.3);
      }
      // enemy laser sight
      v.laserOn = false;
    }
    // shells + rockets
    const m4 = this.m4 || (this.m4 = new THREE.Matrix4()), q = this.qq || (this.qq = new THREE.Quaternion()), p3 = this.pp || (this.pp = new THREE.Vector3()), s3 = this.ss || (this.ss = new THREE.Vector3(1, 1, 1)), up = this.up3 || (this.up3 = new THREE.Vector3(0, 1, 0)), col = this.cc || (this.cc = new THREE.Color());
    let ns = 0, nr = 0;
    for (const s of sim.shells) {
      if (s.dead) continue;
      const o = this.tv.get(s.owner); col.set(o?.t.color || '#ffffff');
      if (s.rocket) { if (nr >= 20) continue; q.setFromAxisAngle(up, -Math.atan2(s.vy, s.vx)); this.rocketMesh.setMatrixAt(nr, m4.compose(p3.set(s.x, 0.42, s.y), q, s3.set(1, 1, 1))); this.rocketMesh.setColorAt(nr, col.set('#ffb36b')); nr++; if (Math.random() < 0.7 * this.fxScale) { this.sparks.emit(s.x - s.vx * 0.012, 0.42, s.y - s.vy * 0.012, -s.vx * 0.1, 0.1, -s.vy * 0.1, 1, 0.55, 0.15, 0.3, 0.22); this.smoke.emit(s.x, 0.42, s.y, 0, 0.2, 0, 0.8, 0.8, 0.8, 0.2, 0.5, 0.7); } }
      else { if (ns >= 80) continue; q.setFromAxisAngle(up, -Math.atan2(s.vy, s.vx)); this.shellMesh.setMatrixAt(ns, m4.compose(p3.set(s.x, 0.4, s.y), q, s3.setScalar(1 + (s.nb > 0 ? 0.15 : 0)))); this.shellMesh.setColorAt(ns, col.lerp(this.white || (this.white = new THREE.Color('#fff')), 0.3)); ns++; if (Math.random() < 0.9 * this.fxScale) { const c = col; this.sparks.emit(s.x - s.vx * 0.02, 0.4, s.y - s.vy * 0.02, 0, 0, 0, c.r, c.g, c.b, 0.2, 0.22); } if (Math.random() < 0.3 * this.fxScale) this.smoke.emit(s.x, 0.4, s.y, 0, 0.1, 0, 0.9, 0.9, 0.9, 0.1, 0.28, 0.15); }
    }
    this.shellMesh.count = ns; this.rocketMesh.count = nr; this.shellMesh.instanceMatrix.needsUpdate = this.rocketMesh.instanceMatrix.needsUpdate = true;
    if (this.shellMesh.instanceColor) this.shellMesh.instanceColor.needsUpdate = true; if (this.rocketMesh.instanceColor) this.rocketMesh.instanceColor.needsUpdate = true;
    // mines
    let nm = 0;
    for (const mn of sim.mines) { if (nm >= 24) break; this.mineBase.setMatrixAt(nm, m4.compose(p3.set(mn.x, 0.06, mn.y), q.identity(), s3.set(1, 1, 1))); const armed = mn.age > 0.9, blink = armed ? (Math.floor(clock * (mn.fuse < 2.5 ? 10 : 3)) % 2 === 0) : false; this.mineLed.setMatrixAt(nm, m4.compose(p3.set(mn.x, 0.15, mn.y), q, s3.setScalar(1))); this.mineLed.setColorAt(nm, col.set(blink ? '#ff3030' : '#4a1a1a')); nm++; }
    this.mineBase.count = this.mineLed.count = nm; this.mineBase.instanceMatrix.needsUpdate = this.mineLed.instanceMatrix.needsUpdate = true; if (this.mineLed.instanceColor) this.mineLed.instanceColor.needsUpdate = true;
    // pickups
    const seen = new Set();
    for (const p of sim.picks) {
      seen.add(p.id); let v = this.pv.get(p.id);
      if (!v) {
        const g = new THREE.Group(), P = PICKS[p.type];
        const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.42, 0.08, 16), new THREE.MeshLambertMaterial({ color: P.color, emissive: P.color, emissiveIntensity: 0.25, flatShading: true })); disc.position.y = 0.05; disc.castShadow = true; g.add(disc);
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: pickTexture(p.type), depthTest: false })); sp.scale.setScalar(0.78); sp.position.y = 0.62; sp.renderOrder = 8; g.add(sp);
        this.scene.add(g); v = { g, sp }; this.pv.set(p.id, v);
      }
      v.g.position.set(p.x, 0, p.y); v.sp.position.y = 0.62 + Math.sin(clock * 3 + p.id) * 0.08; v.g.children[0].rotation.y = clock * 1.5;
      const k = Math.min(1, p.t * 4); v.sp.scale.setScalar(0.78 * (0.4 + 0.6 * (1 - Math.pow(1 - k, 3))));
    }
    for (const [id, v] of this.pv) if (!seen.has(id)) { v.g.parent?.remove(v.g); this.pv.delete(id); }
    // strips: guide + lasers
    this.strips(sim);
    // fx
    this.smoke.update(dt); this.sparks.update(dt); this.debris.update(dt); this.rings.update(dt); this.scorch.update(dt); this.treads.update(dt);
    if (this.bannerT > 0) { this.bannerT -= dt; if (this.bannerT <= 0) this.$('cg-banner')?.classList.remove('on'); }
    if (this.toastT > 0) { this.toastT -= dt; if (this.toastT <= 0) this.hudKey = null; }
  }
  placeStrips(list, used, pts, y, w = 0.06) {
    for (let i = 0; i + 3 < pts.length && used.n < list.length; i += 2) {
      const x1 = pts[i], z1 = pts[i + 1], x2 = pts[i + 2], z2 = pts[i + 3], d = Math.hypot(x2 - x1, z2 - z1); if (d < 0.02) continue;
      const s = list[used.n++]; s.visible = true; s.position.set((x1 + x2) / 2, y, (z1 + z2) / 2); s.rotation.y = -Math.atan2(z2 - z1, x2 - x1); s.scale.set(d, 1, w / 0.06);
    }
  }
  strips(sim) {
    const gu = { n: 0 }, la = { n: 0 }, B = (sim.twist?.bounce || 0);
    if (!this.over && sim.state !== 'won' && sim.state !== 'lost') {
      for (const t of sim.tanks) {
        if (!t.alive) continue;
        if (t.pi >= 0 && !t.bot && t.human && this.o.guide && (!this.online || t.pi === this.me)) this.placeStrips(this.guideStrips, gu, rayPath(sim.cells, t.x, t.y, t.t, 1 + (t.rimb > 0 ? 2 : 0) + B, 13), 0.5);
        else if (t.pi < 0 && t.P.tele && t.ai && t.ai.tele > 0.04 && t.ai.shotA != null) {
          const v = this.tv.get(t.id); if (v && !v.laser) { v.laser = true; this.S('laser', this.pan(t.x)); }
          this.placeStrips(this.laserStrips, la, rayPath(sim.cells, t.x, t.y, t.t, t.P.bounce + B, 26), 0.5, 0.05 + Math.min(0.06, t.ai.tele * 0.1));
        } else { const v = this.tv.get(t.id); if (v) v.laser = false; }
      }
    }
    for (let i = gu.n; i < this.guideStrips.length; i++) this.guideStrips[i].visible = false;
    for (let i = la.n; i < this.laserStrips.length; i++) this.laserStrips[i].visible = false;
  }

  render() {
    const cam = this.cam;
    if (this.base) {
      let sx = 0, sz = 0;
      if (this.shake > 0) { this.shake = Math.max(0, this.shake - 0.016 * 2.4); const a = this.shake * this.shake * 0.9, tt = this.clock * 55; sx = Math.sin(tt * 1.1) * a; sz = Math.cos(tt * 1.3) * a; }
      cam.position.set(this.base.x + sx, this.base.y, this.base.z + sz); cam.lookAt(this.center.x + sx, 0, this.center.z + sz); // the camera only slides: aiming at a fixed point would tilt the board
    }
    this.renderer.render(this.scene, cam);
  }

  // ---------- end
  finish() {
    if (this.ended) return; this.ended = true;
    const sim = this.sim, o = this.o;
    let r;
    if (this.battle) r = { mode: o.mode, winner: sim.winner, wins: sim.wins.slice(), seats: this.seatInfo.map((s) => ({ name: s.name, team: s.team, color: s.color, cpu: s.cpu })), rounds: o.rounds, kills: sim.tanks.filter((t) => t.pi >= 0).map((t) => t.kills), time: sim.time, round: sim.round, arena: sim.name, online: !!this.online };
    else {
      const won = sim.state === 'won', time = sim.time;
      r = { mode: o.mode, room: o.room, won, time, par: sim.par, attempts: o.attempt, kills: sim.tanks.filter((t) => t.pi >= 0).reduce((s, t) => s + t.kills, 0), foes: sim.tanks.filter((t) => t.pi < 0).length, daily: o.daily?.key, twist: sim.twist?.name };
      if (!won && this.killer) r.killer = this.killer;
      r.stars = won ? roomStars({ attempts: o.attempt, time, par: sim.par }) : 0;
    }
    this.over = true; this.overAt = performance.now();
    if (this.net instanceof CgHost) this.net.end(r);
    this.o.onEnd?.(r);
  }
  destroy() {
    cancelAnimationFrame(this.raf);
    this.net?.dispose?.(); this.net = null;
    document.removeEventListener('visibilitychange', this.onVis);
    this.input?.destroy(); this.ro?.disconnect();
    this.scene?.traverse((o) => { o.geometry?.dispose?.(); const m = o.material; if (m) (Array.isArray(m) ? m : [m]).forEach((x) => { x.map?.dispose?.(); x.dispose?.(); }); });
    this.renderer?.dispose(); this.renderer?.forceContextLoss?.();
    this.root.innerHTML = '';
  }
}
