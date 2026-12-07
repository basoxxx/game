// Assalto Baso — the shared MELEE core (sim side: pure JS, deterministic, no DOM, no three.js).
// Any melee mode (ninja, samurai; later vikings, knights, gladiators) builds on it:
//   import { withMelee, meleeInit, arm } from '../melee/core.js'
//   rules = withMelee(MY_RULES, cfg)      adds the sim hooks weapon / move / speedMul / post (keeps the mode's own)
//   setup(S): meleeInit(S, cfg); then arm(S, p, 'ninja') for every player (kit: weapons, ammo, abilities)
//   def.net  = { snap: meleeSnap, apply: meleeApply } (or call them from the mode's own net hooks)
//   def.bots = { think: meleeThink } (melee/bot.js) · def.camera = meleeCamera (melee/camera.js) · def.view → melee/view.js
// What it does, per player (state in p.m):
//   light / heavy attacks with combos (light → light → light, light → heavy finisher), phases windup → active →
//   recovery; directional guard (3 lines) and a perfect-parry window; stamina (attacks, guard, dodge, sprint) and
//   exhaustion; stagger (parried, guard broken, heavy hit, clang on a wall); dodge with invulnerable frames; feints
//   (guard pressed during a heavy windup); a counter window after a perfect parry ("kiai": fast and unblockable);
//   throwables and bows as sim projectiles (shuriken, kunai, smoke bomb, arrows...); lock-on; stealth takedowns
//   from behind (knock-out); optional stances (3 guard lines chosen in advance, switching to the right one at the
//   last moment parries); optional shield (wider guard, bash); ninja movement (double jump, wall-run, grapple).
//   Hits use swept volumes: the blade is a segment from the hilt to the tip that sweeps an arc through the active
//   phase; each tick a few sub-steps of that sweep are tested against the target capsules (lag-rewound like
//   hitscan, see sim.hitscan) and against the mode's hittables (S.hittables) by a ray along the blade.
// Input (sim input record): fire = light (bows: hold to draw), ads = guard (hold), x & 1 = heavy, x & 2 = dodge,
//   x & 4 = lock-on, jump while guarding = dodge, nade = quick throw, reload = ability (grapple) or next weapon
//   (stance kits), next = next weapon (stance kits: change stance), slot = weapon 1-4, use = takedown.
// Events: { k: 'mel', t, p, ... } with t in sw (windup) · hit · blk (blocked) · par (parry) · brk (guard broken) ·
//   clang · dg (dodge) · fnt (feint) · thr (throw) · phit (projectile hit) · pblk (projectile deflected) · smoke ·
//   td (takedown) · lock · stance · hook · dj (double jump) · wall · kiai · ex (exhausted) · miss.
import { TICK } from '../meta.js';
import { wrapA, HIST, JUMP_V, R, STEP } from '../sim.js';

const DT = TICK, TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const r2 = (v) => Math.round(v * 100) / 100;
export const X_HEAVY = 1, X_DODGE = 2, X_LOCK = 4, X_SPARE = 8;
export const MCFG = {
  parry: 0.2,                 // perfect parry: guard raised (or stance switched) at most this long before the impact
  stMax: 100, stRegen: 30, stDelay: 0.75, exhaust: 1.6, sprintCost: 7,
  dodge: 0.34, dodgeIf: 0.24, dodgeV: 9.5, dodgeCost: 20,
  blockArc: 1.35,             // half-angle of the front guard (rad); shields: 1.8
  lockR: 15, lockKeep: 22,
  stunParry: 0.85, stunBreak: 0.75, stunHeavy: 0.38, flinch: 0.16, stunClang: 0.32,
  kiaiWin: 0.9, feintCost: 10, takedownR: 1.75, takedownT: 0.9,
  backMul: 1.5, beatMul: 1.35, bodyR: 0.34,
  hookR: 24, hookV: 17, hookT: 1.8, hookCd: 1.0, wallT: 1.15, wallV: 6.6,
};
// guard / attack lines. 'free': 0 = the blow arrives on the defender's left, 1 = from above, 2 = on the right
// (the attacker picks the side with A/D on heavies; light combos go 0, 2, 1). 'stance': 0 alto, 1 medio, 2 basso
// (the attack line is the attacker's stance, the guard line is the defender's stance).
export const LINES = { free: ['sinistra', 'alto', 'destra'], stance: ['alto', 'medio', 'basso'] };
export const BEATS = [1, 2, 0];   // stance kits: alto beats medio, medio beats basso, basso beats alto (BEATS[att] === def)
export const COMBO = [0, 2, 1];
// a blow from a free-lines kit against a stance kit (and back): sides <-> medio / basso, from above <-> alto
export const CROSS = [1, 0, 2];

