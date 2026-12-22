// Assalto Baso — menu (modes, maps, bots, loadout, Armeria with the weapon colours, options: graphics preset,
// Super risoluzione, FOV, motion blur, sensitivity), the live match, pause and results with XP and levels.
// Online through src/net/lobby.js (2-8 players, bots fill the seats); ?join=CODE&g=assalto opens the lobby.
import { App, registerScreen } from '../app.js';
import { icon } from '../ui/icons.js';
import { esc, pageHead } from '../ui/dom.js';
import { sfx } from '../ui/audio.js';
import { startOrient, stopOrient } from '../assalto/orient.js';
import { getSettings } from '../engine/state.js';
import { gfxTier } from '../ui/quality.js';
import { report } from '../platform/progress.js';
import { asLoad, asSave } from '../assalto/store.js';
import { MODES, MAPS, MODE_MAPS, DIFFS, WEAPONS, PRIMARIES, SKINS, TEAMS, BOT_NAMES, dailySpec, dailyZombi, levelOf, matchXp, mapInfo } from '../assalto/meta.js';
import { courseById } from '../assalto/drones/courses.js';
import { droniPanel, pilotaPanel, gadgetSeg, droneOf, recordCourse, pilotaResult } from '../assalto/drones/menu.js';
import { MENU_EXT } from '../assalto/menu-ext.js';
import { isAl, alCoop, alPanel, alRunCfg, alResults, alRecord, alOnlineCfg, alOnlineLabel, alOnlineExtra, alMax, alSet, alState } from '../assalto/alieni-menu.js';
import { MISSIONS } from '../assalto/modes/alieni-core.js';
import '../assalto/assalto.css';
import { PACKS, PACK_MODES, packOf, packOfMode } from '../assalto/modes/menu.js';
import '../assalto/packs.js';   // mode packs (ninja...) add their cards through modes/menu.js

const V = { playing: false, game: null, from: 'launcher', run: null, result: null, room: null, roomOff: [], join: null, tab: 'gioca', quickDone: false };
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export function wantsTouch() {
  try { if (/[?&]touch\b/.test(location.search)) return true; return !!(window.matchMedia?.('(pointer: coarse)').matches || (navigator.maxTouchPoints > 1 && !window.matchMedia?.('(pointer: fine)').matches)); } catch { return false; }
}
const SR = [['qualita', 'Qualità'], ['bilanciato', 'Bilanciato'], ['prestazioni', 'Prestazioni'], ['off', 'Nativa']];
const TIERS = [['auto', 'Automatica'], ['high', 'Alta'], ['med', 'Media'], ['low', 'Bassa']];
// the modes of the menu: the registry's playable modes + online
const MENU = [
  { id: 'squadre', icon: 'users' }, { id: 'tutti', icon: 'target' }, { id: 'bomba', icon: 'burst' }, { id: 'conquista', icon: 'flag' }, { id: 'zombi', icon: 'moon' }, { id: 'alieni', icon: 'burst' },
  { id: 'droni', icon: 'radio' }, { id: 'pilota', icon: 'chequered' },
  { id: 'allenamento', icon: 'target' }, { id: 'sfida', icon: 'calendar' }, { id: 'online', icon: 'globe', name: 'Online', sub: 'Da 2 a 8 giocatori, ognuno sul suo dispositivo. I bot riempiono i posti vuoti.' },
];
const NET_MODES = ['squadre', 'tutti', 'bomba', 'conquista', 'zombi', 'alieni', 'invasione', 'umani', 'droni'];
// the packs' cards go before Allenamento; their online modes join the list
MENU.splice(MENU.findIndex((m) => m.id === 'allenamento'), 0, ...PACKS.map((k) => ({ id: k.id, icon: k.icon, name: k.name, sub: k.sub, pack: k })));
NET_MODES.push(...Object.keys(PACK_MODES).filter((id) => PACK_MODES[id].net));
const modeName = (id) => MODES[id]?.name || PACK_MODES[id]?.name || MENU.find((m) => m.id === id)?.name || id;
const netName = (id) => MODES[id]?.short || MODES[id]?.name || PACK_MODES[id]?.short || PACK_MODES[id]?.name || id;
// Conquista: its own maps (MODE_MAPS with mode 'conquista' or modes including it) and 12-24 participants
const cqMaps = () => MODE_MAPS.filter((m) => m.mode === 'conquista' || m.modes?.includes('conquista'));
const cqMap = (id) => (cqMaps().some((m) => m.id === id) ? id : cqMaps()[0]?.id || 'valle');
const CQ_SIZES = [12, 16, 20, 24];
const cqMapPick = (p) => `<h3>Mappa</h3><div class="as-maps">${cqMaps().map((m) => `<button class="as-map ${cqMap(p.cqmap) === m.id ? 'on' : ''}" data-a="as-cqmap" data-id="${m.id}" style="--c:${m.color}"><i></i><b>${esc(m.name)}</b><span>${esc(m.sub)}</span></button>`).join('')}</div>`;
function cqPanel(p) {
  return `<section class="as-panel"><div class="as-pl">${cqMapPick(p)}
    ${seg('Partecipanti', 'as-cqn', CQ_SIZES.map((n) => [n, `${n / 2} contro ${n / 2}`]), CQ_SIZES.includes(p.cqn) ? p.cqn : 16)}
    ${diffSeg(p)}${seg('La tua squadra', 'as-team', [[0, TEAMS[0].name], [1, TEAMS[1].name]], p.team)}
  </div><div class="as-pr">${weaponPick(p)}
    <p class="as-hint">${icon('info')} Prendi le bandiere stando nel cerchio. E per salire su jeep e blindati (1-4 cambi posto, C cambia visuale). Alle basi ci sono lanciarazzi (5, mirino per agganciare i mezzi) e mine anticarro.</p>
    <div class="as-go"><button class="btn primary big" data-a="as-play">${icon('play')} Via!</button></div>
  </div></section>`;
}
// modes with their own menu part (src/assalto/menu-ext.js) go before the training range too
MENU.splice(MENU.findIndex((m) => m.id === 'allenamento'), 0, ...Object.values(MENU_EXT).map((x) => ({ id: x.id, icon: x.icon })));
NET_MODES.push(...Object.values(MENU_EXT).filter((x) => x.net).map((x) => x.id));
const UI = () => ({ seg, esc, icon, diffSeg });

