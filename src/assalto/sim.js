// Assalto Baso — the simulation. Pure JS, deterministic for a seed and an input sequence (fixed 60 Hz
// step), no DOM, no three.js. The view only reads it; bots produce the same input records as humans.
//   const S = new AssaltoSim({ seed, mode, map, players: [{ name, team, bot, primary, skin }], diff, target, daily, ... })
//   S.step(dt, inputs)      inputs[i] = input record of player i (bots: ignored, the sim drives them)
//   S.ev                    events of the last step(s) (the game drains it): shot, hit, kill, nade, boom, ...
//   S.snapshot() / S.applySnapshot(s)   compact state for the online guests (src/assalto/online.js)
// Input record: { mx, mz, yaw, pitch, fire, ads, jump, crouch, sprint, walk, reload, use, nade, slot, next, buy, x }
//   x: extra action bits for mode packages (melee/core.js: 1 heavy, 2 dodge, 4 lock-on, 8 spare), held state
//   mx/mz in -1..1 (strafe right / forward), yaw/pitch absolute radians (yaw 0 looks to -z, + turns left),
//   jump/reload/nade/next are presses (edges are taken here), slot = 0..4 to select (-1 none), buy = shop id.
// Players are vertical boxes (half-width R) against the map's boxes: axis-separated moves, step-up,
// gravity, crouch. Hitscan weapons with spread, recoil patterns, falloff, headshots, armour; grenades with
// bouncing arcs; smoke clouds that block sight; a short position history for lag-compensated shots.
import { TICK, WEAPONS, GRENADES, ARMOUR, rng, hashStr, TEAMS, BOT_NAMES, DIFFS } from './meta.js';
import { getMap } from './maps.js';
import { World } from './world.js';
import { modeDef } from './modes/index.js';
import { Bot } from './bots.js';
import { navFor } from './nav.js';
import { DroneSys } from './drones/system.js';

export const DT = TICK;
export const R = 0.32, H_STAND = 1.8, H_CROUCH = 1.2, EYE_STAND = 1.62, EYE_CROUCH = 1.05, STEP = 0.55, GRAV = 20, JUMP_V = 6.9;
export const RUN = 5.0, SPRINT = 1.32, HIST = 40;
const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const blankInput = () => ({ mx: 0, mz: 0, yaw: 0, pitch: 0, fire: false, ads: false, jump: false, crouch: false, sprint: false, walk: false, reload: false, use: false, nade: false, slot: -1, next: 0, buy: '', my: 0, gad: false, gnext: false, x: 0 });
export const dirOf = (yaw, pitch, out = {}) => { const c = Math.cos(pitch); out.x = -Math.sin(yaw) * c; out.y = Math.sin(pitch); out.z = -Math.cos(yaw) * c; return out; };
export const wrapA = (a) => { a = (a + Math.PI) % TAU; if (a < 0) a += TAU; return a - Math.PI; };
export const gun = (id, extra = {}) => (id && WEAPONS[id] ? { id, mag: WEAPONS[id].mag, res: WEAPONS[id].reserve, r: 0, ...extra } : null);

