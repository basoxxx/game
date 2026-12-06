// Cometa — the deterministic simulation (pure JS: no DOM, no three.js, no Math.random). Fixed tick of
// 1/60 s per step(dt, inputs). Everything random comes from this.rng (seeded; its state is in snapshots).
//   new CometaSim({ seed, mode, mission, players: [{ hull, paint, bot }], diff, skirmish: { kind, ships }, daily })
//   step(DT, inputs)  inputs[i] = { sx, sy, roll, thr, boost, fire, miss, dodge, next, assist, auto }
//     sx / sy: yaw / pitch -1..1 (virtual joystick), roll -1..1, thr -1..1, dodge -1 | 0 | 1 (barrel roll),
//     miss held = lock on the target, released when locked = launch, assist 0..1 = aim help (pad / touch),
//     auto = fire by itself when the target sits in the reticle (touch).
//   state: 'intro' | 'play' | 'won' | 'lost'   ev[]: events for the view, HUD and sound (drained by the game)
//   snapshot() / applySnapshot(s): full state for online play and tests; hash(): a quick fingerprint
// Ships 0..players-1 are the human seats; the rest of the pool holds wingmen, pirates and skirmish bots.
// Bullets are structure-of-arrays with swap-remove, ships / missiles / capitals are preallocated objects.
import { Rng, HULLS, FOES, SUBS, CAPS, MISSIONS, DIFFS, SKIES, survivalWave, SKIRMISH, HULL_IDS } from './meta.js';
import { pilot } from './ai.js';

export const DT = 1 / 60;
export const MAXS = 40, MAXB = 1400, MAXM = 48, MAXC = 8;
export const BOUND = 1500;
export const BOLT = 340, FOE_BOLT = 250, FLAK = 210; // bolt speeds (m/s)
export const ROLL_T = 0.65, LOCK_T = 0.9;
const CELL = 120;
const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const EMPTY = [];
const SF = ['alive', 'team', 'kind', 'player', 'x', 'y', 'z', 'vx', 'vy', 'vz', 'fx', 'fy', 'fz', 'ux', 'uy', 'uz', 'spd', 'hp', 'maxHp', 'sh', 'maxSh', 'shT', 'boostE', 'boosting', 'boostT', 'heat', 'overT', 'fireT', 'gun', 'rollT', 'rollDir', 'rollCd', 'iT', 'lockT', 'lockId', 'tgt', 'tgtT', 'miss', 'maxMiss', 'missT', 'yr', 'pr', 'kx', 'ky', 'kz', 'bumpT', 'respT', 'lives', 'kills', 'deaths', 'score', 'hitT', 'wave', 'prevMiss', 'prevNext', 'prevDodge', 'outT', 'aiT', 'aiE', 'aiB', 'aiS', 'role', 'lastBy', 'torpT', 'thr', 'id', 'warnT'];

// ---------- small vector helpers on plain numbers (no allocation)
const T = [0, 0, 0];
function norm3(o) { const l = Math.hypot(o[0], o[1], o[2]) || 1; o[0] /= l; o[1] /= l; o[2] /= l; return o; }
// closest approach of segment p0 + d*t (t in 0..1) to point c; returns squared distance
function segD2(px, py, pz, dx, dy, dz, cx, cy, cz) {
  const wx = cx - px, wy = cy - py, wz = cz - pz, dd = dx * dx + dy * dy + dz * dz;
  let t = dd > 0 ? (wx * dx + wy * dy + wz * dz) / dd : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
  const ex = wx - dx * t, ey = wy - dy * t, ez = wz - dz * t;
  return ex * ex + ey * ey + ez * ez;
}

function newShip(i) { const s = { i }; for (const k of SF) s[k] = 0; s.alive = false; s.tgt = -1; s.lockId = -1; s.player = -1; s.lastBy = -1; s.kind = 'caccia'; s.st = FOES.caccia; return s; }
function newCap() { return { on: false, kind: 'cargo', team: 0, x: 0, y: 0, z: 0, h: 0, spd: 0, hp: 0, maxHp: 0, subs: [], hull: [], shieldsUp: false, R: 0, dead: false, deadT: 0, prog: 0, jumped: false, launchT: 0, hitT: 0, torpHit: 0, id: 0, ox: 0, oz: 0, orbit: 0 }; }
function newMissile() { return { on: false, kind: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, spd: 0, tgt: -1, own: -1, team: 0, life: 0, dmg: 0, dumb: 0 }; }

export class CometaSim {
  constructor(o = {}) {
    this.o = { seed: 1, mode: 'test', mission: null, players: [{}], diff: 'normale', skirmish: null, daily: null, ...o };
    const M = typeof this.o.mission === 'number' ? MISSIONS.find((m) => m.id === this.o.mission) : this.o.mission;
    this.mission = this.o.mode === 'campagna' || this.o.mode === 'test' ? M || null : null;
    this.mode = this.o.mode;
    this.D = DIFFS[this.o.diff] || DIFFS.normale;
    this.twist = this.o.daily?.twist?.id || this.o.twist || null;
    this.speedK = this.twist === 'turbo' ? 1.3 : 1;
    this.scoreMul = this.twist === 'turbo' ? 1.5 : this.twist === 'vetro' ? 2 : 1;
    this.rng = new Rng(this.o.seed);
    this.t = 0; this.tick = 0; this.state = 'intro'; this.stateT = 0;
    this.ev = []; this.result = null;
    this.wave = -1; this.waveT = 0; this.between = 0; this.score = 0; this.kills = 0; this.deaths = 0;
    this.teamScore = [0, 0];
    this.type = this.mission ? this.mission.type : this.mode === 'schermaglia' ? 'skirmish' : 'survival';
    this.sky = this.mission?.sky || this.o.daily?.sky || this.o.sky || Object.keys(SKIES)[this.rng.int(0, 4)];
    this.waves = this.mission ? this.mission.waves : null;
    this.waveTotal = this.mission ? this.waves.length : this.o.daily ? this.o.daily.waves || 8 : 0;
    this.S = Array.from({ length: MAXS }, (_, i) => newShip(i));
    this.C = Array.from({ length: MAXC }, (_, i) => Object.assign(newCap(), { id: i }));
    this.M = Array.from({ length: MAXM }, () => newMissile());
    const B = this.B = { n: 0 };
    for (const k of ['x', 'y', 'z', 'vx', 'vy', 'vz', 'life', 'dmg']) B[k] = new Float32Array(MAXB);
    for (const k of ['own', 'team', 'kind']) B[k] = new Int16Array(MAXB);
    this.np = this.o.players.length;
    this.ctl = this.S.map(() => ({ sx: 0, sy: 0, roll: 0, thr: 0, boost: false, fire: false, miss: false, dodge: 0, next: false, assist: 0, auto: false }));
    this.home = [0, 0, 700]; this.homeF = [0, 0, -1];
    this.buildWorld();
    // the human seats
    this.o.players.forEach((pl, i) => {
      const hull = HULLS[pl.hull] ? pl.hull : 'rondine';
      const s = this.S[i];
      const team = this.type === 'skirmish' && this.o.skirmish?.kind !== 'squadre' ? 10 + i : 0;
      this.initShip(s, hull, team, i);
      s.lives = this.type === 'skirmish' ? 99 : 3;
      this.placeSpawn(s, i);
      s.iT = 0;
    });
    this.populate();
  }
  rand() { return this.rng.next(); }
  emit(e) { this.ev.push(e); return e; }

