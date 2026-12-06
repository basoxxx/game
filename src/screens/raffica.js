// Raffica — menu (Gioca: campaign, survival, daily, local co-op, online co-op · Officina: perks, weapons,
// gadgets · Aspetto: shells, trails, shot colours · Comandi), the live run, pause, level-up cards and results.
// Online (src/net/lobby.js + src/raffica/online.js): the host picks the run, every player brings its own
// loadout and look (sent as 'look' once seated); ?join=CODE&g=raffica opens the lobby straight away.
import { App, registerScreen } from '../app.js';
import { icon } from '../ui/icons.js';
import { esc, pageHead } from '../ui/dom.js';
import { sfx, music } from '../ui/audio.js';
import { getSettings } from '../engine/state.js';
import { gfxTier } from '../ui/quality.js';
import { rfLoad, rfSave } from '../raffica/store.js';
import { WEAPONS, WEAPON_IDS, GADGETS, GADGET_IDS, MISSIONS, ARENA_INFO, ARENA_IDS, BOSSES, PERKS, PERK_TIER_STARS, SHELLS, TRAILS, SHOTS, DIFFS, SEAT_COLORS, ENEMIES, ENEMY_IDS, dailySpec, TWISTS, totalStars, weaponOpen, gadgetOpen, missionOpen, perkTierOpen, runGettoni } from '../raffica/meta.js';
import { DEVICES, devName, defaultSeats, isTouch } from '../raffica/input.js';
import '../raffica/raffica.css';

const V = { playing: false, game: null, from: 'launcher', tab: 'gioca', mode: 'home', run: null, quickDone: false, result: null, room: null, roomOff: [], looks: {}, join: null };
const fmt = (n) => Math.round(n || 0).toLocaleString('it-IT');
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const touchUI = () => isTouch();
const starsHtml = (n, max = 3) => `<span class="rf-stars">${Array.from({ length: max }, (_, i) => `<i class="${i < n ? 'on' : ''}">★</i>`).join('')}</span>`;
const nextMission = (p) => { const i = MISSIONS.findIndex((m, k) => missionOpen(p, k) && !p.stars[m.id]); return MISSIONS[i >= 0 ? i : MISSIONS.length - 1]; };

// the maintenance bot, drawn from above-front (SVG) in the chosen shell
function botSvg(shellId, w = 160, glow = '#ff7a2f') {
  const s = SHELLS.find((x) => x.id === shellId) || SHELLS[0], [a, b, c] = s.c;
  return `<svg class="rf-bot" viewBox="0 0 160 120" width="${w}" aria-hidden="true"><ellipse cx="80" cy="108" rx="52" ry="8" fill="rgba(0,0,0,.35)"/>
    <rect x="28" y="70" width="104" height="30" rx="8" fill="${b}"/><rect x="22" y="76" width="20" height="26" rx="6" fill="#15171e"/><rect x="118" y="76" width="20" height="26" rx="6" fill="#15171e"/>
    <path d="M40 72 Q40 40 80 34 Q120 40 120 72 Z" fill="${a}"/><path d="M52 50 Q80 30 108 50" stroke="#fff" stroke-opacity=".35" stroke-width="4" fill="none"/>
    <rect x="58" y="52" width="44" height="12" rx="6" fill="${c}"/><rect x="58" y="52" width="44" height="12" rx="6" fill="${glow}" opacity=".55"/>
    <rect x="96" y="74" width="46" height="10" rx="4" fill="#3a3f4c"/><rect x="140" y="73" width="6" height="12" rx="2" fill="${glow}"/>
    <line x1="62" y1="38" x2="56" y2="18" stroke="${b}" stroke-width="3"/><circle cx="56" cy="16" r="4" fill="${glow}"/></svg>`;
}
function wallet(p) {
  return `<div class="rf-wallet"><div class="w-k">Gettoni</div><b>${icon('coin')} ${fmt(p.gettoni)}</b><div class="w-s">${totalStars(p)}/72 stelle · ${p.games} partite · ${fmt(p.kills)} Guasti</div></div>`;
}
const TABS = [['gioca', 'play', 'Gioca'], ['officina', 'wrench', 'Officina'], ['aspetto', 'palette', 'Aspetto'], ['comandi', 'gamepad', 'Comandi']];

function menu(p) {
  const tab = TABS.some((t) => t[0] === V.tab) ? V.tab : 'gioca';
  const body = tab === 'officina' ? officina(p) : tab === 'aspetto' ? aspetto(p) : tab === 'comandi' ? comandi(p) : gioca(p);
  return `<div class="full-screen rf-menu">
    ${pageHead({ back: V.from, eyebrow: 'Baso Hub · Azione', title: 'Raffica', sub: 'Serra-9 è impazzita: i Guasti invadono le arene. Tu sei il robottino della manutenzione, con una sparachiodi e tanta pazienza.', right: wallet(p) })}
    <nav class="rf-tabs" role="tablist">${TABS.map(([id, ic, n]) => `<button role="tab" class="${tab === id ? 'on' : ''}" data-a="rf-tab" data-id="${id}">${icon(ic)} ${n}</button>`).join('')}</nav>
    <div class="rf-body">${body}</div>
  </div>`;
}

