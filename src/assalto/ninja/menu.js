// Assalto Baso — the Ninja pack in the menu (light: no sim code). Modes: Ombre (clans at night), Infiltrazione
// (co-op mission against guards), Duello al dojo (1v1, best of 3), Allenamento al dojo (the lessons).
import { registerPack, pkGet } from '../modes/menu.js';

export const GUARDS = { recluta: 7, veterano: 9, elite: 11 };
export const NINJA_NAMES = ['Kaze', 'Tsuki', 'Hana', 'Ren', 'Sora', 'Yuki', 'Kumo', 'Hoshi', 'Aki', 'Mori', 'Nami', 'Hikari'];
export const CLAN_NAMES = ['Clan della Luna', 'Clan del Vento'];
const MODES = {
  ombre: { name: 'Ombre', short: 'Ombre (ninja)', map: 'villaggio', mapName: 'Villaggio dei Tetti', players: [2, 8], net: true },
  infiltrazione: { name: 'Infiltrazione', short: 'Infiltrazione (ninja)', map: 'villaggio', mapName: 'Villaggio dei Tetti', players: [1, 4], net: true },
  dojo: { name: 'Duello al dojo', short: 'Duello al dojo', map: 'dojo', mapName: 'Dojo del Pino', players: [2, 2], net: true },
  'dojo-lezioni': { name: 'Allenamento al dojo', short: 'Allenamento al dojo', map: 'dojo', mapName: 'Dojo del Pino', players: [1, 1], net: false },
};
const DESC = {
  ombre: ['moon', 'Villaggio dei Tetti, di notte', 'Due clan nell’ombra', 'Le lanterne illuminano le strade, il resto è buio. Chi si accuccia e resta nell’ombra non si vede né si sente: i bot combattono solo chi notano. Una presa alle spalle (E) vale 2 punti. Rampino, corsa sui muri e doppio salto per i tetti.'],
  infiltrazione: ['eye', 'Villaggio dei Tetti, di notte', 'Ruba i quattro rotoli', 'Le guardie fanno la ronda con le lanterne: il cono davanti a loro è quello che vedono. Se una ti scopre ha un attimo per suonare il gong: mettila fuori gioco prima. Con l’allarme tutte ti cercano. Prendi i rotoli e torna al cancello. Vite in comune.'],
  dojo: ['users', 'Dojo del Pino', 'Al meglio di tre', 'Uno contro uno sul tatami. La parata perfetta (guardia alzata proprio prima del colpo) stordisce l’avversario e apre il contrattacco, che non si può parare.'],
  'dojo-lezioni': ['book', 'Dojo del Pino', 'Le lezioni del Maestro', 'Colpi leggeri e combo, colpo pesante, lanci sui manichini, doppio salto, rampino, schivata, parata perfetta, contrattacco e presa alle spalle.'],
};
const KEYS = '<ul class="as-keys"><li><b>Clic</b> colpo leggero · <b>F</b> pesante · <b>tasto destro</b> guardia (A/D: lato)</li><li><b>X</b> schivata · <b>Z</b> aggancio · <b>G</b> lancio rapido · <b>1-4</b> armi</li><li><b>R</b> rampino · <b>Spazio ×2</b> doppio salto · corri lungo un muro · <b>E</b> presa · <b>T</b> visuale</li></ul>';