  // ---------------------------------------------------------------- the world: asteroids, structures, wingmen
  buildWorld() {
    const R = this.rng, M = this.mission, ty = this.type;
    const keep = []; // [x, y, z, r] spheres kept free of rocks
    if (ty === 'escort') { this.home = [0, 25, -650]; this.homeF = [0, 0, 1]; }
    else if (ty === 'intercept') { this.home = [0, 40, 260]; this.homeF = [0, 0, -1]; }
    else if (ty === 'skirmish') { this.home = [0, 0, 0]; }
    keep.push([...this.home, 160]);
    // structures
    if (ty === 'escort') for (let k = 0; k < 3; k++) { const c = this.addCap('cargo', (k - 1) * 45, (k === 1 ? 10 : -6), -560 - (k === 1 ? 30 : 0), 0); c.prog = 0; }
    if (ty === 'intercept') { this.addCap('stazione', 0, 0, 0, 0); keep.push([0, 0, 0, 190]); }
    if (ty === 'assault') {
      const n = M.caps || 3;
      for (let k = 0; k < n; k++) { const a = (k / n) * TAU + R.range(-0.3, 0.3), d = R.range(220, 380); const x = Math.cos(a) * d, z = Math.sin(a) * d - 60, y = R.range(-60, 60); this.addCap('piattaforma', x, y, z, R.range(0, TAU)); keep.push([x, y, z, 90]); }
    }
    if (ty === 'boss') {
      const c = this.addCap(M.boss, 380, 0, 0, Math.PI); c.orbit = 380; keep.push([0, 0, 0, 460]);
      if (M.boss2) { const c2 = this.addCap(M.boss2, -380, 0, 0, 0); if (c2) c2.orbit = 380; }
    }
    // asteroids
    let n = M?.field?.n ?? (ty === 'skirmish' ? 90 : 80), spread = M?.field?.spread ?? 800;
    if (this.twist === 'denso') n *= 3;
    if (ty === 'boss') n = Math.round(n * 0.8);
    const A = this.A = [];
    for (let k = 0, tries = 0; k < n && tries < n * 8; tries++) {
      const x = R.range(-1, 1) * spread, y = R.range(-1, 1) * spread * 0.4, z = R.range(-1, 1) * spread * (ty === 'escort' ? 1.1 : 1);
      const r = 6 + Math.pow(R.next(), 3) * 40;
      if (ty === 'escort' && Math.abs(x) < 110 + r && Math.abs(y) < 70 + r) continue;
      if (ty === 'boss' && Math.abs(Math.hypot(x, z) - 380) < 90 + r && Math.abs(y) < 80) continue;
      if (keep.some(([a, b, c, rr]) => (x - a) ** 2 + (y - b) ** 2 + (z - c) ** 2 < (rr + r) ** 2)) continue;
      A.push({ x, y, z, r, v: R.int(0, 2), s: R.next() });
      k++;
    }
    // spatial grid: every rock in each cell its bounding box touches
    this.grid = new Map();
    A.forEach((a, i) => {
      for (let ix = Math.floor((a.x - a.r) / CELL); ix <= Math.floor((a.x + a.r) / CELL); ix++)
        for (let iy = Math.floor((a.y - a.r) / CELL); iy <= Math.floor((a.y + a.r) / CELL); iy++)
          for (let iz = Math.floor((a.z - a.r) / CELL); iz <= Math.floor((a.z + a.r) / CELL); iz++) {
            const k = this.key(ix, iy, iz); let l = this.grid.get(k); if (!l) this.grid.set(k, (l = [])); l.push(i);
          }
    });
  }
  key(ix, iy, iz) { return ((ix + 512) * 1024 + (iy + 512)) * 1024 + (iz + 512); }
  rocks(x, y, z) { return this.grid.get(this.key(Math.floor(x / CELL), Math.floor(y / CELL), Math.floor(z / CELL))) || EMPTY; }
  addCap(kind, x, y, z, h) {
    const c = this.C.find((q) => !q.on); if (!c) return null;
    const D = CAPS[kind];
    Object.assign(c, { on: true, dead: false, deadT: 0, kind, team: D.team, x, y, z, h, spd: D.speed, hp: D.hp, maxHp: D.hp, jumped: false, prog: 0, launchT: 8, hitT: 0, ox: x, oz: z, orbit: 0, id: this.C.indexOf(c) });
    c.subs = D.subs.map(([k, lx, ly, lz]) => ({ kind: k, lx, ly, lz, r: SUBS[k].r, hp: SUBS[k].hp, maxHp: SUBS[k].hp, alive: true, fireT: 1 + this.rand() * 2, x: 0, y: 0, z: 0 }));
    c.hull = D.hull.map(([lz, ly, r]) => ({ lz, ly, r, x: 0, y: 0, z: 0 }));
    c.R = D.len / 2 + 30;
    this.capPose(c);
    return c;
  }
  capPose(c) {
    const fx = Math.sin(c.h), fz = Math.cos(c.h), rx = -fz, rz = fx;
    for (const s of c.subs) { s.x = c.x + rx * s.lx + fx * s.lz; s.y = c.y + s.ly; s.z = c.z + rz * s.lx + fz * s.lz; }
    for (const s of c.hull) { s.x = c.x + fx * s.lz; s.y = c.y + s.ly; s.z = c.z + fz * s.lz; }
    c.shieldsUp = c.subs.some((s) => s.alive && s.kind === 'scudo');
  }
  initShip(s, kind, team, player = -1) {
    const st = HULLS[kind] || FOES[kind], foe = !!FOES[kind];
    for (const k of SF) if (k !== 'id') s[k] = 0;
    s.kind = kind; s.st = st; s.alive = true; s.team = team; s.player = player; s.id = (this.uid = (this.uid || 0) + 1);
    const hpK = foe ? this.D.foeHp : 1;
    s.maxHp = s.hp = Math.round(st.hp * hpK); s.maxSh = s.sh = this.twist === 'vetro' ? 0 : Math.round((st.sh || 0) * hpK);
    s.spd = st.speed * this.speedK; s.boostE = 1; s.tgt = -1; s.lockId = -1; s.lastBy = -1;
    s.maxMiss = s.miss = st.missiles || 0;
    s.fx = 0; s.fy = 0; s.fz = -1; s.ux = 0; s.uy = 1; s.uz = 0;
    s.aiT = this.rand() * 0.5; s.role = this.rand();
    return s;
  }
  ship(kind, team, x, y, z, fx, fy, fz) {
    for (let i = this.np; i < MAXS; i++) {
      const s = this.S[i]; if (s.alive || s.respT > 0) continue;
      this.initShip(s, kind, team, -1); s.x = x; s.y = y; s.z = z; this.face(s, fx, fy, fz); s.lives = 0; s.wave = this.wave;
      s.vx = s.fx * s.spd; s.vy = s.fy * s.spd; s.vz = s.fz * s.spd;
      return s;
    }
    return null;
  }
  face(s, fx, fy, fz) {
    T[0] = fx; T[1] = fy; T[2] = fz; norm3(T); s.fx = T[0]; s.fy = T[1]; s.fz = T[2];
    // up = world up made orthogonal to forward
    let ux = 0, uy = 1, uz = 0; const d = s.fy; ux -= s.fx * d; uy -= s.fy * d; uz -= s.fz * d;
    const l = Math.hypot(ux, uy, uz); if (l < 1e-3) { s.ux = 0; s.uy = 0; s.uz = 1; } else { s.ux = ux / l; s.uy = uy / l; s.uz = uz / l; }
  }
  placeSpawn(s, i) {
    const [hx, hy, hz] = this.home, [fx, fy, fz] = this.homeF;
    if (this.type === 'skirmish') {
      const a = (s.i / Math.max(2, this.skN || 2)) * TAU; const d = 620;
      s.x = Math.cos(a) * d; s.y = (s.i % 3 - 1) * 40; s.z = Math.sin(a) * d; this.face(s, -s.x, 0, -s.z);
    } else {
      const side = (i % 2 ? 1 : -1) * (14 + 26 * Math.floor(i / 2)), rx = -fz, rz = fx;
      s.x = hx + rx * side; s.y = hy + (i % 2) * 6; s.z = hz + rz * side; this.face(s, fx, fy, fz);
    }
    s.spd = s.st.speed * this.speedK; s.vx = s.fx * s.spd; s.vy = s.fy * s.spd; s.vz = s.fz * s.spd; s.kx = s.ky = s.kz = 0;
  }
  // wingmen, skirmish bots
  populate() {
    const M = this.mission, np = this.np;
    if (this.type === 'skirmish') {
      const K = this.o.skirmish || {}, n = clamp(K.ships || 6, np + 1, 8), sq = K.kind === 'squadre';
      this.skN = n; this.limit = K.limit || SKIRMISH[sq ? 'squadre' : 'ffa'].limit; this.timeLimit = 300;
      for (let i = 0; i < np; i++) { const s = this.S[i]; if (sq) s.team = 0; this.placeSpawn(s, i); }
      for (let i = np; i < n; i++) {
        const team = sq ? (i < Math.ceil(n / 2) ? 0 : 1) : 10 + i, kind = HULL_IDS[this.rng.int(0, 2)];
        const s = this.ship(kind, team, 0, 0, 0, 0, 0, 1); s.lives = 99; s.bot = 1; this.placeSpawn(s, i);
      }
      return;
    }
    const allies = M ? M.allies || 0 : this.type === 'survival' ? 1 : 0;
    for (let k = 0; k < allies; k++) {
      const [hx, hy, hz] = this.home, [fx, , fz] = this.homeF, side = (k % 2 ? 1 : -1) * (60 + 30 * k);
      this.ship(k === 2 ? 'testuggine' : k === 1 ? 'falco' : 'rondine', 0, hx - fz * side, hy + 18, hz + fx * side - fz * 40, fx, 0, fz);
    }
  }