// ───────── Gioca
function gioca(p) {
  if (V.mode === 'campagna') return campagna(p);
  if (V.mode === 'sopravvivenza') return sopravvivenza(p);
  if (V.mode === 'coop') return coop(p);
  if (V.mode === 'online') return online(p);
  const nm = nextMission(p), d = dailySpec(), dd = p.daily?.key === d.key ? p.daily : null;
  return `<section class="rf-hero">
      <div class="rf-hero-art">${botSvg(p.shell, 220)}</div>
      <div class="rf-hero-b"><div class="rf-k">${icon('flag')} Campagna · ${totalStars(p)}/72 ${icon('star')}</div><h2>Missione ${nm.id}: ${esc(nm.name)}</h2><p>${esc(ARENA_INFO[nm.arena].name)} · ${nm.boss ? `boss: ${esc(BOSSES[nm.boss].name)}` : `${nm.waves} ondate`} · ${esc(nm.tip)}</p>
      <div class="rf-hero-btns"><button class="btn primary big" data-a="rf-go-mission" data-id="${nm.id}">${icon('play')} Gioca missione ${nm.id}</button><button class="btn" data-a="rf-mode" data-id="campagna">${icon('map')} Tutte le missioni</button></div></div>
    </section>
    <section class="rf-daily" style="--a:${ARENA_INFO[d.arena].accent}"><div class="rf-daily-t"><div class="rf-k">${icon('calendar')} Sfida del giorno · ${esc(new Date().toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' }))}</div>
      <b>${esc(ARENA_INFO[d.arena].name)} · ${esc(WEAPONS[d.weapon].name)}</b><span>Variante: <em>${esc(d.twist.name)}</em> (${esc(d.twist.desc)}). ${d.waves} ondate, uguali per tutti. ${dd?.done ? `Il tuo record di oggi: <em>${fmt(dd.best)}</em>` : `Prima partita: <em>+${d.reward} gettoni</em>`}</span></div>
      <button class="btn primary" data-a="rf-daily">${icon('play')} ${dd?.done ? 'Riprova' : 'Gioca'}</button></section>
    <h3 class="rf-h">Modalità</h3>
    <div class="rf-modes">
      <div class="rf-mode-c" data-a="rf-mode" data-id="campagna" tabindex="0">${icon('flag')}<b>Campagna</b><span>24 missioni in 6 arene, 3 boss, 3 stelle per missione, più 6 straordinarie.</span><em>${Object.values(p.stars).filter(Boolean).length}/24 completate</em></div>
      <div class="rf-mode-c" data-a="rf-mode" data-id="sopravvivenza" tabindex="0">${icon('shield')}<b>Sopravvivenza</b><span>Ondate infinite e sempre più cattive. Record per arena.</span><em>${(() => { const b = Math.max(0, ...Object.values(p.best).map((x) => x.waves || 0)); return b ? `Record: ${b} ondate` : 'Nessun record'; })()}</em></div>
      <div class="rf-mode-c" data-a="rf-mode" data-id="coop" tabindex="0">${icon('users')}<b>Co-op locale</b><span>Da 2 a 4 sullo stesso schermo: tastiera, mouse, controller o robot alleati.</span><em>Locale</em></div>
      <div class="rf-mode-c" data-a="rf-mode" data-id="online" tabindex="0">${icon('globe')}<b>Co-op online</b><span>Da 2 a 4, ognuno sul suo dispositivo: codice, QR o link.</span><em>Online</em></div>
      <div class="rf-mode-c" data-a="rf-tab" data-id="officina" tabindex="0">${icon('wrench')}<b>Officina</b><span>Potenziamenti permanenti, armi e gadget sbloccati.</span><em>${p.perks.length}/${PERKS.length} potenziamenti</em></div>
    </div>
    <h3 class="rf-h">I Guasti</h3>
    <div class="rf-bestiary">${ENEMY_IDS.map((t) => `<div class="rf-be" style="--c:${ENEMIES[t].color}"><i></i><div><b>${esc(ENEMIES[t].name)}</b><span>${esc(ENEMIES[t].desc)}</span></div></div>`).join('')}</div>`;
}
function loadout(p, seat = null) {
  const weapons = WEAPON_IDS.map((id) => { const W = WEAPONS[id], open = weaponOpen(p, id); return `<button class="rf-chip ${p.weapon === id ? 'on' : ''} ${open ? '' : 'locked'}" data-a="rf-weapon" data-id="${id}" style="--c:${W.color}" title="${esc(W.desc)}"><i></i><b>${esc(W.name)}</b><span>${open ? esc(W.desc) : `${icon('lock')} ${W.stars} ${icon('star')}`}</span></button>`; }).join('');
  const gadgets = GADGET_IDS.map((id) => { const G = GADGETS[id], open = gadgetOpen(p, id); return `<button class="rf-chip ${p.gadget === id ? 'on' : ''} ${open ? '' : 'locked'}" data-a="rf-gadget" data-id="${id}" title="${esc(G.desc)}"><b>${esc(G.name)}</b><span>${open ? esc(G.desc) : `${icon('lock')} ${esc(G.unlock.text)}`}</span></button>`; }).join('');
  return `<div class="rf-load"><h3>Arma di partenza</h3><div class="rf-chips w">${weapons}</div><h3>Gadget</h3><div class="rf-chips">${gadgets}</div>
    <h3>Difficoltà</h3><div class="rf-seg">${Object.entries(DIFFS).map(([id, d]) => `<button class="${p.diff === id ? 'on' : ''}" data-a="rf-diff" data-id="${id}">${d.name}</button>`).join('')}</div></div>`;
}
function backBar(title) { return `<div class="rf-back"><button class="btn ghost" data-a="rf-mode" data-id="home">${icon('left')} Modalità</button><h2>${title}</h2></div>`; }
function campagna(p) {
  const sel = MISSIONS.find((m) => m.id === p.mission) || MISSIONS[0], si = MISSIONS.indexOf(sel), open = missionOpen(p, si);
  const ch = [0, 1, 2, 3].map((c) => `<div class="rf-chap"><div class="rf-chap-h">${c === 3 ? 'Straordinari' : `Capitolo ${c + 1}`} · ${['La serra', 'Le macchine', 'Il cuore', 'Regole speciali'][c]}</div><div class="rf-ms">${MISSIONS.slice(c * 6, c * 6 + 6).map((m) => { const i = MISSIONS.indexOf(m), o = missionOpen(p, i), st = p.stars[m.id] || 0; return `<div class="rf-m ${m.id === sel.id ? 'on' : ''} ${o ? '' : 'locked'} ${m.boss ? 'boss' : ''}" data-a="rf-mission" data-id="${m.id}" tabindex="0" style="--a:${ARENA_INFO[m.arena].accent}"><em>${m.id}</em><b>${esc(m.name)}</b><span>${o ? esc(ARENA_INFO[m.arena].name) : `${icon('lock')} bloccata`}</span>${starsHtml(st)}</div>`; }).join('')}</div></div>`).join('');
  return `${backBar('Campagna')}<div class="rf-camp"><div class="rf-camp-l">${ch}</div>
    <aside class="rf-brief" style="--a:${ARENA_INFO[sel.arena].accent}"><div class="rf-k">Missione ${sel.id} · ${esc(ARENA_INFO[sel.arena].name)}</div><h2>${esc(sel.name)}</h2>
      <p>${esc(ARENA_INFO[sel.arena].sub)}. ${sel.bosses ? `${sel.waves - sel.bosses.length} ondate, poi <b>${sel.bosses.map((b) => esc(BOSSES[b].name)).join('</b> e <b>')}</b> uno dopo l’altro.` : sel.boss ? `${sel.waves - 1} ondate, poi <b>${esc(BOSSES[sel.boss].name)}</b>, ${esc(BOSSES[sel.boss].sub)}.` : `${sel.waves} ondate.`}</p>
      ${sel.extra ? `<p class="rf-tip">${icon('alert')} Straordinaria${sel.twist ? ` · ${esc(TWISTS.find((t) => t.id === sel.twist).name)}: ${esc(TWISTS.find((t) => t.id === sel.twist).desc)}` : ''}${sel.weapon ? ` · arma obbligata: ${esc(WEAPONS[sel.weapon].name)}` : ''}</p>` : ''}
      <p class="rf-tip">${icon('bulb')} ${esc(sel.tip)}</p>
      <ul class="rf-crit"><li>${starsHtml(1, 1)} Completa la missione</li><li>${starsHtml(1, 1)} Subisci meno di ${sel.hurt} danni</li><li>${starsHtml(1, 1)} Entro ${mmss(sel.par)}</li></ul>
      <div class="rf-enemies">${sel.pool.map((t) => `<i style="--c:${ENEMIES[t].color}" title="${esc(ENEMIES[t].name)}">${esc(ENEMIES[t].name)}</i>`).join('')}</div>
      ${p.mbest[sel.id] ? `<div class="rf-rec">Record: ${fmt(p.mbest[sel.id])} punti · ${starsHtml(p.stars[sel.id] || 0)}</div>` : ''}
      ${loadout(p)}
      <div class="rf-go"><button class="btn primary big" data-a="rf-go-mission" data-id="${sel.id}" ${open ? '' : 'disabled'}>${icon('play')} ${open ? 'Gioca' : 'Bloccata'}</button></div>
    </aside></div>`;
}
function arenaCards(p, sel, action) {
  return `<div class="rf-arenas">${ARENA_IDS.map((id) => { const A = ARENA_INFO[id], b = p.best[id]; return `<div class="rf-ar ${sel === id ? 'on' : ''}" data-a="${action}" data-id="${id}" tabindex="0" style="--a:${A.accent}"><i class="rf-ar-pic rf-ar-${id}"></i><b>${esc(A.name)}</b><span>${esc(A.sub)}</span><em>${b ? `Record ${b.waves} ondate · ${fmt(b.score)}` : 'Nessun record'}</em></div>`; }).join('')}</div>`;
}
function sopravvivenza(p) {
  return `${backBar('Sopravvivenza')}<p class="rf-lead">Ondate infinite: nuovi Guasti ogni due ondate, un’élite ogni cinque. Le casse ti danno armi nuove, i bulloni i livelli.</p>
    ${arenaCards(p, p.arena, 'rf-arena')}${loadout(p)}
    <div class="rf-go"><button class="btn primary big" data-a="rf-go-surv">${icon('play')} Gioca · ${esc(ARENA_INFO[p.arena].name)}</button></div>`;
}
function coopSeats(p) {
  const n = p.coop.n, seats = (p.coop.seats && p.coop.seats.length >= n ? p.coop.seats : defaultSeats(n)).slice(0, n);
  return seats;
}
function coop(p) {
  const n = p.coop.n, seats = coopSeats(p), C = p.coop;
  const owned = SHELLS.filter((s) => p.owned.shell.includes(s.id));
  return `${backBar('Co-op locale')}<p class="rf-lead">Tutti sullo stesso schermo: la telecamera vi inquadra insieme. Chi va a terra si rialza se un compagno gli sta vicino 2 secondi; i Guasti aumentano con i giocatori.</p>
    <h3 class="rf-h">Giocatori</h3><div class="rf-seg">${[2, 3, 4].map((k) => `<button class="${n === k ? 'on' : ''}" data-a="rf-coop-n" data-id="${k}">${k} giocatori</button>`).join('')}</div>
    <div class="rf-seats">${seats.map((d, i) => `<div class="rf-seat" style="--c:${SEAT_COLORS[i]}"><div class="rf-seat-h"><b>G${i + 1}</b>${botSvg(C.shells[i] || owned[i % owned.length].id, 74, SEAT_COLORS[i])}</div>
      <label>Comandi</label><div class="rf-cyc"><button data-a="rf-seat" data-i="${i}" data-d="-1" aria-label="Precedente">${icon('left')}</button><span>${esc(devName(d))}</span><button data-a="rf-seat" data-i="${i}" data-d="1" aria-label="Successivo">${icon('right')}</button></div>
      <small>${esc(DEVICES.find((x) => x.id === d)?.hint || '')}</small>
      <label>Scocca</label><div class="rf-sw">${owned.map((s) => `<button class="${(C.shells[i] || '') === s.id ? 'on' : ''}" data-a="rf-seat-shell" data-i="${i}" data-id="${s.id}" title="${esc(s.name)}" style="background:linear-gradient(90deg,${s.c[0]} 55%,${s.c[1]} 55%)"></button>`).join('')}</div></div>`).join('')}</div>
    <h3 class="rf-h">Partita</h3><div class="rf-seg">${[['sopravvivenza', 'Sopravvivenza'], ['campagna', 'Missione della campagna']].map(([id, nm]) => `<button class="${C.mode === id ? 'on' : ''}" data-a="rf-coop-mode" data-id="${id}">${nm}</button>`).join('')}</div>
    ${C.mode === 'campagna' ? `<div class="rf-chips">${MISSIONS.map((m, i) => (missionOpen(p, i) ? `<button class="rf-chip small ${p.mission === m.id ? 'on' : ''}" data-a="rf-mission" data-id="${m.id}"><b>${m.id}. ${esc(m.name)}</b><span>${esc(ARENA_INFO[m.arena].name)}</span></button>` : '')).join('')}</div>` : arenaCards(p, p.arena, 'rf-arena')}
    ${loadout(p)}
    <div class="rf-go"><span class="muted">Tutti partono con l’arma e il gadget scelti; ognuno sceglie le sue carte ai livelli.</span><button class="btn primary big" data-a="rf-go-coop">${icon('play')} Gioca in ${n}</button></div>`;
}