// ───────── registries (other packages add theirs: registerMeleeWeapon / registerKit / registerProjectile)
// blade weapons: reach (m), arc (rad, horizontal sweeps), thrust (spear: stabs along the view), light/heavy:
// { w: windup, a: active, r: recovery (s), dmg, st: stamina cost }, block: stamina per blocked damage point,
// shield: true = wide guard + bash; ranged: type 'bow' (hold to draw) or 'throw' with proj and cd.
export const MELEE_WEAPONS = {
  katana: { id: 'katana', name: 'Katana', type: 'blade', reach: 1.65, arc: 2.2, light: { w: 0.2, a: 0.12, r: 0.26, dmg: 21, st: 9 }, heavy: { w: 0.5, a: 0.15, r: 0.42, dmg: 44, st: 20 }, block: 0.5 },
  wakizashi: { id: 'wakizashi', name: 'Lama corta', type: 'blade', reach: 1.35, arc: 2.0, light: { w: 0.16, a: 0.1, r: 0.22, dmg: 17, st: 7 }, heavy: { w: 0.42, a: 0.13, r: 0.36, dmg: 36, st: 17 }, block: 0.6 },
  yari: { id: 'yari', name: 'Yari', type: 'blade', reach: 2.55, arc: 1.0, thrust: true, light: { w: 0.26, a: 0.13, r: 0.32, dmg: 19, st: 10 }, heavy: { w: 0.6, a: 0.16, r: 0.5, dmg: 42, st: 22 }, block: 0.65, speed: 0.95 },
  bastone: { id: 'bastone', name: 'Bastone', type: 'blade', reach: 1.9, arc: 2.0, light: { w: 0.22, a: 0.12, r: 0.28, dmg: 15, st: 8 }, heavy: { w: 0.5, a: 0.15, r: 0.44, dmg: 32, st: 18 }, block: 0.45 },
  yumi: { id: 'yumi', name: 'Yumi', type: 'bow', proj: 'freccia', draw: 0.85, speed: 0.92 },
  shuriken: { id: 'shuriken', name: 'Shuriken', type: 'throw', proj: 'shuriken', cd: 0.3 },
  kunai: { id: 'kunai', name: 'Kunai', type: 'throw', proj: 'kunai', cd: 0.55 },
  fumo: { id: 'fumo', name: 'Bomba di fumo', type: 'throw', proj: 'fumo', cd: 0.9 },
};
// projectiles: speed (m/s), grav, dmg, r (radius), stick (lands and stays a moment), smoke: { R, life } on landing
export const PROJECTILES = {
  shuriken: { id: 'shuriken', speed: 32, grav: 3, dmg: 13, r: 0.1, ammo: 'shuriken' },
  kunai: { id: 'kunai', speed: 25, grav: 7, dmg: 30, r: 0.1, ammo: 'kunai' },
  fumo: { id: 'fumo', speed: 15, grav: 16, dmg: 0, r: 0.12, smoke: { R: 3.6, life: 9 }, ammo: 'fumo' },
  freccia: { id: 'freccia', name: 'Freccia', speed: 52, grav: 9, dmg: 58, r: 0.06, ammo: 'freccia', drawn: true },
};
// kits: what a fighter carries and can do. style = the look in melee/view.js; guard = the blade used to block
export const KITS = {
  ninja: { id: 'ninja', name: 'Ninja', style: 'ninja', weapons: ['katana', 'shuriken', 'kunai', 'fumo'], ammo: { shuriken: 10, kunai: 4, fumo: 2 }, guard: 'katana', jumps: 1, wallRun: true, grapple: true, speed: 1.08, hp: 100, kiai: 'Contrattacco' },
  samurai: { id: 'samurai', name: 'Samurai', style: 'samurai', weapons: ['katana', 'yari', 'yumi'], ammo: { freccia: 12 }, guard: 'katana', stances: true, speed: 1, hp: 120, kiai: 'Kiai!' },
  ronin: { id: 'ronin', name: 'Ronin', style: 'ronin', weapons: ['katana'], ammo: {}, guard: 'katana', stances: true, speed: 1, hp: 90, kiai: 'Kiai!' },
  lanciere: { id: 'lanciere', name: 'Lanciere', style: 'ronin', weapons: ['yari'], ammo: {}, guard: 'yari', stances: true, speed: 0.95, hp: 100, kiai: 'Kiai!' },
  arciere: { id: 'arciere', name: 'Arciere', style: 'ronin', weapons: ['yumi', 'wakizashi'], ammo: { freccia: 40 }, guard: 'wakizashi', stances: true, speed: 1, hp: 70, kiai: 'Kiai!' },
  guardia: { id: 'guardia', name: 'Guardia', style: 'guardia', weapons: ['yari'], ammo: {}, guard: 'yari', speed: 0.92, hp: 80, kiai: 'Kiai!' },
};
export const KIT_IDS = Object.keys(KITS);
export const W_IDS = Object.keys(MELEE_WEAPONS);
export const P_IDS = Object.keys(PROJECTILES);
export function registerMeleeWeapon(w) { MELEE_WEAPONS[w.id] = w; if (!W_IDS.includes(w.id)) W_IDS.push(w.id); }
export function registerKit(k) { KITS[k.id] = k; if (!KIT_IDS.includes(k.id)) KIT_IDS.push(k.id); }
export function registerProjectile(pj) { PROJECTILES[pj.id] = pj; if (!P_IDS.includes(pj.id)) P_IDS.push(pj.id); }
export const meleeName = (id) => (id === 'presa' ? 'Presa alle spalle' : id === 'kiai' ? 'Kiai' : MELEE_WEAPONS[id]?.name || PROJECTILES[id]?.name || null);

// ───────── setup
// cfg: { lines: 'free' | 'stance' (default from the kit), strict: guard lines matter for lights too (default: only
//   for stance kits), dmgMul: 1, duel: false, aware(S, q, p) -> q has noticed p (no takedown) }
export function meleeInit(S, cfg = {}) {
  S.mel = { cfg: { dmgMul: 1, ...cfg }, proj: [], pid: 1 };
  return S.mel;
}
// give a player a kit (on setup; again on respawn to refill: arm(S, p) keeps the kit)
export function arm(S, p, kitId = p.m?.kit) {
  const K = KITS[kitId] || KITS.ninja;
  p.guns = [null, null, null]; p.cur = 1; p.frags = 0; p.smokes = 0; p.armour = 0;
  p.maxHp = K.hp; p.hp = Math.min(p.hp || K.hp, K.hp); if (!p.alive || p.hp <= 0) p.hp = K.hp;
  const old = p.m;
  p.m = {
    kit: K.id, w: 0, act: 0, atk: 0, t: 0, combo: 0, line: 1, ay: p.yaw, hit: 0, hitH: '', buf: 0, chain: 0,
    st: MCFG.stMax, stR: 0, ex: 0, stag: 0, blk: 0, blkT: 9, guard: 1, dg: 0, dgx: 0, dgz: 0, iT: 0, lk: -1, lkT: 0,
    ki: 0, stance: old?.stance ?? 1, stT: 9, cd: 0, draw: 0, ammo: { ...K.ammo }, jumps: 0, wall: 0, wallT: 0, wx: 0, wz: 0,
    hk: 0, hx: 0, hy: 0, hz: 0, hT: 0, hkCd: 0, px: 0, pf: 0, pa: 0, pu: 0, pr: 0, pn: 0, td: 0, ko: 0, kills: 0, parries: 0, blocks: 0, tds: 0,
  };
  return p.m;
}
export const kitOf = (p) => KITS[p.m?.kit] || KITS.ninja;
export const weaponOf = (p) => MELEE_WEAPONS[kitOf(p).weapons[p.m?.w | 0]] || MELEE_WEAPONS.katana;
export const guardWeapon = (p) => MELEE_WEAPONS[kitOf(p).guard] || weaponOf(p);
const linesOf = (S, p) => (kitOf(p).stances ? 'stance' : 'free');


// ───────── geometry: the blade of p at sweep position u (0 = start of the active phase, 1 = end)
// returns { hx, hy, hz } hilt and { tx, ty, tz } tip in world space (shared by the hit test and the view)
export function bladeAt(p, u, o = {}, line = p.m.line, atk = p.m.atk, yaw = p.m.ay) {
  const w = atk === 3 ? { reach: 0.9, arc: 0.6, thrust: true } : weaponOf(p);
  const fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
  const sy = p.y + 1.38 - 0.4 * (p.cr || 0);
  let dx, dy, dz, reach = w.reach;
  const stance = p.m && kitOf(p).stances;
  if (w.thrust) {
    // a stab along the facing: the tip goes out and back
    const k = Math.sin(Math.min(1, u) * Math.PI * 0.5);
    const lift = stance ? [0.25, 0, -0.35][line] : line === 1 ? 0.12 : 0;
    dx = fx; dy = lift; dz = fz; reach = 0.6 + (w.reach - 0.6) * (0.35 + 0.65 * k);
  } else if ((stance && line === 0) || (!stance && line === 1)) {
    // overhead: from above the head down to the front
    const a = 1.35 - u * 1.95, c = Math.cos(a);
    dx = fx * c; dy = Math.sin(a); dz = fz * c;
  } else {
    // horizontal sweep across the front (line 0 free: from the attacker's right; basso: low)
    const side = (stance ? line === 1 : line === 0) ? 1 : -1, A = (w.arc || 2) * 0.5, a = side * (A - u * 2 * A);
    const ca = Math.cos(a), sa = Math.sin(a);
    const down = stance && line === 2 ? -0.62 : stance ? -0.12 : 0.2 - u * 0.45;
    dx = fx * ca + rx * sa; dz = fz * ca + rz * sa; dy = down;
  }
  const l = Math.hypot(dx, dy, dz) || 1; dx /= l; dy /= l; dz /= l;
  const sx = p.x + rx * 0.12, sz = p.z + rz * 0.12;
  o.hx = sx + dx * 0.38; o.hy = sy + dy * 0.38; o.hz = sz + dz * 0.38;
  o.tx = sx + dx * reach; o.ty = sy + dy * reach; o.tz = sz + dz * reach;
  o.dx = dx; o.dy = dy; o.dz = dz; o.len = reach - 0.38;
  return o;
}
// closest distance between segments p1-q1 and p2-q2
export function segSeg(ax, ay, az, bx, by, bz, cx, cy, cz, ex, ey, ez) {
  const d1x = bx - ax, d1y = by - ay, d1z = bz - az, d2x = ex - cx, d2y = ey - cy, d2z = ez - cz, rx = ax - cx, ry = ay - cy, rz = az - cz;
  const a = d1x * d1x + d1y * d1y + d1z * d1z, e = d2x * d2x + d2y * d2y + d2z * d2z, f = d2x * rx + d2y * ry + d2z * rz;
  let s, t;
  if (a <= 1e-9 && e <= 1e-9) { s = t = 0; }
  else if (a <= 1e-9) { s = 0; t = clamp(f / e, 0, 1); }
  else {
    const c = d1x * rx + d1y * ry + d1z * rz;
    if (e <= 1e-9) { t = 0; s = clamp(-c / a, 0, 1); }
    else {
      const b = d1x * d2x + d1y * d2y + d1z * d2z, den = a * e - b * b;
      s = den > 1e-9 ? clamp((b * f - c * e) / den, 0, 1) : 0;
      t = (b * s + f) / e;
      if (t < 0) { t = 0; s = clamp(-c / a, 0, 1); } else if (t > 1) { t = 1; s = clamp((b - c) / a, 0, 1); }
    }
  }
  const px = ax + d1x * s - (cx + d2x * t), py = ay + d1y * s - (cy + d2y * t), pz = az + d1z * s - (cz + d2z * t);
  return Math.sqrt(px * px + py * py + pz * pz);
}

