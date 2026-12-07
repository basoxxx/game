// Assalto Baso — the menu of the alien modes (light: no three.js, no sim). One card "Alieni" with three sub-modes:
// Ondate (endless waves), Invasione (the campaign, six missions that unlock one after the other) and Umani contro
// alieni (PvP). The screen (screens/assalto.js) calls these functions; the progress lives in `p.al` of the store.
import { icon } from '../ui/icons.js';
import { esc } from '../ui/dom.js';
import { MODES, DIFFS, BOT_NAMES, mapInfo } from './meta.js';
import { MISSIONS, missionOf, AL_MAPS, MODE_IDS } from './modes/alieni-core.js';

export const AL_MODES = MODE_IDS;
export const isAl = (m) => MODE_IDS.includes(m);
export const alMax = (mode) => (mode === 'umani' ? 8 : 4);
// progress: best wave, aliens dissolved, missions finished (0..6), PvP wins; plus the menu choices
export const alState = (p) => ({ best: 0, kills: 0, done: 0, pvp: 0, map: 'cittadella', mi: 0, side: 0, bots: 3, ...(p.al || {}) });
const patch = (p, o) => { p.al = { ...alState(p), ...o }; return p; };
export const alSet = (p, k, v) => patch(p, { [k]: v });

const seg = (title, act, list, cur) => `<h3>${title}</h3><div class="as-seg">${list.map(([id, nm]) => `<button class="${String(cur) === String(id) ? 'on' : ''}" data-a="${act}" data-id="${id}">${esc(nm)}</button>`).join('')}</div>`;
const maps = (st, act) => `<h3>Scenario</h3><div class="as-maps">${AL_MAPS.map((id) => { const m = mapInfo(id); return `<button class="as-map ${st.map === id ? 'on' : ''}" data-a="${act}" data-id="${id}" style="--c:${m.color}"><i></i><b>${esc(m.name)}</b><span>${esc(m.sub)}</span></button>`; }).join('')}</div>`;
const sub = (p) => seg('Che cosa giochi', 'as-al-sub', MODE_IDS.map((id) => [id, MODES[id].short || MODES[id].name]), p.mode);
const diff = (p) => seg('Bravura dei bot', 'as-diff', Object.values(DIFFS).map((d) => [d.id, d.name]), p.diff);