// ---- menu pieces
const seg = (title, act, list, cur) => `<h3>${title}</h3><div class="as-seg">${list.map(([id, nm]) => `<button class="${String(cur) === String(id) ? 'on' : ''}" data-a="${act}" data-id="${id}">${esc(nm)}</button>`).join('')}</div>`;
function modeCards(p) {
  const d = dailySpec(), dn = p.daily?.key === d.key && p.daily.done;
  const info = { conquista: 'Bandiere, biglietti e mezzi', squadre: `${p.wins} vittorie`, tutti: `${p.kills} eliminazioni`, bomba: `${p.plants} ordigni piazzati`, allenamento: p.range.best ? `Record ${p.range.best} punti` : 'Nessun record', droni: 'Droni dalla base · ripetitori', pilota: (() => { const m = Object.values(droneOf(p).medals).filter(Boolean).length; return m ? `${m} medaglie` : '4 percorsi'; })(), alieni: alState(p).best ? `Record: ondata ${alState(p).best} · ${alState(p).done}/${MISSIONS.length} missioni` : `Ondate, missioni e Umani contro alieni`, zombi: p.zombi.best ? `Record: ondata ${p.zombi.best}` : 'Nessun record', sfida: dn ? `Fatta oggi · ${p.daily.kills} eliminazioni` : d.twist.name, online: 'Crea una stanza o entra con un codice' };
  for (const x of Object.values(MENU_EXT)) info[x.id] = x.info(p);
  return `<div class="as-modes">${MENU.map((m) => { const M = MODES[m.id] || m; return `<div class="as-mode ${p.mode === m.id || (m.id === 'alieni' && isAl(p.mode)) ? 'on' : ''}" data-a="as-mode" data-id="${m.id}" tabindex="0" role="button">${icon(m.icon)}<b>${esc(M.short || M.name)}</b><em>${esc(info[m.id] || m.pack?.info?.(p) || '')}</em></div>`; }).join('')}</div><p class="as-mode-sub">${esc((MENU.map((m) => MODES[m.id] || m).find((M) => M.id === p.mode || (M.id === 'alieni' && isAl(p.mode))) || {}).sub || '')}</p>`;
}
function mapPick(p) {
  return `<h3>Mappa</h3><div class="as-maps">${MAPS.map((m) => `<button class="as-map ${p.map === m.id ? 'on' : ''}" data-a="as-map" data-id="${m.id}" style="--c:${m.color}"><i></i><b>${esc(m.name)}</b><span>${esc(m.sub)}</span></button>`).join('')}</div>`;
}
const diffSeg = (p) => seg('Bravura dei bot', 'as-diff', Object.values(DIFFS).map((d) => [d.id, d.name]), p.diff);
function weaponPick(p, act = 'as-prim', cur = p.primary, title = 'Arma principale') {
  return `<h3>${title}</h3><div class="as-guns">${PRIMARIES.map((id) => { const w = WEAPONS[id]; return `<button class="as-gun ${cur === id ? 'on' : ''}" data-a="${act}" data-id="${id}"><b>${esc(w.name)}</b><span>${esc(w.kind)}</span><small>${esc(w.desc)}</small><div class="as-bars">${bar('Danno', Math.min(1, (w.dmg * w.pellets) / 120))}${bar('Cadenza', Math.min(1, w.rate / 13))}${bar('Precisione', 1 - Math.min(1, w.spread[1] / 0.06))}${bar('Mobilità', (w.speed - 0.75) / 0.35)}</div></button>`; }).join('')}</div>`;
}
const bar = (k, v) => `<div><span>${k}</span><i style="--v:${Math.round(Math.max(0.05, Math.min(1, v)) * 100)}%"></i></div>`;
function matchPanel(p) {
  const teams = p.mode !== 'tutti';
  const size = teams ? [[4, '2 contro 2'], [6, '3 contro 3'], [8, '4 contro 4'], [10, '5 contro 5']] : [[4, '4'], [6, '6'], [8, '8'], [10, '10']];
  const tg = p.mode === 'bomba' ? [[3, '3 round'], [5, '5 round'], [8, '8 round']] : teams ? [[20, '20'], [40, '40'], [60, '60']] : [[10, '10'], [20, '20'], [30, '30']];
  const tgCur = p.target && tg.some((x) => x[0] === p.target) ? p.target : tg[1][0];
  const team = teams ? seg('La tua squadra', 'as-team', [[0, TEAMS[0].name], [1, TEAMS[1].name]], p.team) : '';
  return `<section class="as-panel"><div class="as-pl">${mapPick(p)}
    ${seg('Giocatori', 'as-bots', size, size.some((x) => x[0] === p.bots + 1) ? p.bots + 1 : 8)}
    ${seg(p.mode === 'bomba' ? 'Round per vincere' : teams ? 'Eliminazioni di squadra per vincere' : 'Eliminazioni per vincere', 'as-target', tg, tgCur)}
    ${diffSeg(p)}${team}
  </div><div class="as-pr">${weaponPick(p)}
    <p class="as-hint">${icon('info')} ${p.mode === 'bomba' ? 'Nella Bomba l’arma si compra a ogni round con i crediti (B): si parte con la Vespa 9.' : 'Rientri dopo 3 secondi con l’arma scelta, la Vespa 9, una granata e un fumogeno. Quando esci di scena puoi cambiarla (B).'}</p>
    <div class="as-go"><button class="btn primary big" data-a="as-play">${icon('play')} Via!</button></div>
  </div></section>`;
}
function rangePanel(p) {
  const r = p.range;
  return `<section class="as-panel"><div class="as-pl">${weaponPick(p, 'as-rangew', p.rangeW, 'Arma da provare')}</div><div class="as-pr"><div class="as-detail"><div class="as-k">${icon('target')} Poligono</div><h2>60 secondi di bersagli</h2><p>I bersagli si alzano a caso su quattro file: più sono lontani e più li abbatti in fretta, più punti valgono. La testa vale una volta e mezzo.</p>
    <div class="as-meta"><span>Record <b>${r.best || '—'}</b></span><span>Precisione <b>${r.acc ? Math.round(r.acc * 100) + '%' : '—'}</b></span><span>Reazione <b>${r.react ? r.react.toFixed(2) + ' s' : '—'}</b></span></div></div>
    <div class="as-go"><button class="btn primary big" data-a="as-play">${icon('play')} Al poligono</button></div></div></section>`;
}
function zombiPanel(p) {
  const d = dailyZombi(), z = p.zombi, dd = z.daily?.key === d.key ? z.daily : null;
  return `<section class="as-panel"><div class="as-pl"><div class="as-detail"><div class="as-k">${icon('moon')} Luna Park Spento</div><h2>Ondate senza fine</h2><p>Gli zombi strappano le assi delle finestre ed entrano: ogni colpo vale punti. Con E apri i cancelli delle altre zone, compri le armi disegnate sui muri, ripari le barricate, bevi i vantaggi e tenti la cassa misteriosa. Ogni 10 ondate arriva il Domatore. Chi va a terra può essere rialzato entro 30 secondi.</p>
    <div class="as-meta"><span>Record <b>${z.best ? `ondata ${z.best}` : '—'}</b></span><span>Zombi sbriciolati <b>${z.kills || 0}</b></span></div></div>
    ${seg('Bot alleati', 'as-zbots', [[0, 'Nessuno'], [1, '1'], [2, '2'], [3, '3']], Math.max(0, Math.min(3, p.zbots | 0)))}${diffSeg(p)}
    ${seg('Partita', 'as-zdaily', [[0, 'Normale'], [1, `Sfida del giorno: ${d.twist.name}`]], p.zdaily ? 1 : 0)}
    <p class="as-hint">${icon('calendar')} Oggi ${esc(d.twist.desc)}.${dd ? ` Il tuo record di oggi: ondata ${dd.best}.` : ''}</p>
  </div><div class="as-pr"><div class="as-detail"><div class="as-k">Vantaggi</div><p><b>Pelle Dura</b> 200 punti vita · <b>Ricarica Lampo</b> ricarichi in metà tempo · <b>Mano Amica</b> rialzi in metà tempo · <b>Doppio Colpo</b> spari più in fretta e più forte.</p><p>Corridori veloci, corazzati che reggono i colpi al corpo (mira alla testa), esplosivi che ti spingono via. In co-op online da 2 a 4: scegli Zombi nella scheda Online.</p></div>
    <div class="as-go"><button class="btn primary big" data-a="as-play">${icon('play')} Entra nel parco</button></div></div></section>`;
}
function dailyPanel(p) {
  const d = dailySpec(), st = p.daily?.key === d.key ? p.daily : null, M = mapInfo(d.map);
  const dt = new Date().toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' });
  return `<section class="as-panel"><div class="as-pl"><div class="as-detail"><div class="as-k">${icon('calendar')} Sfida del giorno · ${esc(dt)}</div><h2>${esc(d.twist.name)}</h2><p>Oggi ${esc(d.twist.desc)}. Tutti contro tutti con ${d.bots} bot ${esc(DIFFS[d.diff].name.toLowerCase())}: il primo a ${d.target} eliminazioni vince.</p>
    <div class="as-meta"><span>Mappa <b>${esc(M.name)}</b></span><span>Arma <b>${d.weapon ? esc(WEAPONS[d.weapon].name) : 'Vespa 9'}</b></span><span>${st?.done ? `Fatta: <b>${st.won ? 'vinta' : `${st.kills} eliminazioni`}</b>` : 'Non ancora giocata'}</span></div></div></div>
    <div class="as-pr"><div class="as-detail"><div class="as-k">Come si gioca</div><p>Stessa mappa, stessa arma e stessa regola per tutti, oggi. Vincere la sfida vale XP extra.</p></div>
    <div class="as-go"><button class="btn primary big" data-a="as-play">${icon('play')} ${st?.done ? 'Rigioca' : 'Gioca'}</button></div></div></section>`;
}
function onlinePanel(p) {
  const O = p.online;
  const zb = O.mode === 'zombi', al = isAl(O.mode);
  return `<section class="as-panel"><div class="as-pl">${seg('Modalità', 'as-net-mode', NET_MODES.map((m) => [m, netName(m)]), O.mode)}${MENU_EXT[O.mode]?.onlineHint ? `<p class="as-hint">${esc(MENU_EXT[O.mode].onlineHint(p))}</p>` : zb ? '<p class="as-hint">Zombi in co-op da 2 a 4 al Luna Park Spento.</p>' : al ? alOnlineExtra(p, O) : PACK_MODES[O.mode] ? `<p class="as-hint">${esc(PACK_MODES[O.mode].name)}: da ${PACK_MODES[O.mode].players[0] < 2 ? 2 : PACK_MODES[O.mode].players[0]} a ${PACK_MODES[O.mode].players[1]} giocatori · ${esc(PACK_MODES[O.mode].mapName)}.</p>` : O.mode === 'conquista' ? cqMapPick(p) + '<p class="as-hint">Conquista: i bot portano la partita a 16.</p>' : mapPick(p)}
    ${seg('Posti vuoti', 'as-net-bots', [[1, zb || (al && O.mode !== 'umani') ? 'Bot fino a 4' : 'Bot fino a 8'], [0, 'Solo giocatori']], O.bots ? 1 : 0)}${diffSeg(p)}
  </div><div class="as-pr">${weaponPick(p)}<div class="as-detail"><div class="as-k">${icon('globe')} Online</div><h2>Da 2 a 8 giocatori</h2><p>Chi crea la stanza sceglie modalità e mappa e fa da arbitro: dà il codice agli altri. Si gioca con mouse e tastiera, controller o touch.</p></div>
    <div class="as-go"><button class="btn" data-a="as-net-join">${icon('right')} Entra con un codice</button><button class="btn primary big" data-a="as-net-host">${icon('globe')} Crea una stanza</button></div>
  </div></section>`;
}
function armeria(p) {
  const L = levelOf(p.xp).lv;
  return `<section class="as-sec"><h3>Armeria · colori delle armi</h3><div class="as-skins">${SKINS.map((s) => { const open = L >= s.lv; return `<button class="as-skin ${p.skin === s.id ? 'on' : ''} ${open ? '' : 'locked'}" data-a="as-skin" data-id="${s.id}" style="--b:${s.body};--t:${s.trim};--g:${s.glow}" ${open ? '' : 'aria-disabled="true"'}><i></i><b>${esc(s.name)}</b><span>${open ? (p.skin === s.id ? 'In uso' : 'Scegli') : `${icon('lock')} Livello ${s.lv}`}</span></button>`; }).join('')}</div></section>`;
}
function options(p) {
  const o = p.opt;
  return `<section class="as-sec as-opts"><h3>Opzioni</h3><div class="as-optg">
    <div>${seg('Grafica', 'as-tier', TIERS, o.tier || 'auto')}<p class="as-hint">Alta: luce dell’ambiente, ombre morbide, occlusione, bloom e ricostruzione temporale. Media: materiali completi e nitidezza. Bassa: leggera.</p></div>
    <div>${seg('Super risoluzione', 'as-sr', SR, o.sr)}<p class="as-hint">Disegna a una risoluzione più bassa e ricostruisce l’immagine con il filtro temporale e la nitidezza: più fotogrammi al secondo.</p></div>
    <div>${seg('Campo visivo', 'as-fov', [[70, '70°'], [78, '78°'], [86, '86°'], [95, '95°']], o.fov)}</div>
    <div>${seg('Sensibilità', 'as-sens', [[0.6, 'Bassa'], [1, 'Media'], [1.5, 'Alta'], [2.2, 'Altissima']], o.sens)}</div>
    <div>${seg('Sfocatura di movimento', 'as-mb', [[0, 'No'], [1, 'Sì']], o.motionBlur ? 1 : 0)}</div>
    <div>${seg('Asse verticale', 'as-inv', [[0, 'Normale'], [1, 'Invertito']], o.invertY ? 1 : 0)}</div>
    <div>${gadgetSeg(p)}<p class="as-hint">Ricognitore, drone FPV esplosivo e disturbatore EMP nelle partite a squadre, tutti contro tutti, Bomba e sfida. Ogni 4 eliminazioni di squadra arriva un drone di sorveglianza.</p></div>
    <div>${seg('Mira assistita (controller e touch)', 'as-assist', [[1, 'Sì'], [0, 'No']], o.aimAssist ? 1 : 0)}</div>
    <div>${seg('Fuoco automatico (touch)', 'as-auto', [[1, 'Sì'], [0, 'No']], (o.autoFire ?? wantsTouch()) ? 1 : 0)}</div>
  </div></section>`;
}
function guide() {
  return `<section class="as-sec as-guide"><h3>Comandi</h3><div class="as-keys">
    <div><b>Mouse e tastiera</b><span>WASD muovi · Mouse mira · Sinistro spara · Destro mirino · Spazio salta · Ctrl/C accucciati · Maiusc corri · R ricarica · G granata · 1-4 armi · V lama · Q arma precedente · E usa · F gadget drone · T cambia gadget · B acquisti o cambio arma · Tab classifica · Esc pausa</span></div>
    <div><b>Controller</b><span>Levetta sinistra muovi (premi per correre) · destra mira · RT spara · LT mirino · A salta · B accucciati · X ricarica (tieni: usa) · Y cambia arma · LB granata · RB lama · Start pausa · Back classifica · Croce su acquisti · Croce giù gadget · click levetta destra cambia gadget</span></div>
    <div><b>Touch</b><span>Levetta a sinistra · trascina a destra per mirare · pulsanti per sparare, mirino, salto, accucciarsi, ricarica, cambio arma, granata e azione</span></div>
  </div><p class="as-hint">${icon('bulb')} Nessun sangue: chi viene colpito troppe volte esce di scena in un lampo di luce e rientra in campo.</p><p class="as-hint as-credits">Modelli 3D e texture CC0: Quaternius (Toon Shooter, Stylized Nature, Ultimate Guns e altri), Kenney, Kay Lousberg, Poly Haven. Dettagli in assets/assalto/CREDITS.md.</p></section>`;
}
function menu(p) {
  const L = levelOf(p.xp);
  const pk = packOf(p.mode);
  const panel = MENU_EXT[p.mode] ? MENU_EXT[p.mode].panel(p, UI()) : pk ? pk.panel(p, packH()) : isAl(p.mode) ? alPanel(p) : p.mode === 'conquista' ? cqPanel(p) : p.mode === 'zombi' ? zombiPanel(p) : p.mode === 'droni' ? droniPanel(p, mapPick, diffSeg) : p.mode === 'pilota' ? pilotaPanel(p) : p.mode === 'allenamento' ? rangePanel(p) : p.mode === 'sfida' ? dailyPanel(p) : p.mode === 'online' ? onlinePanel(p) : matchPanel(p);
  return `<div class="full-screen as-menu">
    ${pageHead({ back: V.from, eyebrow: 'Baso Hub · Azione', title: 'Assalto Baso', sub: 'Volpi contro Corvi in prima persona: mira, granate, ordigni e tanta tattica. Nessun sangue: chi viene colpito esce di scena.', right: `<div class="as-wallet"><div class="w-k">Livello</div><b>${L.lv}</b><div class="as-xp"><i style="width:${Math.round((L.into / L.need) * 100)}%"></i></div><div class="w-s">${L.into}/${L.need} XP · ${p.kills} eliminazioni</div></div>` })}
    <div class="as-setup">${modeCards(p)}${panel}${armeria(p)}${options(p)}${guide()}</div>${playFab(panel)}</div>`;
}
// phones: the start button sits far down the long menu, so a floating copy stays on screen
function playFab(panel) {
  const m = /<button class="btn primary big" data-a="as-play">([\s\S]*?)<\/button>/.exec(panel);
  return m ? `<button class="btn primary as-fab" data-a="as-play">${m[1]}</button>` : '';
}

