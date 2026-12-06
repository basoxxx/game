// Botti — deterministic simulation (no DOM, no three.js). Fixed 60 Hz ticks, seeded PRNG, events queue.
//   const S = new BottiSim({ seed, mode, arena, level, daily, rounds, diff, roundTime, players: [{ kind, name, char }] })
//   S.step(dt, inputs)        inputs[i] = { mx, my, bomb, act } (bomb / act are edge-detected per player)
//   S.ev                      events for view and sound (drained by the game)
//   S.snapshot() / S.applySnapshot(s) / S.hash()
// Modes: 'battaglia' (and online battles): rounds, last one standing, arena shrinks after roundTime.
//        'avventura' / 'sfida': player 0 vs enemies (and a boss), door opens when they are all gone.
// Cells: 0 floor, 1 wall, 2 crate, 3 crate burning (still solid, becomes floor + reveals its item).
import { W, H, TICK, FUSE, FLAME_T, CHAIN_T, ROUND_T, rng, hashStr, ITEMS, MAX, speedOf, ENEMIES, BOSSES, DIFFS } from './meta.js';
import { battleArena, adventureLevel, dailyLevel } from './levels.js';
import { botThink } from './ai.js';

export const idx = (x, y) => y * W + x;
export const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const PSTRIDE = 12;
export const blankInput = () => ({ mx: 0, my: 0, bomb: false, act: false });
const near = (v) => Math.round(v - 0.5);

export class BottiSim {
  constructor(o = {}) {
    this.o = { mode: 'battaglia', arena: 'classica', rounds: 3, diff: 'normale', roundTime: ROUND_T, level: 1, ...o };
    this.seed = (o.seed ?? 1) >>> 0;
    this.r = rng(this.seed); this.ar = rng((this.seed ^ 0x5bd1e995) >>> 0);
    this.mode = this.o.mode === 'online' ? 'battaglia' : this.o.mode;
    this.adv = this.mode === 'avventura' || this.mode === 'sfida';
    this.diff = DIFFS[this.o.diff] || DIFFS.normale;
    this.twist = this.o.daily?.twist || null;
    this.ev = []; this.tickN = 0; this.acc = 0; this.round = 0; this.time = 0; this.target = this.o.rounds || 3;
    this.bombId = 0; this.entId = 0; this.winner = -1; this.done = false;
    const pl = this.o.players?.length ? this.o.players : [{ kind: 'human', name: 'Pepe', char: 0 }];
    this.players = pl.map((q, i) => ({ i, name: q.name || `G${i + 1}`, char: q.char ?? i, kind: q.kind || 'human', bot: q.kind === 'cpu', wins: 0, kills: 0, deaths: 0, x: 1.5, y: 1.5, alive: true }));
    if (this.adv) this.players.length = 1;
    this.wins = this.players.map(() => 0);
    this.newRound();
  }

  // ───────── setup
  newRound() {
    this.round++; this.time = 0; this.state = 'intro'; this.stT = this.round === 1 ? 1.6 : 1.4; this.hurry = false; this.sdi = 0; this.sdT = 0; this.endT = 0; this.graceT = -1;
    this.bombs = []; this.enemies = []; this.boss = null; this.door = null; this.doorOpen = false; this.roundWinner = -1;
    let L;
    if (this.adv) {
      L = this.mode === 'sfida' ? dailyLevel(this.o.daily || { seed: this.seed, world: 0, twist: null }) : adventureLevel(this.o.level);
      this.level = L; this.name = L.name; this.world = L.world; this.par = L.par;
      this.spawns = [L.spawn];
    } else {
      L = battleArena(this.o.arena, this.seed + this.round * 101, this.players.length);
      this.level = L; this.name = L.name; this.world = -1; this.par = 0;
      this.spawns = L.spawns;
    }
    this.cells = Uint8Array.from(L.cells); this.hidden = Int8Array.from(L.hidden);
    this.base = Uint8Array.from(L.cells).map((c) => (c === 1 ? 1 : 0));
    this.items = new Int8Array(W * H); this.fire = new Float32Array(W * H); this.fireDir = new Uint8Array(W * H); this.fireOwn = new Int8Array(W * H).fill(-1);
    this.crateT = new Float32Array(W * H); this.bgrid = new Int16Array(W * H).fill(-1);
    if (L.door) this.door = { x: L.door[0], y: L.door[1], shown: false };
    const tw = this.twist || {};
    this.fuse = tw.fuse || FUSE;
    this.players.forEach((p, i) => {
      const s = this.spawns[i % this.spawns.length];
      Object.assign(p, { x: s[0] + 0.5, y: s[1] + 0.5, alive: true, bombs: tw.bombs || 1, used: 0, range: tw.range || L.range || 2, speed: tw.speed || 0, kick: !!tw.kick, remote: !!tw.remote, shield: tw.shield ? 1 : 0, inv: 0, dx: 0, dy: 1, moving: false, prevB: false, prevA: false, ai: null, deadT: 0, lives: this.adv ? 3 : 1, respawnT: 0 });
    });
    if (this.adv) {
      const em = tw.emul || 1;
      for (const e of L.enemies) this.addEnemy(e.type, e.x, e.y, em);
      if (L.boss) { const B = BOSSES[L.boss.type]; this.boss = this.addEnemy(L.boss.type, L.boss.x, L.boss.y, em, B); }
    }
    this.sdOrder = this.adv ? [] : spiral();
    this.ev.push({ t: 'round', n: this.round });
  }
  addEnemy(type, x, y, em = 1, B = null) {
    const T = B || ENEMIES[type];
    const e = { id: ++this.entId, type, boss: !!B, x: x + 0.5, y: y + 0.5, tx: x, ty: y, dx: 0, dy: 0, hp: T.hp, maxHp: T.hp, alive: true, inv: B ? 1 : 0.4, speed: T.speed * em, ghost: !!T.ghost, chase: T.chase || (B ? 9 : 0), sumT: B?.summon || 0, bombT: B?.bomb || 0, dashT: 0, dashing: false, wait: 0, r: B ? 0.75 : 0.42 };
    this.enemies.push(e); return e;
  }