// ───────── the rules of a blow meeting a defender (pure: the tests call it directly)
// a: { kind: 'l'|'h'|'k'|'b', line, ax, az (attacker position), unblock }, d: the defender (a player with .m)
// returns 'miss' (dodged) | 'parry' | 'block' | 'break' (guard broken) | 'hit'
export function resolve(a, d, o = {}) {
  const m = d.m; if (!m) return 'hit';
  if (m.iT > 0) return 'miss';
  const toA = Math.atan2(-(a.ax - d.x), -(a.az - d.z));
  const front = Math.abs(wrapA(toA - d.yaw)) < (o.arc ?? MCFG.blockArc);
  if (!front || m.stag > 0) return 'hit';
  if (a.kind === 'k' || a.unblock) return 'hit';
  const strict = o.strict ?? false, win = o.parry ?? MCFG.parry;
  // stance kits: the stance is the guard. The matching line is blocked (better with the guard held); switching to
  // it at the last moment (or raising the guard) is a perfect parry; another line goes through
  if (o.stance) {
    if (m.act !== 0 || m.stance !== a.line) return 'hit';
    if (a.kind === 'b') return 'break';
    if (m.stT <= win || (m.blk && m.blkT <= win)) return 'parry';
    return m.ex > 0 ? 'break' : 'block';
  }
  if (!m.blk) return 'hit';
  const guard = m.guard;
  const lineOk = guard === a.line || (!strict && a.kind === 'l');
  if (a.kind === 'b') return m.ex > 0 || !o.shield ? 'break' : 'block';   // a shield bash breaks a guard without a shield
  if (!lineOk) return 'hit';
  if (m.blkT <= win) return 'parry';
  if (m.ex > 0) return 'break';
  return 'block';
}

// ───────── composed rules: the mode's rules + the melee hooks (the mode's own hooks still run)
export function withMelee(rules, cfg = {}) {
  const R0 = { ...rules };
  return {
    ...rules,
    infAmmo: true, noNades: true,
    weapon(S, p, inp, fireP, reloadP, nadeP, frozen) { if (R0.weapon?.(S, p, inp, fireP, reloadP, nadeP, frozen)) return true; if (p.m) meleeTick(S, p, inp, frozen); return true; },
    move(S, p, mx, mz, inp, jump) { if (R0.move?.(S, p, mx, mz, inp, jump)) return true; return p.m ? meleeMove(S, p, mx, mz, inp, jump) : false; },
    speedMul(S, p) { return (R0.speedMul?.(S, p) ?? 1) * (p.m ? meleeSpeed(S, p) : 1); },
    post(S, dt) { stepProjectiles(S, dt); R0.post?.(S, dt); },
    use(S, p, held, pressed) { if (pressed && p.m && takedown(S, p)) return; R0.use?.(S, p, held, pressed); },
    melee: { ...cfg },
  };
}

