// Assalto Baso — a live match: the simulation (fixed 60 Hz with an accumulator), the view and its render
// pipeline, the HUD, input, sound, pause, death cam / spectating, the end of the match.
// The local player's view angles live here (zero-latency aim); the sim gets them in the input record.
// window.__assalto (set by the screen) = { game, sim, step, hold, render } for deterministic headless tests.
// Online (o.net = { role: 'host'|'guest', room, me, order, names }): the host runs the only real sim and
// serves the guests (AsHost); a guest draws a mirror sim fed by AsGuest (src/assalto/online.js) with its
// own player predicted. Online the pause menu does not stop the match.
import { AssaltoSim, DT, blankInput, dirOf, wrapA, rayBox, EYE_STAND } from './sim.js';
import { AssaltoView } from './view.js';
import { AssaltoHud } from './hud.js';
import { AssaltoInput } from './input.js';
import { AssaltoSound } from './sound.js';
import { AsHost, AsGuest } from './online.js';
import { WEAPONS, TEAMS, SHOP, PRIMARIES, skinOf } from './meta.js';
import { Bot } from './bots.js';
import { navFor } from './nav.js';
import { rideInput, rideCamera, rideStop } from './vehicles/client.js';
import { pixelRatio } from '../ui/quality.js';
import { FrameGuard } from '../ui/perfguard.js';
import { bindOrient, unbindOrient } from './orient.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const D = {};