// the floating copy shows only while the real button is out of sight
function watchFab() {
  const fab = document.querySelector('.as-fab'), go = document.querySelector('.as-go [data-a=as-play]');
  if (!fab || !go || !('IntersectionObserver' in window)) return;
  V.fabO?.disconnect();
  V.fabO = new IntersectionObserver((es) => { if (!fab.isConnected) { V.fabO.disconnect(); return; } fab.classList.toggle('away', es[es.length - 1].isIntersecting); }, { threshold: 0.6 });
  V.fabO.observe(go);
}

// helpers for the packs' panels and match configs (modes/menu.js)
const packH = () => ({ seg, esc, icon, diffSeg, pkSeg: (title, key, list, cur) => seg(title, `as-pk" data-k="${key}`, list, cur), wantsTouch, BOT_NAMES });

// ---- results
function results(r) {
  const net = r.online && V.room;
  let title, sub = '';
  const zb = r.mode === 'zombi' || alCoop(r.mode), alc = alCoop(r.mode);
  if (alc) { const a = alResults(r); title = a.title; sub = a.sub; }
  else if (zb) { title = `Ondata ${r.wave}`; sub = `${r.zkills} zombi sbriciolati${r.boss ? ` · ${r.boss === 1 ? 'il Domatore sconfitto' : `${r.boss} Domatori sconfitti`}` : ''}${r.newBest ? ' · nuovo record!' : r.best ? ` · record: ondata ${r.best}` : ''}`; }
  else if (r.mode === 'pilota') { const q = pilotaResult(r); title = q.title; sub = q.sub; }
  else if (r.mode === 'allenamento') { title = `${r.score} punti`; sub = `${r.hits} bersagli · precisione ${Math.round(r.acc * 100)}% · reazione ${r.react ? r.react.toFixed(2) + ' s' : '—'}${r.newBest ? ' · nuovo record!' : ''}`; }
  else if (r.winnerTeam != null) { title = r.winnerTeam < 0 ? 'Pareggio' : r.won ? 'Vittoria!' : 'Sconfitta'; sub = `${TEAMS[0].name} ${r.score[0]} – ${r.score[1]} ${TEAMS[1].name}`; }
  else { title = r.won ? 'Primo posto!' : `${r.rank}° posto`; sub = `${r.kills} eliminazioni`; }
  const pr = packOfMode(r.mode)?.results?.(r); if (pr) ({ title, sub } = pr);
  const X = MENU_EXT[r.mode]?.results(r, UI());
  if (X) ({ title, sub } = X);
  const L = levelOf(r.xpTotal || 0);
  const stats = X ? X.stats : r.mode === 'allenamento' || r.mode === 'pilota' ? '' : zb ? `<div class="as-res-stats"><div><b>${r.kills}</b><span>${alc ? 'alieni' : 'zombi'}</span></div><div><b>${r.pts || 0}</b><span>punti</span></div><div><b>${r.deaths}</b><span>volte a terra</span></div><div><b>${r.myRevives || 0}</b><span>compagni rialzati</span></div><div><b>${r.heads}</b><span>alla testa</span></div></div>` : `<div class="as-res-stats"><div><b>${r.kills}</b><span>eliminazioni</span></div><div><b>${r.deaths}</b><span>uscite di scena</span></div><div><b>${r.assists}</b><span>assist</span></div><div><b>${r.shots ? Math.round((r.hits / r.shots) * 100) : 0}%</b><span>precisione</span></div><div><b>${r.heads}</b><span>alla testa</span></div></div>`;
  const rows = X ? X.rows : r.mode === 'allenamento' || r.mode === 'pilota' ? '' : zb ? `<table class="as-res-t"><tr><th>Giocatore</th><th>${alc ? 'Alieni' : 'Zombi'}</th><th>Punti</th><th>A terra</th></tr>${r.table.map((t, i) => ({ ...t, i })).sort((a, b) => b.kills - a.kills).map((t) => `<tr class="${t.i === r.me ? 'me' : ''}"><td><i style="background:${TEAMS[0].color}"></i>${esc(r.names?.[t.i] || t.name)}${t.bot ? ' <small>bot</small>' : ''}</td><td>${t.kills}</td><td>${t.pts}</td><td>${t.deaths}</td></tr>`).join('')}</table>` : `<table class="as-res-t"><tr><th>Giocatore</th><th>E</th><th>U</th><th>A</th></tr>${r.table.map((t, i) => ({ ...t, i })).sort((a, b) => b.kills - a.kills || a.deaths - b.deaths).map((t) => `<tr class="${t.i === r.me ? 'me' : ''}"><td><i style="background:${r.winnerTeam != null ? TEAMS[t.team & 1].color : 'var(--muted)'}"></i>${esc(r.names?.[t.i] || t.name)}${t.bot ? ' <small>bot</small>' : ''}</td><td>${t.kills}</td><td>${t.deaths}</td><td>${t.assists}</td></tr>`).join('')}</table>`;
  const btns = net ? (V.room.isHost ? `<button class="btn primary" data-a="as-net-again">${icon('replay')} Rivincita</button>` : '<p>Aspetta che chi ha creato la stanza avvii la rivincita…</p>') + `<button class="btn ghost" data-a="as-net-leave">${icon('left')} Esci dalla stanza</button>`
    : `<button class="btn primary" data-a="as-retry">${icon('replay')} ${r.mode === 'allenamento' || r.mode === 'pilota' || zb ? 'Riprova' : 'Rivincita'}</button><button class="btn" data-a="as-back">${icon('left')} Menu</button><button class="btn ghost" data-a="as-hall">${icon('gamepad')} Baso Hub</button>`;
  return `<div class="as-res" role="dialog" aria-label="Risultato"><div class="as-res-card ${r.won === false ? 'lost' : ''}"><div class="as-k">${esc(modeName(r.mode))} · ${esc(r.mapName || '')}${r.online ? ' · online' : ''}</div><h2>${esc(title)}</h2><p class="as-res-sub">${esc(sub)}</p>${stats}
    <div class="as-res-xp"><span>+${r.xp} XP</span><div class="as-xp"><i style="width:${Math.round((L.into / L.need) * 100)}%"></i></div><b>Livello ${L.lv}</b>${r.levelUp ? `<em>Nuovo livello!${r.unlocked?.length ? ' Sbloccato: ' + esc(r.unlocked.join(', ')) : ''}</em>` : ''}</div>
    ${rows}<div class="as-res-btns">${btns}</div></div></div>`;
}