// ───────── per tick, per player
const edge = (m, key, v) => { const was = m[key]; m[key] = v ? 1 : 0; return v && !was; };
function meleeTick(S, p, inp, frozen) {
  const m = p.m, K = kitOf(p), dt = DT;
  if (S.mirror) return;   // guests: the host decides (the snapshot brings the state)
  const fireP = edge(m, 'pf', inp.fire), adsP = edge(m, 'pa', inp.ads), relP = edge(m, 'pr', inp.reload);
  const x = inp.x | 0, xP = x & ~m.px; m.px = x;
  const heavyP = !!(xP & X_HEAVY), dodgeP = !!(xP & X_DODGE), lockP = !!(xP & X_LOCK);
  const nadeP = edge(m, 'pn', inp.nade);
  // timers
  if (m.stag > 0) m.stag -= dt;
  if (m.iT > 0) m.iT -= dt;
  if (m.ki > 0) m.ki -= dt;
  if (m.cd > 0) m.cd -= dt;
  if (m.ex > 0) m.ex -= dt;
  if (m.hkCd > 0) m.hkCd -= dt;
  if (m.td > 0) { m.td -= dt; if (m.td <= 0) m.act = 0; }
  if (m.chT > 0) { m.chT -= dt; if (m.chT <= 0) { m.chain = 0; m.combo = 0; } }
  m.blkT += dt; m.stT += dt;
  // stamina: regen after a pause; sprint drains it
  if (m.stR > 0) m.stR -= dt;
  else if (m.st < MCFG.stMax && !m.blk && m.act === 0) m.st = Math.min(MCFG.stMax, m.st + MCFG.stRegen * dt * (m.ex > 0 ? 0.6 : 1));
  if (p.sprint) spend(S, p, MCFG.sprintCost * dt, false);
  // lock-on
  if (lockP) { if (m.lk >= 0) { m.lk = -1; } else { const q = lockTarget(S, p); m.lk = q ? q.i : -1; } S.ev.push({ k: 'mel', t: 'lock', p: p.i, q: m.lk }); }
  if (m.lk >= 0) { const q = S.players[m.lk]; if (!q || !q.alive || Math.hypot(q.x - p.x, q.z - p.z) > MCFG.lockKeep) m.lk = -1; }
  if (frozen || m.td > 0) { m.blk = 0; return; }
  // weapon choice: slots 1-4 (0, 1, 3, 4 in the record), next; stance kits: next = stance, reload = next weapon
  const nW = K.weapons.length;
  const pick = (k) => { if (k >= 0 && k < nW && k !== m.w && m.act === 0) { m.w = k; m.draw = 0; S.ev.push({ k: 'switch', p: p.i, s: k }); } };
  if (inp.slot >= 0) pick([0, 1, -1, 2, 3][inp.slot] ?? -1);
  if (K.stances) {
    if (inp.next) setStance(S, p, (m.stance + (inp.next > 0 ? 1 : 2)) % 3);
    if (relP) pick((m.w + 1) % nW);
  } else {
    if (inp.next) pick((m.w + (inp.next > 0 ? 1 : nW - 1)) % nW);
    if (relP && K.grapple) grapple(S, p);
  }
  // dodge: X, or jump while guarding on the ground
  if (dodgeP && m.dg <= 0 && m.stag <= 0 && m.act !== 2 && m.st >= MCFG.dodgeCost * 0.5) startDodge(S, p, inp);
  if (m.dg > 0) { m.dg -= dt; m.blk = 0; return; }
  if (m.stag > 0) { m.blk = 0; if (m.act) { m.act = 0; m.buf = 0; } return; }
  const w = weaponOf(p);
  // feint: guard during a heavy windup cancels it
  if (adsP && m.act === 1 && m.atk === 2) { m.act = 0; spend(S, p, MCFG.feintCost); S.ev.push({ k: 'mel', t: 'fnt', p: p.i }); }
  // attacks in progress
  if (m.act) { advance(S, p, inp, fireP, heavyP); m.blk = 0; return; }
  // guard (hold): the line follows A/D (free lines) or the stance
  const canGuard = !!guardWeapon(p) && m.ex <= 0;
  if (inp.ads && canGuard && w.type !== 'bow') {
    if (!m.blk) { m.blk = 1; m.blkT = 0; S.ev.push({ k: 'mel', t: 'grd', p: p.i }); }
    m.guard = inp.mx < -0.3 ? 0 : inp.mx > 0.3 ? 2 : 1;
    if (heavyP && guardWeapon(p).shield) { m.blk = 0; return startAttack(S, p, 3); }
    return;
  }
  m.blk = 0;
  // ranged
  if (w.type === 'bow') { bow(S, p, inp, fireP); if (nadeP) quickThrow(S, p); return; }
  if (w.type === 'throw') { if (fireP) throwIt(S, p, w); if (nadeP) quickThrow(S, p); return; }
  if (nadeP) { quickThrow(S, p); return; }
  if (heavyP) return startAttack(S, p, m.ki > 0 ? 4 : 2);
  if (fireP) return startAttack(S, p, m.ki > 0 ? 4 : 1);
}
function spend(S, p, n, delay = true) {
  const m = p.m; m.st -= n; if (delay) m.stR = MCFG.stDelay;
  if (m.st <= 0) { m.st = 0; if (m.ex <= 0) { m.ex = MCFG.exhaust; S.ev.push({ k: 'mel', t: 'ex', p: p.i }); } }
}
export function setStance(S, p, s) {
  const m = p.m; if (s === m.stance) return;
  m.stance = s; m.stT = 0; m.line = s;
  S.ev.push({ k: 'mel', t: 'stance', p: p.i, s });
}
function startDodge(S, p, inp) {
  const m = p.m, sy = Math.sin(p.yaw), cy = Math.cos(p.yaw);
  let mx = inp.mx, mz = inp.mz; if (Math.hypot(mx, mz) < 0.2) { mx = 0; mz = -1; }
  let wx = mx * cy - mz * sy, wz = -mx * sy - mz * cy; const l = Math.hypot(wx, wz) || 1; wx /= l; wz /= l;
  m.dg = MCFG.dodge; m.iT = MCFG.dodgeIf; m.dgx = wx; m.dgz = wz; m.act = 0; m.blk = 0;
  spend(S, p, MCFG.dodgeCost);
  S.ev.push({ k: 'mel', t: 'dg', p: p.i, x: p.x, y: p.y, z: p.z });
}
// kind: 1 light, 2 heavy, 3 bash, 4 kiai (counter)
function startAttack(S, p, kind) {
  const m = p.m, w = weaponOf(p), K = kitOf(p);
  if (w.type !== 'blade' && kind !== 3) return;
  const ph = kind === 2 ? w.heavy : w.light;
  if (m.st < Math.min(ph.st, 4)) return;
  m.act = 1; m.atk = kind; m.t = 0; m.hit = 0; m.hitH = ''; m.buf = 0;
  if (kind === 1) m.combo = m.chain ? (m.combo + 1) % 3 : 0; else if (!m.chain) m.combo = 0;
  m.fin = kind === 2 && m.chain ? 1 : 0; m.chain = 0; m.chT = 0;
  const stance = linesOf(S, p) === 'stance';
  m.line = stance ? m.stance : kind === 1 ? COMBO[m.combo] : kind === 4 ? 1 : (p.inp?.mx < -0.3 ? 2 : p.inp?.mx > 0.3 ? 0 : 1);
  m.ay = aimYaw(S, p);
  spend(S, p, kind === 3 ? 15 : kind === 4 ? 4 : ph.st);
  if (kind === 4) { m.ki = 0; S.ev.push({ k: 'mel', t: 'kiai', p: p.i, n: K.kiai }); }
  p.spotted = Math.max(p.spotted || 0, kind === 1 ? 0.8 : 1.2);   // a swing gives the fighter away (stealth)
  S.ev.push({ k: 'mel', t: 'sw', p: p.i, a: kind, l: m.line, w: w.id });
}
// phase durations of the current attack
export function phases(p) {
  const m = p.m, w = weaponOf(p);
  if (m.atk === 3) return [0.18, 0.1, 0.35];
  if (m.atk === 4) return [0.08, 0.12, 0.3];
  const ph = m.atk === 2 ? w.heavy : w.light, fast = m.fin ? 0.7 : 1;
  return [ph.w * fast * (m.ex > 0 ? 1.25 : 1), ph.a, ph.r * (m.ex > 0 ? 1.3 : 1)];
}
function advance(S, p, inp, fireP, heavyP) {
  const m = p.m, [tw, ta, tr] = phases(p);
  if (fireP) m.buf = 1; if (heavyP) m.buf = 2;
  const t0 = m.t; m.t += DT;
  if (m.act === 1) {
    m.ay = aimYaw(S, p);
    if (m.t >= tw) { m.act = 2; m.t -= tw; sweep(S, p, 0, Math.min(1, m.t / ta)); }
    return;
  }
  if (m.act === 2) {
    sweep(S, p, Math.min(1, t0 / ta), Math.min(1, m.t / ta));
    if (m.act === 2 && m.t >= ta) { m.act = 3; m.t -= ta; if (!m.hit && !m.hitH) S.ev.push({ k: 'mel', t: 'miss', p: p.i }); }
    return;
  }
  if (m.act === 3) {
    // chain: a buffered press after a third of the recovery starts the next blow
    if (m.buf && m.t >= tr * 0.35 && m.atk === 1 && m.combo < 2) { const b = m.buf; m.act = 0; m.chain = 1; startAttack(S, p, b === 2 ? 2 : 1); if (!m.act) m.chain = 0; return; }
    if (m.t >= tr) { m.act = 0; if (m.atk === 1 && m.combo < 2) { m.chain = 1; m.chT = 0.42; } else { m.chain = 0; m.combo = 0; } }
  }
}
// the yaw an attack is aimed at: the locked target, else the view
function aimYaw(S, p) {
  const m = p.m, q = m.lk >= 0 ? S.players[m.lk] : null;
  return q && q.alive ? Math.atan2(-(q.x - p.x), -(q.z - p.z)) : p.yaw;
}
// the swept volume between u0 and u1 against the targets
const BL = {};
function sweep(S, p, u0, u1) {
  const m = p.m, w = weaponOf(p), wid = m.atk === 4 ? 'kiai' : m.atk === 3 ? 'scudo' : w.id;
  const n = 3, back = Math.min(HIST - 2, p.lag | 0);
  // a wall right in front at the start of the swing: clang, the blade bounces back
  if (u0 === 0 && m.atk !== 4) {
    const b = bladeAt(p, 0.5, BL), hl = Math.hypot(b.dx, b.dz) || 1;
    if (S.world.raycast(p.x, b.hy, p.z, b.dx / hl, 0, b.dz / hl, 0.62, 1) < 0.62) {
      m.act = 3; m.t = 0; m.stag = MCFG.stunClang; m.buf = 0;
      S.ev.push({ k: 'mel', t: 'clang', p: p.i, x: p.x + b.dx * 0.6, y: b.hy, z: p.z + b.dz * 0.6 });
      return;
    }
  }
  for (let k = 1; k <= n; k++) {
    const u = u0 + (u1 - u0) * (k / n);
    const b = bladeAt(p, u, BL);
    for (const q of S.players) {
      if (q === p || !q.alive || (m.hit & (1 << (q.i & 31)))) continue;
      if (!S.ffa && q.team === p.team && !S.rules.friendly) continue;
      let qx = q.x, qy = q.y, qz = q.z, qh = q.h;
      if (back > 0) { const j = ((S.tick - back) % HIST + HIST) % HIST * 4; qx = q.hist[j]; qy = q.hist[j + 1]; qz = q.hist[j + 2]; qh = q.hist[j + 3]; }
      if (Math.abs(qx - p.x) > 4 || Math.abs(qz - p.z) > 4) continue;
      const d = segSeg(b.hx, b.hy, b.hz, b.tx, b.ty, b.tz, qx, qy + 0.15, qz, qx, qy + qh - 0.1, qz);
      if (d > MCFG.bodyR + 0.04) continue;
      // a wall between the hilt and the target stops the blade
      if (!S.world.clear(p.x, b.hy, p.z, qx, b.hy, qz, 1)) continue;
      m.hit |= 1 << (q.i & 31);
      contact(S, p, q, wid);
      if (m.act !== 2) return;   // parried / clang: the swing stops
    }
    // the mode's hittables (training dummies, entities...): a ray along the blade
    for (let h = 0; h < S.hittables.length; h++) {
      const H = S.hittables[h];
      const r = H.ray(b.hx, b.hy, b.hz, b.dx, b.dy, b.dz, b.len, p);
      if (!r || r.friend) continue;
      const key = `${h}:${r.id},`;
      if (m.hitH.includes(key)) continue;
      m.hitH += key;
      const ph = m.atk === 2 ? w.heavy : w.light;
      H.damage(r.id, (ph?.dmg || 20) * (S.mel?.cfg.dmgMul || 1), p, wid, false, b.tx, b.ty, b.tz, b.dx, b.dz, true);
      S.ev.push({ k: 'mel', t: 'hit', p: p.i, v: -1, x: b.tx, y: b.ty, z: b.tz, a: m.atk });
    }
  }
}
// a blow meets a defender
function contact(S, p, q, wid) {
  const m = p.m, w = weaponOf(p), cfg = S.mel?.cfg || {};
  const aSt = !!kitOf(p).stances, stance = !!q.m && !!kitOf(q).stances;
  const line = q.m && aSt !== stance ? CROSS[m.line] : m.line;
  const gw = q.m ? guardWeapon(q) : null;
  const res = resolve({ kind: 'lhbk'[m.atk - 1] || 'l', line, ax: p.x, az: p.z }, q, { strict: cfg.strict ?? false, stance, arc: gw?.shield ? 1.8 : MCFG.blockArc, shield: !!gw?.shield });
  const cx = (p.x + q.x) / 2, cz = (p.z + q.z) / 2, cy = Math.min(p.y, q.y) + 1.3;
  const ux = q.x - p.x, uz = q.z - p.z, ul = Math.hypot(ux, uz) || 1;
  if (res === 'miss') { S.ev.push({ k: 'mel', t: 'miss', p: p.i, v: q.i, dodge: 1 }); return; }
  if (res === 'parry') {
    m.act = 0; m.stag = MCFG.stunParry; m.buf = 0; m.chain = 0;
    if (q.m) { q.m.ki = MCFG.kiaiWin; q.m.parries++; q.m.st = Math.min(MCFG.stMax, q.m.st + 10); }
    S.ev.push({ k: 'mel', t: 'par', p: q.i, v: p.i, x: cx, y: cy, z: cz });
    return;
  }
  if (res === 'block') {
    const ph = m.atk === 2 ? w.heavy : w.light;
    const cost = (ph?.dmg || 10) * (gw?.block ?? 0.5) * (gw?.shield ? 0.5 : 1) * (stance && !q.m.blk ? 1.8 : 1);
    if (q.m) { q.m.blocks++; spend(S, q, cost); }
    if (q.m && q.m.st <= 0) { breakGuard(S, p, q, cx, cy, cz); return; }
    m.act = 3; m.t = 0; m.buf = 0;   // the blade bounces off the guard
    q.vx += ux / ul * 1.5; q.vz += uz / ul * 1.5;
    S.ev.push({ k: 'mel', t: 'blk', p: q.i, v: p.i, x: cx, y: cy, z: cz, a: m.atk });
    return;
  }
  if (res === 'break') { breakGuard(S, p, q, cx, cy, cz); if (m.atk !== 3) hurt(S, p, q, wid, 0.3); return; }
  hurt(S, p, q, wid, 1);
}
function breakGuard(S, p, q, cx, cy, cz) {
  if (q.m) { q.m.stag = MCFG.stunBreak; q.m.blk = 0; q.m.act = 0; }
  q.vx += (q.x - p.x) * 2; q.vz += (q.z - p.z) * 2;
  S.ev.push({ k: 'mel', t: 'brk', p: p.i, v: q.i, x: cx, y: cy, z: cz });
}
function hurt(S, p, q, wid, k) {
  const m = p.m, w = weaponOf(p), cfg = S.mel?.cfg || {};
  let dmg = m.atk === 3 ? 8 : m.atk === 4 ? (w.heavy?.dmg || 40) * 1.6 : m.atk === 2 ? w.heavy.dmg : w.light.dmg * (1 + 0.1 * m.combo);
  // from behind
  const toA = Math.atan2(-(p.x - q.x), -(p.z - q.z));
  const behind = Math.abs(wrapA(toA - q.yaw)) > 2.0;
  if (behind) dmg *= MCFG.backMul;
  // stance kits: the attacker's stance beats the defender's (alto > medio > basso > alto)
  let beat = false;
  if (q.m && kitOf(p).stances && kitOf(q).stances && BEATS[m.line] === q.m.stance) { dmg *= MCFG.beatMul; beat = true; }
  dmg *= (cfg.dmgMul || 1) * k;
  const ux = q.x - p.x, uz = q.z - p.z, ul = Math.hypot(ux, uz) || 1;
  if (q.m) {
    // stagger: heavies and counters always, lights interrupt everything but a heavy windup
    const heavyWind = q.m.act === 1 && q.m.atk === 2;
    if (m.atk >= 2) { q.m.stag = Math.max(q.m.stag, MCFG.stunHeavy); q.m.act = 0; }
    else if (!heavyWind) { q.m.stag = Math.max(q.m.stag, MCFG.flinch); if (q.m.act) q.m.act = 0; }
    q.m.blk = 0;
  }
  q.vx += ux / ul * (m.atk >= 2 ? 4 : 1.6); q.vz += uz / ul * (m.atk >= 2 ? 4 : 1.6);
  S.ev.push({ k: 'mel', t: 'hit', p: p.i, v: q.i, a: m.atk, x: q.x, y: q.y + 1.2, z: q.z, back: behind ? 1 : 0, beat: beat ? 1 : 0 });
  S.damage(q, dmg, p, wid, false, q.x, q.y + 1.2, q.z, ux / ul, uz / ul);
}