  // ───────── grid queries
  inside(x, y) { return x >= 0 && y >= 0 && x < W && y < H; }
  solid(x, y) { if (!this.inside(x, y)) return true; const c = this.cells[idx(x, y)]; return c !== 0; }
  bombAt(x, y) { if (!this.inside(x, y)) return null; const k = this.bgrid[idx(x, y)]; return k >= 0 ? this.bombs[k] : null; }
  rebuildBombs() { this.bgrid.fill(-1); this.bombs.forEach((b, k) => { this.bgrid[idx(b.cx, b.cy)] = k; }); }
  // a player can walk into cell (x, y)?
  walkable(x, y) { return !this.solid(x, y) && !this.bombAt(x, y); }
  cellOf(o) { return [near(o.x), near(o.y)]; }

  // ───────── main loop
  step(dt, inputs = []) {
    this.acc = Math.min(this.acc + dt, TICK * 6);
    let n = 0;
    while (this.acc >= TICK - 1e-9) { this.acc -= TICK; this.tick(inputs); n++; }
    return n;
  }
  tick(inputs = []) {
    this.tickN++;
    const dt = TICK;
    if (this.state === 'over' || this.state === 'won' || this.state === 'lost') { this.decay(dt); return; }
    if (this.state === 'intro') { this.stT -= dt; if (this.stT <= 0) { this.state = 'play'; this.ev.push({ t: 'go' }); } this.decay(dt); return; }
    if (this.state === 'roundEnd') {
      this.endT -= dt; this.decay(dt); this.bombsTick(dt);
      if (this.endT <= 0) { if (this.wins.some((w) => w >= this.target)) { this.state = 'over'; this.done = true; this.ev.push({ t: 'over', w: this.winner }); } else this.newRound(); }
      return;
    }
    this.time += dt;
    // players
    for (const p of this.players) {
      if (!p.alive) { if (this.adv && p.respawnT > 0) { p.respawnT -= dt; if (p.respawnT <= 0) this.respawn(p); } continue; }
      let inp = inputs[p.i] || blankInput();
      if (p.bot) inp = botThink(this, p.i, p.botOut || (p.botOut = blankInput()));
      this.playerTick(p, inp, dt);
    }
    this.bombsTick(dt);
    this.decay(dt);
    if (this.adv) this.enemiesTick(dt);
    this.hurts();
    if (!this.adv) this.suddenDeath(dt);
    this.checkEnd(dt);
  }

