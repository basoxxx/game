// Cometa — menu (Gioca: campaign, skirmish vs bots, survival, the daily, 2 players split screen · Hangar: hull,
// livery, difficulty · Comandi), the live sortie, pause and results.
import { App, registerScreen } from '../app.js';
import { icon } from '../ui/icons.js';
import { esc, pageHead } from '../ui/dom.js';
import { sfx, music } from '../ui/audio.js';
import { getSettings } from '../engine/state.js';
import { gfxTier } from '../ui/quality.js';
import { report } from '../platform/progress.js';
import { cmLoad, cmSave } from '../cometa/store.js';
import { MISSIONS, HULLS, HULL_IDS, FOES, FOE_IDS, PAINTS, DIFFS, SKIES, SKIRMISH, SEAT_COLORS, dailySpec, totalStars, hullOpen, missionOpen, starRules } from '../cometa/meta.js';
import { DEVICES, devName, defaultSeats, isTouch } from '../cometa/input.js';
import '../cometa/cometa.css';

const V = { playing: false, game: null, from: 'launcher', tab: 'gioca', mode: 'home', run: null, quickDone: false, result: null };
const fmt = (n) => Math.round(n || 0).toLocaleString('it-IT');
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const starsHtml = (n, max = 3) => `<span class="cm-stars">${Array.from({ length: max }, (_, i) => `<i class="${i < n ? 'on' : ''}">★</i>`).join('')}</span>`;
const nextMission = (p) => { const i = MISSIONS.findIndex((m, k) => missionOpen(p, k) && !p.stars[m.id]); return MISSIONS[i >= 0 ? i : MISSIONS.length - 1]; };
const TYPE_NAME = { sweep: 'Pattugliamento', escort: 'Scorta', intercept: 'Intercettazione', assault: 'Assalto', boss: 'Nave capitale' };
const CHAPTERS = ['La fascia', 'Il convoglio', 'La nebbia', 'La riscossa'];

// a fighter seen from above-behind (SVG): the hull outline in the chosen livery
function shipSvg(hull = 'rondine', paint = 'cometa', w = 200) {
  const P = PAINTS.find((x) => x.id === paint) || PAINTS[0], c = P.c, s = P.s;
  const body = hull === 'falco'
    ? `<path d="M100 8 L108 70 L176 104 L176 112 L108 104 L104 128 L96 128 L92 104 L24 112 L24 104 L92 70 Z" fill="${c}"/><rect x="168" y="100" width="8" height="12" fill="#ffd23f"/><rect x="24" y="100" width="8" height="12" fill="#ffd23f"/>`
    : hull === 'testuggine'
      ? `<path d="M84 18 L116 18 L124 60 L168 66 L170 116 L124 120 L118 132 L82 132 L76 120 L30 116 L32 66 L76 60 Z" fill="${c}"/><rect x="150" y="96" width="20" height="6" fill="#3dffb0"/><rect x="30" y="96" width="20" height="6" fill="#3dffb0"/>`
      : `<path d="M100 6 L110 52 L172 98 L176 112 L150 108 L112 112 L108 132 L92 132 L88 112 L50 108 L24 112 L28 98 L90 52 Z" fill="${c}"/><path d="M164 92 L176 112 L160 110 Z" fill="#36c8ff"/><path d="M36 92 L24 112 L40 110 Z" fill="#36c8ff"/>`;
  return `<svg class="cm-ship" viewBox="0 0 200 150" width="${w}" aria-hidden="true"><defs><radialGradient id="cmfl" cx=".5" cy="0" r="1"><stop offset="0" stop-color="#bfe9ff"/><stop offset=".4" stop-color="#36c8ff" stop-opacity=".7"/><stop offset="1" stop-color="#36c8ff" stop-opacity="0"/></radialGradient></defs>
    <ellipse cx="100" cy="146" rx="20" ry="18" fill="url(#cmfl)"/>${body}<path d="M100 30 L106 70 L94 70 Z" fill="#7fe8ff" opacity=".9"/><path d="M100 70 L100 128" stroke="${s}" stroke-width="3" opacity=".7"/></svg>`;
}
function head(p) {
  return `<div class="cm-wallet"><div class="w-k">Squadriglia Cometa</div><b>${icon('star')} ${totalStars(p)}/${MISSIONS.length * 3}</b><div class="w-s">${p.games} sortite · ${fmt(p.kills)} Corsari abbattuti</div></div>`;
}
const TABS = [['gioca', 'play', 'Gioca'], ['hangar', 'wrench', 'Hangar'], ['comandi', 'gamepad', 'Comandi']];
function menu(p) {
  const tab = TABS.some((t) => t[0] === V.tab) ? V.tab : 'gioca';
  const body = tab === 'hangar' ? hangar(p) : tab === 'comandi' ? comandi(p) : gioca(p);
  return `<div class="full-screen cm-menu">
    ${pageHead({ back: V.from, eyebrow: 'Baso Hub · Azione', title: 'Cometa', sub: 'Duelli spaziali in terza persona: la Squadriglia Cometa contro i Corsari della Nube, tra asteroidi, convogli e navi capitali.', right: head(p) })}
    <nav class="cm-tabs" role="tablist">${TABS.map(([id, ic, n]) => `<button role="tab" class="${tab === id ? 'on' : ''}" data-a="cm-tab" data-id="${id}">${icon(ic)} ${n}</button>`).join('')}</nav>
    <div class="cm-body">${body}</div>
  </div>`;
}
function backBar(title) { return `<div class="cm-back"><button class="btn ghost" data-a="cm-mode" data-id="home">${icon('left')} Modalità</button><h2>${title}</h2></div>`; }

