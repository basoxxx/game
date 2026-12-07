// Assalto Baso — helpers shared by the mode rule sets.
export const WARM = 3;
export function spawnTeam(S, p) {
  const list = S.ffa ? S.map.ffa : S.map.spawns[p.team & 1];
  const s = S.pickSpawn(p, list);
  S.spawnAt(p, s[0], s[3] ?? null, s[1], s[2] ?? (S.ffa ? S.rng() * 6.28 : 0));
  S.loadout(p);
}
export function overByTarget(S) {
  if (S.state !== 'live') return;
  const tgt = S.target;
  if (S.ffa) { const best = Math.max(...S.players.map((p) => p.kills)); if (best >= tgt || S.t - S.liveAt >= S.timeLimit) S.finish(); }
  else if (Math.max(...S.score) >= tgt || S.t - S.liveAt >= S.timeLimit) S.finish();
}
export function finish(S) { if (S.state === 'over') return; S.state = 'over'; S.stateT = 0; S.ev.push({ k: 'over' }); }
