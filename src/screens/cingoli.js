// Cingoli — menu (Poligono campaign map, Battaglia / Squadre seats, Sfida del giorno, enemies and controls),
// the live game, pause and results. Online (Battaglia / Squadre 2-4, CPU fill): host-authoritative rooms through
// src/net/lobby.js and src/cingoli/online.js; ?join=CODE&g=cingoli opens the lobby straight away.
import { App, registerScreen } from '../app.js';
import { icon } from '../ui/icons.js';
import { esc, pageHead } from '../ui/dom.js';
import { sfx, music } from '../ui/audio.js';
import { getSettings } from '../engine/state.js';
import { gfxTier } from '../ui/quality.js';
import { cgLoad, cgSave, totalStars, roomOpen, roomsDone } from '../cingoli/store.js';
import { MODES, DIFFS, DEVS, ARCH, ARCH_ORDER, PICKS, PICK_IDS, SEAT_COLORS, TEAM_NAMES, SEAT_NAMES, dailySpec, devName, W, H } from '../cingoli/meta.js';
import { campaignRoom, battleArena, dailyRoom, ROOM_COUNT, ARENAS, rosterSummary } from '../cingoli/rooms.js';
import { wantsTouch } from '../cingoli/input.js';
import '../cingoli/cingoli.css';

const V = { playing: false, game: null, from: 'launcher', run: null, attempt: 1, quickDone: false, result: null, room: null, roomOff: [], join: null };
const soloDev = () => (wantsTouch() ? 'touch' : 'mouse');
const fmt = (n) => Math.round(n || 0).toLocaleString('it-IT');
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const pads = () => { try { return [...(navigator.getGamepads?.() || [])].filter(Boolean).length; } catch { return 0; } };
const SQUAD = [['#3d8bff'], ['#17c3d6'], ['#ff4d5a'], ['#ff9a3d']];

// ---- tiny SVG of a room / arena (walls, crates, enemies, player)
function roomSvg(room, cls = '') {
  let s = '';
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const c = room.cells[y * W + x]; if (c === 1) s += `<rect x="${x}" y="${y}" width="1.02" height="1.02" fill="var(--cw)"/>`; else if (c === 2) s += `<rect x="${x + 0.12}" y="${y + 0.12}" width="0.76" height="0.76" fill="var(--cc)"/>`; }
  for (const e of room.enemies || []) s += `<circle cx="${e.x}" cy="${e.y}" r="${e.elite ? 0.75 : 0.62}" fill="${ARCH[e.a].color}" stroke="${e.elite ? '#ffd23f' : '#0008'}" stroke-width="0.18"/>`;
  if (room.player) s += `<circle cx="${room.player[0]}" cy="${room.player[1]}" r="0.64" fill="#3d8bff" stroke="#fff" stroke-width="0.2"/>`;
  (room.spawns || []).forEach((p, i) => { s += `<circle cx="${p[0]}" cy="${p[1]}" r="0.6" fill="${SEAT_COLORS[i][0]}" stroke="#fff" stroke-width="0.15"/>`; });
  return `<svg class="cg-map ${cls}" viewBox="0 0 ${W} ${H}" aria-hidden="true"><rect width="${W}" height="${H}" fill="var(--cf)"/>${s}</svg>`;
}

// ---- seats: unique devices, at least one human
function fixSeats(p) {
  const n = p.mode === 'campagna' || p.mode === 'sfida' ? 1 : p.mode === 'squadre' ? 4 : Math.max(2, Math.min(4, p.n || 2));
  const touch = wantsTouch(), taken = new Set(), out = [];
  const pool = touch ? ['touch', 'cpu'] : ['mouse', 'kb1', 'kb2', ...Array.from({ length: Math.min(4, pads()) }, (_, i) => `pad${i}`)];
  for (let i = 0; i < n; i++) {
    let d = p.seats[i];
    if (i >= 1 && p.mode !== 'battaglia' && p.mode !== 'squadre') d = 'cpu';
    if (d !== 'cpu' && (taken.has(d) || !DEVS.some((x) => x.id === d))) d = pool.find((x) => !taken.has(x) && x !== 'cpu') || 'cpu';
    if (i === 0 && d === 'cpu') d = pool.find((x) => x !== 'cpu') || 'mouse';
    if (d !== 'cpu') taken.add(d); out.push(d);
  }
  if (touch && n === 1) out[0] = 'touch';
  return out;
}
function cycleDev(p, i) {
  const seats = fixSeats(p), order = DEVS.map((d) => d.id), cur = order.indexOf(seats[i]);
  const used = new Set(seats.filter((_, k) => k !== i && seats[k] !== 'cpu'));
  for (let k = 1; k <= order.length; k++) { const d = order[(cur + k) % order.length]; if (d === 'cpu' ? i > 0 : !used.has(d)) { seats[i] = d; break; } }
  p.seats = [...seats, ...p.seats.slice(seats.length)];
}

