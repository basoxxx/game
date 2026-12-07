// Assalto Baso — Guerra di droni: two squads command their drones from a base and try to destroy the three
// enemy relays. Each player's body stays at the base (it can be shot: it comes back after a few seconds) while
// he flies a fleet of four drones: a scout (marks enemies), an armed quad (shoots drones and bodies, scratches
// relays) and two FPV one-shot bombs (two of them destroy a relay). Keys 1-4 or T / the wheel swap between the
// drones: a drone left behind hovers on its own until its battery ends. E gives the body back, F fires an EMP
// pulse from the drone you fly (disables enemy drones around it and the relay flak for a few seconds).
// Relays shoot at enemy drones that come in range (flak). Destroyed drones are rebuilt after a cooldown.
// Win: the first squad that destroys all the enemy relays; at the time limit the squad with more relays left
// (then more relay health) wins. Pure sim code: drawn by the drone view plugin, online through the drone layer.
import { WARM, spawnTeam, finish } from './common.js';
import { FLEET, LOCK, clamp } from '../drones/config.js';
import { fly } from '../drones/bot.js';

const TIME_LIMIT = 8 * 60, RELAYS = 3, EMP_CD = 20;
const SLOT_OF_DIGIT = { 0: 0, 1: 1, 3: 2, 4: 3 };      // the sim's slot numbers of keys 1 2 3 4 (see input.js)
const mmss = (s) => { s = Math.max(0, Math.ceil(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

export const relaysOf = (S, t) => S.drones.set.list.filter((e) => e.cfg.id === 'relay' && e.team === t);
const alive = (S, t) => relaysOf(S, t).filter((e) => e.alive);

// three relays per squad, in the open (no roof above), apart from each other and from the spawns, on their half
function placeRelays(S) {
  const M = S.map, W = S.world;
  const cen = (L) => { let x = 0, z = 0; for (const s of L) { x += s[0]; z += s[1]; } return { x: x / L.length, z: z / L.length }; };
  const c = [cen(M.spawns[0]), cen(M.spawns[1])];
  const open = (x, z) => W.overlaps(x - 0.9, 0.6, z - 0.9, x + 0.9, 30, z + 0.9, 1) < 0;
  const cand = M.ffa.map((s) => ({ x: s[0], z: s[1] })).filter((q) => open(q.x, q.z) && [...M.spawns[0], ...M.spawns[1]].every((s) => Math.hypot(s[0] - q.x, s[1] - q.z) > 7));
  const out = [[], []], used = [];
  for (let k = 0; k < RELAYS * 2; k++) {
    const t = k % 2;
    const pool = cand.filter((q) => !used.includes(q) && [...out[t]].every((o) => Math.hypot(o.x - q.x, o.z - q.z) > 9));
    pool.sort((a, b) => Math.hypot(a.x - c[t].x, a.z - c[t].z) - Math.hypot(b.x - c[t].x, b.z - c[t].z));
    const q = pool[0] || cand.find((x) => !used.includes(x));
    if (!q) continue;
    used.push(q); out[t].push(q);
  }
  return out;
}

function slotAlive(S, f) { const e = f.id ? S.drones.set.get(f.id) : null; return e && e.alive ? e : null; }
// launch (or take back) slot k of player p's fleet
function select(S, p, k) {
  const f = p.fleet[k]; if (!f || !p.alive || S.state !== 'live') return false;
  const ex = slotAlive(S, f);
  if (ex) { if (ex.st === 0 && ex.link > 0.05) { p.pilot = ex.id; p.fk = k; return true; } return false; }
  if (f.cd > 0) { S.ev.push({ k: 'drone', what: 'deny', p: p.i, why: 'cd' }); return false; }
  if (S.drones.jammedAt(p.x, p.y + 1, p.z, p.team)) { S.ev.push({ k: 'drone', what: 'deny', p: p.i, why: 'jam' }); return false; }
  const x = p.x - Math.sin(p.yaw) * 0.6, z = p.z - Math.cos(p.yaw) * 0.6, y = S.eye(p) + 0.5;
  const e = S.drones.spawn(f.k, p, { x, y, z, yaw: p.yaw });
  f.id = e.id; p.pilot = e.id; p.fk = k;
  return true;
}
function next(S, p, dir = 1) {
  for (let i = 1; i <= p.fleet.length; i++) {
    const k = (((p.fk ?? 0) + dir * i) % p.fleet.length + p.fleet.length) % p.fleet.length, f = p.fleet[k];
    if (slotAlive(S, f) || f.cd <= 0) { if (select(S, p, k)) return true; }
  }
  return false;
}
function emp(S, p) {
  const e = p.pilot ? S.drones.set.get(p.pilot) : null;
  if (!e || !e.alive || p.gcd[2] > 0) { if (e) S.ev.push({ k: 'drone', what: 'deny', p: p.i, why: 'cd' }); return; }
  S.drones.spawn('jammer', p, { x: e.x, y: e.y, z: e.z, m: 1, bat: 6 });
  p.gcd[2] = EMP_CD;
}

const RULES = {
  respawnDelay: 4, spawnProtect: 1.5, noGadgets: true,
  init(S) {
    S.target = RELAYS; S.timeLimit = TIME_LIMIT; S.finish = () => finish(S);
    S.state = 'warm'; S.stateT = WARM + 1;
    const pos = placeRelays(S);
    S.dw = { rel: [[], []] };
    for (let t = 0; t < 2; t++) for (const q of pos[t]) { const y = S.world.boxTop(q.x, q.z, 3, 0.9, 1), e = S.drones.spawn('relay', null, { x: q.x, y, z: q.z, team: t }); S.dw.rel[t].push(e.id); }
    for (const p of S.players) { p.fleet = FLEET.map((f) => ({ k: f.k, cd: 0, id: 0 })); p.fk = 1; spawnTeam(S, p); }
  },
  frozen: (S) => S.state === 'warm' || S.state === 'over',
  tick(S, dt) {
    if (S.state === 'warm') {
      S.stateT -= dt;
      if (S.stateT <= 0) {
        S.state = 'live'; S.liveAt = S.t; S.ev.push({ k: 'go' });
        for (const p of S.players) if (!p.bot) select(S, p, 1);       // the armed quad is up and ready for a human
      }
    } else if (S.state === 'over') S.stateT += dt;
    else if (S.t - S.liveAt >= S.timeLimit) {
      const hp = (t) => alive(S, t).reduce((a, e) => a + e.hp, 0);
      S.dw.byTime = true;
      S.dw.hp = [hp(0), hp(1)];
      finish(S);
    }
  },
  spawn: spawnTeam,
  respawn: (S) => S.state === 'live' || S.state === 'warm',
  onKill() {},
  // input of a human: digits pick a drone, T / wheel swap, E gives the body back (or sends you back to the last drone), F is the EMP
  droneInput(S, p, inp, g1, g2) {
    const slot = inp.slot, wheel = inp.next | 0;
    inp.slot = -1; inp.next = 0;
    if (p.bot) { if (g1) emp(S, p); return true; }
    if (S.state !== 'live' || !p.alive) return true;
    if (slot in SLOT_OF_DIGIT) select(S, p, SLOT_OF_DIGIT[slot]);
    else if (g2 || wheel) next(S, p, wheel < 0 ? -1 : 1);
    if (inp.use && !(p.prev & 128)) {
      p.prev |= 128;
      if (p.pilot) { p.pilot = 0; S.ev.push({ k: 'drone', what: 'recall', p: p.i }); } else if (!select(S, p, p.fk ?? 1)) next(S, p, 1);
    } else if (!inp.use) p.prev &= ~128;
    if (g1) emp(S, p);
    return true;
  },
  droneStep(S, dt) {
    for (const p of S.players) for (let k = 0; k < p.fleet.length; k++) {
      const f = p.fleet[k];
      if (f.id && !slotAlive(S, f)) { f.id = 0; f.cd = Math.max(f.cd, FLEET[k].cd); }
      else if (!f.id && f.cd > 0) f.cd = Math.max(0, f.cd - dt);
    }
  },
  droneEnd(S, e) {
    if (e.cfg.id === 'relay') {
      const t = e.team;
      S.score[1 - t]++;
      S.ev.push({ k: 'drone', what: 'relay', team: t, x: e.x, y: e.y, z: e.z });
      if (!alive(S, t).length) { S.dw.won = 1 - t; finish(S); }
      return;
    }
    const p = S.players[e.owner]; if (!p || !p.fleet) return;
    const k = p.fleet.findIndex((f) => f.id === e.id);
    if (k >= 0) { p.fleet[k].id = 0; p.fleet[k].cd = FLEET[k].cd; }
  },
  dronePack(S) { return S.players.map((p) => [p.fk ?? 0, ...p.fleet.flatMap((f) => [f.id, Math.round(f.cd * 10) / 10])]); },
  droneUnpack(S, a) { a.forEach((row, i) => { const p = S.players[i]; if (!p || !p.fleet) return; p.fk = row[0]; p.fleet.forEach((f, k) => { f.id = row[1 + k * 2]; f.cd = row[2 + k * 2]; }); }); },
  droneHint: (S, p) => '1-4 / T: cambia drone · E: torna al corpo · F: impulso EMP · click: spara o detona',
  // ───────── bots: fly the fleet in turn
  droneBot(S, p, inp) {
    inp.mx = inp.mz = 0; inp.fire = false; inp.jump = inp.crouch = false;
    if (S.state !== 'live' || !p.alive) return;
    const b = p.bd || (p.bd = { t: 0, tgt: 0, wp: 0 });
    const e = p.pilot ? S.drones.set.get(p.pilot) : null;
    if (!e || !e.alive) {
      p.pilot = 0;
      if ((S.tick + p.i * 7) % 20 !== 0) return;
      // pick what to fly: FPVs when there are relays to hit, an armed quad against drones, a scout now and then
      const open = (k) => { const f = p.fleet[k]; return f.cd <= 0 && !slotAlive(S, f); };
      const flying = p.fleet.filter((f) => slotAlive(S, f)).length;
      let k = -1;
      const enemyDrone = S.drones.set.list.some((d) => d.alive && d.team !== p.team && d.cfg.id !== 'relay' && d.cfg.id !== 'jammer');
      if (open(2) && S.rng() < 0.6) k = 2; else if (open(3) && S.rng() < 0.6) k = 3;
      else if (open(1) && (enemyDrone || !flying)) k = 1;
      else if (open(0) && flying < 2 && S.rng() < 0.3) k = 0;
      if (k >= 0 && select(S, p, k)) { b.t = 0; b.tgt = 0; }
      return;
    }
    const f = p.fleet[p.fk], kind = e.cfg.id, enemyT = 1 - p.team;
    b.t += 1 / 60;
    if (e.st === 1 || e.jt > 0.5) { p.pilot = 0; return; }
    const relays = alive(S, enemyT);
    if (kind === 'fpv') {
      let r = b.tgt ? S.drones.set.get(b.tgt) : null;
      if (!r || !r.alive) { r = relays.sort((x, y) => Math.hypot(x.x - e.x, x.z - e.z) - Math.hypot(y.x - e.x, y.z - e.z))[0] || null; b.tgt = r ? r.id : 0; }
      if (!r || b.t > 35) { p.pilot = 0; return; }
      const d = fly(S, e, inp, r.x, r.y + 1.3, r.z, { cruise: 13 });
      if (d < 14 && p.gcd[2] <= 0 && S.rng() < 0.05) inp.gad = true;
      inp.fire = d < 1.8;
    } else if (kind === 'striker') {
      // an enemy drone in sight, else an enemy body near its base, else loiter over our relays
      let tgt = null, bd = 50;
      for (const d of S.drones.set.list) {
        if (!d.alive || d.team === p.team || d.cfg.id === 'relay' || d.cfg.id === 'jammer') continue;
        const dd = Math.hypot(d.x - e.x, d.y - e.y, d.z - e.z);
        if (dd < bd && S.world.clear(e.x, e.y, e.z, d.x, d.y, d.z, 1)) { bd = dd; tgt = d; }
      }
      if (!tgt) for (const q of S.enemies(p)) {
        const dd = Math.hypot(q.x - e.x, q.y + 1 - e.y, q.z - e.z);
        if (dd < bd && S.world.clear(e.x, e.y, e.z, q.x, q.y + 1, q.z, 1)) { bd = dd; tgt = { x: q.x, y: q.y + 1, z: q.z }; }
      }
      if (tgt) {
        fly(S, e, inp, tgt.x, tgt.y, tgt.z, { stop: 14, direct: true });
        const dy = tgt.y - e.y, h = Math.hypot(tgt.x - e.x, tgt.z - e.z);
        inp.pitch = clamp(Math.atan2(dy, Math.max(0.1, h)), -1.2, 1.2);
        inp.yaw = Math.atan2(-(tgt.x - e.x), -(tgt.z - e.z));
        inp.fire = bd < 42;
        if (bd < 14) inp.mz = -0.4;
      } else {
        const own = alive(S, p.team)[0];
        if (own) { b.wp += 0.01; fly(S, e, inp, own.x + Math.cos(b.wp) * 10, 6.5, own.z + Math.sin(b.wp) * 10, { stop: 2 }); }
        if (b.t > 18) p.pilot = 0;
      }
    } else {
      // the scout loiters at a safe distance from the nearest enemy relay (outside the flak) and marks what it sees
      const r = relays.sort((x, y) => Math.hypot(x.x - e.x, x.z - e.z) - Math.hypot(y.x - e.x, y.z - e.z))[0];
      if (!r || b.t > 22 || e.bat < e.cfg.bat * 0.2) { p.pilot = 0; return; }
      const a = Math.atan2(e.z - r.z, e.x - r.x);
      fly(S, e, inp, r.x + Math.cos(a) * 30, 9, r.z + Math.sin(a) * 30, { stop: 3 });
    }
    void f;
  },
  result(S) {
    const D = S.dw;
    let winner = D.won ?? -1;
    if (winner < 0 && D.byTime) {
      const a = alive(S, 0).length, b = alive(S, 1).length;
      winner = a !== b ? (a > b ? 0 : 1) : D.hp[0] !== D.hp[1] ? (D.hp[0] > D.hp[1] ? 0 : 1) : -1;
    }
    return { mode: 'droni', winnerTeam: winner, score: S.score.slice(), relays: [alive(S, 0).length, alive(S, 1).length] };
  },
};

export default {
  id: 'droni', name: 'Guerra di droni', desc: 'Comanda i droni dalla base e distruggi i ripetitori nemici.', drones: true, keepDrones: true,
  setup: (S) => RULES.init(S), rules: RULES, bots: {}, music: 'orda',
  hud: {
    intro: (S, me) => ['Guerra di droni', `Distruggi i ${RELAYS} ripetitori nemici · 1-4 o T cambia drone · F impulso EMP`],
    top: (S) => {
      const left = S.state === 'warm' ? mmss(S.stateT) : mmss(S.timeLimit - (S.t - S.liveAt));
      return [String(alive(S, 0).length), 'Volpi · ripetitori', String(alive(S, 1).length), 'Corvi · ripetitori', left, `Ripetitori nemici: ${RELAYS} per squadra`];
    },
    panel: (S, me) => {
      const p = S.players[me]; if (!p?.fleet) return '';
      const rows = p.fleet.map((f, k) => {
        const e = slotAlive(S, f), st = e ? (p.pilot === e.id ? 'tu' : 'in volo') : f.cd > 0 ? `${Math.ceil(f.cd)} s` : 'pronto';
        const name = FLEET[k].name;
        return `<div style="opacity:${f.cd > 0 && !e ? 0.55 : 1};${p.fk === k ? 'color:#5bf0ff;font-weight:700' : ''}">${k < 2 ? k + 1 : k === 2 ? 3 : 4} ${name} · ${st}</div>`;
      }).join('');
      return `<b>Flotta</b>${rows}<div style="opacity:.75">EMP ${p.gcd[2] > 0 ? Math.ceil(p.gcd[2]) + ' s' : 'pronto'}</div>`;
    },
    prompt: (S, p) => (S.state === 'live' && p.alive && !p.pilot ? { text: 'Premi 1-4 o E per pilotare un drone', touch: 'E' } : null),
    tags: (S, p) => S.drones.set.list.filter((e) => e.alive && e.cfg.id === 'relay').map((e) => ({ x: e.x, y: e.y + 3.3, z: e.z, c: e.team === p.team ? '#5bd0ff' : '#ffb347', label: `Ripetitore ${Math.round(e.hp / e.maxHp * 100)}%`, cls: 'obj' })),
    event(S, e, me) {
      if (e.k !== 'drone' || e.what !== 'relay') return null;
      const mine = S.players[me].team;
      return { banner: e.team === mine ? ['Ripetitore perso!', `Ti restano ${alive(S, mine).length}`, 'bad', 2.2] : ['Ripetitore nemico distrutto!', `Ne restano ${alive(S, e.team).length}`, 'good', 2.2] };
    },
  },
};
void LOCK;
