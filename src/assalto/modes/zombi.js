// Assalto Baso — Zombi: wave survival at the Luna Park Spento (1 player + optional bot allies, or online
// co-op 2-4). Stylised undead that crumble to dust: no blood. Pure sim code (no three.js): the view plugin is
// zombi-view.js, loaded by the game through def.view().
//   Waves: count, health and speed grow with the wave (waveCount / waveHp / walkSpeed); types normale,
//   corridore (fast), corazzato (body shots do less), esplosivo (pops close to a player: damage and a push);
//   every 10th wave brings the boss, il Domatore (huge, slams the ground). Max zombies alive at once.
//   Zombies rise in the pocket outside a barricaded window of an open area, tear the planks off, climb in,
//   then follow a flow field (multi-source Dijkstra over the nav graph from every standing player, closed
//   gates skipped). Anti-stall: a zombie that makes no progress for 8 s goes back to a window.
//   Points: per hit, per kill (more for the head and the knife). Spent with E (use) on: gates (open new areas
//   and their windows), wall weapons (or their ammo), barricade repairs (hold E, points per plank), the
//   mystery crate (random weapon, sometimes "dorata" = upgraded; it moves after a few uses), 4 perks.
//   Downed players bleed out in ZCFG.bleed s unless a teammate holds E next to them (ZCFG.revive s, half with
//   Mano Amica). Bled-out players come back at the next wave; the game ends when nobody is standing.
//   Health regenerates after a few seconds without hits. The daily variant adds a twist (ZTWISTS).
import { WEAPONS, TICK, ZTWISTS } from '../meta.js';
import { gun, rayBox } from '../sim.js';
import { finish } from './common.js';

const DT = TICK;
export const ZCFG = { startPts: 500, hitPts: 10, killPts: 60, headPts: 100, knifePts: 130, bossPts: 500, crate: 950, bleed: 30, revive: 4, pause: 10, first: 5, repairT: 0.8, repairPts: 10, repairCap: 400, regenWait: 3.5, regen: 60, planks: 5 };
// hp: health multiplier; spd: multiplier of the wave's walking speed (or fixed m/s with fixed: true)
export const ZTYPES = {
  normale: { id: 'normale', name: 'Zombi', hp: 1, spd: 1, dmg: 40, h: 1.75, w: 0.3, pts: 60, tear: 1.4, climb: 0.9 },
  corridore: { id: 'corridore', name: 'Corridore', hp: 0.7, spd: 4.1, fixed: true, dmg: 28, h: 1.7, w: 0.28, pts: 70, tear: 0.9, climb: 0.5 },
  corazzato: { id: 'corazzato', name: 'Corazzato', hp: 2.2, spd: 0.85, dmg: 55, h: 1.9, w: 0.36, pts: 110, tear: 1.0, climb: 1.0, armour: 0.45 },
  esplosivo: { id: 'esplosivo', name: 'Esplosivo', hp: 0.8, spd: 2.7, fixed: true, dmg: 45, h: 1.6, w: 0.32, pts: 80, tear: 1.2, climb: 0.8 },
  boss: { id: 'boss', name: 'Il Domatore', hp: 1, spd: 2.1, fixed: true, dmg: 70, h: 2.7, w: 0.6, pts: 500, tear: 0, climb: 1.1 },
};
export const ZT = ['normale', 'corridore', 'corazzato', 'esplosivo', 'boss'];
const PH = ['rise', 'win', 'climb', 'chase'];
export const PERKS = {
  pelle: { id: 'pelle', name: 'Pelle Dura', cost: 2500, desc: '200 punti vita', color: '#ff5b6a' },
  lampo: { id: 'lampo', name: 'Ricarica Lampo', cost: 3000, desc: 'ricarichi in metà tempo', color: '#5bd0ff' },
  mano: { id: 'mano', name: 'Mano Amica', cost: 1500, desc: 'rialzi i compagni in metà tempo', color: '#7dff8a' },
  doppio: { id: 'doppio', name: 'Doppio Colpo', cost: 2000, desc: 'spari più in fretta e più forte', color: '#ffc34a' },
};
const CRATE_GUNS = ['zanzara', 'grifone', 'tuono', 'airone', 'vespa'];

// ───────── wave scaling (exported for the tests and the HUD)
export const waveCount = (w, n = 1) => Math.round((6 + 3.2 * w + 0.12 * w * w) * (1 + 0.45 * (Math.max(1, n) - 1)));
export const waveHp = (w) => (w <= 9 ? 90 + 55 * (w - 1) : Math.round(530 * Math.pow(1.1, w - 9)));
export const walkSpeed = (w) => 1.25 + Math.min(1.0, 0.08 * w);
export const maxAlive = (n = 1) => Math.min(34, 18 + 6 * (Math.max(1, n) - 1));
export const spawnGap = (w) => Math.max(0.35, 2.0 - 0.09 * w);
export const isBossWave = (w) => w > 0 && w % 10 === 0;
export const bossHp = (w, n = 1) => Math.round(2400 * (w / 10) * (1 + 0.5 * (Math.max(1, n) - 1)));
export function typeFor(r, w, twist = null) {
  const run = w >= 3 ? Math.min(0.35, 0.05 * (w - 2)) + (twist === 'corsa' ? 0.5 : 0) : twist === 'corsa' ? 0.5 : 0;
  const arm = w >= 5 ? Math.min(0.2, 0.03 * (w - 4)) + (twist === 'corazza' ? 0.3 : 0) : twist === 'corazza' ? 0.25 : 0;
  const pop = w >= 4 ? Math.min(0.14, 0.025 * (w - 3)) : 0;
  if (r < run) return 'corridore';
  if (r < run + arm) return 'corazzato';
  if (r < run + arm + pop) return 'esplosivo';
  return 'normale';
}