// ───────── lock-on, takedowns
export function lockTarget(S, p) {
  let best = null, bs = 1e9;
  for (const q of S.players) {
    if (q === p || !q.alive || (!S.ffa && q.team === p.team)) continue;
    const dx = q.x - p.x, dz = q.z - p.z, d = Math.hypot(dx, dz); if (d > MCFG.lockR) continue;
    const ang = Math.abs(wrapA(Math.atan2(-dx, -dz) - p.yaw)); if (ang > 1.0) continue;
    if (!S.sees(p, q)) continue;
    const s = d + ang * 8; if (s < bs) { bs = s; best = q; }
  }
  return best;
}
// a takedown target: an enemy within reach, p behind it, and it has not noticed p
export function takedownTarget(S, p) {
  if (!p.alive || !p.m || p.m.act || p.m.stag > 0) return null;
  const aware = S.mel?.cfg.aware;
  for (const q of S.players) {
    if (q === p || !q.alive || (!S.ffa && q.team === p.team)) continue;
    const dx = p.x - q.x, dz = p.z - q.z, d = Math.hypot(dx, dz);
    if (d > MCFG.takedownR || Math.abs(p.y - q.y) > 1) continue;
    const toP = Math.atan2(-dx, -dz);
    if (Math.abs(wrapA(toP - q.yaw)) < 2.1) continue;          // p must be behind q (±60° of its back)
    if (q.m && (q.m.act || q.m.blk || q.m.dg > 0)) continue;
    if (aware ? aware(S, q, p) : (q.bot && q.brain?.tgt === p && S.t - (q.brain.seenAt ?? -9) < 2)) continue;
    return q;
  }
  return null;
}
export function takedown(S, p) {
  if (S.mirror) return false;
  const q = takedownTarget(S, p); if (!q) return false;
  const m = p.m; m.act = 5; m.t = 0; m.td = MCFG.takedownT; m.tds++; m.ay = Math.atan2(-(q.x - p.x), -(q.z - p.z));
  q.vx = q.vz = 0;
  if (q.m) { q.m.ko = 1; q.m.act = 0; }
  S.ev.push({ k: 'mel', t: 'td', p: p.i, v: q.i, x: q.x, y: q.y, z: q.z });
  q.inv = 0;
  S.kill(q, p, 'presa');
  return true;
}