// ---- results into the store and the hub
function ach(st, id, name) { if (st.ach[id]) return; st.ach[id] = 1; try { report('assalto', { type: 'ach', id, name }); } catch {} }
function record(r) {
  const st = asLoad(), lv0 = levelOf(st.xp).lv;
  st.games++;
  r.xp = matchXp(r); st.xp += r.xp; r.xpTotal = st.xp;
  if (MENU_EXT[r.mode]) {
    const out = MENU_EXT[r.mode].record(r, st, ach);
    if (out?.report) try { report('assalto', out.report); } catch {}
  } else if (isAl(r.mode)) alRecord(st, r, (id, name) => ach(st, id, name));
  else if (r.mode === 'zombi') {
    const z = st.zombi, row = r.table[r.me] || {};
    r.pts = row.pts || 0; r.myRevives = row.revives || 0;
    r.newBest = r.wave > (z.best || 0); r.best = Math.max(z.best || 0, r.wave);
    z.best = r.best; z.kills = (z.kills || 0) + r.kills;
    st.kills += r.kills; st.heads += r.heads; st.shots += r.shots; st.hits += r.hits;
    if (r.daily?.zombi) { const prev = z.daily?.key === r.daily.key ? z.daily : null; z.daily = { key: r.daily.key, best: Math.max(prev?.best || 0, r.wave) }; }
    if (r.wave >= 10) ach(st, 'zw10', 'Notte lunga');
    if (r.boss > 0) ach(st, 'zboss', 'Domatore domato');
    if (r.myRevives > 0) ach(st, 'zrev', 'Mano tesa');
    if (r.kills > 0) ach(st, 'first', 'Fuori uno');
  } else if (r.mode === 'pilota') {
    recordCourse(st, r);
    if (r.done) ach(st, 'drone', 'Pilota di droni');
    if (r.medal === 1) ach(st, 'dgold', 'Oro al cronometro');
  } else if (r.mode === 'allenamento') {
    r.newBest = r.score > (st.range.best || 0);
    if (r.newBest) st.range = { best: r.score, acc: r.acc, react: r.react };
    try { report('assalto', { type: 'score', value: r.score }); } catch {}
    if (r.acc >= 0.8 && r.score >= 1500) ach(st, 'range', 'Occhio di falco');
  } else {
    st.kills += r.kills; st.deaths += r.deaths; st.heads += r.heads; st.shots += r.shots; st.hits += r.hits; st.plants += r.plants; st.defuses += r.defuses;
    if (r.won) { st.wins++; try { report('assalto', { type: 'win' }); } catch {} }
    if (r.kills > 0) ach(st, 'first', 'Fuori uno');
    if (st.heads >= 50) ach(st, 'heads', 'Mira alta');
    if (st.plants >= 5) ach(st, 'plant', 'Artificiere');
    if (r.defuses > 0) ach(st, 'defuse', 'Mani ferme');
    if (r.ace) ach(st, 'ace', 'Asso');
    if (r.mode === 'sfida' && r.daily) {
      const d = r.daily, prev = st.daily?.key === d.key ? st.daily : null;
      st.daily = { key: d.key, done: true, won: !!(r.won || prev?.won), kills: Math.max(r.kills, prev?.kills || 0) };
      if (!prev?.done) try { report('assalto', { type: 'daily' }); } catch {}
    }
  }
  packOfMode(r.mode)?.record?.(st, r, (id, name) => ach(st, id, name));
  const lv = levelOf(st.xp).lv;
  r.levelUp = lv > lv0; r.unlocked = SKINS.filter((s) => s.lv > lv0 && s.lv <= lv).map((s) => s.name);
  if (lv >= 10) ach(st, 'lv10', 'Veterano');
  asSave(st);
  return st;
}