  // ───────── players
  playerTick(p, inp, dt) {
    if (p.inv > 0) p.inv -= dt;
    let mx = inp.mx || 0, my = inp.my || 0;
    if (Math.abs(mx) < 0.3) mx = 0; if (Math.abs(my) < 0.3) my = 0;
    const sp = speedOf(p.speed) * dt;
    p.moving = false;
    if (mx || my) {
      // prefer the bigger axis, fall back to the other one when blocked
      const ax = Math.abs(mx) >= Math.abs(my) ? [[Math.sign(mx), 0], [0, Math.sign(my)]] : [[0, Math.sign(my)], [Math.sign(mx), 0]];
      for (const [dx, dy] of ax) { if (!dx && !dy) continue; if (this.tryMove(p, dx, dy, sp)) { p.dx = dx; p.dy = dy; p.moving = true; break; } }
      if (!p.moving) { const [dx, dy] = ax[0]; if (dx || dy) { p.dx = dx; p.dy = dy; } }
    }
    const [cx, cy] = this.cellOf(p);
    // bomb (edge)
    if (inp.bomb && !p.prevB && this.state === 'play') this.placeBomb(p, cx, cy);
    p.prevB = !!inp.bomb;
    if (inp.act && !p.prevA && p.remote) this.detonate(p);
    p.prevA = !!inp.act;
    // items
    const i = idx(cx, cy), it = this.items[i];
    if (it) { this.items[i] = 0; this.pickItem(p, it, cx, cy); }
    // door
    if (this.adv && this.doorOpen && this.door && cx === this.door.x && cy === this.door.y) { this.state = 'won'; this.done = true; this.ev.push({ t: 'won', x: cx, y: cy }); }
  }
  // move along one axis on the grid lanes, with corner assist. returns true if it moved
  tryMove(p, dx, dy, d) {
    const [cx, cy] = this.cellOf(p);
    const along = dx ? 'x' : 'y', perp = dx ? 'y' : 'x', pc = dx ? cy : cx;
    const off = p[perp] - (pc + 0.5);
    const nx = cx + dx, ny = cy + dy;
    const free = (x, y) => this.walkable(x, y);
    if (Math.abs(off) > 0.01) {
      if (free(nx, ny)) { const k = Math.min(d, Math.abs(off)); p[perp] -= Math.sign(off) * k; d -= k; if (Math.abs(p[perp] - (pc + 0.5)) > 0.01) return true; p[perp] = pc + 0.5; }
      else {
        // slide around the corner towards the lane we are leaning into
        const s = Math.sign(off), ox = dx ? cx : cx + s, oy = dx ? cy + s : cy;
        if (free(ox, oy) && free(ox + dx, oy + dy)) { p[perp] += s * Math.min(d, 0.5 - Math.abs(off) + 0.001); return true; }
        return false;
      }
    }
    if (d <= 0) return true;
    const cur = (dx ? cx : cy) + 0.5, pos = p[along], dir = dx || dy;
    if (!free(nx, ny)) {
      // kick a bomb standing in front of us
      const b = this.bombAt(nx, ny);
      if (b && p.kick && !b.kx && !b.ky && Math.abs(pos - cur) < 0.12 && this.state === 'play') { const tx = nx + dx, ty = ny + dy; if (this.bombFree(tx, ty)) { b.kx = dx; b.ky = dy; this.ev.push({ t: 'kick', x: nx, y: ny, p: p.i }); } }
      const lim = cur; if ((pos - lim) * dir >= -1e-6) return false;
      p[along] = dir > 0 ? Math.min(pos + d, lim) : Math.max(pos - d, lim); return true;
    }
    p[along] = pos + dir * d; return true;
  }
  placeBomb(p, cx, cy) {
    if (p.used >= p.bombs || this.bombAt(cx, cy) || this.cells[idx(cx, cy)] !== 0) return false;
    const b = { id: ++this.bombId, owner: p.i, cx, cy, x: cx + 0.5, y: cy + 0.5, fuse: this.fuse, range: p.range, remote: p.remote, kx: 0, ky: 0, age: 0 };
    this.bombs.push(b); p.used++; this.rebuildBombs();
    this.ev.push({ t: 'place', x: cx, y: cy, p: p.i, remote: b.remote });
    return true;
  }
  detonate(p) {
    const own = this.bombs.filter((b) => b.owner === p.i && b.remote);
    if (!own.length) return;
    own.sort((a, b) => a.id - b.id); own[0].fuse = 0; own[0].remote = false; this.ev.push({ t: 'remote', p: p.i });
  }
  pickItem(p, it, x, y) {
    const I = ITEMS[it];
    if (it === 1) p.bombs = Math.min(MAX.bombs, p.bombs + 1);
    else if (it === 2) p.range = Math.min(MAX.range, p.range + 1);
    else if (it === 3) p.speed = Math.min(MAX.speed, p.speed + 1);
    else if (it === 4) p.kick = true;
    else if (it === 5) p.remote = true;
    else if (it === 6) p.shield = 1;
    this.ev.push({ t: 'pick', p: p.i, item: it, x, y, name: I.name });
  }
  respawn(p) {
    const s = this.spawns[0];
    // clear the spawn pocket of crates the bot cannot have reached yet? no: the spawn pocket is always floor
    Object.assign(p, { x: s[0] + 0.5, y: s[1] + 0.5, alive: true, inv: 2.5, used: this.bombs.filter((b) => b.owner === p.i).length, ai: null });
    this.ev.push({ t: 'respawn', p: p.i, x: s[0], y: s[1] });
  }

