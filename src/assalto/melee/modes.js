// Assalto Baso — building blocks for melee modes (sim side + HUD text, no three.js):
//   meleeDef(d)       a full mode definition from { id, name, desc, rules, cfg, hud?, bots?, net?, markers? }:
//                     melee hooks composed in (withMelee), the melee bots, camera, view plugin, net and kill names
//   mspawn(S, p)      spawn with the player's kit (S.kitFor(S, p) picks it the first time)
//   teamRules(o)      team deathmatch: { target, time, respawn, kitFor, points(S, v, k, w) }
//   duelRules(o)      1v1 rounds, best of o.rounds: { rounds, roundT, hp, dmgMul, kitFor }
//   meleeHud(...)     shared HUD pieces: takedown prompt, the team score bar with the mode's team names
// Markers (def.markers(S, me) -> [{ x, y, z, kind: 'scroll' | 'zone' | 'gong' | 'exit' | 'flag', r?, c?, p? }]) are
// drawn by melee/view.js.
import { finish, overByTarget } from '../modes/common.js';
import { withMelee, meleeInit, arm, meleeNet, meleeName, takedownTarget, KITS } from './core.js';
import { meleeThink } from './bot.js';
import { meleeCamera } from './camera.js';

export const WARM = 3;
const mmss = (s) => { s = Math.max(0, Math.ceil(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

export function meleeDef(d) {
  const rules = withMelee(d.rules, d.cfg || {});
  const think = d.bots?.think;
  return {
    melee: true, figures: false, camera: meleeCamera, music: d.music || 'orda', local: false,
    view: () => import('./view.js'),
    ...d,
    rules,
    setup: (S) => { meleeInit(S, d.cfg || {}); rules.init(S); },
    bots: { ...(d.bots || {}), think: think ? (S, p, brain, inp) => { meleeThink(S, p, brain, inp); think(S, p, brain, inp); } : meleeThink },
    net: d.net || meleeNet,
    hud: { wname: meleeName, prompt: meleePrompt, ...(d.hud || {}) },
  };
}

export function mspawn(S, p, list) {
  list ||= S.ffa ? S.map.ffa : S.map.spawns[p.team & 1];
  const s = S.pickSpawn(p, list);
  arm(S, p, p.m?.kit || S.kitFor?.(S, p) || 'ninja');
  S.spawnAt(p, s[0], s[3] ?? null, s[1], s[2] ?? 0);
}

export function teamRules(o = {}) {
  return {
    respawnDelay: o.respawn ?? 4, spawnProtect: 1.5, needNav: true,
    init(S) {
      S.target = S.o.target || o.target || 20; S.timeLimit = S.o.timeLimit || o.time || 7 * 60; S.finish = () => finish(S);
      S.state = 'warm'; S.stateT = WARM; S.kitFor = o.kitFor;
      for (const p of S.players) mspawn(S, p);
      o.init?.(S);
    },
    frozen: (S) => S.state === 'warm' || S.state === 'over',
    tick(S, dt) {
      if (S.state === 'warm') { S.stateT -= dt; if (S.stateT <= 0) { S.state = 'live'; S.liveAt = S.t; S.ev.push({ k: 'go' }); } }
      else if (S.state === 'over') S.stateT += dt;
      o.tick?.(S, dt);
      overByTarget(S);
    },
    spawn: (S, p) => mspawn(S, p),
    respawn: (S) => S.state === 'live' || S.state === 'warm',
    onKill(S, v, k, w) {
      if (S.state !== 'live') return;
      const pts = o.points ? o.points(S, v, k, w) : 1;
      if (S.ffa) { if (k && pts > 1) k.kills += pts - 1; return; }
      if (k) S.score[k.team & 1] += pts; else S.score[1 - (v.team & 1)]++;
    },
    result(S) {
      const P = S.players;
      if (S.ffa) { const ord = [...P].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths); return { mode: S.mode, winnerP: ord[0].i, order: ord.map((p) => p.i), score: P.map((p) => p.kills) }; }
      return { mode: S.mode, winnerTeam: S.score[0] === S.score[1] ? -1 : S.score[0] > S.score[1] ? 0 : 1, score: S.score.slice(), teamNames: o.teams || null };
    },
  };
}

// one against one, rounds: best of o.rounds (the first to ceil(rounds / 2) wins). A round ends when one falls
// (or at the time limit: the healthier one takes it). Both come back to the duel marks between rounds.
export function duelRules(o = {}) {
  const need = Math.ceil((o.rounds || 3) / 2);
  const place = (S) => {
    const spots = S.map.duel || [S.map.spawns[0][0], S.map.spawns[1][0]];
    S.players.forEach((p, i) => { const s = spots[Math.min(i, spots.length - 1)]; arm(S, p, p.m?.kit || S.kitFor?.(S, p) || 'ninja'); if (o.hp) { p.maxHp = o.hp; } S.spawnAt(p, s[0] + (i > 1 ? (i - 1) * 1.5 : 0), s[3] ?? null, s[1], s[2] ?? 0); p.inv = 0; });
  };
  return {
    respawnDelay: 1e9, spawnProtect: 0, needNav: true,
    init(S) {
      S.target = need; S.round = 0; S.roundT = o.roundT || 90; S.timeLimit = 1e9; S.finish = () => finish(S); S.kitFor = o.kitFor;
      S.state = 'warm'; S.stateT = 2.5; S.duel = { last: -1, why: '' };
      place(S);
    },
    frozen: (S) => S.state !== 'live',
    tick(S, dt) {
      if (S.state === 'warm') {
        S.stateT -= dt;
        if (S.stateT <= 0) { S.state = 'live'; S.round++; S.roundT = o.roundT || 90; S.liveAt = S.t; S.ev.push({ k: 'mel', t: 'round', n: S.round }); if (S.round === 1) S.ev.push({ k: 'go' }); }
      } else if (S.state === 'live') {
        S.roundT -= dt;
        if (S.roundT <= 0) {
          const [a, b] = S.players, ka = a.alive ? a.hp / a.maxHp : 0, kb = b.alive ? b.hp / b.maxHp : 0;
          endRound(S, Math.abs(ka - kb) < 0.01 ? -1 : ka > kb ? a.team & 1 : b.team & 1, 'tempo');
        }
      } else if (S.state === 'post') {
        S.stateT -= dt;
        if (S.stateT <= 0) {
          if (Math.max(...S.score) >= need) { finish(S); return; }
          place(S); S.state = 'warm'; S.stateT = 1.6;
        }
      } else if (S.state === 'over') S.stateT += dt;
    },
    spawn: () => {}, respawn: () => false,
    onKill(S, v, k) { if (S.state === 'live') endRound(S, k ? k.team & 1 : 1 - (v.team & 1), 'ko', k?.i ?? -1, v.i); },
    result(S) { return { mode: S.mode, winnerTeam: S.score[0] === S.score[1] ? -1 : S.score[0] > S.score[1] ? 0 : 1, score: S.score.slice(), rounds: S.round, duel: true, teamNames: o.teams || null }; },
  };
}
export function endRound(S, team, why, k = -1, v = -1) {
  if (team >= 0) S.score[team]++;
  S.duel.last = team; S.duel.why = why;
  S.state = 'post'; S.stateT = 2.6;
  S.ev.push({ k: 'mel', t: 'rend', team, why, p: k, v, sc: S.score.slice() });
}

// ───────── HUD helpers
export function meleePrompt(S, p) {
  if (!p.alive || !p.m) return null;
  const q = takedownTarget(S, p);
  if (q) return { text: `E: presa alle spalle su ${q.name}`, touch: 'Presa' };
  return null;
}
export function teamTop(names, sub) {
  return (S, p) => {
    const t = S.state === 'warm' ? mmss(S.stateT) : mmss((S.timeLimit || 0) - (S.t - (S.liveAt || 0)));
    return [String(S.score[0]), names[0], t, sub ? sub(S, p) : `Primi a ${S.target}`, String(S.score[1]), names[1]];
  };
}
export function duelTop(S) {
  const [a, b] = S.players;
  const t = S.state === 'live' ? mmss(S.roundT) : '—';
  return [String(S.score[0]), a?.name || '', t, `Round ${Math.max(1, S.round)} · al meglio di ${S.target * 2 - 1}`, String(S.score[1]), b?.name || ''];
}
export function duelEvent(S, e, me) {
  if (e.k === 'mel' && e.t === 'round') return { banner: [`Round ${e.n}`, e.n === 1 ? 'Leggi la guardia dell’avversario' : `${S.score[0]} – ${S.score[1]}`, 'big', 1.6] };
  if (e.k === 'mel' && e.t === 'rend') {
    const meT = S.players[me]?.team & 1;
    if (e.team < 0) return { banner: ['Pareggio', 'Nessun punto', 'warn', 2.2] };
    const won = e.team === meT;
    return { banner: [won ? 'Round vinto' : 'Round perso', e.why === 'tempo' ? 'Tempo scaduto: vince chi ha più energia' : `${e.sc[0]} – ${e.sc[1]}`, won ? 'good' : 'bad', 2.2] };
  }
  if (e.k === 'go') return { banner: null };
  return null;
}
export { KITS };