  // ---------------------------------------------------------------- targets (ships 0..MAXS-1, capitals 1000 + c*64 + sub, 63 = hull)
  valid(t) {
    if (t < 0) return false;
    if (t < MAXS) return this.S[t].alive;
    const c = this.C[(t - 1000) >> 6]; if (!c || !c.on || c.dead) return false;
    const k = (t - 1000) & 63; return k === 63 ? !c.shieldsUp : !!c.subs[k]?.alive;
  }
  tpos(t, o) {
    if (t < MAXS) { const s = this.S[t]; o[0] = s.x; o[1] = s.y; o[2] = s.z; o[3] = s.vx; o[4] = s.vy; o[5] = s.vz; o[6] = s.st.r; return o; }
    const c = this.C[(t - 1000) >> 6], k = (t - 1000) & 63, vx = Math.sin(c.h) * c.spd, vz = Math.cos(c.h) * c.spd;
    if (k === 63) { const h = c.hull[c.hull.length >> 1]; o[0] = h.x; o[1] = h.y; o[2] = h.z; o[6] = h.r; } else { const s = c.subs[k]; o[0] = s.x; o[1] = s.y; o[2] = s.z; o[6] = s.r; }
    o[3] = vx; o[4] = 0; o[5] = vz; return o;
  }
  tteam(t) { return t < MAXS ? this.S[t].team : this.C[(t - 1000) >> 6].team; }
  hostile(a, b) { return a !== b; }
  // aim point for a shooter at (x,y,z) with projectile speed v
  lead(x, y, z, t, v, o) {
    const P = this.tpos(t, this._lp || (this._lp = [0, 0, 0, 0, 0, 0, 0]));
    let tx = P[0], ty = P[1], tz = P[2];
    for (let k = 0; k < 2; k++) { const d = Math.hypot(tx - x, ty - y, tz - z), tt = Math.min(2.5, d / v); tx = P[0] + P[3] * tt; ty = P[1] + P[4] * tt; tz = P[2] + P[5] * tt; }
    o[0] = tx; o[1] = ty; o[2] = tz; return o;
  }
  // every hostile target for ship s (ships, subsystems, open hulls)
  eachTarget(s, f) {
    for (const q of this.S) if (q.alive && q.team !== s.team) f(q.i);
    for (const c of this.C) {
      if (!c.on || c.dead || c.team === s.team) continue;
      c.subs.forEach((u, k) => { if (u.alive) f(1000 + c.id * 64 + k); });
      if (!c.shieldsUp && CAPS[c.kind].pts) f(1000 + c.id * 64 + 63);
    }
  }
  // player target choice: the one nearest the reticle (angle weighted by distance)
  pickTarget(s, cycle) {
    const P = this._pp || (this._pp = [0, 0, 0, 0, 0, 0, 0]);
    let best = -1, bs = 1e9, cur = 1e9;
    const list = cycle ? (this._cl || (this._cl = [])) : null; if (list) list.length = 0;
    this.eachTarget(s, (t) => {
      this.tpos(t, P); const dx = P[0] - s.x, dy = P[1] - s.y, dz = P[2] - s.z, d = Math.hypot(dx, dy, dz);
      if (d > 1400 || d < 1) return;
      const c = (dx * s.fx + dy * s.fy + dz * s.fz) / d, ang = Math.acos(clamp(c, -1, 1));
      const sc = ang * (1 + d / 1500) + (t >= 1000 ? 0.05 : 0);
      if (t === s.tgt) cur = ang;
      if (list) list.push([sc, t]);
      if (sc < bs) { bs = sc; best = t; }
    });
    if (cycle) {
      if (!list.length) return -1;
      list.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      const k = list.findIndex((x) => x[1] === s.tgt);
      return list[(k + 1) % list.length][1];
    }
    if (s.tgt >= 0 && this.valid(s.tgt) && cur < 0.6 && !(bs < cur * 0.45 && s.lockT <= 0)) return s.tgt;
    return bs < 1.2 ? best : s.tgt >= 0 && this.valid(s.tgt) && cur < 1.6 ? s.tgt : -1;
  }

  // ---------------------------------------------------------------- step
  step(dt, inputs = []) {
    this.tick++; this.t += dt; this.stateT += dt;
    if (this.state === 'intro' && this.stateT > 2) { this.state = 'play'; this.stateT = 0; this.emit({ k: 'go' }); }
    const live = this.state === 'intro' || this.state === 'play';
    // controls: players from inputs, everybody else from the AI pilot
    for (let i = 0; i < MAXS; i++) {
      const s = this.S[i];
      if (!s.alive) { if (s.respT > 0) this.respawnTick(s, dt); continue; }
      const c = this.ctl[i];
      if (i < this.np && !this.o.players[i]?.bot) { this.copyInput(c, inputs[i]); }
      else pilot(this, s, c);
      if (!live) { c.fire = false; c.miss = false; }
      if (this.state === 'intro') { c.fire = false; }
      this.shipStep(s, c, dt);
    }
    this.capStep(dt);
    this.bulletStep(dt);
    this.missileStep(dt);
    this.collide(dt);
    if (this.state === 'play') this.director(dt);
    else if (this.state === 'won' || this.state === 'lost') { /* frozen outcome */ }
  }
  copyInput(c, r) {
    r = r || {};
    c.sx = clamp(+r.sx || 0, -1, 1); c.sy = clamp(+r.sy || 0, -1, 1); c.roll = clamp(+r.roll || 0, -1, 1); c.thr = clamp(+r.thr || 0, -1, 1);
    c.boost = !!r.boost; c.fire = !!r.fire; c.miss = !!r.miss; c.dodge = r.dodge > 0 ? 1 : r.dodge < 0 ? -1 : 0; c.next = !!r.next; c.assist = clamp(+r.assist || 0, 0, 1); c.auto = !!r.auto; c.ap = !!r.ap;
  }