  // ───────── bombs and blasts
  bombFree(x, y) {
    if (this.solid(x, y) || this.bombAt(x, y)) return false;
    for (const p of this.players) if (p.alive && near(p.x) === x && near(p.y) === y) return false;
    for (const e of this.enemies) if (e.alive && near(e.x) === x && near(e.y) === y) return false;
    return true;
  }
  bombsTick(dt) {
    let moved = false;
    for (const b of this.bombs) {
      b.age += dt;
      if (b.kx || b.ky) {
        const v = 9 * dt, cx = b.cx + 0.5, cy = b.cy + 0.5;
        const ahead = (b.x - cx) * b.kx + (b.y - cy) * b.ky; // progress past the centre of its cell
        if (ahead >= 0 && !this.bombFree(b.cx + b.kx, b.cy + b.ky)) { b.x = cx; b.y = cy; b.kx = b.ky = 0; this.ev.push({ t: 'stop', x: b.cx, y: b.cy }); }
        else { b.x += b.kx * v; b.y += b.ky * v; const nx = near(b.x), ny = near(b.y); if (nx !== b.cx || ny !== b.cy) { b.cx = nx; b.cy = ny; moved = true; if (this.items[idx(nx, ny)]) { this.items[idx(nx, ny)] = 0; this.ev.push({ t: 'burnItem', x: nx, y: ny }); } } }
      }
      const owner = this.players[b.owner];
      if (!b.remote || !owner || !owner.alive || b.age > 12) b.fuse -= dt;
    }
    if (moved) this.rebuildBombs();
    let chain = 0;
    for (let guard = 0; guard < 64; guard++) {
      const k = this.bombs.findIndex((b) => b.fuse <= 0);
      if (k < 0) break;
      this.explode(this.bombs[k], chain++);
    }
  }
  explode(b, chain = 0) {
    const k = this.bombs.indexOf(b); if (k < 0) return;
    this.bombs.splice(k, 1); this.rebuildBombs();
    const owner = this.players[b.owner]; if (owner) owner.used = Math.max(0, owner.used - 1);
    const x0 = b.cx, y0 = b.cy;
    this.burn(x0, y0, 4, b.owner);
    let crates = 0, reach = [0, 0, 0, 0];
    DIRS.forEach(([dx, dy], d) => {
      for (let s = 1; s <= b.range; s++) {
        const x = x0 + dx * s, y = y0 + dy * s; if (!this.inside(x, y)) break;
        const i = idx(x, y), c = this.cells[i];
        if (c === 1) break;
        if (c === 2) { this.cells[i] = 3; this.crateT[i] = FLAME_T; crates++; this.ev.push({ t: 'crate', x, y }); reach[d] = s; this.fire[i] = FLAME_T; this.fireOwn[i] = b.owner; break; }
        if (c === 3) break;
        this.burn(x, y, dx ? 1 : 2, b.owner, s === b.range);
        reach[d] = s;
        const o = this.bombAt(x, y); if (o) { if (o.fuse > CHAIN_T) o.fuse = CHAIN_T; o.kx = o.ky = 0; o.x = o.cx + 0.5; o.y = o.cy + 0.5; o.remote = false; break; }
      }
    });
    this.ev.push({ t: 'boom', x: x0, y: y0, p: b.owner, chain, r: b.range, reach, crates });
  }
  burn(x, y, dir, owner, end = false) {
    const i = idx(x, y);
    this.fire[i] = FLAME_T; this.fireDir[i] |= dir | (end ? 8 : 0); this.fireOwn[i] = owner;
    if (this.items[i]) { this.items[i] = 0; this.ev.push({ t: 'burnItem', x, y }); }
  }
  decay(dt) {
    for (let i = 0; i < W * H; i++) {
      if (this.fire[i] > 0) { this.fire[i] -= dt; if (this.fire[i] <= 0) { this.fire[i] = 0; this.fireDir[i] = 0; this.fireOwn[i] = -1; } }
      if (this.cells[i] === 3) {
        this.crateT[i] -= dt;
        if (this.crateT[i] <= 0) {
          this.cells[i] = 0; const x = i % W, y = (i / W) | 0;
          if (this.door && this.door.x === x && this.door.y === y) { this.door.shown = true; this.ev.push({ t: 'door', x, y }); this.checkDoor(); }
          else if (this.hidden[i]) { this.items[i] = this.hidden[i]; this.hidden[i] = 0; this.ev.push({ t: 'item', x, y, item: this.items[i] }); }
        }
      }
    }
  }
  // flames and enemies hurt players; flames hurt enemies
  hurts() {
    for (const p of this.players) {
      if (!p.alive) continue;
      const [cx, cy] = this.cellOf(p), f = this.fire[idx(cx, cy)] > 0;
      let hit = f ? this.fireOwn[idx(cx, cy)] : -9;
      if (hit === -9 && this.adv) for (const e of this.enemies) if (e.alive && Math.hypot(e.x - p.x, e.y - p.y) < (e.boss ? 0.95 : 0.62)) { hit = -2; break; }
      if (hit !== -9) this.hurtPlayer(p, hit);
    }
    for (const e of this.enemies) {
      if (!e.alive) continue;
      if (e.inv > 0) { e.inv -= TICK; continue; }
      let f = false;
      const [cx, cy] = this.cellOf(e);
      if (e.boss) { for (let oy = -1; oy <= 1 && !f; oy++) for (let ox = -1; ox <= 1; ox++) { if (Math.abs(ox) + Math.abs(oy) > 1) continue; const x = cx + ox, y = cy + oy; if (this.inside(x, y) && this.fire[idx(x, y)] > 0 && this.fireOwn[idx(x, y)] >= 0 && Math.hypot(x + 0.5 - e.x, y + 0.5 - e.y) < 1.05) { f = true; break; } } }
      else f = this.fire[idx(cx, cy)] > 0;
      if (!f) continue;
      e.hp--; e.inv = e.boss ? 1.3 : 0.5;
      if (e.hp <= 0) {
        e.alive = false; const by = this.fireOwn[idx(cx, cy)]; const P = this.players[by]; if (P) P.kills++;
        this.ev.push({ t: e.boss ? 'bossDie' : 'edie', x: e.x, y: e.y, type: e.type, id: e.id });
        if (e.boss) { this.door = { x: cx, y: cy, shown: true }; this.cells[idx(cx, cy)] = 0; this.ev.push({ t: 'door', x: cx, y: cy }); for (const m of this.enemies) if (m.alive && !m.boss) { m.alive = false; this.ev.push({ t: 'edie', x: m.x, y: m.y, type: m.type, id: m.id }); } }
        this.checkDoor();
      } else this.ev.push({ t: e.boss ? 'bossHit' : 'ehit', x: e.x, y: e.y, hp: e.hp, id: e.id });
    }
  }
  hurtPlayer(p, by) {
    if (p.inv > 0) return;
    if (p.shield) { p.shield = 0; p.inv = 1.4; this.ev.push({ t: 'shield', p: p.i, x: p.x, y: p.y }); return; }
    p.alive = false; p.deaths++; p.deadT = 0;
    const killer = this.players[by]; if (killer && killer !== p) killer.kills++;
    this.ev.push({ t: 'die', p: p.i, x: p.x, y: p.y, by });
    if (this.adv) { p.lives--; if (p.lives > 0) p.respawnT = 1.6; }
  }
  checkDoor() {
    if (!this.adv || this.doorOpen) return;
    if (this.enemies.some((e) => e.alive)) return;
    if (!this.door || !this.door.shown) { if (this.door) this.ev.push({ t: 'allClear' }); return; }
    this.doorOpen = true; this.ev.push({ t: 'open', x: this.door.x, y: this.door.y });
  }