function panel(p, H) {
  const m = pkGet(p, 'ninja.mode', 'ombre'), [ic, where, head, txt] = DESC[m] || DESC.ombre;
  let opts = '';
  if (m === 'ombre') {
    opts = H.pkSeg('Giocatori', 'ninja.size', [[4, '2 contro 2'], [6, '3 contro 3'], [8, '4 contro 4']], pkGet(p, 'ninja.size', 6))
      + H.pkSeg('Punti per vincere', 'ninja.target', [[10, '10'], [15, '15'], [25, '25']], pkGet(p, 'ninja.target', 15))
      + H.diffSeg(p) + H.pkSeg('Il tuo clan', 'ninja.team', [[0, CLAN_NAMES[0]], [1, CLAN_NAMES[1]]], pkGet(p, 'ninja.team', 0));
  } else if (m === 'infiltrazione') {
    opts = H.pkSeg('Compagni bot', 'ninja.allies', [[0, 'Da solo'], [1, '1'], [2, '2'], [3, '3']], pkGet(p, 'ninja.allies', 0))
      + H.seg('Guardie', 'as-diff', [['recluta', `Distratte (${GUARDS.recluta})`], ['veterano', `Attente (${GUARDS.veterano})`], ['elite', `Implacabili (${GUARDS.elite})`]], p.diff);
  } else if (m === 'dojo') opts = H.diffSeg(p);
  const best = p.ninja || {};
  const meta = m === 'infiltrazione' ? `<div class="as-meta"><span>Migliore <b>${best.stars ? '★'.repeat(best.stars) : '—'}</b></span><span>Missioni <b>${best.missions || 0}</b></span></div>` : m === 'dojo-lezioni' ? `<div class="as-meta"><span>Lezioni <b>${best.lessons || 0}/10</b></span></div>` : m === 'dojo' ? `<div class="as-meta"><span>Duelli vinti <b>${best.duels || 0}</b></span></div>` : '';
  return `<section class="as-panel"><div class="as-pl">${H.pkSeg('Modalità ninja', 'ninja.mode', Object.entries(MODES).map(([id, x]) => [id, x.name]), m)}${opts}</div>
    <div class="as-pr"><div class="as-detail"><div class="as-k">${H.icon(ic)} ${H.esc(where)}</div><h2>${H.esc(head)}</h2><p>${H.esc(txt)}</p>${meta}${KEYS}</div>
    <div class="as-go"><button class="btn primary big" data-a="as-play">${H.icon('play')} Via!</button></div></div></section>`;
}
function run(p, H) {
  const m = pkGet(p, 'ninja.mode', 'ombre'), M = MODES[m] || MODES.ombre, touch = H.wantsTouch();
  const me = { name: 'Tu', skin: p.skin };
  const base = { mode: m, map: M.map, mapName: M.mapName, diff: p.diff, touch };
  if (m === 'ombre') {
    const n = [4, 6, 8].includes(+pkGet(p, 'ninja.size', 6)) ? +pkGet(p, 'ninja.size', 6) : 6, my = pkGet(p, 'ninja.team', 0) | 0;
    const players = [{ ...me, team: my }];
    for (let i = 1; i < n; i++) players.push({ bot: true, team: i % 2 ? 1 - my : my, name: NINJA_NAMES[i % NINJA_NAMES.length] });
    return { ...base, target: [10, 15, 25].includes(+pkGet(p, 'ninja.target', 15)) ? +pkGet(p, 'ninja.target', 15) : 15, players };
  }
  if (m === 'infiltrazione') {
    const a = Math.max(0, Math.min(3, pkGet(p, 'ninja.allies', 0) | 0));
    const players = [{ ...me, team: 0 }, ...Array.from({ length: a }, (_, i) => ({ bot: true, team: 0, name: NINJA_NAMES[i] }))];
    for (let k = 0; k < (GUARDS[p.diff] || 9); k++) players.push({ bot: true, team: 1, name: `Guardia ${k + 1}` });
    return { ...base, players };
  }
  if (m === 'dojo') return { ...base, players: [{ ...me, team: 0 }, { bot: true, team: 1, name: 'Kaito' }] };
  return { ...base, diff: 'recluta', players: [{ ...me, team: 0 }, { bot: true, team: 1, name: 'Maestro' }] };
}
function net(mode, order, names, p) {
  const o = order.slice(), n = names.slice(), teams = [];
  if (mode === 'infiltrazione') {
    o.length = Math.min(o.length, 4); n.length = o.length;
    for (let i = 0; i < o.length; i++) teams.push(0);
    for (let k = 0; k < (GUARDS[p.diff] || 9); k++) { o.push(-1); n.push(`Guardia ${k + 1}`); teams.push(1); }
  } else if (mode === 'dojo') {
    o.length = Math.min(o.length, 2); n.length = o.length;
    while (o.length < 2) { o.push(-1); n.push('Kaito'); }
    teams.push(0, 1);
  } else {
    const total = p.online.bots ? 8 : Math.max(2, o.length);
    let k = 0; while (o.length < total) { o.push(-1); n.push(NINJA_NAMES[k++ % NINJA_NAMES.length]); }
    for (let i = 0; i < o.length; i++) teams.push(i % 2);
  }
  return { game: 'assalto', mode, map: MODES[mode].map, diff: p.diff, order: o, names: n, teams, target: mode === 'ombre' ? 15 : undefined, seed: (Date.now() & 0xffffff) + 7 };
}
function results(r) {
  if (r.mode === 'infiltrazione' && r.mission) {
    const M = r.mission;
    return { title: M.ok ? 'Missione compiuta' : 'Missione fallita', sub: `${M.got}/${M.n} rotoli · ${M.alarms ? `${M.alarms} allarmi` : 'nessun allarme'} · ${M.kos} guardie fuori gioco${M.ok ? ` · ${'★'.repeat(M.stars)}` : ''}` };
  }
  if (r.mode === 'dojo-lezioni') return { title: `${r.lessons}/${r.total} lezioni`, sub: r.lessons >= r.total ? 'Il Maestro si inchina: allenamento completato' : 'Puoi riprendere quando vuoi' };
  if (r.mode === 'dojo') return { title: r.winnerTeam < 0 ? 'Pareggio' : r.won ? 'Vittoria!' : 'Sconfitta', sub: `Round ${r.score[0]} – ${r.score[1]}` };
  if (r.mode === 'ombre') return { title: r.winnerTeam < 0 ? 'Pareggio' : r.won ? 'Vittoria!' : 'Sconfitta', sub: `${CLAN_NAMES[0]} ${r.score[0]} – ${r.score[1]} ${CLAN_NAMES[1]}` };
  return null;
}
function record(st, r, ach) {
  const N = st.ninja = { stars: 0, missions: 0, lessons: 0, duels: 0, ...(st.ninja || {}) };
  if (r.mode === 'infiltrazione' && r.mission?.ok) { N.missions++; N.stars = Math.max(N.stars, r.mission.stars); ach('nj-mission', 'Rotoli rubati'); if (!r.mission.alarms) ach('nj-ghost', 'Fantasma'); }
  if (r.mode === 'dojo-lezioni') { N.lessons = Math.max(N.lessons, r.lessons || 0); if (r.lessons >= r.total) ach('nj-dojo', 'Allievo del Maestro'); }
  if (r.mode === 'dojo' && r.won) { N.duels++; ach('nj-duel', 'Lama del dojo'); }
}
registerPack({
  id: 'ninja', icon: 'moon', name: 'Ninja', sub: 'Katana, shuriken e rampino: ombre, infiltrazioni e duelli al dojo.',
  info: (p) => { const N = p.ninja || {}; return N.stars ? `Infiltrazione ${'★'.repeat(N.stars)}` : N.lessons ? `${N.lessons}/10 lezioni` : 'Nuovo'; },
  modes: MODES, panel, run, net, results, record,
  achievements: [
    { id: 'nj-mission', name: 'Rotoli rubati', desc: 'Completa una missione di Infiltrazione' },
    { id: 'nj-ghost', name: 'Fantasma', desc: 'Completa un’Infiltrazione senza far suonare il gong' },
    { id: 'nj-dojo', name: 'Allievo del Maestro', desc: 'Completa tutte le lezioni al dojo' },
    { id: 'nj-duel', name: 'Lama del dojo', desc: 'Vinci un duello al dojo' },
  ],
  // entries for the Baso Hub card (src/hub/games/assalto.js)
  hub: [
    { id: 'ninja', icon: 'moon', name: 'Ninja', desc: 'Ombre tra i tetti, Infiltrazione in co-op, duelli e lezioni al dojo.', mode: 'ombre' },
    { id: 'infiltrazione', icon: 'eye', name: 'Infiltrazione ninja', desc: 'Ruba i rotoli dal villaggio sorvegliato, da solo o in co-op.', mode: 'infiltrazione' },
  ],
});
