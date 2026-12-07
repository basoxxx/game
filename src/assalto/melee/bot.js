// Assalto Baso — melee bots: the fighting brain on top of the base Bot (bots.js does perception, navigation and
// the goal). Plug it in a mode with def.bots.think = meleeThink (sim/bots.js calls it after the base think, with
// the input record already filled for moving along the path). Deterministic: the sim's PRNG only.
//   Defence: a windup aimed at the bot is noticed after a reaction time; then by difficulty it parries (guard or
//   stance switch timed inside the parry window), blocks on the guessed line, dodges sideways or takes the hit.
//   Offence: keeps the weapon's range, circles, light combos, heavies on the side the foe does not guard (stance
//   kits: the stance that beats the foe's), feints (heavy cancelled by the guard), the counter after a parry,
//   throws at range (shuriken, kunai) and draws the bow; lock-on when close; backs off when out of stamina.
import { wrapA } from '../sim.js';
import { MCFG, MELEE_WEAPONS, PROJECTILES, BEATS, CROSS, X_HEAVY, X_DODGE, X_LOCK, weaponOf, kitOf, phases, guardWeapon } from './core.js';

export const MB = {
  recluta: { react: 0.45, parry: 0.06, guard: 0.45, guess: 0.45, feint: 0, aggr: 0.45, dodge: 0.08, throw: 0.25, turn: 7 },
  veterano: { react: 0.27, parry: 0.28, guard: 0.72, guess: 0.72, feint: 0.08, aggr: 0.65, dodge: 0.14, throw: 0.45, turn: 10 },
  elite: { react: 0.16, parry: 0.5, guard: 0.9, guess: 0.9, feint: 0.18, aggr: 0.8, dodge: 0.2, throw: 0.65, turn: 14 },
};
const SLOT = [0, 1, 3, 4];   // kit weapon index -> input slot code
const ammoOf = (p, id) => { const w = MELEE_WEAPONS[id]; return w?.proj ? p.m.ammo[PROJECTILES[w.proj].ammo] ?? 0 : 0; };