  shipStep(s, c, dt) {
    const st = s.st, foe = !!FOES[s.kind];
    s.fireT -= dt; s.rollCd -= dt; s.iT -= dt; s.shT -= dt; s.hitT -= dt; s.overT -= dt; s.bumpT -= dt; s.aiT -= dt; s.aiE -= dt; s.warnT -= dt;
    if (s.rollT > 0) s.rollT -= dt;
    // target (humans: reticle choice; AI pilots set s.tgt themselves)
    const human = s.player >= 0 && !this.o.players[s.player]?.bot;
    if (human && !c.ap) {
      if (c.next && !s.prevNext) { s.tgt = this.pickTarget(s, true); s.tgtT = 1.2; s.lockT = 0; }
      else if ((s.tgtT -= dt) <= 0 || !this.valid(s.tgt)) { s.tgtT = 0.25; const t = this.pickTarget(s, false); if (t !== s.tgt) { s.tgt = t; if (s.lockT > 0) s.lockT = 0; } }
    }
    s.prevNext = c.next;
    if (!this.valid(s.tgt)) s.tgt = -1;
    // aim help: a gentle pull of the nose towards the lead point
    let sx = c.sx, sy = c.sy;
    const L = this._ld || (this._ld = [0, 0, 0]);
    let tl = -1;
    if (s.tgt >= 0) {
      this.lead(s.x, s.y, s.z, s.tgt, foe ? FOE_BOLT : BOLT, L);
      const dx = L[0] - s.x, dy = L[1] - s.y, dz = L[2] - s.z, d = Math.hypot(dx, dy, dz) || 1;
      tl = d; s._lc = (dx * s.fx + dy * s.fy + dz * s.fz) / d;
      if (c.assist > 0 && s._lc > 0.97 && d < 900) {
        const rx = s.fy * s.uz - s.fz * s.uy, ry = s.fz * s.ux - s.fx * s.uz, rz = s.fx * s.uy - s.fy * s.ux;
        const lx = (dx * rx + dy * ry + dz * rz) / d, ly = (dx * s.ux + dy * s.uy + dz * s.uz) / d;
        sx += clamp(lx * 10, -1, 1) * 0.4 * c.assist; sy += clamp(ly * 10, -1, 1) * 0.4 * c.assist;
      }
    } else s._lc = -1;
    // steering, filtered for a smooth feel
    const kf = Math.min(1, dt * 9);
    s.yr += (clamp(sx, -1, 1) - s.yr) * kf; s.pr += (clamp(sy, -1, 1) - s.pr) * kf;
    const turn = st.turn * (foe ? this.D.foeTurn : 1) * (s.boosting ? 0.82 : 1) * (s.rollT > 0 ? 0.7 : 1);
    const ya = s.yr * turn * dt, pa = s.pr * turn * dt * 0.92;
    let rx = s.fy * s.uz - s.fz * s.uy, ry = s.fz * s.ux - s.fx * s.uz, rz = s.fx * s.uy - s.fy * s.ux;
    let fx = s.fx + rx * ya + s.ux * pa, fy = s.fy + ry * ya + s.uy * pa, fz = s.fz + rz * ya + s.uz * pa;
    // out of the area: the autopilot turns you back
    const dist = Math.hypot(s.x, s.y, s.z);
    if (dist > BOUND) {
      s.outT += dt; const k = Math.min(1, dt * 1.6);
      fx += (-s.x / dist - fx) * k; fy += (-s.y / dist - fy) * k; fz += (-s.z / dist - fz) * k;
      if (s.player >= 0 && s.warnT <= 0) { s.warnT = 3; this.emit({ k: 'bounds', p: s.player }); }
    } else s.outT = 0;
    let l = Math.hypot(fx, fy, fz); fx /= l; fy /= l; fz /= l;
    // re-orthogonalise: right from forward × up, up from right × forward
    rx = fy * s.uz - fz * s.uy; ry = fz * s.ux - fx * s.uz; rz = fx * s.uy - fy * s.ux; l = Math.hypot(rx, ry, rz) || 1; rx /= l; ry /= l; rz /= l;
    let ux = ry * fz - rz * fy, uy = rz * fx - rx * fz, uz = rx * fy - ry * fx;
    // roll: manual, else auto-level towards the horizon
    let ra = c.roll * 2.4 * dt;
    if (Math.abs(c.roll) < 0.1 && Math.abs(fy) < 0.9) ra = clamp(Math.atan2(ry, uy) * 2.6, -2.4, 2.4) * dt;
    ux += rx * ra; uy += ry * ra; uz += rz * ra; l = Math.hypot(ux, uy, uz); ux /= l; uy /= l; uz /= l;
    s.fx = fx; s.fy = fy; s.fz = fz; s.ux = ux; s.uy = uy; s.uz = uz;
    rx = fy * uz - fz * uy; ry = fz * ux - fx * uz; rz = fx * uy - fy * ux;
    // speed: throttle, boost energy
    s.thr = c.thr;
    let target = st.speed * (c.thr >= 0 ? 1 + c.thr * 0.15 : 1 + c.thr * 0.45);
    const wantBoost = c.boost && s.boostE > 0.02 && (s.boosting || s.boostE > 0.15);
    if (wantBoost) { if (!s.boosting) this.emit({ k: 'boost', i: s.i, p: s.player }); s.boosting = 1; s.boostE = Math.max(0, s.boostE - dt * 0.33); s.boostT = 0; target = st.boost; }
    else { s.boosting = 0; s.boostT += dt; if (s.boostT > 0.6) s.boostE = Math.min(1, s.boostE + dt * 0.2); }
    target *= this.speedK;
    s.spd += (target - s.spd) * Math.min(1, dt * (s.boosting ? 3 : 2));
    // barrel roll: sidestep, invulnerable for a moment
    if (c.dodge && !s.prevDodge && s.rollCd <= 0) { s.rollT = ROLL_T; s.rollDir = c.dodge; s.rollCd = 2; s.iT = Math.max(s.iT, 0.5); this.emit({ k: 'dodge', i: s.i, p: s.player }); }
    s.prevDodge = c.dodge;
    const side = s.rollT > 0 ? Math.sin(Math.PI * (s.rollT / ROLL_T)) * 46 * s.rollDir : 0;
    const dk = Math.exp(-3 * dt); s.kx *= dk; s.ky *= dk; s.kz *= dk;
    s.vx = fx * s.spd + rx * side + s.kx; s.vy = fy * s.spd + ry * side + s.ky; s.vz = fz * s.spd + rz * side + s.kz;
    s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
    // shields come back after 3 s without hits
    if (s.shT <= 0 && s.sh < s.maxSh) s.sh = Math.min(s.maxSh, s.sh + dt * s.maxSh * 0.18);
    // cannons
    if (s.player >= 0) { s.heat = Math.max(0, s.heat - dt * 0.3); }
    let fire = c.fire;
    if (c.auto && s.tgt >= 0 && tl > 0 && tl < BOLT * 1.05 && s._lc > 0.9965) fire = true; // touch: fire when the reticle is on the target
    if (fire && s.overT <= 0 && s.fireT <= 0 && this.state !== 'intro') {
      if (s.fireT < -0.05) s.fireT = 0;
      s.fireT += 1 / st.rate;
      this.cannon(s, c, tl > 0 ? L : null);
      if (s.player >= 0) { s.heat += 0.5 / st.rate; if (s.heat >= 1) { s.heat = 1; s.overT = 1.6; this.emit({ k: 'overheat', p: s.player }); } }
    }
    if (s.overT > 0 && s.overT - dt <= 0) s.heat = 0.6;
    // missiles: hold to lock, release to launch
    const inf = this.twist === 'missili' && s.player >= 0;
    if (s.maxMiss > 0) {
      if (s.miss < s.maxMiss && (s.missT += dt) > 11) { s.miss++; s.missT = 0; }
      const lockable = s.tgt >= 0 && tl > 0 && tl < 900 && s._lc > 0.94 && (s.miss > 0 || inf);
      if (c.miss && lockable) {
        if (s.lockId !== s.tgt) { s.lockId = s.tgt; s.lockT = 0; }
        const was = s.lockT; s.lockT += dt * (inf ? 2.2 : 1);
        if (was < LOCK_T && s.lockT >= LOCK_T) this.emit({ k: 'lock', i: s.i, p: s.player });
      } else if (!c.miss) {
        if (s.prevMiss && s.lockT >= LOCK_T && this.valid(s.lockId) && (s.miss > 0 || inf)) { this.launch(s, s.lockId, 0); if (!inf) s.miss--; s.missT = Math.min(s.missT, 0); }
        s.lockT = 0; s.lockId = -1;
      } else s.lockT = Math.max(0, s.lockT - dt * 2);
    }
    s.prevMiss = c.miss;
    // bombers: torpedoes at the structure they are hunting
    if (st.torpedo && s.tgt >= 1000 && (s.torpT -= dt) <= 0) {
      const P = this.tpos(s.tgt, this._tp || (this._tp = [0, 0, 0, 0, 0, 0, 0])), d = Math.hypot(P[0] - s.x, P[1] - s.y, P[2] - s.z);
      if (d < 330 && (P[0] - s.x) * s.fx + (P[1] - s.y) * s.fy + (P[2] - s.z) * s.fz > d * 0.5) { this.launch(s, s.tgt, 1); s.torpT = 5.5; }
    }
  }
  cannon(s, c, L) {
    const foe = !!FOES[s.kind], v = foe ? FOE_BOLT : s.player < 0 && s.team === 0 ? BOLT * 0.9 : BOLT;
    const rx = s.fy * s.uz - s.fz * s.uy, ry = s.fz * s.ux - s.fx * s.uz, rz = s.fx * s.uy - s.fy * s.ux;
    s.gun = s.gun ? 0 : 1;
    const g = (s.gun ? 1 : -1) * (s.st.r * 0.45);
    const ox = s.x + rx * g + s.fx * 3, oy = s.y + ry * g + s.fy * 3, oz = s.z + rz * g + s.fz * 3;
    let dx = s.fx, dy = s.fy, dz = s.fz;
    // convergence on the lead point inside the help cone
    const cone = foe ? 0.9985 - 0.002 * (this.D.foeAcc - 1) : c.assist > 0 ? 0.993 - 0.004 * c.assist : 0.9985;
    if (L) { const ex = L[0] - ox, ey = L[1] - oy, ez = L[2] - oz, d = Math.hypot(ex, ey, ez); if (d > 1 && (ex * s.fx + ey * s.fy + ez * s.fz) / d > cone) { dx = ex / d; dy = ey / d; dz = ez / d; } }
    if (foe) { const sp = 0.022 / this.D.foeAcc; dx += (this.rand() - 0.5) * sp; dy += (this.rand() - 0.5) * sp; dz += (this.rand() - 0.5) * sp; }
    const dmg = s.st.dmg * (foe ? this.D.foeDmg : s.player < 0 && this.type !== 'skirmish' ? 0.45 : 1);
    this.bolt(ox, oy, oz, dx * v + s.vx * 0.3, dy * v + s.vy * 0.3, dz * v + s.vz * 0.3, foe ? 1.5 : 1.05, s.i, s.team, dmg, foe ? 1 : 0);
    this.emit({ k: 'shot', i: s.i, p: s.player, x: ox, y: oy, z: oz, team: s.team });
  }
  bolt(x, y, z, vx, vy, vz, life, own, team, dmg, kind) {
    const B = this.B; if (B.n >= MAXB) return;
    const i = B.n++;
    B.x[i] = x; B.y[i] = y; B.z[i] = z; B.vx[i] = vx; B.vy[i] = vy; B.vz[i] = vz; B.life[i] = life; B.own[i] = own; B.team[i] = team; B.dmg[i] = dmg; B.kind[i] = kind;
  }
  launch(s, t, kind) {
    const m = this.M.find((q) => !q.on); if (!m) return;
    const sp = kind ? 75 : 175;
    Object.assign(m, { on: true, kind, x: s.x - s.ux * 2, y: s.y - s.uy * 2, z: s.z - s.uz * 2, vx: s.fx * Math.max(sp * 0.6, s.spd), vy: s.fy * Math.max(sp * 0.6, s.spd), vz: s.fz * Math.max(sp * 0.6, s.spd), spd: sp, tgt: t, own: s.i, team: s.team, life: kind ? 9 : 5, dmg: kind ? 110 : 55, dumb: 0 });
    this.emit({ k: kind ? 'torpedo' : 'missile', i: s.i, p: s.player, t, x: m.x, y: m.y, z: m.z });
    if (!kind && t < MAXS && this.S[t].player >= 0) this.emit({ k: 'warn', p: this.S[t].player });
  }