// ───────── Gioca
function gioca(p) {
  if (V.mode === 'campagna') return campagna(p);
  if (V.mode === 'schermaglia') return schermaglia(p);
  if (V.mode === 'sopravvivenza') return sopravvivenza(p);
  if (V.mode === 'duo') return duo(p);
  const nm = nextMission(p), d = dailySpec(), dd = p.daily?.key === d.key ? p.daily : null;
  return `<section class="cm-hero" style="--a:${SKIES[nm.sky].b}">
      <div class="cm-hero-art">${shipSvg(hullOpen(p, p.hull) ? p.hull : 'rondine', p.paint, 230)}</div>
      <div class="cm-hero-b"><div class="cm-k">${icon('flag')} Campagna · ${totalStars(p)}/54 ${icon('star')}</div><h2>Missione ${nm.id}: ${esc(nm.name)}</h2><p>${esc(TYPE_NAME[nm.type])} · ${esc(SKIES[nm.sky].name)} · ${esc(nm.brief)}</p>
      <div class="cm-hero-btns"><button class="btn primary big" data-a="cm-go-mission" data-id="${nm.id}">${icon('play')} Decolla: missione ${nm.id}</button><button class="btn" data-a="cm-mode" data-id="campagna">${icon('map')} Tutte le missioni</button></div></div>
    </section>
    <section class="cm-daily" style="--a:${SKIES[d.sky].b}"><div class="cm-daily-t"><div class="cm-k">${icon('calendar')} Sfida del giorno · ${esc(new Date().toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' }))}</div>
      <b>${esc(SKIES[d.sky].name)} · ${esc(HULLS[d.hull].name)} · ${esc(d.twist.name)}</b><span>${esc(d.twist.desc)}. ${d.waves} ondate, uguali per tutti. ${dd?.done ? `Il tuo record di oggi: <em>${fmt(dd.best)}</em>` : '<em>Nuova!</em>'}</span></div>
      <button class="btn primary" data-a="cm-daily">${icon('play')} ${dd?.done ? 'Riprova' : 'Gioca'}</button></section>
    <h3 class="cm-h">Modalità</h3>
    <div class="cm-modes">
      <div class="cm-mode-c" data-a="cm-mode" data-id="campagna" tabindex="0">${icon('flag')}<b>Campagna</b><span>18 sortite: scorte, intercettazioni, assalti e navi capitali, fino alla doppia corazzata. 3 stelle ciascuna.</span><em>${Object.values(p.stars).filter(Boolean).length}/18 completate</em></div>
      <div class="cm-mode-c" data-a="cm-mode" data-id="schermaglia" tabindex="0">${icon('burst')}<b>Schermaglia</b><span>Contro i piloti robot: tutti contro tutti o a squadre.</span><em>${p.sk.wins} vittorie</em></div>
      <div class="cm-mode-c" data-a="cm-mode" data-id="sopravvivenza" tabindex="0">${icon('shield')}<b>Sopravvivenza</b><span>Ondate infinite di Corsari, sempre più cattive.</span><em>${p.best.waves ? `Record: ${p.best.waves} ondate` : 'Nessun record'}</em></div>
      <div class="cm-mode-c" data-a="cm-mode" data-id="duo" tabindex="0">${icon('users')}<b>2 giocatori</b><span>Schermo diviso: insieme contro i Corsari o in duello.</span><em>Locale</em></div>
    </div>
    <h3 class="cm-h">I Corsari della Nube</h3>
    <div class="cm-bestiary">${FOE_IDS.map((t) => `<div class="cm-be" style="--c:${FOES[t].color}"><i></i><div><b>${esc(FOES[t].name)}</b><span>${esc(FOES[t].desc)}</span></div></div>`).join('')}
      <div class="cm-be" style="--c:#ff7a3d"><i></i><div><b>Navi capitali</b><span>Torrette, generatori di scudi, motori e hangar: distruggili uno a uno.</span></div></div></div>`;
}
function loadout(p) {
  return `<div class="cm-load"><h3>Caccia</h3><div class="cm-chips">${HULL_IDS.map((id) => { const H = HULLS[id], o = hullOpen(p, id); return `<button class="cm-chip ${p.hull === id ? 'on' : ''} ${o ? '' : 'locked'}" data-a="cm-hull" data-id="${id}"><b>${esc(H.name)}</b><span>${o ? esc(H.desc) : `${icon('lock')} ${H.stars} ${icon('star')}`}</span></button>`; }).join('')}</div>
    <h3>Difficoltà</h3><div class="cm-seg">${Object.entries(DIFFS).map(([id, d]) => `<button class="${p.diff === id ? 'on' : ''}" data-a="cm-diff" data-id="${id}">${d.name}</button>`).join('')}</div></div>`;
}
function campagna(p) {
  const sel = MISSIONS.find((m) => m.id === p.mission) || MISSIONS[0], si = MISSIONS.indexOf(sel), open = missionOpen(p, si);
  const ch = [0, 1, 2, 3].map((c) => `<div class="cm-chap"><div class="cm-chap-h">Capitolo ${c + 1} · ${CHAPTERS[c]}</div><div class="cm-ms">${MISSIONS.slice(c * 4, c === 3 ? 18 : c * 4 + 4).map((m) => { const i = MISSIONS.indexOf(m), o = missionOpen(p, i), st = p.stars[m.id] || 0; return `<div class="cm-m ${m.id === sel.id ? 'on' : ''} ${o ? '' : 'locked'} ${m.type === 'boss' ? 'boss' : ''}" data-a="cm-mission" data-id="${m.id}" tabindex="0" style="--a:${SKIES[m.sky].b}"><em>${m.id}</em><b>${esc(m.name)}</b><span>${o ? esc(TYPE_NAME[m.type]) : `${icon('lock')} bloccata`}</span>${starsHtml(st)}</div>`; }).join('')}</div></div>`).join('');
  const foes = [...new Set(sel.waves.flatMap((w) => w.e.map(([k]) => k)))];
  return `${backBar('Campagna')}<div class="cm-camp"><div class="cm-camp-l">${ch}</div>
    <aside class="cm-brief" style="--a:${SKIES[sel.sky].b}"><div class="cm-k">Missione ${sel.id} · ${esc(TYPE_NAME[sel.type])} · ${esc(SKIES[sel.sky].name)}</div><h2>${esc(sel.name)}</h2>
      <p>${esc(sel.brief)}</p><p class="cm-tip">${icon('bulb')} ${esc(sel.tip)}</p>
      <ul class="cm-crit">${starRules(sel).map((t) => `<li>${starsHtml(1, 1)} ${esc(t)}</li>`).join('')}</ul>
      <div class="cm-enemies">${foes.map((t) => `<i style="--c:${FOES[t].color}">${esc(FOES[t].name)}</i>`).join('')}${sel.boss ? '<i style="--c:#ff7a3d">Nave capitale</i>' : ''}${sel.allies ? `<i style="--c:#7fc8ff">${sel.allies} gregar${sel.allies > 1 ? 'i' : 'io'}</i>` : ''}</div>
      ${p.mbest[sel.id] ? `<div class="cm-rec">Record: ${fmt(p.mbest[sel.id])} punti · ${starsHtml(p.stars[sel.id] || 0)}</div>` : ''}
      ${loadout(p)}
      <div class="cm-go"><button class="btn primary big" data-a="cm-go-mission" data-id="${sel.id}" ${open ? '' : 'disabled'}>${icon('play')} ${open ? 'Decolla' : 'Bloccata'}</button></div>
    </aside></div>`;
}
function schermaglia(p) {
  const K = p.skirmish;
  return `${backBar('Schermaglia')}<p class="cm-lead">Un campo di asteroidi, piloti robot e tanti abbattimenti. Chi viene abbattuto rientra dopo 3 secondi. Vince il primo a ${SKIRMISH[K.kind].limit} (o il migliore dopo 5 minuti).</p>
    <h3 class="cm-h">Formula</h3><div class="cm-seg">${Object.entries(SKIRMISH).map(([id, s]) => `<button class="${K.kind === id ? 'on' : ''}" data-a="cm-sk" data-k="kind" data-id="${id}">${s.name}</button>`).join('')}</div>
    <h3 class="cm-h">Caccia in campo</h3><div class="cm-seg">${[4, 6, 8].map((n) => `<button class="${K.ships === n ? 'on' : ''}" data-a="cm-sk" data-k="ships" data-id="${n}">${n} caccia</button>`).join('')}</div>
    ${loadout(p)}
    <div class="cm-go"><span class="muted">${p.sk.games ? `${p.sk.wins} vittorie su ${p.sk.games} · ${fmt(p.sk.kills)} abbattimenti` : 'I robot usano i tre caccia della Squadriglia.'}</span><button class="btn primary big" data-a="cm-go-sk">${icon('play')} Decolla</button></div>`;
}
function sopravvivenza(p) {
  return `${backBar('Sopravvivenza')}<p class="cm-lead">Ondate infinite di Corsari: intercettori dalla seconda, bombardieri ogni quattro, un asso ogni cinque. Tra un’ondata e l’altra lo scafo si ripara e i missili si ricaricano. Hai tre caccia.</p>
    <div class="cm-recbox">${icon('trophy')} ${p.best.waves ? `Record: <b>${p.best.waves} ondate</b> · ${fmt(p.best.score)} punti` : 'Nessun record: è il momento di farlo.'}</div>
    ${loadout(p)}
    <div class="cm-go"><button class="btn primary big" data-a="cm-go-surv">${icon('play')} Decolla</button></div>`;
}
const DUO_MODES = [['schermaglia', 'Insieme contro i robot', 'Voi due in squadra contro i piloti robot.'], ['duello', 'Duello', 'Tutti contro tutti: voi due e quattro robot.'], ['sopravvivenza', 'Sopravvivenza', 'Ondate infinite, schiena contro schiena.'], ['campagna', 'Missione', 'Una missione della campagna, in due.']];
function duoSeats(p) { const s = p.duo.seats; return Array.isArray(s) && s.length === 2 ? s : defaultSeats(2); }
function duo(p) {
  const D = p.duo, seats = duoSeats(p), touch = isTouch() && !navigator.getGamepads?.()?.some?.(Boolean);
  return `${backBar('2 giocatori')}<p class="cm-lead">Schermo diviso: affiancati in orizzontale, uno sopra l’altro in verticale. Servono due controller, oppure tastiera e mouse più un controller, oppure due giocatori sulla stessa tastiera.</p>
    ${touch ? `<p class="cm-warn">${icon('alert')} Su questo dispositivo serve almeno un controller o una tastiera per il secondo pilota.</p>` : ''}
    <h3 class="cm-h">Partita</h3><div class="cm-seg">${DUO_MODES.map(([id, n]) => `<button class="${D.mode === id ? 'on' : ''}" data-a="cm-duo-mode" data-id="${id}">${n}</button>`).join('')}</div>
    <p class="muted">${esc(DUO_MODES.find((x) => x[0] === D.mode)?.[2] || '')}</p>
    ${D.mode === 'campagna' ? `<div class="cm-chips">${MISSIONS.map((m, i) => (missionOpen(p, i) ? `<button class="cm-chip small ${p.mission === m.id ? 'on' : ''}" data-a="cm-mission" data-id="${m.id}"><b>${m.id}. ${esc(m.name)}</b><span>${esc(TYPE_NAME[m.type])}</span></button>` : '')).join('')}</div>` : ''}
    <div class="cm-seats">${seats.map((d, i) => `<div class="cm-seat" style="--c:${SEAT_COLORS[i]}"><div class="cm-seat-h"><b>G${i + 1}</b>${shipSvg(D.hulls[i], D.paints[i], 80)}</div>
      <label>Comandi</label><div class="cm-cyc"><button data-a="cm-seat" data-i="${i}" data-d="-1" aria-label="Precedente">${icon('left')}</button><span>${esc(devName(d))}</span><button data-a="cm-seat" data-i="${i}" data-d="1" aria-label="Successivo">${icon('right')}</button></div>
      <small>${esc(DEVICES.find((x) => x.id === d)?.hint || '')}</small>
      <label>Caccia</label><div class="cm-seg small">${HULL_IDS.filter((h) => hullOpen(p, h)).map((h) => `<button class="${D.hulls[i] === h ? 'on' : ''}" data-a="cm-seat-hull" data-i="${i}" data-id="${h}">${HULLS[h].name}</button>`).join('')}</div>
      <label>Livrea</label><div class="cm-sw">${PAINTS.map((q) => `<button class="${D.paints[i] === q.id ? 'on' : ''}" data-a="cm-seat-paint" data-i="${i}" data-id="${q.id}" title="${esc(q.name)}" style="background:linear-gradient(135deg,${q.c} 60%,${q.s} 60%)"></button>`).join('')}</div></div>`).join('')}</div>
    <div class="cm-go"><button class="btn primary big" data-a="cm-go-duo">${icon('play')} Decollate</button></div>`;
}
// ───────── Hangar
function hangar(p) {
  const h = hullOpen(p, p.hull) ? p.hull : 'rondine', H = HULLS[h];
  const bar = (k, v, max) => `<div class="cm-stat"><span>${k}</span><i><i style="width:${Math.round((v / max) * 100)}%"></i></i></div>`;
  return `<div class="cm-hangar"><div class="cm-hangar-prev">${shipSvg(h, p.paint, 280)}<div class="cm-k">${esc(H.name)} · livrea ${esc(PAINTS.find((x) => x.id === p.paint)?.name || '')}</div>
      ${bar('Scafo', H.hp, 150)}${bar('Scudi', H.sh, 90)}${bar('Velocità', H.boost, 138)}${bar('Virata', H.turn, 2.25)}${bar('Fuoco', H.rate * H.dmg, 66)}${bar('Missili', H.missiles, 6)}</div>
    <div>${loadout(p)}<h3>Livrea</h3><div class="cm-paints">${PAINTS.map((q) => `<button class="cm-paint ${p.paint === q.id ? 'on' : ''}" data-a="cm-paint" data-id="${q.id}"><i style="background:linear-gradient(135deg,${q.c} 60%,${q.s} 60%)"></i><b>${esc(q.name)}</b></button>`).join('')}</div>
      <h3>Comandi di volo</h3><div class="cm-seg"><button class="${p.opt.invertY ? '' : 'on'}" data-a="cm-opt" data-k="invertY" data-v="0">Su = cabra</button><button class="${p.opt.invertY ? 'on' : ''}" data-a="cm-opt" data-k="invertY" data-v="1">Asse Y invertito</button></div>
      <p class="muted cm-note">I caccia si sbloccano con le stelle della campagna: Falco a ${HULLS.falco.stars}, Testuggine a ${HULLS.testuggine.stars}.</p></div></div>`;
}
function comandi() {
  return `<div class="cm-help">
    <div><h3>Tastiera e mouse</h3><ul class="cm-keys"><li><kbd>Mouse</kbd> guida: sposta il cursore dal centro, come una cloche</li><li><kbd>Clic</kbd> cannoni · <kbd>clic destro</kbd> tieni per agganciare, rilascia per il missile</li><li><kbd>Spazio</kbd> / <kbd>Shift</kbd> turbo · <kbd>W</kbd> / <kbd>S</kbd> accelera e frena</li><li><kbd>Q</kbd> / <kbd>E</kbd> rollio di schivata (invulnerabile per un attimo)</li><li><kbd>A</kbd> / <kbd>D</kbd> rollio libero · <kbd>T</kbd> / <kbd>Tab</kbd> cambia bersaglio</li><li><kbd>Frecce</kbd> guida senza mouse · <kbd>F</kbd> spara · <kbd>R</kbd> missile · <kbd>Esc</kbd> / <kbd>P</kbd> pausa</li></ul></div>
    <div><h3>Controller</h3><ul class="cm-keys"><li><kbd>Stick sinistro</kbd> guida · <kbd>stick destro</kbd> rollio e velocità</li><li><kbd>RT</kbd> cannoni · <kbd>LT</kbd> tieni per agganciare, rilascia per il missile</li><li><kbd>A</kbd> turbo · <kbd>B</kbd> rollio di schivata (<kbd>LB</kbd> / <kbd>RB</kbd> verso un lato)</li><li><kbd>Y</kbd> cambia bersaglio · <kbd>Start</kbd> pausa</li><li>Con il controller la mira è un po’ assistita</li></ul></div>
    <div><h3>Touch</h3><ul class="cm-keys"><li>Metà sinistra: levetta per guidare</li><li>I cannoni sparano da soli quando il mirino è sul bersaglio (e c’è un aiuto alla mira)</li><li>Tasti Turbo, Rollio, Missile (tieni per agganciare) e Fuoco</li><li>◎ cambia bersaglio</li></ul></div>
    <div><h3>Come si vola</h3><ul class="cm-keys"><li>Il caccia si raddrizza da solo: pensa solo a dove puntare</li><li>Spara al <b>rombo</b> davanti al bersaglio: è dove sarà quando arrivano i colpi</li><li>Le frecce sul bordo indicano bersagli e obiettivi fuori schermo; il radar in basso mostra tutto</li><li>Rossa e lampeggiante: un missile ti cerca. Rollio all’ultimo!</li><li>Navi capitali: prima i generatori di scudi, poi lo scafo</li></ul></div>
    <div><h3>2 giocatori sulla stessa tastiera</h3><ul class="cm-keys"><li>G1: mouse + tasti (come sopra) oppure <kbd>WASD</kbd> + <kbd>Spazio</kbd> spara, <kbd>Shift</kbd> turbo, <kbd>E</kbd> missile, <kbd>Q</kbd> rollio</li><li>G2: <kbd>I J K L</kbd> guida, <kbd>H</kbd> spara, <kbd>U</kbd> missile, <kbd>N</kbd> turbo, <kbd>Y</kbd> rollio, <kbd>O</kbd> bersaglio</li></ul></div>
  </div>`;
}