export function meleeThink(S, p, brain, inp) {
  if (!p.m || !p.alive) return;
  const m = p.m, K = kitOf(p), D = MB[S.diff] || MB.veterano, rnd = () => S.rng(), dt = 1 / 60;
  const B = brain.mb ||= { key: -1, plan: 0, at: 0, line: 1, fp: 0, xp: 0, want: 0, fT: 0, strafe: 1, strT: 0, held: 0, feint: 0, wantSt: -1 };
  inp.fire = false; inp.ads = false; inp.nade = false; inp.reload = false; inp.next = 0; inp.slot = -1;
  let x = 0;
  const t = brain.tgt && brain.tgt.alive ? brain.tgt : null;
  if (!t) { B.plan = 0; B.held = 0; if (m.w !== 0 && m.act === 0) inp.slot = 0; inp.x = 0; return; }
  const dx = t.x - p.x, dz = t.z - p.z, d = Math.hypot(dx, dz), toT = Math.atan2(-dx, -dz);
  // face the target
  const turn = D.turn * dt, dy = wrapA(toT - p.yaw);
  inp.yaw = p.yaw + Math.max(-turn, Math.min(turn, dy));
  inp.pitch = Math.atan2(t.y + 1.1 - (p.y + 1.5), Math.max(1, d)) * 0.8;
  const w = weaponOf(p), gw = guardWeapon(p), reach = (w.type === 'blade' ? w.reach : gw?.reach || 1.6);
  // lock-on when close
  if (d < 10 && m.lk !== t.i && !(B.xp & X_LOCK)) x |= X_LOCK;
  // ───── defence: a blow coming at me
  const tm = t.m, threat = tm && (tm.act === 1 || tm.act === 2) && Math.abs(wrapA(tm.ay - Math.atan2(-(p.x - t.x), -(p.z - t.z)))) < 0.8 && d < (MELEE_WEAPONS[kitOf(t).weapons[tm.w]]?.reach || 1.7) + 1.3;
  const stance = !!K.stances;
  const fresh = tm && tm.act === 1 && (B.ta !== 1 || tm.t < B.tt || B.ti !== t.i);
  B.ta = tm ? tm.act : 0; B.tt = tm ? tm.t : 0; B.ti = t.i;
  if (threat) {
    if (fresh) {
      // a new windup: decide once
      B.at = S.t + D.react * (0.7 + rnd() * 0.6);
      const r = rnd();
      B.plan = r < D.parry ? 1 : r < D.parry + D.guard ? 2 : r < D.parry + D.guard + D.dodge ? 3 : 0;
      if (tm.atk === 4 && B.plan !== 3) B.plan = rnd() < D.dodge * 2 ? 3 : 0;   // a counter cannot be blocked
      const real = stance !== !!kitOf(t).stances ? CROSS[tm.line] : tm.line;
      B.line = rnd() < D.guess ? real : (real + 1 + Math.floor(rnd() * 2)) % 3;
    }
    if (tm.act === 1 && S.t >= B.at && m.act === 0 && m.stag <= 0) {
      const left = Math.max(0, phases(t)[0] - tm.t);
      if (B.plan === 3) { x |= X_DODGE; inp.mx = rnd() < 0.5 ? -1 : 1; inp.mz = -0.3; B.plan = 0; }
      else if (B.plan === 1 || B.plan === 2) {
        if (stance) {
          // stance: be in the line; a parry switches into it (or raises the guard) at the last moment
          if (m.stance !== B.line && (B.plan === 2 || left <= MCFG.parry * 0.6)) inp.next = ((B.line - m.stance + 3) % 3) === 1 ? 1 : -1;
          if (B.plan === 2 || left <= MCFG.parry * 0.6) inp.ads = true;
        } else if (B.plan === 2 || left <= MCFG.parry * 0.6) { inp.ads = true; inp.mx = B.line === 0 ? -1 : B.line === 2 ? 1 : 0; inp.mz = 0; }
      }
    } else if (tm.act === 2 && (B.plan === 1 || B.plan === 2) && S.t >= B.at) {
      inp.ads = true; if (!stance) { inp.mx = B.line === 0 ? -1 : B.line === 2 ? 1 : 0; inp.mz = 0; }
    }
    if (inp.ads) { finish(B, inp, x); return; }
  } else if (B.plan && (!tm || tm.act === 0 || tm.act === 3)) B.plan = 0;
  // ───── ranged
  const blade = K.weapons.findIndex((id) => MELEE_WEAPONS[id]?.type === 'blade');
  const bowI = K.weapons.findIndex((id) => MELEE_WEAPONS[id]?.type === 'bow' && ammoOf(p, id) > 0);
  const thrI = K.weapons.findIndex((id) => MELEE_WEAPONS[id]?.type === 'throw' && MELEE_WEAPONS[id].proj !== 'fumo' && ammoOf(p, id) > 0);
  const clear = S.sees(p, t);
  if (bowI >= 0 && (d > 9 || blade < 0) && clear) {
    if (m.w !== bowI && m.act === 0) { inp.slot = SLOT[bowI]; finish(B, inp, x); return; }
    if (m.w === bowI) {
      const aligned = Math.abs(dy) < 0.05;
      inp.fire = !(m.draw >= MELEE_WEAPONS[K.weapons[bowI]].draw * 0.85 && aligned);
      inp.mz = d > 25 ? 0.6 : d < 7 ? -0.6 : 0; inp.mx = 0;
      inp.pitch = Math.atan2(t.y + 1.0 - (p.y + 1.5), d) + d * PROJECTILES.freccia.grav / (2 * 52 * 52) * 1.1;
      finish(B, inp, x); return;
    }
  }
  if (m.w !== blade && blade >= 0 && m.act === 0 && (d <= 9 || bowI < 0) && MELEE_WEAPONS[K.weapons[m.w]]?.type !== 'throw') inp.slot = SLOT[blade];
  if (thrI >= 0 && d > 5 && d < 18 && clear && m.cd <= 0 && m.act === 0 && Math.abs(dy) < 0.08) {
    B.fT -= dt;
    if (B.fT <= 0) { B.fT = 0.6 + rnd() * 1.4; if (rnd() < D.throw) { inp.nade = true; inp.pitch = Math.atan2(t.y + 1.1 - (p.y + 1.5), d) + d * 0.004; } }
  }
  // ───── movement around the foe
  B.strT -= dt; if (B.strT <= 0) { B.strT = 0.6 + rnd() * 1.2; B.strafe = rnd() < 0.5 ? -1 : 1; }
  const tired = m.st < 22 || m.ex > 0;
  if (d > reach * 0.95 && (d > 5 || Math.abs(t.y - p.y) > 0.9)) {
    // far, or on another level: along the nav path towards the foe (view still on the foe)
    const mv = brain.follow({ x: t.x, y: t.y, z: t.z, r: reach * 0.8 }), sy = Math.sin(inp.yaw), cy = Math.cos(inp.yaw);
    let mz = -mv.x * sy - mv.z * cy, mx = mv.x * cy - mv.z * sy; const l = Math.hypot(mx, mz) || 1;
    inp.mz = mz / l; inp.mx = mx / l; inp.jump = !!mv.jump; inp.sprint = d > 6 && !tired && inp.mz > 0.6;
  } else if (d > reach * 0.95) { inp.mz = 1; inp.mx = d < 4 ? B.strafe * 0.3 : 0; inp.sprint = d > 6 && !tired; }
  else if (d < reach * 0.55 || tired) { inp.mz = -0.7; inp.mx = B.strafe * 0.5; }
  else { inp.mz = 0.15; inp.mx = B.strafe * 0.55; }
  // ───── offence
  if (m.ki > 0 && d <= reach + 0.3) { pressFire(B, inp); finish(B, inp, x); return; }
  if (B.feint && m.act === 1 && m.atk === 2 && m.t > phases(p)[0] * 0.4) { inp.ads = true; B.feint = 0; finish(B, inp, x); return; }
  if (B.wantSt >= 0 && stance) { if (m.stance !== B.wantSt) inp.next = ((B.wantSt - m.stance + 3) % 3) === 1 ? 1 : -1; else B.wantSt = -1; }
  const inRange = d <= reach + 0.15 && Math.abs(wrapA(toT - p.yaw)) < 0.5 && w.type === 'blade';
  if (inRange && !tired && (m.act === 0 || (m.act === 3 && m.atk === 1 && m.combo < 2))) {
    B.want -= dt;
    if (B.want <= 0) {
      B.want = (0.25 + rnd() * 0.5) / D.aggr;
      const guard = tm ? (stance ? tm.stance : tm.guard) : 1;
      if (stance && tm && kitOf(t).stances) {
        // the stance that beats the foe's (and is not its guard)
        const s = BEATS.indexOf(tm.stance);
        if (m.stance !== s && rnd() < D.guess) { B.wantSt = s; B.want = 0.12; finish(B, inp, x); return; }
      }
      const r = rnd();
      if (tm?.blk || r < 0.25) {
        // a heavy on a line the foe does not guard
        if (!stance) { const line = [0, 1, 2].filter((l) => l !== guard)[Math.floor(rnd() * 2)]; inp.mx = line === 2 ? -1 : line === 0 ? 1 : 0; }
        x |= X_HEAVY; B.feint = rnd() < D.feint ? 1 : 0;
      } else if (r < 0.25 + D.aggr) pressFire(B, inp);
    }
  }
  finish(B, inp, x);
}
function pressFire(B, inp) { if (B.fp) { inp.fire = false; B.fp = 0; } else { inp.fire = true; B.fp = 1; } }
// x bits are presses: a bit held last tick is released this tick
function finish(B, inp, x) { const out = x & ~B.xp; inp.x = out; B.xp = out; if (!inp.fire) B.fp = 0; }
export { X_HEAVY, X_DODGE, X_LOCK };