  // ---------------------------------------------------------------- capital ships
  capStep(dt) {
    const P = this._cp || (this._cp = [0, 0, 0]);
    for (const c of this.C) {
      if (!c.on) continue;
      if (c.dead) { if ((c.deadT += dt) > 3) c.on = false; continue; }
      c.hitT -= dt;
      // movement: cargo flies to the jump point, frigates circle the field, stations spin in place
      if (c.kind === 'cargo') { c.z += c.spd * dt; c.prog = (c.z + 560) / 1200; if (c.z > 640 && !c.jumped) { c.jumped = true; c.on = false; this.emit({ k: 'jump', x: c.x, y: c.y, z: c.z }); } }
      else if (c.orbit > 0 && c.spd > 0) { c.h += (c.spd / c.orbit) * dt; c.x += Math.sin(c.h) * c.spd * dt; c.z += Math.cos(c.h) * c.spd * dt; }
      else if (c.kind === 'stazione') c.h += dt * 0.05;
      this.capPose(c);
      if (CAPS[c.kind].speed > 0 && c.subs.some((u) => u.kind === 'motore') && !c.subs.some((u) => u.kind === 'motore' && u.alive)) c.spd = Math.max(0, c.spd - dt * 2);
      // turrets: flak at the nearest hostile fighter in range
      for (const u of c.subs) {
        if (!u.alive || u.kind !== 'torretta' || (u.fireT -= dt) > 0 || this.state !== 'play') continue;
        const R = SUBS.torretta.range; let best = null, bd = R * R;
        for (const s of this.S) { if (!s.alive || s.team === c.team) continue; const d = (s.x - u.x) ** 2 + (s.y - u.y) ** 2 + (s.z - u.z) ** 2; if (d < bd) { bd = d; best = s; } }
        if (!best) { u.fireT = 0.5; continue; }
        this.lead(u.x, u.y, u.z, best.i, FLAK, P);
        let dx = P[0] - u.x, dy = P[1] - u.y, dz = P[2] - u.z; const d = Math.hypot(dx, dy, dz) || 1;
        const sp = c.team === 1 ? 0.05 / this.D.foeAcc : 0.03;
        dx = dx / d + (this.rand() - 0.5) * sp; dy = dy / d + (this.rand() - 0.5) * sp; dz = dz / d + (this.rand() - 0.5) * sp;
        this.bolt(u.x + dx * 6, u.y + dy * 6, u.z + dz * 6, dx * FLAK, dy * FLAK, dz * FLAK, 2.6, -1 - c.id, c.team, SUBS.torretta.dmg * (c.team === 1 ? this.D.foeDmg : 1.6), 2);
        u.fireT = 1 / SUBS.torretta.rate + this.rand() * 0.35;
        this.emit({ k: 'flak', x: u.x, y: u.y, z: u.z });
      }
      // hangars launch fighters
      const hg = c.subs.find((u) => u.kind === 'hangar' && u.alive);
      if (hg && this.state === 'play' && (c.launchT -= dt) <= 0) {
        c.launchT = 24;
        const foes = this.S.reduce((a, s) => a + (s.alive && s.team === 1 && s.player < 0 ? 1 : 0), 0);
        if (foes < 7) for (let k = 0; k < 2; k++) { const s = this.ship(k ? 'intercettore' : 'caccia', c.team, hg.x + (k ? 8 : -8), hg.y - 12, hg.z, Math.sin(c.h), -0.2, Math.cos(c.h)); if (s) s.wave = -2; }
        this.emit({ k: 'launch', x: hg.x, y: hg.y, z: hg.z });
      }
    }
  }
  hurtSub(c, u, dmg, by) {
    if (!u.alive) return;
    u.hp -= dmg; c.hitT = 0.1;
    this.credit(by, 'hit', u.x, u.y, u.z, false);
    if (u.hp <= 0) {
      u.alive = false; u.hp = 0;
      const pts = SUBS[u.kind].pts, sh = this.S[by];
      if (sh?.player >= 0) { sh.score += pts * this.scoreMul; this.score += pts * this.scoreMul; }
      const was = c.shieldsUp; this.capPose(c);
      this.emit({ k: 'sub', sub: u.kind, x: u.x, y: u.y, z: u.z, c: c.id, by, p: sh?.player ?? -1 });
      if (was && !c.shieldsUp) this.emit({ k: 'shields-down', c: c.id, x: c.x, y: c.y, z: c.z });
      if (u.kind === 'motore' && !c.subs.some((q) => q.kind === 'motore' && q.alive)) this.emit({ k: 'engines', c: c.id });
    }
  }
  hurtCap(c, dmg, by, x, y, z) {
    if (c.dead) return;
    if (c.shieldsUp) { this.emit({ k: 'deflect', x, y, z, c: c.id }); return; }
    c.hp -= dmg; c.hitT = 0.1;
    if (by >= 0) this.credit(by, 'hit', x, y, z, false);
    if (c.team === 0 && (this.tick % 20 === 0 || dmg > 50)) this.emit({ k: 'ally-hit', c: c.id, x, y, z });
    if (c.hp <= 0) {
      c.hp = 0; c.dead = true; c.deadT = 0;
      for (const u of c.subs) u.alive = false;
      const sh = this.S[by], pts = CAPS[c.kind].pts;
      if (sh?.player >= 0 && pts) { sh.score += pts * this.scoreMul; this.score += pts * this.scoreMul; }
      this.emit({ k: 'cap-dead', kind: c.kind, c: c.id, x: c.x, y: c.y, z: c.z, team: c.team, len: CAPS[c.kind].len });
    }
  }

