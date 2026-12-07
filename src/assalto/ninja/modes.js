// Assalto Baso — the NINJA modes (sim side, pure): built on the melee core (melee/modes.js) and the stealth rules
// (ninja/stealth.js). Defeated fighters "spariscono in una nuvola di fumo" (melee/view.js); takedowns knock out.
//   ombre          Ombre: two ninja clans at night in the Villaggio dei Tetti. Bots only fight who they notice
//                  (light, crouch, speed, smoke), a takedown from behind is worth 2.
//   infiltrazione  Infiltrazione: co-op 1-4 against the village guards (bots with patrols and vision cones):
//                  steal the four scrolls and get out of the gate. A guard that spots you calls the alarm unless
//                  you knock it out first; during the alarm every guard hunts. Shared lives.
//   dojo           Duello al dojo: 1v1, best of 3 rounds (a bot or a second player online).
//   dojo-lezioni   Allenamento al dojo: the lessons (blows, combo, heavy, throws, double jump, grapple, dodge,
//                  perfect parry, counter, takedown) on the dummies and with the Maestro.
import { meleeDef, teamRules, duelRules, mspawn, teamTop, duelTop, duelEvent, meleePrompt } from '../melee/modes.js';
import { arm, meleeSnap, meleeApply, takedownTarget } from '../melee/core.js';
import { finish } from '../modes/common.js';
import { wrapA } from '../sim.js';
import { noticed, detects, visibility, aware, SCFG } from './stealth.js';
import './maps.js';
import { GUARDS } from './menu.js';