  // ───────── enemies (grid walkers) and bosses
  enemyFree(e, x, y) {
    if (!this.inside(x, y)) return false;
    const c = this.cells[idx(x, y)];
    if (c === 1 || (c !== 0 && !e.ghost)) return false;
    if (c === 3) return false;
    if (this.bombAt(x, y)) return false;
    if (e.boss) for (const m of this.enemies) if (m !== e && m.alive && near(m.x) === x && near(m.y) === y) return false;
    return true;
  }
  enemiesTick(dt) {
    const P = this.players[0], pc = P.alive ? this.cellOf(P) : null;
    let alive = 0;
    for (const e of this.enemies) {
      if (!e.alive) continue; alive++;
      if (e.boss) this.bossTick(e, dt, P, pc);
      const sp = (e.dashing ? 7.5 : e.speed) * dt;
      const tx = e.tx + 0.5, ty = e.ty + 0.5, ddx = tx - e.x, ddy = ty - e.y, d = Math.hypot(ddx, ddy);
      if (d > sp) { e.x += (ddx / d) * sp; e.y += (ddy / d) * sp; continue; }
      e.x = tx; e.y = ty;
      if (e.wait > 0) { e.wait -= dt; continue; }
      // at a cell centre: choose the next cell
      const opts = DIRS.filter(([dx, dy]) => this.enemyFree(e, e.tx + dx, e.ty + dy));
      if (e.dashing) { if (this.enemyFree(e, e.tx + e.dx, e.ty + e.dy)) { e.tx += e.dx; e.ty += e.dy; continue; } e.dashing = false; e.wait = 0.6; this.ev.push({ t: 'slam', x: e.x, y: e.y }); continue; }
      if (!opts.length) { e.wait = 0.25; continue; }
      let pick = null;
      if (e.chase && pc) {
        const dist = Math.abs(pc[0] - e.tx) + Math.abs(pc[1] - e.ty);
        if (dist <= e.chase) { const step = this.chaseStep(e, pc[0], pc[1]); if (step) pick = step; }
      }
      if (!pick) {
        const fwd = opts.find(([dx, dy]) => dx === e.dx && dy === e.dy);
        const turn = opts.filter(([dx, dy]) => !(dx === -e.dx && dy === -e.dy));
        if (fwd && this.r() > 0.18) pick = fwd;
        else if (turn.length) pick = turn[Math.floor(this.r() * turn.length)];
        else pick = opts[Math.floor(this.r() * opts.length)];
      }
      e.dx = pick[0]; e.dy = pick[1]; e.tx += e.dx; e.ty += e.dy;
    }
    void alive;
  }
  // BFS step towards (gx, gy) through cells this enemy can walk, max 14 deep
  chaseStep(e, gx, gy) {
    const start = idx(e.tx, e.ty), goal = idx(gx, gy);
    if (start === goal) return null;
    const prev = this._prev || (this._prev = new Int16Array(W * H)); prev.fill(-1); prev[start] = start;
    const q = [start];
    for (let h = 0; h < q.length && h < 200; h++) {
      const i = q[h], x = i % W, y = (i / W) | 0;
      if (i === goal) break;
      for (const [dx, dy] of DIRS) { const j = idx(x + dx, y + dy); if (prev[j] < 0 && (j === goal || this.enemyFree(e, x + dx, y + dy))) { prev[j] = i; q.push(j); } }
    }
    if (prev[goal] < 0) return null;
    let c = goal; while (prev[c] !== start) c = prev[c];
    return [c % W - e.tx, ((c / W) | 0) - e.ty];
  }
  bossTick(e, dt, P, pc) {
    const B = BOSSES[e.type];
    if (B.summon) { e.sumT -= dt; if (e.sumT <= 0) { e.sumT = B.summon; const minions = this.enemies.filter((m) => m.alive && !m.boss).length; if (minions < 3) { const [cx, cy] = this.cellOf(e); const o = DIRS.map(([dx, dy]) => [cx + dx * 2, cy + dy * 2]).concat(DIRS.map(([dx, dy]) => [cx + dx, cy + dy])).find(([x, y]) => this.inside(x, y) && this.cells[idx(x, y)] === 0 && !this.bombAt(x, y) && (!pc || Math.abs(x - pc[0]) + Math.abs(y - pc[1]) > 2)); if (o) { const m = this.addEnemy(B.minion, o[0], o[1]); m.inv = 0.8; this.ev.push({ t: 'summon', x: o[0], y: o[1], type: B.minion }); } } } }
    if (B.bomb) { e.bombT -= dt; if (e.bombT <= 0) { e.bombT = B.bomb; const [cx, cy] = this.cellOf(e); if (!this.bombAt(cx, cy) && this.bombs.filter((b) => b.owner === -1).length < 3) { this.bombs.push({ id: ++this.bombId, owner: -1, cx, cy, x: cx + 0.5, y: cy + 0.5, fuse: this.fuse + 0.4, range: 2, remote: false, kx: 0, ky: 0, age: 0 }); this.rebuildBombs(); this.ev.push({ t: 'place', x: cx, y: cy, p: -1 }); e.wait = 0; } } }
    if (B.dash && pc && !e.dashing) {
      e.dashT -= dt;
      const ex = e.tx, ey = e.ty, atC = Math.abs(e.x - ex - 0.5) + Math.abs(e.y - ey - 0.5) < 0.05;
      if (e.dashT <= 0 && atC && (pc[0] === ex || pc[1] === ey)) {
        const dx = Math.sign(pc[0] - ex), dy = Math.sign(pc[1] - ey), n = Math.abs(pc[0] - ex) + Math.abs(pc[1] - ey);
        let clear = n > 0 && n <= 9; for (let s = 1; s < n && clear; s++) if (!this.enemyFree(e, ex + dx * s, ey + dy * s)) clear = false;
        if (clear) { e.dashing = true; e.dx = dx; e.dy = dy; e.dashT = B.dash; e.wait = 0.35; this.ev.push({ t: 'charge', x: e.x, y: e.y }); }
      }
    }
  }

