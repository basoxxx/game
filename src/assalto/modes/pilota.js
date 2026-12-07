// Assalto Baso — Pilota di droni: a solo FPV time trial on the existing maps. The player flies a fast racer drone
// through a course of rings in order (src/assalto/drones/courses.js); the body stays on the pad. Crashing
// (hitting a wall at speed) puts the drone back through the last ring with a 3 s penalty and a short stall;
// F gives up the current position the same way. Medals (gold / silver / bronze) by total time, personal records
// kept in the store. No enemies, no online.
import { finish } from './common.js';
import { COURSES, courseById, prepare, medalFor, CRASH_PENALTY, fmtTime } from '../drones/courses.js';
import { fly } from '../drones/bot.js';

const COUNT = 3, TIME_LIMIT = 240, STALL = 1.0;

function place(S, e, ring, back = 1.4) {
  // through the last gate, heading to the next one
  const C = S.course;
  e.x = ring.x + ring.nx * back; e.y = ring.y + ring.ny * back; e.z = ring.z + ring.nz * back;
  e.vx = e.vy = e.vz = 0; e.crashed = false; e.bump = 0;
  const nxt = C.rings[C.idx];
  if (nxt) { const dx = nxt.x - e.x, dy = nxt.y - e.y, dz = nxt.z - e.z; e.yaw = Math.atan2(-dx, -dz); e.pitch = Math.atan2(dy, Math.hypot(dx, dz)); }
}

const RULES = {
  respawnDelay: 1e9, spawnProtect: 1e9, noGadgets: true,
  init(S) {
    const def = courseById(S.o.course || COURSES.find((c) => c.map === S.map.id)?.id);
    const P = prepare(def);
    S.target = 0; S.timeLimit = TIME_LIMIT; S.finish = () => finish(S);
    S.course = { def, id: def.id, rings: P.rings, len: P.len, idx: 0, t: 0, crashes: 0, penalty: 0, time: 0, medal: 0, done: false, stall: 0, live: false };
    S.state = 'warm'; S.stateT = COUNT; S.liveAt = 0;
    const p = S.players[0], sp = S.map.spawns[0][0];
    S.spawnAt(p, sp[0], null, sp[1], P.startYaw);
    p.inv = 1e9;
    const e = S.drones.spawn('racer', p, { x: def.start[0], y: def.start[1], z: def.start[2], yaw: P.startYaw });
    e.pitch = 0;
    S.pl = { id: e.id, px: e.x, py: e.y, pz: e.z };
    p.pilot = e.id;
  },
  frozen: (S) => S.state === 'over' || S.state === 'warm',
  tick(S, dt) {
    const C = S.course;
    if (S.state === 'warm') { S.stateT -= dt; if (S.stateT <= 0) { S.state = 'live'; S.liveAt = S.t; C.live = true; S.ev.push({ k: 'go' }); } }
    else if (S.state === 'over') S.stateT += dt;
    else {
      C.t += dt; if (C.stall > 0) C.stall -= dt;
      if (C.t >= TIME_LIMIT) { C.time = Infinity; C.medal = 0; finish(S); }
    }
  },
  spawn() {},
  respawn: () => false,
  onKill() {},
  // the pilot can't move the racer before the start or while it stalls after a crash
  droneInput(S, p, inp, g1) {
    const C = S.course;
    if (S.state === 'live' && g1) { C.penalty += CRASH_PENALTY; C.crashes++; const e = S.drones.set.get(S.pl.id); const last = C.rings[C.idx - 1]; if (e) { if (last) place(S, e, last); else { const d = C.def.start; e.x = d[0]; e.y = d[1]; e.z = d[2]; e.vx = e.vy = e.vz = 0; } C.stall = STALL; S.ev.push({ k: 'drone', what: 'bump', id: e.id, x: e.x, y: e.y, z: e.z }); } }
    if (S.state !== 'live' || C.stall > 0) { inp.mx = inp.mz = inp.my = 0; inp.jump = inp.crouch = inp.fire = false; }
    return true;
  },
  // after the drones moved: rings, crashes, the finish
  droneStep(S) {
    const C = S.course, e = S.drones.set.get(S.pl.id);
    if (!e || S.state !== 'live') { if (e) { S.pl.px = e.x; S.pl.py = e.y; S.pl.pz = e.z; } return; }
    if (e.crashed) {
      C.crashes++; C.penalty += CRASH_PENALTY; C.stall = STALL;
      S.ev.push({ k: 'drone', what: 'bump', id: e.id, x: e.x, y: e.y, z: e.z });
      const last = C.rings[C.idx - 1];
      if (last) place(S, e, last); else { const d = C.def.start; e.x = d[0]; e.y = d[1]; e.z = d[2]; e.vx = e.vy = e.vz = 0; e.crashed = false; }
    }
    const r = C.rings[C.idx];
    if (r) {
      const s0 = (S.pl.px - r.x) * r.nx + (S.pl.py - r.y) * r.ny + (S.pl.pz - r.z) * r.nz;
      const s1 = (e.x - r.x) * r.nx + (e.y - r.y) * r.ny + (e.z - r.z) * r.nz;
      if (s0 < 0 && s1 >= 0) {
        const k = -s0 / (s1 - s0), qx = S.pl.px + (e.x - S.pl.px) * k, qy = S.pl.py + (e.y - S.pl.py) * k, qz = S.pl.pz + (e.z - S.pl.pz) * k;
        if (Math.hypot(qx - r.x, qy - r.y, qz - r.z) <= r.r) {
          C.idx++;
          S.ev.push({ k: 'drone', what: 'gate', i: C.idx, n: C.rings.length });
          if (C.idx >= C.rings.length) {
            C.done = true; C.time = Math.round((C.t + C.penalty) * 100) / 100; C.medal = medalFor(C.def, C.time);
            S.ev.push({ k: 'drone', what: 'finish', time: C.time, medal: C.medal });
            finish(S);
          }
        }
      }
    }
    S.pl.px = e.x; S.pl.py = e.y; S.pl.pz = e.z;
  },
  dronePack(S) { const C = S.course; return [C.idx, C.t, C.crashes, C.penalty, C.stall, C.done ? 1 : 0, C.time === Infinity ? -1 : C.time, C.medal]; },
  droneUnpack(S, a) { const C = S.course; C.idx = a[0]; C.t = a[1]; C.crashes = a[2]; C.penalty = a[3]; C.stall = a[4]; C.done = !!a[5]; C.time = a[6] < 0 ? Infinity : a[6]; C.medal = a[7]; },
  droneHint: () => 'Muovi · mouse orienta (come guardi, vai) · Spazio/Ctrl su-giù · F: riparti dall’ultimo anello (+3 s)',
  // an autopilot for tests and demos: straight at the next ring, through it, on to the following one
  droneBot(S, p, inp) {
    const C = S.course, e = S.drones.set.get(S.pl.id);
    if (!e || S.state !== 'live' || C.stall > 0) { inp.mx = inp.mz = inp.my = 0; return; }
    const r = C.rings[Math.min(C.idx, C.rings.length - 1)];
    const d = Math.hypot(r.x - e.x, r.y - e.y, r.z - e.z);
    const t = d < 6 ? 3 : 0;      // close: aim past the ring so it is crossed square
    fly(S, e, inp, r.x + r.nx * t, r.y + r.ny * t, r.z + r.nz * t, { direct: true });
    const spd = Math.hypot(e.vx, e.vz), turn = Math.abs(((Math.atan2(-(r.x - e.x), -(r.z - e.z)) - Math.atan2(-e.vx, -e.vz)) + Math.PI * 3) % (Math.PI * 2) - Math.PI);
    inp.mz = spd > 4 && turn > 1.1 ? 0.3 : d < 5 ? 0.7 : 1;
  },
  result(S) {
    const C = S.course;
    return { mode: 'pilota', course: C.id, time: C.done ? C.time : 0, crashes: C.crashes, penalty: C.penalty, medal: C.done ? C.medal : 0, rings: C.idx, total: C.rings.length, done: C.done, winnerP: C.done && C.medal > 0 ? 0 : -1, score: [C.idx, 0] };
  },
};