// ───────── Online
const ONLINE_MODES = [['sopravvivenza', 'Sopravvivenza'], ['campagna', 'Missione della campagna'], ['giornaliera', 'Sfida del giorno']];
function online(p) {
  const O = p.online, d = dailySpec();
  const owned = (k, list) => list.filter((x) => p.owned[k].includes(x.id));
  const pick = O.mode === 'campagna' ? `<div class="rf-chips">${MISSIONS.map((m, i) => (missionOpen(p, i) ? `<button class="rf-chip small ${p.mission === m.id ? 'on' : ''}" data-a="rf-mission" data-id="${m.id}"><b>${m.id}. ${esc(m.name)}</b><span>${esc(ARENA_INFO[m.arena].name)}</span></button>` : '')).join('')}</div>`
    : O.mode === 'giornaliera' ? `<p class="rf-lead">${esc(ARENA_INFO[d.arena].name)} · ${esc(WEAPONS[d.weapon].name)} per tutti · variante <em>${esc(d.twist.name)}</em> (${esc(d.twist.desc)}). ${d.waves} ondate.</p>`
      : arenaCards(p, p.arena, 'rf-arena');
  const sw = (k, list, bg) => `<div class="rf-sw">${owned(k, list).map((s) => `<button class="${p[k] === s.id ? 'on' : ''}" data-a="rf-buy" data-k="${k}" data-id="${s.id}" title="${esc(s.name)}" style="background:${bg(s)}"></button>`).join('')}</div>`;
  return `${backBar('Co-op online')}<p class="rf-lead">Da 2 a 4 giocatori, ognuno sul suo dispositivo. Chi crea la stanza sceglie la partita; ognuno porta la sua arma, il suo gadget, i suoi potenziamenti e il suo aspetto. Chi si disconnette viene guidato dal robot finché non rientra.</p>
    <h3 class="rf-h">Partita <small class="muted">(la sceglie chi crea la stanza)</small></h3><div class="rf-seg">${ONLINE_MODES.map(([id, nm]) => `<button class="${O.mode === id ? 'on' : ''}" data-a="rf-net-mode" data-id="${id}">${nm}</button>`).join('')}</div>
    ${pick}
    <h3 class="rf-h">Il tuo robot</h3><div class="rf-netlook">${botSvg(p.shell, 120, SHOTS.find((x) => x.id === p.shot)?.c || '#ff7a2f')}<div><label class="tiny muted">Scocca</label>${sw('shell', SHELLS, (s) => `linear-gradient(90deg,${s.c[0]} 55%,${s.c[1]} 55%)`)}<label class="tiny muted">Colpi</label>${sw('shot', SHOTS, (s) => (s.c ? s.c : 'conic-gradient(#ffd23f, #ff7a2f, #ff4f8b, #3dffb0, #7d8cff, #36e0ff, #ffd23f)'))}</div></div>
    ${loadout(p)}
    <div class="rf-go"><button class="btn" data-a="rf-net-join">${icon('right')} Entra con un codice</button><button class="btn primary big" data-a="rf-net-host">${icon('globe')} Crea una stanza</button></div>`;
}
const pickId = (list, id, def) => (list.some((x) => (x.id ?? x) === id) ? id : def);
function myLook(p = rfLoad()) {
  return { weapon: weaponOpen(p, p.weapon) ? p.weapon : 'chiodi', gadget: gadgetOpen(p, p.gadget) ? p.gadget : 'torretta', perks: p.perks.slice(), shell: p.shell, trail: p.trail, shot: p.shot };
}
// a guest's look as the host accepts it (anything unknown falls back to the defaults)
function cleanLook(d = {}, seat = 1) {
  return {
    weapon: pickId(WEAPON_IDS, d?.weapon, 'chiodi'), gadget: pickId(GADGET_IDS, d?.gadget, 'torretta'),
    perks: Array.isArray(d?.perks) ? d.perks.filter((k) => PERKS.some((x) => x.id === k)).slice(0, PERKS.length) : [],
    shell: pickId(SHELLS, d?.shell, SHELLS[seat % SHELLS.length].id), trail: pickId(TRAILS, d?.trail, 'scintille'), shot: pickId(SHOTS, d?.shot, 'auto'),
  };
}
// host: the run every device starts (players in seat order)
function onlineCfg(room, extra = {}) {
  const p = rfLoad(), O = p.online, seats = room.seats.filter((s) => s.connected).sort((a, b) => a.seat - b.seat);
  const order = seats.map((s) => s.seat), names = seats.map((s) => s.name);
  const players = order.map((seat) => (seat === 0 ? myLook(p) : V.looks[seat] || cleanLook({}, seat)));
  const base = { order, names, players, diff: p.diff, weapons: WEAPON_IDS.filter((id) => weaponOpen(p, id)), seed: (Date.now() & 0xffffff) + 17 };
  const mode = extra.mode || O.mode;
  if (mode === 'campagna') { const id = extra.mission || p.mission; return { ...base, mode, mission: id, seed: 1000 + id }; }
  if (mode === 'giornaliera') { const d = dailySpec(); return { ...base, mode, daily: d, seed: d.seed }; }
  return { ...base, mode: 'sopravvivenza', arena: p.arena };
}
function closeRoom() { for (const f of V.roomOff) f(); V.roomOff = []; try { V.room?.close(); } catch (e) { console.warn(e); } V.room = null; }
function startOnline(room, cfg) {
  const me = Array.isArray(cfg?.order) ? cfg.order.indexOf(room.mySeat) : -1;
  if (me < 0 || !Array.isArray(cfg.players) || cfg.players.length !== cfg.order.length) { App.toast('Stanza non valida', 'Questa stanza non è una partita di Raffica.', 'bad'); closeRoom(); V.playing = false; App.refresh(); return; }
  stopGame();
  const seats = cfg.players.map((pl, i) => ({ device: i === me ? 'auto' : 'remote', weapon: pl.weapon, gadget: pl.gadget, shell: pl.shell, trail: pl.trail, shot: pl.shot, perks: cfg.daily ? [] : pl.perks || [] }));
  V.run = { mode: cfg.mode, mission: cfg.mission ?? null, arena: cfg.arena, daily: cfg.daily || null, diff: cfg.diff, weapons: cfg.weapons, seed: cfg.seed, seats, cfg, net: { role: room.isHost ? 'host' : 'guest', room, me, order: cfg.order, names: cfg.names } };
  V.playing = true; V.result = null; V.tab = 'gioca'; V.mode = 'online';
  try { sfx.ok?.(); } catch {}
  if (App.cur === 'raffica') App.refresh();
}
function playOnline(room, cfg) {
  if (V.room !== room) {
    closeRoom(); V.room = room;
    // rematches: the host starts the room again, everybody restarts
    V.roomOff.push(room.on('start', (c) => { if (V.room === room) startOnline(room, c); }));
    V.roomOff.push(room.on('closed', (why) => {
      if (V.room !== room) return;
      V.room = null;
      if (V.playing && !V.result) {
        V.game?.togglePause?.(true);
        const ov = document.getElementById('rf-over');
        if (ov) ov.innerHTML = `<div class="rf-pause" role="dialog" aria-label="Stanza chiusa"><h2>Partita interrotta</h2><p>${esc(why === 'host-left' ? 'L’host ha chiuso la stanza.' : why === 'lost' ? 'Collegamento con l’host perso.' : 'La stanza è stata chiusa.')}</p><button class="btn primary" data-a="rf-net-leave">${icon('left')} Menu Raffica</button></div>`;
      } else App.toast('Stanza chiusa', 'La stanza online non è più aperta.', 'bad');
    }));
  }
  startOnline(room, cfg);
}
async function lobby(mode, extra = {}) {
  const { openLobby } = await import('../net/lobby.js');
  const p = rfLoad(), O = p.online;
  const what = O.mode === 'campagna' ? `Missione ${p.mission}` : O.mode === 'giornaliera' ? 'Sfida del giorno' : `Sopravvivenza · ${ARENA_INFO[p.arena]?.name || ''}`;
  openLobby({
    game: 'raffica', title: 'Raffica online', sub: mode === 'host' ? `${what} · da 2 a 4 giocatori, ognuno sul suo dispositivo.` : 'Co-op da 2 a 4 giocatori, ognuno sul suo dispositivo.',
    max: 4, min: 2, fast: true, meta: { what }, mode, ...extra,
    onRoom(room) {
      if (room.isHost) { V.looks = {}; room.on('msg', (k, d, seat) => { if (k === 'look') V.looks[seat] = cleanLook(d, seat); }); }
      else room.on('welcome', () => room.send('look', myLook()));
    },
    startCfg: (room) => onlineCfg(room), onStart: (room, cfg) => playOnline(room, cfg),
  });
}