export function alPanel(p) {
  const st = alState(p), go = (t) => `<div class="as-go"><button class="btn primary big" data-a="as-play">${icon('play')} ${t}</button></div>`;
  if (p.mode === 'invasione') {
    const open = Math.min(MISSIONS.length - 1, st.done), cur = Math.min(st.mi, open), m = missionOf(cur);
    return `<section class="as-panel"><div class="as-pl">${sub(p)}<h3>Missioni</h3><div class="as-al-miss">${MISSIONS.map((q, i) => `<button class="as-al-m ${cur === i ? 'on' : ''} ${i > open ? 'locked' : ''} ${i < st.done ? 'done' : ''}" data-a="as-al-mi" data-id="${i}" ${i > open ? 'aria-disabled="true"' : ''}><i>${i < st.done ? icon('check') : i > open ? icon('lock') : i + 1}</i><b>${esc(q.name)}</b><span>${esc(q.sub)}</span></button>`).join('')}</div>${diff(p)}
      </div><div class="as-pr"><div class="as-detail"><div class="as-k">${icon('flag')} Missione ${cur + 1} · ${esc(mapInfo(m.map).name)}</div><h2>${esc(m.name)}</h2><p>${esc(m.brief)}</p>
      <div class="as-meta"><span>Completate <b>${st.done}/${MISSIONS.length}</b></span><span>Gravità <b>${m.grav < 1 ? 'bassa' : 'normale'}</b></span></div></div>
      ${seg('Compagni bot', 'as-al-bots', [[0, 'Nessuno'], [1, '1'], [2, '2'], [3, '3']], Math.min(3, st.bots))}
      <p class="as-hint">${icon('info')} Le missioni si sbloccano una dopo l’altra. Online in co-op da 2 a 4: scegli Alieni nella scheda Online.</p>${go('Inizia la missione')}</div></section>`;
  }
  if (p.mode === 'umani') {
    return `<section class="as-panel"><div class="as-pl">${sub(p)}${maps(st, 'as-al-map')}${seg('Da che parte stai', 'as-al-side', [[0, 'Umani'], [1, 'Alieni']], st.side)}${seg('Giocatori', 'as-al-bots', [[3, '2 contro 2'], [5, '3 contro 3'], [7, '4 contro 4']], [3, 5, 7].includes(st.bots) ? st.bots : 5)}${diff(p)}
      </div><div class="as-pr"><div class="as-detail"><div class="as-k">${icon('users')} Umani contro alieni</div><h2>Caccia all’ombra</h2><p>Gli umani hanno il fucile scelto e 25 di armatura. Gli alieni hanno il fucile al plasma e 125 punti vita, una granata gravitazionale, il <b>mimetismo</b> (E: sparisci per sei secondi, sparare ti rivela) e il <b>jetpack</b> (tieni Salto in aria). Chi esce di scena rientra dopo pochi secondi: vince chi arriva per primo a 30 eliminazioni di squadra (o ne ha di più dopo sei minuti).</p>
      <div class="as-meta"><span>Vittorie <b>${st.pvp}</b></span></div></div>${go('Via!')}</div></section>`;
  }
  const bt = [[0, 'Da solo'], [1, '1 bot'], [2, '2 bot'], [3, '3 bot']];
  return `<section class="as-panel"><div class="as-pl">${sub(p)}${maps(st, 'as-al-map')}${seg('Compagni', 'as-al-bots', bt, Math.min(3, st.bots))}${diff(p)}
    </div><div class="as-pr"><div class="as-detail"><div class="as-k">${icon('burst')} Il Sciame</div><h2>Ondate di luce</h2><p>Droni, guerrieri scudati, cecchini che si teletrasportano e, ogni cinque ondate, il grande Camminatore. Gli alieni sono fatti di luce: quando escono di scena si dissolvono. Raccogli i fucili al plasma e a raggio, le celle di cura e le granate gravitazionali (G). Chi cade torna dopo 22 secondi se un compagno resta in piedi, o all’ondata dopo.</p>
    <div class="as-meta"><span>Record <b>${st.best ? `ondata ${st.best}` : '—'}</b></span><span>Alieni dissolti <b>${st.kills}</b></span></div></div>
    <p class="as-hint">${icon('info')} Co-op online da 2 a 4: scegli Alieni nella scheda Online. Ruota la rotellina del mouse per cambiare arma.</p>${go('Alle barricate')}</div></section>`;
}

// the local match from the menu choices
export function alRunCfg(p, me) {
  const st = alState(p), m = p.mode, nm = (i) => BOT_NAMES[i & 1][i >> 1];
  if (m === 'umani') {
    const n = Math.max(2, Math.min(8, st.bots + 1)), side = st.side ? 1 : 0, players = [{ ...me, team: side }];
    for (let i = 1; i < n; i++) { const team = i % 2 === 1 ? 1 - side : side; players.push({ bot: true, team, name: nm(i) }); }
    const map = AL_MAPS.includes(st.map) ? st.map : 'cittadella';
    return { mode: 'umani', map, mapName: mapInfo(map).name, diff: p.diff, players, side };
  }
  const n = Math.max(0, Math.min(3, st.bots | 0)), players = [{ ...me, team: 0 }, ...Array.from({ length: n }, (_, i) => ({ bot: true, team: 0, name: nm(i) }))];
  if (m === 'invasione') {
    const mi = Math.min(st.mi | 0, Math.min(MISSIONS.length - 1, st.done)), q = missionOf(mi);
    return { mode: 'invasione', map: q.map, mapName: mapInfo(q.map).name, mission: mi, diff: p.diff, players };
  }
  const map = AL_MAPS.includes(st.map) ? st.map : 'cittadella';
  return { mode: 'alieni', map, mapName: mapInfo(map).name, diff: p.diff, players };
}