export class AssaltoSim {
  constructor(o = {}) {
    this.o = o;
    this.seed = (o.seed ?? 1) >>> 0;
    this.rng = rng(this.seed);
    this.mode = o.mode || 'squadre';
    this.map = o.mapData || getMap(o.map || 'porto');   // a map id, or map data (tests, generated maps)
    this.world = new World(this.map);
    this.tick = 0; this.t = 0; this.ev = []; this.state = 'warm'; this.stateT = 0;
    this.daily = o.daily || null; this.twist = o.daily?.twist?.id || o.twist || null;
    this.grav = this.twist === 'luna' ? GRAV * 0.42 : GRAV;
    this.diff = DIFFS[o.diff] ? o.diff : 'veterano';
    this.ffa = this.mode === 'tutti' || this.mode === 'sfida' || this.mode === 'allenamento';
    this.nades = []; this.smokes = []; this.hittables = []; this.nid = 1;
    this.score = [0, 0]; this.feed = [];
    this.players = (o.players || [{ name: 'Tu' }]).map((q, i) => this.makePlayer(q, i));
    this.def = modeDef(this.mode); this.rules = this.def.rules;
    if (o.gadgets || this.def.drones) this.drones = new DroneSys(this);   // drones.js: gadgets, UAV, the drone modes
    this.botGoal = this.def.bots?.goal || this.rules.botGoal || null;
    this.botEnemies = this.def.bots?.enemies || this.rules.botEnemies || null;
    if (this.def.setup) this.def.setup(this); else this.rules.init(this);
    this.nav = null;
    if (this.players.some((p) => p.bot) || this.rules.needNav) this.nav = this.rules.nav ? this.rules.nav(this) : navFor(this.map, this.world);   // rules.nav: a mode's own (terrain maps)
    for (const p of this.players) if (p.bot) p.brain = new Bot(this, p);
    this.dir = { x: 0, y: 0, z: 0 };
    this.tmp = blankInput();
  }
  makePlayer(q, i) {
    const team = this.ffa ? i : (q.team ?? (i % 2));
    return {
      i, name: q.name || (q.bot ? BOT_NAMES[team & 1][i % 8] : `Giocatore ${i + 1}`), team, bot: !!q.bot, human: !q.bot, skin: q.skin || 'base', skins: q.skins || {},
      x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, cr: 0, h: H_STAND, ground: true, alive: false, hp: 100, armour: 0, maxHp: 100,
      guns: [null, gun('vespa'), null], cur: 1, frags: 0, smokes: 0, nadeKind: 'frag',
      fireCd: 0, reloadT: 0, switchT: 0, recP: 0, recY: 0, shotN: 0, idleT: 1, bloom: 0, ads: false, sprint: false, firing: false, meleeT: 0,
      respawnT: 0, inv: 0, kills: 0, deaths: 0, assists: 0, score: 0, heads: 0, shots: 0, hits: 0, credits: 0, streak: 0, plants: 0, defuses: 0,
      hist: new Float32Array(HIST * 4), lag: 0, prev: 0, useT: 0, dmgBy: {}, lastHitT: -9, bomb: false, primary: q.primary || 'grifone',
      want: q.primary || 'grifone', stepT: 0, spotted: 0, downT: 0, down: false, perks: [], pts: 0, zk: 0, seat: q.seat ?? -1, pilot: 0,
    };
  }
  // ───────── spawning
  spawnAt(p, x, y, z, yaw) {
    p.x = x; p.z = z; p.y = y ?? this.world.boxTop(x, z, 50, R, 1); p.yaw = yaw ?? 0; p.pitch = 0;
    p.vx = p.vy = p.vz = 0; p.alive = true; p.hp = p.maxHp; p.cr = 0; p.h = H_STAND; p.ground = true; p.down = false;
    p.recP = p.recY = 0; p.reloadT = 0; p.switchT = 0.3; p.fireCd = 0; p.inv = this.rules.spawnProtect ?? 1.2; p.dmgBy = {};
    for (let k = 0; k < HIST; k++) this.record(p, k);
    this.ev.push({ k: 'spawn', p: p.i, x: p.x, y: p.y, z: p.z, yaw: p.yaw });
    this.drones?.onSpawn(p);
    p.brain?.reset();
  }
  // a spawn point far from enemies (squad spawns in team modes, the ffa list otherwise)
  pickSpawn(p, list) {
    let best = null, bs = -1e9;
    for (const s of list) {
      let dmin = 1e9;
      for (const q of this.players) if (q !== p && q.alive && (this.ffa || q.team !== p.team)) dmin = Math.min(dmin, Math.hypot(q.x - s[0], q.z - s[1]));
      for (const q of this.players) if (q !== p && q.alive && Math.hypot(q.x - s[0], q.z - s[1]) < 1.2) dmin -= 100;
      const sc = Math.min(dmin, 40) + this.rng() * 6;
      if (sc > bs) { bs = sc; best = s; }
    }
    return best || [this.map.W / 2, this.map.D / 2, 0];
  }
  loadout(p) {
    const d = this.daily;
    p.guns = [null, gun('vespa'), null]; p.frags = 1; p.smokes = 1; p.armour = this.mode === 'bomba' ? 0 : 0;
    let prim = p.want;
    if (d) prim = d.weapon;
    if (this.twist === 'vespa') prim = null;
    if (prim) p.guns[0] = gun(prim);
    p.cur = p.guns[0] ? 0 : 1;
    if (this.twist === 'nastro') { p.frags = 3; p.smokes = 1; }
  }
  record(p, k = this.tick % HIST) { const j = k * 4; p.hist[j] = p.x; p.hist[j + 1] = p.y; p.hist[j + 2] = p.z; p.hist[j + 3] = p.h; }
  // ───────── step
  step(dt, inputs = []) {
    // a fixed tick; callers accumulate
    this.tick++; this.t += DT;
    this.rules.tick(this, DT);
    const P = this.players;
    for (let i = 0; i < P.length; i++) {
      const p = P[i];
      let inp = inputs[i];
      if (p.bot || !inp) { inp = this.tmp; if (p.bot && p.brain) p.brain.think(inp); else Object.assign(inp, blankInput(), { yaw: p.yaw, pitch: p.pitch }); }
      this.drones?.input(p, inp);
      Object.assign(p.inp ||= blankInput(), inp);   // the last input, for entities a player drives (vehicles/base.js)
      this.stepPlayer(p, inp);
    }
    this.drones?.step(DT);
    this.stepNades();
    for (let k = this.smokes.length - 1; k >= 0; k--) { const s = this.smokes[k]; s.t += DT; s.r = Math.min(s.R, s.R * Math.min(1, s.t / 1.2)); if (s.t > s.life) this.smokes.splice(k, 1); }
    for (const p of P) { this.record(p); if (p.spotted > 0) p.spotted -= DT; }
    this.rules.post?.(this, DT);
  }
  frozen(p) { return this.rules.frozen?.(this, p) || !!p.pilot; }
  stepPlayer(p, inp) {
    if (!p.alive) {
      if (inp.buy && this.rules.canSwap) this.rules.buy(this, p, inp.buy);
      if (p.down) { this.rules.downTick?.(this, p, inp); return; }
      if (p.respawnT > 0) { p.respawnT -= DT; if (p.respawnT <= 0 && this.rules.respawn(this, p)) this.rules.spawn(this, p); }
      p.yaw = inp.yaw; p.pitch = inp.pitch;
      return;
    }
    const pressed = (bit, v) => { const was = p.prev & bit; if (v) p.prev |= bit; else p.prev &= ~bit; return v && !was; };
    const jumpP = pressed(1, inp.jump), reloadP = pressed(2, inp.reload), nadeP = pressed(4, inp.nade), fireP = pressed(8, inp.fire), useP = pressed(16, inp.use);
    if (inp.buy) this.rules.buy?.(this, p, inp.buy);
    p.yaw = wrapA(inp.yaw); p.pitch = clamp(inp.pitch, -1.45, 1.45);
    if (p.inv > 0) p.inv -= DT;
    const frozen = this.frozen(p);
    // a seated player (vehicles/base.js) does not walk: the vehicle carries it and filters its weapon's input
    if (p.ride && this.ents) inp = this.ents.ride(p, inp);
    else this.move(p, frozen ? 0 : inp.mx, frozen ? 0 : inp.mz, inp, jumpP && !frozen);
    // weapon select
    if (inp.slot >= 0 && inp.slot !== p.cur) this.select(p, inp.slot);
    if (inp.next) this.cycle(p, inp.next > 0 ? 1 : -1);
    this.rules.use?.(this, p, inp.use, useP);
    this.weapon(p, inp, fireP, reloadP, nadeP, frozen);
  }
  // ───────── movement
  move(p, mx, mz, inp, jump) {
    if (this.rules.locomotion?.(this, p, inp, jump)) return;   // a mode's own movement (flying, gliding...)
    // a mode may take over (dodge, grapple...) or adjust (double jump, wall-run) the movement: true = done
    if (this.rules.move?.(this, p, mx, mz, inp, jump)) return;
    const W = this.world, dt = DT;
    // crouch with headroom check
    const wantC = inp.crouch ? 1 : 0;
    if (wantC < p.cr) { const h = H_STAND; if (W.overlaps(p.x - R, p.y + 0.05, p.z - R, p.x + R, p.y + h, p.z + R, 1) >= 0) { /* stay crouched */ } else p.cr = Math.max(0, p.cr - dt * 7); }
    else if (wantC > p.cr) p.cr = Math.min(1, p.cr + dt * 7);
    p.h = H_STAND + (H_CROUCH - H_STAND) * p.cr;
    const w = WEAPONS[this.curId(p)] || WEAPONS.vespa;
    const sy = Math.sin(p.yaw), cy = Math.cos(p.yaw);
    let wx = mx * cy - mz * sy, wz = -mx * sy - mz * cy;
    let wl = Math.hypot(wx, wz); if (wl > 1) { wx /= wl; wz /= wl; wl = 1; }
    p.sprint = !!inp.sprint && mz > 0.5 && !p.ads && p.cr < 0.3 && p.reloadT <= 0 && !p.firing;
    let max = RUN * w.speed * (p.ads ? 0.62 : 1) * (1 - 0.52 * p.cr) * (inp.walk ? 0.55 : 1) * (p.sprint ? SPRINT : 1) * (this.rules.speedMul?.(this, p) ?? 1);
    if (p.ground) {
      // friction then acceleration (Quake-like)
      const sp = Math.hypot(p.vx, p.vz);
      if (sp > 0) { const drop = Math.max(sp, 1.5) * 9 * dt, ns = Math.max(0, sp - drop) / sp; p.vx *= ns; p.vz *= ns; }
      if (wl > 0) { const cur = (p.vx * wx + p.vz * wz) / wl, add = max * wl - cur; if (add > 0) { const acc = Math.min(add, 14 * max * dt); p.vx += acc * wx / wl; p.vz += acc * wz / wl; } }
      if (jump && p.cr < 0.6) { p.vy = JUMP_V * (this.twist === 'luna' ? 1.15 : 1); p.ground = false; this.ev.push({ k: 'jump', p: p.i }); }
    } else if (wl > 0) {
      const cur = (p.vx * wx + p.vz * wz) / wl, add = Math.min(max, 1.2) * wl - cur;
      if (add > 0) { const acc = Math.min(add, 10 * dt * max); p.vx += acc * wx / wl; p.vz += acc * wz / wl; }
    }
    this.rules.thrust?.(this, p, inp, dt);   // jetpacks (Alieni)
    p.vy -= this.grav * dt; if (p.vy < -24) p.vy = -24;
    const was = p.ground;
    this.slide(p, p.vx * dt, 0, was);
    this.slide(p, p.vz * dt, 2, was);
    // vertical
    let ny = p.y + p.vy * dt;
    if (p.vy > 0) {
      const hit = W.overlaps(p.x - R, p.y + 0.01, p.z - R, p.x + R, ny + p.h, p.z + R, 1);
      if (hit >= 0) { ny = Math.min(ny, W.y0[hit] - p.h - 0.001); if (ny < p.y) ny = p.y; p.vy = 0; }
      p.ground = false; p.y = ny;
    } else {
      const g = W.boxTop(p.x, p.z, p.y + 0.02, R - 0.02, 1);
      if (ny <= g || (was && g >= p.y - STEP * 0.8)) { if (!was && p.vy < -9) this.ev.push({ k: 'land', p: p.i, v: -p.vy }); this.rules.fall?.(this, p, -p.vy); p.y = g; p.vy = 0; p.ground = true; }
      else { p.y = ny; p.ground = false; }
    }
    if (p.y < -30 || (this.world.water > -50 && p.y < this.world.water - 1.2)) this.rules.outOfWorld?.(this, p) ?? this.kill(p, null, 'world');
    // footsteps
    const sp = Math.hypot(p.vx, p.vz);
    if (p.ground && sp > 2.5 && !inp.walk && p.cr < 0.5) { p.stepT -= sp * dt; if (p.stepT <= 0) { p.stepT = p.sprint ? 2.6 : 2.2; this.ev.push({ k: 'step', p: p.i, x: p.x, z: p.z }); } }
  }
  // move along one axis with box collision and step-up
  slide(p, d, ax, grounded) {
    if (!d) return;
    const W = this.world;
    const nx = ax === 0 ? p.x + d : p.x, nz = ax === 2 ? p.z + d : p.z;
    let hit = W.overlaps(nx - R, p.y + 0.01, nz - R, nx + R, p.y + p.h, nz + R, 1);
    if (hit < 0) { p.x = nx; p.z = nz; return; }
    // step up onto low boxes (stairs, kerbs) when grounded
    if (grounded || p.vy <= 0) {
      const top = W.y1[hit];
      if (top - p.y <= STEP && top > p.y && W.overlaps(nx - R, top + 0.01, nz - R, nx + R, top + p.h, nz + R, 1) < 0) {
        const g = W.boxTop(nx, nz, top + 0.01, R - 0.02, 1);
        p.x = nx; p.z = nz; p.y = Math.max(p.y, g); p.ground = true; if (p.vy < 0) p.vy = 0; return;
      }
    }
    // clamp against the blocking boxes (up to three in a corner)
    let x = nx, z = nz;
    for (let k = 0; k < 3 && hit >= 0; k++) {
      if (ax === 0) x = d > 0 ? Math.min(x, W.x0[hit] - R - 1e-4) : Math.max(x, W.x1[hit] + R + 1e-4);
      else z = d > 0 ? Math.min(z, W.z0[hit] - R - 1e-4) : Math.max(z, W.z1[hit] + R + 1e-4);
      hit = W.overlaps(x - R, p.y + 0.01, z - R, x + R, p.y + p.h, z + R, 1);
    }
    if (hit >= 0) return; // stuck: do not move this axis
    if ((ax === 0 && (d > 0 ? x < p.x : x > p.x)) || (ax === 2 && (d > 0 ? z < p.z : z > p.z))) return;
    p.x = x; p.z = z;
    if (ax === 0) p.vx = 0; else p.vz = 0;
  }
  eye(p) { return p.y + EYE_STAND - (EYE_STAND - EYE_CROUCH) * p.cr; }
  // ───────── weapons
  curId(p) { return p.cur <= 2 ? p.guns[p.cur]?.id || 'lama' : p.cur === 3 ? 'lama' : 'nade'; }
  curGun(p) { return p.cur <= 2 ? p.guns[p.cur] : null; }
  hasSlot(p, s) { return s <= 2 ? !!p.guns[s] : s === 3 ? true : p.frags + p.smokes > 0; }
  select(p, s) {
    if (s === 4 && p.cur === 4 && p.frags > 0 && p.smokes > 0) { p.nadeKind = p.nadeKind === 'frag' ? 'smoke' : 'frag'; this.ev.push({ k: 'switch', p: p.i }); return; }
    if (s < 0 || s > 4 || !this.hasSlot(p, s) || s === p.cur) return;
    if (s === 4) p.nadeKind = p.frags > 0 ? (p.nadeKind === 'smoke' && p.smokes > 0 ? 'smoke' : 'frag') : 'smoke';
    p.cur = s; p.reloadT = 0; p.switchT = s === 3 ? 0.2 : 0.4; p.recP *= 0.5; p.ads = false; p.shotN = 0;
    this.ev.push({ k: 'switch', p: p.i, s });
  }
  cycle(p, d) { for (let k = 1; k <= 5; k++) { const s = (p.cur + d * k + 25) % 5; if (this.hasSlot(p, s)) { this.select(p, s); return; } } }
  weapon(p, inp, fireP, reloadP, nadeP, frozen) {
    // a mode with its own weapons (melee/core.js) handles them: true = done
    if (this.rules.weapon?.(this, p, inp, fireP, reloadP, nadeP, frozen)) return;
    const dt = DT;
    if (p.fireCd > 0) p.fireCd -= dt;
    if (p.switchT > 0) p.switchT -= dt;
    if (p.meleeT > 0) p.meleeT -= dt;
    const g = this.curGun(p), id = this.curId(p), w = WEAPONS[id];
    p.ads = !!inp.ads && p.cur <= 2 && !!g && p.reloadT <= 0 && !p.sprint;
    // reload
    if (p.reloadT > 0) {
      p.reloadT -= dt;
      if (p.reloadT <= 0 && g) {
        const W0 = WEAPONS[g.id], cap = this.magOf(g), inf = this.twist === 'nastro' || this.rules.infAmmo;
        if (W0.reloadEach) { if (inf || g.res > 0) { g.mag++; if (!inf) g.res--; } if (g.mag < cap && (inf || g.res > 0) && !inp.fire) p.reloadT = W0.reload * this.reloadMul(p); }
        else { const need = cap - g.mag, take = inf ? need : Math.min(need, g.res); g.mag += take; if (!inf) g.res -= take; }
        this.ev.push({ k: 'reloaded', p: p.i });
      }
    }
    if (reloadP && g && p.reloadT <= 0 && g.mag < this.magOf(g) && (g.res > 0 || this.twist === 'nastro' || this.rules.infAmmo)) this.startReload(p, g);
    // grenades: quick throw (G) or the grenade slot
    if (nadeP && p.frags > 0 && p.switchT <= 0 && !frozen) this.throwNade(p, 'frag');
    p.firing = false;
    if (frozen || p.switchT > 0 || p.sprint) { this.recover(p, dt); return; }
    if (p.cur === 4) { if (fireP) this.throwNade(p, p.nadeKind); this.recover(p, dt); return; }
    if (!inp.fire || (!w.auto && !fireP) || p.fireCd > 0) { this.recover(p, dt); return; }
    if (w.melee) { this.melee(p); p.fireCd = 1 / w.rate; return; }
    if (!g) return;
    if (p.reloadT > 0) { if (WEAPONS[g.id].reloadEach && g.mag > 0) p.reloadT = 0; else return; }
    if (g.mag <= 0) { if (fireP) this.ev.push({ k: 'empty', p: p.i }); if (g.res > 0 || this.twist === 'nastro' || this.rules.infAmmo) this.startReload(p, g); return; }
    this.fire(p, g, w);
  }
  magOf(g) { return WEAPONS[g.id].mag + (g.r >= 2 ? Math.round(WEAPONS[g.id].mag * 0.25) : 0); }
  reloadMul(p) { return p.perks.includes('lampo') ? 0.55 : 1; }
  startReload(p, g) { p.reloadT = WEAPONS[g.id].reload * this.reloadMul(p); p.ads = false; p.shotN = 0; this.ev.push({ k: 'reload', p: p.i, w: g.id }); }
  recover(p, dt) {
    p.idleT += dt;
    const w = WEAPONS[this.curId(p)] || WEAPONS.vespa;
    if (p.idleT > 0.06 + (w.rate ? 1 / w.rate : 0)) { const k = Math.exp(-w.rec.back * dt); p.recP *= k; p.recY *= k; if (p.idleT > 0.35) p.shotN = 0; p.bloom *= Math.exp(-6 * dt); }
  }
  spreadOf(p, w = WEAPONS[this.curId(p)]) {
    if (!w || w.melee) return 0;
    const sp = Math.hypot(p.vx, p.vz);
    let s = w.spread[p.ads ? 1 : 0] + w.move * Math.min(1, sp / RUN) + (p.ground ? 0 : w.jumpSp) + p.bloom;
    s *= 1 - 0.3 * p.cr;
    return s;
  }
  fire(p, g, w) {
    const rate = w.rate * (p.perks.includes('doppio') ? 1.33 : 1);
    p.fireCd += 1 / rate; if (p.fireCd < 0) p.fireCd = 1 / rate * 0.5;
    if (this.twist !== 'nastro') g.mag--;
    p.firing = true; p.idleT = 0; p.shots++; p.spotted = 1.5;
    const sp = this.spreadOf(p, w);
    // recoil pattern: up first, then a sideways wander that depends on the shot index
    const n = p.shotN++;
    const yawK = n < 3 ? 0.15 : Math.sin(n * 0.55 + (g.id === 'zanzara' ? 1.7 : 0)) * 1.2;
    p.recP = Math.min(w.rec.max, p.recP + w.rec.p * (0.85 + this.rng() * 0.3) * (p.cr > 0.5 ? 0.8 : 1));
    p.recY += w.rec.y * yawK;
    if (w.auto) p.bloom = Math.min(0.04, p.bloom + w.spread[0] * 0.08);
    if (w.launch) { w.launch(this, p, g, w); this.rules.onFire?.(this, p); return; }   // projectiles and gear (vehicles/weapons.js)
    const ey = this.eye(p), d = this.dir;
    const yaw = p.yaw + p.recY, pitch = p.pitch + p.recP * 0.85;
    const mult = (1 + (g.r || 0) * 0.08) * (p.perks.includes('doppio') ? 1.25 : 1);
    for (let k = 0; k < w.pellets; k++) {
      const a = this.rng() * TAU, r = sp * Math.sqrt(this.rng());
      dirOf(yaw + Math.cos(a) * r, pitch + Math.sin(a) * r, d);
      this.hitscan(p, p.x, ey, p.z, d.x, d.y, d.z, w, mult, k === 0);
    }
    this.rules.onFire?.(this, p);
  }
  melee(p) {
    const ey = this.eye(p), d = this.dir;
    this.ev.push({ k: 'knife', p: p.i });
    for (const off of [0, 0.25, -0.25]) {
      dirOf(p.yaw + off, p.pitch, d);
      if (this.hitscan(p, p.x, ey, p.z, d.x, d.y, d.z, WEAPONS.lama, 1, false, true)) break;
    }
  }
  // a ray from the shooter: walls, players (rewound by the shooter's lag), and the mode's targets
  hitscan(p, ox, oy, oz, dx, dy, dz, w, mult = 1, tracer = true, melee = false) {
    const W = this.world, range = w.range;
    let tw = W.raycast(ox, oy, oz, dx, dy, dz, range, 3, true);
    const wn = W.hit.i >= 0 || W.hit.terrain ? [W.hit.nx, W.hit.ny, W.hit.nz] : null;
    let best = tw, bestP = null, head = false, bestH = null, bestId = -1, bestHead = false;
    const back = Math.min(HIST - 2, p.lag | 0);
    for (const q of this.players) {
      if (q === p || !q.alive || q.ride?.hidden || (!this.ffa && q.team === p.team && !this.rules.friendly)) continue;
      let qx = q.x, qy = q.y, qz = q.z, qh = q.h;
      if (back > 0) { const j = ((this.tick - back) % HIST + HIST) % HIST * 4; qx = q.hist[j]; qy = q.hist[j + 1]; qz = q.hist[j + 2]; qh = q.hist[j + 3]; }
      const hb = 0.17, hy = qy + qh - 0.2;
      let t = rayBox(ox, oy, oz, dx, dy, dz, qx - hb, hy - hb, qz - hb, qx + hb, hy + hb, qz + hb, best);
      if (t < best) { best = t; bestP = q; head = true; continue; }
      t = rayBox(ox, oy, oz, dx, dy, dz, qx - 0.3, qy, qz - 0.3, qx + 0.3, hy - hb, qz + 0.3, best);
      if (t < best) { best = t; bestP = q; head = false; }
    }
    for (const H of this.hittables) {
      const r = H.ray(ox, oy, oz, dx, dy, dz, best, p);
      if (r && r.t < best) { best = r.t; bestP = null; bestH = H; bestId = r.id; bestHead = r.head; }
    }
    const ex = ox + dx * Math.min(best, range), ey = oy + dy * Math.min(best, range), ez = oz + dz * Math.min(best, range);
    if (!melee && tracer) this.ev.push({ k: 'shot', p: p.i, w: w.id, x: ox, y: oy, z: oz, ex, ey, ez });
    const fall = (dist) => { const [a, b, m] = w.fall; return dist <= a ? 1 : dist >= b ? m : 1 + (m - 1) * (dist - a) / (b - a); };
    if (bestP) {
      let dmg = w.dmg * fall(best) * mult * (head ? w.head : 1);
      if (melee) { const back2 = Math.cos(wrapA(bestP.yaw - p.yaw)) > 0.5; if (back2) dmg = 130; }
      if (this.twist === 'testa' && !head && !melee) dmg = 0;
      p.hits++; if (head) p.heads++;
      this.damage(bestP, dmg, p, w.id, head, ex, ey, ez, dx, dz);
      return true;
    }
    if (bestH) { p.hits++; if (bestHead) p.heads++; bestH.damage(bestId, w.dmg * fall(best) * mult * (bestHead ? Math.min(w.head, 2.5) : 1), p, w.id, bestHead, ex, ey, ez, dx, dz, melee); return true; }
    if (best < range && !melee && wn) this.ev.push({ k: 'impact', p: p.i, x: ex, y: ey, z: ez, nx: wn[0], ny: wn[1], nz: wn[2] });
    if (melee && best < range) this.ev.push({ k: 'clang', p: p.i, x: ex, y: ey, z: ez });
    return false;
  }
  damage(v, dmg, k, w, head = false, x = v.x, y = v.y + 1, z = v.z, dx = 0, dz = 0) {
    if (!v.alive || dmg <= 0 || this.mirror) return;
    if (v.inv > 0 && w !== 'world' && w !== 'zona') return;
    dmg = this.rules.scaleDamage?.(this, v, k, dmg, w) ?? dmg;
    if (dmg <= 0) return;
    let hpD = dmg;
    if (v.armour > 0 && WEAPONS[w]) { hpD = dmg * WEAPONS[w].ap; v.armour = Math.max(0, v.armour - (dmg - hpD) * 0.6); }
    else if (v.armour > 0 && (w === 'frag')) { hpD = dmg * 0.7; v.armour = Math.max(0, v.armour - dmg * 0.2); }
    v.hp -= hpD;
    if (k && k !== v) { v.dmgBy[k.i] = (v.dmgBy[k.i] || 0) + hpD; v.lastBy = k.i; k.spotted = Math.max(k.spotted, 2); }
    v.lastHitT = this.t;
    this.ev.push({ k: 'hit', p: k ? k.i : -1, v: v.i, dmg: Math.round(hpD), head, x, y, z, dx, dz, kill: v.hp <= 0 });
    v.brain?.hurt(k);
    if (v.hp <= 0) this.kill(v, k, w, head);
  }
  kill(v, k, w, head = false) {
    if (!v.alive || this.mirror) return;
    if (this.rules.down?.(this, v, k, w)) return;
    v.alive = false; v.hp = 0; v.deaths++; v.vx = v.vz = 0; v.reloadT = 0; v.ads = false;
    v.respawnT = this.rules.respawnDelay ?? 3;
    const self = !k || k === v;
    if (!self) { k.kills++; k.score += 1; }
    // assists: someone else did 40+ damage
    for (const j in v.dmgBy) { const q = this.players[j]; if (q && q !== k && v.dmgBy[j] >= 40 && (this.ffa || q.team !== v.team)) q.assists++; }
    this.ev.push({ k: 'kill', p: self ? -1 : k.i, v: v.i, w, head, x: v.x, y: v.y, z: v.z });
    this.feed.push({ t: this.t, p: self ? -1 : k.i, v: v.i, w, head }); if (this.feed.length > 8) this.feed.shift();
    this.rules.onKill(this, v, self ? null : k, w, head);
    this.drones?.onKill(v, self ? null : k);
    if (v.bomb) this.rules.dropBomb?.(this, v);
  }
  // ───────── grenades and smoke
  throwNade(p, kind) {
    if (kind === 'frag' ? p.frags <= 0 : p.smokes <= 0) return;
    if (!(this.twist === 'nastro' && kind === 'frag')) { if (kind === 'frag') p.frags--; else p.smokes--; }
    const d = dirOf(p.yaw, p.pitch + 0.12, {}), ey = this.eye(p) - 0.1, sp = 15;
    this.nades.push({ id: this.nid++, kind, owner: p.i, team: p.team, x: p.x + d.x * 0.4, y: ey, z: p.z + d.z * 0.4, vx: d.x * sp + p.vx * 0.6, vy: d.y * sp + 1.2, vz: d.z * sp + p.vz * 0.6, t: 0, rest: false });
    p.fireCd = 0.6; p.switchT = Math.max(p.switchT, 0.25);
    this.ev.push({ k: 'throw', p: p.i, kind });
    if (p.cur === 4 && p.frags + p.smokes === 0) this.select(p, p.guns[0] ? 0 : 1);
    else if (p.cur === 4 && (kind === 'frag' ? p.frags : p.smokes) === 0) p.nadeKind = kind === 'frag' ? 'smoke' : 'frag';
  }
  stepNades() {
    const W = this.world;
    for (let k = this.nades.length - 1; k >= 0; k--) {
      const n = this.nades[k], G = GRENADES[n.kind];
      n.t += DT;
      if (!n.rest) {
        n.vy -= this.grav * DT;
        // per axis: reflect on boxes
        for (const ax of [0, 1, 2]) {
          const v = ax === 0 ? n.vx : ax === 1 ? n.vy : n.vz; if (!v) continue;
          const nx = n.x + (ax === 0 ? v * DT : 0), ny = n.y + (ax === 1 ? v * DT : 0), nz = n.z + (ax === 2 ? v * DT : 0), r = 0.08;
          const hit = W.overlaps(nx - r, ny - r, nz - r, nx + r, ny + r, nz + r, 1);
          const gy = W.ground(nx, nz);
          if (hit >= 0 || (ax === 1 && ny - r < gy)) {
            if (ax === 0) { n.vx = -n.vx * 0.45; n.vz *= 0.8; } else if (ax === 2) { n.vz = -n.vz * 0.45; n.vx *= 0.8; }
            else { if (n.vy < 0 && hit < 0) n.y = gy + r; n.vy = -n.vy * 0.35; n.vx *= 0.7; n.vz *= 0.7; if (Math.abs(n.vy) < 1.2 && Math.hypot(n.vx, n.vz) < 0.6) n.rest = true; }
            if (Math.abs(v) > 3) this.ev.push({ k: 'bounce', x: n.x, y: n.y, z: n.z });
          } else { n.x = nx; n.y = ny; n.z = nz; }
        }
        if (n.y < -20) { this.nades.splice(k, 1); continue; }
      }
      if (n.t >= G.fuse) {
        this.nades.splice(k, 1);
        if (n.kind === 'frag') { if (!this.rules.fragBoom?.(this, n, this.players[n.owner])) this.explode(n.x, n.y + 0.1, n.z, G.dmg, G.radius, this.players[n.owner], 'frag'); }   // a mode can turn the frag into something else (Alieni: gravity well)
        else { this.smokes.push({ id: n.id, x: n.x, y: n.y + 1.2, z: n.z, t: 0, r: 0, R: G.radius, life: G.life }); this.ev.push({ k: 'smoke', x: n.x, y: n.y, z: n.z, id: n.id }); }
      }
    }
  }
  explode(x, y, z, dmg, radius, owner, w = 'frag', push = 0) {
    this.ev.push({ k: 'boom', x, y, z, r: radius, w });
    for (const q of this.players) {
      if (!q.alive || q.ride?.hidden) continue;
      const cy = q.y + q.h * 0.5, d = Math.hypot(q.x - x, cy - y, q.z - z);
      if (d > radius) continue;
      if (!this.world.clear(x, y + 0.2, z, q.x, cy, q.z, 1)) continue;
      const f = 1 - d / radius, dd = dmg * f * f * (q === owner ? 0.5 : 1);
      if (owner && q !== owner && !this.ffa && q.team === owner.team && !this.rules.friendly) continue;
      if (push) { const l = Math.max(0.3, Math.hypot(q.x - x, q.z - z)); q.vx += (q.x - x) / l * push * f; q.vz += (q.z - z) / l * push * f; q.vy = Math.max(q.vy, push * 0.4 * f); q.ground = false; }
      this.damage(q, dd, owner, w, false, q.x, cy, q.z);
    }
    for (const H of this.hittables) H.blast?.(x, y, z, dmg, radius, owner, w);
  }
  // smoke between two points (segment against spheres)
  smoked(ax, ay, az, bx, by, bz) {
    for (const s of this.smokes) {
      if (s.r < 0.8) continue;
      const dx = bx - ax, dy = by - ay, dz = bz - az, L2 = dx * dx + dy * dy + dz * dz;
      let t = ((s.x - ax) * dx + (s.y - ay) * dy + (s.z - az) * dz) / (L2 || 1); t = clamp(t, 0, 1);
      const px = ax + dx * t - s.x, py = ay + dy * t - s.y, pz = az + dz * t - s.z;
      if (px * px + py * py * 0.6 + pz * pz < s.r * s.r * 0.8) return true;
    }
    return false;
  }
  // can p see q (eye to head or chest, walls and smoke)
  sees(p, q) {
    const ey = this.eye(p);
    for (const hy of [q.y + q.h - 0.2, q.y + q.h * 0.55]) if (this.world.clear(p.x, ey, p.z, q.x, hy, q.z, 3) && !this.smoked(p.x, ey, p.z, q.x, hy, q.z)) return true;
    return false;
  }
  // ───────── network state (host → guests). Compact and generic: the player fields in PF, the guns, the mode's
  // globals in GF (when present), grenades and smoke; a mode adds its own with def.net = { snap(S), apply(S, d) }.
  snapshot() {
    const r3 = (v) => Math.round(v * 1000) / 1000;
    const P = this.players.map((p) => {
      const a = PF.map((k) => r3(p[k] || 0));
      const f = (p.alive ? 1 : 0) | (p.down ? 2 : 0) | (p.bomb ? 4 : 0) | (p.ground ? 8 : 0) | (p.ads ? 16 : 0) | (p.sprint ? 32 : 0) | (p.firing ? 64 : 0) | (p.nadeKind === 'smoke' ? 128 : 0) | (p.bot ? 256 : 0);
      return [a, f, p.guns.map((g) => (g ? [g.id, g.mag, g.res, g.r || 0] : 0)), p.perks.length ? p.perks : 0];
    });
    const G = {};
    for (const k of GF) if (this[k] !== undefined) G[k] = typeof this[k] === 'number' ? r3(this[k]) : this[k];
    return {
      n: this.tick, t: r3(this.t), st: this.state, sT: r3(this.stateT), sc: this.score, P, G,
      N: this.nades.map((n) => [n.id, n.kind === 'frag' ? 0 : 1, r3(n.x), r3(n.y), r3(n.z)]),
      K: this.smokes.map((s) => [s.id, r3(s.x), r3(s.y), r3(s.z), r3(s.t), r3(s.r), s.R, s.life]),
      M: this.def.net?.snap?.(this) ?? null,
      D: this.drones ? this.drones.pack() : 0,
    };
  }
  // keep: player index whose weapon / aim state stays local (the guest's own predicted player)
  applySnapshot(s, keep = -1) {
    if (!s || !Array.isArray(s.P)) return;
    this.tick = s.n; this.t = s.t; this.state = s.st; this.stateT = s.sT; this.score = s.sc;
    s.P.forEach((row, i) => {
      const p = this.players[i]; if (!p || !Array.isArray(row)) return;
      const [a, f, guns, perks] = row;
      const mine = i === keep;
      PF.forEach((k, j) => { if (!(mine && PKEEP.has(k))) p[k] = a[j]; });
      p.alive = !!(f & 1); p.down = !!(f & 2); p.bomb = !!(f & 4); p.ground = !!(f & 8); p.sprint = !!(f & 32);
      if (!mine) { p.ads = !!(f & 16); p.firing = !!(f & 64); p.nadeKind = f & 128 ? 'smoke' : 'frag'; }
      p.bot = !!(f & 256); p.human = !p.bot;
      p.h = H_STAND + (H_CROUCH - H_STAND) * p.cr;
      p.perks = perks || [];
      for (let k = 0; k < 3; k++) {
        const g = guns[k];
        if (!g) { p.guns[k] = null; continue; }
        const cur = p.guns[k];
        if (mine && cur && cur.id === g[0]) { cur.res = g[2]; cur.r = g[3]; if (Math.abs(cur.mag - g[1]) > 2 && p.reloadT <= 0 && !p.firing) cur.mag = g[1]; }
        else p.guns[k] = { id: g[0], mag: g[1], res: g[2], r: g[3] };
      }
      if (mine && !this.hasSlot(p, p.cur)) p.cur = p.guns[0] ? 0 : 1;
    });
    for (const k in s.G) this[k] = s.G[k];
    const old = new Map(this.nades.map((n) => [n.id, n]));
    this.nades = s.N.map(([id, kind, x, y, z]) => { const n = old.get(id) || { id, owner: -1, t: 0, rest: false, vx: 0, vy: 0, vz: 0 }; Object.assign(n, { kind: kind ? 'smoke' : 'frag', x, y, z }); return n; });
    this.smokes = s.K.map(([id, x, y, z, t, r, R, life]) => ({ id, x, y, z, t, r, R, life }));
    if (s.M != null) this.def.net?.apply?.(this, s.M);
    if (s.D && this.drones) this.drones.unpack(s.D);
  }
  // ───────── helpers
  enemies(p) { return this.players.filter((q) => q !== p && q.alive && (this.ffa || q.team !== p.team)); }
  teamAlive(t) { return this.players.filter((q) => q.team === t && q.alive).length; }
  hash() {
    let h = hashStr(`${this.tick}|${this.state}|${this.score.join(',')}`);
    for (const p of this.players) h = hashStr(`${h}|${p.x.toFixed(4)},${p.y.toFixed(4)},${p.z.toFixed(4)},${p.yaw.toFixed(4)},${p.hp.toFixed(2)},${p.kills},${p.deaths}`);
    return h;
  }
  get result() { return this.rules.result(this); }
}