const zmap = (S) => S.map.zombi;
const humans = (S) => S.players;
const standing = (S) => S.players.filter((q) => q.alive);
const mulOf = (S) => (S.twist === 'corazza' ? 1.5 : 1);
// the points outside and inside a window, where zombies tear planks and land after climbing in
export function winPts(w) {
  return w.axis === 'x' ? { ox: w.x, oz: w.z + w.out * 0.75, ix: w.x, iz: w.z - w.out * 1.15 } : { ox: w.x + w.out * 0.75, oz: w.z, ix: w.x - w.out * 1.15, iz: w.z };
}
const doorCenter = (d) => ({ x: (d.box.a[0] + d.box.b[0]) / 2, z: (d.box.a[2] + d.box.b[2]) / 2 });

// ───────── rules
const RULES = {
  respawnDelay: 1e9, spawnProtect: 1.5, needNav: true, friendly: false,
  init(S) {
    const Z = zmap(S);
    if (!Z) throw new Error('mappa senza zombi');
    S.target = 0; S.timeLimit = 1e9; S.finish = () => finish(S);
    S.state = 'live'; S.stateT = 0; S.liveAt = 0;
    S.zb = {
      wave: 0, left: 0, toSpawn: 0, state: 'pausa', stateT: ZCFG.first, startT: 0, spawnT: 0, bossDue: 0,
      planks: Array.from({ length: Math.max(...Z.windows.map((w) => w.id)) + 1 }, () => ZCFG.planks), open: {}, areas: Z.areas.map((_, i) => (i === 0 ? 1 : 0)),
      Z: [], zid: 1, kills: 0, bossKills: 0, bossId: 0, revives: 0, downs: 0, rep: {},
      crate: { at: 0, st: 'idle', t: 0, w: '', r: 0, user: -1, uses: 0, moveAt: 4 + Math.floor(S.rng() * 4) },
      flow: null, flowT: 0, best: 0,
    };
    S.doorClosed = (id) => !S.zb.open[id];
    const sp = S.map.spawns[0];
    S.players.forEach((p, i) => {
      p.team = 0; p.pts = ZCFG.startPts;
      const s = sp[i % sp.length];
      S.spawnAt(p, s[0] + (i >= sp.length ? 1 : 0), null, s[1], s[2] || 0);
      kit(S, p);
    });
    S.hittables.push(horde(S));
  },
  frozen: (S) => S.state === 'over',
  tick(S, dt) {
    if (S.state === 'over') { S.stateT += dt; return; }
    const zb = S.zb;
    if (zb.state === 'pausa') {
      zb.stateT -= dt;
      if (zb.stateT <= 0) startWave(S);
    } else if (zb.state === 'ondata') {
      zb.spawnT -= dt;
      const n = humans(S).length, alive = zb.Z.length;
      if (zb.toSpawn > 0 && zb.spawnT <= 0 && alive < maxAlive(n)) {
        zb.spawnT = spawnGap(zb.wave) * (0.7 + S.rng() * 0.6) / (1 + 0.25 * (n - 1));
        const boss = zb.bossDue && S.t - zb.waveT > 3;
        spawnZ(S, boss ? 'boss' : typeFor(S.rng(), zb.wave, S.twist));
        if (boss) zb.bossDue = 0;
      }
      if (zb.left <= 0 && !zb.Z.length && !zb.toSpawn) {
        zb.state = 'pausa'; zb.stateT = ZCFG.pause; zb.best = zb.wave;
        S.ev.push({ k: 'z', t: 'clear', n: zb.wave });
        for (const p of S.players) if (p.alive) { p.frags = Math.min(4, p.frags + 1); if (p.bot) refill(p); }
      }
    }
    // the flow field towards the standing players (4 times a second)
    if (--zb.flowT <= 0 && S.nav) {
      zb.flowT = 15;
      const src = standing(S).map((p) => S.nav.nearest(p.x, p.y, p.z));
      zb.flow = S.nav.flow(src, S.doorClosed, zb.flow || undefined);
    }
    for (let k = zb.Z.length - 1; k >= 0; k--) { const z = zb.Z[k]; if (z) stepZ(S, z, dt); }
    separate(S, zb.Z);
    // the crate
    const C = zb.crate;
    if (C.st === 'roll') { C.t -= dt; if (C.t <= 0) { C.st = 'ready'; C.t = 8; S.ev.push({ k: 'z', t: 'crateready', p: C.user, w: C.w }); } }
    else if (C.st === 'ready') { C.t -= dt; if (C.t <= 0) { C.st = 'idle'; C.user = -1; } }
    // nobody standing: the end
    if (!S.players.some((q) => q.alive)) finish(S);
  },
  post(S) {
    for (const q of S.players) if (q.down && q.revBy >= 0 && !S.players[q.revBy]?.using) q.revBy = -1;
    for (const p of S.players) {
      if (p.alive && S.t - p.lastHitT > ZCFG.regenWait && p.hp < p.maxHp) p.hp = Math.min(p.maxHp, p.hp + ZCFG.regen * DT);
      if (p.useT > 0 && !p.using) p.useT = 0;
      // bot allies cannot shop: they always find some ammo for their primary
      if (p.bot && p.guns[0] && p.guns[0].res < 30) p.guns[0].res = 30;
      p.using = false;
    }
  },
  spawn(S, p) { const s = S.map.spawns[0][p.i % S.map.spawns[0].length]; S.spawnAt(p, s[0], null, s[1], 0); kit(S, p); },
  respawn: () => false,
  onKill(S, v) { if (S.state === 'live') S.ev.push({ k: 'z', t: 'out', p: v.i }); },
  // a player at 0 hp goes down when someone else is still standing (and can come to the rescue)
  down(S, v) {
    if (!S.players.some((q) => q !== v && q.alive)) return false;
    v.down = true; v.alive = false; v.hp = 0; v.downT = ZCFG.bleed; v.vx = v.vz = 0; v.reloadT = 0; v.ads = false; v.deaths++;
    v.perks = []; v.maxHp = 100; v.revT = 0;
    S.zb.downs++;
    S.ev.push({ k: 'z', t: 'down', p: v.i, x: v.x, y: v.y, z: v.z });
    return true;
  },
  downTick(S, p, inp) {
    p.yaw = inp.yaw; p.pitch = inp.pitch;
    if (p.revBy >= 0) return;   // the bleed-out clock stops while someone is reviving
    p.downT -= DT;
    if (p.downT <= 0) {
      p.down = false; p.respawnT = 1e9;
      S.ev.push({ k: 'z', t: 'bleed', p: p.i });
      if (!S.players.some((q) => q.alive)) finish(S);
    }
  },
  use(S, p, held, pressed) {
    if (S.state !== 'live') return;
    const zb = S.zb;
    // revive a downed teammate (hold)
    const q = downNear(S, p);
    if (q) {
      if (!held) { p.useT = 0; if (q.revBy === p.i) q.revBy = -1; return; }
      p.using = true; q.revBy = p.i;
      p.useT += DT / (ZCFG.revive * (p.perks.includes('mano') ? 0.5 : 1));
      if (p.useT >= 1) {
        p.useT = 0; q.revBy = -1; q.down = false; q.alive = true; q.hp = 50; q.lastHitT = S.t; q.inv = 1.5; q.downT = 0; q.ground = true;
        zb.revives++; p.revives = (p.revives || 0) + 1;
        S.ev.push({ k: 'z', t: 'revive', p: q.i, by: p.i });
      }
      return;
    }
    const s = spotAt(S, p);
    if (!s) { p.useT = 0; return; }
    if (s.k === 'win') {
      if (!held) { p.useT = 0; return; }
      p.using = true; p.useT += DT / ZCFG.repairT;
      if (p.useT >= 1) {
        p.useT = 0; zb.planks[s.w.id] = Math.min(ZCFG.planks, zb.planks[s.w.id] + 1);
        const got = zb.rep[p.i] || 0;
        if (got < ZCFG.repairCap) { p.pts += ZCFG.repairPts; zb.rep[p.i] = got + ZCFG.repairPts; }
        S.ev.push({ k: 'z', t: 'plank', p: p.i, w: s.w.id, up: 1 });
      }
      return;
    }
    if (!pressed) return;
    const cost = s.cost || 0;
    if (cost > p.pts) { S.ev.push({ k: 'z', t: 'deny', p: p.i }); return; }
    p.pts -= cost;
    if (s.k === 'door') {
      zb.open[s.d.id] = true; S.world.setDoor(s.d.id, true); zb.areas[s.d.area] = 1;
      // a second gate to the same area opens the area: the twin stays closed until bought
      S.ev.push({ k: 'z', t: 'door', p: p.i, id: s.d.id });
      zb.flowT = 0;
    } else if (s.k === 'wall') {
      const has = p.guns.find((g) => g && g.id === s.b.w);
      if (has) { has.res = Math.round(WEAPONS[has.id].reserve * (has.r >= 2 ? 1.5 : 1)); has.mag = S.magOf(has); }
      else giveGun(S, p, s.b.w, S.twist === 'pistola' && s.b.w === 'vespa' ? 2 : 0);
      S.ev.push({ k: 'z', t: 'buy', p: p.i, w: s.b.w });
    } else if (s.k === 'perk') {
      p.perks.push(s.pk.id);
      if (s.pk.id === 'pelle') { p.maxHp = 200; p.hp = Math.min(200, p.hp + 100); }
      S.ev.push({ k: 'z', t: 'perk', p: p.i, id: s.pk.id });
    } else if (s.k === 'crate') {
      const C = zb.crate, cur = p.guns[0]?.id;
      const list = CRATE_GUNS.filter((w) => w !== cur);
      C.st = 'roll'; C.t = 3; C.user = p.i; C.w = list[Math.floor(S.rng() * list.length)]; C.r = S.rng() < 0.25 ? 2 : 0; C.uses++;
      S.ev.push({ k: 'z', t: 'crate', p: p.i });
      // after a few uses the crate moves to another open area (the points come back)
      if (C.uses >= C.moveAt) {
        const opts = zmap(S).crates.map((c, i) => [c, i]).filter(([c, i]) => i !== C.at && zb.areas[c.area]);
        if (opts.length) {
          C.st = 'idle'; C.user = -1; p.pts += cost; C.uses = 0; C.moveAt = 4 + Math.floor(S.rng() * 4);
          C.at = opts[Math.floor(S.rng() * opts.length)][1];
          S.ev.push({ k: 'z', t: 'cratemove', at: C.at });
        }
      }
    } else if (s.k === 'take') {
      const C = zb.crate;
      giveGun(S, p, C.w, C.r); C.st = 'idle'; C.user = -1;
      S.ev.push({ k: 'z', t: 'buy', p: p.i, w: C.w, r: C.r });
    }
  },
  result(S) {
    const zb = S.zb;
    return { mode: 'zombi', wave: zb.wave, waves: zb.best, zkills: zb.kills, boss: zb.bossKills, revives: zb.revives, twist: S.twist || null };
  },
};