// ───────── results
function results(r, p, x) {
  const M = r.mission ? MISSIONS.find((m) => m.id === r.mission) : null;
  const sk = r.mode === 'schermaglia';
  const title = r.daily ? 'Sfida del giorno' : M ? (r.won ? 'Missione compiuta!' : 'Missione fallita') : sk ? (r.won ? 'Vittoria!' : r.rank ? `${r.rank}° posto` : 'Sconfitta') : `${r.waves} ondate`;
  const sub = M ? `Missione ${M.id} · ${M.name}` : r.daily ? 'Uguale per tutti, oggi' : sk ? (r.skirmish?.kind === 'squadre' ? `Squadre · Blu ${r.teams[0]} - ${r.teams[1]} Rossi` : 'Tutti contro tutti') : 'Sopravvivenza';
  const next = M && r.won ? MISSIONS[MISSIONS.indexOf(M) + 1] : null;
  const rules = M ? starRules(M) : [];
  const ok = M ? [r.won, r.won && r.deaths === 0, r.won && (M.type === 'escort' ? r.cargo >= 3 : r.time <= M.par)] : [];
  return `<div class="cm-res" role="dialog" aria-label="Risultati"><div class="cm-res-card ${r.won ? 'won' : ''}">
    <div class="cm-k">${esc(sub)}</div><h2>${esc(title)}</h2>
    ${M ? `<div class="cm-res-stars">${[0, 1, 2].map((i) => `<i class="${i < (r.stars || 0) ? 'on' : ''}" style="animation-delay:${0.25 + i * 0.25}s">★</i>`).join('')}</div>
      <ul class="cm-crit small">${rules.map((t, i) => `<li class="${ok[i] ? 'ok' : ''}">${esc(t)}</li>`).join('')}</ul>` : ''}
    <div class="cm-res-stats"><div><b>${fmt(r.score)}</b><span>punti</span></div><div><b>${fmt(sk ? r.players[0].kills : r.kills)}</b><span>abbattuti</span></div>${sk ? '' : `<div><b>${r.waves}</b><span>ondate</span></div>`}<div><b>${mmss(r.time)}</b><span>tempo</span></div><div><b>${r.deaths ?? r.players[0].deaths}</b><span>${sk ? 'volte giù' : 'navi perse'}</span></div></div>
    ${x.record ? '<div class="cm-res-big">Nuovo record!</div>' : ''}
    ${x.unlocks.length ? `<ul class="cm-unl">${x.unlocks.map((u) => `<li>${icon('star')} ${esc(u)}</li>`).join('')}</ul>` : ''}
    ${r.n > 1 ? `<div class="cm-res-pl">${r.players.map((q, i) => `<div style="--c:${SEAT_COLORS[i]}"><b>G${i + 1}</b><span>${q.kills} abbattuti · ${q.deaths} volte giù · ${fmt(q.score)} punti</span></div>`).join('')}</div>` : ''}
    <div class="cm-res-btns">${next ? `<button class="btn primary" data-a="cm-next" data-id="${next.id}">${icon('right')} Missione ${next.id}</button>` : ''}<button class="btn ${next ? '' : 'primary'}" data-a="cm-again">${icon('replay')} ${r.won ? 'Rigioca' : 'Riprova'}</button><button class="btn" data-a="cm-back">${icon('left')} Menu Cometa</button><button class="btn ghost" data-a="cm-hall">${icon('gamepad')} Baso Hub</button></div>
  </div></div>`;
}
function record(r) {
  const p = cmLoad(), x = { unlocks: [], record: false };
  const starsBefore = totalStars(p), hOpen = HULL_IDS.filter((h) => hullOpen(p, h));
  if (r.mode === 'campagna' && r.mission) {
    const first = r.won && !(p.stars[r.mission] > 0);
    if (r.won) { p.stars[r.mission] = Math.max(p.stars[r.mission] || 0, r.stars || 0); p.wins++; }
    if (r.score > (p.mbest[r.mission] || 0)) { x.record = !!p.mbest[r.mission]; p.mbest[r.mission] = r.score; }
    if (r.won) { const i = MISSIONS.findIndex((m) => m.id === r.mission); if (MISSIONS[i + 1]) { p.mission = MISSIONS[i + 1].id; if (first) x.unlocks.push(`Missione ${r.mission + 1} sbloccata`); } }
    const M = MISSIONS.find((m) => m.id === r.mission);
    if (r.won && M?.type === 'boss' && first) { p.bosses++; try { report('cometa', { type: 'ach', id: M.boss, name: M.boss === 'leviatano' ? 'Ammazzagiganti' : 'Cacciatore di fregate' }); } catch {} }
    if (r.won) try { report('cometa', { type: 'win' }); } catch {}
  } else if (r.daily) {
    const done = p.daily?.key === r.daily && p.daily.done;
    p.daily = { key: r.daily, done: true, best: Math.max(p.daily?.key === r.daily ? p.daily.best || 0 : 0, r.score) };
    if (!done) try { report('cometa', { type: 'daily' }); } catch {}
  } else if (r.mode === 'schermaglia') {
    p.sk.games++; p.sk.kills += r.players[0].kills; if (r.won) { p.sk.wins++; try { report('cometa', { type: 'win' }); } catch {} }
  } else if (r.mode === 'sopravvivenza') {
    const b = p.best;
    if (r.waves > b.waves || (r.waves === b.waves && r.score > b.score)) { x.record = b.waves > 0 || r.waves > 0; p.best = { waves: r.waves, score: r.score }; }
  }
  p.games++; p.kills += r.mode === 'schermaglia' ? 0 : r.kills; p.playT += r.time;
  for (const h of HULL_IDS) if (!hOpen.includes(h) && hullOpen(p, h)) x.unlocks.push(`Nuovo caccia: ${HULLS[h].name}`);
  if (starsBefore < totalStars(p) && r.stars === 3) x.unlocks.push('Tre stelle!');
  cmSave(p);
  return { p, x };
}

