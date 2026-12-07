// Assalto Baso — the Samurai pack in the menu (light: no sim code). Modes: Duello d'onore (1v1, best of 3, one
// strike), Assedio al castello (attack or defend), Ronin (co-op waves), Samurai contro ninja (teams).
import { registerPack, pkGet } from '../modes/menu.js';

export const SAMURAI_NAMES = ['Hayato', 'Kenji', 'Masa', 'Shin', 'Takeo', 'Isamu', 'Jiro', 'Haru', 'Daichi', 'Riku', 'Sato', 'Goro'];
export const BANDIT_POOL = 8;
const SIDES = ['Assalitori', 'Difensori'];
const MODES = {
  duello: { name: 'Duello d’onore', short: 'Duello d’onore (samurai)', map: 'tempio', mapName: 'Tempio della Gru', players: [2, 2], net: true },
  assedio: { name: 'Assedio al castello', short: 'Assedio al castello', map: 'castello', mapName: 'Castello dell’Airone', players: [2, 10], net: true },
  ronin: { name: 'Ronin', short: 'Ronin (co-op)', map: 'bambu', mapName: 'Foresta di Bambù', players: [1, 4], net: true },
  'samurai-ninja': { name: 'Samurai contro ninja', short: 'Samurai contro ninja', map: 'tempio', mapName: 'Tempio della Gru', players: [2, 8], net: true },
};
const MAPS_SV = [['tempio', 'Tempio della Gru'], ['bambu', 'Foresta di Bambù']];
const DESC = {
  duello: ['users', 'Tempio della Gru', 'Un colpo, un round', 'Solo katana, al meglio di tre. Un colpo pulito chiude il round. Guardia alta batte media, media batte bassa, bassa batte alta: cambia guardia con la rotella. Se passi alla guardia giusta proprio prima del colpo è una parata perfetta: il kiai che segue non si può parare.'],
  assedio: ['flag', 'Castello dell’Airone', 'Porte, mura, mastio', 'Gli assalitori sfondano la porta esterna e la porta interna a colpi di lama (le frecce le scalfiscono appena), poi conquistano la sala del mastio. I difensori tirano dalle mura e vincono se resistono fino allo scadere. Ogni porta sfondata allunga il tempo.'],
  ronin: ['shield', 'Foresta di Bambù', 'Dieci ondate di banditi', 'Da soli o in co-op, con compagni bot. I banditi escono dal bambù: spadaccini, lancieri, arcieri e alla quinta e alla decima ondata il capobanda. Chi cade torna all’ondata dopo; se cadete tutti è finita.'],
  'samurai-ninja': ['moon', 'Tempio o bambù', 'Guardie contro ombre', 'I samurai hanno guardie, lancia e arco; i ninja rampino, doppio salto, shuriken e fumo. Vince la prima squadra a 20.'],
};
const KEYS = '<ul class="as-keys"><li><b>Clic</b> colpo leggero · <b>F</b> pesante · <b>tasto destro</b> guardia</li><li><b>Rotella</b> guardia alta / media / bassa · <b>R</b> arma successiva (katana, yari, yumi)</li><li><b>X</b> schivata · <b>Z</b> aggancio · <b>T</b> visuale</li></ul>';