function kit(S, p) {
  p.guns = [null, gun('vespa', S.twist === 'pistola' ? { r: 2 } : {}), null]; p.cur = 1; p.frags = 2; p.smokes = 0; p.armour = 0;
  p.maxHp = 100; p.hp = 100; p.perks = []; p.revBy = -1; p.useT = 0;
  // bot allies cannot shop: they bring a primary and get their ammo back after every wave
  if (p.bot) { p.guns[0] = gun(S.twist === 'pistola' ? 'vespa' : 'zanzara'); if (p.guns[0].id === 'vespa') p.guns[0] = null; else p.cur = 0; }
}
function refill(p) { for (const g of p.guns) if (g) g.res = WEAPONS[g.id].reserve; }
function giveGun(S, p, id, r = 0) {
  const slot = WEAPONS[id].slot === 1 ? 1 : 0;
  p.guns[slot] = gun(id, { r });
  p.cur = slot; p.switchT = 0.5; p.reloadT = 0; p.shotN = 0;
  S.ev.push({ k: 'switch', p: p.i, s: slot });
}
function startWave(S) {
  const zb = S.zb, n = humans(S).length;
  zb.wave++; zb.state = 'ondata'; zb.startT = zb.wave === 1 ? S.t : zb.startT || S.t; zb.waveT = S.t;
  zb.toSpawn = waveCount(zb.wave, n); zb.left = zb.toSpawn; zb.spawnT = 1.5; zb.rep = {};
  zb.bossDue = isBossWave(zb.wave) ? 1 : 0;
  if (zb.bossDue) { zb.toSpawn++; zb.left++; }
  // the bled-out come back
  for (const p of S.players) if (!p.alive && !p.down) { RULES.spawn(S, p); S.ev.push({ k: 'z', t: 'back', p: p.i }); }
  S.ev.push({ k: 'z', t: 'wave', n: zb.wave, boss: zb.bossDue });
  if (zb.wave === 1) S.ev.push({ k: 'go' });
}

