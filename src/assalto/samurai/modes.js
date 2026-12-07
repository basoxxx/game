// Assalto Baso — the SAMURAI modes (sim side, pure). They are built on the melee core: stances alto/medio/basso
// (alto beats medio, medio beats basso, basso beats alto; the matching stance blocks, and switching to it just in
// time is a perfect parry that opens the "kiai" counter), yari, yumi. Defeated fighters kneel and vanish in
// petals (melee/view.js).
//   duello         Duello d'onore: 1v1 at the Tempio della Gru, katana only, best of 3. One clean strike ends a
//                  round. Read the opponent's stance (the HUD shows it).
//   assedio        Assedio al castello: attackers (team 0) against defenders (team 1) at the Castello dell'Airone.
//                  Break the outer gate, then the inner gate (blows on the gate; arrows only scratch it), then
//                  hold the keep's hall with no defender inside until it is taken. Defenders win on time.
//   ronin          Ronin: co-op waves of bandits in the Foresta di Bambù (1-4 players plus bot allies). Ten waves;
//                  the fallen come back between waves; all down is the end.
//   samurai-ninja  Samurai contro ninja: teams, samurai stances against ninja agility (tempio or bambu).
// Horseback: not included. The mount module (src/assalto/creatures/) was not on the base branch when this was built.
import { meleeDef, teamRules, duelRules, teamTop, duelTop, duelEvent, WARM } from '../melee/modes.js';
import { arm, registerKit, meleeSnap, meleeApply, LINES, BEATS, kitOf } from '../melee/core.js';
import { finish } from '../modes/common.js';
import './maps.js';