// ───────── ranged: bows, throwables, projectiles
function bow(S, p, inp, fireP) {
  const m = p.m, w = weaponOf(p);
  if (inp.fire && (m.ammo[PROJECTILES[w.proj].ammo] ?? 1) > 0 && m.cd <= 0) { if (fireP || m.draw > 0) m.draw = Math.min(w.draw, m.draw + DT); return; }
  if (m.draw > 0) {
    const k = Math.max(0.25, m.draw / w.draw); m.draw = 0;
    launch(S, p, w.proj, k); m.cd = 0.35;
  }
}
function throwIt(S, p, w) {
  const m = p.m, P = PROJECTILES[w.proj];
  if (m.cd > 0 || (m.ammo[P.ammo] ?? 0) <= 0) return;
  launch(S, p, w.proj, 1); m.cd = w.cd;
  // out of this one: back to the blade
  if ((m.ammo[P.ammo] ?? 0) <= 0) { const K = kitOf(p); const b = K.weapons.findIndex((id) => MELEE_WEAPONS[id]?.type === 'blade'); if (b >= 0) m.w = b; }
}
function quickThrow(S, p) {
  const m = p.m, K = kitOf(p), cur = weaponOf(p);
  const id = cur.type === 'throw' && (m.ammo[PROJECTILES[cur.proj].ammo] ?? 0) > 0 ? cur.id : K.weapons.find((wid) => { const w = MELEE_WEAPONS[wid]; return w?.type === 'throw' && (m.ammo[PROJECTILES[w.proj].ammo] ?? 0) > 0; });
  if (!id || m.cd > 0) return;
  launch(S, p, MELEE_WEAPONS[id].proj, 1); m.cd = MELEE_WEAPONS[id].cd;
}
export function launch(S, p, kind, power = 1) {
  const P = PROJECTILES[kind], m = p.m; if (!P || !S.mel) return null;
  if (P.ammo && m && m.ammo[P.ammo] != null) { if (m.ammo[P.ammo] <= 0) return null; m.ammo[P.ammo]--; }
  let yaw = p.yaw, pitch = p.pitch;
  if (m?.lk >= 0 && kind !== 'fumo') { const q = S.players[m.lk]; if (q?.alive) { const dx = q.x - p.x, dz = q.z - p.z, d = Math.hypot(dx, dz); yaw = Math.atan2(-dx, -dz); pitch = Math.atan2(q.y + 1.1 - (p.y + 1.5), d) + d * P.grav / (2 * P.speed * P.speed); } }
  const c = Math.cos(pitch), dx = -Math.sin(yaw) * c, dy = Math.sin(pitch), dz = -Math.cos(yaw) * c;
  const sp = P.speed * (P.drawn ? 0.45 + 0.55 * power : 1), ey = S.eye(p) - 0.1;
  const o = { id: S.mel.pid++, kind, owner: p.i, team: p.team, x: p.x + dx * 0.5, y: ey + dy * 0.5, z: p.z + dz * 0.5, vx: dx * sp, vy: dy * sp, vz: dz * sp, t: 0, pw: power, rest: 0 };
  S.mel.proj.push(o);
  S.ev.push({ k: 'mel', t: 'thr', p: p.i, kind, id: o.id });
  return o;
}
function stepProjectiles(S, dt) {
  const M = S.mel; if (!M || S.mirror) return;
  const W = S.world;
  for (let k = M.proj.length - 1; k >= 0; k--) {
    const o = M.proj[k], P = PROJECTILES[o.kind];
    o.t += dt;
    if (o.rest > 0) { o.rest -= dt; if (o.rest <= 0) M.proj.splice(k, 1); continue; }
    if (o.t > 6) { M.proj.splice(k, 1); continue; }
    o.vy -= P.grav * dt;
    const sx = o.vx * dt, sy = o.vy * dt, sz = o.vz * dt, L = Math.hypot(sx, sy, sz) || 1e-6, dx = sx / L, dy = sy / L, dz = sz / L;
    let best = W.raycast(o.x, o.y, o.z, dx, dy, dz, L, 1, true), who = null;
    const owner = S.players[o.owner];
    for (const q of S.players) {
      if (!q.alive || q.i === o.owner || (!S.ffa && q.team === o.team && !S.rules.friendly)) continue;
      if (Math.abs(q.x - o.x) > L + 1 || Math.abs(q.z - o.z) > L + 1) continue;
      const d = segSeg(o.x, o.y, o.z, o.x + sx, o.y + sy, o.z + sz, q.x, q.y + 0.15, q.z, q.x, q.y + q.h - 0.05, q.z);
      if (d < MCFG.bodyR + P.r) { const t = Math.max(0, Math.hypot(q.x - o.x, q.z - o.z) - MCFG.bodyR); if (t < best) { best = t; who = q; } }
    }
    let hH = null;
    for (const H of S.hittables) { const r = H.ray(o.x, o.y, o.z, dx, dy, dz, Math.min(best, L), owner); if (r && r.t < best && !r.friend) { best = r.t; hH = [H, r]; who = null; } }
    if (who) {
      M.proj.splice(k, 1);
      const res = P.dmg > 0 ? resolve({ kind: 'l', line: 1, ax: o.x - dx * 3, az: o.z - dz * 3 }, who, { strict: false }) : 'miss';
      if (P.smoke) { smokeAt(S, o.x, who.y + 0.5, o.z, P); continue; }
      if (res === 'block' || res === 'parry') { if (who.m) spend(S, who, 6); S.ev.push({ k: 'mel', t: 'pblk', p: who.i, x: o.x, y: o.y, z: o.z, kind: o.kind }); continue; }
      if (res === 'miss') continue;
      const dmg = P.dmg * (P.drawn ? 0.35 + 0.65 * o.pw : 1) * (S.mel.cfg.dmgMul || 1);
      if (who.m) { who.m.stag = Math.max(who.m.stag, 0.12); if (who.m.act === 1 && who.m.atk === 1) who.m.act = 0; }
      S.ev.push({ k: 'mel', t: 'phit', p: o.owner, v: who.i, x: o.x, y: o.y, z: o.z, kind: o.kind });
      S.damage(who, dmg, owner, o.kind, false, o.x, o.y, o.z, dx, dz);
      continue;
    }
    if (hH) { M.proj.splice(k, 1); hH[0].damage(hH[1].id, P.dmg, owner, o.kind, false, o.x + dx * best, o.y + dy * best, o.z + dz * best, dx, dz, false); continue; }
    if (best < L) {
      o.x += dx * best; o.y += dy * best; o.z += dz * best;
      if (P.smoke) { M.proj.splice(k, 1); smokeAt(S, o.x, o.y, o.z, P); continue; }
      o.vx = o.vy = o.vz = 0; o.rest = 1.5;
      S.ev.push({ k: 'mel', t: 'stick', x: o.x, y: o.y, z: o.z, kind: o.kind });
      continue;
    }
    o.x += sx; o.y += sy; o.z += sz;
    if (o.y < W.ground(o.x, o.z) - 0.2) { if (P.smoke) smokeAt(S, o.x, o.y + 0.2, o.z, P); M.proj.splice(k, 1); }
  }
}
function smokeAt(S, x, y, z, P) {
  const id = 1000000 + S.mel.pid++;
  S.smokes.push({ id, x, y: y + 1.1, z, t: 0, r: 0, R: P.smoke.R, life: P.smoke.life });
  S.ev.push({ k: 'smoke', x, y, z, id });
}