function stopGame() { V.game?.destroy(); V.game = null; window.__assalto = null; }
function closeRoom() { for (const f of V.roomOff) f(); V.roomOff = []; try { V.room?.close(); } catch (e) { console.warn(e); } V.room = null; }
// a local match from the menu choices
function runCfg(p) {
  const touch = wantsTouch();
  const me = { name: 'Tu', primary: p.primary, skin: p.skin };
  if (MENU_EXT[p.mode]) return MENU_EXT[p.mode].runCfg(p, me, touch);
  const pk = packOf(p.mode); if (pk) return pk.run(p, packH());
  if (p.mode === 'allenamento') return { mode: 'allenamento', map: 'poligono', mapName: 'Poligono', primary: p.rangeW, players: [{ ...me, primary: p.rangeW }], touch };
  if (isAl(p.mode)) return { ...alRunCfg(p, me), touch };
  if (p.mode === 'zombi') {
    const n = Math.max(0, Math.min(3, p.zbots | 0)), d = p.zdaily ? dailyZombi() : null;
    const players = [{ ...me, team: 0 }, ...Array.from({ length: n }, (_, i) => ({ bot: true, team: 0, name: BOT_NAMES[i & 1][i >> 1] }))];
    return { mode: 'zombi', map: 'lunapark', mapName: mapInfo('lunapark').name, diff: p.diff, players, daily: d, seed: d ? d.seed : undefined, touch };
  }
  if (p.mode === 'conquista') {
    const map = cqMap(p.cqmap), n = CQ_SIZES.includes(p.cqn) ? p.cqn : 16, myTeam = p.team & 1;
    const players = [{ ...me, team: myTeam }];
    for (let i = 1; i < n; i++) { const team = i % 2 === 1 ? 1 - myTeam : myTeam, k = i >> 1; players.push({ bot: true, team, name: BOT_NAMES[team][k % 8] + (k >= 8 ? ' II' : '') }); }
    return { mode: 'conquista', map, mapName: mapInfo(map).name, diff: p.diff, players, touch };
  }
  if (p.mode === 'sfida') {
    const d = dailySpec();
    return { mode: 'sfida', map: d.map, mapName: mapInfo(d.map).name, daily: d, seed: d.seed, diff: d.diff, target: d.target, players: [me, ...Array.from({ length: d.bots }, (_, i) => ({ bot: true, name: BOT_NAMES[i & 1][i >> 1] }))], touch };
  }
  if (p.mode === 'pilota') { const c = courseById(droneOf(p).course); return { mode: 'pilota', map: c.map, mapName: mapInfo(c.map).name, course: c.id, best: droneOf(p).best[c.id] || 0, players: [{ ...me, team: 0 }], touch }; }
  const n = Math.max(2, Math.min(10, (p.bots | 0) + 1)), teams = p.mode !== 'tutti';
  const myTeam = p.team | 0;
  const players = [{ ...me, team: myTeam }];
  for (let i = 1; i < n; i++) { const team = teams ? (i % 2 === 1 ? 1 - myTeam : myTeam) : i; players.push({ bot: true, team, name: BOT_NAMES[team & 1][(i >> 1) % 8] }); }
  // the sim assigns teams by index when unset: give the explicit ones
  const tg = p.mode === 'bomba' ? (p.target && [3, 5, 8].includes(p.target) ? p.target : 5) : p.target && p.target >= 10 && (teams ? [20, 40, 60] : [10, 20, 30]).includes(p.target) ? p.target : teams ? 40 : 20;
  return { mode: p.mode, map: p.map, mapName: mapInfo(p.map).name, diff: p.diff, target: tg, players, touch, gadgets: p.opt.gadgets !== false };
}
function play(run) { stopGame(); V.run = run; V.playing = true; V.result = null; App.refresh(); }

