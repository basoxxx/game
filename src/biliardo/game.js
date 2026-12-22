// Biliardo Baso — a live match (or a trick shot): input (mouse, touch, keyboard, controller), aim guide, spin
// and power, the CPU, the shot animation on the fixed physics clock, the referee, HUD, pause and the end.
// Online (o.net = { room, me, names, cfg }): src/net/turns.js with the host as referee; every move is a shot,
// the host plays it to rest and sends the new table, both sides animate the same deterministic shot.
// window.__biliardo (set by the screen) = { game, match, step(dt), hold } for headless tests.
import * as THREE from 'three';
import { DT, powerToSpeed, speedToPower, qShot } from './physics.js';
import { newMatch, playShot, resolve, simFor, normMove, validMove, canPlace, cueOf, ballOf, tableOf, targets, needText, defaultSpot, pinLayout, groupOf, groupLeft, lowest, GROUP_NAME, BIR_BALL } from './rules.js';
import { think, potLines } from './ai.js';
import { aimGuide } from './aim.js';
import { BilView } from './view.js';
import { ballColor } from './meta.js';
import { judgeTrick, trickSol, TRICK_TABLE } from './tricks.js';
import { createTurns } from '../net/turns.js';
import { pixelRatio } from '../ui/quality.js';
import { FrameGuard } from '../ui/perfguard.js';
import { sfx, osfx, vsfx, tsfx } from '../ui/audio.js';
import { rumble } from '../ui/gamepad.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const coarse = () => matchMedia('(pointer: coarse)').matches;