// ---- menu pieces
function modeCards(p) {
  const d = dailySpec(), dn = p.daily?.key === d.key && p.daily.done;
  const info = { campagna: `${roomsDone(p)}/${ROOM_COUNT} stanze · ${totalStars(p)}/${ROOM_COUNT * 3} stelle`, battaglia: 'Fino a 4 carri, CPU di riserva', squadre: 'Blu contro Rossi', online: 'Crea una stanza o entra con un codice', sfida: dn ? `Oggi: ${mmss(p.daily.best)}` : d.twist.name };
  return `<div class="cg-modes">${Object.values(MODES).map((m) => `<div class="cg-mode ${p.mode === m.id ? 'on' : ''}" data-a="cg-mode" data-id="${m.id}" tabindex="0">${icon(m.icon)}<b>${esc(m.name)}</b><span>${esc(m.sub)}</span><em>${esc(info[m.id])}</em></div>`).join('')}</div>`;
}
function roomGrid(p) {
  return `<div class="cg-rooms">${Array.from({ length: ROOM_COUNT }, (_, i) => i + 1).map((n) => {
    const open = roomOpen(p, n), st = p.stars[n] || 0, boss = n % 10 === 0;
    return `<button class="cg-room ${p.room === n ? 'on' : ''} ${open ? '' : 'locked'} ${boss ? 'boss' : ''}" data-a="cg-room" data-id="${n}" ${open ? '' : 'aria-disabled="true"'}><b>${open ? n : icon('lock')}</b><span>${[1, 2, 3].map((k) => `<i class="${k <= st ? 'on' : ''}">★</i>`).join('')}</span></button>`;
  }).join('')}</div>`;
}
function roster(room) {
  const m = {}; for (const e of room.enemies) { const k = e.a + (e.elite ? '+' : ''); m[k] = (m[k] || 0) + 1; }
  return Object.entries(m).map(([k, n]) => { const a = ARCH[k[0]]; return `<span class="cg-chip" style="--c:${a.color}"><i></i>${n > 1 ? n + '× ' : ''}${esc(a.name)}${k.endsWith('+') ? ' ★' : ''}</span>`; }).join('');
}
function campaignPanel(p) {
  const room = campaignRoom(p.room), seats = fixSeats(p), best = p.best[p.room];
  return `<section class="cg-panel"><div class="cg-pl">
    <h3>Stanze del Poligono</h3>${roomGrid(p)}
    <p class="cg-hint">${icon('star')} ★ stanza superata · ★★ senza perdere un carro · ★★★ senza perdere un carro e sotto il tempo par.</p>
  </div><div class="cg-pr">
    <div class="cg-detail"><div class="cg-k">Stanza ${p.room} di ${ROOM_COUNT}${p.room % 10 === 0 ? ' · Sfida finale' : ''}</div><h2>${esc(room.lay)}</h2>
      ${roomSvg(room, 'big')}
      <div class="cg-chips">${roster(room)}</div>
      <div class="cg-meta"><span>Tempo par <b>${mmss(room.par)}</b></span><span>${best ? `Il tuo record <b>${mmss(best)}</b>` : 'Nessun record'}</span></div>
    </div>
    ${diffSeg(p)}${seatPicker(p, seats, false)}
    <div class="cg-go"><button class="btn primary big" data-a="cg-play">${icon('play')} ${p.stars[p.room] ? 'Rigioca' : 'Gioca'} stanza ${p.room}</button></div>
  </div></section>`;
}
function diffSeg(p) { return `<h3>Difficoltà dei nemici</h3><div class="cg-seg">${Object.entries(DIFFS).map(([id, d]) => `<button class="${p.diff === id ? 'on' : ''}" data-a="cg-diff" data-id="${id}">${d.name}</button>`).join('')}</div>`; }
function seatPicker(p, seats, multi) {
  const sq = p.mode === 'squadre';
  const rows = seats.map((d, i) => {
    const col = sq ? SQUAD[i][0] : SEAT_COLORS[i][0], nm = sq ? `${TEAM_NAMES[i < 2 ? 0 : 1]} ${(i % 2) + 1}` : multi ? SEAT_NAMES[i] : 'Comandi';
    const dv = DEVS.find((x) => x.id === d);
    return `<button class="cg-seatrow" data-a="cg-dev" data-i="${i}" style="--c:${col}"><i></i><b>${esc(nm)}</b><span>${esc(dv.name)}</span><small>${esc(dv.keys)}</small>${icon('right')}</button>`;
  }).join('');
  return `<h3>${multi ? 'Posti e comandi' : 'Comandi'}</h3><div class="cg-seats-pick">${rows}</div>${multi ? '<p class="cg-hint">Tocca un posto per cambiare i comandi. Le tastiere A e B, la tastiera con mouse e i controller si possono usare insieme: la torretta delle tastiere si punta da sola sul nemico più vicino.</p>' : ''}`;
}
function battlePanel(p) {
  const seats = fixSeats(p), sq = p.mode === 'squadre', n = seats.length;
  const A = p.arena >= 0 ? battleArena(p.arena) : null;
  return `<section class="cg-panel"><div class="cg-pl">
    <h3>Arena</h3><div class="cg-arenas"><button class="cg-arena ${p.arena < 0 ? 'on' : ''}" data-a="cg-arena" data-id="-1"><b>?</b><span>Casuale</span></button>${ARENAS.map((a, i) => { const r = battleArena(i); return `<button class="cg-arena ${p.arena === i ? 'on' : ''}" data-a="cg-arena" data-id="${i}">${roomSvg(r, 'sm')}<span>${esc(a.name)}</span></button>`; }).join('')}</div>
    <h3>Vittorie per vincere</h3><div class="cg-seg">${[2, 3, 5, 7].map((k) => `<button class="${p.target === k ? 'on' : ''}" data-a="cg-target" data-id="${k}">${k} round</button>`).join('')}</div>
    ${sq ? '' : `<h3>Giocatori</h3><div class="cg-seg">${[2, 3, 4].map((k) => `<button class="${n === k ? 'on' : ''}" data-a="cg-n" data-id="${k}">${k}</button>`).join('')}</div>`}
    ${diffSeg(p).replace('dei nemici', 'della CPU')}
    ${A ? '' : ''}
  </div><div class="cg-pr">${seatPicker(p, seats, true)}
    <p class="cg-hint">${sq ? 'Squadre: i colpi degli alleati passano oltre, ma le mine e le esplosioni colpiscono tutti.' : 'Ogni round dura fino a 90 secondi: vince l’ultimo carro rimasto.'}</p>
    <div class="cg-go"><button class="btn primary big" data-a="cg-play">${icon('play')} Via!</button></div>
  </div></section>`;
}
function onlinePanel(p) {
  const O = p.online, sq = O.kind === 'squadre';
  const seg = (title, act, list, cur) => `<h3>${title}</h3><div class="cg-seg">${list.map(([id, nm]) => `<button class="${String(cur) === String(id) ? 'on' : ''}" data-a="${act}" data-id="${id}">${esc(nm)}</button>`).join('')}</div>`;
  return `<section class="cg-panel"><div class="cg-pl">
    <h3>Arena</h3><div class="cg-arenas"><button class="cg-arena ${p.arena < 0 ? 'on' : ''}" data-a="cg-arena" data-id="-1"><b>?</b><span>Casuale</span></button>${ARENAS.map((a, i) => { const r = battleArena(i); return `<button class="cg-arena ${p.arena === i ? 'on' : ''}" data-a="cg-arena" data-id="${i}">${roomSvg(r, 'sm')}<span>${esc(a.name)}</span></button>`; }).join('')}</div>
    ${seg('Partita', 'cg-net-kind', [['battaglia', 'Battaglia'], ['squadre', 'Squadre 2 contro 2']], O.kind)}
    ${sq ? seg('Squadre', 'cg-net-sides', [['contro', 'Giocatori divisi'], ['insieme', 'Giocatori insieme']], O.sides) : seg('Posti vuoti', 'cg-net-cpu', [[1, 'CPU fino a 4'], [0, 'Solo giocatori']], O.cpu ? 1 : 0)}
    <h3>Vittorie per vincere</h3><div class="cg-seg">${[2, 3, 5, 7].map((k) => `<button class="${p.target === k ? 'on' : ''}" data-a="cg-target" data-id="${k}">${k} round</button>`).join('')}</div>
    ${diffSeg(p).replace('dei nemici', 'della CPU')}
  </div><div class="cg-pr"><div class="cg-detail"><div class="cg-k">${icon('globe')} Online</div><h2>Da 2 a 4 carri</h2><p>Ognuno gioca sul suo dispositivo, con mouse e tastiera, controller o touch. Chi crea la stanza sceglie arena e regole e dà il codice agli altri.${sq ? ' In Squadre i posti vuoti li guida la CPU.' : ''}</p></div>
    <p class="cg-hint">${icon('info')} ${sq ? (O.sides === 'insieme' ? 'Giocatori insieme: gli umani fanno squadra nei Blu contro i Rossi della CPU.' : 'Giocatori divisi: gli umani si alternano tra Blu e Rossi.') : 'Chi crea la stanza fa da arbitro: serve una connessione stabile.'}</p>
    <div class="cg-go"><button class="btn" data-a="cg-net-join">${icon('right')} Entra con un codice</button><button class="btn primary big" data-a="cg-net-host">${icon('globe')} Crea una stanza</button></div>
  </div></section>`;
}
function dailyPanel(p) {
  const d = dailySpec(), room = dailyRoom(d), st = p.daily?.key === d.key ? p.daily : null;
  const dt = new Date().toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' });
  const seats = fixSeats(p);
  return `<section class="cg-panel"><div class="cg-pl"><div class="cg-detail"><div class="cg-k">${icon('calendar')} Sfida del giorno · ${esc(dt)}</div><h2>${esc(d.twist.name)}</h2><p>${esc(d.twist.desc)}. Stessa stanza e stessi nemici per tutti, oggi.</p>${roomSvg(room, 'big')}<div class="cg-chips">${roster(room)}</div>
    <div class="cg-meta"><span>${st?.done ? `Miglior tempo di oggi <b>${mmss(st.best)}</b>` : 'Non ancora superata'}</span></div></div></div>
    <div class="cg-pr">${diffSeg(p)}${seatPicker(p, seats, false)}<div class="cg-go"><button class="btn primary big" data-a="cg-play">${icon('play')} ${st?.done ? 'Riprova' : 'Gioca'}</button></div></div></section>`;
}
function guide() {
  return `<section class="cg-guide"><h3>Nemici del Poligono</h3><div class="cg-arch">${ARCH_ORDER.map((k) => { const a = ARCH[k]; return `<div class="cg-ac" style="--c:${a.color}"><i></i><b>${esc(a.name)}</b><span>${esc(a.desc)}</span></div>`; }).join('')}</div>
    <h3>Bonus</h3><div class="cg-arch">${PICK_IDS.map((k) => { const a = PICKS[k]; return `<div class="cg-ac" style="--c:${a.color}"><i></i><b>${esc(a.name)}</b><span>${esc(a.desc)}</span></div>`; }).join('')}</div>
    <h3>Comandi</h3><div class="cg-keys">${DEVS.filter((d) => d.id !== 'cpu' && d.id !== 'pad1' && d.id !== 'pad2' && d.id !== 'pad3').map((d) => `<div><b>${esc(d.name)}</b><span>${esc(d.keys)}</span></div>`).join('')}<div><b>Pausa</b><span>Esc / P · Start del controller</span></div></div>
    <p class="cg-hint">I colpi rimbalzano sui muri (una volta, due con il bonus Rimbalzo) e distruggono le casse. Il mirino tratteggiato mostra il primo rimbalzo; si può spegnere nelle opzioni. Attenzione al tuo stesso colpo di ritorno!</p></section>`;
}
function menu(p) {
  const panel = p.mode === 'campagna' ? campaignPanel(p) : p.mode === 'sfida' ? dailyPanel(p) : p.mode === 'online' ? onlinePanel(p) : battlePanel(p);
  return `<div class="full-screen cg-menu">
    ${pageHead({ back: V.from, eyebrow: 'Baso Hub · Azione', title: 'Cingoli', sub: 'Battaglie di carri armati dall’alto: rimbalza i colpi sui muri, spacca le casse, evita le mine.', right: `<div class="cg-wallet"><div class="w-k">Poligono</div><b>${icon('star')} ${totalStars(p)}</b><div class="w-s">${roomsDone(p)}/${ROOM_COUNT} stanze · ${p.wins} vittorie</div></div>` })}
    <div class="cg-setup">${modeCards(p)}${panel}
      <section class="cg-opts"><h3>Opzioni</h3><label class="cg-toggle"><input type="checkbox" data-a="cg-guide" ${p.guide ? 'checked' : ''}><span>Mirino tratteggiato con il primo rimbalzo</span></label></section>
      ${guide()}</div></div>`;
}

