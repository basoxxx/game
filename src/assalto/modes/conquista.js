// Assalto Baso — Conquista: two teams of 6-12 (12-24 participants, bots fill the seats) fight for 3-5 flags on a
// large outdoor map with vehicles. Pure sim code: the view plugin is conquista-view.js.
//   Tickets: each team starts with CQ.tickets(n). Every time one of yours goes out of play the team loses one;
//   holding more flags than the enemy drains theirs (CQ.bleed per second per flag of advantage). A team at 0
//   tickets loses; at the time limit the team with more tickets wins.
//   Flags: stand inside the ring to capture (riders of a vehicle count). The side with more people inside
//   pushes the flag: an enemy flag is first neutralised, then taken. Equal numbers: contested, nothing moves.
//   Spawning: at the base (vehicle pads, gear crates) or at an owned flag that is not under attack. While out of
//   play, E cycles the choice (auto -> base -> each owned flag); auto picks the front-line flag.
//   Vehicles: the bases' pads (vehicles/base.js addPad) respawn them; Martello launchers and Tagliola mines are
//   picked up at the bases.
//   Bots: capture the flags (spread over the targets, defend the ones under attack), some board vehicles and
//   drive to the flags (vehicleGoal), passengers get out to fight at a flag, gunners use the turrets, bots with a
//   launcher lock and fire at enemy vehicles, some lay mines on the roads near the flags they hold.
//
// Map data (any map can carry it; flags 3-5):
//   map.conquista = {
//     flags: [{ id: 'A', name, x, z, r }],
//     bases: [{ team, x, z, r, yaw, spawns: [[x, z, yaw]], pads: [{ kind, x, z, yaw, delay }], pickups: [{ kind, x, z, every }] }] (one per team),
//     pickups?: [{ kind, x, z, every }],    // neutral gear
//   }
//   map.roads?: [[[x, z], ...]] polylines (drawn by the view, used by the bots for mines); map.deco?.trees: [[x, y, z, s, kind]]
import { TEAMS } from '../meta.js';
import { wrapA } from '../sim.js';
import { finish, WARM } from './common.js';
import { Entities } from '../vehicles/base.js';
import '../vehicles/jeep.js';
import '../vehicles/blindo.js';
import { VWEAPONS } from '../vehicles/weapons.js';
import { terrainNav } from '../vehicles/terrainnav.js';
import { vehPrompt, vehPanel, vehTags, vehRadar } from '../vehicles/hud.js';
import './valle.js';

const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const CQ = {
  tickets: (n) => Math.round(80 + 5 * n),   // 12 -> 140, 24 -> 200
  bleed: 0.25,        // tickets per second per flag of advantage
  capT: 10,           // seconds for one player to take a neutral flag (neutralising an enemy one takes as long)
  timeLimit: 20 * 60,
  respawn: 6,
};
const SP_AUTO = -2, SP_BASE = -1;

function cqData(S) {
  const D = S.map.conquista;
  if (!D || !D.flags?.length || !D.bases?.length) throw new Error('mappa senza conquista');
  return D;
}
export const flagsOwned = (S, t) => S.cq.flags.filter((f) => f.own === t).length;
// people of each team inside a flag's ring (riders of vehicles count)
function inside(S, f) {
  let a = 0, b = 0;
  const fy = f.y;
  for (const p of S.players) {
    if (!p.alive || Math.abs(p.y - fy) > 8) continue;
    const dx = p.x - f.x, dz = p.z - f.z;
    if (dx * dx + dz * dz > f.r * f.r) continue;
    if (p.team === 0) a++; else if (p.team === 1) b++;
  }
  return [a, b];
}
const contested = (S, f, team) => S.players.some((q) => q.alive && q.team !== team && Math.hypot(q.x - f.x, q.z - f.z) < f.r * 1.6);
// distance to the map's roads (Infinity without roads)
function roadDist(map, x, z) {
  let d = Infinity;
  for (const R of map.roads || []) for (let i = 0; i + 1 < R.length; i++) {
    const a = R[i], b = R[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], L = dx * dx + dz * dz;
    const t = clamp(((x - a[0]) * dx + (z - a[1]) * dz) / (L || 1), 0, 1);
    d = Math.min(d, Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t));
  }
  return d;
}

