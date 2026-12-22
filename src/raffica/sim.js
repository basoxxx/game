// Raffica — the deterministic simulation (pure JS: no DOM, no three.js, no Math.random). One fixed tick
// of 1/60 s per step(dt, inputs). Everything random comes from this.rng (seeded, state in snapshots).
//   new RafficaSim({ seed, arena, mode, mission, players: [{ weapon, gadget, perks, shell, bot, autoAim, assist }], diff, twist })
//   step(DT, inputs)  inputs[i] = { mx, my, ax, ay, fire, dash, gadget, swap, pick }  (the network packet too)
//   state: 'intro' | 'play' | 'choose' | 'boss' | 'won' | 'lost'
//   ev[]: events for the view / sound (drained by the game)
//   snapshot() / applySnapshot(s): compact quantised state for online play and tests
// Pools: enemies are preallocated objects, bullets / pickups are structure-of-arrays with swap-remove,
// so a running match allocates nothing per tick except events.
import { Rng, WEAPONS, WEAPON_IDS, GADGETS, ENEMIES, ENEMY_IDS, ELITE_MODS, BOSSES, CARDS, CARD_IDS, MISSIONS, DIFFS } from './meta.js';
import { ARENAS, CELL } from './levels.js';
import { waveSpec } from './waves.js';
import { updateEnemy, updateBoss, startBoss, bossHurt } from './ai.js';

export const DT = 1 / 60;
export const MAXE = 160, MAXPB = 700, MAXEB = 520, MAXPU = 320, MAXBEAM = 48;
export const PR = 0.5, PHURT = 0.38;
const TAU = Math.PI * 2;
const HC = 4; // spatial hash cell
const EF = ['type', 'x', 'y', 'vx', 'vy', 'hp', 'maxHp', 'r', 'spd', 'face', 'st', 'stT', 'aT', 'flash', 'slowT', 'burnT', 'burn', 'burnBy', 'elite', 'mod', 'armor', 'scale', 'spawnT', 'tx', 'ty', 'link', 'kids', 'parent', 'fuse', 'dashHit', 'id', 'sawT', 'knockX', 'knockY', 'hitBy', 'beam'];
const PF = ['x', 'y', 'vx', 'vy', 'hp', 'maxHp', 'alive', 'down', 'downT', 'reviveP', 'hurtT', 'dashT', 'dashCd', 'dashDx', 'dashDy', 'dashN', 'aimX', 'aimY', 'fireT', 'slot', 'gadgetCd', 'shieldT', 'shield', 'bubbleT', 'heat', 'laserOn', 'laserLen', 'hurtTotal', 'kills', 'safeX', 'safeY', 'second', 'regenAcc', 'prevDash', 'prevGadget', 'prevSwap', 'picked', 'rerolls', 'deaths', 'firing', 'moveX', 'moveY'];
const BF = ['on', 'kind', 'x', 'y', 'ang', 'len', 'w', 't', 'warn', 'live', 'dmg', 'src', 'instant', 'track', 'hit'];

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const angDiff = (a, b) => { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };
const q2 = (v) => Math.round(v * 100) / 100;
const q3 = (v) => Math.round(v * 1000) / 1000;

function newEnemy(i) {
  const e = { i, alive: false };
  for (const k of EF) e[k] = 0;
  e.link = -1; e.parent = -1; e.hitBy = -1; e.beam = -1;
  return e;
}
function newBeam() { const b = {}; for (const k of BF) b[k] = 0; b.src = -1; return b; }

export class RafficaSim {
  constructor(o = {}) {
    this.o = { seed: 1, arena: 'serra', mode: 'test', mission: null, players: [{}], diff: 'normale', twist: null, waves: 8, lvl: 0, pool: null, boss: null, weapons: null, scoreMul: 1, ...o };
    const M = typeof this.o.mission === 'number' ? MISSIONS.find((m) => m.id === this.o.mission) : this.o.mission;
    this.mission = M || null;
    if (M) { this.o.arena = M.arena; this.o.waves = M.waves; this.o.lvl = M.lvl; this.o.pool = M.pool; this.o.boss = M.boss || null; this.o.bosses = M.bosses || (M.boss ? [M.boss] : null); if (M.twist && !this.o.twist) this.o.twist = M.twist; if (M.weapons) this.o.weapons = M.weapons; }
    if (this.o.mode === 'sopravvivenza') this.o.waves = 0;
    this.A = ARENAS[this.o.arena] || ARENAS.serra;
    this.D = DIFFS[this.o.diff] || DIFFS.normale;
    this.twist = typeof this.o.twist === 'string' ? this.o.twist : this.o.twist?.id || null;
    this.speedK = this.twist === 'turbo' ? 1.35 : 1;
    this.scoreMul = (this.o.scoreMul || 1) * (this.twist === 'turbo' || this.twist === 'elite' ? 1.5 : this.twist === 'vetro' ? 2 : 1);
    this.rng = new Rng(this.o.seed);
    this.t = 0; this.tick = 0; this.state = 'intro'; this.stateT = 0; this.resume = 'play';
    this.wave = -1; this.waveT = 0; this.between = 0; this.waveTotal = this.o.waves; this.cleared = 0;
    this.score = 0; this.combo = 0; this.comboT = 0; this.maxCombo = 0; this.kills = 0; this.bossKills = 0;
    this.xp = 0; this.level = 0; this.xpNext = this.need(0); this.pending = 0; this.offers = [];
    this.slowT = 0; this.uid = 1; this.ev = []; this.result = null;
    // walls (+ the outer border) and hazards
    const A = this.A, W = A.W / 2, H = A.H / 2;
    this.walls = A.walls.map((w) => ({ ...w }));
    if (!A.round) this.walls.push({ x: 0, y: -H - 0.5, hw: W + 1, hh: 0.5, border: 1 }, { x: 0, y: H + 0.5, hw: W + 1, hh: 0.5, border: 1 }, { x: -W - 0.5, y: 0, hw: 0.5, hh: H + 1, border: 1 }, { x: W + 0.5, y: 0, hw: 0.5, hh: H + 1, border: 1 });
    this.barrels = A.barrels.map(([x, y]) => ({ x, y, hp: 20, alive: true, back: 0 }));
    // players
    const n = Math.max(1, Math.min(4, this.o.players.length));
    this.players = [];
    for (let i = 0; i < n; i++) this.players.push(this.newPlayer(i, this.o.players[i] || {}));
    this.coop = 1 + 0.6 * (n - 1);
    // pools
    this.E = Array.from({ length: MAXE }, (_, i) => newEnemy(i)); this.ne = 0;
    const F = (n2) => new Float64Array(n2), I = (n2) => new Int32Array(n2);
    this.pb = { n: 0, x: F(MAXPB), y: F(MAXPB), vx: F(MAXPB), vy: F(MAXPB), life: F(MAXPB), dmg: F(MAXPB), r: F(MAXPB), pierce: I(MAXPB), bounce: I(MAXPB), kind: I(MAXPB), owner: I(MAXPB), last: I(MAXPB), tgt: I(MAXPB), aoe: F(MAXPB), knock: F(MAXPB), crit: I(MAXPB) };
    this.eb = { n: 0, x: F(MAXEB), y: F(MAXEB), vx: F(MAXEB), vy: F(MAXEB), life: F(MAXEB), dmg: F(MAXEB), r: F(MAXEB), kind: I(MAXEB) };
    this.pu = { n: 0, x: F(MAXPU), y: F(MAXPU), k: I(MAXPU), v: I(MAXPU), life: F(MAXPU), vx: F(MAXPU), vy: F(MAXPU) };
    this.beams = Array.from({ length: MAXBEAM }, newBeam);
    this.turrets = []; this.mines = [];
    this.spawnQ = []; this.boss = null; this.booms = [];
    // spatial hash
    this.hx0 = -W - 4; this.hy0 = -H - 4; this.hcols = Math.ceil((A.W + 8) / HC); this.hrows = Math.ceil((A.H + 8) / HC);
    this.head = new Int32Array(this.hcols * this.hrows).fill(-1); this.next = new Int32Array(MAXE).fill(-1);
    this.nb = new Int32Array(MAXE);
    // flow field
    this.fcols = Math.ceil(A.W / CELL); this.frows = Math.ceil(A.H / CELL);
    const NC = this.fcols * this.frows;
    this.fblock = new Uint8Array(NC); this.fdist = new Int16Array(NC); this.fdx = new Float32Array(NC); this.fdy = new Float32Array(NC); this.fq = new Int32Array(NC); this.flowT = 0;
    for (let r = 0; r < this.frows; r++) for (let c = 0; c < this.fcols; c++) {
      const x = -W + (c + 0.5) * CELL, y = -H + (r + 0.5) * CELL;
      this.fblock[r * this.fcols + c] = this.solidAt(x, y, 0.45) || this.pitAt(x, y, 0.3) ? 1 : 0;
    }
    this.buildFlow();
    // perks that start the run with a card
    this.players.forEach((p) => { if (p.perks.partenza) this.applyCard(p, CARD_IDS[this.rng.int(0, CARD_IDS.length - 1)]); });
  }
  need(l) { return Math.round(7 + l * 5 + Math.pow(l, 1.6) * 1.3); }