// ───────── Officina
function officina(p) {
  const ts = totalStars(p);
  const tiers = [1, 2, 3].map((t) => { const open = perkTierOpen(p, t); return `<div class="rf-tier ${open ? '' : 'locked'}"><div class="rf-tier-h"><b>Livello ${t}</b><span>${open ? 'Disponibile' : `${icon('lock')} servono ${PERK_TIER_STARS[t]} ${icon('star')} (ne hai ${ts})`}</span></div><div class="rf-perks">${PERKS.filter((k) => k.tier === t).map((k) => { const own = p.perks.includes(k.id); return `<div class="rf-perk ${own ? 'own' : ''} ${open ? '' : 'locked'}" data-a="rf-perk" data-id="${k.id}" tabindex="0"><b>${esc(k.name)}</b><span>${esc(k.desc)}</span><em>${own ? `${icon('check')} Attivo` : `${icon('coin')} ${k.cost}`}</em></div>`; }).join('')}</div></div>`; }).join('');
  return `<p class="rf-lead">Spendi i gettoni guadagnati in partita: i potenziamenti sono permanenti e valgono in tutte le modalità (tranne la Sfida del giorno, uguale per tutti).</p>${tiers}
    <h3 class="rf-h">Armi</h3><div class="rf-arm">${WEAPON_IDS.map((id) => { const W = WEAPONS[id], o = weaponOpen(p, id); return `<div class="rf-wcard ${o ? '' : 'locked'}" style="--c:${W.color}"><i></i><b>${esc(W.name)}</b><span>${esc(W.desc)}</span><em>${o ? 'Sbloccata' : `${icon('lock')} ${W.stars} ${icon('star')}`}</em></div>`; }).join('')}</div>
    <p class="muted rf-note">Nelle partite trovi casse armi: la stessa arma sale di livello (fino a 3), una nuova va nel secondo slot (cambio con Q / Y / ⇄).</p>
    <h3 class="rf-h">Gadget</h3><div class="rf-arm">${GADGET_IDS.map((id) => { const G = GADGETS[id], o = gadgetOpen(p, id); return `<div class="rf-wcard ${o ? '' : 'locked'}" style="--c:#ffd23f"><i></i><b>${esc(G.name)}</b><span>${esc(G.desc)} Ricarica ${G.cd} s.</span><em>${o ? 'Sbloccato' : `${icon('lock')} ${esc(G.unlock.text)}`}</em></div>`; }).join('')}</div>`;
}
// ───────── Aspetto
const SHOP = { shell: { list: SHELLS, label: 'Scocche' }, trail: { list: TRAILS, label: 'Scie' }, shot: { list: SHOTS, label: 'Colpi' } };
function aspetto(p) {
  const T = SHOP[V.shop] ? V.shop : 'shell', S = SHOP[T];
  return `<div class="rf-look"><div class="rf-look-prev">${botSvg(p.shell, 260, SHOTS.find((s) => s.id === p.shot)?.c || '#ff7a2f')}<div class="rf-k">${esc(SHELLS.find((s) => s.id === p.shell)?.name)} · scia ${esc(TRAILS.find((s) => s.id === p.trail)?.name.toLowerCase())} · colpi ${esc(SHOTS.find((s) => s.id === p.shot)?.name.toLowerCase())}</div></div>
    <div><div class="rf-stabs">${Object.entries(SHOP).map(([k, s]) => `<button class="${k === T ? 'on' : ''}" data-a="rf-shop" data-id="${k}">${s.label}</button>`).join('')}</div>
    <div class="rf-items">${S.list.map((it) => { const own = p.owned[T].includes(it.id), on = p[T] === it.id; const sw = T === 'shell' ? `<i class="sw" style="background:linear-gradient(90deg,${it.c[0]} 55%,${it.c[1]} 55%)"></i>` : T === 'shot' ? `<i class="sw" style="background:${it.c ? `radial-gradient(circle, #fff 0 18%, ${it.c} 40%, transparent 72%)` : 'conic-gradient(#ffd23f, #ff7a2f, #ff4f8b, #3dffb0, #7d8cff, #36e0ff, #ffd23f)'}"></i>` : `<i class="sw tr-${it.id}"></i>`; return `<div class="rf-item ${on ? 'on' : ''} ${own ? '' : 'locked'}" data-a="rf-buy" data-k="${T}" data-id="${it.id}" tabindex="0">${sw}<b>${esc(it.name)}</b><span>${own ? (on ? 'In uso' : 'Tuo') : `${icon('coin')} ${it.cost}`}</span></div>`; }).join('')}</div></div></div>`;
}
// ───────── Comandi
function comandi(p) {
  const aa = p.opt.autoAim ?? (touchUI() && innerHeight > innerWidth);
  return `<div class="rf-help">
    <div><h3>Tastiera e mouse</h3><ul class="rf-keys"><li><kbd>W A S D</kbd> muovi</li><li><kbd>Mouse</kbd> mira · <kbd>clic</kbd> spara (tienilo premuto)</li><li><kbd>Spazio</kbd> scatto (invulnerabile per un attimo)</li><li><kbd>E</kbd> / <kbd>clic destro</kbd> gadget · <kbd>Q</kbd> cambia arma</li><li><kbd>Frecce</kbd> mira e spara senza mouse; senza mira il colpo va al Guasto più vicino</li><li><kbd>1</kbd>-<kbd>4</kbd> scegli la carta · <kbd>Esc</kbd> / <kbd>P</kbd> pausa</li></ul></div>
    <div><h3>Controller</h3><ul class="rf-keys"><li><kbd>Stick sinistro</kbd> muovi</li><li><kbd>Stick destro</kbd> mira e spara (con un filo di mira assistita)</li><li><kbd>RT</kbd> spara · <kbd>LB</kbd> / <kbd>A</kbd> scatto · <kbd>RB</kbd> / <kbd>X</kbd> gadget · <kbd>Y</kbd> cambia arma</li><li><kbd>Start</kbd> pausa · carte con croce e <kbd>A</kbd></li></ul></div>
    <div><h3>Touch</h3><ul class="rf-keys"><li>Metà sinistra: levetta per muoverti</li><li>Metà destra: levetta per mirare (spinta = fuoco)</li><li>Tasti Scatto, Gadget e ⇄ cambio arma</li></ul>
      <h3 class="mt16">Mira automatica (touch)</h3><div class="rf-seg"><button class="${aa ? 'on' : ''}" data-a="rf-opt" data-k="autoAim" data-v="1">Attiva</button><button class="${aa ? '' : 'on'}" data-a="rf-opt" data-k="autoAim" data-v="0">Due levette</button></div>
      <p class="muted">Con la mira automatica il robot spara da solo al Guasto più vicino: comoda col telefono in verticale.</p></div>
    <div><h3>Co-op sulla stessa tastiera</h3><ul class="rf-keys"><li>G1: <kbd>WASD</kbd> + mouse</li><li>G2: <kbd>I J K L</kbd> con mira automatica, <kbd>U</kbd> scatto, <kbd>O</kbd> gadget</li><li>Oppure <kbd>WASD</kbd> + <kbd>frecce</kbd> per mirare</li><li>Ogni controller collegato è un giocatore in più</li></ul></div>
  </div>`;
}