export class AssaltoGame {
  // o: { mode, map, seed, players: [{ name, team, bot, primary, skin }], me, diff, target, timeLimit, daily, drill,
  //      tier, sr, motionBlur, fov, sens, padSens, invertY, aimAssist, autoFire, touchUI, sound, preserve, net, onPause, onEnd }
  constructor(root, o) {
    this.root = root; this.o = o; this.paused = false; this.over = false; this.acc = 0; this.hold = false; this.frames = 0;
    this.seed = o.seed ?? ((Date.now() & 0xffffff) + 7);
    this.online = o.net || null; this.guest = this.online?.role === 'guest'; this.me = this.online ? this.online.me : (o.me ?? 0);
    this.yaw = 0; this.pitch = 0; this.adsT = 0; this.rec = blankInput(); this.pendingBuy = ''; this.overT = 0; this.spec = -1; this.deathT = 0;
    this.beepT = 0; this.enemyT = 0; this.onEnemy = false; this.frameDt = 1 / 60; this.lastMs = 16;
  }
  async start() {
    const o = this.o, root = this.root;
    root.classList.add('dz-root', 'as-live');
    root.innerHTML = '<canvas class="as-cv"></canvas>';
    const S = this.sim = new AssaltoSim({ seed: this.seed, mode: o.mode, map: o.map, players: o.players, diff: o.diff, target: o.target, timeLimit: o.timeLimit, daily: o.daily, drill: o.drill, primary: o.primary, gadgets: o.gadgets, course: o.course, mission: o.mission, ext: o.ext });
    S.mapName = o.mapName || '';
    const me = this.me, p = S.players[me];
    this.yaw = p.yaw; this.pitch = 0;
    const tier = this.tier = o.tier || 'high';
    this.pr = pixelRatio(tier === 'low' ? 1 : 1.5);
    this.view = new AssaltoView(root.querySelector('canvas'), S, { tier, sr: o.sr, motionBlur: o.motionBlur, fov: o.fov || 78, me, preserve: o.preserve });
    // the map's and the mode's own drawables (props, zombies...): view plugins loaded on demand
    if (S.map.view) { const m = await S.map.view(); if (this.view) this.view.plugins.push(m.attach(this.view, S, this)); }
    if (S.def.view) { const m = await S.def.view(); if (this.view) this.view.plugins.push(m.attach(this.view, S, this)); }
    // drones (gadgets, UAV, the drone modes): their own view plugin and HUD overlay, loaded on demand
    let DroneHud = null;
    // CC0 models (soldiers, guns, island dressing): loaded lazily, the procedural look stays until they arrive / if they fail
    this.assetsReady = import('./assets/index.js').then((m) => this.view && m.attachAssets(this.view, S, this)).catch(() => null);
    if (S.drones) { const [vm, hm] = await Promise.all([import('./drones/view.js'), import('./drones/hud.js')]); if (this.view) this.view.plugins.push(vm.attach(this.view, S)); DroneHud = hm.DroneHud; }
    this.guard = new FrameGuard([
      { fps: 52, run: () => this.view.setQuality('scale') },
      { fps: 46, run: () => this.view.setQuality('ao') },
      { fps: 42, run: () => this.view.setQuality('shadows') },
      { fps: 38, run: () => this.view.setQuality('bloom') },
      { fps: 35, run: () => this.view.setQuality('taa') },
      { fps: 32, run: () => this.view.setQuality('particles') },
      { fps: 28, run: () => this.view.setQuality('scale') },
      { fps: 24, run: () => this.view.setQuality('grain') },
    ]);
    const names = this.online?.names || S.players.map((q) => q.name);
    this.hud = new AssaltoHud(root, S, {
      me, names, touchUI: o.touchUI, onPause: () => this.togglePause(), ping: (i) => this.ping(i),
      onSwap: () => this.toggleBuy(true), onBuy: (id) => this.pick(id), onCloseBuy: () => this.hud.showBuy(false),
    });
    if (DroneHud) this.dhud = new DroneHud(root, S, { me, touchUI: o.touchUI });
    this.input = new AssaltoInput(root, {
      touchUI: o.touchUI, sens: o.sens, padSens: o.padSens, invertY: o.invertY, autoFire: o.autoFire, noLock: o.noLock, melee: !!S.def.melee,
      onPause: () => this.togglePause(), onScore: (on) => this.hud.showBoard(on),
      onBuy: () => this.toggleBuy(), buyOpen: () => this.hud.buyOn,
      onUnlock: () => { if (!this.paused && !this.over && !this.hud.buyOn && !this.modal) this.togglePause(true); },
    });
    this.snd = new AssaltoSound(o.sound !== false);
    this.resize();
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(root);
    this.onVis = () => { if (document.hidden && !this.paused && !this.over && !this.online) this.togglePause(true); };
    document.addEventListener('visibilitychange', this.onVis);
    if (this.online) this.startNet();
    bindOrient(this);
    const ban = S.def.hud?.intro?.(S, me);
    if (ban) this.hud.banner(ban[0], ban[1] || '', 'big', 2.6);
    else if (o.daily) this.hud.banner('Sfida del giorno', `${o.daily.twist.name}${o.daily.weapon ? ' · ' + WEAPONS[o.daily.weapon].name : ''}`, 'big', 2.6);
    else this.hud.banner(S.def.name, S.def.desc || '', 'big', 2.4);
    for (const e of S.ev) this.onEvent(e);
    S.ev.length = 0;
    this.snd.mood(S.def.music || 'orda');
    this.frame(0);
    this.last = performance.now();
    this.loop = this.loop.bind(this);
    if (!o.manual) this.raf = requestAnimationFrame(this.loop);
    document.activeElement?.blur?.();
  }
  // the buy menu (Bomba) or the weapon change (deathmatch)
  swaps() { const S = this.sim; return !!S.rules.canSwap?.(S); }
  toggleBuy(on = !this.hud.buyOn) { if (this.sim.rules.canBuy || this.swaps()) this.hud.showBuy(on); }
  pick(id) {
    this.pendingBuy = id;
    if (this.swaps()) { this.want = id; this.hud.want = id; this.hud.showBuy(false); }
  }
  // tests and demos: the local player played by a bot
  autopilot(on = true) {
    const S = this.sim, p = S.players[this.me];
    p.bot = on; p.human = !on;
    if (on && !p.brain) { if (!S.nav) S.nav = navFor(S.map, S.world); p.brain = new Bot(S, p); }
  }
  ping(i) {
    if (!this.online || this.sim.players[i]?.bot) return '';
    if (this.guest) return i === this.me ? `${Math.round(this.rtt || 0)} ms` : '';
    const seat = this.online.order[i]; return seat > 0 ? `${Math.round(this.online.room.rtt?.[seat] || 0)} ms` : '';
  }
  startNet() {
    const N = this.online, S = this.sim;
    if (!this.guest) {
      const net = this.net = new AsHost(N.room, S, { order: N.order });
      net.onAway = (i, away) => { const nm = N.names?.[i] || `G${i + 1}`; if (!this.over) this.hud.banner(away ? `${nm} si è disconnesso` : `${nm} è tornato`, away ? 'Lo sostituisce un bot finché non rientra' : '', away ? 'bad' : 'good', 2.2); };
      // a hidden tab gets no animation frames: the host keeps the match going for the others on a timer
      this.bgT = setInterval(() => {
        if (!document.hidden || this.over || this.hold) return;
        const now = performance.now(), dt = Math.min(0.5, (now - this.last) / 1000); this.last = now;
        this.maxSteps = 40; try { this.simulate(dt); this.net.update(dt); } finally { this.maxSteps = 6; }
      }, 100);
      return;
    }
    const net = this.net = new AsGuest(N.room, S, { me: this.me });
    net.onEnd = (r) => this.remoteEnd(r);
    this.pingT = setInterval(() => { N.room.ping?.().then((ms) => { this.rtt = ms; }).catch(() => {}); }, 2000);
  }
  resize() {
    const W = this.root.clientWidth || innerWidth, H = this.root.clientHeight || innerHeight;
    this.W = W; this.H = H;
    this.view.resize(W, H, this.pr);
    const hud = this.hud.el; hud.classList.toggle('compact', W < 760 || H < 520); hud.classList.toggle('portrait', H > W);
  }
  loop(now) {
    this.raf = requestAnimationFrame(this.loop);
    const dt = Math.max(0, Math.min(0.1, (now - this.last) / 1000)); this.last = now;
    if (this.hold) return; // tests drive step() / render() themselves
    this.lastMs = dt * 1000;
    this.frame(dt);
    this.render();
    if (!this.paused) this.guard.tick();
  }
  step(dt) { this.frame(dt); }
  render() { this.view.render(this.lastMs, this.frameDt); }
  // ───────── one frame of real time
  frame(dt) {
    const S = this.sim, me = this.me, p = S.players[me], rec = this.rec;
    this.frameDt = dt || 1 / 60;
    const w = WEAPONS[S.curId(p)] || WEAPONS.vespa;
    const zoom = this.adsT > 0.5 ? w.zoom : 1;
    // input (the look delta is applied to the local view angles straight away)
    this.input.enabled = !this.over && !(this.paused && !this.online);
    this.input.read(rec, dt, { fovK: zoom, cur: p.cur, drone: p.pilot ? (S.drones?.fpvLike(p) ? 'fpv' : 'level') : '', assist: this.o.aimAssist !== false && !p.pilot ? (a, b) => this.assist(a, b) : null });
    if (this.paused || this.over || this.orientBlock) Object.assign(rec, { mx: 0, mz: 0, fire: false, ads: false, jump: false, reload: false, nade: false, use: false, slot: -1, next: 0 });
    if (this.hud.buyOn && rec.slot >= 0) { const it = this.swaps() ? { id: PRIMARIES[rec.slot] } : SHOP[rec.slot]; if (it?.id) this.pick(it.id); rec.slot = -1; }
    if (this.hud.buyOn && !this.swaps() && !S.rules.canBuy?.(S, p)) this.hud.showBuy(false);
    if (p.bot) { this.yaw = p.yaw; this.pitch = p.pitch; }
    else if (p.alive || p.down) {
      this.yaw = wrapA(this.yaw + this.input.look.dyaw);
      this.pitch = clamp(this.pitch + this.input.look.dpitch, -1.45, 1.45);
    }
    if (this.o.touchUI && this.o.autoFire && this.onEnemy && !w.melee && !p.pilot && S.ents?.autoFireOk(p) !== false) rec.fire = true;
    if (this.hud.buyOn) rec.fire = false;
    rec.yaw = this.yaw; rec.pitch = this.pitch;
    if (p.ride && S.ents) rideInput(this, rec, dt); else if (this.vride) rideStop(this);   // in a vehicle (vehicles/client.js)
    rec.buy = this.pendingBuy; this.pendingBuy = '';
    // spectating: fire cycles the player watched
    if (!p.alive && !p.down && rec.fire && !this.specFire) this.spec = this.nextSpec(this.spec);
    this.specFire = !p.alive && rec.fire;
    // simulation
    if (this.guest) this.stepGuest(dt);
    else {
      if (!(this.paused && !this.online)) this.simulate(dt);
      this.net?.update(dt);
    }
    if (S.state === 'over' && !this.over) { this.overT += dt; if (this.overT > 2.4 && !this.guest) this.end(); }
    this.adsT += ((p.ads && p.alive ? 1 : 0) - this.adsT) * Math.min(1, dt * 14);
    this.present(dt);
  }
  simulate(dt) {
    const S = this.sim, rec = this.rec;
    this.acc += dt;
    let n = 0;
    const max = this.maxSteps || 6;
    const inputs = this.inputs || (this.inputs = []);
    while (this.acc >= DT && n < max) {
      inputs.length = 0; inputs[this.me] = rec;
      if (this.net) for (let i = 0; i < S.players.length; i++) if (i !== this.me && !S.players[i].bot) inputs[i] = this.net.input(i);
      S.step(DT, inputs);
      this.frames++;
      rec.slot = -1; rec.next = 0; rec.buy = '';
      for (const e of S.ev) { this.onEvent(e); this.net?.event(e); }
      S.ev.length = 0;
      this.acc -= DT; n++;
    }
    if (n >= max) this.acc = 0;
  }
  stepGuest(dt) {
    const S = this.sim, N = this.net, rec = this.rec;
    this.acc += dt;
    let n = 0;
    while (this.acc >= DT && n < 6) {
      N.push(rec, DT);
      rec.slot = -1; rec.next = 0; rec.buy = '';
      for (const e of S.ev) this.onEvent(e);
      S.ev.length = 0;
      this.acc -= DT; n++;
    }
    if (n >= 6) this.acc = 0;
    N.update(dt);
    for (const e of N.takeEvents()) this.onEvent(e);
    for (const e of S.ev) this.onEvent(e);
    S.ev.length = 0;
  }
  // aim assist for controller / touch: slower turning over a target and a light pull towards it
  assist(dyaw, dpitch) {
    const S = this.sim, p = S.players[this.me]; if (!p.alive) return [dyaw, dpitch];
    const ey = S.eye(p);
    let best = null, bd = 0.11;
    for (const q of (S.botEnemies ? S.botEnemies(S, p) : S.enemies(p))) {
      const dx = q.x - p.x, dz = q.z - p.z, d = Math.hypot(dx, dz); if (d > 60 || d < 0.5) continue;
      const ty = q.y + q.h * 0.7 - ey, ya = Math.atan2(-dx, -dz), pa = Math.atan2(ty, d);
      const ex = wrapA(ya - this.yaw), ep = pa - this.pitch, a = Math.hypot(ex, ep) * Math.min(1, d / 8 + 0.3);
      if (a < bd && S.world.clear(p.x, ey, p.z, q.x, q.y + q.h * 0.7, q.z, 3)) { bd = a; best = [ex, ep]; }
    }
    if (!best) return [dyaw, dpitch];
    const k = 0.55, pull = Math.min(1, this.frameDt * 2.4) * ((dyaw || dpitch) ? 1 : 0);
    return [dyaw * k + best[0] * pull, dpitch * k + best[1] * pull];
  }
  // the crosshair is over an enemy (red crosshair, touch auto-fire)
  aimOnEnemy() {
    const S = this.sim, p = S.players[this.me]; if (!p.alive || p.pilot) return false;
    const w = WEAPONS[S.curId(p)]; if (!w) return false;
    const ey = S.eye(p), d = dirOf(this.yaw + p.recY, this.pitch + p.recP * 0.85, D);
    const wall = S.world.raycast(p.x, ey, p.z, d.x, d.y, d.z, Math.min(80, w.range), 3, true);
    for (const q of S.enemies(p)) {
      const t = rayBox(p.x, ey, p.z, d.x, d.y, d.z, q.x - 0.32, q.y, q.z - 0.32, q.x + 0.32, q.y + q.h, q.z + 0.32, wall);
      if (t < wall && !S.smoked(p.x, ey, p.z, q.x, q.y + 1, q.z)) return true;
    }
    for (const H of S.hittables) { const r = H.ray(p.x, ey, p.z, d.x, d.y, d.z, wall, p); if (r && r.t < wall && H.enemy !== false && !r.friend) return true; }
    return false;
  }
  nextSpec(cur) {
    const S = this.sim, p = S.players[this.me], any = S.rules.specAny && !S.players.some((q) => q.alive && q !== p && q.team === p.team);
    const L = S.players.filter((q) => q.alive && q !== p && (S.ffa || any || q.team === p.team));
    if (!L.length) return -1;
    const k = L.findIndex((q) => q.i === cur);
    return L[(k + 1) % L.length].i;
  }
  // ───────── camera, view, HUD, sound
  present(dt) {
    const S = this.sim, me = this.me, p = S.players[me], V = this.view;
    let who = p, fp = true, cx, cy, cz, yaw = this.yaw + p.recY, pitch = this.pitch + p.recP * 0.85;
    const err = this.guest ? this.net.ease(dt) : null;
    if (p.alive || p.down) {
      this.deathT = 0;
      cx = p.x + (err ? err.x : 0); cz = p.z + (err ? err.z : 0); cy = S.eye(p) + (err ? err.y : 0) - (p.down ? 0.9 : 0);
      this.spec = -1;
      V.me = me;
    } else {
      this.deathT += dt;
      const respawn = p.respawnT > 0 && p.respawnT < 60;
      if (!respawn && this.deathT > 2.2) {
        if (this.spec < 0 || !S.players[this.spec]?.alive) this.spec = this.nextSpec(this.spec);
      }
      const q = this.spec >= 0 ? S.players[this.spec] : null;
      if (q && q.alive) {
        who = q; cx = q.x; cy = S.eye(q); cz = q.z; yaw = q.yaw + q.recY; pitch = q.pitch + q.recP * 0.85; V.me = q.i;
      } else {
        // death cam: rise above the spot and look at whoever did it
        fp = false; V.me = me;
        const k = Math.min(1, this.deathT / 1.2);
        cx = p.x; cz = p.z; cy = p.y + EYE_STAND + k * 2.2;
        const kq = p.lastBy != null ? S.players[p.lastBy] : null;
        if (kq && kq !== p) { const ty = Math.atan2(-(kq.x - p.x), -(kq.z - p.z)); this.yaw += wrapA(ty - this.yaw) * Math.min(1, dt * 3); }
        this.pitch += (-0.35 * k - this.pitch) * Math.min(1, dt * 3);
        yaw = this.yaw; pitch = this.pitch;
      }
    }
    // in a vehicle: the seat's camera (chase / first person), positions eased for online guests
    S.ents?.frame(dt, me);
    const rc = p.alive && p.ride && S.ents ? rideCamera(this, dt) : null;
    if (rc) { cx = rc.x; cy = rc.y; cz = rc.z; yaw = rc.yaw; pitch = rc.pitch; fp = rc.fp; }
    // piloting a drone: the camera is the drone's (the body stays where it was)
    let dcam = null;
    if (S.drones) { S.drones.ease(dt); if (who === p && p.alive) dcam = S.drones.camera(p); }
    if (dcam) { cx = dcam.x; cy = dcam.y; cz = dcam.z; fp = false; yaw = this.yaw; pitch = this.pitch; }
    const ww = !dcam && who.cur <= 2 ? who.guns[who.cur]?.id : !dcam && who.cur === 3 ? 'lama' : null;
    const w = WEAPONS[S.curId(who)] || WEAPONS.vespa;
    const ads = who === p ? this.adsT : (who.ads ? 1 : 0);
    const fovBase = this.o.fov || 78;
    const zoom = 1 - ads * (1 - (w.zoom || 1));
    const fov = dcam ? dcam.fov : 2 * Math.atan(Math.tan((fovBase * Math.PI / 360)) * zoom) * 180 / Math.PI;
    const g = S.curGun(who), reload = who.reloadT > 0 && g ? 1 - who.reloadT / (WEAPONS[g.id].reload * S.reloadMul(who)) : 0;
    const col = S.ffa ? null : TEAMS[who.team & 1].color;
    const cs = this.cs = {
      x: cx, y: cy, z: cz, yaw, pitch, fp: fp && !(who.down), fov, ads, scope: !!w.scope, weapon: ww, skin: who.skin, team: who.team, teamColor: col || '#ff7a2f',
      speed: Math.hypot(who.vx, who.vz), ground: who.ground, reload: who.reloadT > 0 ? reload : 0, sprint: who.sprint, kick: 0, drone: dcam,
    };
    // a mode's camera (melee third person, lock-on): may move cs and turn the local view angles
    if (S.def.camera) { S.def.camera(S, who, cs, this, dt); cx = cs.x; cz = cs.z; yaw = cs.yaw; }
    S.def.hud?.camera?.(S, who, cs, this);   // a mode may move the camera (third person, a flyover...)
    V.update(dt, cs);
    this.snd.listener(cs.x, cs.z, cs.yaw);
    // bomb beeps
    const B = S.bomb;
    if (B && B.state === 'planted') { this.beepT -= dt; if (this.beepT <= 0) { this.beepT = Math.max(0.12, Math.min(1, B.t / 40)); this.snd.beep(B.t < 8); } }
    // crosshair over an enemy (a few times a second)
    this.enemyT -= dt; if (this.enemyT <= 0) { this.enemyT = 0.06; this.onEnemy = this.aimOnEnemy(); }
    // spread in pixels: the cone half-angle on screen
    const sp = p.alive ? S.spreadOf(p) : 0;
    const spreadPx = Math.tan(sp) / Math.tan(fov * Math.PI / 360) * (this.H || 720) / 2;
    const pr = S.def.hud?.prompt?.(S, p, this) || null;
    const ctx = {
      spreadPx, ads: this.adsT, scope: !!w.scope && who === p, camYaw: yaw, cam: { x: cx, z: cz }, fp: cs.fp || !!rc?.aim, onEnemy: this.onEnemy, view: V,
      prompt: pr?.text || '', usePct: pr?.pct || 0, useLabel: pr?.label || '', respawnIn: p.alive ? 0 : (p.respawnT < 60 ? p.respawnT : 0),
      spectating: !p.alive && who !== p ? who : null, radarExtra: S.def.hud?.radar?.(S, p) || null, tagExtra: S.def.hud?.tags?.(S, p) || null,
    };
    if (S.drones) { const dh = S.drones.hud(p); ctx.radarExtra = [...(ctx.radarExtra || []), ...dh.radar]; ctx.tagExtra = [...(ctx.tagExtra || []), ...dh.tags]; this.dhud?.update(dt, dcam, p, this); }
    this.hud.update(dt, ctx);
    this.input.touch?.setUse?.(pr?.touch || '');
  }
  onEvent(e) {
    const S = this.sim, H = this.hud, me = this.me;
    this.view.onEvent(e);
    this.snd.event(e, me, S);
    if (e.k === 'drone') S.drones?.hudEvent(e, me, H);
    if (e.k === 'hit') H.hit(e);
    const cb = S.def.hud?.event?.(S, e, me, this);
    if (cb) { if (cb.banner) H.banner(...cb.banner); return; }
    switch (e.k) {
      case 'kill':
        H.kill(e);
        if (e.p === me && e.v !== me) this.firstKill = true;
        break;
      case 'go': H.banner('Via!', S.mode === 'allenamento' ? 'Colpisci i bersagli prima che si abbassino' : '', 'good', 1.3); break;
      case 'round': { const atk = S.players[me].team === e.atk; H.banner(`Round ${e.n}`, S.mode === 'bomba' ? (atk ? 'Attacco: piazza l’ordigno in un sito (B per gli acquisti)' : 'Difesa: proteggi i siti A e B (B per gli acquisti)') : '', '', 2.4); break; }
      case 'roundEnd': {
        const win = S.players[me].team === e.win;
        const why = { tempo: 'Tempo scaduto', bomba: 'L’ordigno è scoppiato', disinnescata: 'Ordigno disinnescato', eliminati: 'Squadra eliminata' }[e.why] || '';
        H.banner(`${TEAMS[e.win].name} vincono il round`, why, win ? 'good' : 'bad', 3);
        const p = S.players[me], foes = S.players.filter((q) => q.team !== p.team).length;
        if ((p.roundKills || 0) >= foes && foes >= 2) this.ace = true;
        try { win ? this.snd.event({ k: 'round' }, me, S) : null; } catch {}
        break;
      }
      case 'half': H.banner('Cambio campo', 'Le squadre si scambiano attacco e difesa', '', 2.6); break;
      case 'plant': H.banner('Ordigno piazzato!', `Sito ${e.site}`, 'warn', 2); break;
      case 'defuse': H.banner('Ordigno disinnescato!', '', 'good', 2); break;
      case 'over': H.banner('Fine partita', '', 'big', 2.4); break;
    }
  }
  // ───────── pause and end
  // portrait phone (orient.js): offline the match is paused behind the overlay, online only the input is blocked
  setOrientBlock(on) {
    this.orientBlock = on;
    if (this.over) return;
    if (on) {
      this.input?.clear();
      if (!this.online && !this.paused) { this.orientPaused = true; this.togglePause(true); }
    } else if (this.orientPaused) { this.orientPaused = false; if (this.paused) this.togglePause(false); }
    this.input?.touch?.show(!on && !this.paused && !this.over);
  }
  togglePause(on = !this.paused) {
    if (this.over || on === this.paused) return;
    this.paused = on;
    this.input.clear();
    this.hud.showBuy(false); this.hud.showBoard(false);
    if (on) this.input.unlock();
    this.input.touch?.show(!on && !this.orientBlock);
    this.o.onPause?.(on);
    this.last = performance.now();
  }
  // the end of the match: results for the screen (host: also to the guests)
  result(res, table) {
    const S = this.sim, me = this.me, row = table[me] || {};
    const r = { ...res, map: S.map.id, mapName: S.mapName, online: !!this.online, me, table, names: this.online?.names || table.map((t) => t.name), daily: this.o.daily || null };
    r.kills = row.kills || 0; r.deaths = row.deaths || 0; r.assists = row.assists || 0; r.heads = row.heads || 0; r.shots = row.shots || 0; r.hits = row.hits || 0; r.plants = row.plants || 0; r.defuses = row.defuses || 0; r.team = row.team;
    if (res.winnerTeam != null) r.won = res.winnerTeam === row.team; else if (res.winnerP != null) r.won = res.winnerP === me;
    r.rank = res.order ? res.order.indexOf(me) + 1 : 0;
    r.ace = !!this.ace; r.firstKill = !!this.firstKill;
    return r;
  }
  table() { return this.sim.players.map((q) => ({ name: q.name, team: q.team, bot: q.bot, kills: q.kills, deaths: q.deaths, assists: q.assists, heads: q.heads, shots: q.shots, hits: q.hits, plants: q.plants, defuses: q.defuses, pts: Math.floor(q.pts || 0), zk: q.zk || 0, revives: q.revives || 0 })); }
  end() {
    if (this.over) return;
    this.over = true; this.paused = false;
    const res = this.sim.result, table = this.table();
    this.net?.end?.({ res, table });
    this.finish(this.result(res, table));
  }
  remoteEnd(d) {
    if (this.over || !d?.res) return;
    this.over = true; this.paused = false;
    this.finish(this.result(d.res, d.table || this.table()));
  }
  finish(r) {
    rideStop(this);
    this.root.classList.remove('dz-root');
    this.input.unlock(); this.input.touch?.show(false);
    this.hud.showBuy(false); this.hud.showBoard(false);
    this.snd.event({ k: r.won ? 'round' : 'none' }, this.me, this.sim);
    setTimeout(() => this.o.onEnd?.(r), this.o.endDelay ?? 600);
  }
  destroy() {
    unbindOrient(this); cancelAnimationFrame(this.raf); clearInterval(this.bgT); clearInterval(this.pingT); rideStop(this);
    this.ro?.disconnect(); document.removeEventListener('visibilitychange', this.onVis);
    try { this.net?.dispose(); } catch {}
    try { this.input?.destroy(); } catch {}
    try { this.hud?.destroy(); } catch {}
    try { this.dhud?.destroy(); } catch {}
    try { this.view?.dispose(); } catch {}
    this.root.classList.remove('dz-root', 'as-live');
  }
}
export { skinOf };