const mm = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export default {
  id: 'pilota', name: 'Pilota di droni', desc: 'Tempo contro il cronometro: passa negli anelli con il drone da corsa.', drones: true, local: true,
  setup: (S) => RULES.init(S), rules: RULES, bots: {}, music: 'orda',
  net: { snap: () => null, apply: () => {} },
  hud: {
    intro: (S) => [S.course.def.name, 'Passa negli anelli nell’ordine: gli errori costano 3 secondi'],
    top: (S) => { const C = S.course; return [String(Math.min(C.idx, C.rings.length)), `anelli su ${C.rings.length}`, String(C.crashes), `errori · +${C.penalty} s`, S.state === 'warm' ? String(Math.ceil(S.stateT)) : fmtTime(C.t + C.penalty).replace(/^0:/, ''), C.def.name]; },
    panel: (S) => { const C = S.course, best = S.o.best; return `<b>${C.def.name}</b><br>Oro ${mm(C.def.medals[0])} · Argento ${mm(C.def.medals[1])} · Bronzo ${mm(C.def.medals[2])}${best ? `<br>Record: ${fmtTime(best)}` : ''}`; },
    event: (S, e) => (e.k === 'drone' && e.what === 'finish' ? { banner: [e.medal ? ['', 'Oro', 'Argento', 'Bronzo'][e.medal] : 'Tempo scaduto', fmtTime(e.time), e.medal ? 'good' : 'warn', 2.6] } : null),
  },
};