// ───────── results
function results(r, p, x) {
  const M = r.mission ? MISSIONS.find((m) => m.id === r.mission) : null;
  const title = r.daily ? 'Sfida del giorno' : M ? (r.won ? 'Missione compiuta!' : 'Missione fallita') : `${r.waves} ondate`;
  const sub = M ? `Missione ${M.id} · ${M.name}` : r.daily ? `${ARENA_INFO[r.arena].name} · ${r.twist ? 'variante del giorno' : ''}` : `Sopravvivenza · ${ARENA_INFO[r.arena].name}`;
  const next = M && r.won ? MISSIONS[MISSIONS.indexOf(M) + 1] : null;
  return `<div class="rf-res" role="dialog" aria-label="Risultati"><div class="rf-res-card ${r.won ? 'won' : ''}">
    <div class="rf-k">${esc(sub)}</div><h2>${esc(title)}</h2>
    ${M ? `<div class="rf-res-stars">${[0, 1, 2].map((i) => `<i class="${i < (r.stars || 0) ? 'on' : ''}" style="animation-delay:${0.25 + i * 0.25}s">★</i>`).join('')}</div>
      <ul class="rf-crit small"><li class="${r.won ? 'ok' : ''}">Missione ${r.won ? 'completata' : 'non completata'}</li><li class="${r.won && r.hurt <= M.hurt ? 'ok' : ''}">Danni subiti ${r.hurt} / ${M.hurt}</li><li class="${r.won && r.time <= M.par ? 'ok' : ''}">Tempo ${mmss(r.time)} / ${mmss(M.par)}</li></ul>` : ''}
    <div class="rf-res-stats"><div><b>${fmt(r.score)}</b><span>punti</span></div><div><b>${fmt(r.kills)}</b><span>Guasti</span></div><div><b>${r.waves}</b><span>ondate</span></div><div><b>${mmss(r.time)}</b><span>tempo</span></div><div><b>x${r.maxCombo}</b><span>combo max</span></div><div><b>+${fmt(r.gettoni + (x.dailyBonus || 0))}</b><span>gettoni</span></div></div>
    ${x.record ? '<div class="rf-res-big">Nuovo record!</div>' : ''}
    ${x.dailyBonus ? `<div class="rf-res-big">Bonus sfida del giorno: +${x.dailyBonus} gettoni</div>` : ''}
    ${x.unlocks.length ? `<ul class="rf-unl">${x.unlocks.map((u) => `<li>${icon('star')} ${esc(u)}</li>`).join('')}</ul>` : ''}
    ${r.n > 1 ? `<div class="rf-res-pl">${r.players.map((q, i) => `<div style="--c:${SEAT_COLORS[i]}"><b>${esc(r.names?.[i] || `G${i + 1}`)}</b><span>${q.kills} Guasti · ${q.hurt} danni · ${esc(WEAPONS[q.weapon].short)} ${q.lv}</span></div>`).join('')}</div>` : ''}
    ${r.online ? netButtons(r, next) : `<div class="rf-res-btns">${next ? `<button class="btn primary" data-a="rf-next" data-id="${next.id}">${icon('right')} Missione ${next.id}</button>` : ''}<button class="btn ${next ? '' : 'primary'}" data-a="rf-again">${icon('replay')} ${r.won ? 'Rigioca' : 'Riprova'}</button><button class="btn" data-a="rf-back">${icon('left')} Menu Raffica</button><button class="btn ghost" data-a="rf-hall">${icon('gamepad')} Baso Hub</button></div>`}
    <div class="rf-wallet-s">${icon('coin')} ${fmt(p.gettoni)} gettoni: spendili in Officina e Aspetto.</div>
  </div></div>`;
}