export const CLANS = ['Clan della Luna', 'Clan del Vento'];
const mmss = (s) => { s = Math.max(0, Math.ceil(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

// ───────── a little HUD piece: how hidden am I
export function shadowPanel(S, me) {
  const p = S.players[me]; if (!p?.alive) return '';
  const v = visibility(S, p), k = Math.max(0, Math.min(1, v / 1.1));
  const word = v < 0.3 ? 'Nell’ombra' : v < 0.7 ? 'In penombra' : 'In vista';
  return `<div class="mel-pn"><div class="mel-shadow"><span>${word}</span><i><b style="width:${Math.round(k * 100)}%"></b></i></div></div>`;
}

// ───────── Ombre
export const ombre = meleeDef({
  id: 'ombre', name: 'Ombre', short: 'Ombre', desc: 'Due clan di ninja di notte tra i tetti del villaggio: chi resta nell’ombra vede per primo. Presa alle spalle: 2 punti.',
  maps: ['villaggio'], players: [2, 8],
  rules: teamRules({ target: 15, time: 8 * 60, kitFor: () => 'ninja', points: (S, v, k, w) => (w === 'presa' ? 2 : 1), teams: CLANS }),
  cfg: { aware: (S, q, p) => !!q.bot && aware(S, q, p) },
  bots: { enemies: (S, p) => noticed(S, p) },
  hud: {
    top: teamTop(CLANS),
    intro: () => ['Ombre', 'Resta al buio, accucciati per non far rumore. Presa alle spalle con E.'],
    panel: shadowPanel,
    event(S, e, me) {
      if (e.k === 'mel' && e.t === 'td' && e.p === me) return { banner: ['Presa!', '+2 per il clan', 'good', 1.2] };
      return null;
    },
  },
});

// ───────── Infiltrazione
export const INF = { guards: GUARDS, lives: { recluta: 6, veterano: 4, elite: 3 }, alarm: 30, call: 1.7, up: 1.15, down: 0.22, time: 14 * 60, pick: 1.9 };
const isGuard = (p) => p.team === 1;
function infInit(S) {
  const M = S.map.inf;
  S.inf = { sc: M.scrolls.map(() => -1), alarm: 0, alarms: 0, call: -1, callT: 0, lives: INF.lives[S.diff] ?? 4, kos: 0, done: 0, sus: S.players.map(() => 0), alert: S.players.map(() => 0), last: S.players.map(() => null), t0: 0, wp: S.players.map(() => 0) };
  S.target = M.scrolls.length; S.timeLimit = S.o.timeLimit || INF.time; S.finish = () => finish(S);
  S.state = 'warm'; S.stateT = 3;
  S.kitFor = (S2, p) => (isGuard(p) ? 'guardia' : 'ninja');
  let g = 0;
  for (const p of S.players) {
    if (isGuard(p)) { p.gi = g++; placeGuard(S, p); }
    else { arm(S, p, 'ninja'); const s = M.start[p.i % M.start.length]; S.spawnAt(p, s[0], null, s[1], s[2] ?? 0); }
  }
}
function placeGuard(S, p) {
  const R = S.map.inf.routes, r = R[p.gi % R.length], k = Math.floor(p.gi / R.length) * Math.floor(r.length / 2) % r.length, w = r[k];
  arm(S, p, 'guardia');
  S.inf.wp[p.i] = (k + 1) % r.length;
  S.spawnAt(p, w[0], w[2] ?? null, w[1], 0);
  p.inv = 0;
}
const scrollsLeft = (S) => S.inf.sc.filter((h) => h < 0).length;
function infTick(S, dt) {
  const I = S.inf, M = S.map.inf;
  if (S.state === 'warm') { S.stateT -= dt; if (S.stateT <= 0) { S.state = 'live'; S.liveAt = S.t; S.ev.push({ k: 'go' }); } return; }
  if (S.state !== 'live') { S.stateT += dt; return; }
  const ninjas = S.players.filter((p) => !isGuard(p) && p.alive);
  // suspicion of every guard: it grows while a ninja is detected (faster when close), decays otherwise
  for (const g of S.players) {
    if (!isGuard(g) || !g.alive) continue;
    let seen = null, bd = 1e9;
    const k = I.alarm > 0 ? 1.35 : 1;
    if ((S.tick + g.i) % 3 === 0) {
      for (const q of ninjas) { if (detects(S, g, q, k)) { const d = Math.hypot(q.x - g.x, q.z - g.z); if (d < bd) { bd = d; seen = q; } } }
      g._seen = seen ? seen.i : -1; g._sd = bd;
    } else { seen = g._seen >= 0 ? S.players[g._seen] : null; bd = g._sd ?? 1e9; if (seen && !seen.alive) seen = null; }
    if (g.lastHitT > S.t - 0.1 && g.lastBy != null) { seen = S.players[g.lastBy]; bd = 1; I.sus[g.i] = Math.max(I.sus[g.i], 1); }
    if (seen) {
      I.sus[g.i] = Math.min(1.25, I.sus[g.i] + dt * INF.up * (0.8 + 2.2 * Math.max(0, 1 - bd / 14)));
      I.last[g.i] = [seen.x, seen.y, seen.z];
      ((S.det ||= [])[g.i] ||= {})[seen.i] = S.t;
    } else if (!I.alert[g.i]) I.sus[g.i] = Math.max(0, I.sus[g.i] - dt * INF.down);
    if (I.sus[g.i] >= 1 && !I.alert[g.i]) {
      I.alert[g.i] = 1;
      S.ev.push({ k: 'mel', t: 'spot', p: g.i, v: seen ? seen.i : -1, x: g.x, y: g.y, z: g.z });
      if (I.alarm <= 0 && I.call < 0) { I.call = g.i; I.callT = INF.call; }
    }
    if (I.alert[g.i] && !seen && I.alarm <= 0) { I.sus[g.i] -= dt * 0.12; if (I.sus[g.i] < 0.6) { I.alert[g.i] = 0; I.last[g.i] = null; } }
  }
  // the guard calling the alarm (knock it out in time and nobody hears)
  if (I.call >= 0) {
    const g = S.players[I.call];
    if (!g.alive) I.call = -1;
    else if ((I.callT -= dt) <= 0) {
      I.call = -1; I.alarm = INF.alarm; I.alarms++;
      for (const q of S.players) if (isGuard(q) && q.alive) { I.alert[q.i] = 1; I.sus[q.i] = 1.1; }
      const gg = M.gongs.reduce((a, b) => (Math.hypot(b.x - g.x, b.z - g.z) < Math.hypot(a.x - g.x, a.z - g.z) ? b : a));
      S.ev.push({ k: 'mel', t: 'alarm', p: g.i, x: gg.x, z: gg.z });
    }
  }
  if (I.alarm > 0) { I.alarm -= dt; if (I.alarm <= 0) { I.alarm = 0; S.ev.push({ k: 'mel', t: 'calm' }); for (const q of S.players) if (isGuard(q)) { I.alert[q.i] = 0; I.sus[q.i] = 0.5; } } }
  // scrolls: walked over (or E, see use)
  for (const p of ninjas) for (let k = 0; k < I.sc.length; k++) { const s = M.scrolls[k]; if (I.sc[k] < 0 && Math.hypot(s.x - p.x, s.z - p.z) < 0.9 && Math.abs(s.y - p.y) < 1.2) take(S, p, k); }
  // out of the gate with every scroll
  if (!scrollsLeft(S)) for (const p of ninjas) { const E = M.exit; if (p.x > E.x0 && p.x < E.x1 && p.z > E.z0 && p.z < E.z1) { I.done = 1; S.ev.push({ k: 'mel', t: 'escaped', p: p.i }); finish(S); return; } }
  if (S.t - S.liveAt >= S.timeLimit) { I.done = -1; finish(S); }
}
function take(S, p, k) { S.inf.sc[k] = p.i; S.ev.push({ k: 'mel', t: 'pick', p: p.i, id: k, left: scrollsLeft(S) }); }
const infRules = {
  respawnDelay: 6, spawnProtect: 2.5, needNav: true,
  init: infInit,
  frozen: (S) => S.state === 'warm' || S.state === 'over',
  tick: infTick,
  spawn(S, p) { if (isGuard(p)) placeGuard(S, p); else { const s = S.map.inf.start[p.i % S.map.inf.start.length]; arm(S, p); S.spawnAt(p, s[0], null, s[1], s[2] ?? 0); } },
  respawn: (S, p) => !isGuard(p) && S.inf.lives > 0 && S.state === 'live',
  onKill(S, v, k, w) {
    const I = S.inf; if (S.state !== 'live') return;
    if (isGuard(v)) { I.kos++; I.alert[v.i] = 0; I.sus[v.i] = 0; if (w !== 'presa') for (const g of S.players) if (isGuard(g) && g.alive && Math.hypot(g.x - v.x, g.z - v.z) < 9 && S.world.clear(g.x, 1.6, g.z, v.x, 1.2, v.z, 3)) I.sus[g.i] = Math.max(I.sus[g.i], 0.9); return; }
    I.lives--;
    S.ev.push({ k: 'mel', t: 'life', n: I.lives });
    if (I.lives <= 0 && !S.players.some((q) => !isGuard(q) && q.alive)) { I.done = -1; finish(S); }
  },
  use(S, p, held, pressed) {
    if (!pressed || isGuard(p)) return;
    const M = S.map.inf;
    for (let k = 0; k < S.inf.sc.length; k++) { const s = M.scrolls[k]; if (S.inf.sc[k] < 0 && Math.hypot(s.x - p.x, s.z - p.z) < INF.pick && Math.abs(s.y - p.y) < 1.5) { take(S, p, k); return; } }
  },
  scaleDamage: (S, v, k, dmg) => (isGuard(v) && k && !isGuard(k) && !S.inf.alert[v.i] ? dmg * 1.5 : dmg),
  result(S) {
    const I = S.inf, n = I.sc.length, got = n - scrollsLeft(S), time = Math.max(0, S.t - (S.liveAt || 0));
    const ok = I.done === 1, stars = ok ? 1 + (I.alarms === 0 ? 1 : 0) + (time < 7 * 60 ? 1 : 0) : 0;
    return { mode: S.mode, winnerTeam: ok ? 0 : 1, score: [got, n], coop: true, mission: { ok, got, n, alarms: I.alarms, kos: I.kos, time: Math.round(time), lives: I.lives, stars } };
  },
};
// guard brains: patrol the route at a walk, look around; once alert, go to the last place a ninja was seen
function guardGoal(S, p, brain) {
  const I = S.inf, R = S.map.inf.routes, r = R[p.gi % R.length];
  if (I.alert[p.i] && I.last[p.i]) { const [x, y, z] = I.last[p.i]; if (Math.hypot(x - p.x, z - p.z) > 1.4) return { x, y, z, r: 1.2 }; I.last[p.i] = null; }
  if (I.alarm > 0) {
    // search: the nearest ninja's area (the alarm tells them roughly where)
    let best = null, bd = 1e9; for (const q of S.players) if (!isGuard(q) && q.alive) { const d = Math.hypot(q.x - p.x, q.z - p.z); if (d < bd) { bd = d; best = q; } }
    if (best) return { x: best.x + Math.sin(S.t * 0.3 + p.i) * 4, y: best.y, z: best.z + Math.cos(S.t * 0.3 + p.i) * 4, r: 2 };
  }
  let k = I.wp[p.i] % r.length, w = r[k];
  if (Math.hypot(w[0] - p.x, w[1] - p.z) < 1.3 && Math.abs((w[2] ?? p.y) - p.y) < 1.6) { I.wp[p.i] = k = (k + 1) % r.length; w = r[k]; }
  return { x: w[0], y: w[2] ?? 0, z: w[1], r: 0.9, walk: true };
}
// ninja bots (allies of the players, and the bots-only test): scrolls first, sneaking; then the gate
function ninjaGoal(S, p) {
  const M = S.map.inf, I = S.inf;
  let best = null, bd = 1e9;
  M.scrolls.forEach((s, k) => { if (I.sc[k] >= 0) return; const d = Math.hypot(s.x - p.x, s.z - p.z) + (p.i % 2) * k * 3; if (d < bd) { bd = d; best = s; } });
  if (best) return { x: best.x, y: best.y, z: best.z, r: 0.5, walk: I.alarm <= 0 && bd < 12 };
  const E = M.exit; return { x: (E.x0 + E.x1) / 2, y: 0, z: (E.z0 + E.z1) / 2, r: 1 };
}
export const infiltrazione = meleeDef({
  id: 'infiltrazione', name: 'Infiltrazione', short: 'Infiltrazione', desc: 'Missione in co-op da 1 a 4: ruba i quattro rotoli dal villaggio sorvegliato e torna al cancello. Le guardie hanno coni di vista e un gong d’allarme.',
  maps: ['villaggio'], players: [1, 4],
  rules: infRules,
  cfg: { aware: (S, q, p) => (isGuard(q) ? !!S.inf.alert[q.i] && aware(S, q, p, 1.5) : !!q.bot && aware(S, q, p)) },
  bots: {
    goal: (S, p, brain) => (isGuard(p) ? guardGoal(S, p, brain) : ninjaGoal(S, p)),
    enemies(S, p) {
      if (isGuard(p)) return S.inf.alert[p.i] || S.inf.alarm > 0 ? S.enemies(p) : [];
      // the ninja bots only fight guards that are after them (or knock out the unaware ones in reach)
      return S.enemies(p).filter((g) => S.inf.alert[g.i] || Math.hypot(g.x - p.x, g.z - p.z) < 3);
    },
    think(S, p, brain, inp) {
      if (isGuard(p) && !brain.tgt) {
        // a patrol looks left and right while walking
        if (!S.inf.alert[p.i]) inp.yaw += Math.sin(S.t * 0.9 + p.i * 1.7) * 0.012;
        return;
      }
      if (!isGuard(p)) {
        // sneak: crouch when a guard is near and unaware; take it from behind when possible
        const q = takedownTarget(S, p);
        if (q) { inp.use = true; return; }
        if (!brain.tgt && S.inf.alarm <= 0 && S.players.some((g) => isGuard(g) && g.alive && Math.hypot(g.x - p.x, g.z - p.z) < 9)) { inp.crouch = true; inp.sprint = false; }
      }
    },
  },
  markers(S, me) {
    const M = S.map.inf, I = S.inf, out = [];
    if (!I) return out;
    M.scrolls.forEach((s, k) => { if (I.sc[k] < 0) out.push({ kind: 'scroll', x: s.x, y: s.y, z: s.z, c: '#ffd25a' }); });
    if (!scrollsLeft(S)) { const E = M.exit; out.push({ kind: 'exit', x: (E.x0 + E.x1) / 2, y: 0, z: (E.z0 + E.z1) / 2, r: 2.4, c: '#7dff9a' }); }
    for (const g of M.gongs) out.push({ kind: 'gong', x: g.x, y: 0, z: g.z, yaw: 0, hit: I.alarm > 0 });
    for (const g of S.players) if (isGuard(g) && g.alive) out.push({ kind: 'cone', x: g.x, y: g.y, z: g.z, yaw: g.yaw, r: SCFG.range * 0.55, fov: SCFG.fov, c: I.alert[g.i] ? '#ff4a3a' : I.sus[g.i] > 0.25 ? '#ffc040' : '#e8f0ff', p: I.sus[g.i] });
    return out;
  },
  hud: {
    intro: (S) => ['Infiltrazione', `Ruba i ${S.map.inf.scrolls.length} rotoli e torna al cancello. Resta al buio: se una guardia ti vede, suona il gong.`],
    top(S) {
      const I = S.inf, n = I.sc.length, got = n - scrollsLeft(S);
      const t = S.state === 'warm' ? mmss(S.stateT) : mmss(S.timeLimit - (S.t - (S.liveAt || 0)));
      return [`${got}/${n}`, 'Rotoli', String(I.lives), 'Vite', t, I.alarm > 0 ? `ALLARME ${Math.ceil(I.alarm)}s` : I.call >= 0 ? 'Una guardia ti ha visto!' : got === n ? 'Al cancello!' : 'Nessun allarme'];
    },
    panel(S, me) {
      const I = S.inf, M = S.map.inf;
      return `${shadowPanel(S, me)}<div class="mel-pn"><ul class="mel-list">${M.scrolls.map((s, k) => `<li class="${I.sc[k] >= 0 ? 'ok' : ''}">${I.sc[k] >= 0 ? '✓' : '◦'} ${s.name}</li>`).join('')}</ul></div>`;
    },
    tags(S, p) {
      const I = S.inf, out = [];
      for (const g of S.players) if (isGuard(g) && g.alive && (I.sus[g.i] > 0.2 || I.alert[g.i])) out.push({ x: g.x, y: g.y + g.h + 0.6, z: g.z, c: I.alert[g.i] ? '#ff4a3a' : '#ffc040', label: I.alert[g.i] ? '!' : '?', cls: 'mel-sus' });
      return out;
    },
    radar(S) {
      const M = S.map.inf, I = S.inf, out = [];
      M.scrolls.forEach((s, k) => { if (I.sc[k] < 0) out.push({ x: s.x, z: s.z, c: '#ffd25a', r: 4 }); });
      if (!scrollsLeft(S)) { const E = M.exit; out.push({ x: (E.x0 + E.x1) / 2, z: (E.z0 + E.z1) / 2, c: '#7dff9a', r: 5 }); }
      return out;
    },
    prompt(S, p) {
      const q = meleePrompt(S, p); if (q) return q;
      if (!p.alive || isGuard(p)) return null;
      const M = S.map.inf;
      for (let k = 0; k < S.inf.sc.length; k++) { const s = M.scrolls[k]; if (S.inf.sc[k] < 0 && Math.hypot(s.x - p.x, s.z - p.z) < INF.pick && Math.abs(s.y - p.y) < 1.5) return { text: `E: prendi il ${s.name}`, touch: 'Prendi' }; }
      return null;
    },
    event(S, e, me) {
      if (e.k !== 'mel') return null;
      if (e.t === 'alarm') return { banner: ['Allarme!', 'Il gong suona: tutte le guardie ti cercano', 'bad', 2.4] };
      if (e.t === 'calm') return { banner: ['Calma', 'Le guardie tornano alla ronda', 'warn', 1.6] };
      if (e.t === 'spot' && S.inf.alarm <= 0) return { banner: ['Scoperto!', 'Mettila fuori gioco prima che suoni il gong', 'warn', 1.4] };
      if (e.t === 'pick') return { banner: [`${S.map.inf.scrolls[e.id].name}`, e.left ? `Ne mancano ${e.left}` : 'Tutti presi: torna al cancello!', 'good', 1.8] };
      if (e.t === 'life' && e.n >= 0) return { banner: ['Un ninja è a terra', e.n ? `Vite rimaste: ${e.n}` : 'Nessuna vita rimasta', 'bad', 1.6] };
      return null;
    },
  },
  net: {
    snap(S) { const I = S.inf; return { m: meleeSnap(S), i: [I.sc, Math.round(I.alarm * 10) / 10, I.alarms, I.call, I.lives, I.kos, I.done, I.sus.map((v) => Math.round(v * 100) / 100), I.alert] }; },
    apply(S, d) { meleeApply(S, d.m); const I = S.inf; if (!I || !d.i) return; [I.sc, I.alarm, I.alarms, I.call, I.lives, I.kos, I.done, I.sus, I.alert] = d.i; },
  },
});

// ───────── Dojo: the duel
export const dojo = meleeDef({
  id: 'dojo', name: 'Duello al dojo', short: 'Duello', desc: 'Uno contro uno nel dojo, al meglio di tre round.',
  maps: ['dojo'], players: [2, 2],
  rules: duelRules({ rounds: 3, roundT: 90, kitFor: () => 'ninja' }),
  hud: { top: duelTop, event: duelEvent, intro: () => ['Duello al dojo', 'Al meglio di tre. Para al momento giusto e contrattacca.'] },
});

// ───────── Dojo: the lessons
export const LESSONS = [
  { id: 'leggero', text: 'Colpisci un manichino con un colpo leggero (clic · ⚔)', need: 2, on: (S, e) => e.t === 'dummy' && e.a === 1 },
  { id: 'combo', text: 'Tre colpi leggeri di fila: la combo', need: 1, on: (S, e) => e.t === 'dummy' && e.a === 1 && e.combo === 2 },
  { id: 'pesante', text: 'Colpo pesante su un manichino (F · ✦)', need: 1, on: (S, e) => e.t === 'dummy' && e.a === 2 },
  { id: 'lancio', text: 'Lancia uno shuriken o un kunai su un manichino (G, o scegli 2 / 3)', need: 1, on: (S, e) => e.t === 'dummy' && (e.w === 'shuriken' || e.w === 'kunai') },
  { id: 'salto', text: 'Doppio salto: salta e salta ancora in aria', need: 1, on: (S, e) => e.t === 'dj' && !e.wall && e.p === 0 },
  { id: 'rampino', text: 'Rampino (R): mira il bordo del tetto e aggancialo', need: 1, on: (S, e) => e.t === 'hook' && e.on === 1 && e.p === 0 },
  { id: 'schivata', text: 'Schivata: X, o salto mentre tieni la guardia', need: 1, on: (S, e) => e.t === 'dg' && e.p === 0 },
  { id: 'parata', text: 'Il Maestro attacca: alza la guardia (tasto destro) proprio prima del colpo', need: 1, on: (S, e) => e.t === 'par' && e.p === 0 },
  { id: 'kiai', text: 'Subito dopo la parata contrattacca: il colpo non si può parare', need: 1, on: (S, e) => e.t === 'hit' && e.a === 4 && e.p === 0 },
  { id: 'presa', text: 'Il Maestro ti dà le spalle: avvicinati e premi E per la presa', need: 1, on: (S, e) => e.t === 'td' && e.p === 0 },
];
const FIGHT = new Set(['parata', 'kiai']);
function dummies(S) {
  const D = (S.map.dummies || []).map(([x, z]) => ({ x, z, r: 0.32, h: 1.9 }));
  return {
    ray(ox, oy, oz, dx, dy, dz, len) {
      let best = null;
      D.forEach((d, id) => {
        const fx = ox - d.x, fz = oz - d.z, a = dx * dx + dz * dz; if (a < 1e-8) return;
        const b = fx * dx + fz * dz, c = fx * fx + fz * fz - d.r * d.r, disc = b * b - a * c; if (disc < 0) return;
        const t = (-b - Math.sqrt(disc)) / a; if (t < 0 || t > len) return;
        const y = oy + dy * t; if (y < 0 || y > d.h) return;
        if (!best || t < best.t) best = { t, id };
      });
      return best;
    },
    damage(id, dmg, p, w) {
      const m = p?.m;
      S.ev.push({ k: 'mel', t: 'dummy', id, p: p ? p.i : -1, w, a: m && (w === 'katana' || w === 'kiai') ? m.atk : 0, combo: m ? m.combo : 0 });
    },
  };
}
const lessonsRules = {
  respawnDelay: 2, spawnProtect: 0, needNav: true,
  init(S) {
    S.target = LESSONS.length; S.timeLimit = 1e9; S.finish = () => finish(S);
    S.state = 'live'; S.liveAt = 0; S.les = { i: 0, n: 0, t: 0 };
    const spots = S.map.duel;
    S.players.forEach((p, i) => { arm(S, p, 'ninja'); const s = spots[Math.min(i, 1)]; S.spawnAt(p, s[0], s[3] ?? null, s[1], s[2]); p.inv = 0; });
    S.hittables.push(dummies(S));
  },
  frozen: (S) => S.state === 'over',
  // the lessons read this tick's events (at the end of the step, before the game drains them; each one once)
  post(S) {
    const L = S.les; if (S.state !== 'live') return;
    for (let k = 0; k < S.ev.length; k++) {
      const e = S.ev[k];
      if (e.k !== 'mel' || e.ls || L.i >= LESSONS.length) continue;
      e.ls = 1;
      if (e.p === 0 && LESSONS[L.i].on(S, e)) {
        L.n++;
        if (L.n >= LESSONS[L.i].need) { L.i++; L.n = 0; S.ev.push({ k: 'mel', t: 'lesson', i: L.i, ls: 1 }); if (L.i >= LESSONS.length) { finish(S); return; } }
      }
    }
  },
  tick(S, dt) {
    if (S.state !== 'live') { S.stateT += dt; return; }
    const L = S.les; L.t += dt;
    // the player never falls in the lessons; the Maestro keeps the hall
    const me = S.players[0]; if (me.alive && me.hp < 25) me.hp = 25;
    if (me.m && LESSONS[L.i]?.id === 'lancio') { me.m.ammo.shuriken = Math.max(me.m.ammo.shuriken, 3); me.m.ammo.kunai = Math.max(me.m.ammo.kunai, 1); }
  },
  spawn(S, p) { const s = S.map.duel[Math.min(p.i, 1)]; arm(S, p); S.spawnAt(p, s[0], s[3] ?? null, s[1], s[2]); p.inv = 0; },
  respawn: () => true,
  scaleDamage: (S, v, k, dmg, w) => (v.i === 0 ? dmg * 0.25 : w === 'presa' ? dmg : v.hp - dmg * 0.2 < 20 ? 0 : dmg * 0.2),
  onKill() {},
  result(S) { return { mode: S.mode, winnerTeam: S.les.i >= LESSONS.length ? 0 : -1, score: [S.les.i, LESSONS.length], lessons: S.les.i, total: LESSONS.length }; },
};
export const dojoLezioni = meleeDef({
  id: 'dojo-lezioni', name: 'Allenamento al dojo', short: 'Allenamento', desc: 'Le lezioni del Maestro: colpi, combo, lanci, doppio salto, rampino, parata, contrattacco e presa.',
  maps: ['dojo'], players: [1, 1], local: true,
  rules: lessonsRules,
  bots: {
    enemies: (S, p) => (FIGHT.has(LESSONS[S.les.i]?.id) ? S.enemies(p) : []),
    goal(S, p) {
      const s = S.map.duel[1], me = S.players[0];
      const back = LESSONS[S.les.i]?.id === 'presa';
      const look = back ? Math.atan2(-(me.x - s[0]), -(me.z - s[1])) + Math.PI : Math.atan2(-(me.x - s[0]), -(me.z - s[1]));
      return { x: s[0], y: s[3] ?? 0, z: s[1], r: 0.6, look: wrapA(look) };
    },
    think(S, p, brain, inp) {
      if (FIGHT.has(LESSONS[S.les.i]?.id)) return;
      inp.fire = false; inp.ads = false; inp.x = 0; inp.nade = false; inp.use = false; inp.reload = false;
    },
  },
  hud: {
    intro: () => ['Allenamento al dojo', 'Segui le lezioni del Maestro. Esci quando vuoi dalla pausa.'],
    top(S) { return [String(S.les.i), 'Lezioni', String(LESSONS.length), 'Totale', `${Math.min(S.les.i + 1, LESSONS.length)}/${LESSONS.length}`, 'Dojo del Pino']; },
    panel(S) {
      const L = S.les;
      return `<div class="mel-pn"><ul class="mel-list les">${LESSONS.map((l, k) => `<li class="${k < L.i ? 'ok' : k === L.i ? 'cur' : ''}">${k < L.i ? '✓' : k === L.i ? '▸' : '◦'} ${l.text}${k === L.i && l.need > 1 ? ` (${L.n}/${l.need})` : ''}</li>`).join('')}</ul></div>`;
    },
    event(S, e) {
      if (e.k === 'mel' && e.t === 'lesson') return { banner: e.i >= LESSONS.length ? ['Lezioni completate!', 'Il Maestro si inchina', 'good', 2.4] : ['Bene!', LESSONS[e.i].text, 'good', 2.2] };
      return null;
    },
  },
});

export const NINJA_MODES = { ombre, infiltrazione, dojo, 'dojo-lezioni': dojoLezioni };
export { mspawn };
