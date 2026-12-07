// Assalto Baso — Allenamento: the shooting range. Pop-up targets (some sliding) in lanes and rows, a 60 s
// drill, points by distance and speed, accuracy / headshots / reaction time in the result.
import { gun, rayBox } from '../sim.js';
import { finish } from './common.js';

const RANGE_RULES = {
  respawnDelay: 0.5, spawnProtect: 0, infAmmo: false, needNav: false,
  init(S) {
    S.target = 0; S.timeLimit = S.o.drill ?? 60; S.finish = () => finish(S);
    S.state = 'warm'; S.stateT = 3;
    S.range = { targets: [], score: 0, hits: 0, heads: 0, shots: 0, react: [], spawned: 0, missed: 0, nextT: 0 };
    const M = S.map;
    // fixed slots: lanes x rows, raised on a post
    let id = 0;
    for (const z of M.rows) for (const x of M.lanes) S.range.targets.push({ id: id++, x, z, y: 0, up: 0, t: 0, life: 0, hp: 0, move: z <= 26 ? 1 : 0, phase: x * 0.7, kind: 'tgt' });
    const R = S.range;
    S.hittables.push({
      ray(ox, oy, oz, dx, dy, dz, max) {
        let best = null;
        for (const T of R.targets) {
          if (T.up < 0.9) continue;
          const hx = T.x, hz = T.z;
          let t = rayBox(ox, oy, oz, dx, dy, dz, hx - 0.18, 1.45, hz - 0.18, hx + 0.18, 1.8, hz + 0.18, best ? best.t : max);
          if (t < (best ? best.t : max)) best = { t, id: T.id, head: true };
          t = rayBox(ox, oy, oz, dx, dy, dz, hx - 0.32, 0.55, hz - 0.12, hx + 0.32, 1.45, hz + 0.12, best ? best.t : max);
          if (t < (best ? best.t : max)) best = { t, id: T.id, head: false };
        }
        return best;
      },
      damage(id, dmg, p, w, head, x, y, z) {
        const T = R.targets[id]; if (!T || T.up < 0.9 || S.state !== 'live') return;
        T.hp -= dmg;
        S.ev.push({ k: 'hit', p: p.i, v: -1, dmg: Math.round(dmg), head, x, y, z, tgt: id, kill: T.hp <= 0 });
        if (T.hp <= 0) {
          const dist = Math.hypot(T.x - p.x, T.z - p.z);
          const pts = Math.round((50 + dist * 2 + Math.max(0, 1.6 - T.t) * 40) * (head ? 1.5 : 1));
          R.score += pts; R.hits++; if (head) R.heads++; R.react.push(T.t);
          T.up = 0.89; T.life = -1; S.ev.push({ k: 'tgtdown', id, pts, head, x: T.x, z: T.z });
        }
      },
    });
    for (const p of S.players) { S.spawnAt(p, 15, 0, 64, 0); S.loadout(p); p.guns[0] = gun(S.o.primary || p.want || 'grifone'); p.cur = 0; p.frags = 0; p.smokes = 0; }
  },
  frozen(S) { return S.state === 'over'; },
  infAmmo: true,
  tick(S, dt) {
    const R = S.range;
    if (S.state === 'warm') { S.stateT -= dt; if (S.stateT <= 0) { S.state = 'live'; S.liveAt = S.t; S.ev.push({ k: 'go' }); } }
    if (S.state === 'over') { S.stateT += dt; return; }
    for (const T of R.targets) {
      if (T.life > 0) { T.t += dt; T.life -= dt; T.up = Math.min(1, T.up + dt * 6); if (T.move) T.x = T.x0 + Math.sin(S.t * 1.4 + T.phase) * 1.8; if (T.life <= 0) { T.life = -1; R.missed++; S.ev.push({ k: 'tgtmiss', id: T.id }); } }
      else if (T.up > 0) T.up = Math.max(0, T.up - dt * 4);
    }
    if (S.state !== 'live') return;
    R.nextT -= dt;
    const elapsed = S.t - S.liveAt, live = R.targets.filter((T) => T.life > 0).length;
    if (R.nextT <= 0 && live < 3) {
      const free = R.targets.filter((T) => T.life <= 0 && T.up <= 0);
      if (free.length) {
        const T = free[Math.floor(S.rng() * free.length)];
        T.x0 = T.x0 ?? T.x; T.life = 2.4 - Math.min(1.1, elapsed / 60); T.t = 0; T.hp = 60; R.spawned++;
        S.ev.push({ k: 'tgtup', id: T.id });
      }
      R.nextT = 0.55 + S.rng() * 0.5;
    }
    if (elapsed >= S.timeLimit) finish(S);
  },
  spawn(S, p) { S.spawnAt(p, 15, 0, 64, 0); },
  respawn: () => true,
  onKill() {},
  result(S) {
    const R = S.range, p = S.players[0];
    const shots = p.shots, acc = shots ? R.hits / Math.max(1, shots) : 0;
    const react = R.react.length ? R.react.reduce((a, b) => a + b, 0) / R.react.length : 0;
    return { mode: 'allenamento', score: R.score, hits: R.hits, heads: R.heads, shots, acc: Math.min(1, acc), react, spawned: R.spawned, missed: R.missed, weapon: p.guns[0]?.id };
  },
};

export default { id: 'allenamento', name: 'Allenamento', desc: 'Poligono di tiro con bersagli a scomparsa.', setup: (S) => RANGE_RULES.init(S), rules: RANGE_RULES, bots: {}, hud: {}, local: true };