function netButtons(r, next) {
  if (!V.room?.isHost) return `<div class="rf-res-btns"><span class="muted rf-wait">${V.room ? 'L’host può far ripartire la partita per tutti…' : 'La stanza è chiusa.'}</span><button class="btn" data-a="rf-net-leave">${icon('left')} Esci dalla stanza</button></div>`;
  return `<div class="rf-res-btns">${next ? `<button class="btn primary" data-a="rf-net-next" data-id="${next.id}">${icon('right')} Missione ${next.id}</button>` : ''}<button class="btn ${next ? '' : 'primary'}" data-a="rf-net-again">${icon('replay')} Rigioca tutti insieme</button><button class="btn ghost" data-a="rf-net-leave">${icon('left')} Chiudi la stanza</button></div>`;
}
// store bookkeeping at the end of a run
function record(r) {
  const p = rfLoad(), x = { unlocks: [], record: false, dailyBonus: 0 };
  // an online guest: gettoni and totals only (stars, records and the daily stay with each one's own runs)
  if (r.online && V.run?.net?.role === 'guest') {
    p.gettoni += r.gettoni || 0; p.games++; p.kills += r.players?.[V.run.net.me]?.kills || 0; p.playT += r.time || 0;
    rfSave(p); return { p, x };
  }
  const starsBefore = totalStars(p), wOpen = WEAPON_IDS.filter((id) => weaponOpen(p, id)), gOpen = GADGET_IDS.filter((id) => gadgetOpen(p, id));
  let first = false;
  if (r.mode === 'campagna' && r.mission) {
    first = r.won && !(p.stars[r.mission] > 0);
    if (r.won) { p.stars[r.mission] = Math.max(p.stars[r.mission] || 0, r.stars || 0); p.wins++; }
    if (r.won && first && MISSIONS.find((m) => m.id === r.mission)?.boss) p.bosses++;
    if (r.score > (p.mbest[r.mission] || 0)) { x.record = !!p.mbest[r.mission]; p.mbest[r.mission] = r.score; }
    if (r.won) { const i = MISSIONS.findIndex((m) => m.id === r.mission); if (MISSIONS[i + 1]) p.mission = MISSIONS[i + 1].id; }
  } else if (r.daily) {
    const d = dailySpec();
    if (p.daily?.key !== r.daily || !p.daily.done) x.dailyBonus = d.reward;
    p.daily = { key: r.daily, done: true, best: Math.max(p.daily?.key === r.daily ? p.daily.best || 0 : 0, r.score) };
  } else if (r.mode === 'sopravvivenza') {
    const b = p.best[r.arena];
    if (!b || r.waves > b.waves || (r.waves === b.waves && r.score > b.score)) { x.record = !!b || r.waves > 0; p.best[r.arena] = { waves: r.waves, score: r.score }; }
  }
  r.gettoni = runGettoni({ ...r, first });
  p.gettoni += r.gettoni + x.dailyBonus; p.games++; p.kills += r.kills; p.playT += r.time; p.bestCombo = Math.max(p.bestCombo || 0, r.maxCombo || 0);
  // what this run opened
  for (const id of WEAPON_IDS) if (!wOpen.includes(id) && weaponOpen(p, id)) x.unlocks.push(`Nuova arma: ${WEAPONS[id].name}`);
  for (const id of GADGET_IDS) if (!gOpen.includes(id) && gadgetOpen(p, id)) x.unlocks.push(`Nuovo gadget: ${GADGETS[id].name}`);
  for (const t of [2, 3]) if (starsBefore < PERK_TIER_STARS[t] && totalStars(p) >= PERK_TIER_STARS[t]) x.unlocks.push(`Officina: potenziamenti di livello ${t}`);
  if (r.mission && r.won && first && MISSIONS[MISSIONS.findIndex((m) => m.id === r.mission) + 1]) x.unlocks.push(`Missione ${r.mission + 1} sbloccata`);
  rfSave(p);
  return { p, x };
}

