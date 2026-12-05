// Raffica balance report (no browser): runs campaign missions with the autopilot and prints win rate,
// time, damage taken by source, level and kills, so difficulty changes can be measured, not guessed.
//   node tools/raffica-balance.mjs [missionIds=all] [seeds=5] [weapon=chiodi] [players=1] [diff=normale]
//   node tools/raffica-balance.mjs 6,12,18 10 spargi 2
import { RafficaSim, DT } from '../src/raffica/sim.js';
import { autopilot } from '../src/raffica/ai.js';
import { MISSIONS } from '../src/raffica/meta.js';

const ids = process.argv[2] && process.argv[2] !== 'all' ? process.argv[2].split(',').map(Number) : MISSIONS.map((m) => m.id);
const seeds = +(process.argv[3] || 5), weapon = process.argv[4] || 'chiodi', np = +(process.argv[5] || 1), diff = process.argv[6] || 'normale';
const SRC = ['contatto', 'colpi', 'esplosioni', 'pozzi', 'trappole', 'raggi', 'boss'];
let total = 0, won = 0;
for (const id of ids) {
  const M = MISSIONS.find((m) => m.id === id); if (!M) continue;
  let wins = 0; const rows = [];
  for (let s = 1; s <= seeds; s++) {
    const S = new RafficaSim({ seed: s * 101 + id, mission: id, mode: 'campagna', diff, players: Array.from({ length: np }, () => ({ weapon, bot: true })) });
    const inp = S.players.map(() => ({})), src = {}, t0 = Date.now();
    while (S.state !== 'won' && S.state !== 'lost' && S.t < 900) {
      S.players.forEach((p, i) => autopilot(S, i, inp[i]));
      S.step(DT, inp);
      for (const e of S.ev) if (e.k === 'hurt') src[SRC[e.src] || e.src] = (src[SRC[e.src] || e.src] || 0) + Math.round(e.dmg);
      S.ev.length = 0;
    }
    if (S.state === 'won') wins++;
    rows.push(`${S.state === 'won' ? 'V' : 'x'} ondate ${S.cleared}/${S.waveTotal} ${Math.round(S.t)}s danni ${Math.round(S.players[0].hurtTotal)} Lv${S.level + 1} ${S.kills}k${S.boss ? ` boss ${Math.round(S.boss.hp)}hp f${S.boss.phase + 1}` : ''} (${Date.now() - t0}ms) ${JSON.stringify(src)}`);
  }
  total += seeds; won += wins;
  console.log(`M${String(id).padStart(2)} ${M.arena.padEnd(10)} ${wins}/${seeds}  ${M.name}`);
  if (process.env.V) for (const r of rows) console.log('     ' + r);
}
console.log(`totale ${won}/${total} (${Math.round((won / total) * 100)}%)`);