// ---- results / pause
function resultCampaign(r, p, st) {
  const last = r.room >= ROOM_COUNT;
  if (!r.won) return `<div class="cg-res" role="dialog" aria-label="Risultato"><div class="cg-res-card lost"><div class="cg-k">Stanza ${r.room}</div><h2>Carro distrutto</h2><p>${r.killer ? `${esc(r.killer)} dopo ${mmss(r.time)}.` : `Sei stato eliminato in ${mmss(r.time)}.`} ${r.attempts > 1 ? `Tentativo ${r.attempts}: ritenta!` : 'Ritenta: la stanza riparte sempre uguale, impara gli schemi dei nemici.'}</p>
    <div class="cg-res-btns"><button class="btn primary" data-a="cg-retry">${icon('replay')} Riprova</button><button class="btn" data-a="cg-back">${icon('left')} Menu</button></div></div></div>`;
  return `<div class="cg-res" role="dialog" aria-label="Risultato"><div class="cg-res-card"><div class="cg-k">Stanza ${r.room} superata${r.newBest ? ' · nuovo record!' : ''}</div><h2>${last ? 'Poligono completato!' : 'Ottimo tiro!'}</h2>
    <div class="cg-stars">${[1, 2, 3].map((k) => `<i class="${k <= r.stars ? 'on' : ''}" style="--d:${k * 0.22}s">★</i>`).join('')}</div>
    <div class="cg-res-stats"><div><b>${mmss(r.time)}</b><span>tempo (par ${mmss(r.par)})</span></div><div><b>${r.attempts}</b><span>${r.attempts === 1 ? 'tentativo' : 'tentativi'}</span></div><div><b>${r.kills}</b><span>nemici</span></div></div>
    <p class="cg-hint">${r.stars === 3 ? 'Perfetto!' : r.stars === 2 ? `Per la terza stella chiudi sotto ${mmss(r.par)}.` : 'Per la seconda stella supera la stanza al primo tentativo.'}</p>
    <div class="cg-res-btns">${last ? '' : `<button class="btn primary" data-a="cg-next">${icon('right')} Stanza ${r.room + 1}</button>`}<button class="btn ${last ? 'primary' : ''}" data-a="cg-retry">${icon('replay')} Rigioca</button><button class="btn" data-a="cg-back">${icon('left')} Menu</button></div></div></div>`;
}
function resultDaily(r) {
  return `<div class="cg-res" role="dialog" aria-label="Risultato"><div class="cg-res-card ${r.won ? '' : 'lost'}"><div class="cg-k">Sfida del giorno · ${esc(r.twist || '')}</div><h2>${r.won ? 'Sfida superata!' : 'Carro distrutto'}</h2>${r.won ? `<div class="cg-res-stats"><div><b>${mmss(r.time)}</b><span>tempo</span></div><div><b>${r.kills}</b><span>nemici</span></div></div>${r.newBest ? '<div class="cg-res-big">Nuovo record di oggi!</div>' : ''}` : '<p>Ritenta: la stanza è sempre la stessa.</p>'}
    <div class="cg-res-btns"><button class="btn primary" data-a="cg-retry">${icon('replay')} ${r.won ? 'Migliora il tempo' : 'Riprova'}</button><button class="btn" data-a="cg-back">${icon('left')} Menu</button></div></div></div>`;
}
function resultBattle(r) {
  const sq = r.mode === 'squadre', w = r.winner, net = r.online && V.room;
  const title = w < 0 ? 'Pareggio' : sq ? `Vincono i ${TEAM_NAMES[w]}!` : `${r.seats[w].name} vince la battaglia!`;
  const rows = (sq ? [0, 1] : r.seats.map((_, i) => i)).map((tm) => { const s = r.seats.find((x) => x.team === tm), nm = sq ? TEAM_NAMES[tm] : s.name; return `<li class="${tm === w ? 'win' : ''}" style="--c:${s.color}"><i></i><b>${esc(nm)}${!sq && s.cpu ? ' · CPU' : ''}</b><span>${r.wins[tm]} round</span></li>`; }).join('');
  const btns = net ? (V.room.isHost ? `<button class="btn primary" data-a="cg-net-again">${icon('replay')} Rivincita</button>` : '<p>Aspetta che chi ha creato la stanza avvii la rivincita…</p>') + `<button class="btn ghost" data-a="cg-net-leave">${icon('left')} Esci dalla stanza</button>`
    : r.online ? `<button class="btn primary" data-a="cg-net-leave">${icon('left')} Menu</button>`
    : `<button class="btn primary" data-a="cg-retry">${icon('replay')} Rivincita</button><button class="btn" data-a="cg-back">${icon('left')} Menu</button><button class="btn ghost" data-a="cg-hall">${icon('gamepad')} Baso Hub</button>`;
  return `<div class="cg-res" role="dialog" aria-label="Risultato"><div class="cg-res-card"><div class="cg-k">${esc(r.arena)} · ${r.round} round${r.online ? ' · online' : ''}</div><h2>${esc(title)}</h2><ol class="cg-rank">${rows}</ol>
    <div class="cg-res-btns">${btns}</div></div></div>`;
}