// ───────── movement: dodge, grapple, wall-run, double jump (sim.move hook; true = handled here)
function meleeMove(S, p, mx, mz, inp, jump) {
  const m = p.m, K = kitOf(p), dt = DT;
  // jump while guarding on the ground = dodge (not a jump)
  if (jump && p.ground && m.blk && m.dg <= 0 && m.stag <= 0 && m.st >= MCFG.dodgeCost * 0.5) {
    if (S.mirror) { ownMove(S, p, 0, 0); return true; }
    startDodge(S, p, inp);
  }
  if (m.dg > 0) {
    const k = 0.35 + 0.65 * (m.dg / MCFG.dodge);
    ownMove(S, p, m.dgx * MCFG.dodgeV * k, m.dgz * MCFG.dodgeV * k);
    return true;
  }
  if (m.td > 0) { ownMove(S, p, 0, 0); return true; }
  if (m.hk) {
    m.hT += dt;
    const ty = p.y + 1.0, dx = m.hx - p.x, dy = m.hy - ty, dz = m.hz - p.z, d = Math.hypot(dx, dy, dz);
    // near the edge (or stalled under it): pull up onto the ledge if there is room
    const mantle = () => {
      const ly = ledgeAt(S, p, m.hx, m.hz, m.hy);
      if (ly == null || ly < p.y + 0.3 || d > 3.2) return false;
      p.x = m.hx; p.z = m.hz; p.y = ly; p.vx = p.vy = p.vz = 0; p.ground = true;
      m.hk = 0; m.hkCd = MCFG.hookCd; m.jumps = 0;
      if (!S.mirror) S.ev.push({ k: 'mel', t: 'hook', p: p.i, on: 0 });
      return true;
    };
    if (d < 1.1 && p.alive && !m.stag && mantle()) return true;
    if (d < 1.1 || m.hT > MCFG.hookT || (jump && m.hT > 0.15) || !p.alive || m.stag > 0) {
      m.hk = 0; m.hkCd = MCFG.hookCd;
      p.vy = Math.max(p.vy * 0.5, 5.2); p.vx *= 0.6; p.vz *= 0.6; p.ground = false; m.jumps = 0;
      if (!S.mirror) S.ev.push({ k: 'mel', t: 'hook', p: p.i, on: 0 });
      return false;
    }
    const sp = Math.min(MCFG.hookV, 6 + m.hT * 30), k = Math.min(1, dt * 9);
    p.vx += (dx / d * sp - p.vx) * k; p.vy += (dy / d * sp - p.vy) * k; p.vz += (dz / d * sp - p.vz) * k;
    const ox = p.x, oz = p.z;
    ownMove(S, p, p.vx, p.vz, true);
    if (Math.hypot(p.x - ox, p.z - oz) < 0.01 && m.hT > 0.2 && !mantle() && (Math.abs(dy) < 0.6 || m.hT > 0.6)) { m.hk = 0; m.hkCd = MCFG.hookCd; p.vy = Math.max(p.vy, 0); }
    return true;
  }
  if (p.ground) { m.jumps = 0; m.wall = 0; m.wallT = 0; return false; }
  // wall-run: in the air, running forward along a wall on the left or the right
  if (K.wallRun && !m.blk && m.act === 0) {
    if (m.wall) {
      m.wallT += dt;
      const side = wallSide(S, p, m.wall);
      if (!side || m.wallT > MCFG.wallT || mz < 0.3) { m.wall = 0; }
      else if (jump) {
        // wall jump: off the wall and up, the double jump comes back
        const nx = -m.wx * m.wall, nz = -m.wz * m.wall;
        p.vy = JUMP_V * 0.95; p.vx = nx * 5 + (-Math.sin(p.yaw)) * 4; p.vz = nz * 5 + (-Math.cos(p.yaw)) * 4;
        m.wall = 0; m.jumps = 0; m.wallT = 0;
        if (!S.mirror) S.ev.push({ k: 'mel', t: 'dj', p: p.i, wall: 1 });
        return false;
      } else {
        const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
        const sp = Math.max(MCFG.wallV, Math.hypot(p.vx, p.vz));
        p.vx = fx * sp + m.wx * m.wall * 0.6; p.vz = fz * sp + m.wz * m.wall * 0.6;
        p.vy = Math.max(p.vy, m.wallT < 0.25 ? 1.6 : -1) + S.grav * dt * 0.82;
        return false;
      }
    } else if (mz > 0.6 && Math.hypot(p.vx, p.vz) > 3.5 && p.vy < 3.5 && m.wallT < MCFG.wallT) {
      const s = wallSide(S, p, -1) ? -1 : wallSide(S, p, 1) ? 1 : 0;
      if (s) { m.wall = s; m.wallT = 0; m.wx = Math.cos(p.yaw); m.wz = -Math.sin(p.yaw); p.vy = Math.max(p.vy, 2.2); if (!S.mirror) S.ev.push({ k: 'mel', t: 'wall', p: p.i, s }); return false; }
    }
  }
  // double jump
  if (jump && m.jumps < (K.jumps || 0)) {
    m.jumps++;
    p.vy = JUMP_V * 0.92;
    const sy = Math.sin(p.yaw), cy = Math.cos(p.yaw), wx = mx * cy - mz * sy, wz = -mx * sy - mz * cy;
    if (Math.hypot(wx, wz) > 0.2) { p.vx = p.vx * 0.5 + wx * 3.2; p.vz = p.vz * 0.5 + wz * 3.2; }
    if (!S.mirror) S.ev.push({ k: 'mel', t: 'dj', p: p.i });
  }
  return false;
}
// is there a wall on side s (-1 left, 1 right) of p?
function wallSide(S, p, s) {
  const rx = Math.cos(p.yaw) * s, rz = -Math.sin(p.yaw) * s, o = R + 0.18;
  const x = p.x + rx * o, z = p.z + rz * o;
  return S.world.overlaps(x - 0.05, p.y + 0.4, z - 0.05, x + 0.05, p.y + 1.4, z + 0.05, 1) >= 0;
}
// a move with the given horizontal velocity, collisions and gravity (fly: keep p.vy, no gravity)
function ownMove(S, p, vx, vz, fly = false) {
  const W = S.world, dt = DT, was = p.ground;
  p.vx = vx; p.vz = vz;
  S.slide(p, vx * dt, 0, was); S.slide(p, vz * dt, 2, was);
  if (!fly) { p.vy -= S.grav * dt; if (p.vy < -24) p.vy = -24; }
  let ny = p.y + p.vy * dt;
  if (p.vy > 0) {
    const hit = W.overlaps(p.x - R, p.y + 0.01, p.z - R, p.x + R, ny + p.h, p.z + R, 1);
    if (hit >= 0) { ny = Math.max(p.y, W.y0[hit] - p.h - 0.001); p.vy = 0; }
    p.ground = false; p.y = ny;
  } else {
    const g = W.boxTop(p.x, p.z, p.y + 0.02, R - 0.02, 1);
    if (ny <= g || (was && g >= p.y - STEP * 0.8)) { p.y = g; p.vy = 0; p.ground = true; }
    else { p.y = ny; p.ground = false; }
  }
}
// a standing spot on top of the boxes at (x, z), not above yMax, with head room (null if none)
function ledgeAt(S, p, x, z, yMax) {
  const W = S.world, ly = W.boxTop(x, z, yMax, R, 1);
  return W.overlaps(x - R, ly + 0.02, z - R, x + R, ly + (p.h || 1.8), z + R, 1) < 0 ? ly : null;
}
function grapple(S, p) {
  const m = p.m; if (m.hk || m.hkCd > 0 || m.act) return false;
  const c = Math.cos(p.pitch), dx = -Math.sin(p.yaw) * c, dy = Math.sin(p.pitch), dz = -Math.cos(p.yaw) * c, ey = S.eye(p);
  const t = S.world.raycast(p.x, ey, p.z, dx, dy, dz, MCFG.hookR, 1, true);
  if (t === Infinity || t < 2.5 || S.world.hit.i < 0) { S.ev.push({ k: 'mel', t: 'hook', p: p.i, on: -1 }); return false; }
  m.hk = 1; m.hT = 0; m.hx = p.x + dx * (t - 0.35); m.hy = ey + dy * t; m.hz = p.z + dz * (t - 0.35);
  // a roof edge: aim just above the top so the ninja lands on it
  const top = S.world.y1[S.world.hit.i];
  // (a wall face or the underside of the eaves close below the top): look for a free spot on top, past the edge
  if (top - m.hy < 1.6 && S.world.hit.ny <= 0) {
    const h = Math.hypot(dx, dz) || 1, ux = dx / h, uz = dz / h, bx = p.x + dx * t, bz = p.z + dz * t;
    for (let k = 0.45; k <= 2.1; k += 0.3) {
      const lx = bx + ux * k, lz = bz + uz * k, ly = ledgeAt(S, p, lx, lz, top + 1.4);
      if (ly != null && ly > top - 0.5) { m.hx = lx; m.hz = lz; m.hy = ly + 0.4; break; }
    }
  }
  p.ground = false;
  S.ev.push({ k: 'mel', t: 'hook', p: p.i, on: 1, x: m.hx, y: m.hy, z: m.hz });
  return true;
}
function meleeSpeed(S, p) {
  const m = p.m, K = kitOf(p), w = weaponOf(p);
  let k = (K.speed || 1) * (w.speed || 1);
  if (m.stag > 0) k *= 0.3;
  if (m.blk) k *= 0.55;
  if (m.act === 1 || m.act === 2) k *= m.atk === 2 ? 0.35 : 0.6;
  if (m.draw > 0) k *= 0.5;
  if (m.ex > 0) { k *= 0.8; if (p.sprint) k /= 1.32; }
  return k;
}