export const TEAMS_SV = ['Samurai', 'Ninja'];
export const SIDES = ['Assalitori', 'Difensori'];
const mmss = (s) => { s = Math.max(0, Math.ceil(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const r2 = (v) => Math.round(v * 100) / 100;

// the honour duel's kit: the katana alone, in stances
registerKit({ id: 'duellante', name: 'Samurai', style: 'samurai', weapons: ['katana'], ammo: {}, guard: 'katana', stances: true, speed: 1, hp: 100, kiai: 'Kiai!' });

// ───────── HUD piece: my stance and the stance of the closest foe (stance reading)
const STN = ['Alta', 'Media', 'Bassa'];
export function stancePanel(S, me) {
  const p = S.players[me]; if (!p?.alive || !p.m || !kitOf(p).stances) return '';
  let foe = null, bd = 1e9;
  for (const q of S.players) if (q.alive && q.m && q.team !== p.team) { const d = Math.hypot(q.x - p.x, q.z - p.z); if (d < bd) { bd = d; foe = q; } }
  const mine = p.m.stance, theirs = foe && bd < 9 && kitOf(foe).stances ? foe.m.stance : -1;
  const hint = theirs < 0 ? '' : BEATS[mine] === theirs ? '<em class="ok">la tua guardia vince</em>' : BEATS[theirs] === mine ? '<em class="ko">la sua guardia vince</em>' : '<em>stessa guardia: para</em>';
  return `<div class="mel-pn mel-stance"><span>Guardia <b>${STN[mine]}</b></span>${theirs >= 0 ? `<span>${foe.name}: <b>${STN[theirs]}</b></span>${hint}` : ''}</div>`;
}

// ───────── Duello d'onore
export const HONOUR = { rounds: 3, roundT: 60, dmgMul: 5 };
export const duello = meleeDef({
  id: 'duello', name: 'Duello d’onore', short: 'Duello d’onore', desc: 'Uno contro uno al tempio, solo katana, al meglio di tre: un colpo pulito chiude il round. Leggi la guardia avversaria.',
  maps: ['tempio'], players: [2, 2],
  rules: duelRules({ rounds: HONOUR.rounds, roundT: HONOUR.roundT, hp: 100, kitFor: () => 'duellante' }),
  cfg: { dmgMul: HONOUR.dmgMul, strict: true },
  hud: {
    top: duelTop, panel: stancePanel,
    intro: () => ['Duello d’onore', 'Un colpo solo decide il round. Guardia alta batte media, media batte bassa, bassa batte alta.'],
    event(S, e, me) {
      if (e.k === 'mel' && e.t === 'rend' && e.why === 'ko') {
        const won = e.team === (S.players[me]?.team & 1);
        return { banner: [won ? 'Colpo pulito' : 'Colpito', `Round ${e.sc[0]} – ${e.sc[1]}`, won ? 'good' : 'bad', 2] };
      }
      return duelEvent(S, e, me);
    },
  },
});

// ───────── Samurai contro ninja
export const samuraiNinja = meleeDef({
  id: 'samurai-ninja', name: 'Samurai contro ninja', short: 'Samurai contro ninja', desc: 'Squadre: le guardie e l’arco dei samurai contro rampino, shuriken e fumo dei ninja.',
  maps: ['tempio', 'bambu'], players: [2, 8],
  rules: teamRules({ target: 20, time: 8 * 60, kitFor: (S, p) => (p.team & 1 ? 'ninja' : 'samurai'), teams: TEAMS_SV }),
  hud: {
    top: teamTop(TEAMS_SV), panel: stancePanel,
    intro: (S, me) => ['Samurai contro ninja', S.players[me] && S.players[me].team & 1 ? 'Sei un ninja: rampino, doppio salto e fumo contro le guardie dei samurai.' : 'Sei un samurai: cambia guardia con la rotella per battere quella del nemico.'],
  },
});

// ───────── Assedio al castello
export const SIEGE = { time: 9 * 60, bonus: 75, capT: 22, decay: 0.08, arrow: 0.2, respawn: [5, 6] };
const SIEGE_KITS = ['samurai', 'lanciere', 'arciere', 'samurai', 'arciere', 'lanciere', 'samurai', 'arciere'];
function gateHittable(S) {
  const G = S.map.siege.gates;
  return {
    ray(ox, oy, oz, dx, dy, dz, len, owner) {
      let best = null;
      G.forEach((g, id) => {
        if (S.sg.hp[id] <= 0) return;
        let t0 = 0, t1 = len;
        for (const [o, d, a, b] of [[ox, dx, g.x0, g.x1], [oy, dy, 0, g.h], [oz, dz, g.z0, g.z1]]) {
          if (Math.abs(d) < 1e-9) { if (o < a || o > b) return; continue; }
          let ta = (a - o) / d, tb = (b - o) / d; if (ta > tb) [ta, tb] = [tb, ta];
          t0 = Math.max(t0, ta); t1 = Math.min(t1, tb); if (t0 > t1) return;
        }
        if (!best || t0 < best.t) best = { t: t0, id, friend: !!owner && (owner.team & 1) === 1 };
      });
      return best;
    },
    damage(id, dmg, p, w) {
      if (!p || (p.team & 1) !== 0 || S.state !== 'live' || S.sg.hp[id] <= 0) return;
      const k = w === 'freccia' || w === 'shuriken' || w === 'kunai' ? SIEGE.arrow : 1;
      S.sg.hp[id] = Math.max(0, S.sg.hp[id] - dmg * k);
      if (S.sg.hp[id] <= 0) breakGate(S, id, p);
    },
  };
}
function breakGate(S, id, p) {
  const g = S.map.siege.gates[id];
  S.sg.hp[id] = 0; S.world.setDoor(g.id, true);
  S.sg.phase = Math.max(S.sg.phase, id + 1);
  S.timeLimit += SIEGE.bonus;
  S.ev.push({ k: 'mel', t: 'gate', id, p: p ? p.i : -1, x: (g.x0 + g.x1) / 2, y: g.h / 2, z: (g.z0 + g.z1) / 2 });
}
export const inKeep = (S, p) => { const K = S.map.siege.keep; return p.alive && Math.hypot(p.x - K.x, p.z - K.z) < K.r && Math.abs(p.y - K.y) < 1.6; };
const siegeRules = {
  respawnDelay: SIEGE.respawn[0], spawnProtect: 1.5, needNav: true,
  init(S) {
    const M = S.map.siege;
    S.sg = { phase: 0, hp: M.gates.map((g) => g.hp), cap: 0, who: 0, done: 0 };
    S.target = 0; S.timeLimit = S.o.timeLimit || SIEGE.time; S.finish = () => finish(S);
    S.state = 'warm'; S.stateT = WARM;
    for (const g of M.gates) S.world.setDoor(g.id, false);
    S.doorClosed = (id) => { const k = M.gates.findIndex((g) => g.id === id); return k >= 0 && S.sg.hp[k] > 0; };
    S.kitFor = (S2, p) => { if (!p.bot) return 'samurai'; const n = S2.players.filter((q) => q.team === p.team && q.i < p.i).length; return SIEGE_KITS[n % SIEGE_KITS.length]; };
    S.hittables.push(gateHittable(S));
    for (const p of S.players) siegeSpawn(S, p);
  },
  frozen: (S) => S.state === 'warm' || S.state === 'over',
  tick(S, dt) {
    if (S.state === 'warm') { S.stateT -= dt; if (S.stateT <= 0) { S.state = 'live'; S.liveAt = S.t; S.ev.push({ k: 'go' }); } return; }
    if (S.state !== 'live') { S.stateT += dt; return; }
    const G = S.sg;
    if (G.phase >= 2) {
      let a = 0, d = 0; for (const p of S.players) if (inKeep(S, p)) { if (p.team & 1) d++; else a++; }
      G.who = a && !d ? 1 : d && !a ? -1 : a && d ? 2 : 0;
      if (a && !d) G.cap = Math.min(1, G.cap + dt * (1 + 0.35 * (a - 1)) / SIEGE.capT);
      else if (!a) G.cap = Math.max(0, G.cap - dt * SIEGE.decay);
      if (G.cap >= 1) { G.done = 1; S.ev.push({ k: 'mel', t: 'keep' }); finish(S); return; }
    }
    if (S.t - S.liveAt >= S.timeLimit) { G.done = -1; finish(S); }
  },
  spawn: (S, p) => siegeSpawn(S, p),
  respawn: (S) => S.state === 'live' || S.state === 'warm',
  onKill(S, v, k) { if (S.state === 'live' && k && k.team !== v.team) S.score[k.team & 1]++; if (v.team & 1) v.respawnT = SIEGE.respawn[1]; },
  result(S) {
    const G = S.sg, won = G.done === 1 ? 0 : 1;
    return { mode: S.mode, winnerTeam: won, score: S.score.slice(), teamNames: SIDES, siege: { phase: G.phase, cap: r2(G.cap), gates: G.hp.map((h) => (h <= 0 ? 1 : 0)), time: Math.round(S.t - (S.liveAt || 0)) } };
  },
};
function siegeSpawn(S, p) {
  const M = S.map.siege, G = S.sg;
  const list = p.team & 1 ? (G.phase >= 2 ? M.defKeep : M.def) : G.phase >= 1 ? M.atkFwd : M.atk;
  const s = S.pickSpawn(p, list);
  arm(S, p, p.m?.kit || S.kitFor(S, p));
  S.spawnAt(p, s[0], s[3] ?? null, s[1], s[2] ?? 0);
}
function siegeGoal(S, p) {
  const M = S.map.siege, G = S.sg, K = M.keep, j = ((p.i * 37) % 7) / 7 - 0.5;
  if (!(p.team & 1)) {
    if (G.phase < 2) { const g = M.gates[G.phase]; return { x: g.front[0] + j * 3.6, y: 0, z: g.front[1], r: 0.8 }; }
    return { x: K.x + j * 3, y: K.y, z: K.z + 1, r: 1.2 };
  }
  // defenders: archers on the walls while the outer gate holds; the others behind the gate in danger; the keep last
  const arch = p.m?.kit === 'arciere';
  if (G.phase === 0 && arch) return { x: p.i % 2 ? 20 + j * 4 : 44 + j * 4, y: 4.5, z: 51, r: 1 };
  if (G.phase === 0) return { x: 32 + j * 8, y: 0, z: 46, r: 1.5 };
  if (G.phase === 1) return arch ? { x: p.i % 2 ? 18 + j * 3 : 46 + j * 3, y: 4, z: 25, r: 1 } : { x: 32 + j * 8, y: 0, z: 29, r: 1.5 };
  return { x: K.x + j * 4, y: K.y, z: K.z, r: 1.5 };
}
export const assedio = meleeDef({
  id: 'assedio', name: 'Assedio al castello', short: 'Assedio al castello', desc: 'Assalitori contro difensori: sfonda la porta esterna e quella interna, poi conquista la sala del mastio. I difensori vincono se resistono.',
  maps: ['castello'], players: [2, 10],
  rules: siegeRules,
  bots: {
    goal: siegeGoal,
    think(S, p, brain, inp) {
      // attackers at a closed gate with no foe in front: strike the gate
      if (p.team & 1 || brain.tgt || S.sg.phase >= 2) return;
      const g = S.map.siege.gates[S.sg.phase], cx = (g.x0 + g.x1) / 2, cz = (g.z0 + g.z1) / 2;
      if (Math.hypot(cx - p.x, cz - p.z) > 2.6) return;
      inp.yaw = Math.atan2(-(cx - p.x), -(cz - p.z)); inp.pitch = 0;
      inp.mz = Math.hypot(cx - p.x, cz - p.z) > 1.7 ? 1 : 0; inp.mx = 0;
      inp.fire = (S.tick + p.i) % 26 < 3;
    },
  },
  markers(S) {
    const M = S.map.siege, G = S.sg, out = []; if (!G) return out;
    M.gates.forEach((g, id) => { if (G.hp[id] > 0) out.push({ kind: 'zone', x: (g.x0 + g.x1) / 2, y: 0, z: g.front[1], r: 2.2, p: G.hp[id] / g.hp, c: id === G.phase ? '#ff6a4a' : '#887766' }); });
    out.push({ kind: 'zone', x: M.keep.x, y: M.keep.y, z: M.keep.z, r: M.keep.r, p: Math.max(0.02, G.cap), c: G.phase >= 2 ? '#ffd25a' : '#777060' });
    return out;
  },
  hud: {
    top(S) {
      const G = S.sg, M = S.map.siege, t = S.state === 'warm' ? mmss(S.stateT) : mmss(S.timeLimit - (S.t - (S.liveAt || 0)));
      const obj = G.phase < 2 ? `${M.gates[G.phase].name}: ${Math.ceil(G.hp[G.phase] / M.gates[G.phase].hp * 100)}%` : G.who === 2 ? 'Mastio conteso!' : 'Conquista il mastio';
      return [`${G.phase}/2`, 'Porte', `${Math.round(G.cap * 100)}%`, 'Mastio', t, obj];
    },
    panel: stancePanel,
    intro: (S, me) => (S.players[me]?.team & 1 ? ['Assedio al castello', 'Difendi: tieni le porte e la sala del mastio fino allo scadere del tempo.'] : ['Assedio al castello', 'Colpisci la porta per sfondarla (le frecce la scalfiscono appena), poi conquista la sala del mastio.']),
    event(S, e, me) {
      if (e.k === 'mel' && e.t === 'gate') { const atk = !(S.players[me]?.team & 1); return { banner: [`${S.map.siege.gates[e.id].name} sfondata!`, e.id === 0 ? 'Avanti fino alla porta interna' : 'Tutti alla sala del mastio', atk ? 'good' : 'bad', 2.2] }; }
      if (e.k === 'mel' && e.t === 'keep') return { banner: ['Il mastio è caduto', '', !(S.players[me]?.team & 1) ? 'good' : 'bad', 2.5] };
      return null;
    },
  },
  net: {
    snap(S) { const G = S.sg; return { m: meleeSnap(S), g: [G.phase, G.hp.map(Math.round), r2(G.cap), G.who, G.done, S.timeLimit] }; },
    apply(S, d) {
      meleeApply(S, d.m); const G = S.sg; if (!G || !d.g) return;
      [G.phase, G.hp, G.cap, G.who, G.done, S.timeLimit] = d.g;
      S.map.siege.gates.forEach((g, id) => S.world.setDoor(g.id, G.hp[id] <= 0));
    },
  },
});

// ───────── Ronin: waves of bandits
export const RONIN = { waves: 10, gap: 7, first: 4, spawnCd: 1.1, boss: [5, 10] };
export const waveSize = (w) => 2 + 2 * w;
// how many bandits fight at once: a few more with each wave and each hero
export const waveCap = (w, heroes) => 1 + Math.ceil(w / 2) + heroes;
const isBandit = (p) => (p.team & 1) === 1;
function banditKit(w, k) { if (w >= 2 && k % 4 === 3) return 'arciere'; if (w >= 3 && k % 3 === 1) return 'lanciere'; return 'ronin'; }
const roninRules = {
  respawnDelay: 1e9, spawnProtect: 1, needNav: true,
  init(S) {
    const M = S.map.ronin;
    S.rn = { wave: 0, brk: RONIN.first, queue: 0, n: 0, cd: 0, kills: 0, left: 0, won: 0, boss: -1 };
    S.target = RONIN.waves; S.timeLimit = 1e9; S.finish = () => finish(S);
    S.state = 'live'; S.liveAt = 0;
    S.kitFor = (S2, p) => (isBandit(p) ? 'ronin' : 'samurai');
    for (const p of S.players) {
      if (isBandit(p)) { arm(S, p, 'ronin'); p.alive = false; p.hp = 0; p.respawnT = 0; p.x = M.gates[p.i % M.gates.length][0]; p.z = M.gates[p.i % M.gates.length][1]; p.y = 0; }
      else { arm(S, p, 'samurai'); const s = M.start[p.i % M.start.length]; S.spawnAt(p, s[0], null, s[1], s[2] ?? 0); }
    }
  },
  frozen: (S) => S.state === 'over',
  tick(S, dt) {
    if (S.state !== 'live') { S.stateT += dt; return; }
    const R = S.rn, M = S.map.ronin;
    const heroes = S.players.filter((p) => !isBandit(p));
    if (!heroes.some((p) => p.alive)) { finish(S); return; }
    if (R.brk > 0) {
      R.brk -= dt;
      if (R.brk <= 0) {
        R.wave++; R.queue = waveSize(R.wave); R.n = 0; R.cd = 0; R.left = R.queue; R.boss = RONIN.boss.includes(R.wave) ? 0 : -1;
        // the fallen come back for the new wave, everyone healed
        for (const p of heroes) { if (!p.alive) { const s = M.start[p.i % M.start.length]; arm(S, p, 'samurai'); S.spawnAt(p, s[0], null, s[1], s[2] ?? 0); } else p.hp = p.maxHp; }
        S.ev.push({ k: 'mel', t: 'wave', n: R.wave, size: R.queue, boss: R.boss >= 0 ? 1 : 0 });
        S.ev.push({ k: 'mel', t: 'round', n: R.wave });
      }
      return;
    }
    // bandits come out of the gates far from the heroes, one at a time
    R.cd -= dt;
    const inField = S.players.filter((q) => isBandit(q) && q.alive).length;
    if (R.queue > 0 && R.cd <= 0 && inField < waveCap(R.wave, heroes.length)) {
      const p = S.players.find((q) => isBandit(q) && !q.alive);
      if (p) {
        const kit = R.boss === 0 ? 'ronin' : banditKit(R.wave, R.n);
        let best = M.gates[0], bd = -1;
        for (let k = 0; k < M.gates.length; k++) { const g = M.gates[(k + R.n) % M.gates.length]; let d = 1e9; for (const h of heroes) if (h.alive) d = Math.min(d, Math.hypot(h.x - g[0], h.z - g[1])); if (d > 14) { best = g; bd = d; break; } if (d > bd) { bd = d; best = g; } }
        arm(S, p, kit);
        p.boss = R.boss === 0 ? 1 : 0; R.boss = R.boss === 0 ? 1 : R.boss;
        p.maxHp = Math.round(p.maxHp * (1 + 0.06 * (R.wave - 1)) * (p.boss ? 3 : 1));
        S.spawnAt(p, best[0], null, best[1], Math.atan2(best[0] - 30, best[1] - 28));
        R.queue--; R.n++; R.cd = RONIN.spawnCd;
        if (p.boss) S.ev.push({ k: 'mel', t: 'boss', p: p.i });
      }
    }
    if (R.left <= 0 && R.queue <= 0) {
      S.ev.push({ k: 'mel', t: 'wend', n: R.wave });
      if (R.wave >= RONIN.waves) { R.won = 1; finish(S); return; }
      R.brk = RONIN.gap;
    }
  },
  spawn: () => {}, respawn: () => false,
  onKill(S, v, k) {
    if (!isBandit(v)) return;
    const R = S.rn; R.left = Math.max(0, R.left - 1); R.kills++;
    v.respawnT = 0;
    if (k && !isBandit(k)) { k.pts = (k.pts || 0) + (v.boss ? 500 : 100); if (k.alive) k.hp = Math.min(k.maxHp, k.hp + 12); }   // a breath back with each bandit down
    v.boss = 0;
  },
  result(S) {
    const R = S.rn, done = R.won ? R.wave : Math.max(0, R.wave - 1);
    return { mode: S.mode, winnerTeam: R.won ? 0 : 1, score: [done, R.kills], coop: true, ronin: { won: !!R.won, wave: R.wave, waves: RONIN.waves, cleared: done, kills: R.kills } };
  },
};
export const ronin = meleeDef({
  id: 'ronin', name: 'Ronin', short: 'Ronin', desc: 'Co-op da 1 a 4 nella foresta di bambù: dieci ondate di banditi, con capibanda alla quinta e alla decima. Chi cade torna all’ondata dopo.',
  maps: ['bambu'], players: [1, 4], coop: true,
  rules: roninRules,
  bots: {
    goal(S, p) {
      const hs = S.players.filter((q) => !isBandit(q) && q.alive), bs = S.players.filter((q) => isBandit(q) && q.alive);
      const pool = isBandit(p) ? hs : bs;
      let best = null, bd = 1e9; for (const q of pool) { const d = Math.hypot(q.x - p.x, q.z - p.z); if (d < bd) { bd = d; best = q; } }
      if (best) return { x: best.x, y: best.y, z: best.z, r: 1.4 };
      const s = S.map.ronin.start[p.i % S.map.ronin.start.length]; return { x: s[0], y: 0, z: s[1], r: 1.5 };
    },
  },
  hud: {
    top(S) {
      const R = S.rn, alive = S.players.filter((q) => isBandit(q) && q.alive).length;
      return [String(R.wave), 'Ondata', String(R.kills), 'Banditi', R.brk > 0 ? mmss(R.brk) : String(R.left), R.brk > 0 ? (R.wave ? 'Pausa' : 'Arrivano…') : `Rimasti (${alive} in campo)`];
    },
    panel: stancePanel,
    intro: () => ['Ronin', 'Dieci ondate di banditi escono dal bambù. Resta vicino ai compagni: chi cade torna all’ondata dopo.'],
    event(S, e, me) {
      if (e.k !== 'mel') return null;
      if (e.t === 'wave') return { banner: [`Ondata ${e.n}`, e.boss ? 'Arriva il capobanda!' : `${e.size} banditi`, e.boss ? 'bad' : '', 2] };
      if (e.t === 'wend') return { banner: [`Ondata ${e.n} respinta`, e.n >= RONIN.waves ? 'La foresta è salva' : 'Riprendi fiato', 'good', 2] };
      return null;
    },
  },
  net: {
    snap(S) { const R = S.rn; return { m: meleeSnap(S), r: [R.wave, r2(R.brk), R.queue, R.left, R.kills, R.won, S.players.map((p) => p.boss | 0)] }; },
    apply(S, d) { meleeApply(S, d.m); const R = S.rn; if (!R || !d.r) return; let b; [R.wave, R.brk, R.queue, R.left, R.kills, R.won, b] = d.r; b.forEach((v, i) => { if (S.players[i]) S.players[i].boss = v; }); },
  },
});

export const SAMURAI_MODES = { duello, assedio, ronin, 'samurai-ninja': samuraiNinja };
export { LINES };