// ───────── spawning
function spawnAround(S, p, x, z, r0, face) {
  const W = S.world;
  for (let k = 0; k < 12; k++) {
    const a = S.rng() * TAU, r = r0 + S.rng() * 3, sx = x + Math.cos(a) * r, sz = z + Math.sin(a) * r;
    if (sx < 4 || sz < 4 || sx > S.map.W - 4 || sz > S.map.D - 4) continue;
    const g = W.ground(sx, sz);
    if (W.boxTop(sx, sz, g + 30, 0.4, 1) - g > 0.3 || W.overlaps(sx - 0.4, g + 0.2, sz - 0.4, sx + 0.4, g + 1.8, sz + 0.4, 1) >= 0) continue;
    S.spawnAt(p, sx, g, sz, face ?? Math.atan2(-(x - sx), -(z - sz)) + Math.PI);
    return true;
  }
  return false;
}
// the flag on the front line: owned, safe, closest to a flag we do not own
function frontFlag(S, team) {
  const F = S.cq.flags, mine = F.filter((f) => f.own === team && !contested(S, f, team)), other = F.filter((f) => f.own !== team);
  if (!mine.length) return null;
  if (!other.length) return mine[0];
  let best = null, bd = 1e9;
  for (const f of mine) for (const o of other) { const d = Math.hypot(f.x - o.x, f.z - o.z); if (d < bd) { bd = d; best = f; } }
  return best;
}
const freePadVehicle = (S, team) => S.ents.list.some((e) => e.alive && !e.gone && e.pad >= 0 && e.home === team && !e.crew().length && Math.hypot(e.x - S.cq.bases[team].x, e.z - S.cq.bases[team].z) < 30);
export function spawnPoint(S, p) {
  const C = S.cq, team = p.team & 1, sel = p.cqSp ?? SP_AUTO;
  if (sel >= 0) { const f = C.flags[sel]; if (f && f.own === team && !contested(S, f, team)) return { flag: f }; }
  if (sel === SP_BASE) return { base: C.bases[team] };
  const f = frontFlag(S, team);
  // auto: the front, now and then the base (the vehicles); vehicle-minded bots go to the base when one waits there
  if (!f) return { base: C.bases[team] };
  if (p.bot && p.brain?.cq?.role === 'mezzo' && freePadVehicle(S, team)) return { base: C.bases[team] };
  return S.rng() < 0.75 ? { flag: f } : { base: C.bases[team] };
}
function spawn(S, p) {
  const sp = spawnPoint(S, p), B = S.cq.bases[p.team & 1];
  let done = false;
  if (sp.flag) done = spawnAround(S, p, sp.flag.x, sp.flag.z, sp.flag.r * 0.5 + 2);
  if (!done) {
    const s = S.pickSpawn(p, B.spawns);
    S.spawnAt(p, s[0], S.world.ground(s[0], s[1]), s[1], s[2] ?? B.yaw ?? 0);
  }
  S.loadout(p);
  if (p.brain?.cq) p.brain.cq.flag = -1;
}
// the spawn choices a player can cycle through while out of play
export function spawnChoices(S, team) { return [SP_AUTO, SP_BASE, ...S.cq.flags.map((f, i) => (f.own === team ? i : -9)).filter((i) => i >= 0)]; }
export const spawnName = (S, sel) => (sel === SP_AUTO ? 'automatico' : sel === SP_BASE ? 'base' : `bandiera ${S.cq.flags[sel]?.id || ''}`);