  // ───────── battle: shrinking arena, round end
  suddenDeath(dt) {
    if (this.time < this.o.roundTime) return;
    if (!this.hurry) { this.hurry = true; this.ev.push({ t: 'hurry' }); }
    this.sdT -= dt;
    if (this.sdT > 0 || this.sdi >= this.sdOrder.length) return;
    this.sdT = 0.26;
    const i = this.sdOrder[this.sdi++], x = i % W, y = (i / W) | 0;
    if (this.cells[i] === 1) return;
    this.cells[i] = 1; this.base[i] = 1; this.items[i] = 0; this.hidden[i] = 0; this.fire[i] = 0;
    const b = this.bombAt(x, y); if (b) { this.bombs.splice(this.bombs.indexOf(b), 1); const o = this.players[b.owner]; if (o) o.used = Math.max(0, o.used - 1); this.rebuildBombs(); }
    this.ev.push({ t: 'fall', x, y });
    for (const p of this.players) if (p.alive) { const [cx, cy] = this.cellOf(p); if (cx === x && cy === y) { p.inv = 0; p.shield = 0; this.hurtPlayer(p, -3); } else if (this.solid(cx, cy)) { /* never */ } }
  }
  checkEnd(dt) {
    if (this.adv) {
      const p = this.players[0];
      if (!p.alive && p.lives <= 0) { p.deadT += dt; if (p.deadT > 0.8 && this.state === 'play') { this.state = 'lost'; this.done = true; this.ev.push({ t: 'lost' }); } }
      return;
    }
    const alive = this.players.filter((p) => p.alive);
    if (alive.length > 1) { this.graceT = -1; return; }
    if (this.graceT < 0) { this.graceT = 0.5; return; }
    this.graceT -= dt; if (this.graceT > 0) return;
    const w = alive.length === 1 ? alive[0].i : -1;
    this.roundWinner = w; if (w >= 0) { this.wins[w]++; this.players[w].wins = this.wins[w]; }
    this.state = 'roundEnd'; this.endT = 2.4;
    if (this.wins.some((x) => x >= this.target)) this.winner = this.wins.indexOf(Math.max(...this.wins));
    this.ev.push({ t: 'roundEnd', w, wins: this.wins.slice() });
  }