export class BiliardoGame {
  // o: { mode, players: [{ name, cpu: level|null }], trick, net, tier, sound, cloth, cam, target, seed, onEnd(r), onPause(on), onExit(to) }
  constructor(root, o) {
    this.root = root; this.o = o; this.mode = o.trick ? 'trick' : o.mode;
    this.hold = false; this.paused = false; this.over = false; this.dead = false;
    this.phase = 'intro'; this.time = 0; this.acc = 0; this.queue = [];
    this.aimA = 0; this.power = 0.45; this.spin = { a: 0, b: 0 }; this.charge = null;
    this.cam = { mode: o.cam === 'top' ? 'top' : '3d', yaw: 0, pitch: 0.42, dist: 1.05, pos: new THREE.Vector3(0, 3, 0.01), look: new THREE.Vector3(), zoom: 1 };
    this.keys = new Set(); this.padPrev = {}; this.tries = 0; this.fast = 1;
    this.net = o.net || null;
  }
  snd(f) { if (this.o.sound !== false) try { f(); } catch {} }
  get T() { return tableOf(this.match); }
  async start() {
    const o = this.o, root = this.root;
    root.classList.add('dz-root');
    root.innerHTML = `<canvas class="bl-cv"></canvas><div class="bl-hud"></div><div class="bl-msg" aria-live="polite"></div><div class="bl-over"></div>`;
    this.canvas = root.querySelector('canvas'); this.hud = root.querySelector('.bl-hud'); this.msgEl = root.querySelector('.bl-msg'); this.overEl = root.querySelector('.bl-over');
    const tier = this.tier = o.tier || 'high';
    const r = this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: tier !== 'low', powerPreference: 'high-performance', preserveDrawingBuffer: !!o.preserve });
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.1; r.outputColorSpace = THREE.SRGBColorSpace;
    this.basePR = pixelRatio(tier === 'high' ? 2 : 1.5); r.setPixelRatio(this.basePR);
    this.guard = new FrameGuard([
      { fps: 45, run: () => { if (r.getPixelRatio() <= 1) return false; r.setPixelRatio(1); this.resize(); } },
      { fps: 28, run: () => { r.setPixelRatio(0.75); this.resize(); } },
    ]);
    // the match
    if (this.mode === 'trick') this.match = { mode: 'trick', balls: o.trick.balls.map((b) => ({ ...b })), turn: 0, hand: null, shotN: 0, winner: null, stats: [{ pots: 0, shots: 0, fouls: 0 }, { pots: 0, shots: 0, fouls: 0 }], fouls: [0, 0] };
    else if (!this.net) this.match = o.match || newMatch(this.mode, { seed: o.seed, first: o.first ?? 0, target: o.target });
    else this.match = null;
    const mode = this.mode === 'trick' ? 'p8' : this.mode;
    this.view = new BilView(r, this.mode === 'trick' ? TRICK_TABLE : tableOf({ mode }), { mode, cloth: o.cloth || (this.mode === 'bir' ? 'blu' : 'verde'), tier });
    if (this.mode === 'trick') this.view.setZone(o.trick.goal.zone && this.zoneRect(o.trick.goal.zone));
    this.bindInput();
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(root);
    this.resize();
    if (this.net) this.startNet();
    else this.setMatch(this.match, true);
    this.last = performance.now();
    const loop = (now) => {
      if (this.dead) return;
      this.raf = requestAnimationFrame(loop);
      const dt = Math.max(0, Math.min(0.1, (now - this.last) / 1000)); this.last = Math.max(this.last, now); // the first frame can be stamped before start() ended
      if (this.hold) return;
      this.lastDt = dt;
      this.step(dt); this.render(); this.guard.tick();
    };
    this.raf = requestAnimationFrame(loop);
    document.activeElement?.blur?.();
  }
  zoneRect([x0, x1, z0, z1]) { const T = TRICK_TABLE, kx = T.hx - T.R, kz = T.hz - T.R; return [x0 * kx, x1 * kx, z0 * kz, z1 * kz]; }
  // ───────── players / turns
  get P() { return this.o.players || [{ name: 'Tu' }, { name: 'Avversario' }]; }
  isCpu(seat) { return !this.net && this.P[seat]?.cpu != null && this.mode !== 'trick'; }
  myTurn() { if (this.mode === 'trick') return true; if (this.net) return this.match && this.match.winner == null && this.match.turn === this.net.me; return !this.isCpu(this.match.turn); }
  setMatch(m, first = false) {
    this.match = m;
    this.view.setBalls(m.balls);
    if (m.mode === 'bir') { const T = this.T, p = pinLayout(); for (const q of p) for (const b of m.balls) if (b.on && (b.x - q.x) ** 2 + (b.z - q.z) ** 2 < (T.R + T.pinR) ** 2) q.up = false; this.view.setPins(p); }
    if (first) {
      const label = this.mode === 'trick' ? `<small>Tiro artistico ${this.o.trick.id}</small><b>${esc(this.o.trick.name)}</b><span>${esc(this.o.trick.desc)}</span>` : `<small>${esc(this.modeName())}</small><b>${esc(this.P[0].name)} contro ${esc(this.P[1].name)}</b><span>${esc(m.mode === 'bir' ? `A ${m.target} punti` : 'Apertura')}</span>`;
      this.banner(label, 2.2);
      this.later(this.o.fastIntro ? 0 : 0.9, () => this.beginTurn());
    } else this.beginTurn();
  }
  modeName() { return { p8: 'Palla 8', p9: 'Palla 9', bir: '5 birilli', trick: 'Tiro artistico' }[this.mode]; }
  beginTurn() {
    const m = this.match;
    this.charge = null; this.view.setAim(null); this.view.setCue(false); this.view.setRing(0, 0, true, false); this.view.setKitchen(false);
    if (m.winner != null) { this.end(); return; }
    this.spin = { a: 0, b: 0 };
    if (m.shotN === 1) this.power = 0.45; // the break's full power must not be waiting on the next, delicate shot
    this.oppAim = null;
    const cue = ballOf(m, cueOf(m));
    if (m.hand) {
      if (!cue.on || !canPlace(m, cue.x, cue.z)) { const [x, z] = defaultSpot(m); cue.x = x; cue.z = z; cue.on = true; }
      this.placeAt = [cue.x, cue.z];
      this.view.setBalls(m.balls);
    } else this.placeAt = null;
    this.aimA = this.defaultAim();
    this.cam.yaw = this.aimA;
    if (this.mode !== 'trick' && !this.net && this.P.filter((p) => p.cpu == null).length === 2 && m.shotN > 0) this.banner(`<b>Tocca a ${esc(this.P[m.turn].name)}</b>`, 1);
    if (this.isCpu(m.turn)) { this.phase = 'cpu'; this.cpuGen = think(m, this.P[m.turn].cpu, (this.o.seed || 1) + m.shotN); this.cpuT = 0; }
    else if (this.net && !this.myTurn()) this.phase = 'wait';
    else this.phase = m.hand ? 'place' : 'aim';
    if (this.phase === 'place') this.view.setKitchen(m.hand === 'kitchen');
    this.drawHud();
    this.updateAim();
  }
  defaultAim() {
    const m = this.match, c = ballOf(m, cueOf(m)), tg = targets(m);
    if (this.o.trick) { const s = trickSol(this.o.trick.id); const t = this.o.trick.goal.first ?? this.o.trick.goal.pot[0]; const b = ballOf(m, t); if (b) return Math.atan2(b.z - c.z, b.x - c.x); void s; }
    const b = tg.length ? ballOf(m, tg[0]) : null;
    if (!b || !c) return 0;
    // look at a ball that can actually go in (the aim stays on its centre: finding the cut is the player's job)
    let best = null, bd = 1e9, bl = 0;
    for (const l of potLines(m, c.x, c.z)) { const v = l.cut * l.cut * (1.4 - Math.min(1, (l.d1 + l.d2) / 3)); if (v > bl) { bl = v; best = ballOf(m, l.t); } }
    if (best) return Math.atan2(best.z - c.z, best.x - c.x);
    for (const id of tg) { const q = ballOf(m, id); if (!q?.on) continue; const d = (q.x - c.x) ** 2 + (q.z - c.z) ** 2; if (d < bd) { bd = d; best = q; } }
    return Math.atan2((best || b).z - c.z, (best || b).x - c.x);
  }
  cuePos() { const m = this.match; if (this.placeAt) return this.placeAt; const c = m && ballOf(m, cueOf(m)); return c ? [c.x, c.z] : [0, 0]; }
  dir() { return [Math.cos(this.aimA), Math.sin(this.aimA)]; }
  // ───────── aim + shot
  updateAim() {
    const m = this.match; if (!m) return;
    const show = (this.phase === 'aim' || this.phase === 'charge') && this.o.aimLine !== false;
    const [cx, cz] = this.cuePos(), [dx, dz] = this.dir();
    if (this.phase === 'aim' || this.phase === 'charge' || this.phase === 'cpu-aim') {
      const balls = m.balls.map((b) => (b.id === cueOf(m) ? { ...b, x: cx, z: cz } : b));
      const g = aimGuide(this.T, balls, { id: cueOf(m), x: cx, z: cz }, dx, dz);
      this.view.setAim(show || this.phase === 'cpu-aim' ? g : null, this.phase === 'cpu-aim');
      const pull = this.phase === 'charge' ? 0.02 + this.power * 0.22 : 0.03;
      this.view.setCue(true, cx, cz, dx, dz, pull, this.spin.a, this.spin.b, this.phase === 'cpu-aim');
      this.guide = g;
    } else if (this.phase === 'wait' && this.oppAim) {
      const a = this.oppAim, balls = m.balls.map((b) => (b.id === cueOf(m) && a.place ? { ...b, x: a.place[0], z: a.place[1] } : b));
      const c = ballOf({ balls }, cueOf(m));
      this.view.setAim(aimGuide(this.T, balls, c, a.dx, a.dz), true);
      this.view.setCue(true, c.x, c.z, a.dx, a.dz, 0.02 + (a.p || 0) * 0.22, a.a || 0, a.b || 0, true);
      if (a.place) this.view.setBalls(balls);
    } else { this.view.setAim(null); this.view.setCue(false); }
    if (this.phase === 'place') { const [x, z] = this.placeAt; this.view.setRing(x, z, canPlace(m, x, z), true); } else this.view.setRing(0, 0, true, false);
    this.sendAim();
  }
  sendAim() {
    if (!this.net || !this.myTurn() || !(this.phase === 'aim' || this.phase === 'charge' || this.phase === 'place')) return;
    const now = performance.now(); if (now - (this.aimSent || 0) < 110) return; this.aimSent = now;
    const [dx, dz] = this.dir();
    try { this.net.room.send('aim', { dx: +dx.toFixed(4), dz: +dz.toFixed(4), p: +(this.phase === 'charge' ? this.power : 0).toFixed(2), a: this.spin.a, b: this.spin.b, place: this.placeAt ? this.placeAt.map((v) => +v.toFixed(4)) : null }); } catch {}
  }
  confirmPlace() {
    if (this.phase !== 'place') return false;
    const [x, z] = this.placeAt;
    if (!canPlace(this.match, x, z)) { this.flash('<b>Posizione non valida</b><span>La bianca tocca un’altra bilia o è fuori zona</span>', 'bad'); this.snd(() => sfx.bad()); return false; }
    const c = ballOf(this.match, cueOf(this.match)); c.x = x; c.z = z; c.on = true;
    this.view.setBalls(this.match.balls);
    this.phase = 'aim'; this.view.setKitchen(false);
    this.aimA = this.defaultAim(); this.cam.yaw = this.aimA;
    this.drawHud(); this.updateAim();
    return true;
  }
  shoot(power = this.power) {
    if (this.paused || this.over || !(this.phase === 'aim' || this.phase === 'charge')) return false;
    this.power = clamp(power, 0.02, 1);
    const [dx, dz] = this.dir();
    const move = { shot: { dx, dz, v: powerToSpeed(this.power), a: this.spin.a, b: this.spin.b } };
    if (this.match.hand) move.place = this.placeAt;
    return this.play(move);
  }
  play(move) {
    const m = this.match, mv = normMove(m, move);
    if (this.mode !== 'trick') { const ok = validMove(m, mv); if (ok !== true) { this.flash(`<b>${esc(ok)}</b>`, 'bad'); return false; } }
    this.view.setAim(null);
    if (this.net) { this.phase = 'sent'; this.drawHud(); this.net.T.move(mv); return true; }
    this.startRoll(m, mv, null);
    return true;
  }
  // animate a move from match m; `next` is the referee's result when it is already known (online)
  startRoll(m, mv, next) {
    if (this.mode === 'trick') this.tries++;
    if (mv.place) { const c = ballOf(m, cueOf(m)); c.x = mv.place[0]; c.z = mv.place[1]; c.on = true; this.view.setBalls(m.balls); }
    const sim = this.sim = simFor(m, mv);
    this.roll = { m, mv, next, sim, evN: 0, stroke: 0.16, done: false };
    this.phase = 'roll';
    const [cx, cz] = [sim.x[sim.idx(cueOf(m))], sim.z[sim.idx(cueOf(m))]];
    this.view.setCue(true, cx, cz, mv.shot.dx, mv.shot.dz, 0.04 + speedToPower(mv.shot.v) * 0.2, mv.shot.a, mv.shot.b);
    this.view.setRing(0, 0, true, false);
    this.drawHud();
  }
  stepRoll(dt) {
    const R = this.roll, s = R.sim;
    if (R.stroke > 0) {
      R.stroke -= dt;
      const k = clamp(1 - R.stroke / 0.16, 0, 1), sh = R.mv.shot, c = s.idx(cueOf(R.m));
      this.view.setCue(true, s.x[c], s.z[c], sh.dx, sh.dz, (0.04 + speedToPower(sh.v) * 0.2) * (1 - k), sh.a, sh.b);
      if (R.stroke <= 0) {
        s.strike(cueOf(R.m), R.mv.shot);
        this.snd(() => osfx.pop()); if (sh.v > 5) rumble(0.5, 120);
        this.view.setCue(false);
      }
      return;
    }
    this.acc += dt * this.fast;
    let n = 0;
    while (this.acc >= DT && n < 200) { this.acc -= DT; n++; if (!s.step()) { this.acc = 0; break; } }
    this.events(s);
    this.view.syncSim(s, dt * this.fast);
    if (!s.moving && !R.done) { R.done = true; this.settle(); }
  }
  events(s) {
    const R = this.roll;
    for (; R.evN < s.ev.length; R.evN++) {
      const e = s.ev[R.evN];
      if (e.k === 'hit') { const loud = e.sp > 1.2; this.snd(() => (loud ? tsfx.clash() : sfx.tick())); }
      else if (e.k === 'rail') { if (e.sp > 0.25) this.snd(() => osfx.hit()); }
      else if (e.k === 'pot') { this.view.potAnim(e.a, e.p); this.snd(() => vsfx.gulp(0.15)); }
      else if (e.k === 'pin') { const i = s.idx(e.a); this.view.knockPin(e.i, s.vx[i], s.vz[i]); this.snd(() => tsfx.tick()); }
    }
  }
  settle() {
    const R = this.roll, m = R.m;
    this.fast = 1;
    if (this.mode === 'trick') {
      const res = judgeTrick(this.o.trick, R.sim);
      this.phase = 'judge';
      if (res.ok) { this.flash('<b>Riuscito!</b><span>' + (this.tries === 1 ? 'Al primo colpo!' : `${this.tries} tentativi`) + '</span>', 'good'); this.snd(() => sfx.win()); this.later(1.1, () => this.end({ ok: true })); }
      else { this.flash(`<b>Non ancora</b><span>${esc(res.why)}</span>`, 'bad'); this.snd(() => sfx.bad()); this.later(1.4, () => this.resetTrick()); }
      this.drawHud();
      return;
    }
    const next = R.next || resolve(m, R.mv, R.sim);
    this.phase = 'settle';
    const L = next.last;
    if (next.winner == null) {
      const good = !L.foul && (L.cont || (m.mode === 'bir' && L.pts[m.turn] > 0));
      if (L.foul) this.snd(() => sfx.bad()); else if (good) this.snd(() => sfx.ok());
      this.flash(`<b>${esc(next.msg)}</b>`, L.foul ? 'bad' : good ? 'good' : '');
    }
    this.later(next.winner != null ? 0.6 : 0.9, () => { this.roll = null; this.sim = null; if (this.net && this.netQ.length) { this.match = next; this.drainNet(); return; } this.setMatch(next); });
  }
  resetTrick() {
    this.roll = null; this.sim = null;
    this.match.balls = this.o.trick.balls.map((b) => ({ ...b }));
    this.view.setBalls(this.match.balls);
    this.beginTurn();
  }
  showSolution() {
    const s = trickSol(this.o.trick?.id); if (!s || this.phase !== 'aim') return;
    this.aimA = Math.atan2(s.dz, s.dx); this.power = speedToPower(s.v); this.spin = { a: s.a, b: s.b }; this.cam.yaw = this.aimA;
    this.updateAim(); this.drawHud();
    this.flash('<b>Ecco la soluzione</b><span>Mira, effetto e forza sono già pronti: tira!</span>', 'good');
  }
  // ───────── CPU
  stepCpu(dt) {
    if (this.phase === 'cpu') {
      this.cpuT += dt;
      if (this.cpuT < 0.45) return;
      const t0 = performance.now();
      while (performance.now() - t0 < 14) { const r = this.cpuGen.next(); if (r.done) { this.cpuPlan(r.value); return; } }
      return;
    }
    if (this.phase === 'cpu-aim') {
      const C = this.cpu; C.t += dt;
      if (C.place && C.t < 0.5) { const k = C.t / 0.5; this.placeAt = [C.p0[0] + (C.place[0] - C.p0[0]) * k, C.p0[1] + (C.place[1] - C.p0[1]) * k]; const c = ballOf(this.match, cueOf(this.match)); c.x = this.placeAt[0]; c.z = this.placeAt[1]; this.view.setBalls(this.match.balls); }
      const k = clamp((C.t - (C.place ? 0.5 : 0)) / 0.9, 0, 1), e = k * k * (3 - 2 * k);
      let d = C.a1 - C.a0; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
      this.aimA = C.a0 + d * e; this.cam.yaw = this.aimA; this.spin = { a: C.move.shot.a, b: C.move.shot.b };
      this.updateAim();
      if (C.t > (C.place ? 1.9 : 1.4)) { this.cpu = null; this.startRoll(this.match, C.move, null); }
    }
  }
  cpuPlan(move) {
    const mv = normMove(this.match, move);
    const p0 = this.cuePos();
    this.cpu = { move: mv, t: 0, a0: this.aimA, a1: Math.atan2(mv.shot.dz, mv.shot.dx), place: mv.place || null, p0 };
    this.phase = 'cpu-aim';
    this.drawHud();
  }
  // ───────── online
  startNet() {
    const N = this.net, room = N.room;
    this.netQ = [];
    N.T = createTurns(room, {
      turn: (s) => (s.winner != null ? null : s.turn),
      validate: (s, mv) => validMove(s, normMove(s, mv)),
      apply: (s, mv) => playShot(s, normMove(s, mv)),
      view: (s) => s,
      onState: (s, info) => { this.netQ.push({ s: JSON.parse(JSON.stringify(s)), info }); if (!this.roll) this.drainNet(); },
      onReject: (msg) => { this.flash(`<b>${esc(msg)}</b>`, 'bad'); if (this.match) this.beginTurn(); },
    });
    this.netOff = [
      room.on('msg', (k, d) => { if (k === 'aim' && this.match && !this.myTurn()) { this.oppAim = d; this.updateAim(); } }),
      room.on('left', (seat, info) => { if (!this.over) this.flash(`<b>${esc(this.oppName())} ${info?.quit ? 'ha lasciato la partita' : 'si è disconnesso'}</b><span>${info?.quit ? '' : 'Aspetto che torni…'}</span>`, 'bad', 4); }),
      room.on('back', () => this.flash(`<b>${esc(this.oppName())} è tornato</b>`, 'good')),
      room.on('closed', (why) => { if (!this.over && why !== 'closed') this.o.onNetClosed?.(why); }),
    ];
    if (room.isHost) N.T.reset(newMatch(N.cfg.mode, { seed: N.cfg.seed, first: N.cfg.first, target: N.cfg.target }));
    else N.T.sync();
    this.phase = 'wait'; this.drawHud();
  }
  oppName() { return this.P[1 - (this.net?.me ?? 0)]?.name || 'Avversario'; }
  drainNet() {
    while (this.netQ.length && !this.roll) {
      const { s, info } = this.netQ.shift();
      const first = !this.match;
      if (!first && info.last && this.match.shotN === s.shotN - 1) { this.startRoll(JSON.parse(JSON.stringify(this.match)), normMove(this.match, info.last.move), s); return; }
      this.setMatch(s, first);
    }
  }
  // ───────── clock
  later(t, f) { this.queue.push({ t, f }); }
  step(dt) {
    this.pollPad(dt);
    if (this.paused) return;
    this.time += dt;
    for (const q of [...this.queue]) { q.t -= dt; if (q.t <= 0) { this.queue.splice(this.queue.indexOf(q), 1); q.f(); } }
    if (this.roll && this.phase === 'roll') this.stepRoll(dt);
    else if (this.phase === 'cpu' || this.phase === 'cpu-aim') this.stepCpu(dt);
    this.keyAim(dt);
    if (this.charge) {
      this.charge.t += dt;
      const k = (this.charge.t * 0.75) % 2; this.power = clamp(k < 1 ? k : 2 - k, 0.02, 1);
      this.updateAim(); this.drawPower();
    }
    this.view.update(dt);
  }
  keyAim(dt) {
    if (this.paused || this.over) return;
    const k = this.keys, fine = k.has('ShiftLeft') || k.has('ShiftRight');
    if (this.phase === 'place') {
      let mx = 0, mz = 0;
      if (k.has('ArrowLeft')) mx -= 1; if (k.has('ArrowRight')) mx += 1; if (k.has('ArrowUp')) mz -= 1; if (k.has('ArrowDown')) mz += 1;
      if (mx || mz) this.movePlace(mx * dt * 0.5, mz * dt * 0.5);
      return;
    }
    if (this.phase !== 'aim' && this.phase !== 'charge') return;
    let ch = false;
    this.keyHeld = (k.has('ArrowLeft') || k.has('ArrowRight')) ? (this.keyHeld || 0) + dt : 0;
    const sp = fine ? 0.06 : 0.25 + Math.min(1.4, this.keyHeld * 1.4);
    if (k.has('ArrowLeft')) { this.aimA -= sp * dt; ch = true; }
    if (k.has('ArrowRight')) { this.aimA += sp * dt; ch = true; }
    if (this.phase === 'aim') {
      if (k.has('ArrowUp')) { this.power = clamp(this.power + 0.5 * dt, 0.02, 1); ch = true; }
      if (k.has('ArrowDown')) { this.power = clamp(this.power - 0.5 * dt, 0.02, 1); ch = true; }
    }
    const F = this.fineHold; // ‹ › kept pressed: keep turning, slowly at first
    if (F && (F.t += dt) > 0.3) { this.aimA += F.s * Math.min(0.25, 0.04 + (F.t - 0.3) * 0.12) * dt; ch = true; }
    const S = this.spin, ss = 1.2 * dt;
    if (k.has('KeyW')) { S.b += ss; ch = true; } if (k.has('KeyS')) { S.b -= ss; ch = true; }
    if (k.has('KeyD')) { S.a += ss; ch = true; } if (k.has('KeyQ')) { S.a -= ss; ch = true; }
    if (ch) { this.clampSpin(); this.cam.yaw = this.aimA; this.updateAim(); this.drawPower(); this.drawSpin(); }
  }
  clampSpin() { const S = this.spin, L = Math.hypot(S.a, S.b); if (L > 1) { S.a /= L; S.b /= L; } S.a = Math.round(S.a * 100) / 100; S.b = Math.round(S.b * 100) / 100; }
  movePlace(dx, dz) {
    const T = this.T, p = this.placeAt, R = T.R;
    p[0] = clamp(p[0] + dx, -T.hx + R, this.match.hand === 'kitchen' ? T.head : T.hx - R); p[1] = clamp(p[1] + dz, -T.hz + R, T.hz - R);
    const c = ballOf(this.match, cueOf(this.match)); c.x = p[0]; c.z = p[1]; c.on = true;
    this.view.setBalls(this.match.balls); this.updateAim();
  }
  // ───────── camera
  updateCamera(dt) {
    const C = this.cam, cam = this.view.camera, T = this.view.T, asp = this.aspect || 1.6, port = asp < 1;
    if (this.camOverride) { this.camOverride(cam); return; }
    let pos, look, up = new THREE.Vector3(0, 1, 0);
    const rolling = this.phase === 'roll' || this.phase === 'settle' || this.phase === 'judge';
    const top = C.mode === 'top' || this.phase === 'place' || (rolling && C.mode !== '3d');
    const vf = cam.fov * Math.PI / 180;
    if (top || (rolling && C.mode === '3d' && this.o.followRoll === false)) {
      // fit the whole table (with rails) under the HUD bands
      const low = !port && (this.H || 800) <= 520; // a phone on its side: the controls sit beside the table
      const hudT = (low ? 50 : 74) / (this.H || 800), hudB = (low ? 60 : coarse() ? 150 : 120) / (this.H || 800);
      const wL = T.L + 0.36, wW = T.W + 0.36;
      const along = port ? wL : wW, across = port ? wW : wL;
      const dV = (along / 2) / Math.tan(vf / 2) / (1 - hudT - hudB) * 1.02, dH = (across / 2) / Math.tan(vf / 2) / asp * 1.02;
      const d = Math.max(dV, dH) / C.zoom;
      const shift = (hudB - hudT) * along * 0.5;
      const lk = port ? new THREE.Vector3(-shift, 0, 0) : new THREE.Vector3(0, 0, shift);
      pos = new THREE.Vector3(lk.x, d, lk.z + 0.0001); look = lk;
      up = port ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, -1);
    } else if (rolling) {
      const d = (port ? 2.6 : 2.2) / C.zoom, yaw = C.yaw;
      pos = new THREE.Vector3(-Math.cos(yaw) * d * 0.62, d * 0.9, -Math.sin(yaw) * d * 0.62);
      look = new THREE.Vector3(Math.cos(yaw) * 0.25, 0, Math.sin(yaw) * 0.25);
    } else {
      const [cx, cz] = this.cuePos();
      const d = C.dist * (port ? 1.35 : 1) / C.zoom, pitch = C.pitch, yaw = C.yaw;
      pos = new THREE.Vector3(cx - Math.cos(yaw) * Math.cos(pitch) * d, T.R + Math.sin(pitch) * d, cz - Math.sin(yaw) * Math.cos(pitch) * d);
      look = new THREE.Vector3(cx + Math.cos(yaw) * (port ? 0.55 : 0.38), 0, cz + Math.sin(yaw) * (port ? 0.55 : 0.38));
    }
    const k = dt <= 0 ? 1 : 1 - Math.exp(-dt * 7);
    C.pos.lerp(pos, k); C.look.lerp(look, k);
    if (!C.up) C.up = up.clone(); C.up.lerp(up, k).normalize();
    cam.up.copy(C.up); cam.position.copy(C.pos); cam.lookAt(C.look);
  }
  render(snap = false) {
    if (!this.view) return;
    if (snap) this.lastDt = 0;
    const cam = this.view.camera;
    cam.aspect = this.aspect || 1.6; cam.fov = (this.aspect || 1.6) < 1 ? 62 : 45; cam.updateProjectionMatrix();
    this.updateCamera(this.lastDt ?? 1 / 60);
    this.view.render(cam);
    if (snap) this.lastDt = 1 / 60;
  }
  resize() {
    const w = this.root.clientWidth || innerWidth, h = this.root.clientHeight || innerHeight;
    this.renderer.setSize(w, h, false); this.W = w; this.H = h; this.aspect = w / h;
    this.root.classList.toggle('bl-portrait', h > w);
    this.root.classList.toggle('bl-touch', coarse());
    if (this.hold) { this.lastDt = 0; this.render(); this.lastDt = 1 / 60; }
  }
  // ───────── input
  tablePoint(e) {
    const r = this.canvas.getBoundingClientRect();
    const v = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    const ray = new THREE.Raycaster(); ray.setFromCamera(v, this.view.camera);
    const p = new THREE.Vector3(); const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -this.T.R);
    return ray.ray.intersectPlane(plane, p) ? [p.x, p.z] : null;
  }
  screenOf(x, z) { const v = new THREE.Vector3(x, this.T.R, z).project(this.view.camera); return [(v.x * 0.5 + 0.5) * this.W, (-v.y * 0.5 + 0.5) * this.H]; }
  topView() { return this.cam.mode === 'top'; }
  bindInput() {
    const cv = this.canvas, ptrs = new Map();
    let drag = null;
    const pos = (e) => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    this.onDown = (e) => {
      if (this.paused || this.over || !this.match) return;
      cv.setPointerCapture?.(e.pointerId);
      const p = pos(e); ptrs.set(e.pointerId, p);
      if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; drag = { type: 'pinch', d0: Math.hypot(a[0] - b[0], a[1] - b[1]), z0: this.cam.zoom }; return; }
      if (this.phase === 'roll') { this.fast = 3; drag = { type: 'fast' }; return; }
      if (this.phase === 'place') { drag = { type: 'place', moved: 0, p }; const w = this.tablePoint(e); if (w) this.setPlace(w); return; }
      if (this.phase !== 'aim') return;
      const [cx, cz] = this.cuePos(), [sx, sy] = this.screenOf(cx, cz);
      const near = Math.hypot(p[0] - sx, p[1] - sy) < (e.pointerType === 'touch' ? 44 : 30);
      if (e.button === 2 || (e.pointerType !== 'touch' && e.button === 1)) { drag = { type: 'orbit', p }; return; }
      if (near) { drag = { type: 'pull', sx, sy, p0: this.power }; this.phase = 'charge'; this.power = 0.02; this.updateAim(); this.drawPower(); return; }
      if (this.topView()) { drag = { type: 'aim' }; this.aimAt(e); }
      else drag = { type: 'rot', p, a0: this.aimA };
    };
    this.onMove = (e) => {
      if (!ptrs.has(e.pointerId)) { if (e.pointerType === 'mouse' && !drag && this.phase === 'aim' && this.topView() && !this.paused) this.aimAt(e); if (e.pointerType === 'mouse' && !drag && this.phase === 'place' && !this.paused) { const w = this.tablePoint(e); if (w) this.setPlace(w); } return; }
      const p = pos(e), prev = ptrs.get(e.pointerId); ptrs.set(e.pointerId, p);
      if (!drag) return;
      if (drag.type === 'pinch' && ptrs.size >= 2) { const [a, b] = [...ptrs.values()]; this.cam.zoom = clamp(drag.z0 * Math.hypot(a[0] - b[0], a[1] - b[1]) / Math.max(10, drag.d0), 0.6, 2.4); return; }
      if (drag.type === 'place') { const w = this.tablePoint(e); if (w) this.setPlace(w); return; }
      if (drag.type === 'aim') { this.aimAt(e); return; }
      if (drag.type === 'rot') { const fine = e.shiftKey ? 0.25 : clamp(Math.abs(p[0] - prev[0]) / 5, 0.3, 1); /* slow drag = fine aim */ this.aimA -= (p[0] - prev[0]) * 0.0042 * fine * (this.aspect < 1 ? 1.3 : 1); this.cam.pitch = clamp(this.cam.pitch + (p[1] - prev[1]) * 0.002, 0.12, 1.2); this.cam.yaw = this.aimA; this.updateAim(); return; }
      if (drag.type === 'orbit') { this.cam.yaw += (p[0] - prev[0]) * 0.005; this.cam.pitch = clamp(this.cam.pitch + (p[1] - prev[1]) * 0.003, 0.12, 1.2); return; }
      if (drag.type === 'pull') {
        // drag away from the shot direction (on screen) to load the cue
        const [dx, dz] = this.dir(), [cx, cz] = this.cuePos();
        const a = this.screenOf(cx, cz), b = this.screenOf(cx + dx * 0.1, cz + dz * 0.1);
        let ux = b[0] - a[0], uy = b[1] - a[1]; const ul = Math.hypot(ux, uy) || 1; ux /= ul; uy /= ul;
        const back = -((p[0] - drag.sx) * ux + (p[1] - drag.sy) * uy);
        this.power = clamp(back / (Math.min(this.W, this.H) * 0.32), 0.02, 1);
        this.updateAim(); this.drawPower();
      }
    };
    this.onUp = (e) => {
      ptrs.delete(e.pointerId);
      if (!drag) return;
      const d = drag;
      if (ptrs.size === 0) drag = null;
      if (d.type === 'fast') this.fast = 1;
      if (d.type === 'place' && e.type !== 'pointercancel' && e.pointerType !== 'touch') this.confirmPlace();
      if (d.type === 'pull') {
        if (this.power > 0.04 && e.type !== 'pointercancel') { this.phase = 'aim'; this.shoot(); }
        else { this.phase = 'aim'; this.power = d.p0; this.updateAim(); this.drawPower(); }
      }
    };
    cv.addEventListener('pointerdown', this.onDown);
    cv.addEventListener('pointermove', this.onMove);
    cv.addEventListener('pointerup', this.onUp);
    cv.addEventListener('pointercancel', this.onUp);
    cv.addEventListener('contextmenu', (e) => e.preventDefault());
    this.onWheel = (e) => {
      e.preventDefault();
      if (e.ctrlKey || this.phase !== 'aim') { this.cam.zoom = clamp(this.cam.zoom * (e.deltaY > 0 ? 0.92 : 1.08), 0.6, 2.4); return; }
      this.aimA += Math.sign(e.deltaY) * (e.shiftKey ? 0.0006 : 0.003); this.cam.yaw = this.aimA; this.updateAim();
    };
    cv.addEventListener('wheel', this.onWheel, { passive: false });
    this.onKey = (e) => {
      if (e.target?.closest?.('input, textarea')) return;
      if (e.type === 'keyup') {
        this.keys.delete(e.code);
        if ((e.code === 'Space' || e.code === 'Enter') && this.charge) { e.preventDefault(); const p = this.power; this.charge = null; this.phase = 'aim'; this.shoot(p); }
        return;
      }
      if (e.code === 'Escape') { e.preventDefault(); e.stopPropagation(); this.togglePause(); return; }
      if (this.paused || this.over) return;
      this.keys.add(e.code);
      const onBtn = e.target?.closest?.('button');
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(e.code) && !onBtn) e.preventDefault();
      if (e.repeat) return;
      if ((e.code === 'Space' || e.code === 'Enter') && !onBtn) {
        if (this.phase === 'place') { this.confirmPlace(); return; }
        if (this.phase === 'aim') { if (e.code === 'Enter') this.shoot(); else { this.charge = { t: 0 }; this.phase = 'charge'; } return; }
        if (this.phase === 'roll') this.fast = 3;
      }
      if (e.code === 'KeyV' || e.code === 'Tab') { e.preventDefault(); this.toggleCam(); }
      if (e.code === 'KeyC') { this.spin = { a: 0, b: 0 }; this.updateAim(); this.drawSpin(); }
      if (e.code === 'KeyH' && this.mode === 'trick' && this.tries >= 3) this.showSolution();
      if (e.code === 'Equal' || e.code === 'NumpadAdd') this.cam.zoom = clamp(this.cam.zoom * 1.1, 0.6, 2.4);
      if (e.code === 'Minus' || e.code === 'NumpadSubtract') this.cam.zoom = clamp(this.cam.zoom / 1.1, 0.6, 2.4);
    };
    window.addEventListener('keydown', this.onKey, true);
    window.addEventListener('keyup', this.onKey, true);
    this.onBlur = () => { this.keys.clear(); if (this.charge) { this.charge = null; this.phase = 'aim'; this.updateAim(); } };
    window.addEventListener('blur', this.onBlur);
    // HUD widgets (spin ball, power bar) and buttons
    this.root.addEventListener('pointerdown', (e) => {
      const sp = e.target.closest('.bl-spin'); if (sp) { e.preventDefault(); this.spinDrag(e, sp); return; }
      const pw = e.target.closest('.bl-power'); if (pw) { e.preventDefault(); this.powerDrag(e, pw); return; }
      const fb = e.target.closest('[data-bl=left], [data-bl=right]'); if (fb) this.fineHold = { s: fb.dataset.bl === 'left' ? -1 : 1, t: 0 };
    });
    this.onFineUp = () => { this.fineHold = null; };
    window.addEventListener('pointerup', this.onFineUp); window.addEventListener('pointercancel', this.onFineUp);
    this.root.addEventListener('click', (e) => {
      const b = e.target.closest('[data-bl]'); if (!b) return;
      const a = b.dataset.bl;
      this.snd(() => sfx.click());
      if (a === 'pause') this.togglePause(true);
      else if (a === 'resume') this.togglePause(false);
      else if (a === 'cam') this.toggleCam();
      else if (a === 'place') this.confirmPlace();
      else if (a === 'shoot') this.shoot();
      else if (a === 'left' || a === 'right') { this.aimA += (a === 'left' ? -1 : 1) * 0.0035; this.cam.yaw = this.aimA; this.updateAim(); }
      else if (a === 'sol') this.showSolution();
      else if (a === 'spin0') { this.spin = { a: 0, b: 0 }; this.updateAim(); this.drawSpin(); }
      else if (a === 'restart') { this.togglePause(false); this.o.onExit?.('restart'); }
      else if (a === 'quit') this.o.onExit?.('menu');
    });
  }
  aimAt(e) {
    const w = this.tablePoint(e); if (!w) return;
    const [cx, cz] = this.cuePos(), dx = w[0] - cx, dz = w[1] - cz;
    if (dx * dx + dz * dz < 1e-4) return;
    this.aimA = Math.atan2(dz, dx); this.cam.yaw = this.aimA; this.updateAim();
  }
  setPlace(w) {
    const T = this.T, R = T.R;
    this.placeAt = [clamp(w[0], -T.hx + R, this.match.hand === 'kitchen' ? T.head : T.hx - R), clamp(w[1], -T.hz + R, T.hz - R)];
    const c = ballOf(this.match, cueOf(this.match)); c.x = this.placeAt[0]; c.z = this.placeAt[1]; c.on = true;
    this.view.setBalls(this.match.balls); this.updateAim();
  }
  spinDrag(e, el) {
    if (!(this.phase === 'aim' || this.phase === 'place')) return;
    const set = (ev) => { const r = el.getBoundingClientRect(); this.spin = { a: ((ev.clientX - r.left) / r.width) * 2 - 1, b: -(((ev.clientY - r.top) / r.height) * 2 - 1) }; this.clampSpin(); this.updateAim(); this.drawSpin(); };
    set(e);
    const mv = (ev) => set(ev), up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
  }
  powerDrag(e, el) {
    if (this.phase !== 'aim') return;
    const r0 = el.getBoundingClientRect(), vert = r0.height > r0.width, y0 = vert ? e.clientY : e.clientX;
    this.phase = 'charge'; this.power = 0.02; this.updateAim(); this.drawPower();
    const span = (vert ? r0.height : r0.width) * 0.95;
    const mv = (ev) => { const d = (vert ? ev.clientY : ev.clientX) - y0; this.power = clamp(Math.abs(d) / span, 0.02, 1); this.updateAim(); this.drawPower(); };
    const up = (ev) => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); if (this.phase !== 'charge') return; this.phase = 'aim'; if (ev.type !== 'pointercancel' && this.power > 0.04) this.shoot(); else this.updateAim(); };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  }
  toggleCam() { this.cam.mode = this.cam.mode === 'top' ? '3d' : 'top'; this.o.onCam?.(this.cam.mode); this.drawHud(); }
  pollPad(dt) {
    const pads = [...(navigator.getGamepads?.() || [])].filter(Boolean);
    for (const pad of pads) {
      const prev = this.padPrev[pad.index] || [];
      const btn = (i) => !!pad.buttons[i]?.pressed, edge = (i) => btn(i) && !prev[i], rel = (i) => !btn(i) && prev[i];
      const ax = (i) => (Math.abs(pad.axes[i] || 0) > 0.18 ? pad.axes[i] : 0);
      if (edge(9)) this.togglePause();
      if (!this.paused && !this.over && this.match) {
        if (this.phase === 'place') {
          if (ax(0) || ax(1)) this.movePlace(ax(0) * dt * 0.6, ax(1) * dt * 0.6);
          if (edge(0)) this.confirmPlace();
        } else if (this.phase === 'aim' || this.phase === 'charge') {
          const fine = btn(4) ? 0.15 : 1;
          if (ax(0)) { this.aimA += ax(0) * Math.abs(ax(0)) * 1.4 * dt * fine; this.cam.yaw = this.aimA; this.updateAim(); }
          if (ax(2) || ax(3)) { this.spin = { a: ax(2), b: -ax(3) }; this.clampSpin(); this.updateAim(); this.drawSpin(); }
          const pw = (pad.buttons[7]?.value || 0) - (pad.buttons[6]?.value || 0);
          if (this.phase === 'aim' && Math.abs(pw) > 0.1) { this.power = clamp(this.power + pw * 0.6 * dt, 0.02, 1); this.updateAim(); this.drawPower(); }
          if (edge(0) && this.phase === 'aim') { this.charge = { t: 0 }; this.phase = 'charge'; }
          if (rel(0) && this.charge) { const p = this.power; this.charge = null; this.phase = 'aim'; this.shoot(p); }
          if (edge(2) && this.phase === 'aim') this.shoot();
        } else if (this.phase === 'roll') this.fast = btn(0) ? 3 : 1;
        if (edge(3)) this.toggleCam();
      }
      this.padPrev[pad.index] = pad.buttons.map((b) => b.pressed);
    }
  }
  togglePause(on = !this.paused) {
    if (this.over) return;
    this.paused = on;
    this.root.classList.toggle('dz-root', !on);
    if (on) {
      this.keys.clear(); if (this.charge) { this.charge = null; this.phase = 'aim'; }
      const online = !!this.net;
      this.overEl.innerHTML = `<div class="bl-card bl-pause" role="dialog" aria-label="Pausa"><h2>Pausa</h2>
        <ul class="bl-help"><li><b>Mira</b>: vista dall’alto muovi il puntatore; vista 3D trascina di lato · <b>← →</b> (Maiusc fine) · rotella per il millimetro</li>
        <li><b>Forza</b>: trascina indietro dalla bianca o sulla barra, rilascia per tirare · tieni <b>Spazio</b> e rilascia</li>
        <li><b>Effetto</b>: tocca il pallino della bianca · <b>W S</b> alto/basso, <b>Q D</b> laterale, <b>C</b> azzera</li>
        <li><b>V</b> cambia visuale · <b>+ −</b> zoom · controller: levetta mira, levetta destra effetto, tieni A e rilascia, Y visuale</li></ul>
        <div class="bl-btns"><button class="btn primary" data-bl="resume">Riprendi</button>${online ? '' : '<button class="btn" data-bl="restart">Ricomincia</button>'}<button class="btn ghost" data-bl="quit">${online ? 'Esci dalla stanza' : 'Esci'}</button></div></div>`;
      requestAnimationFrame(() => this.overEl.querySelector('.btn.primary')?.focus({ preventScroll: true }));
    } else this.overEl.innerHTML = '';
    this.o.onPause?.(on);
  }
  end(extra = {}) {
    if (this.over) return;
    this.over = true; this.phase = 'over';
    this.root.classList.remove('dz-root');
    this.view.setAim(null); this.view.setCue(false);
    const m = this.match;
    const r = this.mode === 'trick' ? { trick: this.o.trick.id, ok: !!extra.ok, tries: this.tries } : { mode: this.mode, winner: m.winner, match: m, players: this.P, online: !!this.net, me: this.net?.me ?? 0 };
    this.drawHud();
    this.o.onEnd?.(r);
  }
  // ───────── HUD
  drawHud() {
    const m = this.match;
    if (!m) { this.hud.innerHTML = `<div class="bl-top"><div class="bl-need">In attesa della partita…</div><div class="bl-btns-t">${this.btns()}</div></div>`; return; }
    const tr = this.o.trick;
    let top;
    if (tr) {
      top = `<div class="bl-trick"><small>Tiro artistico ${tr.id}</small><b>${esc(tr.name)}</b><span>${esc(tr.desc)}</span><em>Tentativi: ${this.tries}</em></div>`;
    } else {
      top = `<div class="bl-players">${[0, 1].map((i) => this.playerCard(i)).join('')}</div>`;
    }
    const aim = this.phase === 'aim' || this.phase === 'charge';
    const hint = this.hint();
    this.hud.innerHTML = `<div class="bl-top">${top}<div class="bl-btns-t">${this.btns()}</div></div>
      ${tr ? '' : `<div class="bl-need ${this.phase === 'cpu' || this.phase === 'cpu-aim' || this.phase === 'wait' ? 'wait' : ''}">${esc(this.needLine())}</div>`}
      <div class="bl-bottom ${aim || this.phase === 'place' ? '' : 'idle'}">
        <div class="bl-spin" role="slider" aria-label="Effetto (punto di impatto sulla bianca)" title="Effetto: tocca un punto della bianca (W S Q D, C azzera)"><i></i><span class="bl-sp-x"></span></div>
        <div class="bl-mid"><div class="bl-hint">${hint}</div>
          ${this.phase === 'place' ? `<button class="btn primary bl-placebtn" data-bl="place">Conferma posizione</button>` : ''}
          ${aim && coarse() ? `<div class="bl-fine"><button class="bl-ib" data-bl="left" aria-label="Ruota a sinistra">‹</button><button class="bl-ib" data-bl="right" aria-label="Ruota a destra">›</button></div>` : ''}
          ${tr && this.tries >= 3 && aim ? `<button class="btn sm bl-solbtn" data-bl="sol">Mostra la soluzione</button>` : ''}</div>
        <div class="bl-power" role="slider" aria-label="Forza: trascina e rilascia per tirare" title="Trascina e rilascia per tirare"><i></i><span></span></div>
      </div>`;
    this.drawPower(); this.drawSpin();
  }
  btns() { return `<button class="bl-ib ${this.cam.mode === 'top' ? 'on' : ''}" data-bl="cam" aria-label="Visuale (V)" title="Visuale dall’alto / 3D (V)"><svg viewBox="0 0 24 24"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="3" fill="currentColor"/></svg></button><button class="bl-ib" data-bl="pause" aria-label="Pausa (Esc)" title="Pausa (Esc)"><svg viewBox="0 0 24 24"><path d="M8 5v14M16 5v14" stroke="currentColor" stroke-width="3"/></svg></button>`; }
  needLine() {
    const m = this.match;
    if (this.phase === 'cpu' || this.phase === 'cpu-aim') return `${this.P[m.turn].name} ci pensa…`;
    if (this.phase === 'wait') return this.net ? `Tocca a ${this.oppName()}` : '';
    if (this.phase === 'sent') return 'Tiro inviato…';
    if (this.phase === 'place') return m.hand === 'kitchen' ? 'Bilia in mano: mettila dietro la linea di testa' : 'Bilia in mano: mettila dove vuoi';
    return needText(m);
  }
  playerCard(i) {
    const m = this.match, on = m.turn === i && m.winner == null, p = this.P[i];
    let chips = '';
    if (m.mode === 'p8') {
      const g = m.groups?.[i];
      if (!g) chips = `<em>${m.broke ? 'tavolo aperto' : '&nbsp;'}</em>`;
      else { const ids = g === 'solid' ? [1, 2, 3, 4, 5, 6, 7] : [9, 10, 11, 12, 13, 14, 15]; chips = ids.map((id) => `<u class="${ballOf(m, id).on ? '' : 'gone'} ${id > 8 ? 'st' : ''}" style="--c:${ballColor(id)}">${id}</u>`).join('') + (groupLeft(m, g) === 0 ? `<u style="--c:#111">8</u>` : ''); }
    } else if (m.mode === 'p9') chips = on ? `<u style="--c:${ballColor(lowest(m) || 9)}" class="${lowest(m) > 8 ? 'st' : ''}">${lowest(m) || ''}</u>` : '';
    else chips = `<b class="bl-score">${m.score[i]}</b><em>/ ${m.target}</em>`;
    const tag = this.net ? (i === this.net.me ? 'tu' : 'online') : p.cpu != null ? 'computer' : '';
    const dot = m.mode === 'bir' ? `<i class="bl-dot" style="--c:${ballColor(i, 'bir')}"></i>` : '';
    return `<div class="bl-pl ${on ? 'on' : ''}">${dot}<div><b>${esc(p.name)}</b>${tag ? `<small>${tag}</small>` : ''}${m.mode === 'p8' && m.groups?.[i] ? `<small>${GROUP_NAME[m.groups[i]]}</small>` : ''}</div><span class="bl-chips">${chips}</span></div>`;
  }
  hint() {
    if (this.phase === 'place') return coarse() ? 'Trascina la bianca, poi conferma' : 'Muovi la bianca e fai clic per posarla (frecce + Invio)';
    if (this.phase !== 'aim' && this.phase !== 'charge') return this.phase === 'roll' ? (coarse() ? 'Tieni premuto per accelerare' : 'Tieni premuto per accelerare') : '';
    if (coarse()) return this.topView() ? 'Tocca il tavolo per mirare · trascina la barra della forza e rilascia' : 'Trascina di lato per mirare · trascina la barra della forza e rilascia';
    return this.topView() ? 'Muovi il mouse per mirare · trascina indietro dalla bianca e rilascia · Spazio' : 'Trascina di lato per mirare · trascina indietro dalla bianca e rilascia · Spazio';
  }
  drawPower() {
    const b = this.hud.querySelector('.bl-power i'), s = this.hud.querySelector('.bl-power span'); if (!b) return;
    const p = Math.round(this.power * 100);
    b.style.setProperty('--p', `${p}%`); b.style.background = `hsl(${120 - this.power * 120},85%,52%)`;
    s.textContent = `${p}%`;
  }
  drawSpin() { const d = this.hud.querySelector('.bl-spin i'); if (!d) return; d.style.left = `${50 + this.spin.a * 38}%`; d.style.top = `${50 - this.spin.b * 38}%`; }
  banner(html, t = 1.5) { const el = this.msgEl; el.innerHTML = `<div class="bl-banner">${html}</div>`; clearTimeout(this._bt); this._bt = setTimeout(() => el.firstChild?.classList.add('out'), t * 1000); }
  flash(html, cls = '', t = 1.6) { this.msgEl.innerHTML = `<div class="bl-flash ${cls}">${html}</div>`; clearTimeout(this._bt); this._bt = setTimeout(() => this.msgEl.firstChild?.classList.add('out'), t * 1000); }
  state() { const m = this.match; return { phase: this.phase, turn: m?.turn, winner: m?.winner, shotN: m?.shotN, hand: m?.hand, msg: m?.msg, tries: this.tries, over: this.over, paused: this.paused, aimA: this.aimA, power: this.power, spin: { ...this.spin }, cam: this.cam.mode }; }
  destroy() {
    this.dead = true;
    cancelAnimationFrame(this.raf);
    this.ro?.disconnect();
    window.removeEventListener('pointerup', this.onFineUp); window.removeEventListener('pointercancel', this.onFineUp);
    window.removeEventListener('keydown', this.onKey, true); window.removeEventListener('keyup', this.onKey, true); window.removeEventListener('blur', this.onBlur);
    clearTimeout(this._bt);
    this.root.classList.remove('dz-root');
    try { this.net?.T?.dispose(); } catch {}
    for (const f of this.netOff || []) f();
    this.view?.dispose();
    try { this.renderer.dispose(); this.renderer.forceContextLoss?.(); } catch {}
  }
}
export { qShot, BIR_BALL, groupOf };