  newPlayer(i, c) {
    const st = this.A.starts[i % this.A.starts.length];
    const perks = {}; for (const k of c.perks || []) perks[k] = 1;
    const w = WEAPONS[this.mission?.weapon] ? this.mission.weapon : WEAPONS[c.weapon] ? c.weapon : 'chiodi';
    const p = {
      i, bot: !!c.bot, autoAim: !!c.autoAim, assist: !!c.assist, shell: c.shell || 0, perks,
      weapons: [{ id: w, lv: perks.arsenale ? 2 : 1 }, null], gadget: GADGETS[c.gadget] ? c.gadget : 'torretta', cards: {},
      input: { mx: 0, my: 0, ax: 0, ay: 0, fire: false, dash: false, gadget: false, swap: false, pick: -1, auto: false, assist: false },
      offer: [],
    };
    for (const k of PF) p[k] = 0;
    Object.assign(p, { x: st[0], y: st[1], safeX: st[0], safeY: st[1], alive: 1, aimX: 0, aimY: -1, rerolls: perks.rilancio ? 1 : 0, second: perks.seconda ? 1 : 0, picked: 1 });
    this.recalc(p);
    p.hp = p.maxHp;
    return p;
  }
  // derived stats from cards + perks
  recalc(p) {
    const c = (k) => p.cards[k] || 0, P = p.perks;
    const old = p.maxHp || 0;
    p.maxHp = (this.twist === 'vetro' ? 40 : 100) + (P.corazza ? 20 : 0) + c('vita') * 25;
    if (old && p.maxHp > old) p.hp = Math.min(p.maxHp, p.hp + (p.maxHp - old));
    p.s = {
      rate: Math.pow(1.15, c('cadenza')), dmg: Math.pow(1.15, c('danno')) * (this.twist === 'vetro' ? 2 : 1) * (this.twist === 'rimbalzi' ? 0.8 : 1), pierce: c('perfora'), bounce: c('rimbalzo') + (this.twist === 'rimbalzi' ? 3 : 0),
      pick: 2.3 * (1 + c('magnete') * 0.5) * (P.calamita ? 1.3 : 1), shield: c('scudo'), dashDmg: c('scatto') * 45, crit: c('critico') * 0.1 + (P.innato ? 0.08 : 0),
      burn: c('fuoco') * 18, spd: 7.2 * (1 + c('passo') * 0.1), regen: c('rigenera') + (P.linfa ? 0.5 : 0), bspd: 1 + c('veloci') * 0.25, multi: c('multi'),
      boom: c('esplosivi') * 20, chill: c('gelo'), vamp: c('vampiro'), gcd: Math.pow(0.8, c('gadget')) * (P.attrezzi ? 0.8 : 1), dcd: Math.pow(0.8, c('dash')) * (P.molla ? 0.85 : 1),
      size: 1 + c('grosso') * 0.2, luck: c('fortuna'), thorns: c('spine') * 20, fury: c('furia') * 0.35, comboT: 2.5 + c('combo'), xp: P.bottino ? 1.1 : 1,
    };
    if (p.s.shield && !p.shield && !p.shieldT) p.shield = 1;
  }
  weapon(p) { return p.weapons[p.slot] || p.weapons[0]; }
  emit(k, x, y, extra) { const e = { k, x, y }; if (extra) Object.assign(e, extra); this.ev.push(e); return e; }

  // ---------------------------------------------------------------- geometry
  solidAt(x, y, pad = 0) {
    for (const w of this.walls) {
      if (w.round) { const dx = x - w.x, dy = y - w.y, rr = w.hw + pad; if (dx * dx + dy * dy < rr * rr) return true; }
      else if (Math.abs(x - w.x) < w.hw + pad && Math.abs(y - w.y) < w.hh + pad) return true;
    }
    if (this.A.round) return x * x + y * y > (this.A.round - pad) * (this.A.round - pad);
    return false;
  }
  pitAt(x, y, shrink = 0.25) { for (const p of this.A.pits) if (Math.abs(x - p.x) < p.hw - shrink && Math.abs(y - p.y) < p.hh - shrink) return true; return false; }
  // push a circle out of the walls; returns 1 when it touched something (normal in this._nx/_ny)
  collide(o, r) {
    let hit = 0;
    for (const w of this.walls) {
      if (w.round) {
        const dx = o.x - w.x, dy = o.y - w.y, rr = w.hw + r, d2 = dx * dx + dy * dy;
        if (d2 < rr * rr) { const d = Math.sqrt(d2) || 0.001; o.x = w.x + (dx / d) * rr; o.y = w.y + (dy / d) * rr; this._nx = dx / d; this._ny = dy / d; hit = 1; }
        continue;
      }
      const dx = o.x - w.x, dy = o.y - w.y, px = w.hw + r - Math.abs(dx), py = w.hh + r - Math.abs(dy);
      if (px <= 0 || py <= 0) continue;
      // corner: use the rounded distance so circles slide around corners
      const cx = clamp(dx, -w.hw, w.hw), cy = clamp(dy, -w.hh, w.hh), ex = dx - cx, ey = dy - cy, ed = ex * ex + ey * ey;
      if (ed > 0 && (Math.abs(dx) > w.hw && Math.abs(dy) > w.hh)) {
        if (ed >= r * r) continue;
        const d = Math.sqrt(ed); o.x = w.x + cx + (ex / d) * r; o.y = w.y + cy + (ey / d) * r; this._nx = ex / d; this._ny = ey / d; hit = 1; continue;
      }
      if (px < py) { o.x += dx < 0 ? -px : px; this._nx = dx < 0 ? -1 : 1; this._ny = 0; } else { o.y += dy < 0 ? -py : py; this._nx = 0; this._ny = dy < 0 ? -1 : 1; }
      hit = 1;
    }
    if (this.A.round) {
      const R = this.A.round - r, d2 = o.x * o.x + o.y * o.y;
      if (d2 > R * R) { const d = Math.sqrt(d2); o.x = (o.x / d) * R; o.y = (o.y / d) * R; this._nx = -o.x / d; this._ny = -o.y / d; hit = 1; }
    }
    return hit;
  }
  // distance along a ray to the first wall (max if none)
  ray(x, y, dx, dy, max) {
    let best = max;
    for (const w of this.walls) {
      if (w.round) {
        const fx = x - w.x, fy = y - w.y, b = fx * dx + fy * dy, c = fx * fx + fy * fy - w.hw * w.hw, disc = b * b - c;
        if (disc >= 0) { const t = -b - Math.sqrt(disc); if (t > 0 && t < best) best = t; }
        continue;
      }
      let t0 = 0, t1 = best;
      if (Math.abs(dx) < 1e-9) { if (Math.abs(x - w.x) > w.hw) continue; } else { let a = (w.x - w.hw - x) / dx, b = (w.x + w.hw - x) / dx; if (a > b) { const s = a; a = b; b = s; } t0 = Math.max(t0, a); t1 = Math.min(t1, b); }
      if (Math.abs(dy) < 1e-9) { if (Math.abs(y - w.y) > w.hh) continue; } else { let a = (w.y - w.hh - y) / dy, b = (w.y + w.hh - y) / dy; if (a > b) { const s = a; a = b; b = s; } t0 = Math.max(t0, a); t1 = Math.min(t1, b); }
      if (t0 <= t1 && t0 > 0 && t0 < best) best = t0;
    }
    if (this.A.round) { const R = this.A.round, b = x * dx + y * dy, c = x * x + y * y - R * R, disc = b * b - c; if (disc >= 0) { const t = -b + Math.sqrt(disc); if (t > 0 && t < best) best = t; } }
    return best;
  }
  // no wall between (x, y) and something of radius r at (tx, ty)
  sees(x, y, tx, ty, r = 0) { const dx = tx - x, dy = ty - y, d = Math.hypot(dx, dy); return d < 1e-6 || this.ray(x, y, dx / d, dy / d, d) >= d - r; }
  // squared distance from a point to a segment (x, y) + (dx, dy) * [0, len]
  segD2(px, py, x, y, dx, dy, len) { let t = (px - x) * dx + (py - y) * dy; t = t < 0 ? 0 : t > len ? len : t; const ex = x + dx * t - px, ey = y + dy * t - py; return ex * ex + ey * ey; }