  // ───────── forced finish (tests / tools)
  finish(won = true) {
    if (this.adv) { this.state = won ? 'won' : 'lost'; this.done = true; this.ev.push({ t: won ? 'won' : 'lost' }); return; }
    const w = won ? 0 : 1; this.wins[w] = this.target; this.winner = w; this.state = 'over'; this.done = true; this.ev.push({ t: 'over', w });
  }
  autopilot(i, on = true) { const p = this.players[i]; if (p) { p.bot = on; p.ai = null; } }

  // ───────── snapshot: compact, JSON-safe. full adds the secrets (hidden items, rng) for exact restores
  snapshot(full = false) {
    const q = (v) => Math.round(v * 100);
    const P = []; for (const p of this.players) P.push(q(p.x), q(p.y), (p.alive ? 1 : 0) | (p.kick ? 2 : 0) | (p.remote ? 4 : 0) | (p.shield ? 8 : 0) | (p.inv > 0 ? 16 : 0) | (p.moving ? 32 : 0) | (p.bot ? 64 : 0), p.bombs, p.used, p.range, p.speed, p.dx + 1 + (p.dy + 1) * 3, p.wins, p.kills, p.lives, p.deaths);
    const B = []; for (const b of this.bombs) B.push(b.id, b.owner, q(b.x), q(b.y), Math.round(b.fuse * 100), b.range, b.remote ? 1 : 0);
    const E = []; for (const e of this.enemies) if (e.alive) E.push(e.id, e.type, q(e.x), q(e.y), e.hp, e.maxHp, (e.boss ? 1 : 0) | (e.inv > 0 ? 2 : 0) | (e.dashing ? 4 : 0), e.dx + 1 + (e.dy + 1) * 3);
    const F = []; for (let i = 0; i < W * H; i++) if (this.fire[i] > 0) F.push(i, Math.round(this.fire[i] * 100), this.fireDir[i]);
    const s = {
      n: this.tickN, st: this.state, rd: this.round, tm: Math.round(this.time * 1000), stT: Math.round(this.stT * 100), endT: Math.round(this.endT * 100), w: this.wins.slice(), wn: this.winner, rw: this.roundWinner,
      c: String.fromCharCode(...this.cells.map((v) => 48 + v)), it: String.fromCharCode(...this.items.map((v) => 48 + v)), F, P, B, E,
      d: this.door ? [this.door.x, this.door.y, this.door.shown ? 1 : 0, this.doorOpen ? 1 : 0] : null, sd: this.sdi, hu: this.hurry ? 1 : 0, nm: this.name,
    };
    if (full) {
      s.h = Array.from(this.hidden); s.r = this.r.get(); s.ar = this.ar.get(); s.ct = Array.from(this.crateT);
      // exact restore: every mutable field (AI scratch state excluded)
      const plain = (o, skip) => { const c = {}; for (const k in o) if (!skip.includes(k)) c[k] = o[k]; return c; };
      s.X = { pl: this.players.map((p) => plain(p, ['ai', 'botOut'])), bo: this.bombs.map((b) => ({ ...b })), en: this.enemies.map((e) => ({ ...e })), fo: Array.from(this.fireOwn), fi: Array.from(this.fire), base: Array.from(this.base), misc: { graceT: this.graceT, sdT: this.sdT, bombId: this.bombId, entId: this.entId, done: this.done, fuse: this.fuse } };
    }
    return s;
  }
  applySnapshot(s) {
    this.tickN = s.n; this.state = s.st; this.round = s.rd; this.time = s.tm / 1000; this.stT = s.stT / 100; this.endT = s.endT / 100; this.wins = s.w.slice(); this.winner = s.wn; this.roundWinner = s.rw; this.name = s.nm ?? this.name;
    for (let i = 0; i < W * H; i++) { this.cells[i] = s.c.charCodeAt(i) - 48; this.items[i] = s.it.charCodeAt(i) - 48; }
    this.fire.fill(0); this.fireDir.fill(0);
    for (let j = 0; j < s.F.length; j += 3) { this.fire[s.F[j]] = s.F[j + 1] / 100; this.fireDir[s.F[j]] = s.F[j + 2]; }
    this.players.forEach((p, i) => {
      const k = i * PSTRIDE, A = s.P; if (k >= A.length) return;
      p.x = A[k] / 100; p.y = A[k + 1] / 100; const f = A[k + 2];
      p.alive = !!(f & 1); p.kick = !!(f & 2); p.remote = !!(f & 4); p.shield = f & 8 ? 1 : 0; p.inv = f & 16 ? 0.5 : 0; p.moving = !!(f & 32); p.bot = !!(f & 64);
      p.bombs = A[k + 3]; p.used = A[k + 4]; p.range = A[k + 5]; p.speed = A[k + 6]; const d = A[k + 7]; p.dx = (d % 3) - 1; p.dy = Math.floor(d / 3) - 1;
      p.wins = A[k + 8]; p.kills = A[k + 9]; p.lives = A[k + 10]; p.deaths = A[k + 11];
    });
    const byId = new Map(this.bombs.map((b) => [b.id, b]));
    this.bombs = [];
    for (let j = 0; j < s.B.length; j += 7) { const b = byId.get(s.B[j]) || { id: s.B[j], age: 0, kx: 0, ky: 0 }; Object.assign(b, { owner: s.B[j + 1], x: s.B[j + 2] / 100, y: s.B[j + 3] / 100, fuse: s.B[j + 4] / 100, range: s.B[j + 5], remote: !!s.B[j + 6] }); b.cx = near(b.x); b.cy = near(b.y); this.bombs.push(b); }
    this.rebuildBombs();
    const eById = new Map(this.enemies.map((e) => [e.id, e]));
    this.enemies = [];
    for (let j = 0; j < s.E.length; j += 8) { const e = eById.get(s.E[j]) || { id: s.E[j], r: 0.42 }; const f = s.E[j + 6], d = s.E[j + 7]; Object.assign(e, { type: s.E[j + 1], x: s.E[j + 2] / 100, y: s.E[j + 3] / 100, hp: s.E[j + 4], maxHp: s.E[j + 5], boss: !!(f & 1), inv: f & 2 ? 0.3 : 0, dashing: !!(f & 4), alive: true, dx: (d % 3) - 1, dy: Math.floor(d / 3) - 1 }); this.enemies.push(e); }
    this.boss = this.enemies.find((e) => e.boss) || null;
    if (s.d) { this.door = { x: s.d[0], y: s.d[1], shown: !!s.d[2] }; this.doorOpen = !!s.d[3]; } else { this.door = null; this.doorOpen = false; }
    this.sdi = s.sd; this.hurry = !!s.hu;
    if (s.h) { this.hidden = Int8Array.from(s.h); this.r.set(s.r); this.ar.set(s.ar); this.crateT = Float32Array.from(s.ct); }
    if (s.X) {
      s.X.pl.forEach((q, i) => { if (this.players[i]) Object.assign(this.players[i], q, { ai: null }); });
      this.bombs = s.X.bo.map((b) => ({ ...b })); this.rebuildBombs();
      this.enemies = s.X.en.map((e) => ({ ...e })); this.boss = this.enemies.find((e) => e.boss) || null;
      this.fireOwn = Int8Array.from(s.X.fo); this.fire = Float32Array.from(s.X.fi); this.base = Uint8Array.from(s.X.base); Object.assign(this, s.X.misc);
    }
    return this;
  }
  hash() { return hashStr(JSON.stringify(this.snapshot(true))); }
}

// cells of the arena from the outer ring inwards (sudden death), down to the very last one
function spiral() {
  const out = [];
  let x0 = 1, y0 = 1, x1 = W - 2, y1 = H - 2;
  while (x0 <= x1 && y0 <= y1) {
    for (let x = x0; x <= x1; x++) out.push(idx(x, y0));
    for (let y = y0 + 1; y <= y1; y++) out.push(idx(x1, y));
    if (y1 > y0) for (let x = x1 - 1; x >= x0; x--) out.push(idx(x, y1));
    if (x1 > x0) for (let y = y1 - 1; y > y0; y--) out.push(idx(x0, y));
    x0++; y0++; x1--; y1--;
  }
  return out;
}
export { clamp };