// ───────── online: per-player melee state and the projectiles
const MF = ['w', 'act', 'atk', 't', 'combo', 'line', 'st', 'stag', 'blk', 'blkT', 'guard', 'dg', 'iT', 'lk', 'ki', 'stance', 'stT', 'cd', 'draw', 'ay', 'ex', 'hk', 'hx', 'hy', 'hz', 'jumps', 'wall', 'td', 'parries', 'blocks', 'tds'];
export function meleeSnap(S) {
  return {
    P: S.players.map((p) => (p.m ? [KIT_IDS.indexOf(p.m.kit), ...MF.map((k) => r2(p.m[k] || 0)), KITS[p.m.kit].weapons.map((id) => { const w = MELEE_WEAPONS[id]; const a = w.proj ? PROJECTILES[w.proj].ammo : null; return a ? p.m.ammo[a] ?? 0 : -1; })] : 0)),
    J: (S.mel?.proj || []).map((o) => [o.id, P_IDS.indexOf(o.kind), r2(o.x), r2(o.y), r2(o.z), r2(o.vx), r2(o.vy), r2(o.vz), o.rest > 0 ? 1 : 0, o.owner]),
  };
}
export function meleeApply(S, d) {
  if (!d || !S.mel) return;
  (d.P || []).forEach((row, i) => {
    const p = S.players[i]; if (!p || !row) return;
    const kit = KIT_IDS[row[0]] || 'ninja';
    if (!p.m || p.m.kit !== kit) arm(S, p, kit);
    MF.forEach((k, j) => { p.m[k] = row[1 + j]; });
    const K = KITS[kit], am = row[1 + MF.length] || [];
    K.weapons.forEach((id, j) => { const w = MELEE_WEAPONS[id]; if (w?.proj && am[j] >= 0) p.m.ammo[PROJECTILES[w.proj].ammo] = am[j]; });
  });
  const old = new Map(S.mel.proj.map((o) => [o.id, o]));
  S.mel.proj = (d.J || []).map(([id, kind, x, y, z, vx, vy, vz, rest, owner]) => Object.assign(old.get(id) || { id, t: 0 }, { kind: P_IDS[kind] || 'shuriken', x, y, z, vx, vy, vz, rest, owner }));
}
export const meleeNet = { snap: meleeSnap, apply: meleeApply };
export { TAU };