  // ---------------------------------------------------------------- bullets, missiles, collisions
  bulletStep(dt) {
    const B = this.B, S = this.S;
    for (let i = 0; i < B.n; i++) {
      const x0 = B.x[i], y0 = B.y[i], z0 = B.z[i], dx = B.vx[i] * dt, dy = B.vy[i] * dt, dz = B.vz[i] * dt, team = B.team[i];
      let hit = false;
      // fighters (barrel rolls are invulnerable)
      for (let k = 0; k < MAXS && !hit; k++) {
        const s = S[k]; if (!s.alive || s.team === team) continue;
        const ex = s.x - x0, ey = s.y - y0, ez = s.z - z0, rr = s.st.r + 1.2;
        if (ex > 16 + rr || ex < -16 - rr || ey > 16 + rr || ey < -16 - rr || ez > 16 + rr || ez < -16 - rr) continue;
        if (segD2(x0, y0, z0, dx, dy, dz, s.x, s.y, s.z) < rr * rr) { if (s.iT > 0) continue; hit = true; this.hurt(s, B.dmg[i], B.own[i], x0 + dx * 0.5, y0 + dy * 0.5, z0 + dz * 0.5); }
      }
      // capital ships: subsystems first, then the hull
      if (!hit) for (const c of this.C) {
        if (!c.on || c.dead || c.team === team) continue;
        if ((c.x - x0) ** 2 + (c.y - y0) ** 2 + (c.z - z0) ** 2 > (c.R + 8) ** 2) continue;
        for (const u of c.subs) if (u.alive && segD2(x0, y0, z0, dx, dy, dz, u.x, u.y, u.z) < u.r * u.r) { hit = true; this.hurtSub(c, u, B.dmg[i], B.own[i]); break; }
        if (!hit) for (const h of c.hull) if (segD2(x0, y0, z0, dx, dy, dz, h.x, h.y, h.z) < h.r * h.r) { hit = true; this.hurtCap(c, B.dmg[i], B.own[i], x0, y0, z0); break; }
        if (hit) break;
      }
      // asteroids
      if (!hit) { const L = this.rocks(x0 + dx, y0 + dy, z0 + dz); for (let k = 0; k < L.length; k++) { const a = this.A[L[k]]; if (segD2(x0, y0, z0, dx, dy, dz, a.x, a.y, a.z) < a.r * a.r) { hit = true; if (B.kind[i] !== 1 || (this.tick & 3) === 0) this.emit({ k: 'spark', x: x0 + dx, y: y0 + dy, z: z0 + dz }); break; } } }
      B.x[i] = x0 + dx; B.y[i] = y0 + dy; B.z[i] = z0 + dz;
      if (hit || (B.life[i] -= dt) <= 0) { this.killBolt(i); i--; }
    }
  }
  killBolt(i) {
    const B = this.B, j = --B.n;
    if (i !== j) for (const k of ['x', 'y', 'z', 'vx', 'vy', 'vz', 'life', 'dmg', 'own', 'team', 'kind']) B[k][i] = B[k][j];
  }
  missileStep(dt) {
    const P = this._mp || (this._mp = [0, 0, 0, 0, 0, 0, 0]);
    for (const m of this.M) {
      if (!m.on) continue;
      m.life -= dt;
      let alive = m.tgt >= 0 && this.valid(m.tgt) && !m.dumb;
      if (alive) {
        this.tpos(m.tgt, P);
        const tx = P[0] - m.x, ty = P[1] - m.y, tz = P[2] - m.z, d = Math.hypot(tx, ty, tz) || 1;
        // a barrel roll at the last moment shakes the missile off
        if (m.tgt < MAXS && this.S[m.tgt].rollT > 0 && d < 90 && !m.kind) { m.dumb = 1; this.emit({ k: 'shake', p: this.S[m.tgt].player, x: m.x, y: m.y, z: m.z }); }
        else {
          const sp = Math.hypot(m.vx, m.vy, m.vz) || 1, turn = (m.kind ? 1.2 : 2.7) * dt;
          let vx = m.vx / sp + (tx / d - m.vx / sp) * turn * 1.6, vy = m.vy / sp + (ty / d - m.vy / sp) * turn * 1.6, vz = m.vz / sp + (tz / d - m.vz / sp) * turn * 1.6;
          const l = Math.hypot(vx, vy, vz) || 1, ns = sp + (m.spd - sp) * Math.min(1, dt * 2);
          m.vx = (vx / l) * ns; m.vy = (vy / l) * ns; m.vz = (vz / l) * ns;
          if (d < P[6] + 3 + ns * dt) { this.missileHit(m); continue; }
        }
      }
      m.x += m.vx * dt; m.y += m.vy * dt; m.z += m.vz * dt;
      // rocks stop missiles too
      const L = this.rocks(m.x, m.y, m.z);
      for (let k = 0; k < L.length; k++) { const a = this.A[L[k]]; if ((a.x - m.x) ** 2 + (a.y - m.y) ** 2 + (a.z - m.z) ** 2 < a.r * a.r) { m.life = 0; break; } }
      if (m.life <= 0) { m.on = false; this.emit({ k: 'mboom', x: m.x, y: m.y, z: m.z, big: m.kind }); }
    }
  }
  missileHit(m) {
    m.on = false;
    this.emit({ k: 'mboom', x: m.x, y: m.y, z: m.z, big: m.kind, hit: 1 });
    const t = m.tgt;
    if (t < MAXS) { const s = this.S[t]; if (s.iT <= 0) this.hurt(s, m.dmg * (FOES[this.S[m.own]?.kind] ? this.D.foeDmg : 1), m.own, m.x, m.y, m.z); return; }
    const c = this.C[(t - 1000) >> 6], k = (t - 1000) & 63;
    if (k === 63) this.hurtCap(c, m.dmg, m.own, m.x, m.y, m.z); else this.hurtSub(c, c.subs[k], m.dmg, m.own);
  }
  // fighters against rocks and capital hulls
  collide(dt) {
    const S = this.S;
    for (const s of S) {
      if (!s.alive) continue;
      // fighters do not fly through each other: a soft push apart
      for (let j = s.i + 1; j < MAXS; j++) {
        const q = S[j]; if (!q.alive) continue;
        const dx = q.x - s.x, dy = q.y - s.y, dz = q.z - s.z, rr = (s.st.r + q.st.r) * 2.2;
        if (dx > rr || dx < -rr || dy > rr || dy < -rr || dz > rr || dz < -rr) continue;
        const d = Math.hypot(dx, dy, dz);
        if (d >= rr || d < 1e-4) continue;
        const k = ((rr - d) / rr) * 60 * dt, nx = dx / d, ny = dy / d, nz = dz / d;
        s.kx -= nx * k * 30; s.ky -= ny * k * 30; s.kz -= nz * k * 30; q.kx += nx * k * 30; q.ky += ny * k * 30; q.kz += nz * k * 30;
      }
      const L = this.rocks(s.x, s.y, s.z);
      for (let k = 0; k < L.length; k++) this.bump(s, this.A[L[k]], dt);
      for (const c of this.C) {
        if (!c.on || c.dead || (c.x - s.x) ** 2 + (c.y - s.y) ** 2 + (c.z - s.z) ** 2 > (c.R + 10) ** 2) continue;
        for (const h of c.hull) this.bump(s, h, dt, true);
      }
    }
  }
  bump(s, a, dt, metal) {
    const dx = s.x - a.x, dy = s.y - a.y, dz = s.z - a.z, rr = a.r + s.st.r, d2 = dx * dx + dy * dy + dz * dz;
    if (d2 >= rr * rr) return;
    const d = Math.sqrt(d2) || 1, nx = dx / d, ny = dy / d, nz = dz / d;
    s.x = a.x + nx * (rr + 0.2); s.y = a.y + ny * (rr + 0.2); s.z = a.z + nz * (rr + 0.2);
    const vn = s.vx * nx + s.vy * ny + s.vz * nz;
    s.kx += nx * (40 + Math.max(0, -vn) * 0.6); s.ky += ny * (40 + Math.max(0, -vn) * 0.6); s.kz += nz * (40 + Math.max(0, -vn) * 0.6);
    // bounce the nose off the surface
    const fn = s.fx * nx + s.fy * ny + s.fz * nz;
    if (fn < 0) { s.fx -= nx * fn * 1.3; s.fy -= ny * fn * 1.3; s.fz -= nz * fn * 1.3; const l = Math.hypot(s.fx, s.fy, s.fz); s.fx /= l; s.fy /= l; s.fz /= l; this.face(s, s.fx, s.fy, s.fz); }
    s.spd *= 0.7;
    if (s.bumpT <= 0) {
      s.bumpT = 0.5;
      const dmg = Math.round(6 + Math.max(0, -vn) * 0.18);
      this.emit({ k: 'bump', i: s.i, p: s.player, x: a.x + nx * a.r, y: a.y + ny * a.r, z: a.z + nz * a.r, metal: !!metal });
      if (s.iT <= 0 && this.state === 'play') this.hurt(s, dmg, -1, s.x, s.y, s.z);
    }
  }
  hurt(s, dmg, by, x, y, z) {
    if (!s.alive || s.iT > 0) return;
    s.shT = 3; s.hitT = 0.15;
    let shield = false;
    if (s.sh > 0) { const a = Math.min(s.sh, dmg); s.sh -= a; dmg -= a; shield = true; }
    s.hp -= dmg;
    if (by >= 0 && by < MAXS) s.lastBy = by;
    this.emit({ k: 'hurt', i: s.i, p: s.player, x, y, z, sh: shield ? 1 : 0, by, dmg });
    if (by >= 0) this.credit(by, 'hit', x, y, z, shield);
    if (s.hp <= 0) this.killShip(s, by);
  }
  // hit markers for the shooter's HUD
  credit(by, k, x, y, z, sh) { const o = this.S[by]; if (by >= 0 && by < MAXS && o?.player >= 0) this.emit({ k, p: o.player, x, y, z, sh: sh ? 1 : 0 }); }
  killShip(s, by) {
    s.alive = false; s.hp = 0; s.deaths++;
    const o = by >= 0 && by < MAXS ? this.S[by] : null;
    const pts = (FOES[s.kind]?.pts || 300) * this.scoreMul;
    if (o && o !== s) { o.kills++; if (o.player >= 0) { o.score += pts; this.score += pts; } if (s.team === 1 && o.team !== 1) this.kills++; }
    if (this.type === 'skirmish') {
      const sq = this.o.skirmish?.kind === 'squadre';
      if (o && o !== s) { if (sq) this.teamScore[o.team === 1 ? 1 : 0]++; } else if (!sq) s.kills = Math.max(0, s.kills - 1);
    }
    this.emit({ k: 'kill', i: s.i, kind: s.kind, team: s.team, x: s.x, y: s.y, z: s.z, vx: s.vx, vy: s.vy, vz: s.vz, by, p: o?.player ?? -1, victim: s.player, pts });
    if (s.player >= 0 || (this.type === 'skirmish')) {
      if (s.player >= 0) { this.deaths++; s.lives--; }
      if (s.lives > 0 && this.state !== 'won' && this.state !== 'lost') s.respT = this.type === 'skirmish' ? 3 : 3.5;
      if (s.player >= 0) this.emit({ k: 'down', p: s.player, lives: s.lives });
    }
  }
  respawnTick(s, dt) {
    if ((s.respT -= dt) > 0) return;
    s.respT = 0;
    const keep = { lives: s.lives, kills: s.kills, deaths: s.deaths, score: s.score, player: s.player, team: s.team, bot: s.bot };
    this.initShip(s, s.kind, keep.team, keep.player); Object.assign(s, keep);
    // respawn near the action: behind the friendly centroid, or a skirmish slot away from foes
    if (this.type === 'skirmish') this.placeSpawn(s, s.i);
    else {
      let cx = 0, cy = 0, cz = 0, n = 0;
      for (const q of this.C) if (q.on && !q.dead && q.team === 0) { cx += q.x; cy += q.y + 60; cz += q.z - 120; n++; }
      if (!n) { for (const q of this.S) if (q.alive && q.team === s.team && q !== s) { cx += q.x; cy += q.y; cz += q.z; n++; } }
      if (!n) { [cx, cy, cz] = this.home; n = 1; }
      cx /= n; cy /= n; cz /= n;
      const a = this.rand() * TAU; s.x = cx + Math.cos(a) * 160; s.y = cy + 40; s.z = cz + Math.sin(a) * 160;
      this.face(s, cx - s.x, 0, cz - s.z);
      s.spd = s.st.speed; s.vx = s.fx * s.spd; s.vy = 0; s.vz = s.fz * s.spd;
    }
    s.iT = 2.5;
    this.emit({ k: 'respawn', i: s.i, p: s.player, x: s.x, y: s.y, z: s.z });
  }