// ───────── rules
const RULES = {
  respawnDelay: CQ.respawn, spawnProtect: 2, needNav: true,
  nav: (S) => terrainNav(S.map, S.world),
  init(S) {
    const D = cqData(S), n = S.players.length;
    const start = S.o.tickets || CQ.tickets(n);
    S.timeLimit = S.o.timeLimit || CQ.timeLimit; S.target = start; S.finish = () => finish(S);
    S.state = 'warm'; S.stateT = WARM; S.liveAt = 0;
    S.cq = {
      start, T: [start, start], low: [false, false],
      flags: D.flags.slice(0, 5).map((f, i) => ({ i, id: f.id || 'ABCDE'[i], name: f.name || '', x: f.x, z: f.z, r: f.r || 10, y: S.world.ground(f.x, f.z), own: f.own ?? -1, v: f.own === 0 ? 1 : f.own === 1 ? -1 : 0 })),
      bases: [0, 1].map((t) => { const b = D.bases.find((q) => q.team === t) || D.bases[t]; return { ...b, team: t, spawns: b.spawns?.length ? b.spawns : [[b.x, b.z, b.yaw || 0]] }; }),
    };
    S.score = [start, start];
    new Entities(S);
    for (const b of S.cq.bases) {
      for (const pad of b.pads || []) S.ents.addPad({ ...pad, team: b.team });
      for (const pk of b.pickups || []) S.ents.addPickup(pk);
    }
    for (const pk of D.pickups || []) S.ents.addPickup(pk);
    for (const p of S.players) { p.team &= 1; p.cqSp = SP_AUTO; p.cqUse = false; spawn(S, p); }
  },
  frozen: (S) => S.state === 'warm' || S.state === 'over',
  tick(S, dt) {
    const C = S.cq;
    if (S.state === 'warm') { S.stateT -= dt; if (S.stateT <= 0) { S.state = 'live'; S.liveAt = S.t; S.ev.push({ k: 'go' }); } return; }
    if (S.state === 'over') { S.stateT += dt; return; }
    // spawn choice of the players out of play (E cycles; the host reads every player's input)
    for (const p of S.players) {
      const u = !!p.inp?.use;
      if (!p.alive && u && !p.cqUse) { const L = spawnChoices(S, p.team), k = L.indexOf(p.cqSp ?? SP_AUTO); p.cqSp = L[(k + 1) % L.length]; }
      p.cqUse = u;
    }
    // flags
    for (const f of C.flags) {
      const [a, b] = inside(S, f), d = a - b;
      if (d !== 0) {
        const k = Math.min(3, Math.abs(d)), rate = (1 + 0.5 * (k - 1)) / CQ.capT;
        f.v = clamp(f.v + (d > 0 ? rate : -rate) * dt, -1, 1);
      } else if (!a && !b) {
        const home = f.own === 0 ? 1 : f.own === 1 ? -1 : 0;
        f.v += clamp(home - f.v, -0.08 * dt, 0.08 * dt);
      }
      const was = f.own;
      if ((f.own === 0 && f.v <= 0) || (f.own === 1 && f.v >= 0)) f.own = -1;
      if (f.own !== 0 && f.v >= 1) f.own = 0;
      else if (f.own !== 1 && f.v <= -1) f.own = 1;
      if (f.own !== was) {
        const by = f.own >= 0 ? f.own : 1 - was;
        S.ev.push({ k: 'cq', t: f.own >= 0 ? 'cap' : 'neutral', f: f.i, team: by, was });
        for (const p of S.players) if (p.alive && p.team === by && Math.hypot(p.x - f.x, p.z - f.z) < f.r) p.score += f.own >= 0 ? 10 : 5;
      }
    }
    // tickets: the side with more flags drains the other
    const o0 = flagsOwned(S, 0), o1 = flagsOwned(S, 1);
    if (o0 !== o1) { const lose = o0 > o1 ? 1 : 0; C.T[lose] = Math.max(0, C.T[lose] - CQ.bleed * Math.abs(o0 - o1) * dt); }
    for (let t = 0; t < 2; t++) if (!C.low[t] && C.T[t] <= C.start * 0.25) { C.low[t] = true; S.ev.push({ k: 'cq', t: 'low', team: t }); }
    S.score = [Math.ceil(C.T[0]), Math.ceil(C.T[1])];
    if (C.T[0] <= 0 || C.T[1] <= 0 || S.t - S.liveAt >= S.timeLimit) S.finish();
  },
  post(S, dt) { if (S.state !== 'warm') S.ents.step(dt); },
  use(S, p, held, pressed) { if (pressed && S.state === 'live') S.ents.use(p); },
  spawn,
  respawn: (S) => S.state !== 'over',
  onKill(S, v) {
    if (S.state !== 'live') return;
    const C = S.cq; C.T[v.team & 1] = Math.max(0, C.T[v.team & 1] - 1);
  },
  result(S) {
    const T = S.cq.T.map((t) => Math.ceil(t));
    const winner = T[0] === T[1] ? -1 : T[0] > T[1] ? 0 : 1;
    return { mode: 'conquista', winnerTeam: winner, score: T, flags: [flagsOwned(S, 0), flagsOwned(S, 1)] };
  },
  vehicleGoal, passengerOut, botTweak,
};

