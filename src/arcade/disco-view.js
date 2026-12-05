// Disco Baso — three.js view: a dance-floor rink (pulsing tiles, neon walls with rounded corners, goal
// mouths glowing in the players' colours), a glowing puck with a trail, two neon paddles, magic mirror-ball
// orbs. Everything lives in a group in simulation coordinates (x along the table, y across); on a portrait
// screen the group is turned a quarter so the table runs bottom to top. Touch: every pointer drives the
// paddle of the half where it started (one player: any pointer drives the player).
import { THREE, Pool, Sparks, glowMat, litMat, glowTex } from './stage.js';
import { DiscoSim, L, WD, FIL, PUCK_R, POST_R, GOAL_DEPTH, LEVELS, ORBS } from './disco.js';
import { skinOf } from './meta.js';

export const createSim = (o) => new DiscoSim(o);
export const STAGE = { bg: '#080216', fov: 34, bloom: [0.75, 0.5, 0.7] };
const fmtT = (s) => { s = Math.max(0, Math.ceil(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

function floorMesh(cA, cB) {
  const m = new THREE.ShaderMaterial({
    uniforms: { uT: { value: 0 }, uA: { value: new THREE.Color(cA) }, uB: { value: new THREE.Color(cB) }, uFlash: { value: new THREE.Vector2(0, 0) } },
    vertexShader: 'varying vec2 vU; void main(){ vU = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform float uT; uniform vec3 uA; uniform vec3 uB; uniform vec2 uFlash; varying vec2 vU;
      void main(){
        vec2 q = vU / 10.0, id = floor(q), f = fract(q) - 0.5;
        float edge = smoothstep(0.42, 0.5, max(abs(f.x), abs(f.y)));
        float ph = 0.5 + 0.5 * sin(uT * 2.4 + id.x * 0.9 + id.y * 1.7 + sin(uT * 0.7 + id.x) * 1.4);
        float side = clamp(vU.x / 150.0, 0.0, 1.0);
        vec3 tint = mix(uA, uB, side);
        vec3 c = vec3(0.045, 0.012, 0.11) + tint * ph * 0.10 * (1.0 - edge) + tint * edge * 0.17;
        float d = length(vU - vec2(75.0, 45.0));
        c += vec3(1.0, 0.85, 1.0) * (smoothstep(0.9, 0.3, abs(vU.x - 75.0)) + smoothstep(1.0, 0.3, abs(d - 16.0))) * 0.42;
        c += uA * smoothstep(34.0, 0.0, vU.x) * (0.10 + uFlash.x * 0.9) + uB * smoothstep(34.0, 0.0, 150.0 - vU.x) * (0.10 + uFlash.y * 0.9);
        gl_FragColor = vec4(c * 0.5, 1.0); // the output pass lifts linear values: keep the floor dark so the neon pops
      }`,
  });
  const p = new THREE.Mesh(new THREE.PlaneGeometry(520, 520), m); p.position.set(L / 2, WD / 2, -1.2);
  return p;
}

export class View {
  constructor(host) { this.h = host; this.st = host.stage; this.k = 0; this.port = false; this.assign = new Map(); this.mouseOwn = false; this.flash = [0, 0]; this.shine = 0; }
  get sim() { return this.h.sim; }
  col(p) { return skinOf(this.h.o.skins[p] || (p ? 'brace' : 'neon')).c; }
  // simulation -> world (the group handles it) and back, for pointers and pop-ups
  toSim(cx, cy) { const [wx, wy] = this.st.toField(cx, cy); return this.port ? [wy, WD - wx] : [wx, wy]; }
  toWorld(x, y) { return this.port ? [WD - y, x] : [x, y]; }
  build() {
    const tier = this.h.o.tier, rk = this.rk = new THREE.Group(); this.st.scene.add(rk);
    const A = this.col(0), B = this.col(1);
    rk.add(new THREE.HemisphereLight('#d8c8ff', '#220a40', 1.3));
    const sun = new THREE.DirectionalLight('#ffffff', 1.5); sun.position.set(40, -50, 110); rk.add(sun);
    this.floor = floorMesh(A[0], B[0]); rk.add(this.floor);
    this.walls = new Pool(rk, new THREE.BoxGeometry(1, 1, 1), glowMat(), 48);
    this.puckM = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.9, 24), litMat({ color: '#ffffff', emissive: '#fff4c0', emissiveIntensity: 0.9, roughness: 0.25 }));
    this.puckM.rotation.x = Math.PI / 2; this.puckG = new THREE.Group(); this.puckG.add(this.puckM);
    this.puckRing = new THREE.Mesh(new THREE.TorusGeometry(1.05, 0.14, 8, 24), glowMat({ color: new THREE.Color('#ffd23f').multiplyScalar(2) })); this.puckG.add(this.puckRing);
    rk.add(this.puckG);
    this.pads = [0, 1].map((p) => {
      const c = this.col(p), g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.CylinderGeometry(1, 1.08, 0.9, 28), litMat({ color: c[0], emissive: c[0], emissiveIntensity: 0.35, metalness: 0.4, roughness: 0.25 })); body.rotation.x = Math.PI / 2; g.add(body);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(1.0, 0.1, 8, 32), glowMat({ color: new THREE.Color(c[2]).multiplyScalar(1.8) })); rim.position.z = 0.5; g.add(rim);
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.42, 14, 10), litMat({ color: c[1], emissive: c[1], emissiveIntensity: 0.4 })); knob.position.z = 0.7; g.add(knob);
      const aura = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex('#ffffff', 'rgba(255,255,255,0)'), color: c[2], blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.4 })); aura.scale.set(3.4, 3.4, 1); aura.position.z = 0.1; g.add(aura);
      const ice = new THREE.Mesh(new THREE.TorusGeometry(1.25, 0.12, 6, 24), glowMat({ color: new THREE.Color('#bfe9ff').multiplyScalar(1.8), transparent: true, opacity: 0.8 })); ice.position.z = 0.6; ice.visible = false; g.add(ice);
      rk.add(g); return { g, rim, aura, ice, body };
    });
    // goal shields (the "Porta blindata" orb)
    this.shield = [0, 1].map((p) => { const m = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1, 3), glowMat({ color: new THREE.Color(this.col(p)[2]).multiplyScalar(1.6), transparent: true, opacity: 0.55 })); m.visible = false; rk.add(m); return m; });
    // magic orb: a little mirror ball
    this.orbG = new THREE.Group();
    this.orbBall = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 1), litMat({ color: '#e8e8ff', metalness: 0.9, roughness: 0.15, flatShading: true, emissive: '#6a5aff', emissiveIntensity: 0.35 }));
    this.orbRing = new THREE.Mesh(new THREE.TorusGeometry(1.35, 0.12, 8, 28), glowMat({ color: new THREE.Color('#ffffff').multiplyScalar(2) }));
    this.orbHalo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex('#ffffff', 'rgba(255,255,255,0)'), color: '#ffffff', blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.55 })); this.orbHalo.scale.set(7, 7, 1);
    this.orbG.add(this.orbBall, this.orbRing, this.orbHalo); this.orbG.visible = false; rk.add(this.orbG);
    this.fx = new Sparks(rk, tier === 'low' ? 600 : 1500);
    if (this.h.mode2 === 'versus') this.h.banner('Disco Baso', 'G1: W A S D · G2: frecce (o due controller / un lato dello schermo a testa)', 2.6, 'small');
    else this.h.banner('Disco Baso', `CPU ${LEVELS[this.sim.o.level].name} · primo a ${this.sim.o.target} gol`, 2.2, 'small');
  }
  frame(w, h) {
    this.port = h > w;
    this.rk.rotation.z = this.port ? Math.PI / 2 : 0; this.rk.position.set(this.port ? WD : 0, 0, 0);
    return this.port ? { w: WD, h: L, tilt: 0.28, pad: 3, padTop: 14, padBottom: 2 } : { w: L, h: WD, tilt: 0.3, pad: 3, padTop: 7, padBottom: 0 };
  }
  resized() { this.fx.setScale(this.st); }
  touchHTML() { return ''; }
  control(I) {
    const sim = this.sim, two = sim.o.players === 2, port = this.port;
    for (const p of two ? [0, 1] : [0]) {
      const inp = sim.input[p]; let [ax, ay] = I.axis(two ? p : 0);
      // screen directions -> table directions
      if (port) { const t = ax; ax = ay; ay = -t; }
      inp.ax = ax; inp.ay = ay;
      if (ax || ay) { inp.tx = inp.ty = null; if (!two) this.mouseOwn = false; }
    }
    if (I.mouse.moved && !two) this.mouseOwn = true;
    if (this.mouseOwn && I.mouse.on && !two) { const [x, y] = this.toSim(I.mouse.x, I.mouse.y); sim.input[0].tx = x; sim.input[0].ty = y; }
    // touches: a pointer belongs to the player of the half where it went down
    for (const id of [...this.assign.keys()]) if (!I.ptrs.has(id)) { const p = this.assign.get(id); this.assign.delete(id); if (![...this.assign.values()].includes(p)) { sim.input[p].tx = sim.input[p].ty = null; } }
    for (const [id, t] of I.ptrs) {
      if (!this.assign.has(id)) { const [sx] = this.toSim(t.x0, t.y0); this.assign.set(id, two ? (sx < L / 2 ? 0 : 1) : 0); }
      const p = this.assign.get(id), [x, y] = this.toSim(t.x, t.y);
      sim.input[p].tx = x; sim.input[p].ty = y; sim.input[p].ax = sim.input[p].ay = 0;
    }
  }
  onEvent(e) {
    const h = this.h, fx = this.fx, sim = this.sim, [wx, wy] = [e.x, e.y];
    switch (e.k) {
      case 'hit': { const c = this.col(e.p)[2]; fx.burst(wx, wy, 1.5, c, 6 + Math.round(e.v * 12), 18 + e.v * 40, 1, 0.35); fx.burst(wx, wy, 1.5, '#ffffff', 3, 12, 0.8, 0.2); h.snd.play(e.v > 0.6 ? 'slam' : 'hit', 0.03); this.st.kick(e.v * 0.25); break; }
      case 'wall': fx.burst(wx, wy, 1.5, '#ff9ae8', 4, 14, 0.7, 0.25); h.snd.play('tick', 0.05); break;
      case 'goal': { const c = this.col(e.p)[2]; fx.burst(e.x, e.y, 2, c, 70, 70, 2.2, 1.1); fx.burst(e.x, e.y, 2, '#ffffff', 25, 40, 1.4, 0.7); this.flash[e.p ? 0 : 1] = 1; this.st.kick(0.9); h.snd.play('boom', 0.1); h.snd.play(e.p === 0 || sim.o.players === 2 ? 'win' : 'lose', 0.1);
        h.banner('Gol!', sim.o.players === 2 ? `Giocatore ${e.p + 1} · ${e.goals[0]}-${e.goals[1]}` : `${e.p ? 'CPU' : 'Tu'} · ${e.goals[0]}-${e.goals[1]}`, 1.4, e.p === 0 ? 'good' : 'bad'); break; }
      case 'serve': h.snd.play('ready', 0.2); break;
      case 'orbspawn': fx.burst(e.x, e.y, 2, '#ffffff', 22, 30, 1.3, 0.6); h.snd.play('whoosh', 0.1); break;
      case 'orb': { const O = ORBS[e.type]; fx.burst(e.x, e.y, 2, O.color, 36, 44, 1.7, 0.8); h.pop(...this.toWorld(e.x, e.y), 3, O.name, 'item'); h.snd.play('power'); break; }
      case 'sudden': h.banner('Supplementari!', 'Il prossimo gol vince · le porte si allargano', 2.4, 'warn'); h.snd.play('alarm'); break;
      case 'end': h.banner(sim.o.players === 2 ? `Vince il Giocatore ${e.winner + 1}!` : e.winner === 0 ? 'Hai vinto!' : 'Vince la CPU', '', 2, e.winner === 0 || sim.o.players === 2 ? 'good' : 'bad'); break;
    }
  }
  // pop-ups are placed by the host in world space
  sync(dt) {
    const sim = this.sim, t = this.st.clock, P = sim.puck, G = sim.gap();
    this.floor.material.uniforms.uT.value = t;
    this.flash[0] = Math.max(0, this.flash[0] - dt * 1.6); this.flash[1] = Math.max(0, this.flash[1] - dt * 1.6);
    this.floor.material.uniforms.uFlash.value.set(this.flash[0], this.flash[1]);
    // walls: sides, end walls with the goal mouths, rounded corners, goal pockets and posts
    const W = this.walls; W.begin();
    const wall = (x0, y0, x1, y1, c, k = 1.5, th = 1.3) => { const dx = x1 - x0, dy = y1 - y0, l = Math.hypot(dx, dy); W.add((x0 + x1) / 2, (y0 + y1) / 2, 0.4, l + 0.5, th, 2.4, Math.atan2(dy, dx), c, k); };
    const pink = '#ff4fd8', blue = '#36e0ff', pulse = 0.8 + Math.sin(t * 3) * 0.15;
    wall(FIL, -0.6, L - FIL, -0.6, blue, pulse); wall(FIL, WD + 0.6, L - FIL, WD + 0.6, blue, pulse);
    for (const e of [0, 1]) {
      const gx = e ? L + 0.6 : -0.6, c = this.col(e)[2], k = 1.0 + this.flash[1 - e] * 3;
      wall(gx, FIL, gx, WD / 2 - G, c, k); wall(gx, WD / 2 + G, gx, WD - FIL, c, k);
      // the pocket behind the mouth
      const bx = e ? L + GOAL_DEPTH : -GOAL_DEPTH, sx = e ? L + 0.6 : -0.6;
      wall(sx, WD / 2 - G, bx, WD / 2 - G, c, 0.6, 0.8); wall(sx, WD / 2 + G, bx, WD / 2 + G, c, 0.6, 0.8); wall(bx, WD / 2 - G, bx, WD / 2 + G, c, 0.6 + this.flash[1 - e] * 3, 0.8);
      for (const sy of [-1, 1]) W.add(e ? L : 0, WD / 2 + sy * G, 0.6, POST_R * 2, POST_R * 2, 3, 0, '#ffffff', 1.1);
    }
    for (const [cx, cy, a0] of [[FIL, FIL, Math.PI], [L - FIL, FIL, -Math.PI / 2], [L - FIL, WD - FIL, 0], [FIL, WD - FIL, Math.PI / 2]]) {
      for (let i = 0; i < 6; i++) { const a = a0 + (i / 6) * (Math.PI / 2), b = a0 + ((i + 1) / 6) * (Math.PI / 2), R = FIL + 0.6; wall(cx + Math.cos(a) * R, cy + Math.sin(a) * R, cx + Math.cos(b) * R, cy + Math.sin(b) * R, blue, pulse); }
    }
    W.end();
    // puck
    const sp = Math.hypot(P.vx, P.vy);
    this.puckG.position.set(P.x, P.y, 0.5); this.puckG.scale.set(P.r, P.r, P.r);
    this.puckRing.rotation.z = t * 3; this.puckRing.position.z = 0.5;
    if (sp > 6 && sim.state === 'play') this.fx.emit(P.x, P.y, 0.4, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6, 0, sim.last >= 0 ? this.col(sim.last)[2] : '#ffe27a', 0.9 + sp / 120, 0.35);
    // paddles
    for (const p of [0, 1]) {
      const o = this.pads[p], pd = sim.pad[p], r = sim.padR(p);
      o.g.position.set(pd.x, pd.y, 0.45); o.g.scale.set(r, r, r);
      o.rim.rotation.z = t * (p ? -1.4 : 1.4);
      o.ice.visible = pd.slow > 0; o.ice.rotation.z = -t * 2;
      o.aura.material.opacity = 0.32 + (pd.big > 0 ? 0.25 + Math.sin(t * 8) * 0.1 : 0);
      const s = this.shield[p], on = sim.barrier[p] > 0;
      s.visible = on; if (on) { s.position.set(p ? L + 0.4 : -0.4, WD / 2, 0.8); s.scale.set(1, G * 2, 1); s.material.opacity = (sim.barrier[p] < 1.5 ? 0.3 + Math.sin(t * 25) * 0.25 : 0.55); }
    }
    // orb
    const O = sim.orb; this.orbG.visible = !!O;
    if (O) {
      const c = ORBS[O.type].color; this.orbG.position.set(O.x, O.y, 1.6 + Math.sin(t * 3) * 0.4); this.orbG.scale.set(O.r * 0.85, O.r * 0.85, O.r * 0.85);
      this.orbBall.rotation.set(t * 0.9, t * 1.3, 0); this.orbRing.rotation.x = Math.PI / 2 * 0.4; this.orbRing.rotation.z = t * 2;
      this.orbRing.material.color.set(c).multiplyScalar(2); this.orbHalo.material.color.set(c);
      if (O.t > 9 && Math.sin(O.t * 20) > 0) this.orbG.visible = false;
      if (Math.random() < 0.3) this.fx.emit(O.x + (Math.random() - 0.5) * 5, O.y + (Math.random() - 0.5) * 5, 2, 0, 0, 3, c, 0.9, 0.5);
    }
    this.fx.update(dt);
  }
  hud() {
    const sim = this.sim, two = sim.o.players === 2, c0 = this.col(0)[2], c1 = this.col(1)[2];
    const tag = (p, txt) => `<span class="ar-ptag" style="background:${p ? c1 : c0}">${txt}</span>`;
    const fx = (p) => [sim.pad[p].big > 0 ? 'Grande' : '', sim.barrier[p] > 0 ? 'Blindata' : '', sim.pad[p].slow > 0 ? 'Gelo' : ''].filter(Boolean).map((x) => `<span class="ar-tag">${x}</span>`).join('');
    const left = sim.sudden ? '<span class="ar-tag hot">Supplementari</span>' : fmtT(sim.o.timeLimit - sim.time);
    return { l1: `${sim.goals[0]}`, l2: `${tag(0, two ? 'G1' : 'Tu')} ${fx(0)}`, c: `<small>Primo a ${sim.o.target}</small><b>${left}</b>`, r1: `${sim.goals[1]}`, r2: `${tag(1, two ? 'G2' : `CPU · ${LEVELS[sim.o.level].name}`)} ${fx(1)}` };
  }
}