// ray against an AABB (returns distance or Infinity)
// player fields carried by snapshots; PKEEP: the guest's own weapon / aim state, predicted locally
const PF = ['x', 'y', 'z', 'vx', 'vy', 'vz', 'yaw', 'pitch', 'cr', 'hp', 'armour', 'maxHp', 'kills', 'deaths', 'assists', 'score', 'credits', 'pts', 'respawnT', 'inv', 'useT', 'reloadT', 'switchT', 'recP', 'recY', 'frags', 'smokes', 'cur', 'downT', 'heads', 'shots', 'hits', 'plants', 'defuses', 'spotted', 'zk', 'pilot'];
const PKEEP = new Set(['yaw', 'pitch', 'reloadT', 'switchT', 'recP', 'recY', 'cur']);
const GF = ['round', 'roundT', 'atk', 'liveAt', 'bomb', 'lossStreak', 'target', 'timeLimit', 'half'];
export function rayBox(ox, oy, oz, dx, dy, dz, x0, y0, z0, x1, y1, z1, max = Infinity) {
  let tmin = 0, tmax = max;
  for (let ax = 0; ax < 3; ax++) {
    const o = ax === 0 ? ox : ax === 1 ? oy : oz, d = ax === 0 ? dx : ax === 1 ? dy : dz, lo = ax === 0 ? x0 : ax === 1 ? y0 : z0, hi = ax === 0 ? x1 : ax === 1 ? y1 : z1;
    if (Math.abs(d) < 1e-9) { if (o < lo || o > hi) return Infinity; continue; }
    let t1 = (lo - o) / d, t2 = (hi - o) / d; if (t1 > t2) { const q = t1; t1 = t2; t2 = q; }
    if (t1 > tmin) tmin = t1; if (t2 < tmax) tmax = t2; if (tmin > tmax) return Infinity;
  }
  return tmin;
}
export { TEAMS };