function panel(p, H) {
  const m = pkGet(p, 'samurai.mode', 'duello'), [ic, where, head, txt] = DESC[m] || DESC.duello;
  let opts = '';
  if (m === 'assedio') {
    opts = H.pkSeg('Schieramento', 'samurai.side', [[0, 'Assalitori'], [1, 'Difensori']], pkGet(p, 'samurai.side', 0))
      + H.pkSeg('Giocatori', 'samurai.size', [[6, '3 contro 3'], [8, '4 contro 4'], [10, '5 contro 5']], pkGet(p, 'samurai.size', 8)) + H.diffSeg(p);
  } else if (m === 'ronin') {
    opts = H.pkSeg('Compagni bot', 'samurai.allies', [[0, 'Da solo'], [1, '1'], [2, '2'], [3, '3']], pkGet(p, 'samurai.allies', 1)) + H.diffSeg(p);
  } else if (m === 'samurai-ninja') {
    opts = H.pkSeg('Mappa', 'samurai.map', MAPS_SV, pkGet(p, 'samurai.map', 'tempio'))
      + H.pkSeg('Tu sei', 'samurai.team', [[0, 'Samurai'], [1, 'Ninja']], pkGet(p, 'samurai.team', 0))
      + H.pkSeg('Giocatori', 'samurai.size', [[4, '2 contro 2'], [6, '3 contro 3'], [8, '4 contro 4']], pkGet(p, 'samurai.size', 6)) + H.diffSeg(p);
  } else opts = H.diffSeg(p);
  const S = p.samurai || {};
  const meta = m === 'ronin' ? `<div class="as-meta"><span>Record <b>${S.ronin ? `ondata ${S.ronin}` : '—'}</b></span></div>` : m === 'duello' ? `<div class="as-meta"><span>Duelli vinti <b>${S.duels || 0}</b></span></div>` : m === 'assedio' ? `<div class="as-meta"><span>Castelli presi <b>${S.sieges || 0}</b></span><span>Difese <b>${S.holds || 0}</b></span></div>` : '';
  return `<section class="as-panel"><div class="as-pl">${H.pkSeg('Modalità samurai', 'samurai.mode', Object.entries(MODES).map(([id, x]) => [id, x.name]), m)}${opts}</div>
    <div class="as-pr"><div class="as-detail"><div class="as-k">${H.icon(ic)} ${H.esc(where)}</div><h2>${H.esc(head)}</h2><p>${H.esc(txt)}</p>${meta}${KEYS}</div>
    <div class="as-go"><button class="btn primary big" data-a="as-play">${H.icon('play')} Via!</button></div></div></section>`;
}
const one = (v, ok, def) => (ok.includes(+v) ? +v : def);
function run(p, H) {
  const m = pkGet(p, 'samurai.mode', 'duello'), M = MODES[m] || MODES.duello, touch = H.wantsTouch();
  const me = { name: 'Tu', skin: p.skin };
  const base = { mode: m, map: M.map, mapName: M.mapName, diff: p.diff, touch };
  if (m === 'assedio') {
    const n = one(pkGet(p, 'samurai.size', 8), [6, 8, 10], 8), my = pkGet(p, 'samurai.side', 0) | 0;
    const players = [{ ...me, team: my }];
    for (let i = 1; i < n; i++) players.push({ bot: true, team: i % 2 ? 1 - my : my, name: SAMURAI_NAMES[i % SAMURAI_NAMES.length] });
    return { ...base, players };
  }
  if (m === 'ronin') {
    const a = Math.max(0, Math.min(3, pkGet(p, 'samurai.allies', 1) | 0));
    const players = [{ ...me, team: 0 }, ...Array.from({ length: a }, (_, i) => ({ bot: true, team: 0, name: SAMURAI_NAMES[i] }))];
    for (let k = 0; k < BANDIT_POOL; k++) players.push({ bot: true, team: 1, name: `Bandito ${k + 1}` });
    return { ...base, players };
  }
  if (m === 'samurai-ninja') {
    const n = one(pkGet(p, 'samurai.size', 6), [4, 6, 8], 6), my = pkGet(p, 'samurai.team', 0) | 0, map = MAPS_SV.find((x) => x[0] === pkGet(p, 'samurai.map', 'tempio')) || MAPS_SV[0];
    const players = [{ ...me, team: my }];
    for (let i = 1; i < n; i++) players.push({ bot: true, team: i % 2 ? 1 - my : my, name: SAMURAI_NAMES[i % SAMURAI_NAMES.length] });
    return { ...base, map: map[0], mapName: map[1], target: 20, players };
  }
  return { ...base, players: [{ ...me, team: 0 }, { bot: true, team: 1, name: 'Musashi' }] };
}
function net(mode, order, names, p) {
  const o = order.slice(), n = names.slice(), teams = [];
  let map = MODES[mode].map;
  if (mode === 'ronin') {
    o.length = Math.min(o.length, 4); n.length = o.length;
    let k = 0; while (p.online.bots && o.length < 2) { o.push(-1); n.push(SAMURAI_NAMES[k++]); }
    for (let i = 0; i < o.length; i++) teams.push(0);
    for (let j = 0; j < BANDIT_POOL; j++) { o.push(-1); n.push(`Bandito ${j + 1}`); teams.push(1); }
  } else if (mode === 'duello') {
    o.length = Math.min(o.length, 2); n.length = o.length;
    while (o.length < 2) { o.push(-1); n.push('Musashi'); }
    teams.push(0, 1);
  } else {
    const total = p.online.bots ? (mode === 'assedio' ? 10 : 8) : Math.max(2, o.length);
    let k = 0; while (o.length < total) { o.push(-1); n.push(SAMURAI_NAMES[k++ % SAMURAI_NAMES.length]); }
    for (let i = 0; i < o.length; i++) teams.push(i % 2);
    if (mode === 'samurai-ninja') map = pkGet(p, 'samurai.map', 'tempio') === 'bambu' ? 'bambu' : 'tempio';
  }
  return { game: 'assalto', mode, map, diff: p.diff, order: o, names: n, teams, target: mode === 'samurai-ninja' ? 20 : undefined, seed: (Date.now() & 0xffffff) + 11 };
}
function results(r) {
  if (r.mode === 'ronin' && r.ronin) { const R = r.ronin; return { title: R.won ? 'La foresta è salva' : `Ondata ${R.wave}`, sub: `${R.cleared}/${R.waves} ondate respinte · ${R.kills} banditi` }; }
  if (r.mode === 'assedio' && r.siege) { const G = r.siege, atk = r.winnerTeam === 0; return { title: r.won ? (atk ? 'Castello conquistato!' : 'Il castello resiste!') : atk ? 'Il castello è caduto' : 'L’assedio è fallito', sub: `${G.gates.filter(Boolean).length}/2 porte sfondate · mastio ${Math.round(G.cap * 100)}%` }; }
  if (r.mode === 'duello') return { title: r.winnerTeam < 0 ? 'Pareggio' : r.won ? 'Vittoria d’onore' : 'Sconfitta', sub: `Round ${r.score[0]} – ${r.score[1]}` };
  if (r.mode === 'samurai-ninja') return { title: r.winnerTeam < 0 ? 'Pareggio' : r.won ? 'Vittoria!' : 'Sconfitta', sub: `Samurai ${r.score[0]} – ${r.score[1]} Ninja` };
  return null;
}
function record(st, r, ach) {
  const S = st.samurai = { duels: 0, ronin: 0, sieges: 0, holds: 0, ...(st.samurai || {}) };
  if (r.mode === 'duello' && r.won) { S.duels++; ach('sm-duel', 'Via della spada'); }
  if (r.mode === 'ronin' && r.ronin) { S.ronin = Math.max(S.ronin, r.ronin.cleared); if (r.ronin.won) ach('sm-ronin', 'Sette samurai'); }
  if (r.mode === 'assedio' && r.won) { if (r.winnerTeam === 0) { S.sieges++; ach('sm-siege', 'Il mastio è nostro'); } else { S.holds++; ach('sm-hold', 'Mura che non cedono'); } }
  if (r.mode === 'samurai-ninja' && r.won) ach('sm-vs', 'Samurai o ninja');
}
registerPack({
  id: 'samurai', icon: 'shield', name: 'Samurai', sub: 'Guardie, lancia e arco: duelli d’onore, assedi e ondate di banditi.',
  info: (p) => { const S = p.samurai || {}; return S.ronin ? `Ronin: ondata ${S.ronin}` : S.duels ? `${S.duels} duelli vinti` : 'Nuovo'; },
  modes: MODES, panel, run, net, results, record,
  achievements: [
    { id: 'sm-duel', name: 'Via della spada', desc: 'Vinci un duello d’onore' },
    { id: 'sm-siege', name: 'Il mastio è nostro', desc: 'Conquista il castello nell’Assedio' },
    { id: 'sm-hold', name: 'Mura che non cedono', desc: 'Difendi il castello fino alla fine' },
    { id: 'sm-ronin', name: 'Sette samurai', desc: 'Respingi tutte le ondate di Ronin' },
    { id: 'sm-vs', name: 'Samurai o ninja', desc: 'Vinci una partita di Samurai contro ninja' },
  ],
  hub: [
    { id: 'samurai', icon: 'shield', name: 'Samurai', desc: 'Duelli d’onore, assedio al castello, ondate di banditi, samurai contro ninja.', mode: 'duello' },
    { id: 'assedio', icon: 'flag', name: 'Assedio al castello', desc: 'Sfonda le porte e prendi il mastio, o difendi le mura.', mode: 'assedio' },
  ],
});