function stopGame() { V.game?.destroy(); V.game = null; window.__cingoli = null; }
function closeRoom() { for (const f of V.roomOff) f(); V.roomOff = []; try { V.room?.close(); } catch (e) { console.warn(e); } V.room = null; }

// ---- online: host-authoritative rooms (src/net/lobby.js)
function onlineCfg(room) {
  const p = cgLoad(), O = p.online, sq = O.kind === 'squadre';
  const seats = room.seats.filter((s) => s.connected).sort((a, b) => a.seat - b.seat).slice(0, 4);
  const nm = (s) => String(s.name || '').slice(0, 16);
  let order, names;
  if (sq) {
    // tank slots 0,1 = Blu, 2,3 = Rossi; humans split between the teams or all together, CPU in the rest
    const slots = O.sides === 'insieme' ? [0, 1, 2, 3] : [0, 2, 1, 3];
    order = [-1, -1, -1, -1]; names = ['', '', '', ''];
    seats.forEach((s, k) => { order[slots[k]] = s.seat; names[slots[k]] = nm(s); });
    for (let i = 0; i < 4; i++) if (order[i] < 0) names[i] = `${TEAM_NAMES[i < 2 ? 0 : 1]} ${(i % 2) + 1}`;
  } else {
    order = seats.map((s) => s.seat); names = seats.map(nm);
    if (O.cpu) while (order.length < 4) { order.push(-1); names.push(SEAT_NAMES[order.length - 1]); }
  }
  const arena = p.arena >= 0 && p.arena < ARENAS.length ? p.arena : Math.floor(Math.random() * ARENAS.length);
  return { game: 'cingoli', kind: sq ? 'squadre' : 'battaglia', order, names, arena, rounds: p.target, diff: p.diff, seed: (Date.now() & 0xffffff) + 13 };
}
function startOnline(room, cfg) {
  const me = Array.isArray(cfg?.order) ? cfg.order.indexOf(room.mySeat) : -1;
  const n = Array.isArray(cfg?.order) ? cfg.order.length : 0, sq = cfg?.kind === 'squadre';
  if (me < 0 || cfg.game !== 'cingoli' || n < 2 || n > 4 || (sq && n !== 4)) { App.toast('Stanza non valida', 'Questa stanza non è una partita di Cingoli.', 'bad'); closeRoom(); V.playing = false; App.refresh(); return; }
  stopGame();
  const seats = cfg.order.map((seat, i) => ({ dev: seat < 0 ? 'cpu' : i === me ? soloDev() : 'remote', name: String(cfg.names?.[i] || SEAT_NAMES[i]).slice(0, 20) }));
  V.run = { mode: sq ? 'squadre' : 'battaglia', arena: Math.max(0, Math.min(ARENAS.length - 1, cfg.arena | 0)), rounds: Math.max(1, Math.min(9, cfg.rounds | 0 || 3)), diff: DIFFS[cfg.diff] ? cfg.diff : 'normale', guide: cgLoad().guide, seed: cfg.seed | 0, seats, net: { role: room.isHost ? 'host' : 'guest', room, me, order: cfg.order, names: cfg.names } };
  V.attempt = 1; V.playing = true; V.result = null;
  try { sfx.ok?.(); } catch {}
  if (App.cur === 'cingoli') App.refresh();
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
        const ov = document.getElementById('cg-over');
        if (ov) ov.innerHTML = `<div class="cg-pause" role="dialog" aria-label="Stanza chiusa"><h2>Partita interrotta</h2><p>${esc(why === 'host-left' ? 'Chi ha creato la stanza l’ha chiusa.' : why === 'lost' ? 'Collegamento perso.' : 'La stanza è stata chiusa.')}</p><button class="btn primary" data-a="cg-net-leave">${icon('left')} Menu di Cingoli</button></div>`;
      } else App.toast('Stanza chiusa', 'La stanza online non è più aperta.', 'bad');
    }));
  }
  startOnline(room, cfg);
}
async function lobby(mode, extra = {}) {
  const { openLobby } = await import('../net/lobby.js');
  const p = cgLoad(), O = p.online, sq = O.kind === 'squadre', A = p.arena >= 0 ? ARENAS[p.arena] : null;
  const what = `${sq ? 'Squadre 2 contro 2' : 'Battaglia'} · ${A ? A.name : 'arena casuale'} · primo a ${p.target}`;
  openLobby({
    game: 'cingoli', title: 'Cingoli online', sub: mode === 'host' ? `${what} · da 2 a 4 giocatori${sq || O.cpu ? ', i posti vuoti li guida la CPU' : ''}.` : 'Battaglia o Squadre da 2 a 4, ognuno sul suo dispositivo.',
    max: 4, min: 2, fast: true, meta: { what }, mode, ...extra,
    startCfg: (room) => onlineCfg(room), onStart: (room, cfg) => playOnline(room, cfg),
  });
}
function runCfg(p) {
  const seats = fixSeats(p).map((dev) => ({ dev }));
  const cfg = { mode: p.mode, diff: p.diff, seats, rounds: p.target, guide: p.guide };
  if (p.mode === 'campagna') cfg.room = p.room;
  else if (p.mode === 'sfida') cfg.daily = dailySpec();
  else cfg.arena = p.arena >= 0 ? p.arena : Math.floor(Math.random() * ARENAS.length);
  return cfg;
}