function stopGame() { V.game?.destroy(); V.game = null; window.__cometa = null; }
// build the run from the store and start it
function play(run) {
  const p = cmLoad();
  const hull = hullOpen(p, p.hull) ? p.hull : 'rondine';
  const seats = (run.seats || ['auto']).map((x, i) => (typeof x === 'string' ? { device: x, hull: i ? HULL_IDS[i % 3] : hull, paint: i ? PAINTS[(i * 2 + 1) % PAINTS.length].id : p.paint } : x));
  V.run = { diff: p.diff, ...run, seats };
  V.playing = true; V.result = null;
  App.refresh();
}
function playDuo(p) {
  const D = p.duo, seats = duoSeats(p).map((device, i) => ({ device, hull: hullOpen(p, D.hulls[i]) ? D.hulls[i] : 'rondine', paint: D.paints[i] }));
  if (D.mode === 'campagna') return play({ mode: 'campagna', mission: p.mission, seed: 500 + p.mission, seats });
  if (D.mode === 'sopravvivenza') return play({ mode: 'sopravvivenza', seats });
  return play({ mode: 'schermaglia', skirmish: { kind: D.mode === 'duello' ? 'ffa' : 'squadre', ships: 6 }, seats });
}

registerScreen({
  id: 'cometa', full: true,
  render(params) {
    if (params?.from) V.from = params.from;
    if (params?.tab) { V.tab = params.tab; delete params.tab; }
    if (params?.mode && !V.playing) { V.tab = 'gioca'; V.mode = params.mode === 'daily' ? 'home' : params.mode; if (params.mode === 'daily' && !V.quickDone) { V.quickDone = true; setTimeout(() => play({ mode: 'sopravvivenza', daily: dailySpec() })); } delete params.mode; }
    if (params?.quick && !V.playing && !V.quickDone) { V.quickDone = true; const m = nextMission(cmLoad()); setTimeout(() => play({ mode: 'campagna', mission: m.id, seed: 500 + m.id })); }
    if (V.playing) return `<div class="cm-stage dz-root" id="cm-root"><div class="cm-loading"><b>Cometa</b><span>Accensione dei motori…</span></div></div><div class="cm-over" id="cm-over"></div>`;
    return menu(cmLoad());
  },
  async mount() {
    if (!V.playing) { requestAnimationFrame(() => document.querySelector('.cm-go .btn.primary, .cm-hero .btn.primary')?.focus({ preventScroll: true })); return; }
    const root = document.getElementById('cm-root');
    const run = V.run;
    try { music.setMood?.('voragine'); } catch {}
    const { CometaGame } = await import('../cometa/game.js');
    if (!V.playing || !root?.isConnected) return;
    const s = getSettings(), p = cmLoad();
    const g = V.game = new CometaGame(root, {
      ...run, tier: gfxTier(), touchUI: isTouch(), invertY: !!p.opt.invertY, volume: s.sound === false ? 0 : 1,
      onPause: (on) => {
        const ov = document.getElementById('cm-over'); if (!ov) return;
        const M = run.mission ? MISSIONS.find((m) => m.id === run.mission) : null;
        ov.innerHTML = on ? `<div class="cm-pause" role="dialog" aria-label="Pausa"><h2>Pausa</h2><p>${M ? `Missione ${M.id} · ${esc(M.name)}` : run.daily ? 'Sfida del giorno' : run.mode === 'schermaglia' ? 'Schermaglia' : 'Sopravvivenza'}</p>${M ? `<p class="cm-tip">${icon('bulb')} ${esc(M.tip)}</p>` : ''}<button class="btn primary" data-a="cm-resume">${icon('play')} Riprendi</button><button class="btn" data-a="cm-restart">${icon('replay')} Ricomincia</button><button class="btn ghost" data-a="cm-quit">${icon('left')} Esci</button></div>` : '';
        if (on) requestAnimationFrame(() => ov.querySelector('.btn')?.focus());
      },
      onEnd: (r) => {
        const { p: st, x } = record(r);
        V.result = { r, x };
        const ov = document.getElementById('cm-over'); if (!ov || !V.playing) return;
        ov.innerHTML = results(r, st, x);
        try { r.won || x.record ? sfx.win() : sfx.ok(); } catch {}
        requestAnimationFrame(() => ov.querySelector('.btn.primary')?.focus({ preventScroll: true }));
      },
    });
    window.__cometa = { game: g, get sim() { return g.sim; }, step: (dt = 1 / 60) => g.step(dt), render: () => g.render(), set hold(v) { g.hold = v; }, get hold() { return g.hold; } };
    try { await g.start(); } catch (e) { console.error(e); root.innerHTML = `<div class="cm-loading"><b>Impossibile decollare</b><span>${esc(e.message || String(e))}</span><button class="btn mt16" data-a="cm-back">Indietro</button></div>`; }
  },
  unmount() { stopGame(); V.playing = false; V.quickDone = false; },
  actions: {
    'cm-tab'(el) { V.tab = el.dataset.id; if (V.tab === 'gioca') V.mode = 'home'; App.refresh(); },
    'cm-mode'(el) { V.tab = 'gioca'; V.mode = el.dataset.id; App.refresh(); document.querySelector('.full-screen')?.scrollTo?.(0, 0); },
    'cm-mission'(el) { const p = cmLoad(), id = +el.dataset.id, i = MISSIONS.findIndex((m) => m.id === id); if (!missionOpen(p, i)) { sfx.bad?.(); App.toast('Missione bloccata', `Completa la missione ${id - 1} per aprirla.`, 'bad'); return; } p.mission = id; cmSave(p); App.refresh(); },
    'cm-hull'(el) { const p = cmLoad(), id = el.dataset.id; if (!hullOpen(p, id)) { sfx.bad?.(); App.toast('Caccia bloccato', `${HULLS[id].name} si sblocca con ${HULLS[id].stars} stelle della campagna (ne hai ${totalStars(p)}).`, 'bad'); return; } p.hull = id; cmSave(p); sfx.select?.(); App.refresh(); },
    'cm-paint'(el) { const p = cmLoad(); p.paint = el.dataset.id; cmSave(p); sfx.select?.(); App.refresh(); },
    'cm-diff'(el) { const p = cmLoad(); p.diff = el.dataset.id; cmSave(p); App.refresh(); },
    'cm-opt'(el) { const p = cmLoad(); p.opt[el.dataset.k] = el.dataset.v === '1'; cmSave(p); App.refresh(); },
    'cm-sk'(el) { const p = cmLoad(), k = el.dataset.k; p.skirmish[k] = k === 'ships' ? +el.dataset.id : el.dataset.id; cmSave(p); App.refresh(); },
    'cm-duo-mode'(el) { const p = cmLoad(); p.duo.mode = el.dataset.id; cmSave(p); App.refresh(); },
    'cm-seat'(el) { const p = cmLoad(), i = +el.dataset.i, d = +el.dataset.d, seats = duoSeats(p).slice(), ids = DEVICES.map((x) => x.id); let j = ids.indexOf(seats[i]); j = (j + d + ids.length) % ids.length; seats[i] = ids[j]; p.duo.seats = seats; cmSave(p); App.refresh(); },
    'cm-seat-hull'(el) { const p = cmLoad(), i = +el.dataset.i; p.duo.hulls = p.duo.hulls.slice(); p.duo.hulls[i] = el.dataset.id; cmSave(p); App.refresh(); },
    'cm-seat-paint'(el) { const p = cmLoad(), i = +el.dataset.i; p.duo.paints = p.duo.paints.slice(); p.duo.paints[i] = el.dataset.id; cmSave(p); App.refresh(); },
    'cm-go-mission'(el) { const id = +el.dataset.id, p = cmLoad(), i = MISSIONS.findIndex((m) => m.id === id); if (!missionOpen(p, i)) return; p.mission = id; cmSave(p); play({ mode: 'campagna', mission: id, seed: 500 + id }); },
    'cm-go-sk'() { const p = cmLoad(); play({ mode: 'schermaglia', skirmish: { ...p.skirmish } }); },
    'cm-go-surv'() { play({ mode: 'sopravvivenza' }); },
    'cm-go-duo'() { const p = cmLoad(); p.duo.seats = duoSeats(p); cmSave(p); playDuo(p); },
    'cm-daily'() { play({ mode: 'sopravvivenza', daily: dailySpec() }); },
    'cm-resume'() { V.game?.togglePause(false); },
    'cm-restart'() { const run = V.run; stopGame(); V.run = { ...run, seed: run.mode === 'campagna' || run.daily ? run.seed : undefined }; App.refresh(); },
    'cm-again'() { const run = V.run; stopGame(); V.playing = true; V.run = { ...run, seed: run.mode === 'campagna' || run.daily ? run.seed : undefined }; App.refresh(); },
    'cm-next'(el) { const id = +el.dataset.id, run = V.run; stopGame(); const p = cmLoad(); p.mission = id; cmSave(p); play({ mode: 'campagna', mission: id, seed: 500 + id, seats: run.seats }); },
    'cm-quit'() { stopGame(); V.playing = false; App.refresh(); },
    'cm-back'() { stopGame(); V.playing = false; App.refresh(); },
    'cm-hall'() { stopGame(); V.playing = false; App.go('launcher'); },
  },
});
// tests and tools can start any configuration directly
if (typeof window !== 'undefined') window.__cometaPlay = (run) => play({ mode: 'sopravvivenza', ...run });