// the result card: [title, subtitle, stats html or '']
export function alResults(r) {
  const row = (r.table || [])[r.me] || {};
  if (r.mode === 'umani') {
    const w = r.winnerTeam;
    return { title: w == null || w < 0 ? 'Pareggio' : r.won ? 'Vittoria!' : 'Sconfitta', sub: `Umani ${r.score?.[0] ?? 0} · Alieni ${r.score?.[1] ?? 0}${r.won ? ' · caccia riuscita' : ''}` };
  }
  if (r.mode === 'invasione') return { title: r.won ? 'Missione compiuta' : 'Missione fallita', sub: `${r.missionName || ''}${r.why ? ' · ' + r.why : ''} · ${r.akills || 0} alieni dissolti` };
  void row;
  return { title: `Ondata ${r.wave || 0}`, sub: `${r.akills || 0} alieni dissolti${r.boss ? ` · ${r.boss === 1 ? 'il Camminatore sconfitto' : `${r.boss} Camminatori sconfitti`}` : ''}${r.newBest ? ' · nuovo record!' : r.best ? ` · record: ondata ${r.best}` : ''}` };
}
// the table columns of the co-op modes
export const alCoop = (m) => m === 'alieni' || m === 'invasione';

// store the result: returns nothing, `ach(id, name)` unlocks an achievement
export function alRecord(st, r, ach) {
  const a = alState(st), row = (r.table || [])[r.me] || {};
  if (r.mode === 'umani') {
    if (r.won) { a.pvp++; ach('apvp', 'Caccia all’ombra'); }
    st.kills += r.kills; st.deaths += r.deaths; st.heads += r.heads; st.shots += r.shots; st.hits += r.hits;
  } else {
    r.newBest = (r.waves || 0) > a.best && r.mode === 'alieni'; r.best = Math.max(a.best, r.mode === 'alieni' ? r.waves || 0 : 0);
    if (r.mode === 'alieni') { a.best = r.best; if (r.waves >= 10) ach('aw10', 'Notte di luce'); }
    a.kills += r.akills || 0;
    if (r.boss > 0) ach('acamm', 'Camminatore a terra');
    if (r.mode === 'invasione' && r.won) { a.done = Math.max(a.done, (r.mission | 0) + 1); if (a.done >= MISSIONS.length) ach('ainv', 'Invasione respinta'); if (a.mi < MISSIONS.length - 1 && a.mi === r.mission) a.mi++; }
    st.kills += r.kills; st.heads += r.heads; st.shots += r.shots; st.hits += r.hits;
    r.pts = row.pts || 0;
  }
  if (r.kills > 0) ach('first', 'Fuori uno');
  st.al = a;
}

// online: the config the host picks (mode, scenario, mission), and what the lobby shows
export function alOnlineCfg(p, mode, order, names) {
  const st = alState(p), max = alMax(mode);
  order.length = Math.min(order.length, max); names.length = order.length;
  const mi = Math.min(st.mi | 0, Math.min(MISSIONS.length - 1, st.done));
  const map = mode === 'invasione' ? missionOf(mi).map : AL_MAPS.includes(st.map) ? st.map : 'cittadella';
  return { map, mission: mode === 'invasione' ? mi : undefined, total: mode === 'umani' ? 8 : 4 };
}
export const alOnlineLabel = (p, mode) => { const st = alState(p); return mode === 'invasione' ? `${MODES.invasione.name} · ${missionOf(Math.min(st.mi | 0, st.done)).name}` : `${MODES[mode].short || MODES[mode].name} · ${mapInfo(AL_MAPS.includes(st.map) ? st.map : 'cittadella').name}`; };
export function alOnlineExtra(p, O) {
  const mode = O.mode, st = alState(p);
  const pick = mode === 'invasione' ? seg('Missione', 'as-al-mi', MISSIONS.map((q, i) => [i, `${i + 1}. ${q.name}`]).slice(0, Math.min(MISSIONS.length, st.done + 1)), Math.min(st.mi, st.done)) : maps(st, 'as-al-map');
  return `${pick}<p class="as-hint">${mode === 'umani' ? 'Umani contro alieni da 2 a 8: i giocatori si dividono nelle due squadre.' : 'Co-op da 2 a 4 contro il Sciame: i bot riempiono i posti vuoti.'}</p>`;
}