  // ---------------------------------------------------------------- flow field (multi-source BFS from the players)
  buildFlow() {
    const C = this.fcols, R = this.frows, D = this.fdist, Q = this.fq, B = this.fblock, W = this.A.W / 2, H = this.A.H / 2;
    D.fill(-1);
    let qh = 0, qt = 0;
    for (const p of this.players) {
      if (!p.alive || p.down) continue;
      const c = clamp(Math.floor((p.x + W) / CELL), 0, C - 1), r = clamp(Math.floor((p.y + H) / CELL), 0, R - 1), k = r * C + c;
      if (D[k] < 0) { D[k] = 0; Q[qt++] = k; }
    }
    while (qh < qt) {
      const k = Q[qh++], c = k % C, r = (k - c) / C, d = D[k] + 1;
      if (c > 0 && D[k - 1] < 0 && !B[k - 1]) { D[k - 1] = d; Q[qt++] = k - 1; }
      if (c < C - 1 && D[k + 1] < 0 && !B[k + 1]) { D[k + 1] = d; Q[qt++] = k + 1; }
      if (r > 0 && D[k - C] < 0 && !B[k - C]) { D[k - C] = d; Q[qt++] = k - C; }
      if (r < R - 1 && D[k + C] < 0 && !B[k + C]) { D[k + C] = d; Q[qt++] = k + C; }
    }
    for (let k = 0; k < C * R; k++) {
      this.fdx[k] = 0; this.fdy[k] = 0;
      if (D[k] <= 0) continue;
      const c = k % C, r = (k - c) / C; let best = D[k], bx = 0, by = 0;
      for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
        if (!ox && !oy) continue; const cc = c + ox, rr = r + oy; if (cc < 0 || rr < 0 || cc >= C || rr >= R) continue;
        const j = rr * C + cc; if (D[j] < 0) continue;
        if (ox && oy && (B[r * C + cc] || B[rr * C + c])) continue; // no corner cutting
        const v = D[j] + (ox && oy ? 0.41 : 0); if (v < best) { best = v; bx = ox; by = oy; }
      }
      const l = Math.hypot(bx, by) || 1; this.fdx[k] = bx / l; this.fdy[k] = by / l;
    }
  }
  flowDir(x, y, out) {
    const C = this.fcols, c = clamp(Math.floor((x + this.A.W / 2) / CELL), 0, C - 1), r = clamp(Math.floor((y + this.A.H / 2) / CELL), 0, this.frows - 1), k = r * C + c;
    out[0] = this.fdx[k]; out[1] = this.fdy[k]; return this.fdist[k];
  }

  // ---------------------------------------------------------------- spatial hash of enemies
  rehash() {
    this.head.fill(-1);
    const E = this.E;
    for (let i = 0; i < MAXE; i++) {
      const e = E[i]; if (!e.alive) continue;
      const c = clamp(Math.floor((e.x - this.hx0) / HC), 0, this.hcols - 1), r = clamp(Math.floor((e.y - this.hy0) / HC), 0, this.hrows - 1), k = r * this.hcols + c;
      this.next[i] = this.head[k]; this.head[k] = i;
    }
  }
  // indices of enemies whose cell is within rad of (x, y): fills this.nb, returns the count
  near(x, y, rad) {
    const c0 = clamp(Math.floor((x - rad - this.hx0) / HC), 0, this.hcols - 1), c1 = clamp(Math.floor((x + rad - this.hx0) / HC), 0, this.hcols - 1);
    const r0 = clamp(Math.floor((y - rad - this.hy0) / HC), 0, this.hrows - 1), r1 = clamp(Math.floor((y + rad - this.hy0) / HC), 0, this.hrows - 1);
    let n = 0;
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) for (let i = this.head[r * this.hcols + c]; i >= 0; i = this.next[i]) this.nb[n++] = i;
    return n;
  }
  // the nearest Guasto (inside the cone, if any); see = only those no wall hides
  nearestEnemy(x, y, max, cone = null, see = false) {
    let best = -1, bd = max * max;
    const n = this.near(x, y, max);
    for (let j = 0; j < n; j++) {
      const e = this.E[this.nb[j]]; if (e.spawnT > 0) continue;
      const dx = e.x - x, dy = e.y - y, d2 = dx * dx + dy * dy;
      if (d2 >= bd) continue;
      if (cone && (dx * cone[0] + dy * cone[1]) < Math.sqrt(d2) * cone[2]) continue;
      if (see && !this.sees(x, y, e.x, e.y, e.r)) continue;
      bd = d2; best = e.i;
    }
    return best;
  }

  // ---------------------------------------------------------------- spawning
  spawnEnemy(type, x, y, elite = false, mod = null, delay = 0.7) {
    if (this.ne >= MAXE) return null;
    let e = null; for (let i = 0; i < MAXE; i++) if (!this.E[i].alive) { e = this.E[i]; break; }
    if (!e) return null;
    const T = ENEMIES[type], ti = ENEMY_IDS.indexOf(type), i = e.i;
    for (const k of EF) e[k] = 0;
    e.i = i; e.alive = true; e.type = ti; e.id = this.uid++; e.link = -1; e.parent = -1; e.hitBy = -1; e.beam = -1;
    e.x = x; e.y = y; e.scale = elite ? 1.6 : 1; e.r = T.r * e.scale; e.elite = elite ? 1 : 0; e.mod = mod ? Object.keys(ELITE_MODS).indexOf(mod) + 1 : 0;
    const hpk = this.D.hp * (1 + 0.25 * (this.players.length - 1)) * (this.twist === 'sciame' ? 0.5 : 1) * (1 + (this.o.lvl || 0) * 0.04 + Math.max(0, this.wave) * 0.015);
    e.maxHp = e.hp = Math.round(T.hp * hpk * (elite ? 3.6 : 1));
    e.spd = T.spd * (mod === 'veloce' ? ELITE_MODS.veloce.spd : 1);
    e.armor = mod === 'corazzato' ? ELITE_MODS.corazzato.armor : 0;
    e.spawnT = delay; e.aT = 1 + this.rng.next() * 1.5; e.face = this.rng.next() * TAU;
    this.ne++;
    this.emit('spawn', x, y, { t: ti, elite: e.elite, delay });
    return e;
  }
  killEnemy(e, by = -1, quiet = false) {
    if (!e.alive) return;
    e.alive = false; this.ne--;
    if (e.beam >= 0) { this.beams[e.beam].on = 0; e.beam = -1; }
    const T = ENEMIES[ENEMY_IDS[e.type]];
    for (const q of this.E) if (q.alive && q.parent === e.i) q.parent = -1;
    if (e.parent >= 0 && this.E[e.parent].alive) this.E[e.parent].kids--;
    if (quiet) return;
    this.kills++;
    this.combo++; this.maxCombo = Math.max(this.maxCombo, this.combo);
    const p = by >= 0 ? this.players[by] : null;
    this.comboT = p ? p.s.comboT : 2.5;
    if (p) { p.kills++; if (p.s.vamp && p.alive && !p.down) p.hp = Math.min(p.maxHp, p.hp + p.s.vamp); }
    const pts = Math.round(T.score * (e.elite ? 5 : 1) * this.mult() * this.scoreMul);
    this.score += pts;
    this.emit('kill', e.x, e.y, { t: e.type, elite: e.elite, by, pts, r: e.r, mult: this.mult() });
    // drops: bulloni (xp), sometimes a weapon crate or a medkit
    const luck = p ? p.s.luck : 0;
    let xp = T.xp * (e.elite ? 6 : 1) * (luck && this.rng.chance(0.25 * luck) ? 2 : 1);
    while (xp > 0) { const v = xp >= 5 ? 5 : xp >= 2 ? 2 : 1; this.drop(0, e.x + (this.rng.next() - 0.5) * 0.8, e.y + (this.rng.next() - 0.5) * 0.8, v); xp -= v; }
    if (e.elite || this.rng.chance(0.022 + luck * 0.015)) this.drop(1, e.x, e.y, this.crateWeapon());
    else if (this.rng.chance(0.018)) this.drop(2, e.x, e.y, 25);
    if (p && p.s.boom) this.explode(e.x, e.y, 1.7 * p.s.size, p.s.boom, 0, by, 1);
    if (ENEMY_IDS[e.type] === 'botto') this.explode(e.x, e.y, 2.5, 40, 26 * this.D.dmg, -1, 2);
    if (e.mod === 3) for (let k = 0; k < 3; k++) { const a = (k / 3) * TAU; this.spawnEnemy('rotella', e.x + Math.cos(a) * 0.8, e.y + Math.sin(a) * 0.8, false, null, 0.15); }
  }
  crateWeapon() {
    const list = this.o.weapons?.length ? this.o.weapons : WEAPON_IDS;
    if (this.o.mode === 'giornaliera') return WEAPON_IDS.indexOf(this.players[0].weapons[0].id);
    return WEAPON_IDS.indexOf(list[this.rng.int(0, list.length - 1)]);
  }
  drop(k, x, y, v) {
    const P = this.pu; if (P.n >= MAXPU) return;
    const i = P.n++; P.x[i] = x; P.y[i] = y; P.k[i] = k; P.v[i] = v; P.life[i] = k === 0 ? 22 : 20; P.vx[i] = 0; P.vy[i] = 0;
  }
  mult() { return 1 + Math.min(4, Math.floor(this.combo / 8) * 0.5); }

  // ---------------------------------------------------------------- damage
  hurtEnemy(e, dmg, by, o = null) {
    if (!e.alive || e.spawnT > 0) return false;
    if (e.armor) dmg *= 1 - e.armor;
    let crit = false;
    const p = by >= 0 ? this.players[by] : null;
    if (p && o?.canCrit && p.s.crit && this.rng.chance(p.s.crit)) { dmg *= 2; crit = true; }
    e.hp -= dmg; e.flash = 0.09; e.hitBy = by;
    if (o) {
      if (o.kx) { const k = o.kx / (e.elite ? 3 : 1) / (ENEMY_IDS[e.type] === 'nido' ? 1e9 : 1); e.knockX += k; e.knockY += o.ky / (e.elite ? 3 : 1) / (ENEMY_IDS[e.type] === 'nido' ? 1e9 : 1); }
      if (p && o.status) { if (p.s.burn) { e.burnT = 2; e.burn = p.s.burn; e.burnBy = by; } if (p.s.chill) e.slowT = 1.5; }
    }
    if (crit) this.emit('crit', e.x, e.y, { dmg: Math.round(dmg) });
    if (e.hp <= 0) { this.killEnemy(e, by); return true; }
    return false;
  }
  hurtPlayer(p, dmg, sx, sy, src = 0) {
    if (!p.alive || p.down || p.hurtT > 0 || p.dashT > 0 || this.state === 'won') return false;
    if (p.shield) { p.shield = 0; p.shieldT = Math.max(4, 12 - (p.s.shield - 1) * 2); p.hurtT = 0.5; this.emit('shield', p.x, p.y, { p: p.i }); return false; }
    dmg *= this.D.dmg * (this.twist === 'vetro' ? 1 : 1);
    p.hp -= dmg; p.hurtTotal += dmg; p.hurtT = 0.85;
    const dx = p.x - sx, dy = p.y - sy, d = Math.hypot(dx, dy) || 1;
    p.vx += (dx / d) * 9; p.vy += (dy / d) * 9;
    this.emit('hurt', p.x, p.y, { p: p.i, dmg, src });
    if (p.hp <= 0) {
      if (p.second) { p.second = 0; p.hp = p.maxHp * 0.5; p.hurtT = 2; this.emit('second', p.x, p.y, { p: p.i }); this.explode(p.x, p.y, 4, 60, 0, p.i, 3); return true; }
      p.hp = 0; p.deaths++;
      if (this.players.length > 1) { p.down = 1; p.downT = 0; p.reviveP = 0; p.laserOn = 0; this.emit('down', p.x, p.y, { p: p.i }); }
      else { p.alive = 0; this.emit('dead', p.x, p.y, { p: p.i }); }
      this.checkLost();
    }
    return true;
  }
  checkLost() {
    if (this.players.some((q) => q.alive && !q.down)) return;
    this.finish(false);
  }
  // explosions are queued and resolved by flushBooms(): they run inside loops over this.nb (the shared
  // neighbour buffer) and may chain, so they never run in the middle of another query
  explode(x, y, r, dmgE, dmgP, by, kind = 0) { this.booms.push([x, y, r, dmgE, dmgP, by, kind]); }
  flushBooms() {
    let guard = 0;
    while (this.booms.length && guard++ < 200) { const b = this.booms.shift(); this.boom(b[0], b[1], b[2], b[3], b[4], b[5], b[6]); }
    this.booms.length = 0;
  }
  boom(x, y, r, dmgE, dmgP, by, kind) {
    this.emit('boom', x, y, { r, kind });
    const n = this.near(x, y, r + 1.6);
    for (let j = 0; j < n; j++) {
      const e = this.E[this.nb[j]]; if (!e.alive) continue;
      const dx = e.x - x, dy = e.y - y, d = Math.hypot(dx, dy);
      if (d > r + e.r) continue;
      if (ENEMY_IDS[e.type] === 'botto' && !e.fuse) { e.fuse = 0.12; continue; } // chain with a little delay
      const k = d > 0.01 ? 6 / d : 0;
      this.hurtEnemy(e, dmgE * (1 - 0.4 * Math.min(1, d / r)), by, { kx: dx * k, ky: dy * k });
    }
    if (this.boss && this.boss.hp > 0) { const B = this.boss, d = Math.hypot(B.x - x, B.y - y); if (d < r + B.r) bossHurt(this, B, dmgE * 0.6, by); }
    if (dmgP > 0) for (const p of this.players) { if (Math.hypot(p.x - x, p.y - y) < r + PHURT) this.hurtPlayer(p, dmgP, x, y, 2); }
    for (const b of this.barrels) if (b.alive && Math.hypot(b.x - x, b.y - y) < r + 0.5 && b.hp > 0) { b.hp = 0; b.fuse = 0.1; }
  }

  // ---------------------------------------------------------------- the tick
  step(dt = DT, inputs = null) {
    this.ev.length = this.ev.length > 400 ? 0 : this.ev.length;
    if (inputs) for (let i = 0; i < this.players.length; i++) if (inputs[i]) Object.assign(this.players[i].input, inputs[i]);
    this.tick++;
    if (this.state === 'won' || this.state === 'lost') { this.stateT += dt; return; }
    if (this.state === 'choose') { this.updateChoose(); return; }
    this.t += dt; this.stateT += dt;
    const sdt = dt * this.speedK;
    if (this.state === 'intro') {
      this.updatePlayers(sdt);
      if (this.stateT >= 2) { this.state = 'play'; this.stateT = 0; this.nextWave(); }
      return;
    }
    this.updateDirector(sdt);
    this.updatePlayers(sdt);
    this.flowT -= sdt; if (this.A.flow && this.flowT <= 0) { this.flowT = 0.5; this.buildFlow(); }
    this.rehash();
    const slow = this.slowT > 0 ? 0.5 : 1; if (this.slowT > 0) this.slowT -= sdt;
    for (let i = 0; i < MAXE; i++) { const e = this.E[i]; if (e.alive) updateEnemy(this, e, sdt, slow); }
    if (this.boss) updateBoss(this, this.boss, sdt, slow);
    this.flushBooms();
    this.separate();
    this.rehash();
    this.updateHazards(sdt);
    this.updateBeams(sdt);
    this.updateGadgets(sdt);
    this.updatePlayerBullets(sdt);
    this.flushBooms();
    this.updateEnemyBullets(sdt * slow);
    this.updatePickups(sdt);
    this.updateBarrels(sdt);
    this.flushBooms();
    if (this.comboT > 0) { this.comboT -= sdt; if (this.comboT <= 0) { if (this.combo >= 8) this.emit('combo-lost', 0, 0, { n: this.combo }); this.combo = 0; } }
    if (this.pending > 0 && (this.state === 'play' || this.state === 'boss')) this.enterChoose();
  }

  // ---------------------------------------------------------------- waves
  nextWave() {
    this.wave++; this.waveT = 0;
    const total = this.waveTotal;
    if (total && this.wave >= total) { this.finish(true); return; }
    const bossId = this.bossFor(this.wave), isBoss = !!bossId;
    this.spawnQ.length = 0;
    if (isBoss) {
      this.state = 'boss';
      this.bossIntro = 2.2;
      this.emit('boss-in', 0, 0, { id: bossId });
    } else {
      const spec = waveSpec(this.o.arena, this.wave, this.o.seed, this.players.length, { pool: this.o.pool, lvl: this.o.mode === 'sopravvivenza' ? Math.min(14, Math.floor(this.wave / 2)) : (this.o.lvl || 0) + Math.floor(this.wave / 4), diff: this.D, twist: this.twist, warm: this.mission?.id === 1 ? 1 : 2, survival: this.o.mode === 'sopravvivenza' });
      for (const g of spec.groups) {
        const gate = this.A.gates[g.gate];
        for (let k = 0; k < g.count; k++) this.spawnQ.push({ t: g.delay + k * 0.16, type: g.type, x: gate[0] + (this.rng.next() - 0.5) * 2.2, y: gate[1] + (this.rng.next() - 0.5) * 2.2, elite: g.elite, mod: g.mod });
      }
      this.spawnQ.sort((a, b) => a.t - b.t);
      this.emit('wave', 0, 0, { n: this.wave + 1, total, elite: spec.elite });
    }
    // fallen players come back between waves
    for (const p of this.players) if (!p.alive || p.down) { if (this.players.some((q) => q.alive && !q.down)) { const a = this.players.find((q) => q.alive && !q.down); p.alive = 1; p.down = 0; p.hp = p.maxHp * 0.4; p.x = a.x + 1; p.y = a.y; this.collide(p, PR); p.hurtT = 2; this.emit('revive', p.x, p.y, { p: p.i }); } }
  }
  // the boss fought on wave w (the last waves of a boss mission; "Doppio boss" has two in a row), else null
  bossFor(w) {
    const bl = this.o.bosses || (this.o.boss ? [this.o.boss] : []), total = this.waveTotal;
    return bl.length && total && w >= total - bl.length ? bl[w - (total - bl.length)] : null;
  }
  updateDirector(dt) {
    if (this.between > 0) { this.between -= dt; if (this.between <= 0) this.nextWave(); return; }
    this.waveT += dt;
    if (this.state === 'boss' && this.bossIntro > 0) { this.bossIntro -= dt; if (this.bossIntro <= 0) startBoss(this, this.bossFor(this.wave)); }
    // spawn what is due (a full pool delays the rest)
    while (this.spawnQ.length && this.spawnQ[0].t <= this.waveT) {
      if (this.ne >= MAXE - 4) break;
      const s = this.spawnQ.shift();
      const o = { x: s.x, y: s.y }; this.collide(o, 0.6);
      this.spawnEnemy(s.type, o.x, o.y, s.elite, s.mod);
    }
    // stragglers overheat after a long wave, so a stuck Guasto never blocks the run
    if (this.waveT > 80 && !this.spawnQ.length) for (const e of this.E) if (e.alive) { e.hp -= e.maxHp * 0.05 * dt; if (e.hp <= 0) this.killEnemy(e, -1); }
    const bossAlive = this.boss && this.boss.hp > 0;
    if (!this.spawnQ.length && this.ne === 0 && !bossAlive && !(this.state === 'boss' && this.bossIntro > 0)) {
      this.cleared = this.wave + 1;
      const last = this.waveTotal && this.wave >= this.waveTotal - 1;
      this.emit('clear', 0, 0, { n: this.wave + 1, last });
      if (last) { this.finish(true); return; }
      this.state = 'play'; this.boss = null;
      this.between = 2.4;
      this.score += Math.round(100 * (this.wave + 1) * this.scoreMul);
    }
  }
  finish(won) {
    if (this.state === 'won' || this.state === 'lost') return;
    this.state = won ? 'won' : 'lost'; this.stateT = 0;
    for (const p of this.players) p.laserOn = 0;
    const hurt = this.players.reduce((a, p) => a + p.hurtTotal, 0) / this.players.length;
    this.result = { won, score: Math.round(this.score), kills: this.kills, waves: this.cleared, time: Math.round(this.t), hurt: Math.round(hurt), maxCombo: this.maxCombo, bossKills: this.bossKills, level: this.level, players: this.players.map((p) => ({ kills: p.kills, hurt: Math.round(p.hurtTotal), deaths: p.deaths, weapon: this.weapon(p).id, lv: this.weapon(p).lv, cards: { ...p.cards } })) };
    this.emit(won ? 'won' : 'lost', 0, 0, {});
  }

  // ---------------------------------------------------------------- level-up cards
  enterChoose() {
    if (this.state === 'choose') return;
    this.resume = this.state; this.state = 'choose'; this.stateT = 0;
    for (const p of this.players) { p.offer = this.rollOffer(p); p.picked = 0; p.input.pick = -1; p.laserOn = 0; }
    this.emit('levelup', 0, 0, { level: this.level });
  }
  rollOffer(p) {
    const n = p.perks.scelta ? 4 : 3, pool = CARD_IDS.filter((k) => (p.cards[k] || 0) < CARDS[k].max), out = [];
    while (out.length < n && pool.length) out.push(pool.splice(this.rng.int(0, pool.length - 1), 1)[0]);
    return out;
  }
  updateChoose() {
    for (const p of this.players) {
      if (p.picked) continue;
      const k = p.input.pick;
      if (k === 9 && p.rerolls > 0) { p.rerolls--; p.offer = this.rollOffer(p); p.input.pick = -1; this.emit('reroll', p.x, p.y, { p: p.i }); continue; }
      if (k >= 0 && k < p.offer.length) { this.applyCard(p, p.offer[k]); p.picked = 1; this.emit('pick', p.x, p.y, { p: p.i, card: p.offer[k] }); }
      else if (!p.offer.length) p.picked = 1;
    }
    if (this.players.every((p) => p.picked)) {
      this.pending--;
      for (const p of this.players) p.input.pick = -1;
      if (this.pending > 0) { for (const p of this.players) { p.offer = this.rollOffer(p); p.picked = 0; } this.emit('levelup', 0, 0, { level: this.level }); return; }
      this.state = this.resume; this.stateT = 0;
      for (const p of this.players) if (p.alive && !p.down) p.hurtT = Math.max(p.hurtT, 0.8);
    }
  }
  applyCard(p, id) {
    if (!CARDS[id]) return;
    p.cards[id] = (p.cards[id] || 0) + 1;
    this.recalc(p);
    if (id === 'vita') p.hp = p.maxHp;
  }

  // ---------------------------------------------------------------- players
  updatePlayers(dt) {
    const n = this.players.length;
    for (const p of this.players) {
      if (!p.alive) continue;
      const I = p.input;
      if (p.down) {
        p.downT += dt; p.vx *= 0.8; p.vy *= 0.8;
        // a teammate standing close revives
        let near = false; for (const q of this.players) if (q !== p && q.alive && !q.down && Math.hypot(q.x - p.x, q.y - p.y) < 1.9) near = true;
        if (near) { p.reviveP += dt; if (p.reviveP >= 2) { p.down = 0; p.hp = p.maxHp * 0.4; p.hurtT = 1.5; this.emit('revive', p.x, p.y, { p: p.i }); } } else p.reviveP = Math.max(0, p.reviveP - dt * 0.5);
        if (p.down && p.downT > 30) { p.down = 0; p.alive = 0; this.emit('dead', p.x, p.y, { p: p.i }); this.checkLost(); }
        continue;
      }
      // timers
      if (p.hurtT > 0) p.hurtT -= dt;
      if (p.dashCd > 0) p.dashCd -= dt;
      if (p.gadgetCd > 0) p.gadgetCd -= dt;
      if (p.bubbleT > 0) p.bubbleT -= dt;
      if (p.shieldT > 0) { p.shieldT -= dt; if (p.shieldT <= 0) { p.shieldT = 0; if (p.s.shield) { p.shield = 1; this.emit('shield-up', p.x, p.y, { p: p.i }); } } }
      if (p.s.regen && p.hp < p.maxHp) p.hp = Math.min(p.maxHp, p.hp + p.s.regen * dt);
      // movement
      let mx = I.mx || 0, my = I.my || 0; const ml = Math.hypot(mx, my); if (ml > 1) { mx /= ml; my /= ml; }
      p.moveX = mx; p.moveY = my;
      const dashE = I.dash && !p.prevDash; p.prevDash = I.dash ? 1 : 0;
      if (dashE && p.dashCd <= 0 && this.state !== 'intro') {
        let dx = mx, dy = my; if (Math.hypot(dx, dy) < 0.2) { dx = p.aimX; dy = p.aimY; }
        const l = Math.hypot(dx, dy) || 1; p.dashDx = dx / l; p.dashDy = dy / l; p.dashT = 0.17; p.dashCd = 1.2 * p.s.dcd; p.dashN++;
        this.emit('dash', p.x, p.y, { p: p.i, dx: p.dashDx, dy: p.dashDy });
      }
      if (p.dashT > 0) {
        p.dashT -= dt; p.vx = p.dashDx * 24; p.vy = p.dashDy * 24;
        if (p.s.dashDmg) { const k = this.near(p.x, p.y, 2); for (let j = 0; j < k; j++) { const e = this.E[this.nb[j]]; if (e.alive && e.dashHit !== p.dashN * 4 + p.i && Math.hypot(e.x - p.x, e.y - p.y) < e.r + 0.7) { e.dashHit = p.dashN * 4 + p.i; this.hurtEnemy(e, p.s.dashDmg, p.i, { kx: p.dashDx * 8, ky: p.dashDy * 8 }); } } }
        if (p.dashT <= 0) p.hurtT = Math.max(p.hurtT, 0.12);
      } else {
        const sp = p.s.spd * (p.laserOn ? 0.72 : 1), k = Math.min(1, dt * 16);
        p.vx += (mx * sp - p.vx) * k; p.vy += (my * sp - p.vy) * k;
      }
      p.x += p.vx * dt; p.y += p.vy * dt;
      this.collide(p, PR);
      // pits: fall, take damage, back to the last safe spot
      if (this.A.pits.length && p.dashT <= 0 && this.pitAt(p.x, p.y, 0.3)) {
        this.emit('fall', p.x, p.y, { p: p.i });
        p.x = p.safeX; p.y = p.safeY; p.vx = p.vy = 0;
        const was = p.hurtT; p.hurtT = 0; this.hurtPlayer(p, 15, p.x, p.y + 0.01, 3); p.hurtT = Math.max(p.hurtT, was, 1);
      } else if (!this.pitAt(p.x, p.y, -0.6)) { p.safeX = p.x; p.safeY = p.y; }
      // aim
      let ax = I.ax || 0, ay = I.ay || 0, al = Math.hypot(ax, ay), fire = !!I.fire;
      if (al > 0.15) { ax /= al; ay /= al; } else { ax = 0; ay = 0; }
      if (!ax && !ay && (p.autoAim || p.bot || I.auto)) {
        const t = this.autoTarget(p, 13);
        if (t) { ax = t[0]; ay = t[1]; fire = true; }
      } else if ((ax || ay) && (p.assist || I.assist)) {
        const t = this.autoTarget(p, 15, [ax, ay, Math.cos(0.21)]);
        if (t) { ax = t[0]; ay = t[1]; }
      }
      if (ax || ay) { p.aimX = ax; p.aimY = ay; } // no aim: keep the last direction
      if (this.state === 'intro') fire = false;
      if (WEAPONS[this.weapon(p).id] === WEAPONS.droni && this.ne > 0) fire = fire || this.nearestEnemy(p.x, p.y, 13) >= 0;
      p.firing = fire ? 1 : 0;
      this.fireWeapon(p, fire, dt);
      // gadget / swap
      const gE = I.gadget && !p.prevGadget; p.prevGadget = I.gadget ? 1 : 0;
      if (gE && p.gadgetCd <= 0 && this.state !== 'intro') this.useGadget(p);
      const sE = I.swap && !p.prevSwap; p.prevSwap = I.swap ? 1 : 0;
      if (sE && p.weapons[1]) { p.slot = 1 - p.slot; p.fireT = Math.max(p.fireT, 0.1); p.heat = 0; this.emit('swap', p.x, p.y, { p: p.i, w: this.weapon(p).id }); }
    }
    // co-op leash: nobody wanders off the shared screen
    if (n > 1) {
      let cx = 0, cy = 0, m = 0; for (const p of this.players) if (p.alive) { cx += p.x; cy += p.y; m++; }
      if (m > 1) { cx /= m; cy /= m; for (const p of this.players) { if (!p.alive || p.down) continue; const dx = p.x - cx, dy = p.y - cy, d = Math.hypot(dx, dy), L = 11; if (d > L) { p.x = cx + (dx / d) * L; p.y = cy + (dy / d) * L; this.collide(p, PR); } } }
    }
  }
  autoTarget(p, max, cone) {
    // a target in the open comes first: only drones and the arc reach behind the walls
    const B = this.boss, id = this.weapon(p).id, walls = id !== 'droni' && id !== 'arco';
    let best = walls ? this.nearestEnemy(p.x, p.y, max, cone, true) : -1, tx = 0, ty = 0;
    const open = best >= 0; if (!open) best = this.nearestEnemy(p.x, p.y, max, cone);
    if (best >= 0) { tx = this.E[best].x; ty = this.E[best].y; }
    if (B && B.hp > 0 && B.vis && walls && !open && best >= 0 && Math.hypot(B.x - p.x, B.y - p.y) < max + B.r && this.sees(p.x, p.y, B.x, B.y, B.r)) best = -1; // the boss in sight beats a Guasto in hiding
    if (B && B.hp > 0 && B.vis) {
      const d = Math.hypot(B.x - p.x, B.y - p.y);
      if (d < max + B.r && (best < 0 || d - B.r < Math.hypot(tx - p.x, ty - p.y))) { if (!cone || ((B.x - p.x) * cone[0] + (B.y - p.y) * cone[1]) >= d * cone[2]) { best = 999; tx = B.x; ty = B.y; } }
    }
    if (best < 0) return null;
    const dx = tx - p.x, dy = ty - p.y, l = Math.hypot(dx, dy) || 1;
    this._aim[0] = dx / l; this._aim[1] = dy / l; return this._aim;
  }
  _aim = [0, 0];

  // ---------------------------------------------------------------- weapons
  fireWeapon(p, fire, dt) {
    const w = this.weapon(p), W = WEAPONS[w.id], lv = w.lv - 1, s = p.s;
    const fury = s.fury && p.hp < p.maxHp * 0.4 ? 1 + s.fury : 1;
    if (w.id === 'laser') {
      p.laserOn = fire ? 1 : 0;
      if (!fire) { p.heat = Math.max(0, p.heat - dt * 1.5); return; }
      p.heat = Math.min(1, p.heat + dt / W.ramp * fury * s.rate);
      const len = this.ray(p.x, p.y, p.aimX, p.aimY, W.len[lv] * s.bspd);
      p.laserLen = len;
      const dps = W.dps[lv] * s.dmg * (0.35 + 0.65 * p.heat) * fury, wd = 0.35 * s.size;
      const n = this.near(p.x + p.aimX * len * 0.5, p.y + p.aimY * len * 0.5, len * 0.5 + 2);
      for (let j = 0; j < n; j++) {
        const e = this.E[this.nb[j]]; if (!e.alive) continue;
        const rr = e.r + wd; if (this.segD2(e.x, e.y, p.x, p.y, p.aimX, p.aimY, len) < rr * rr) this.hurtEnemy(e, dps * dt, p.i, { status: this.tick % 20 === 0 });
      }
      const B = this.boss; if (B && B.hp > 0) { if (this.segD2(B.x, B.y, p.x, p.y, p.aimX, p.aimY, len) < (B.r + wd) ** 2) bossHurt(this, B, dps * dt, p.i); for (const d of B.decoys || []) if (d.on && this.segD2(d.x, d.y, p.x, p.y, p.aimX, p.aimY, len) < (B.r + wd) ** 2) { d.hp -= dps * dt; if (d.hp <= 0) { d.on = 0; this.emit('decoy', d.x, d.y, {}); } } }
      for (const b of this.barrels) if (b.alive && b.hp > 0 && this.segD2(b.x, b.y, p.x, p.y, p.aimX, p.aimY, len) < 0.5) { b.hp -= dps * dt; if (b.hp <= 0) b.fuse = 0.05; }
      return;
    }
    p.laserOn = 0;
    p.fireT -= dt;
    if (!fire) { if (p.fireT < 0) p.fireT = 0; return; }
    let guard = 0;
    while (p.fireT <= 0 && guard++ < 4) {
      const rate = (W.rate[lv] || 3) * s.rate * fury;
      p.fireT += 1 / rate;
      this.shoot(p, w.id, lv);
    }
  }
  shoot(p, id, lv) {
    const W = WEAPONS[id], s = p.s, ax = p.aimX, ay = p.aimY, ang = Math.atan2(ay, ax), sz = s.size;
    const mx = p.x + ax * 0.55, my = p.y + ay * 0.55;
    const dmg = (W.dmg ? W.dmg[lv] : 10) * s.dmg;
    this.emit('shot', mx, my, { p: p.i, w: id, a: ang });
    if (id === 'chiodi') {
      const n = W.streams[lv] + s.multi, px = -ay, py = ax;
      for (let k = 0; k < n; k++) { const o = (k - (n - 1) / 2) * 0.28, a = ang + (this.rng.next() - 0.5) * W.spread * 2 + (n > 3 ? (k - (n - 1) / 2) * 0.04 : 0); this.addPB(mx + px * o, my + py * o, a, W.spd * s.bspd, W.life * s.bspd, dmg, W.r * sz, 0, p.i, s.pierce, s.bounce); }
    } else if (id === 'spargi') {
      const n = W.pellets[lv] + s.multi * 2, cone = W.cone;
      for (let k = 0; k < n; k++) { const a = ang + ((k / (n - 1)) - 0.5) * cone + (this.rng.next() - 0.5) * 0.06; const sp = W.spd * s.bspd * (0.85 + this.rng.next() * 0.3); const j = this.addPB(mx, my, a, sp, W.life * s.bspd, dmg, W.r * sz, 1, p.i, s.pierce, s.bounce); if (j >= 0) this.pb.knock[j] = W.knock; }
      p.vx -= ax * 3; p.vy -= ay * 3;
    } else if (id === 'bulloni') {
      const n = 1 + s.multi;
      for (let k = 0; k < n; k++) { const a = ang + (k - (n - 1) / 2) * 0.18; const j = this.addPB(mx, my, a, W.spd * s.bspd, W.life * s.bspd, dmg, W.r * sz, 2, p.i, 0, s.bounce); if (j >= 0) this.pb.aoe[j] = W.aoe[lv] * sz; }
    } else if (id === 'sega') {
      const n = 1 + s.multi;
      for (let k = 0; k < n; k++) { const a = ang + (k - (n - 1) / 2) * 0.22; this.addPB(mx, my, a, W.spd * s.bspd, W.life * s.bspd, dmg, W.r * sz, 3, p.i, 99, W.bounce[lv] + s.bounce); }
    } else if (id === 'droni') {
      const n = 1 + s.multi;
      for (let k = 0; k < n; k++) { const side = ((this.tick + k) & 1) ? 1 : -1, a = ang + side * (0.7 + this.rng.next() * 0.6); const j = this.addPB(mx, my, a, W.spd * s.bspd, W.life * s.bspd, dmg, W.r * sz, 4, p.i, s.pierce, s.bounce); if (j >= 0) this.pb.tgt[j] = -1; }
    } else if (id === 'arco') {
      const range = W.range * s.bspd, hops = W.chain[lv] + s.multi, cone = [ax, ay, Math.cos(0.6)];
      let cur = this.nearestEnemy(p.x, p.y, range, cone);
      const B = this.boss, pts = [mx, my];
      if (cur < 0 && B && B.hp > 0 && B.vis && Math.hypot(B.x - p.x, B.y - p.y) < range + B.r) { bossHurt(this, B, dmg, p.i); pts.push(B.x, B.y); this.emit('arc', mx, my, { pts, p: p.i }); return; }
      if (cur < 0) { pts.push(mx + ax * 3, my + ay * 3); this.emit('arc', mx, my, { pts, p: p.i, miss: 1 }); return; }
      const hit = this._hit || (this._hit = new Int32Array(16)); let nh = 0;
      let x = p.x, y = p.y;
      for (let h = 0; h < hops && cur >= 0; h++) {
        const e = this.E[cur]; hit[nh++] = cur; pts.push(e.x, e.y); x = e.x; y = e.y;
        this.hurtEnemy(e, dmg * (h ? 0.85 : 1), p.i, { canCrit: true, status: true });
        // next hop: nearest not yet hit
        let best = -1, bd = W.hop * W.hop; const n = this.near(x, y, W.hop);
        for (let j = 0; j < n; j++) { const q = this.E[this.nb[j]]; if (!q.alive || q.spawnT > 0) continue; let seen = false; for (let m = 0; m < nh; m++) if (hit[m] === q.i) seen = true; if (seen) continue; const d2 = (q.x - x) ** 2 + (q.y - y) ** 2; if (d2 < bd) { bd = d2; best = q.i; } }
        cur = best;
      }
      this.emit('arc', mx, my, { pts, p: p.i });
    }
  }
  addPB(x, y, a, sp, life, dmg, r, kind, owner, pierce, bounce) {
    const P = this.pb; if (P.n >= MAXPB) return -1;
    const i = P.n++;
    P.x[i] = x; P.y[i] = y; P.vx[i] = Math.cos(a) * sp; P.vy[i] = Math.sin(a) * sp; P.life[i] = life; P.dmg[i] = dmg; P.r[i] = r; P.kind[i] = kind; P.owner[i] = owner; P.pierce[i] = pierce; P.bounce[i] = bounce; P.last[i] = -1; P.tgt[i] = -1; P.aoe[i] = 0; P.knock[i] = 0; P.crit[i] = 0;
    return i;
  }
  removePB(i) {
    const P = this.pb, j = --P.n; if (i === j) return;
    for (const k of ['x', 'y', 'vx', 'vy', 'life', 'dmg', 'r', 'pierce', 'bounce', 'kind', 'owner', 'last', 'tgt', 'aoe', 'knock', 'crit']) P[k][i] = P[k][j];
  }
  updatePlayerBullets(dt) {
    const P = this.pb, B = this.boss;
    for (let i = 0; i < P.n; i++) {
      const kind = P.kind[i];
      // homing micro-missiles
      if (kind === 4) {
        let t = P.tgt[i];
        if (t < 0 || !this.E[t].alive || (this.tick + i) % 12 === 0) { t = this.nearestEnemy(P.x[i], P.y[i], 12); P.tgt[i] = t; }
        let tx = 0, ty = 0, has = false;
        if (t >= 0) { tx = this.E[t].x; ty = this.E[t].y; has = true; } else if (B && B.hp > 0 && B.vis) { tx = B.x; ty = B.y; has = true; }
        if (has) {
          const sp = Math.hypot(P.vx[i], P.vy[i]), a = Math.atan2(P.vy[i], P.vx[i]), want = Math.atan2(ty - P.y[i], tx - P.x[i]);
          const na = a + clamp(angDiff(a, want), -WEAPONS.droni.turn * dt, WEAPONS.droni.turn * dt), s2 = Math.min(sp + 20 * dt, 22);
          P.vx[i] = Math.cos(na) * s2; P.vy[i] = Math.sin(na) * s2;
        }
      }
      const ox = P.x[i], oy = P.y[i];
      P.x[i] += P.vx[i] * dt; P.y[i] += P.vy[i] * dt; P.life[i] -= dt;
      let dead = P.life[i] <= 0;
      // walls: bounce or stop
      if (!dead && this.solidAt(P.x[i], P.y[i], P.r[i] * 0.5)) {
        if (P.bounce[i] > 0) {
          P.bounce[i]--; P.last[i] = -1;
          const hx = this.solidAt(P.x[i], oy, P.r[i] * 0.5), hy = this.solidAt(ox, P.y[i], P.r[i] * 0.5);
          if (this.A.round && !hx && !hy) { const d = Math.hypot(P.x[i], P.y[i]) || 1, nx = P.x[i] / d, ny = P.y[i] / d, dot = P.vx[i] * nx + P.vy[i] * ny; P.vx[i] -= 2 * dot * nx; P.vy[i] -= 2 * dot * ny; }
          else { if (hx || !hy) P.vx[i] = -P.vx[i]; if (hy || !hx) P.vy[i] = -P.vy[i]; }
          P.x[i] = ox; P.y[i] = oy;
          this.emit('ricochet', ox, oy, { kind });
        } else { dead = true; this.emit('spark', ox, oy, { kind }); }
      }
      // enemies
      if (!dead) {
        const n = this.near(P.x[i], P.y[i], 2.2);
        for (let j = 0; j < n && !dead; j++) {
          const e = this.E[this.nb[j]]; if (!e.alive || e.spawnT > 0 || P.last[i] === e.i) continue;
          const dx = e.x - P.x[i], dy = e.y - P.y[i], rr = e.r + P.r[i];
          if (dx * dx + dy * dy > rr * rr) continue;
          // Scudato: the front shield stops projectiles (saws included)
          if (ENEMY_IDS[e.type] === 'scudato' && e.spawnT <= 0) {
            const fx = Math.cos(e.face), fy = Math.sin(e.face), sp = Math.hypot(P.vx[i], P.vy[i]) || 1;
            if ((-P.vx[i] * fx - P.vy[i] * fy) / sp > 0.45) { this.emit('block', P.x[i], P.y[i], {}); if (kind === 2) this.explode(P.x[i], P.y[i], P.aoe[i], P.dmg[i] * 0.5, 0, P.owner[i]); dead = true; break; }
          }
          if (kind === 2) { this.explode(P.x[i], P.y[i], P.aoe[i], P.dmg[i], 0, P.owner[i]); dead = true; break; }
          if (kind === 3) { if (e.sawT > 0 && e.hitBy === P.owner[i]) continue; e.sawT = 0.12; }
          const sp = Math.hypot(P.vx[i], P.vy[i]) || 1, kn = P.knock[i];
          this.hurtEnemy(e, P.dmg[i], P.owner[i], { canCrit: true, status: true, kx: kn ? (P.vx[i] / sp) * kn : (P.vx[i] / sp) * 0.6, ky: kn ? (P.vy[i] / sp) * kn : (P.vy[i] / sp) * 0.6 });
          this.emit('hit', P.x[i], P.y[i], { kind, a: Math.atan2(P.vy[i], P.vx[i]) });
          P.last[i] = e.i;
          if (P.pierce[i] > 0) P.pierce[i]--; else dead = true;
        }
      }
      // the boss and its mirror copies
      if (!dead && B && B.hp > 0) {
        const rr = B.r + P.r[i];
        if (B.vis && (B.x - P.x[i]) ** 2 + (B.y - P.y[i]) ** 2 < rr * rr) {
          if (kind === 2) this.explode(P.x[i], P.y[i], P.aoe[i], P.dmg[i], 0, P.owner[i]); else bossHurt(this, B, P.dmg[i], P.owner[i]);
          this.emit('hit', P.x[i], P.y[i], { kind, a: Math.atan2(P.vy[i], P.vx[i]), boss: 1 });
          if (kind !== 3 || P.last[i] === -2) dead = true; else { P.last[i] = -2; P.life[i] = Math.min(P.life[i], 0.25); }
        }
        if (!dead && B.decoys) for (const d of B.decoys) if (d.on && (d.x - P.x[i]) ** 2 + (d.y - P.y[i]) ** 2 < rr * rr) { d.hp -= P.dmg[i]; d.flash = 0.1; this.emit('hit', P.x[i], P.y[i], { kind, a: 0 }); if (d.hp <= 0) { d.on = 0; this.emit('decoy', d.x, d.y, {}); } dead = true; break; }
      }
      // barrels
      if (!dead) for (const b of this.barrels) if (b.alive && b.hp > 0 && (b.x - P.x[i]) ** 2 + (b.y - P.y[i]) ** 2 < (0.55 + P.r[i]) ** 2) { b.hp -= P.dmg[i]; b.hitBy = P.owner[i]; if (b.hp <= 0) b.fuse = 0.04; dead = true; this.emit('hit', P.x[i], P.y[i], { kind, a: 0 }); break; }
      if (dead) {
        if (kind === 2 && P.life[i] <= 0) this.explode(P.x[i], P.y[i], P.aoe[i], P.dmg[i], 0, P.owner[i]);
        this.removePB(i); i--;
      }
    }
  }
  // enemy bullets (kind: 0 glob, 1 boss orb, 2 needle)
  addEB(x, y, a, sp, dmg, r = 0.3, kind = 0) {
    const P = this.eb; if (P.n >= MAXEB) return -1;
    const i = P.n++; P.x[i] = x; P.y[i] = y; P.vx[i] = Math.cos(a) * sp * this.speedK; P.vy[i] = Math.sin(a) * sp * this.speedK; P.life[i] = 7; P.dmg[i] = dmg; P.r[i] = r; P.kind[i] = kind;
    return i;
  }
  removeEB(i) { const P = this.eb, j = --P.n; if (i === j) return; for (const k of ['x', 'y', 'vx', 'vy', 'life', 'dmg', 'r', 'kind']) P[k][i] = P[k][j]; }
  updateEnemyBullets(dt) {
    const P = this.eb;
    for (let i = 0; i < P.n; i++) {
      P.x[i] += P.vx[i] * dt; P.y[i] += P.vy[i] * dt; P.life[i] -= dt;
      let dead = P.life[i] <= 0 || this.solidAt(P.x[i], P.y[i], 0);
      if (dead && P.life[i] > 0) this.emit('espark', P.x[i], P.y[i], {});
      if (!dead) for (const p of this.players) {
        if (!p.alive || p.down) continue;
        const dx = p.x - P.x[i], dy = p.y - P.y[i];
        if (p.bubbleT > 0 && dx * dx + dy * dy < 2.7 * 2.7) { dead = true; this.emit('pop', P.x[i], P.y[i], { p: p.i }); break; }
        const rr = PHURT + P.r[i];
        if (dx * dx + dy * dy < rr * rr) { if (this.hurtPlayer(p, P.dmg[i], P.x[i] - P.vx[i], P.y[i] - P.vy[i], 1) || p.dashT <= 0) { dead = p.dashT <= 0; } break; }
      }
      if (dead) { this.removeEB(i); i--; }
    }
  }

  // ---------------------------------------------------------------- gadgets
  useGadget(p) {
    const G = GADGETS[p.gadget];
    p.gadgetCd = G.cd * p.s.gcd;
    this.emit('gadget', p.x, p.y, { p: p.i, g: p.gadget });
    if (p.gadget === 'torretta') {
      for (let k = this.turrets.length - 1; k >= 0; k--) if (this.turrets[k].owner === p.i) this.turrets.splice(k, 1);
      this.turrets.push({ x: p.x + p.aimX * 0.9, y: p.y + p.aimY * 0.9, t: 9, owner: p.i, fireT: 0.3, ang: Math.atan2(p.aimY, p.aimX) });
    } else if (p.gadget === 'mina') this.mines.push({ x: p.x, y: p.y, t: 0.7, owner: p.i });
    else if (p.gadget === 'bolla') p.bubbleT = 4;
    else if (p.gadget === 'rallenta') this.slowT = 4;
  }
  updateGadgets(dt) {
    for (let k = this.turrets.length - 1; k >= 0; k--) {
      const T = this.turrets[k]; T.t -= dt; if (T.t <= 0) { this.turrets.splice(k, 1); this.emit('turret-off', T.x, T.y, {}); continue; }
      const p = this.players[T.owner]; let tgt = this.nearestEnemy(T.x, T.y, 11, null, true);
      if (tgt < 0 && !(this.boss && this.boss.hp > 0)) tgt = this.nearestEnemy(T.x, T.y, 11);
      let tx, ty;
      if (tgt >= 0) { tx = this.E[tgt].x; ty = this.E[tgt].y; } else if (this.boss && this.boss.hp > 0 && this.boss.vis && Math.hypot(this.boss.x - T.x, this.boss.y - T.y) < 13) { tx = this.boss.x; ty = this.boss.y; } else continue;
      T.ang = Math.atan2(ty - T.y, tx - T.x);
      T.fireT -= dt;
      if (T.fireT <= 0) { T.fireT = 1 / 6; this.addPB(T.x + Math.cos(T.ang) * 0.6, T.y + Math.sin(T.ang) * 0.6, T.ang + (this.rng.next() - 0.5) * 0.08, 28, 0.6, 9 * p.s.dmg, 0.2, 0, T.owner, 0, 0); this.emit('tshot', T.x, T.y, { a: T.ang }); }
    }
    for (let k = this.mines.length - 1; k >= 0; k--) {
      const M = this.mines[k]; M.t -= dt;
      if (M.t <= 0) { const p = this.players[M.owner]; this.mines.splice(k, 1); this.explode(M.x, M.y, 3.6 * p.s.size, 90 * p.s.dmg, 0, M.owner, 3); const n = this.near(M.x, M.y, 5); for (let j = 0; j < n; j++) { const e = this.E[this.nb[j]]; if (!e.alive) continue; const dx = e.x - M.x, dy = e.y - M.y, d = Math.hypot(dx, dy) || 1; if (d < 5) { e.knockX += (dx / d) * 12; e.knockY += (dy / d) * 12; } } }
    }
  }

  // ---------------------------------------------------------------- pickups
  updatePickups(dt) {
    const P = this.pu;
    for (let i = 0; i < P.n; i++) {
      P.life[i] -= dt;
      if (P.life[i] <= 0) { this.removePU(i); i--; continue; }
      let best = null, bd = 1e9;
      for (const p of this.players) { if (!p.alive || p.down) continue; const d = (p.x - P.x[i]) ** 2 + (p.y - P.y[i]) ** 2; if (d < bd) { bd = d; best = p; } }
      if (!best) continue;
      const d = Math.sqrt(bd);
      // wave cleared: the bolts left around fly to whoever is closest, no need to go and sweep them
      if (this.between > 0 && P.k[i] === 0 && d > best.s.pick) { const k = Math.min(1, 24 * dt / d); P.x[i] += (best.x - P.x[i]) * k; P.y[i] += (best.y - P.y[i]) * k; continue; }
      const R = P.k[i] === 0 ? best.s.pick : 1.1;
      if (d < R) { const k = (14 + (R - d) * 4) * dt / (d || 1); P.x[i] += (best.x - P.x[i]) * Math.min(1, k); P.y[i] += (best.y - P.y[i]) * Math.min(1, k); }
      if (d < 0.7) { this.collect(best, P.k[i], P.v[i], P.x[i], P.y[i]); this.removePU(i); i--; }
    }
  }
  removePU(i) { const P = this.pu, j = --P.n; if (i === j) return; for (const k of ['x', 'y', 'k', 'v', 'life', 'vx', 'vy']) P[k][i] = P[k][j]; }
  collect(p, k, v, x, y) {
    if (k === 0) {
      this.xp += v * p.s.xp; this.emit('xp', x, y, { p: p.i, v });
      while (this.xp >= this.xpNext) { this.xp -= this.xpNext; this.level++; this.xpNext = this.need(this.level); this.pending++; }
    } else if (k === 1) {
      const id = WEAPON_IDS[v] || 'chiodi';
      const cur = p.weapons.findIndex((w) => w && w.id === id);
      if (cur >= 0) { const w = p.weapons[cur]; if (w.lv < 3) { w.lv++; this.emit('weapon', x, y, { p: p.i, w: id, lv: w.lv, up: 1 }); } else { p.hp = Math.min(p.maxHp, p.hp + 20); this.score += 250; this.emit('weapon', x, y, { p: p.i, w: id, lv: 3, max: 1 }); } p.slot = cur; }
      else if (!p.weapons[1]) { p.weapons[1] = { id, lv: 1 }; p.slot = 1; this.emit('weapon', x, y, { p: p.i, w: id, lv: 1, add: 1 }); }
      else { p.weapons[p.slot] = { id, lv: 1 }; this.emit('weapon', x, y, { p: p.i, w: id, lv: 1 }); }
      p.heat = 0;
    } else if (k === 2) { p.hp = Math.min(p.maxHp, p.hp + v); this.emit('heal', x, y, { p: p.i, v }); }
  }

  // ---------------------------------------------------------------- barrels and hazards
  updateBarrels(dt) {
    for (const b of this.barrels) {
      if (!b.alive) { b.back -= dt; if (b.back <= 0 && !this.players.some((p) => Math.hypot(p.x - b.x, p.y - b.y) < 2)) { b.alive = true; b.hp = 20; b.fuse = 0; this.emit('barrel', b.x, b.y, {}); } continue; }
      if (b.fuse > 0) { b.fuse -= dt; if (b.fuse <= 0) { b.alive = false; b.back = 30; this.explode(b.x, b.y, 3.3, 80, 24, b.hitBy ?? -1, 4); } }
    }
  }
  hz(period, phase, warn, live) {
    // phase of a periodic hazard: 0 idle, 1 warning, 2 live
    const t = (this.t + phase) % period;
    if (t < live) return 2;
    if (t > period - warn) return 1;
    return 0;
  }
  updateHazards(dt) {
    const A = this.A;
    // rotating reactor laser
    if (A.laser) {
      const L = A.laser, a = this.t * L.spd * this.speedK, dx = Math.cos(a), dy = Math.sin(a);
      for (const s of [1, -1]) {
        const ox = L.x + dx * s * 1.1, oy = L.y + dy * s * 1.1;
        for (const p of this.players) if (p.alive && !p.down && this.segD2(p.x, p.y, ox, oy, dx * s, dy * s, L.len) < (PHURT + 0.3) ** 2) this.hurtPlayer(p, L.dmg, L.x, L.y, 4);
        const n = this.near(L.x, L.y, L.len + 1.5);
        for (let j = 0; j < n; j++) { const e = this.E[this.nb[j]]; if (e.alive && e.spawnT <= 0 && this.segD2(e.x, e.y, ox, oy, dx * s, dy * s, L.len) < (e.r + 0.3) ** 2) this.hurtEnemy(e, 70 * dt, -1); }
      }
    }
    // crushers
    for (const c of A.crushers) {
      const st = this.hz(c.period, c.phase, 1.1, 0.25);
      if (st === 2) {
        for (const p of this.players) if (p.alive && !p.down && Math.abs(p.x - c.x) < c.hw && Math.abs(p.y - c.y) < c.hh) this.hurtPlayer(p, 40, c.x, c.y, 4);
        const n = this.near(c.x, c.y, c.hw + 1);
        for (let j = 0; j < n; j++) { const e = this.E[this.nb[j]]; if (e.alive && Math.abs(e.x - c.x) < c.hw && Math.abs(e.y - c.y) < c.hh) this.hurtEnemy(e, 999, -1); }
      }
      if (st === 2 && !c.fired) { c.fired = 1; this.emit('crush', c.x, c.y, {}); } else if (st !== 2) c.fired = 0;
    }
    // plasma vents
    for (const v of A.vents) {
      const st = this.hz(v.period, v.phase, 1.1, 1.4);
      if (st === 2) {
        for (const p of this.players) if (p.alive && !p.down && Math.hypot(p.x - v.x, p.y - v.y) < v.r + PHURT) this.hurtPlayer(p, 15, v.x, v.y, 4);
        const n = this.near(v.x, v.y, v.r + 1);
        for (let j = 0; j < n; j++) { const e = this.E[this.nb[j]]; if (e.alive && Math.hypot(e.x - v.x, e.y - v.y) < v.r + e.r) this.hurtEnemy(e, 40 * dt, -1); }
      }
      if (st === 2 && !v.fired) { v.fired = 1; this.emit('vent', v.x, v.y, { r: v.r }); } else if (st !== 2) v.fired = 0;
    }
    // conveyors
    for (const c of A.conveyors) {
      const k = c.spd * dt;
      for (const p of this.players) if (p.alive && p.dashT <= 0 && Math.abs(p.x - c.x) < c.hw && Math.abs(p.y - c.y) < c.hh) { p.x += c.dx * k; p.y += c.dy * k; }
      for (const e of this.E) if (e.alive && Math.abs(e.x - c.x) < c.hw && Math.abs(e.y - c.y) < c.hh) { e.x += c.dx * k; e.y += c.dy * k; }
      const P = this.pu; for (let i = 0; i < P.n; i++) if (Math.abs(P.x[i] - c.x) < c.hw && Math.abs(P.y[i] - c.y) < c.hh) { P.x[i] += c.dx * k; P.y[i] += c.dy * k; }
    }
    // airlock: everything slides towards the hatch
    if (A.airlock) {
      const L = A.airlock, t = this.t % L.period, liveFrom = L.period - L.live, warnFrom = liveFrom - L.warn;
      const st = t >= liveFrom ? 2 : t >= warnFrom ? 1 : 0;
      if (st !== this.airSt) { this.airSt = st; if (st) this.emit(st === 1 ? 'airlock-warn' : 'airlock', 0, 0, {}); }
      if (st === 2) {
        const k = L.force * dt * L.dx;
        for (const p of this.players) if (p.alive && !p.down) { p.x += k * 0.55; this.collide(p, PR); }
        for (const e of this.E) if (e.alive && ENEMY_IDS[e.type] !== 'nido') { e.x += k; }
        const P = this.pu; for (let i = 0; i < P.n; i++) P.x[i] = Math.min(this.A.W / 2 - 0.5, P.x[i] + k);
      }
    }
    // enemies on pits fall
    if (A.pits.length) for (const e of this.E) if (e.alive && e.spawnT <= 0 && ENEMY_IDS[e.type] !== 'nido' && this.pitAt(e.x, e.y, 0.4)) { this.emit('efall', e.x, e.y, { t: e.type }); this.hurtEnemy(e, 9999, e.hitBy); }
  }

  // ---------------------------------------------------------------- beams (telegraphs, sniper shots, boss arms, laser grids)
  addBeam(kind, x, y, ang, len, warn, live, dmg, src = -1, o = {}) {
    for (let k = 0; k < MAXBEAM; k++) {
      const b = this.beams[k]; if (b.on) continue;
      b.on = 1; b.kind = kind; b.x = x; b.y = y; b.ang = ang; b.len = len; b.w = o.w ?? 0.3; b.t = 0; b.warn = warn; b.live = live; b.dmg = dmg; b.src = src; b.instant = o.instant ? 1 : 0; b.track = o.track ?? 0; b.hit = 0;
      return k;
    }
    return -1;
  }
  updateBeams(dt) {
    for (const b of this.beams) {
      if (!b.on) continue;
      const was = b.t; b.t += dt;
      if (b.kind === 1) continue; // boss arms are driven by the boss
      if (b.t >= b.warn + b.live) { b.on = 0; if (b.src >= 0 && this.E[b.src].beam >= 0 && this.beams[this.E[b.src].beam] === b) this.E[b.src].beam = -1; continue; }
      if (b.t >= b.warn && b.dmg > 0) {
        const dx = Math.cos(b.ang), dy = Math.sin(b.ang);
        if (b.instant && was < b.warn) {
          b.len = this.ray(b.x, b.y, dx, dy, b.len);
          this.emit('zap', b.x, b.y, { a: b.ang, len: b.len });
          for (const p of this.players) if (p.alive && !p.down && this.segD2(p.x, p.y, b.x, b.y, dx, dy, b.len) < (PHURT + b.w) ** 2) this.hurtPlayer(p, b.dmg, b.x, b.y, 5);
        } else if (!b.instant) {
          for (const p of this.players) if (p.alive && !p.down && this.segD2(p.x, p.y, b.x, b.y, dx, dy, b.len) < (PHURT + b.w) ** 2) this.hurtPlayer(p, b.dmg, b.x - dy, b.y + dx, 5);
        }
      }
    }
  }

  // ---------------------------------------------------------------- crowd separation and knockback
  separate() {
    const E = this.E;
    for (let i = 0; i < MAXE; i++) {
      const e = E[i]; if (!e.alive) continue;
      if (e.knockX || e.knockY) { e.x += e.knockX * DT * 6; e.y += e.knockY * DT * 6; e.knockX *= 0.82; e.knockY *= 0.82; if (Math.abs(e.knockX) + Math.abs(e.knockY) < 0.05) e.knockX = e.knockY = 0; }
      const n = this.near(e.x, e.y, 2);
      for (let j = 0; j < n; j++) {
        const q = E[this.nb[j]]; if (q.i <= e.i || !q.alive) continue;
        const dx = q.x - e.x, dy = q.y - e.y, rr = (e.r + q.r) * 0.95, d2 = dx * dx + dy * dy;
        if (d2 >= rr * rr || d2 < 1e-8) continue;
        const d = Math.sqrt(d2), push = (rr - d) * 0.5, nx = dx / d, ny = dy / d;
        const ws = ENEMY_IDS[e.type] === 'nido' ? 0 : ENEMY_IDS[q.type] === 'nido' ? 1 : 0.5;
        e.x -= nx * push * 2 * ws; e.y -= ny * push * 2 * ws; q.x += nx * push * 2 * (1 - ws); q.y += ny * push * 2 * (1 - ws);
      }
      this.collide(e, e.r);
    }
  }

  // ---------------------------------------------------------------- snapshots (online play, tests)
  snapshot() {
    const E = [];
    for (const e of this.E) if (e.alive) { E.push(e.i); for (const k of EF) E.push(q3(e[k])); }
    const pk = (P, keys) => { const o = { n: P.n }; for (const k of keys) o[k] = Array.from(P[k].subarray(0, P.n), (v) => q3(v)); return o; };
    return {
      v: 1, t: q3(this.t), tick: this.tick, state: this.state, stateT: q3(this.stateT), resume: this.resume, rng: this.rng.s >>> 0,
      wave: this.wave, waveT: q3(this.waveT), between: q3(this.between), cleared: this.cleared, bossIntro: q3(this.bossIntro || 0),
      score: q2(this.score), combo: this.combo, comboT: q3(this.comboT), maxCombo: this.maxCombo, kills: this.kills, bossKills: this.bossKills,
      xp: q3(this.xp), level: this.level, xpNext: this.xpNext, pending: this.pending, slowT: q3(this.slowT), uid: this.uid, flowT: q3(this.flowT), airSt: this.airSt || 0,
      players: this.players.map((p) => { const o = { weapons: p.weapons.map((w) => (w ? [w.id, w.lv] : null)), gadget: p.gadget, cards: { ...p.cards }, offer: p.offer.slice(), input: { ...p.input } }; for (const k of PF) o[k] = q3(p[k]); return o; }),
      E, pb: pk(this.pb, ['x', 'y', 'vx', 'vy', 'life', 'dmg', 'r', 'pierce', 'bounce', 'kind', 'owner', 'last', 'tgt', 'aoe', 'knock', 'crit']),
      eb: pk(this.eb, ['x', 'y', 'vx', 'vy', 'life', 'dmg', 'r', 'kind']), pu: pk(this.pu, ['x', 'y', 'k', 'v', 'life', 'vx', 'vy']),
      beams: this.beams.flatMap((b, k) => (b.on ? [k, ...BF.map((f) => q3(b[f]))] : [])),
      boss: this.boss ? JSON.parse(JSON.stringify(this.boss, (k, v) => (typeof v === 'number' ? q3(v) : v))) : null,
      turrets: this.turrets.map((T) => [q3(T.x), q3(T.y), q3(T.t), T.owner, q3(T.fireT), q3(T.ang)]), mines: this.mines.map((M) => [q3(M.x), q3(M.y), q3(M.t), M.owner]),
      barrels: this.barrels.map((b) => [b.alive ? 1 : 0, q3(b.hp), q3(b.back), q3(b.fuse || 0), b.hitBy ?? -1]),
      hz: [...this.A.crushers.map((c) => c.fired || 0), ...this.A.vents.map((v) => v.fired || 0)],
      booms: this.booms.map((b) => b.map(q3)),
      spawnQ: this.spawnQ.map((s) => [q3(s.t), s.type, q3(s.x), q3(s.y), s.elite ? 1 : 0, s.mod || '']),
    };
  }
  applySnapshot(S) {
    Object.assign(this, { t: S.t, tick: S.tick, state: S.state, stateT: S.stateT, resume: S.resume, wave: S.wave, waveT: S.waveT, between: S.between, cleared: S.cleared, bossIntro: S.bossIntro, score: S.score, combo: S.combo, comboT: S.comboT, maxCombo: S.maxCombo, kills: S.kills, bossKills: S.bossKills, xp: S.xp, level: S.level, xpNext: S.xpNext, pending: S.pending, slowT: S.slowT, uid: S.uid, flowT: S.flowT, airSt: S.airSt });
    this.rng.s = S.rng >>> 0;
    S.players.forEach((o, i) => {
      const p = this.players[i]; if (!p) return;
      for (const k of PF) p[k] = o[k];
      p.weapons = o.weapons.map((w) => (w ? { id: w[0], lv: w[1] } : null)); p.gadget = o.gadget; p.cards = { ...o.cards }; p.offer = o.offer.slice(); Object.assign(p.input, o.input);
      this.recalc(p); p.maxHp = o.maxHp; p.hp = o.hp; p.shield = o.shield;
    });
    for (const e of this.E) e.alive = false;
    this.ne = 0;
    for (let j = 0; j < S.E.length; j += EF.length + 1) { const e = this.E[S.E[j]]; e.alive = true; this.ne++; EF.forEach((k, m) => { e[k] = S.E[j + 1 + m]; }); }
    const un = (P, o) => { P.n = o.n; for (const k of Object.keys(o)) if (k !== 'n') P[k].set(o[k]); };
    un(this.pb, S.pb); un(this.eb, S.eb); un(this.pu, S.pu);
    for (const b of this.beams) b.on = 0;
    for (let j = 0; j < S.beams.length; j += BF.length + 1) { const b = this.beams[S.beams[j]]; BF.forEach((f, m) => { b[f] = S.beams[j + 1 + m]; }); }
    this.boss = S.boss ? JSON.parse(JSON.stringify(S.boss)) : null;
    this.turrets = S.turrets.map(([x, y, t, owner, fireT, ang]) => ({ x, y, t, owner, fireT, ang }));
    this.mines = S.mines.map(([x, y, t, owner]) => ({ x, y, t, owner }));
    S.barrels.forEach(([a, hp, back, fuse, hitBy], k) => { const b = this.barrels[k]; if (b) Object.assign(b, { alive: !!a, hp, back, fuse, hitBy }); });
    this.A.crushers.forEach((c, k) => { c.fired = S.hz[k]; }); this.A.vents.forEach((v, k) => { v.fired = S.hz[this.A.crushers.length + k]; });
    this.booms = (S.booms || []).map((b) => b.slice());
    this.spawnQ = S.spawnQ.map(([t, type, x, y, elite, mod]) => ({ t, type, x, y, elite: !!elite, mod: mod || null }));
    this.buildFlow(); this.rehash();
  }
  // a cheap state hash for determinism checks
  hash() { const s = JSON.stringify(this.snapshot()); let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16); }
}
export { WEAPON_IDS, ENEMY_IDS, MISSIONS };