// ---- online
function onlineCfg(room) {
  const p = asLoad(), O = p.online, seats = room.seats.filter((s) => s.connected).sort((a, b) => a.seat - b.seat).slice(0, 8);
  const order = seats.map((s) => s.seat), names = seats.map((s) => String(s.name || '').slice(0, 16) || `Giocatore ${s.seat + 1}`);
  const mode = NET_MODES.includes(O.mode) ? O.mode : 'squadre';
  const pm = packOfMode(mode); if (pm) return pm.net(mode, order, names, p);
  if (mode === 'zombi') { order.length = Math.min(order.length, 4); names.length = order.length; }
  const X = MENU_EXT[mode]?.onlineCfg(p, order, names);
  if (X) return { game: 'assalto', mode, diff: p.diff, order, names, seed: (Date.now() & 0xffffff) + 11, ...X };
  const ao = isAl(mode) ? alOnlineCfg(p, mode, order, names) : null;
  const total = O.bots ? (ao ? ao.total : mode === 'tutti' ? 6 : mode === 'zombi' ? 4 : mode === 'conquista' ? 16 : 8) : order.length;
  let k = 0;
  while (order.length < total) { const team = order.length % 2; order.push(-1); names.push(BOT_NAMES[team][k++ % 8]); }
  return { game: 'assalto', mode, map: ao ? ao.map : mode === 'zombi' ? 'lunapark' : mode === 'conquista' ? cqMap(p.cqmap) : MAPS.some((m) => m.id === p.map) ? p.map : 'porto', mission: ao?.mission, diff: p.diff, order, names, target: mode === 'bomba' ? 5 : mode === 'tutti' ? 20 : 40, seed: (Date.now() & 0xffffff) + 11, gadgets: mode !== 'conquista' && p.opt.gadgets !== false };   // Conquista: vehicles, no drone gadgets (as offline)
}
function startOnline(room, cfg) {
  const me = Array.isArray(cfg?.order) ? cfg.order.indexOf(room.mySeat) : -1;
  if (me < 0 || cfg.game !== 'assalto' || cfg.order.length < 2 || cfg.order.length > (MENU_EXT[cfg.mode]?.maxPlayers || (cfg.mode === 'conquista' ? 24 : 16))) { App.toast('Stanza non valida', 'Questa stanza non è una partita di Assalto Baso.', 'bad'); closeRoom(); V.playing = false; App.refresh(); return; }
  stopGame();
  const p = asLoad(), mode = NET_MODES.includes(cfg.mode) ? cfg.mode : 'squadre', pm = PACK_MODES[mode], map = MENU_EXT[mode] ? MENU_EXT[mode].map : pm ? pm.map : isAl(mode) ? (['cittadella', 'astronave'].includes(cfg.map) ? cfg.map : 'cittadella') : mode === 'zombi' ? 'lunapark' : mode === 'conquista' ? cqMap(cfg.map) : MAPS.some((m) => m.id === cfg.map) ? cfg.map : 'porto';
  const players = cfg.order.map((seat, i) => ({ name: cfg.names?.[i] || `Giocatore ${i + 1}`, bot: seat < 0, team: Array.isArray(cfg.teams) ? cfg.teams[i] | 0 : mode === 'tutti' ? i : mode === 'zombi' || alCoop(mode) ? 0 : i % 2, primary: i === me ? p.primary : 'grifone', skin: i === me ? p.skin : 'base' }));
  V.run = { mode, map, gadgets: cfg.gadgets !== false, mission: isAl(mode) && cfg.mission != null ? cfg.mission | 0 : undefined, mapName: pm ? pm.mapName : mapInfo(map).name, diff: DIFFS[cfg.diff] ? cfg.diff : 'veterano', target: cfg.target | 0 || undefined, seed: cfg.seed | 0, players, ext: MENU_EXT[mode] ? cfg.ext : undefined, touch: wantsTouch(), net: { role: room.isHost ? 'host' : 'guest', room, me, order: cfg.order, names: cfg.names } };
  V.playing = true; V.result = null;
  try { sfx.ok?.(); } catch {}
  if (App.cur === 'assalto') App.refresh();
}
function playOnline(room, cfg) {
  if (V.room !== room) {
    closeRoom(); V.room = room;
    V.roomOff.push(room.on('start', (c) => { if (V.room === room) startOnline(room, c); }));
    V.roomOff.push(room.on('closed', (why) => {
      if (V.room !== room) return;
      V.room = null;
      if (V.playing && !V.result) {
        V.game?.togglePause?.(true);
        const ov = document.getElementById('as-over');
        if (ov) ov.innerHTML = `<div class="as-pause" role="dialog" aria-label="Stanza chiusa"><h2>Partita interrotta</h2><p>${esc(why === 'host-left' ? 'Chi ha creato la stanza l’ha chiusa.' : why === 'lost' ? 'Collegamento perso.' : 'La stanza è stata chiusa.')}</p><button class="btn primary" data-a="as-net-leave">${icon('left')} Menu di Assalto</button></div>`;
      } else App.toast('Stanza chiusa', 'La stanza online non è più aperta.', 'bad');
    }));
  }
  startOnline(room, cfg);
}
async function lobby(mode, extra = {}) {
  const { openLobby } = await import('../net/lobby.js');
  const p = asLoad(), zb = p.online.mode === 'zombi', pm = PACK_MODES[p.online.mode], X = MENU_EXT[p.online.mode], M = X ? mapInfo(X.map) : pm ? { name: pm.mapName } : mapInfo(zb ? 'lunapark' : p.online.mode === 'conquista' ? cqMap(p.cqmap) : p.map), mm = MODES[p.online.mode] || pm || MODES.squadre, al = isAl(p.online.mode);
  const what = al ? alOnlineLabel(p, p.online.mode) : `${mm.short || mm.name} · ${M.name}`, max = X ? X.netMax : al ? alMax(p.online.mode) : pm ? pm.players[1] : zb ? 4 : 8;
  openLobby({
    game: 'assalto', title: 'Assalto Baso online', sub: mode === 'host' ? `${what} · da 2 a ${max} giocatori${p.online.bots ? ', i posti vuoti li giocano i bot' : ''}.` : 'Sparatutto tattico da 2 a 8, ognuno sul suo dispositivo.',
    max: mode === 'host' ? max : 8, min: 2, fast: true, meta: { what }, mode, ...extra,
    startCfg: (room) => onlineCfg(room), onStart: (room, cfg) => playOnline(room, cfg),
  });
}
const pauseHtml = (net, host) => net
  ? `<div class="as-pause" role="dialog" aria-label="Pausa"><h2>Pausa</h2><p>Online la partita non si ferma: resti fermo finché non riprendi.</p><button class="btn primary" data-a="as-resume">${icon('play')} Riprendi</button><button class="btn ghost" data-a="as-net-leave">${icon('left')} ${host ? 'Chiudi la stanza' : 'Esci dalla stanza'}</button></div>`
  : `<div class="as-pause" role="dialog" aria-label="Pausa"><h2>Pausa</h2><button class="btn primary" data-a="as-resume">${icon('play')} Riprendi</button><button class="btn" data-a="as-restart">${icon('replay')} Ricomincia</button><button class="btn ghost" data-a="as-quit">${icon('left')} Esci</button><p class="as-hint">Clicca sul campo per catturare il mouse. Tab: classifica · B: acquisti</p></div>`;