// ───────── bots
const ROLES = ['mezzo', 'fante', 'razzo', 'fante'];
function brainOf(S, p, brain) {
  const st = brain.cq ||= { role: ROLES[p.i % 4], flag: -1, pickT: 0, ox: 0, oz: 0, outT: -99, wasRide: false, enterT: 0, mine: 0, rk: -99 };
  if (st.wasRide && !p.ride) st.outT = S.t;
  if (!st.wasRide && p.ride) st.enterT = S.t;
  st.wasRide = !!p.ride;
  return st;
}
// which flag to go for: the closest that is not ours, now and then one of ours under attack; spread a little
function pickFlag(S, p, st, x, z) {
  const F = S.cq.flags;
  if (st.flag >= 0 && S.t < st.pickT) { const f = F[st.flag]; if (f.own !== p.team || contested(S, f, p.team)) return f; }
  let best = null, bs = 1e9;
  for (const f of F) {
    const d = Math.hypot(f.x - x, f.z - z);
    let s = d + S.rng() * 60;
    if (f.own === p.team) s += contested(S, f, p.team) ? 20 : 400;
    if (s < bs) { bs = s; best = f; }
  }
  st.flag = best.i; st.pickT = S.t + 8 + S.rng() * 6;
  const a = S.rng() * TAU, r = S.rng() * best.r * 0.55; st.ox = Math.cos(a) * r; st.oz = Math.sin(a) * r;
  return best;
}
function usableVehicle(S, p, R) {
  let best = null, bd = R;
  for (const e of S.ents.list) {
    if (!e.alive || e.gone || !e.seats || e.burning || e.flipped || e.speed > 2.5) continue;
    if (e.team >= 0 && e.team !== p.team) continue;
    if (e.bestSeat(p) < 0 || !e.canEnter(p, e.bestSeat(p))) continue;
    const d = Math.hypot(e.x - p.x, e.z - p.z);
    if (d < bd) { bd = d; best = e; }
  }
  return best;
}
function botGoal(S, p, brain) {
  const st = brainOf(S, p, brain);
  if (p.ride) return { x: p.x, y: p.y, z: p.z, r: 99 };
  if (S.state !== 'live') return null;
  // board a vehicle: the vehicle-minded ones look further
  if (S.t - st.outT > 18) {
    const e = usableVehicle(S, p, st.role === 'mezzo' ? 45 : 10);
    if (e) {
      if (S.ents.near(p) === e) return { x: p.x, y: p.y, z: p.z, r: 9, use: (S.tick + p.i) % 16 < 8 };
      return { x: e.x, y: e.y, z: e.z, r: 0.8 };
    }
  }
  // the launcher crate at the base
  if (st.role === 'razzo' && !p.guns[2]) {
    const want = (p.i >> 2) % 2 ? 'tagliola' : 'razzo';
    let pk = null, bd = 40;
    for (const P of S.ents.pick) { if (P.t > 0) continue; const d = Math.hypot(P.x - p.x, P.z - p.z) + (P.kind === want ? 0 : 25); if (d < bd) { bd = d; pk = P; } }
    if (pk) return { x: pk.x, y: pk.y, z: pk.z, r: 0.6 };
  }
  const f = pickFlag(S, p, st, p.x, p.z);
  return { x: f.x + st.ox, y: f.y, z: f.z + st.oz, r: 2.5 };
}
function vehicleGoal(S, p, e, brain) {
  const st = brainOf(S, p, brain);
  if (S.state !== 'live') return null;
  // a few seconds at the pad for passengers to climb in
  if (S.t - st.enterT < 3.5 && e.seats.some((i) => i < 0)) return { x: e.x, z: e.z, r: 50 };
  const f = pickFlag(S, p, st, e.x, e.z);
  return { x: f.x + st.ox * 0.5, z: f.z + st.oz * 0.5, r: f.r * 0.55 };
}
// passengers jump out to fight once the vehicle stops at a flag that is not ours
function passengerOut(S, p, e, brain) {
  if (e.speed > 1.5) return false;
  const f = S.cq.flags.find((q) => Math.hypot(q.x - e.x, q.z - e.z) < q.r + 4);
  if (!f || f.own === p.team) return false;
  const st = brainOf(S, p, brain); st.outT = S.t;
  return true;
}
function enemyVehicle(S, p, R) {
  let best = null, bd = R;
  const ey = S.eye(p);
  for (const e of S.ents.list) {
    if (!e.alive || e.gone || !e.seats || !e.crew().length || e.team === p.team) continue;
    const d = Math.hypot(e.x - p.x, e.z - p.z); if (d > bd) continue;
    if (!S.world.clear(p.x, ey, p.z, e.x, e.y + e.h * 0.6, e.z, 3)) continue;
    bd = d; best = e;
  }
  return best;
}
// the bots' gear: lock and fire the launcher at enemy vehicles, lay mines on the roads near our flags
function botTweak(S, brain, inp) {
  const p = brain.p;
  if (!p.alive || p.ride || S.state !== 'live') return;
  const st = brainOf(S, p, brain), g2 = p.guns[2], dt = 1 / 60;
  if (g2?.id === 'razzo' && (g2.mag > 0 || g2.res > 0)) {
    const e = enemyVehicle(S, p, 110);
    if (e) {
      st.rk = S.t;
      if (p.cur !== 2) { inp.slot = 2; inp.fire = false; return; }
      const ey = S.eye(p), d = Math.hypot(e.x - p.x, e.z - p.z);
      const wy = Math.atan2(-(e.x - p.x), -(e.z - p.z)), wp = Math.atan2(e.y + e.h * 0.5 - ey, d), mt = brain.D.turn * dt;
      inp.yaw = p.yaw + clamp(wrapA(wy - p.yaw), -mt, mt); inp.pitch = p.pitch + clamp(wp - p.pitch, -mt, mt);
      inp.ads = true; inp.mx = 0; inp.mz = 0; inp.sprint = false;
      const L = S.ents.lockOf(p, false);
      inp.fire = !!(L && L.t >= VWEAPONS.razzo.lock.time) && (S.tick & 7) < 2;
      if (g2.mag === 0) inp.reload = true;
      return;
    }
  }
  if (g2?.id === 'tagliola' && g2.mag + g2.res > 0 && !brain.tgt) {
    if (st.mine) {
      if (p.cur !== 2) inp.slot = 2; else { inp.fire = (S.tick & 15) < 2; inp.mx = 0; inp.mz = 0; }
      if (S.t - st.mine > 2.5) st.mine = 0;
      return;
    }
    if ((S.tick + p.i) % 30 === 0 && (!S.map.roads || roadDist(S.map, p.x, p.z) < 8) && S.cq.flags.some((f) => f.own === p.team && Math.hypot(f.x - p.x, f.z - p.z) < f.r + 40) && S.rng() < 0.5) st.mine = S.t;
  }
  if (p.cur === 2 && S.t - st.rk > 2 && !st.mine) inp.slot = p.guns[0] ? 0 : 1;
}
// enemies: people in sight (not those inside an armoured hull) and the enemy vehicles with a crew
function botEnemies(S, p) {
  const out = [];
  for (const q of S.players) if (q !== p && q.alive && q.team !== p.team && !q.ride?.hidden) out.push(q);
  for (const e of S.ents.list) if (e.alive && !e.gone && e.seats && e.team >= 0 && e.team !== p.team && e.crew().length) out.push(e);
  return out;
}