  // ---------------------------------------------------------------- waves, objectives, the end
  foesAlive(wave) { let n = 0; for (const s of this.S) if (s.alive && s.team === 1 && s.player < 0 && (wave == null || s.wave === wave)) n++; return n; }
  waveSpec(n) {
    if (this.waves) return this.waves[n];
    const w = survivalWave(n);
    if (this.twist === 'assi' && !w.e.some(([k]) => k === 'asso')) w.e = [...w.e, ['asso', 1]];
    return w;
  }
  spawnWave(n) {
    const W = this.waveSpec(n); if (!W) return;
    this.wave = n; this.waveT = 0;
    // group centre: around the players, the convoy or the station
    let cx = 0, cy = 0, cz = 0, k = 0;
    if (W.from === 'cap') { for (const c of this.C) if (c.on && !c.dead && c.team === 0) { cx += c.x; cy += c.y; cz += c.z; k++; } }
    if (!k && W.from !== 'far') for (const s of this.S) if (s.alive && s.player >= 0) { cx += s.x; cy += s.y; cz += s.z; k++; }
    if (k) { cx /= k; cy /= k; cz /= k; }
    const groups = W.e.length;
    W.e.forEach(([kind, cnt], g) => {
      let a = this.rand() * TAU, d = this.rand() * 200 + 700;
      if (W.from === 'far') { a = -Math.PI / 2 + (this.rand() - 0.5) * 2.2; d = 1150 + this.rand() * 150; }
      if (W.from === 'cap') { a = Math.PI / 2 + (this.rand() - 0.5) * 2.4 + (g - groups / 2) * 0.4; d = 650 + this.rand() * 150; }
      let gx = cx + Math.cos(a) * d, gy = cy + (this.rand() - 0.5) * 160, gz = cz + Math.sin(a) * d;
      const gl = Math.hypot(gx, gy, gz); if (gl > BOUND - 120) { const f = (BOUND - 120) / gl; gx *= f; gy *= f; gz *= f; }
      for (let j = 0; j < cnt; j++) {
        const x = gx + (this.rand() - 0.5) * 90, y = gy + (this.rand() - 0.5) * 50, z = gz + (this.rand() - 0.5) * 90;
        const s = this.ship(kind, 1, x, y, z, cx - x, cy - y, cz - z); if (s) s.wave = n;
      }
    });
    this.emit({ k: 'wave', n: n + 1, total: this.waveTotal, aces: W.e.some(([k2]) => k2 === 'asso') });
  }
  director(dt) {
    this.waveT += dt;
    const ty = this.type;
    if (ty === 'skirmish') { this.skirmishCheck(); return; }
    // the convoy and the station
    if (ty === 'escort') {
      const all = this.C.filter((c) => c.kind === 'cargo' && (c.on || c.jumped));
      const alive = all.filter((c) => !c.dead).length, jumped = all.filter((c) => c.jumped).length, flying = all.filter((c) => c.on && !c.dead).length;
      if (alive < this.mission.need) return this.finish(false, 'cargo');
      if (!flying) return this.finish(jumped >= this.mission.need, 'cargo');
    }
    if (ty === 'intercept') { const st = this.C.find((c) => c.kind === 'stazione'); if (!st || st.dead) return this.finish(false, 'station'); }
    // the players
    if (this.S.slice(0, this.np).every((s) => !s.alive && s.respT <= 0)) return this.finish(false, 'pilots');
    if (ty === 'boss') { const b = this.C.find((c) => CAPS[c.kind].pts >= 3000 && c.on && !c.dead); if (!b) { if (!this.bossT) this.bossT = this.t; if (this.t - this.bossT > 2.5) return this.finish(true); } }
    if (ty === 'assault' && !this.C.some((c) => c.on && !c.dead && c.kind === 'piattaforma')) { if (!this.bossT) this.bossT = this.t; if (this.t - this.bossT > 2) return this.finish(true); }
    // next wave: when the current one is down (escort / intercept also on a timer)
    const total = this.waveTotal, cur = this.wave;
    const left = cur >= 0 ? this.foesAlive(cur) : 0;
    const timed = (ty === 'escort' || ty === 'intercept') && this.waveT > 55;
    if (cur < 0) { this.spawnWave(0); return; }
    if (left === 0 || timed) {
      const more = !total || cur + 1 < total;
      if (left === 0 && this.between <= 0 && cur >= 0 && !this.clearedW?.[cur]) {
        (this.clearedW ||= {})[cur] = 1;
        this.emit({ k: 'clear', n: cur + 1, last: !more });
        if (ty === 'survival') for (const s of this.S) if (s.alive && s.player >= 0) { s.hp = Math.min(s.maxHp, s.hp + s.maxHp * 0.3); s.miss = s.maxMiss; }
        if (more) this.between = 3;
      }
      if (more && (timed || (this.between > 0 && (this.between -= dt) <= 0))) { this.between = 0; this.spawnWave(cur + 1); return; }
      if (!more && left === 0 && this.foesAlive() === 0) {
        if (ty === 'sweep' || ty === 'intercept' || ty === 'survival') return this.finish(true);
      }
    }
  }
  skirmishCheck() {
    const sq = this.o.skirmish?.kind === 'squadre';
    const top = sq ? Math.max(...this.teamScore) : Math.max(...this.S.filter((s) => s.lives > 0 || s.alive || s.respT > 0).map((s) => s.kills));
    if (top >= this.limit || this.t - 2 >= this.timeLimit) this.finish(null);
  }
  standings() {
    const sq = this.o.skirmish?.kind === 'squadre';
    const list = this.S.filter((s) => s.lives > 0 || s.alive || s.respT > 0 || s.player >= 0).map((s) => ({ i: s.i, player: s.player, kind: s.kind, team: s.team, kills: s.kills, deaths: s.deaths }));
    list.sort((a, b) => b.kills - a.kills || a.deaths - b.deaths || a.i - b.i);
    return { list, sq, teams: this.teamScore.slice() };
  }
  finish(won, why = '') {
    if (this.state === 'won' || this.state === 'lost') return;
    let rank = 0;
    if (this.type === 'skirmish') {
      const st = this.standings();
      if (st.sq) won = st.teams[0] > st.teams[1];
      else { rank = st.list.findIndex((x) => x.player === 0) + 1; won = rank === 1; }
    }
    this.state = won ? 'won' : 'lost'; this.stateT = 0;
    const cargo = this.C.filter((c) => c.kind === 'cargo' && c.jumped).length;
    this.result = {
      won: !!won, why, time: Math.round(this.t * 10) / 10, score: Math.round(this.score), kills: this.kills, deaths: this.deaths, waves: Math.max(0, this.clearedW ? Object.keys(this.clearedW).length : 0), cargo, rank,
      teams: this.teamScore.slice(), players: this.S.slice(0, this.np).map((s) => ({ kills: s.kills, deaths: s.deaths, score: Math.round(s.score), hull: s.kind })),
    };
    this.emit({ k: won ? 'won' : 'lost', why });
  }