function stopGame() { V.game?.destroy(); V.game = null; window.__raffica = null; }
function seatLooks(p, n) {
  const owned = p.owned.shell, sh = p.coop.shells || [];
  return Array.from({ length: n }, (_, i) => (i === 0 && n === 1 ? p.shell : owned.includes(sh[i]) ? sh[i] : owned[i % owned.length]));
}
// build the run config from the store and start it
function play(run) {
  const p = rfLoad();
  const n = run.seats?.length || 1;
  const looks = seatLooks(p, n);
  const perks = run.daily ? [] : p.perks;
  const seats = (run.seats || ['auto']).map((device, i) => ({ device, weapon: weaponOpen(p, p.weapon) ? p.weapon : 'chiodi', gadget: gadgetOpen(p, p.gadget) ? p.gadget : 'torretta', shell: looks[i], trail: i === 0 ? p.trail : 'scintille', shot: i === 0 ? p.shot : 'auto', perks }));
  V.run = { diff: p.diff, weapons: WEAPON_IDS.filter((id) => weaponOpen(p, id)), ...run, seats };
  V.playing = true; V.result = null;
  App.refresh();
}

registerScreen({
  id: 'raffica', full: true,
  render(params) {
    if (params?.from) V.from = params.from;
    if (params?.tab) { V.tab = params.tab; delete params.tab; }
    if (params?.join) { V.join = { code: params.join, local: !!params.local }; delete params.join; delete params.local; stopGame(); closeRoom(); V.playing = false; V.tab = 'gioca'; V.mode = 'online'; }
    if (params?.mode && !V.playing) { V.tab = 'gioca'; V.mode = params.mode === 'daily' ? 'home' : params.mode; if (params.mode === 'daily' && !V.quickDone) { V.quickDone = true; setTimeout(() => play({ mode: 'giornaliera', daily: dailySpec() })); } delete params.mode; }
    if (params?.quick && !V.playing && !V.quickDone) { V.quickDone = true; const p = rfLoad(); setTimeout(() => play({ mode: 'campagna', mission: nextMission(p).id, seed: 1000 + nextMission(p).id })); }
    if (V.playing) return `<div class="rf-stage dz-root" id="rf-root"><div class="rf-loading"><b>Raffica</b><span>Il robottino si accende…</span></div></div><div class="rf-over" id="rf-over"></div>`;
    return menu(rfLoad());
  },
  async mount() {
    if (V.join && !V.playing) { const j = V.join; V.join = null; lobby('join', { code: j.code, local: j.local }); return; }
    if (!V.playing) { requestAnimationFrame(() => document.querySelector('.rf-go .btn.primary, .rf-hero .btn.primary')?.focus({ preventScroll: true })); return; }
    const root = document.getElementById('rf-root');
    const run = V.run;
    try { music.setMood?.('orda'); } catch {}
    const { RafficaGame } = await import('../raffica/game.js');
    if (!V.playing || !root?.isConnected) return;
    const s = getSettings(), p = rfLoad();
    const tUI = touchUI();
    const g = V.game = new RafficaGame(root, {
      ...run, tier: gfxTier(), touchUI: tUI, autoAim: p.opt.autoAim ?? (tUI && innerHeight > innerWidth), volume: s.sound === false ? 0 : 1,
      onPause: (on) => {
        const ov = document.getElementById('rf-over'); if (!ov) return;
        const M = run.mission ? MISSIONS.find((m) => m.id === run.mission) : null;
        if (run.net) { ov.innerHTML = on ? `<div class="rf-pause" role="dialog" aria-label="Pausa"><h2>Pausa</h2><p>Online la partita non si ferma: il tuo robot resta fermo finché non riprendi.</p><button class="btn primary" data-a="rf-resume">${icon('play')} Riprendi</button><button class="btn ghost" data-a="rf-net-leave">${icon('left')} ${run.net.role === 'host' ? 'Chiudi la stanza' : 'Esci dalla stanza'}</button></div>` : ''; if (on) requestAnimationFrame(() => ov.querySelector('.btn')?.focus()); return; }
        ov.innerHTML = on ? `<div class="rf-pause" role="dialog" aria-label="Pausa"><h2>Pausa</h2><p>${M ? `Missione ${M.id} · ${esc(M.name)}` : run.daily ? 'Sfida del giorno' : `Sopravvivenza · ${esc(ARENA_INFO[run.arena]?.name || '')}`}</p>${M ? `<p class="rf-tip">${icon('bulb')} ${esc(M.tip)}</p>` : ''}<button class="btn primary" data-a="rf-resume">${icon('play')} Riprendi</button><button class="btn" data-a="rf-restart">${icon('replay')} Ricomincia</button><button class="btn ghost" data-a="rf-quit">${icon('left')} Esci</button></div>` : '';
        if (on) requestAnimationFrame(() => ov.querySelector('.btn')?.focus());
      },
      onEnd: (r) => {
        const { p: st, x } = record(r);
        V.result = { r, x };
        const ov = document.getElementById('rf-over'); if (!ov || !V.playing) return;
        ov.innerHTML = results(r, st, x);
        try { r.won || x.record ? sfx.win() : sfx.ok(); } catch {}
        requestAnimationFrame(() => ov.querySelector('.btn.primary')?.focus({ preventScroll: true }));
      },
    });
    window.__raffica = { game: g, get sim() { return g.sim; }, step: (dt = 1 / 60) => g.step(dt), render: () => g.render(), set hold(v) { g.hold = v; }, get hold() { return g.hold; } };
    try { await g.start(); } catch (e) { console.error(e); root.innerHTML = `<div class="rf-loading"><b>Impossibile avviare la partita</b><span>${esc(e.message || String(e))}</span><button class="btn mt16" data-a="rf-back">Indietro</button></div>`; }
  },
  unmount() { stopGame(); closeRoom(); V.playing = false; V.quickDone = false; },
  actions: {
    'rf-tab'(el) { V.tab = el.dataset.id; if (V.tab === 'gioca') V.mode = 'home'; App.refresh(); },
    'rf-mode'(el) { V.tab = 'gioca'; V.mode = el.dataset.id; App.refresh(); document.querySelector('.full-screen')?.scrollTo?.(0, 0); },
    'rf-mission'(el) { const p = rfLoad(), id = +el.dataset.id, i = MISSIONS.findIndex((m) => m.id === id); if (!missionOpen(p, i)) { sfx.bad?.(); App.toast('Missione bloccata', `Completa la missione ${id - 1} per aprirla.`, 'bad'); return; } p.mission = id; rfSave(p); App.refresh(); },
    'rf-arena'(el) { const p = rfLoad(); p.arena = el.dataset.id; rfSave(p); App.refresh(); },
    'rf-diff'(el) { const p = rfLoad(); p.diff = el.dataset.id; rfSave(p); App.refresh(); },
    'rf-weapon'(el) { const p = rfLoad(), id = el.dataset.id; if (!weaponOpen(p, id)) { sfx.bad?.(); App.toast('Arma bloccata', `${WEAPONS[id].name} si sblocca con ${WEAPONS[id].stars} stelle della campagna (ne hai ${totalStars(p)}).`, 'bad'); return; } p.weapon = id; rfSave(p); sfx.select?.(); App.refresh(); },
    'rf-gadget'(el) { const p = rfLoad(), id = el.dataset.id; if (!gadgetOpen(p, id)) { sfx.bad?.(); App.toast('Gadget bloccato', GADGETS[id].unlock.text + '.', 'bad'); return; } p.gadget = id; rfSave(p); sfx.select?.(); App.refresh(); },
    'rf-coop-n'(el) { const p = rfLoad(); p.coop.n = +el.dataset.id; const cur = p.coop.seats || []; p.coop.seats = defaultSeats(p.coop.n).map((d, i) => cur[i] || d); rfSave(p); App.refresh(); },
    'rf-coop-mode'(el) { const p = rfLoad(); p.coop.mode = el.dataset.id; rfSave(p); App.refresh(); },
    'rf-seat'(el) { const p = rfLoad(), i = +el.dataset.i, d = +el.dataset.d, seats = coopSeats(p), ids = DEVICES.map((x) => x.id); let j = ids.indexOf(seats[i]); j = (j + d + ids.length) % ids.length; seats[i] = ids[j]; p.coop.seats = seats; rfSave(p); App.refresh(); },
    'rf-seat-shell'(el) { const p = rfLoad(), i = +el.dataset.i; p.coop.shells = p.coop.shells.slice(); p.coop.shells[i] = el.dataset.id; rfSave(p); App.refresh(); },
    'rf-shop'(el) { V.shop = el.dataset.id; App.refresh(); },
    'rf-opt'(el) { const p = rfLoad(); p.opt[el.dataset.k] = el.dataset.v === '1'; rfSave(p); App.refresh(); },
    'rf-buy'(el) {
      const k = el.dataset.k, p = rfLoad(), it = SHOP[k]?.list.find((x) => x.id === el.dataset.id); if (!it) return;
      if (p.owned[k].includes(it.id)) { p[k] = it.id; rfSave(p); sfx.select?.(); App.refresh(); return; }
      if (p.gettoni < it.cost) { sfx.bad?.(); App.toast('Gettoni insufficienti', `Ti servono ancora ${it.cost - p.gettoni} gettoni per «${it.name}».`, 'bad'); return; }
      App.confirm(`Sbloccare «${it.name}»?`, `Costa ${it.cost} gettoni (ne hai ${p.gettoni}).`, () => { const q = rfLoad(); if (q.gettoni < it.cost) return; q.gettoni -= it.cost; q.owned[k].push(it.id); q[k] = it.id; rfSave(q); try { sfx.coin?.(); } catch {} App.refresh(); });
    },
    'rf-perk'(el) {
      const p = rfLoad(), k = PERKS.find((x) => x.id === el.dataset.id); if (!k || p.perks.includes(k.id)) return;
      if (!perkTierOpen(p, k.tier)) { sfx.bad?.(); App.toast('Livello bloccato', `Servono ${PERK_TIER_STARS[k.tier]} stelle della campagna.`, 'bad'); return; }
      if (p.gettoni < k.cost) { sfx.bad?.(); App.toast('Gettoni insufficienti', `«${k.name}» costa ${k.cost} gettoni (ne hai ${p.gettoni}).`, 'bad'); return; }
      App.confirm(`Comprare «${k.name}»?`, `${k.desc}. Costa ${k.cost} gettoni (ne hai ${p.gettoni}).`, () => { const q = rfLoad(); if (q.gettoni < k.cost || q.perks.includes(k.id)) return; q.gettoni -= k.cost; q.perks.push(k.id); rfSave(q); try { sfx.coin?.(); } catch {} App.refresh(); });
    },
    'rf-go-mission'(el) { const id = +el.dataset.id, p = rfLoad(), i = MISSIONS.findIndex((m) => m.id === id); if (!missionOpen(p, i)) return; p.mission = id; rfSave(p); play({ mode: 'campagna', mission: id, seed: 1000 + id }); },
    'rf-go-surv'() { const p = rfLoad(); play({ mode: 'sopravvivenza', arena: p.arena }); },
    'rf-go-coop'() { const p = rfLoad(), seats = coopSeats(p); p.coop.seats = seats; rfSave(p); if (p.coop.mode === 'campagna') play({ mode: 'campagna', mission: p.mission, seed: 1000 + p.mission, seats }); else play({ mode: 'sopravvivenza', arena: p.arena, seats }); },
    'rf-daily'() { play({ mode: 'giornaliera', daily: dailySpec() }); },
    'rf-card'(el) { V.game?.pickCard(+el.dataset.p, +el.dataset.k); },
    'rf-reroll'(el) { V.game?.pickCard(+el.dataset.p, 9); },
    'rf-resume'() { V.game?.togglePause(false); },
    'rf-restart'() { const run = V.run; stopGame(); V.run = { ...run, seed: run.mode === 'sopravvivenza' ? undefined : run.seed }; App.refresh(); },
    'rf-again'() { const run = V.run; stopGame(); V.playing = true; V.run = { ...run, seed: run.mode === 'sopravvivenza' ? undefined : run.seed }; App.refresh(); },
    'rf-next'(el) { const id = +el.dataset.id, run = V.run; stopGame(); play({ mode: 'campagna', mission: id, seed: 1000 + id, seats: run.seats.map((s) => s.device) }); },
    'rf-quit'() { stopGame(); V.playing = false; App.refresh(); },
    'rf-net-mode'(el) { const p = rfLoad(); p.online.mode = el.dataset.id; rfSave(p); App.refresh(); },
    'rf-net-host'() { lobby('host'); },
    'rf-net-join'() { lobby('choose', { canHost: false }); },
    'rf-net-again'() { if (V.room?.isHost) V.room.start(onlineCfg(V.room, { mode: V.run?.mode, mission: V.run?.mission })); },
    'rf-net-next'(el) { if (!V.room?.isHost) return; const id = +el.dataset.id, p = rfLoad(); p.mission = id; rfSave(p); V.room.start(onlineCfg(V.room, { mode: 'campagna', mission: id })); },
    'rf-net-leave'() { stopGame(); closeRoom(); V.playing = false; V.result = null; V.tab = 'gioca'; V.mode = 'online'; App.refresh(); },
    'rf-back'() { stopGame(); closeRoom(); V.playing = false; App.refresh(); },
    'rf-hall'() { stopGame(); closeRoom(); V.playing = false; App.go('launcher'); },
  },
});
// tests and tools can start any configuration directly
if (typeof window !== 'undefined') window.__rafficaPlay = (run) => play({ mode: 'sopravvivenza', arena: 'serra', ...run });