// ───────── zombies
function activeWindows(S) { const zb = S.zb; return zmap(S).windows.filter((w) => zb.areas[w.area]); }
function pickWindow(S) {
  const W = activeWindows(S), P = standing(S);
  let tot = 0;
  const wt = W.map((w) => { const d = P.length ? Math.min(...P.map((p) => Math.hypot(p.x - w.x, p.z - w.z))) : 30; const k = d < 25 ? 3 : d < 40 ? 1.2 : 0.4; tot += k; return k; });
  let r = S.rng() * tot;
  for (let i = 0; i < W.length; i++) { r -= wt[i]; if (r <= 0) return W[i]; }
  return W[W.length - 1];
}
function spawnZ(S, type) {
  const zb = S.zb, T = ZTYPES[type], n = humans(S).length, w = pickWindow(S);
  if (!w) return;
  const pk = zmap(S).pockets.find((q) => q.win === w.id) || { x: w.x, z: w.z };
  const hp = type === 'boss' ? bossHp(zb.wave, n) : Math.round(waveHp(zb.wave) * T.hp * (1 + 0.1 * (n - 1)));
  const spd = T.fixed ? T.spd * (0.92 + S.rng() * 0.16) : walkSpeed(zb.wave) * T.spd * (0.85 + S.rng() * 0.3);
  const P = winPts(w);
  const z = {
    id: zb.zid++, type, x: pk.x + (S.rng() - 0.5) * 0.8, y: S.world.ground(pk.x, pk.z), z: pk.z + (S.rng() - 0.5) * 0.8, yaw: Math.atan2(-(P.ox - pk.x), -(P.oz - pk.z)), vx: 0, vz: 0,
    hp, max: hp, h: T.h * (type === 'boss' ? 1 : 0.94 + S.rng() * 0.12), w: T.w, spd, ph: 'rise', t: 0, win: w.id, atk: 0, cd: 0.5, tear: 0, node: -1, nodeT: 0, stuck: 0, lx: pk.x, lz: pk.z, chk: 0,
    fuse: 0, slam: 4, slamT: 0, alive: true, zombie: true, spotted: 1,
  };
  zb.Z.push(z); zb.toSpawn--;
  if (type === 'boss') zb.bossId = z.id;
  S.ev.push({ k: 'z', t: 'rise', id: z.id, x: z.x, y: z.y, z: z.z, ty: ZT.indexOf(type) });
}
// back to a window (after being stuck): keeps its health
function rewind(S, z) {
  const w = pickWindow(S); if (!w) return;
  const pk = zmap(S).pockets.find((q) => q.win === w.id) || { x: w.x, z: w.z };
  z.x = pk.x; z.z = pk.z; z.y = S.world.ground(pk.x, pk.z); z.win = w.id; z.ph = 'rise'; z.t = 0; z.stuck = 0; z.node = -1; z.lx = z.x; z.lz = z.z;
}
function nearestPlayer(S, z) {
  let best = null, bd = 1e9;
  for (const p of S.players) { if (!p.alive) continue; const d = Math.hypot(p.x - z.x, p.z - z.z) + Math.abs(p.y - z.y) * 2; if (d < bd) { bd = d; best = p; } }
  return best;
}
function stepZ(S, z, dt) {
  const zb = S.zb, T = ZTYPES[z.type];
  z.t += dt; if (z.cd > 0) z.cd -= dt;
  if (z.ph === 'rise') { if (z.t >= (z.type === 'boss' ? 1.8 : 1.2)) { z.ph = 'win'; z.t = 0; } return; }
  const w = zmap(S).windows.find((q) => q.id === z.win), P = winPts(w);
  if (z.ph === 'win') {
    const dx = P.ox - z.x, dz = P.oz - z.z, d = Math.hypot(dx, dz);
    if (d > 0.08) { const s = Math.min(d, z.spd * dt * (z.type === 'boss' ? 1.4 : 1)); z.x += dx / d * s; z.z += dz / d * s; z.vx = dx / d * z.spd; z.vz = dz / d * z.spd; z.yaw = Math.atan2(-dx, -dz); return; }
    z.vx = z.vz = 0;
    z.yaw = Math.atan2(-(P.ix - P.ox), -(P.iz - P.oz));
    if (zb.planks[w.id] > 0) {
      if (z.type === 'boss') { zb.planks[w.id] = 0; S.ev.push({ k: 'z', t: 'plank', w: w.id, up: 0, x: w.x, z: w.z }); }
      z.tear += dt;
      if (z.tear >= T.tear) { z.tear = 0; zb.planks[w.id]--; S.ev.push({ k: 'z', t: 'plank', w: w.id, up: 0, x: w.x, z: w.z }); }
      return;
    }
    z.ph = 'climb'; z.t = 0; return;
  }
  if (z.ph === 'climb') {
    const k = Math.min(1, z.t / T.climb);
    z.x = P.ox + (P.ix - P.ox) * k; z.z = P.oz + (P.iz - P.oz) * k;
    z.y = S.world.ground(z.x, z.z) + Math.sin(k * Math.PI) * 1.05;
    if (k >= 1) { z.ph = 'chase'; z.t = 0; z.y = S.world.boxTop(z.x, z.z, 0.6, 0.25, 1); z.lx = z.x; z.lz = z.z; }
    return;
  }
  // chase
  const tgt = nearestPlayer(S, z);
  if (!tgt) { z.vx = z.vz = 0; return; }
  const dPx = tgt.x - z.x, dPz = tgt.z - z.z, dP = Math.hypot(dPx, dPz), reach = 0.75 + z.w;
  // the boss slams the ground: everyone close is pushed away
  if (z.type === 'boss') {
    z.slam -= dt;
    if (z.slamT > 0) {
      z.slamT -= dt; z.vx = z.vz = 0;
      if (z.slamT <= 0) {
        S.ev.push({ k: 'z', t: 'slam', id: z.id, x: z.x, y: z.y, z: z.z });
        for (const q of S.players) {
          if (!q.alive) continue; const d = Math.hypot(q.x - z.x, q.z - z.z); if (d > 5.5) continue;
          const f = 1 - d / 5.5, l = Math.max(0.3, d); q.vx += (q.x - z.x) / l * 11 * f; q.vz += (q.z - z.z) / l * 11 * f; q.vy = Math.max(q.vy, 5 * f); q.ground = false;
          S.damage(q, 15 + 20 * f, null, 'zombi', false, q.x, q.y + 1, q.z, (q.x - z.x) / l, (q.z - z.z) / l);
        }
      }
      return;
    }
    if (z.slam <= 0 && dP < 5) { z.slam = 7; z.slamT = 0.9; S.ev.push({ k: 'z', t: 'windup', id: z.id }); return; }
  }
  // esplosivo: a fuse when close, then it pops
  if (z.type === 'esplosivo') {
    if (z.fuse > 0) { z.fuse -= dt; z.vx = z.vz = 0; if (z.fuse <= 0) { removeZ(S, z); pop(S, z, null, true); } return; }
    if (dP < 1.8 && Math.abs(tgt.y - z.y) < 1.5) { z.fuse = 0.7; S.ev.push({ k: 'z', t: 'fuse', id: z.id }); return; }
  }
  // attack: wind up, then hit if still in reach
  if (z.atk > 0) {
    z.atk -= dt; z.vx *= 0.8; z.vz *= 0.8;
    if (z.atk <= 0) {
      z.cd = 1.0;
      if (dP < reach + 0.6 && Math.abs(tgt.y - z.y) < 1.6) {
        const l = Math.max(0.01, dP), dmg = T.dmg + Math.min(20, zb.wave * 1.2) * (z.type === 'boss' ? 0 : 1);
        S.damage(tgt, dmg, null, 'zombi', false, tgt.x, tgt.y + 1.2, tgt.z, dPx / l, dPz / l);
      }
    }
    return;
  }
  if (dP < reach && Math.abs(tgt.y - z.y) < 1.6) {
    z.vx = z.vz = 0; z.yaw = Math.atan2(-dPx, -dPz);
    if (z.cd <= 0) { z.atk = z.type === 'boss' ? 0.7 : 0.45; S.ev.push({ k: 'z', t: 'swing', id: z.id }); }
    return;
  }
  // where to: the next node down the flow field, or straight at the player when close / off the graph
  const N = S.nav, F = zb.flow;
  let gx = tgt.x, gz = tgt.z;
  if (N && F) {
    if (--z.nodeT <= 0 || z.node < 0) { z.node = N.nearest(z.x, z.y, z.z, 2); z.nodeT = 12 + (z.id % 7); }
    if (z.node >= 0 && F[z.node] < 1e8 && dP > 2.2) {
      const A = N.adj[z.node]; let best = F[z.node], bm = -1;
      for (let j = 0; j < A.length; j += 4) { if (A[j + 3] && S.doorClosed(A[j + 3])) continue; const m = A[j]; if (F[m] < best - 1e-3) { best = F[m]; bm = m; } }
      if (bm >= 0) { gx = N.x[bm]; gz = N.z[bm]; if (Math.hypot(gx - z.x, gz - z.z) < 0.45) z.node = bm; }
    }
  }
  const dx = gx - z.x, dz = gz - z.z, d = Math.hypot(dx, dz) || 1;
  const sp = z.spd;
  z.vx += (dx / d * sp - z.vx) * Math.min(1, dt * 8); z.vz += (dz / d * sp - z.vz) * Math.min(1, dt * 8);
  moveZ(S, z, z.vx * dt, z.vz * dt);
  const ty = Math.atan2(-z.vx, -z.vz), dy = ((ty - z.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI; z.yaw += dy * Math.min(1, dt * 8);
  // anti-stall: every second, has it moved?
  if ((z.chk += dt) >= 1) {
    z.chk = 0;
    const moved = Math.hypot(z.x - z.lx, z.z - z.lz); z.lx = z.x; z.lz = z.z;
    if (moved < 0.3 && dP > 3) { z.stuck++; z.node = -1; if (z.stuck >= 8) rewind(S, z); } else z.stuck = 0;
  }
}
function moveZ(S, z, mx, mz) {
  const W = S.world, r = Math.min(0.32, z.w * 0.9), h = Math.min(1.8, z.h);
  const free = (x, zz) => W.overlaps(x - r, z.y + 0.45, zz - r, x + r, z.y + h, zz + r, 1) < 0;
  if (mx && free(z.x + mx, z.z)) z.x += mx; else z.vx *= 0.5;
  if (mz && free(z.x, z.z + mz)) z.z += mz; else z.vz *= 0.5;
  const g = W.boxTop(z.x, z.z, z.y + 0.6, r - 0.05, 1);
  z.y = g >= z.y ? g : Math.max(g, z.y - 8 * DT);
}
function separate(S, Z) {
  for (let a = 0; a < Z.length; a++) {
    const A = Z[a]; if (A.ph !== 'chase') continue;
    for (let b = a + 1; b < Z.length; b++) {
      const B = Z[b]; if (B.ph !== 'chase') continue;
      const dx = B.x - A.x, dz = B.z - A.z, m = (A.w + B.w) * 1.5, d2 = dx * dx + dz * dz;
      if (d2 >= m * m || Math.abs(A.y - B.y) > 1) continue;
      const d = Math.sqrt(d2) || 0.01, push = (m - d) * 0.25, ux = d > 0.01 ? dx / d : 1, uz = d > 0.01 ? dz / d : 0;
      const ka = B.type === 'boss' ? 1.8 : A.type === 'boss' ? 0.2 : 1;
      moveZ(S, A, -ux * push * ka, -uz * push * ka); moveZ(S, B, ux * push * (2 - ka), uz * push * (2 - ka));
    }
  }
}
function removeZ(S, z) { const zb = S.zb, k = zb.Z.indexOf(z); if (k >= 0) zb.Z.splice(k, 1); zb.left = Math.max(0, zb.left - 1); }
function pop(S, z, owner, hurt) {
  const R = 3.8, x = z.x, y = z.y + 0.9, zz = z.z;
  S.ev.push({ k: 'boom', x, y, z: zz, r: R, w: 'esplosivo' });
  for (const q of S.players) {
    if (!q.alive) continue;
    const d = Math.hypot(q.x - x, q.z - zz); if (d > R || Math.abs(q.y - z.y) > 2.5) continue;
    const f = 1 - d / R, l = Math.max(0.3, d);
    q.vx += (q.x - x) / l * 9 * f; q.vz += (q.z - zz) / l * 9 * f; q.vy = Math.max(q.vy, 4 * f); q.ground = false;
    if (hurt) S.damage(q, ZTYPES.esplosivo.dmg * f + 10, null, 'zombi', false, q.x, q.y + 1, q.z, (q.x - x) / l, (q.z - zz) / l);
  }
  for (const o of S.zb.Z.slice()) { const d = Math.hypot(o.x - x, o.z - zz); if (d < R && o.ph !== 'rise') hurtZ(S, o, 160 * (1 - d / R), owner, false, false); }
}
function hurtZ(S, z, dmg, p, head, melee, x = z.x, y = z.y + z.h * 0.6, zz = z.z) {
  if (S.mirror || z.hp <= 0 || dmg <= 0) return;
  const T = ZTYPES[z.type];
  if (T.armour && !head && !melee) dmg *= T.armour;
  z.hp -= dmg;
  const kill = z.hp <= 0;
  if (p && !kill) p.pts += ZCFG.hitPts * mulOf(S);
  S.ev.push({ k: 'hit', p: p ? p.i : -1, v: -1, dmg: Math.round(dmg), head, x, y, z: zz, kill, zb: z.id });
  if (kill) killZ(S, z, p, head, melee);
}
function killZ(S, z, p, head, melee) {
  const zb = S.zb, T = ZTYPES[z.type];
  removeZ(S, z); zb.kills++;
  if (p) { p.pts += (z.type === 'boss' ? 0 : melee ? ZCFG.knifePts : head ? Math.max(ZCFG.headPts, T.pts) : T.pts) * mulOf(S); p.zk++; p.kills++; p.score++; }
  S.ev.push({ k: 'z', t: 'die', id: z.id, x: z.x, y: z.y, z: z.z, yaw: z.yaw, h: z.h, ty: ZT.indexOf(z.type), p: p ? p.i : -1, head });
  if (z.type === 'boss') { zb.bossKills++; for (const q of S.players) q.pts += ZCFG.bossPts; S.ev.push({ k: 'z', t: 'boss', p: p ? p.i : -1 }); }
  if (z.type === 'esplosivo') pop(S, z, p, false);
}
// the whole horde as one hittable for the sim's rays and blasts
function horde(S) {
  return {
    enemy: true,
    ray(ox, oy, oz, dx, dy, dz, max) {
      let best = null, bt = max;
      const Z = S.zb.Z;
      for (let i = 0; i < Z.length; i++) {
        const z = Z[i]; if (z.ph === 'rise' && z.t < 0.6) continue;
        const s = z.h / 1.75, hb = 0.17 * s, hy = z.y + z.h - 0.17 * s, w = z.w;
        let t = rayBox(ox, oy, oz, dx, dy, dz, z.x - hb, hy - hb, z.z - hb, z.x + hb, hy + hb, z.z + hb, bt);
        if (t < bt) { bt = t; best = { t, id: i, head: true }; continue; }
        t = rayBox(ox, oy, oz, dx, dy, dz, z.x - w, z.y, z.z - w, z.x + w, hy - hb, z.z + w, bt);
        if (t < bt) { bt = t; best = { t, id: i, head: false }; }
      }
      return best;
    },
    damage(id, dmg, p, w, head, x, y, z, dx, dz, melee) { const Z = S.zb.Z[id]; if (Z) hurtZ(S, Z, dmg, p, head, !!melee, x, y, z); },
    blast(x, y, z, dmg, radius, owner) {
      for (const o of S.zb.Z.slice()) { const d = Math.hypot(o.x - x, o.y + 0.9 - y, o.z - z); if (d < radius) hurtZ(S, o, dmg * 1.4 * (1 - d / radius), owner, false, false); }
    },
  };
}

// ───────── what is in reach of E
function downNear(S, p) {
  let best = null, bd = 1.7;
  for (const q of S.players) { if (q === p || !q.down) continue; const d = Math.hypot(q.x - p.x, q.z - p.z); if (d < bd && Math.abs(q.y - p.y) < 1.2) { bd = d; best = q; } }
  return best;
}
export function spotAt(S, p) {
  const Z = zmap(S), zb = S.zb, C = zb.crate;
  let best = null, bd = 1e9;
  const take = (o, d) => { if (d < bd) { bd = d; best = o; } };
  const cr = Z.crates[C.at];
  if (cr) {
    const d = Math.hypot(cr.x - p.x, cr.z - p.z);
    if (d < 1.9) {
      if (C.st === 'ready' && C.user === p.i) return { k: 'take', cost: 0 };
      if (C.st === 'idle' && S.twist !== 'pistola') take({ k: 'crate', cost: ZCFG.crate }, d);
    }
  }
  for (const d of Z.doors) { if (zb.open[d.id]) continue; const c = doorCenter(d), dd = Math.hypot(c.x - p.x, c.z - p.z); if (dd < 2.5) take({ k: 'door', d, cost: d.cost }, dd); }
  for (const b of Z.wallbuys) {
    const dd = Math.hypot(b.x - p.x, b.z - p.z); if (dd > 1.6) continue;
    if (S.twist === 'pistola' && b.w !== 'vespa') continue;
    const has = p.guns.some((g) => g && g.id === b.w);
    take({ k: 'wall', b, has, cost: has ? Math.round(b.cost / 2) : b.cost }, dd);
  }
  for (const pk of Z.perks) {
    const dd = Math.hypot(pk.x - p.x, pk.z - p.z); if (dd > 1.6 || p.perks.includes(pk.id)) continue;
    take({ k: 'perk', pk: PERKS[pk.id], cost: PERKS[pk.id].cost }, dd);
  }
  for (const w of Z.windows) {
    if (!zb.areas[w.area] || zb.planks[w.id] >= ZCFG.planks) continue;
    const P = winPts(w), dd = Math.hypot(P.ix - p.x, P.iz - p.z); if (dd < 1.7) take({ k: 'win', w, cost: 0 }, dd + 0.5);
  }
  return best;
}

// ───────── bots: help the humans, revive, stay close to the group
function botGoal(S, p, brain) {
  const down = S.players.filter((q) => q.down && q !== p).sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0];
  if (down) { const d = Math.hypot(down.x - p.x, down.z - p.z); return d < 1.3 ? { x: p.x, y: p.y, z: p.z, r: 5, use: true } : { x: down.x, y: down.y, z: down.z, r: 1.0 }; }
  const lead = S.players.find((q) => q.human && q.alive) || S.players.find((q) => q.alive && q !== p);
  if (!lead) return brain.dmGoal();
  const a = p.i * 2.1 + Math.floor(S.t / 9) * 0.7, r = 3.2;
  return { x: lead.x + Math.cos(a) * r, y: lead.y, z: lead.z + Math.sin(a) * r, r: 1.8 };
}
const botEnemies = (S) => S.zb.Z.filter((z) => z.ph !== 'rise');

// ───────── HUD
const fmt = (n) => Math.floor(n).toLocaleString('it-IT');
const hud = {
  intro: (S) => ['Zombi', S.twist ? `Sfida del giorno: ${(ZTWISTS.find((t) => t.id === S.twist) || {}).name || ''}` : 'Sopravvivi alle ondate: ogni colpo vale punti, spendili con E'],
  prompt(S, p) {
    if (!S.zb || S.state !== 'live') return null;
    if (p.down) return null;
    if (!p.alive) return null;
    const q = downNear(S, p);
    if (q) return p.useT > 0 ? { text: '', pct: p.useT, label: `Rialzo ${q.name}…`, touch: 'Rialza' } : { text: `Tieni premuto E per rialzare ${q.name}`, touch: 'Rialza' };
    const s = spotAt(S, p); if (!s) return null;
    const poor = s.cost > p.pts ? ' · punti insufficienti' : '';
    switch (s.k) {
      case 'take': return { text: `E: prendi ${gunName(S.zb.crate.w, S.zb.crate.r)}`, touch: 'Prendi' };
      case 'crate': return { text: `E: cassa misteriosa (${fmt(s.cost)})${poor}`, touch: 'Cassa' };
      case 'door': return { text: `E: apri ${s.d.name} (${fmt(s.cost)})${poor}`, touch: 'Apri' };
      case 'wall': return { text: `E: ${s.has ? 'munizioni per ' : 'compra '}${WEAPONS[s.b.w].name} (${fmt(s.cost)})${poor}`, touch: 'Compra' };
      case 'perk': return { text: `E: ${s.pk.name}, ${s.pk.desc} (${fmt(s.cost)})${poor}`, touch: 'Bevi' };
      case 'win': return p.useT > 0 ? { text: '', pct: p.useT, label: 'Inchiodo un’asse…', touch: 'Ripara' } : { text: 'Tieni premuto E per riparare la barricata', touch: 'Ripara' };
    }
    return null;
  },
  panel(S, me) {
    const zb = S.zb; if (!zb) return '';
    const p = S.players[me];
    let h = '';
    const boss = zb.Z.find((z) => z.type === 'boss');
    if (boss) h += `<div class="as-zboss"><b>Il Domatore</b><i style="--v:${Math.max(0, Math.round((boss.hp / boss.max) * 100))}%"></i></div>`;
    if (p.perks?.length) h += `<div class="as-zperks">${p.perks.map((k) => `<span style="--c:${PERKS[k]?.color || '#fff'}">${PERKS[k]?.name || k}</span>`).join('')}</div>`;
    if (!p.alive && !p.down) h += '<div class="as-zback">Rientri all’inizio della prossima ondata</div>';
    if (zb.state === 'pausa' && zb.wave > 0) h += `<div class="as-zback">Ondata ${zb.wave + 1} tra ${Math.ceil(zb.stateT)}</div>`;
    return h;
  },
  tags(S, p) {
    const zb = S.zb; if (!zb) return null;
    const out = [];
    for (const q of S.players) if (q.down && q !== p) out.push({ x: q.x, y: q.y + 0.9, z: q.z, c: '#ff5b6a', label: `${q.name} a terra · ${Math.ceil(q.downT)}`, cls: 'obj' });
    const C = zb.crate, cr = zmap(S).crates[C.at];
    if (C.st === 'ready' && C.user === p.i && cr) out.push({ x: cr.x, y: 1.6, z: cr.z, c: '#ffd25a', label: gunName(C.w, C.r), cls: 'obj' });
    return out;
  },
  radar(S) { const zb = S.zb; return zb ? zb.Z.filter((z) => z.ph === 'chase').map((z) => ({ x: z.x, z: z.z, c: z.type === 'boss' ? '#ff4040' : '#9dff7a', r: z.type === 'boss' ? 5 : 2.2 })) : null; },
  event(S, e, me) {
    if (e.k === 'over') { const zb = S.zb; return { banner: ['Fine della corsa', `Siete arrivati all’ondata ${zb.wave}`, 'big', 3] }; }
    if (e.k !== 'z') return null;
    const nm = (i) => (i === me ? 'Tu' : S.players[i]?.name || '');
    switch (e.t) {
      case 'wave': return { banner: [`Ondata ${e.n}`, e.boss ? 'Arriva il Domatore!' : e.n === 1 ? 'Spara, guadagna punti, sopravvivi' : '', e.boss ? 'bad' : 'big', 2.6] };
      case 'clear': return { banner: ['Ondata superata', `La prossima tra ${ZCFG.pause} secondi: ripara, compra, ricarica`, 'good', 2.6] };
      case 'down': return { banner: e.p === me ? ['A terra!', 'Aspetta che un compagno ti rialzi', 'bad', 2.4] : [`${nm(e.p)} è a terra`, 'Tieni premuto E vicino a lui per rialzarlo', 'warn', 2.2] };
      case 'revive': return { banner: [e.p === me ? 'Di nuovo in piedi!' : `${nm(e.p)} è di nuovo in piedi`, e.by === me ? '' : `Grazie a ${nm(e.by)}`, 'good', 1.8] };
      case 'bleed': return e.p === me ? { banner: ['Sei uscito di scena', 'Rientri alla prossima ondata', 'bad', 2.4] } : { banner: [`${nm(e.p)} è uscito di scena`, '', 'warn', 1.8] };
      case 'door': { const d = zmap(S).doors.find((x) => x.id === e.id); return { banner: [`${d?.name || 'Cancello'} aperto`, zmap(S).areas[d?.area] || '', '', 1.8] }; }
      case 'perk': return e.p === me ? { banner: [PERKS[e.id]?.name || '', PERKS[e.id]?.desc || '', 'good', 1.8] } : { banner: null };
      case 'boss': return { banner: ['Il Domatore si sbriciola!', `+${ZCFG.bossPts} punti a tutti`, 'good', 2.6] };
      case 'cratemove': return { banner: ['La cassa si sposta…', `Ora è in: ${zmap(S).areas[zmap(S).crates[e.at]?.area] || ''}`, 'warn', 2.2] };
      case 'crateready': return e.p === me ? { banner: [gunName(e.w, S.zb.crate.r), 'E per prenderla', '', 1.4] } : { banner: null };
      case 'deny': return e.p === me ? { banner: ['Punti insufficienti', '', 'bad', 1] } : { banner: null };
    }
    return { banner: null };
  },
};
const gunName = (w, r) => `${WEAPONS[w]?.name || w}${r >= 2 ? ' dorata' : ''}`;

// ───────── online: the horde, the barricades, gates and crate in the snapshots
const r2 = (v) => Math.round(v * 100) / 100;
const net = {
  snap(S) {
    const zb = S.zb, C = zb.crate;
    return {
      w: zb.wave, l: zb.left, s: zb.state, T: r2(zb.stateT), st: r2(zb.startT), p: zb.planks, o: Object.keys(zb.open), a: zb.areas,
      c: [C.at, C.st, r2(C.t), C.w, C.r, C.user], k: zb.kills, b: zb.bossKills,
      Z: zb.Z.map((z) => [z.id, ZT.indexOf(z.type), r2(z.x), r2(z.y), r2(z.z), r2(z.yaw), Math.round(z.hp), Math.round(z.max), PH.indexOf(z.ph), r2(z.t), z.atk > 0 || z.slamT > 0 || z.fuse > 0 ? 1 : 0, r2(z.h), r2(z.vx), r2(z.vz)]),
    };
  },
  apply(S, d) {
    const zb = S.zb; if (!zb || !d) return;
    zb.wave = d.w; zb.left = d.l; zb.state = d.s; zb.stateT = d.T; zb.startT = d.st; zb.planks = d.p; zb.areas = d.a; zb.kills = d.k; zb.bossKills = d.b;
    for (const id of d.o) if (!zb.open[id]) { zb.open[id] = true; S.world.setDoor(id, true); }
    const C = zb.crate; [C.at, C.st, C.t, C.w, C.r, C.user] = d.c;
    const old = new Map(zb.Z.map((z) => [z.id, z]));
    zb.Z = d.Z.map(([id, ty, x, y, z, yaw, hp, max, ph, t, atk, h, vx, vz]) => {
      const o = old.get(id) || { id, zombie: true, alive: true, spotted: 1 };
      const T = ZTYPES[ZT[ty]] || ZTYPES.normale;
      return Object.assign(o, { type: T.id, x, y, z, yaw, hp, max, ph: PH[ph] || 'chase', t, atk: atk ? 0.1 : 0, h, w: T.w, vx, vz });
    });
  },
};

export default {
  id: 'zombi', name: 'Zombi', desc: 'Ondate di non-morti al Luna Park Spento: punti, cancelli, barricate e la cassa misteriosa.', maps: ['lunapark'], players: [1, 4], music: 'orda',
  setup: (S) => RULES.init(S), rules: RULES, bots: { goal: botGoal, enemies: botEnemies }, hud, net,
  view: () => import('./zombi-view.js'),
};
export { RULES as ZOMBI_RULES };