const setOpt = (k, v) => { const p = asLoad(); p.opt[k] = v; asSave(p); App.refresh(); };
registerScreen({
  id: 'assalto', full: true,
  render(params) {
    if (params?.from) V.from = params.from;
    if (params?.join) { V.join = { code: params.join, local: !!params.local }; delete params.join; delete params.local; stopGame(); closeRoom(); V.playing = false; const p = asLoad(); p.mode = 'online'; asSave(p); }
    if (params?.mode && !V.playing) {
      const p = asLoad(); if (MENU.some((m) => m.id === params.mode) || isAl(params.mode)) p.mode = params.mode; else if (PACK_MODES[params.mode]) { p.mode = PACK_MODES[params.mode].pack; (p.pk ||= {})[`${p.mode}.mode`] = params.mode; } asSave(p);
      if (params.quick && !V.quickDone && p.mode !== 'online') { V.quickDone = true; V.run = runCfg(p); V.playing = true; V.result = null; }
      delete params.mode; delete params.quick;
    }
    if (V.playing) return `<div class="as-stage dz-root" id="as-stage"><div class="as-root" id="as-root"><div class="as-loading">Si carica il campo…</div></div><div class="as-over" id="as-over"></div></div>`;
    return menu(asLoad());
  },
  async mount() {
    startOrient();
    if (V.join && !V.playing) { const j = V.join; V.join = null; lobby('join', { code: j.code, local: j.local }); return; }
    if (!V.playing) { requestAnimationFrame(() => document.querySelector('.as-go .btn.primary')?.focus({ preventScroll: true })); watchFab(); return; }
    const root = document.getElementById('as-root'), run = V.run;
    const { AssaltoGame } = await import('../assalto/game.js');
    if (!V.playing || !root?.isConnected || V.run !== run) return;
    const s = getSettings(), p = asLoad(), o = p.opt;
    const tier = o.tier && o.tier !== 'auto' ? o.tier : gfxTier();
    const touch = run.touch ?? wantsTouch();
    const g = V.game = new AssaltoGame(root, {
      ...run, tier, sr: o.sr, motionBlur: !!o.motionBlur, fov: o.fov, sens: o.sens, padSens: o.padSens, invertY: o.invertY, aimAssist: o.aimAssist,
      autoFire: o.autoFire ?? touch, touchUI: touch, sound: s.sound !== false, preserve: !!navigator.webdriver || /[?&]shot\b/.test(location.search), noLock: /[?&]nolock\b/.test(location.search),
      onPause: (on) => {
        const ov = document.getElementById('as-over'); if (!ov || V.result) return;
        ov.innerHTML = on ? pauseHtml(!!run.net, run.net?.role === 'host') : '';
        if (on) requestAnimationFrame(() => ov.querySelector('.btn')?.focus());
      },
      onEnd: (r) => {
        record(r); V.result = r;
        const ov = document.getElementById('as-over'); if (!ov || !V.playing || V.result !== r) return;
        ov.innerHTML = results(r);
        try { r.won ? sfx.win() : sfx.ok(); } catch {}
        requestAnimationFrame(() => ov.querySelector('.btn.primary, .btn')?.focus({ preventScroll: true }));
      },
    });
    window.__assalto = { game: g, get sim() { return g.sim; }, get hold() { return g.hold; }, set hold(v) { g.hold = v; }, step: (dt) => g.step(dt), render: () => g.render() };
    try { await g.start(); } catch (e) { console.error(e); root.innerHTML = `<div class="as-loading">Impossibile avviare il gioco: ${esc(e.message || String(e))}<br><button class="btn mt16" data-a="as-back">Indietro</button></div>`; }
  },
  unmount() { stopOrient(); stopGame(); closeRoom(); V.playing = false; V.quickDone = false; V.result = null; },
  actions: {
    'as-mode'(el) { const p = asLoad(); p.mode = el.dataset.id; asSave(p); App.refresh(); },
    'as-map'(el) { const p = asLoad(); p.map = el.dataset.id; asSave(p); App.refresh(); },
    'as-diff'(el) { const p = asLoad(); p.diff = el.dataset.id; asSave(p); App.refresh(); },
    'as-bots'(el) { const p = asLoad(); p.bots = +el.dataset.id - 1; asSave(p); App.refresh(); },
    'as-target'(el) { const p = asLoad(); p.target = +el.dataset.id; asSave(p); App.refresh(); },
    'as-cqmap'(el) { const p = asLoad(); p.cqmap = el.dataset.id; asSave(p); App.refresh(); },
    'as-cqn'(el) { const p = asLoad(); p.cqn = +el.dataset.id; asSave(p); App.refresh(); },
    'as-team'(el) { const p = asLoad(); p.team = +el.dataset.id; asSave(p); App.refresh(); },
    'as-prim'(el) { const p = asLoad(); p.primary = el.dataset.id; asSave(p); App.refresh(); },
    'as-rangew'(el) { const p = asLoad(); p.rangeW = el.dataset.id; asSave(p); App.refresh(); },
    'as-skin'(el) { const p = asLoad(), s = SKINS.find((x) => x.id === el.dataset.id); if (!s) return; if (levelOf(p.xp).lv < s.lv) { App.toast('Colore bloccato', `Si sblocca al livello ${s.lv}.`, 'bad'); return; } p.skin = s.id; asSave(p); App.refresh(); },
    'as-tier'(el) { setOpt('tier', el.dataset.id); },
    'as-sr'(el) { setOpt('sr', el.dataset.id); },
    'as-fov'(el) { setOpt('fov', +el.dataset.id); },
    'as-sens'(el) { setOpt('sens', +el.dataset.id); },
    'as-mb'(el) { setOpt('motionBlur', el.dataset.id === '1'); },
    'as-inv'(el) { setOpt('invertY', el.dataset.id === '1'); },
    'as-assist'(el) { setOpt('aimAssist', el.dataset.id === '1'); },
    'as-auto'(el) { setOpt('autoFire', el.dataset.id === '1'); },
    'as-gadgets'(el) { setOpt('gadgets', el.dataset.id === '1'); },
    'as-course'(el) { const p = asLoad(); p.drone = { ...droneOf(p), course: el.dataset.id }; asSave(p); App.refresh(); },
    'as-al-sub'(el) { const p = asLoad(); p.mode = el.dataset.id; asSave(p); App.refresh(); },
    'as-al-map'(el) { asSave(alSet(asLoad(), 'map', el.dataset.id)); App.refresh(); },
    'as-al-bots'(el) { asSave(alSet(asLoad(), 'bots', +el.dataset.id)); App.refresh(); },
    'as-al-side'(el) { asSave(alSet(asLoad(), 'side', +el.dataset.id)); App.refresh(); },
    'as-al-mi'(el) { const p = asLoad(); if (+el.dataset.id > alState(p).done) { App.toast('Missione bloccata', 'Completa prima la missione precedente.', 'bad'); return; } asSave(alSet(p, 'mi', +el.dataset.id)); App.refresh(); },
    'as-zbots'(el) { const p = asLoad(); p.zbots = +el.dataset.id; asSave(p); App.refresh(); },
    'as-zdaily'(el) { const p = asLoad(); p.zdaily = el.dataset.id === '1'; asSave(p); App.refresh(); },
    'as-pk'(el) { const p = asLoad(), v = el.dataset.id; (p.pk ||= {})[el.dataset.k] = /^-?\d+$/.test(v) ? +v : v; asSave(p); App.refresh(); },
    'as-net-mode'(el) { const p = asLoad(); p.online.mode = el.dataset.id; asSave(p); App.refresh(); },
    'as-net-bots'(el) { const p = asLoad(); p.online.bots = el.dataset.id === '1'; asSave(p); App.refresh(); },
    'as-play'() { const p = asLoad(); if (p.mode === 'online') { lobby('host'); return; } play(runCfg(p)); },
    'as-resume'() { V.game?.togglePause(false); },
    'as-restart'() { play({ ...V.run, seed: V.run.daily ? V.run.seed : undefined }); },
    'as-retry'() { play({ ...V.run, seed: V.run.daily ? V.run.seed : undefined }); },
    'as-quit'() { stopGame(); V.playing = false; App.refresh(); },
    'as-back'() { stopGame(); V.playing = false; App.refresh(); },
    'as-hall'() { stopGame(); V.playing = false; App.go('launcher'); },
    'as-net-host'() { lobby('host'); },
    'as-net-join'() { lobby('choose', { canHost: false }); },
    'as-net-again'() { if (V.room?.isHost) V.room.start(onlineCfg(V.room)); },
    'as-net-leave'() { stopGame(); closeRoom(); V.playing = false; V.result = null; App.refresh(); },
    ...Object.assign({}, ...Object.values(MENU_EXT).map((x) => x.actions?.(asLoad, asSave, () => App.refresh()) || {})),
  },
});
export { mmss };
