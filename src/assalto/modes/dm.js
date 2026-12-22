// Assalto Baso — Deathmatch a squadre / Tutti contro tutti / Sfida del giorno: respawn after 3 s, first to the
// target (team kills or personal kills) or the time limit wins.
import { PRIMARIES } from '../meta.js';
import { WARM, spawnTeam, overByTarget, finish } from './common.js';

export const DM_RULES = {
  respawnDelay: 3, spawnProtect: 1.5,
  init(S) {
    S.target = S.o.target || (S.ffa ? 20 : 40); S.timeLimit = S.o.timeLimit || 8 * 60; S.finish = () => finish(S);
    S.state = 'warm'; S.stateT = WARM;
    for (const p of S.players) spawnTeam(S, p);
  },
  frozen(S) { return S.state === 'warm' || S.state === 'over'; },
  tick(S, dt) {
    if (S.state === 'warm') { S.stateT -= dt; if (S.stateT <= 0) { S.state = 'live'; S.liveAt = S.t; S.ev.push({ k: 'go' }); } }
    else if (S.state === 'over') S.stateT += dt;
    overByTarget(S);
  },
  spawn: spawnTeam,
  // B (or the button on the exit screen): another main weapon from the next return, at once while still protected
  canSwap: (S) => !S.daily && S.twist !== 'vespa' && S.state !== 'over',
  buy(S, p, id) {
    if (!this.canSwap(S) || !PRIMARIES.includes(id) || p.want === id) return;
    p.want = id;
    if (p.alive && !p.pilot && (S.state === 'warm' || p.inv > 0)) { const f = p.frags, s = p.smokes; S.loadout(p); p.frags = f; p.smokes = s; p.reloadT = 0; p.switchT = 0.3; }
    S.ev.push({ k: 'buy', p: p.i, item: id });
  },
  respawn: (S) => S.state === 'live' || S.state === 'warm',
  onKill(S, v, k) {
    if (S.state !== 'live') return;
    if (k && !S.ffa) S.score[k.team]++;
    if (!k && !S.ffa) S.score[1 - (v.team & 1)]++;
  },
  result(S) {
    const P = S.players;
    let winner;
    if (S.ffa) { const ord = [...P].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths); winner = ord[0].i; return { mode: S.mode, winnerP: winner, order: ord.map((p) => p.i), score: P.map((p) => p.kills) }; }
    winner = S.score[0] === S.score[1] ? -1 : S.score[0] > S.score[1] ? 0 : 1;
    return { mode: S.mode, winnerTeam: winner, score: S.score.slice() };
  },
};

const mk = (id, name, desc, rules) => ({ id, name, desc, setup: (S) => rules.init(S), rules, bots: {}, hud: {} });
export const squadre = mk('squadre', 'Deathmatch a squadre', 'Volpi contro Corvi, rientro dopo 3 secondi.', DM_RULES);
export const tutti = mk('tutti', 'Tutti contro tutti', 'Ognuno per sé.', DM_RULES);
export const sfida = mk('sfida', 'Sfida del giorno', 'Mappa, arma e regola del giorno.', { ...DM_RULES, init(S) { S.o.target = S.o.target || S.daily?.target || 15; DM_RULES.init(S); } });