registerScreen({
  id: 'cingoli', full: true,
  render(params) {
    if (params?.from) V.from = params.from; else if (params?.to === 'cingoli') V.from = 'launcher';
    if (params?.join) { V.join = { code: params.join, local: !!params.local }; delete params.join; delete params.local; stopGame(); closeRoom(); V.playing = false; const p = cgLoad(); p.mode = 'online'; cgSave(p); }
    if (params?.mode && MODES[params.mode]) { const p = cgLoad(); p.mode = params.mode; if (params.room) p.room = Math.max(1, Math.min(ROOM_COUNT, params.room | 0)); cgSave(p); delete params.mode; delete params.room; }
    if (params?.quick && !V.playing && !V.quickDone && cgLoad().mode !== 'online') { V.quickDone = true; V.playing = true; V.attempt = 1; V.run = runCfg(cgLoad()); }
    if (V.playing) return `<div class="cg-stage dz-root" id="cg-stage"><div class="cg-root" id="cg-root"><div class="cg-loading">Si accendono i motori…</div></div><div class="cg-over" id="cg-over"></div></div>`;
    return menu(cgLoad());
  },
  async mount() {
    if (V.join && !V.playing) { const j = V.join; V.join = null; lobby('join', { code: j.code, local: j.local }); return; }
    if (!V.playing) return;
    V.result = null;
    const root = document.getElementById('cg-root'), p = cgLoad(), run0 = V.run;
    try { music.setMood?.('orda'); } catch {}
    const { CingoliGame } = await import('../cingoli/game.js');
    if (!V.playing || !root?.isConnected || V.run !== run0) return;
    const s = getSettings(), run = V.run || runCfg(p), r0 = run;
    const g = V.game = new CingoliGame(root, {
      ...r0, attempt: V.attempt, tier: gfxTier(), touchUI: wantsTouch(), volume: s.sound === false ? 0 : 0.6,
      onPause: (on) => {
        const ov = document.getElementById('cg-over'); if (!ov || V.result) return;
        if (r0.net) ov.innerHTML = on ? `<div class="cg-pause" role="dialog" aria-label="Pausa"><h2>Pausa</h2><p>Online la partita non si ferma: il tuo carro resta fermo finché non riprendi.</p><button class="btn primary" data-a="cg-resume">${icon('play')} Riprendi</button><button class="btn ghost" data-a="cg-net-leave">${icon('left')} ${r0.net.role === 'host' ? 'Chiudi la stanza' : 'Esci dalla stanza'}</button></div>` : '';
        else ov.innerHTML = on ? `<div class="cg-pause" role="dialog" aria-label="Pausa"><h2>Pausa</h2><button class="btn primary" data-a="cg-resume">${icon('play')} Riprendi</button><button class="btn" data-a="cg-restart">${icon('replay')} Ricomincia</button><button class="btn ghost" data-a="cg-quit">${icon('left')} Esci</button></div>` : '';
        if (on) requestAnimationFrame(() => ov.querySelector('.btn')?.focus());
      },
      onEnd: (r) => {
        const st = cgLoad(); st.games++;
        if (r.mode === 'campagna') {
          if (r.won) {
            st.wins++; st.kills += r.kills; st.stars[r.room] = Math.max(st.stars[r.room] || 0, r.stars);
            r.newBest = !st.best[r.room] || r.time < st.best[r.room]; if (r.newBest) st.best[r.room] = Math.round(r.time * 10) / 10;
            if (r.room < ROOM_COUNT) st.room = r.room + 1;
          }
        } else if (r.mode === 'sfida') {
          if (r.won) { const d = dailySpec(); const prev = st.daily?.key === d.key ? st.daily : null; r.newBest = !prev?.done || r.time < prev.best; st.daily = { key: d.key, done: true, best: prev?.done ? Math.min(prev.best, Math.round(r.time * 10) / 10) : Math.round(r.time * 10) / 10 }; st.wins++; }
        } else if (r.online) {
          const me = r0.net?.me ?? 0, myTeam = r.mode === 'squadre' ? (me < 2 ? 0 : 1) : me;
          st.rounds += r.round || 0; st.kills += r.kills?.[me] || 0; if (r.winner >= 0 && r.winner === myTeam) st.wins++;
        } else { st.rounds += r.round; if (r.winner >= 0 && !r.seats[r.winner].cpu) st.wins++; }
        cgSave(st); V.result = r;
        setTimeout(() => {
          const ov = document.getElementById('cg-over'); if (!ov || !V.playing || V.result !== r) return;
          ov.innerHTML = r.mode === 'campagna' ? resultCampaign(r, st) : r.mode === 'sfida' ? resultDaily(r) : resultBattle(r);
          try { (r.won || r.winner >= 0) ? sfx.win() : sfx.ok(); } catch {}
          requestAnimationFrame(() => ov.querySelector('.btn.primary')?.focus({ preventScroll: true }));
        }, 300);
      },
    });
    window.__cingoli = { game: g, get sim() { return g.sim; }, get hold() { return g.hold; }, set hold(v) { g.hold = v; }, step: (dt) => g.step(dt), render: () => g.render() };
    try { await g.start(); } catch (e) { console.error(e); root.innerHTML = `<div class="cg-loading">Impossibile avviare il gioco: ${esc(e.message || String(e))}<br><button class="btn mt16" data-a="cg-back">Indietro</button></div>`; }
  },
  unmount() { stopGame(); closeRoom(); V.playing = false; V.quickDone = false; V.result = null; },
  actions: {
    'cg-mode'(el) { const p = cgLoad(); p.mode = el.dataset.id; cgSave(p); App.refresh(); },
    'cg-room'(el) { const p = cgLoad(), n = +el.dataset.id; if (!roomOpen(p, n)) { sfx.bad?.(); App.toast('Stanza bloccata', `Supera la stanza ${n - 1} per aprire la ${n}.`, 'bad'); return; } p.room = n; cgSave(p); App.refresh(); },
    'cg-diff'(el) { const p = cgLoad(); p.diff = el.dataset.id; cgSave(p); App.refresh(); },
    'cg-target'(el) { const p = cgLoad(); p.target = +el.dataset.id; cgSave(p); App.refresh(); },
    'cg-n'(el) { const p = cgLoad(); p.n = +el.dataset.id; cgSave(p); App.refresh(); },
    'cg-arena'(el) { const p = cgLoad(); p.arena = +el.dataset.id; cgSave(p); App.refresh(); },
    'cg-dev'(el) { const p = cgLoad(); p.seats = fixSeats(p).concat(p.seats.slice(fixSeats(p).length)); cycleDev(p, +el.dataset.i); cgSave(p); App.refresh(); },
    'cg-guide'(el) { const p = cgLoad(); p.guide = !!el.checked; cgSave(p); },
    'cg-net-kind'(el) { const p = cgLoad(); p.online.kind = el.dataset.id === 'squadre' ? 'squadre' : 'battaglia'; cgSave(p); App.refresh(); },
    'cg-net-cpu'(el) { const p = cgLoad(); p.online.cpu = el.dataset.id === '1'; cgSave(p); App.refresh(); },
    'cg-net-sides'(el) { const p = cgLoad(); p.online.sides = el.dataset.id === 'insieme' ? 'insieme' : 'contro'; cgSave(p); App.refresh(); },
    'cg-net-host'() { lobby('host'); },
    'cg-net-join'() { lobby('choose', { canHost: false }); },
    'cg-net-again'() { if (V.room?.isHost) V.room.start(onlineCfg(V.room)); },
    'cg-net-leave'() { stopGame(); closeRoom(); V.playing = false; V.result = null; App.refresh(); },
    'cg-play'() { const p = cgLoad(); if (p.mode === 'online') { lobby('host'); return; } p.seats = fixSeats(p).concat(p.seats.slice(fixSeats(p).length)); cgSave(p); V.run = runCfg(p); V.attempt = 1; V.playing = true; App.refresh(); },
    'cg-resume'() { V.game?.togglePause(false); },
    'cg-restart'() { if (V.run?.net) return; stopGame(); V.attempt++; App.refresh(); },
    'cg-retry'() { if (V.run?.net) return; stopGame(); V.attempt++; if (V.run.mode !== 'campagna' && V.run.mode !== 'sfida') { V.attempt = 1; if (V.run.mode !== undefined) V.run = { ...V.run, arena: V.run.arena }; } App.refresh(); },
    'cg-next'() { stopGame(); const p = cgLoad(); V.attempt = 1; V.run = { ...runCfg(p), room: Math.min(ROOM_COUNT, (V.run.room || p.room) + 1) }; p.room = V.run.room; cgSave(p); App.refresh(); },
    'cg-quit'() { stopGame(); V.playing = false; App.refresh(); },
    'cg-back'() { stopGame(); V.playing = false; App.refresh(); },
    'cg-hall'() { stopGame(); V.playing = false; App.go('launcher'); },
  },
});