// ───────── HUD
const fmt = (s) => { s = Math.max(0, Math.ceil(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const teamCol = (t) => (t === 0 || t === 1 ? TEAMS[t].color : '#d9d4c7');
function flagStrip(S, me) {
  const p = S.players[me];
  return `<div class="as-cqf">${S.cq.flags.map((f) => {
    const pct = Math.round(Math.abs(f.v) * 100), side = f.v > 0 ? 0 : f.v < 0 ? 1 : -1, here = p?.alive && Math.hypot(p.x - f.x, p.z - f.z) < f.r;
    return `<span class="${here ? 'here' : ''}" style="--c:${teamCol(f.own)};--p:${teamCol(side)};--v:${pct}%" title="${f.name}"><b>${f.id}</b></span>`;
  }).join('')}</div>`;
}
const hud = {
  intro: () => ['Conquista', 'Prendi e tieni le bandiere: più bandiere hai, più biglietti perde il nemico. E per salire sui mezzi.'],
  top(S, p) {
    const C = S.cq; if (!C) return null;
    const c = S.state === 'warm' ? fmt(S.stateT) : fmt(S.timeLimit - (S.t - (S.liveAt || 0)));
    return [String(Math.ceil(C.T[0])), `${TEAMS[0].name} · ${flagsOwned(S, 0)} bandiere`, String(Math.ceil(C.T[1])), `${TEAMS[1].name} · ${flagsOwned(S, 1)} bandiere`, c, 'Conquista'];
  },
  prompt(S, p) {
    if (!S.cq || !p.alive) return null;
    const v = vehPrompt(S, p); if (v) return v;
    const f = S.cq.flags.find((q) => Math.hypot(q.x - p.x, q.z - p.z) < q.r);
    if (!f) return null;
    const mine = p.team === 0 ? f.v : -f.v;
    if (f.own === p.team && mine >= 0.999) return null;
    const [a, b] = inside(S, f), us = p.team === 0 ? a : b, them = p.team === 0 ? b : a;
    if (us === them) return { text: '', pct: Math.max(0, mine), label: `Bandiera ${f.id} contesa` };
    return { text: '', pct: Math.max(0, Math.abs(f.v)), label: us > them ? (f.own >= 0 && f.own !== p.team ? `Neutralizzo ${f.id}…` : `Conquisto ${f.id}…`) : `Perdiamo ${f.id}!` };
  },
  panel(S, me) {
    if (!S.cq) return '';
    const p = S.players[me];
    let h = flagStrip(S, me) + vehPanel(S, me);
    if (p && !p.alive && S.state !== 'over') h += `<div class="as-cqsp">Rientri tra ${Math.max(0, Math.ceil(p.respawnT))} s · punto: <b>${spawnName(S, p.cqSp ?? SP_AUTO)}</b> · E per cambiare</div>`;
    return h;
  },
  tags(S, p) {
    if (!S.cq) return null;
    const out = S.cq.flags.map((f) => ({ x: f.x, y: f.y + 7.5, z: f.z, c: teamCol(f.own), label: f.id, cls: 'obj' }));
    return out.concat(vehTags(S, p));
  },
  radar(S, p) {
    if (!S.cq) return null;
    return [...S.cq.flags.map((f) => ({ x: f.x, z: f.z, c: teamCol(f.own), r: 6 })), ...vehRadar(S, p)];
  },
  radarZoom: (S, p) => (p.ride ? 0.95 : 1.5),
  event(S, e, me) {
    if (e.k === 'over') { const C = S.cq, w = C.T[0] === C.T[1] ? -1 : C.T[0] > C.T[1] ? 0 : 1; return { banner: [w < 0 ? 'Pareggio' : `Vincono i ${TEAMS[w].name}`, `${Math.ceil(C.T[0])} – ${Math.ceil(C.T[1])} biglietti`, 'big', 3] }; }
    if (e.k !== 'cq') return null;
    const my = S.players[me]?.team, f = S.cq.flags[e.f];
    switch (e.t) {
      case 'cap': return { banner: [e.team === my ? `Bandiera ${f.id} presa` : `Bandiera ${f.id} persa`, f.name, e.team === my ? 'good' : 'bad', 2] };
      case 'neutral': return { banner: [`Bandiera ${f.id} neutralizzata`, f.name, e.team === my ? 'warn' : 'bad', 1.6] };
      case 'low': return { banner: [e.team === my ? 'Pochi biglietti!' : 'Il nemico è agli sgoccioli', e.team === my ? 'Riprendete le bandiere' : 'Tenete le bandiere', e.team === my ? 'bad' : 'good', 2.4] };
    }
    return { banner: null };
  },
};

// ───────── online: flags, tickets, spawn choices and every entity (vehicles, rockets, mines, pickups, pads)
const r2 = (v) => Math.round(v * 100) / 100;
const net = {
  snap: (S) => ({ f: S.cq.flags.map((f) => [f.own, r2(f.v)]), T: S.cq.T.map(r2), l: S.cq.low.map((x) => (x ? 1 : 0)), s: S.players.map((p) => p.cqSp ?? SP_AUTO), e: S.ents.pack() }),
  apply(S, d) {
    if (!d || !S.cq) return;
    d.f.forEach(([own, v], i) => { const f = S.cq.flags[i]; if (f) { f.own = own; f.v = v; } });
    S.cq.T = d.T.slice(); S.cq.low = d.l.map((x) => !!x);
    d.s.forEach((v, i) => { if (S.players[i]) S.players[i].cqSp = v; });
    S.ents.unpack(d.e);
  },
};

export default {
  id: 'conquista', name: 'Conquista', desc: 'Bandiere, biglietti e mezzi su una grande mappa all’aperto.', maps: ['valle'], players: [12, 24], music: 'race',
  setup: (S) => RULES.init(S), rules: RULES, bots: { goal: botGoal, enemies: botEnemies }, hud, net,
  view: () => import('./conquista-view.js'),
};
export { RULES as CONQUISTA_RULES };