  // ---------------------------------------------------------------- tests / online
  hash() {
    let h = 2166136261 >>> 0;
    const mix = (v) => { h ^= Math.round(v * 100) | 0; h = Math.imul(h, 16777619) >>> 0; };
    for (const s of this.S) if (s.alive) { mix(s.x); mix(s.y); mix(s.z); mix(s.hp); mix(s.fx); mix(s.i); }
    for (const c of this.C) if (c.on) { mix(c.hp); mix(c.x); mix(c.z); }
    mix(this.B.n); mix(this.rng.s); mix(this.score); mix(this.wave);
    for (const m of this.M) if (m.on) { mix(m.x); mix(m.z); }
    return h;
  }
  snapshot() {
    const B = this.B, n = B.n, sl = (a) => Array.from(a.subarray(0, n));
    return {
      t: this.t, tick: this.tick, state: this.state, stateT: this.stateT, wave: this.wave, waveT: this.waveT, between: this.between, score: this.score, kills: this.kills, deaths: this.deaths,
      teamScore: this.teamScore.slice(), rng: this.rng.s, uid: this.uid, bossT: this.bossT || 0, clearedW: { ...(this.clearedW || {}) },
      ships: this.S.map((s) => SF.map((k) => s[k])),
      caps: this.C.map((c) => ({ ...c, subs: c.subs.map((u) => ({ ...u })), hull: c.hull.map((h) => ({ ...h })) })),
      missiles: this.M.map((m) => ({ ...m })),
      bolts: { n, x: sl(B.x), y: sl(B.y), z: sl(B.z), vx: sl(B.vx), vy: sl(B.vy), vz: sl(B.vz), life: sl(B.life), dmg: sl(B.dmg), own: sl(B.own), team: sl(B.team), kind: sl(B.kind) },
    };
  }
  applySnapshot(o) {
    for (const k of ['t', 'tick', 'state', 'stateT', 'wave', 'waveT', 'between', 'score', 'kills', 'deaths', 'uid', 'bossT']) this[k] = o[k];
    this.teamScore = o.teamScore.slice(); this.rng.s = o.rng; this.clearedW = { ...o.clearedW };
    o.ships.forEach((v, i) => { const s = this.S[i]; SF.forEach((k, j) => { s[k] = v[j]; }); s.st = HULLS[s.kind] || FOES[s.kind]; });
    o.caps.forEach((c, i) => { Object.assign(this.C[i], { ...c, subs: c.subs.map((u) => ({ ...u })), hull: c.hull.map((h) => ({ ...h })) }); });
    o.missiles.forEach((m, i) => Object.assign(this.M[i], m));
    const B = this.B; B.n = o.bolts.n;
    for (const k of ['x', 'y', 'z', 'vx', 'vy', 'vz', 'life', 'dmg', 'own', 'team', 'kind']) B[k].set(o.bolts[k]);
  }
}
