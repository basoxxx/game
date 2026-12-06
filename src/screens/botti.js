// Botti — menu (Battaglia seats and arenas, Online lobby, Avventura world map, Sfida del giorno, guide),
// the live game, pause and results. ?join=CODE&g=botti opens the online lobby straight away.
import { App, registerScreen } from '../app.js';
import { icon } from '../ui/icons.js';
import { esc, pageHead } from '../ui/dom.js';
import { sfx, music } from '../ui/audio.js';
import { getSettings } from '../engine/state.js';
import { gfxTier } from '../ui/quality.js';
import { report } from '../platform/progress.js';
import { btLoad, btSave, totalStars, levelsDone, levelOpen } from '../botti/store.js';
import { MODES, DIFFS, DEVS, ARENAS, CHARS, ITEMS, ITEM_IDS, ENEMIES, ENEMY_IDS, BOSSES, WORLDS, LEVELS, dailySpec, W, H } from '../botti/meta.js';
import { battleArena, adventureLevel, dailyLevel, enemyRoster } from '../botti/levels.js';
import { wantsTouch } from '../botti/input.js';
import '../botti/botti.css';

const V = { playing: false, game: null, from: 'launcher', run: null, quickDone: false, result: null, room: null, roomOff: [], join: null, looks: {} };
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const pads = () => { try { return [...(navigator.getGamepads?.() || [])].filter(Boolean).length; } catch { return 0; } };
const WCOL = ['#7fd35a', '#9aa6b8', '#5bb7ff', '#ff6a2a'];
const soloDev = () => (wantsTouch() ? 'touch' : 'auto');

// ---- tiny SVG of a level / arena: walls, crates, door, enemies, spawns
function mapSvg(L, cls = '') {
  let s = '';
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const c = L.cells[y * W + x]; if (c === 1) s += `<rect x="${x}" y="${y}" width="1.02" height="1.02" fill="var(--bw)"/>`; else if (c === 2) s += `<rect x="${x + 0.1}" y="${y + 0.1}" width="0.8" height="0.8" rx="0.12" fill="var(--bc)"/>`; }
  for (const e of L.enemies || []) s += `<circle cx="${e.x + 0.5}" cy="${e.y + 0.5}" r="0.38" fill="${ENEMIES[e.type].color}" stroke="#0008" stroke-width="0.12"/>`;
  if (L.boss) s += `<circle cx="${L.boss.x + 0.5}" cy="${L.boss.y + 0.5}" r="0.9" fill="${BOSSES[L.boss.type].color}" stroke="#ffd23f" stroke-width="0.18"/>`;
  if (L.spawn) s += `<circle cx="${L.spawn[0] + 0.5}" cy="${L.spawn[1] + 0.5}" r="0.42" fill="${CHARS[0].color}" stroke="#fff" stroke-width="0.14"/>`;
  (L.spawns || []).forEach((p, i) => { s += `<circle cx="${p[0] + 0.5}" cy="${p[1] + 0.5}" r="0.42" fill="${CHARS[i].color}" stroke="#fff" stroke-width="0.14"/>`; });
  return `<svg class="bt-map ${cls}" viewBox="0 0 ${W} ${H}" aria-hidden="true"><rect width="${W}" height="${H}" fill="var(--bf)"/>${s}</svg>`;
}

// ---- seats: unique devices, unique characters, at least one human
function fixSeats(p) {
  const n = Math.max(2, Math.min(4, p.n || 4));
  const touch = wantsTouch(), taken = new Set(), out = [];
  const pool = touch ? ['touch'] : ['kb1', 'kb2', 'kb3', ...Array.from({ length: Math.min(4, pads()) }, (_, i) => `pad${i}`)];
  for (let i = 0; i < n; i++) {
    let d = p.seats[i] || 'cpu';
    if (d !== 'cpu' && (taken.has(d) || !DEVS.some((x) => x.id === d) || (touch ? d !== 'touch' : d === 'touch'))) d = i === 0 ? pool.find((x) => !taken.has(x)) || 'cpu' : 'cpu';
    if (i === 0 && d === 'cpu') d = pool.find((x) => !taken.has(x)) || 'kb1';
    if (d !== 'cpu') taken.add(d); out.push(d);
  }
  return out;
}
function fixChars(p) {
  const out = [], used = new Set();
  for (let i = 0; i < 4; i++) { let c = p.chars[i] ?? i; if (used.has(c)) c = [0, 1, 2, 3].find((k) => !used.has(k)); used.add(c); out.push(c); }
  return out;
}
function cycleDev(p, i) {
  const seats = fixSeats(p), touch = wantsTouch();
  const order = touch ? ['touch', 'cpu'] : DEVS.filter((d) => d.id !== 'touch' && d.id !== 'auto').map((d) => d.id);
  const used = new Set(seats.filter((_, k) => k !== i && seats[k] !== 'cpu')), cur = order.indexOf(seats[i]);
  for (let k = 1; k <= order.length; k++) { const d = order[(cur + k) % order.length]; if (d === 'cpu' ? i > 0 : !used.has(d)) { seats[i] = d; break; } }
  p.seats = [...seats, ...p.seats.slice(seats.length)];
}
function cycleChar(p, i) {
  const ch = fixChars(p), used = new Set(ch.filter((_, k) => k !== i));
  for (let k = 1; k <= 4; k++) { const c = (ch[i] + k) % 4; if (!used.has(c)) { ch[i] = c; break; } }
  if (ch[i] === fixChars(p)[i]) { const j = ch.findIndex((c, k) => k !== i && c === (ch[i] + 1) % 4); if (j >= 0) [ch[i], ch[j]] = [ch[j], ch[i]]; }
  p.chars = ch;
}

// ---- menu pieces
function modeCards(p) {
  const d = dailySpec(), dn = p.daily?.key === d.key && p.daily.done;
  const info = { battaglia: `${p.wins} vittorie · ${p.rounds} round giocati`, online: 'Crea una stanza o entra con un codice', avventura: `${levelsDone(p)}/${LEVELS} livelli · ${totalStars(p)}/${LEVELS * 3} stelle`, sfida: dn ? `Oggi: ${mmss(p.daily.best)}` : d.twist.name };
  return `<div class="bt-modes">${Object.values(MODES).map((m) => `<div class="bt-mode ${p.mode === m.id ? 'on' : ''}" data-a="bt-mode" data-id="${m.id}" tabindex="0" role="button">${icon(m.icon)}<b>${esc(m.name)}</b><span>${esc(m.sub)}</span><em>${esc(info[m.id])}</em></div>`).join('')}</div>`;
}
const seg = (title, act, list, cur) => `<h3>${title}</h3><div class="bt-seg">${list.map(([id, nm]) => `<button class="${String(cur) === String(id) ? 'on' : ''}" data-a="${act}" data-id="${id}">${esc(nm)}</button>`).join('')}</div>`;
const diffSeg = (p, t = 'Bravura della CPU') => seg(t, 'bt-diff', Object.values(DIFFS).map((d) => [d.id, d.name]), p.diff);
function arenaPick(p) {
  return `<h3>Arena</h3><div class="bt-arenas"><button class="bt-arena ${p.arena === 'random' ? 'on' : ''}" data-a="bt-arena" data-id="random"><b>?</b><span>Casuale</span></button>${ARENAS.map((a) => `<button class="bt-arena ${p.arena === a.id ? 'on' : ''}" data-a="bt-arena" data-id="${a.id}" title="${esc(a.sub)}">${mapSvg(battleArena(a.id, 7, 4), 'sm')}<span>${esc(a.name)}</span></button>`).join('')}</div>`;
}
function seatPicker(p) {
  const seats = fixSeats(p), ch = fixChars(p);
  const rows = seats.map((d, i) => { const c = CHARS[ch[i]], dv = DEVS.find((x) => x.id === d); return `<div class="bt-seatrow" style="--c:${c.color}"><button class="bt-face" data-a="bt-char" data-i="${i}" aria-label="Cambia personaggio" title="Cambia personaggio"></button><div class="bt-sn"><b>${esc(c.name)}</b><small>${esc(dv.keys)}</small></div><button class="bt-devbtn" data-a="bt-dev" data-i="${i}">${esc(dv.name)} ${icon('right')}</button></div>`; }).join('');
  return `<h3>Giocatori e comandi</h3><div class="bt-seats-pick">${rows}</div><p class="bt-hint">${icon('bulb')} Tocca il comando per cambiarlo, il cerchio colorato per cambiare personaggio. Tastiere A, B, C e i controller si usano insieme; i posti CPU li gioca il computer.</p>`;
}
function battlePanel(p) {
  const n = fixSeats(p).length;
  return `<section class="bt-panel"><div class="bt-pl">${arenaPick(p)}
    ${seg('Giocatori', 'bt-n', [[2, '2'], [3, '3'], [4, '4']], n)}
    ${seg('Round per vincere', 'bt-target', [[1, '1'], [2, '2'], [3, '3'], [5, '5']], p.target)}
    ${seg('Durata del round', 'bt-time', [[60, '1 min'], [90, '1:30'], [150, '2:30']], p.roundTime)}
    ${diffSeg(p)}
  </div><div class="bt-pr">${seatPicker(p)}
    <p class="bt-hint">${icon('info')} Vince il round l’ultimo Botto in piedi. Allo scadere del tempo l’arena si chiude a spirale!</p>
    <div class="bt-go"><button class="btn primary big" data-a="bt-play">${icon('play')} Via!</button></div>
  </div></section>`;
}
function onlinePanel(p) {
  const O = p.online;
  return `<section class="bt-panel"><div class="bt-pl">${arenaPick(p)}
    ${seg('Round per vincere', 'bt-target', [[1, '1'], [2, '2'], [3, '3'], [5, '5']], p.target)}
    ${seg('Posti vuoti', 'bt-net-cpu', [[1, 'CPU fino a 4'], [0, 'Solo giocatori']], O.cpu ? 1 : 0)}
    ${diffSeg(p)}
  </div><div class="bt-pr"><div class="bt-detail"><div class="bt-k">${icon('globe')} Online</div><h2>Da 2 a 4 Botti</h2><p>Ognuno gioca sul suo dispositivo: chi crea la stanza sceglie arena e regole e dà il codice agli altri. Si gioca con tastiera, controller o touch.</p></div>
    <p class="bt-hint">${icon('info')} Serve una connessione stabile: chi crea la stanza fa da arbitro della partita.</p>
    <div class="bt-go"><button class="btn" data-a="bt-net-join">${icon('right')} Entra con un codice</button><button class="btn primary big" data-a="bt-net-host">${icon('globe')} Crea una stanza</button></div>
  </div></section>`;
}
function worldMap(p) {
  return `<div class="bt-worlds">${WORLDS.map((w, wi) => `<div class="bt-world" style="--c:${WCOL[wi]}"><div class="bt-world-h"><b>${esc(w.name)}</b><span>${esc(w.sub)}</span></div><div class="bt-levels">${Array.from({ length: 6 }, (_, k) => wi * 6 + k + 1).map((n) => {
    const open = levelOpen(p, n), st = p.stars[n] || 0, boss = n % 6 === 0;
    return `<button class="bt-lv ${p.level === n ? 'on' : ''} ${open ? '' : 'locked'} ${boss ? 'boss' : ''}" data-a="bt-level" data-id="${n}" ${open ? '' : 'aria-disabled="true"'} aria-label="Livello ${n}"><b>${open ? (boss ? icon('flame') : n) : icon('lock')}</b><span>${[1, 2, 3].map((k) => `<i class="${k <= st ? 'on' : ''}">★</i>`).join('')}</span></button>`;
  }).join('')}</div></div>`).join('')}</div>`;
}
function roster(L) {
  const m = enemyRoster(L);
  const list = Object.entries(m).map(([t, n]) => `<span class="bt-chip" style="--c:${ENEMIES[t].color}"><i></i>${n > 1 ? n + '× ' : ''}${esc(ENEMIES[t].name)}</span>`);
  if (L.boss) list.unshift(`<span class="bt-chip" style="--c:${BOSSES[L.boss.type].color}"><i></i>Boss: ${esc(BOSSES[L.boss.type].name)}</span>`);
  return list.join('');
}
function adventurePanel(p) {
  const L = adventureLevel(p.level), best = p.best[p.level], wi = L.world;
  return `<section class="bt-panel"><div class="bt-pl"><h3>Mondi dell’avventura</h3>${worldMap(p)}
    <p class="bt-hint">${icon('star')} ★ livello superato · ★★ senza perdere vite · ★★★ senza perdere vite e sotto il tempo par.</p>
  </div><div class="bt-pr"><div class="bt-detail" style="--bt:${WCOL[wi]}"><div class="bt-k">${esc(WORLDS[wi].name)} · livello ${((p.level - 1) % 6) + 1} di 6${L.boss ? ' · Boss' : ''}</div><h2>${esc(L.name)}</h2>
      ${mapSvg(L)}<div class="bt-chips">${roster(L)}</div>
      <p>${L.boss ? esc(BOSSES[L.boss.type].desc) + ' Colpiscilo con le esplosioni finché non cade, poi entra nella porta.' : 'Elimina tutti i nemici: la porta, nascosta sotto una cassa, si apre. Entraci per finire il livello.'}</p>
      <div class="bt-meta"><span>Tempo par <b>${mmss(L.par)}</b></span><span>${best ? `Il tuo record <b>${mmss(best)}</b>` : 'Nessun record'}</span></div>
    </div>
    <div class="bt-go"><button class="btn primary big" data-a="bt-play">${icon('play')} ${p.stars[p.level] ? 'Rigioca' : 'Gioca'} il livello ${p.level}</button></div>
  </div></section>`;
}
function dailyPanel(p) {
  const d = dailySpec(), L = dailyLevel(d), st = p.daily?.key === d.key ? p.daily : null;
  const dt = new Date().toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' });
  return `<section class="bt-panel"><div class="bt-pl"><div class="bt-detail"><div class="bt-k">${icon('calendar')} Sfida del giorno · ${esc(dt)}</div><h2>${esc(d.twist.name)}</h2><p>Oggi ${esc(d.twist.desc)}. Stesso livello per tutti: trova la porta il prima possibile.</p>${mapSvg(L)}<div class="bt-chips">${roster(L)}</div>
    <div class="bt-meta"><span>${st?.done ? `Miglior tempo di oggi <b>${mmss(st.best)}</b>` : 'Non ancora superata'}</span><span>Mondo: <b>${esc(WORLDS[L.world].name)}</b></span></div></div></div>
    <div class="bt-pr"><div class="bt-detail"><div class="bt-k">Come si gioca</div><p>Tre vite. Elimina i nemici, scopri la porta sotto le casse e raggiungila. Il tempo conta per il record di oggi.</p></div>
    <div class="bt-go"><button class="btn primary big" data-a="bt-play">${icon('play')} ${st?.done ? 'Migliora il tempo' : 'Gioca'}</button></div></div></section>`;
}
function guide() {
  return `<section class="bt-guide"><h3>Bonus nelle casse</h3><div class="bt-arch">${ITEM_IDS.map((k) => { const a = ITEMS[k]; return `<div class="bt-ac" style="--c:${a.color}"><i class="sq"></i><b>${esc(a.name)}</b><span>${esc(a.desc)}</span></div>`; }).join('')}</div>
    <h3>I Botti</h3><div class="bt-arch">${CHARS.map((c) => `<div class="bt-ac" style="--c:${c.color}"><i></i><b>${esc(c.name)}</b><span>${esc(c.desc)}</span></div>`).join('')}</div>
    <h3>Nemici dell’avventura</h3><div class="bt-arch">${ENEMY_IDS.map((k) => { const a = ENEMIES[k]; return `<div class="bt-ac" style="--c:${a.color}"><i></i><b>${esc(a.name)}</b><span>${esc(a.desc)}</span></div>`; }).join('')}${Object.values(BOSSES).map((a) => `<div class="bt-ac" style="--c:${a.color}"><i></i><b>${esc(a.name)}</b><span>${esc(a.desc)}</span></div>`).join('')}</div>
    <h3>Comandi</h3><div class="bt-keys">${DEVS.filter((d) => !['cpu', 'pad1', 'pad2', 'pad3'].includes(d.id)).map((d) => `<div><b>${esc(d.name)}</b><span>${esc(d.keys)}</span></div>`).join('')}<div><b>Pausa</b><span>Esc / P · Start del controller</span></div></div>
    <p class="bt-hint">${icon('bulb')} Le esplosioni si propagano in croce e si fermano sui muri e sulla prima cassa. Una bomba colpita da un’esplosione scoppia subito: prepara le reazioni a catena!</p></section>`;
}
function menu(p) {
  const panel = p.mode === 'avventura' ? adventurePanel(p) : p.mode === 'sfida' ? dailyPanel(p) : p.mode === 'online' ? onlinePanel(p) : battlePanel(p);
  return `<div class="full-screen bt-menu">
    ${pageHead({ back: V.from, eyebrow: 'Baso Hub · Party', title: 'Botti', sub: 'Bombe a tempo, casse piene di sorprese e reazioni a catena: l’ultimo Botto in piedi vince.', right: `<div class="bt-wallet"><div class="w-k">Avventura</div><b>${icon('star')} ${totalStars(p)}</b><div class="w-s">${levelsDone(p)}/${LEVELS} livelli · ${p.wins} vittorie</div></div>` })}
    <div class="bt-setup">${modeCards(p)}${panel}${guide()}</div></div>`;
}

// ---- results
function resultAdventure(r) {
  const last = r.level >= LEVELS;
  if (!r.won) return `<div class="bt-res" role="dialog" aria-label="Risultato"><div class="bt-res-card lost"><div class="bt-k">Livello ${r.level}</div><h2>Vite finite</h2><p>Hai resistito ${mmss(r.time)}. Ritenta: i nemici partono sempre dagli stessi punti.</p>
    <div class="bt-res-btns"><button class="btn primary" data-a="bt-retry">${icon('replay')} Riprova</button><button class="btn" data-a="bt-back">${icon('left')} Menu</button></div></div></div>`;
  return `<div class="bt-res" role="dialog" aria-label="Risultato"><div class="bt-res-card"><div class="bt-k">Livello ${r.level} superato${r.newBest ? ' · nuovo record!' : ''}</div><h2>${last ? 'Avventura completata!' : r.boss ? 'Boss sconfitto!' : 'Porta raggiunta!'}</h2>
    <div class="bt-stars">${[1, 2, 3].map((k) => `<i class="${k <= r.stars ? 'on' : ''}" style="--d:${k * 0.22}s">★</i>`).join('')}</div>
    <div class="bt-res-stats"><div><b>${mmss(r.time)}</b><span>tempo (par ${mmss(r.par)})</span></div><div><b>${r.deaths}</b><span>vite perse</span></div><div><b>${r.kills}</b><span>nemici</span></div></div>
    <p class="bt-hint">${r.stars === 3 ? 'Perfetto!' : r.stars === 2 ? `Per la terza stella chiudi sotto ${mmss(r.par)}.` : 'Per la seconda stella non perdere nemmeno una vita.'}</p>
    <div class="bt-res-btns">${last ? '' : `<button class="btn primary" data-a="bt-next">${icon('right')} Livello ${r.level + 1}</button>`}<button class="btn ${last ? 'primary' : ''}" data-a="bt-retry">${icon('replay')} Rigioca</button><button class="btn" data-a="bt-back">${icon('left')} Menu</button></div></div></div>`;
}
function resultDaily(r) {
  return `<div class="bt-res" role="dialog" aria-label="Risultato"><div class="bt-res-card ${r.won ? '' : 'lost'}"><div class="bt-k">Sfida del giorno · ${esc(r.twist || '')}</div><h2>${r.won ? 'Sfida superata!' : 'Vite finite'}</h2>${r.won ? `<div class="bt-res-stats"><div><b>${mmss(r.time)}</b><span>tempo</span></div><div><b>${r.kills}</b><span>nemici</span></div><div><b>${r.deaths}</b><span>vite perse</span></div></div>${r.newBest ? '<div class="bt-res-big">Nuovo record di oggi!</div>' : ''}` : '<p>Ritenta: il livello di oggi è sempre lo stesso.</p>'}
    <div class="bt-res-btns"><button class="btn primary" data-a="bt-retry">${icon('replay')} ${r.won ? 'Migliora il tempo' : 'Riprova'}</button><button class="btn" data-a="bt-back">${icon('left')} Menu</button></div></div></div>`;
}
function resultBattle(r) {
  const w = r.winner, net = r.online && V.room;
  const title = w < 0 ? 'Pareggio!' : `${r.seats[w].name} vince!`;
  const ord = r.seats.map((_, i) => i).sort((a, b) => r.wins[b] - r.wins[a] || r.kills[b] - r.kills[a]);
  const rows = ord.map((i) => { const s = r.seats[i]; return `<li class="${i === w ? 'win' : ''}" style="--c:${s.color}"><i></i><b>${esc(s.name)}</b><small>${r.kills[i]} ${r.kills[i] === 1 ? 'colpo' : 'colpi'}${s.cpu ? ' · CPU' : ''}</small><span>${r.wins[i]} ${r.wins[i] === 1 ? 'round' : 'round'}</span></li>`; }).join('');
  const btns = net ? (V.room.isHost ? `<button class="btn primary" data-a="bt-net-again">${icon('replay')} Rivincita</button>` : '<p>Aspetta che chi ha creato la stanza avvii la rivincita…</p>') + `<button class="btn ghost" data-a="bt-net-leave">${icon('left')} Esci dalla stanza</button>`
    : `<button class="btn primary" data-a="bt-retry">${icon('replay')} Rivincita</button><button class="btn" data-a="bt-back">${icon('left')} Menu</button><button class="btn ghost" data-a="bt-hall">${icon('gamepad')} Baso Hub</button>`;
  return `<div class="bt-res" role="dialog" aria-label="Risultato"><div class="bt-res-card"><div class="bt-k">${esc(r.arena)} · ${r.round} round${r.online ? ' · online' : ''}</div><h2>${esc(title)}</h2><ol class="bt-rank">${rows}</ol>
    <div class="bt-res-btns">${btns}</div></div></div>`;
}

// ---- results into the store and the hub
function record(r) {
  const st = btLoad(); st.games++;
  if (r.mode === 'avventura') {
    st.kills += r.kills || 0;
    if (r.won) {
      st.wins++; const first = !st.stars[r.level]; st.stars[r.level] = Math.max(st.stars[r.level] || 0, r.stars);
      r.newBest = !st.best[r.level] || r.time < st.best[r.level]; if (r.newBest) st.best[r.level] = Math.round(r.time * 10) / 10;
      if (r.level < LEVELS) st.level = r.level + 1;
      if (r.boss && first) { st.bosses++; try { report('botti', { type: 'ach', id: `boss${Math.ceil(r.level / 6)}`, name: `Hai battuto ${BOSSES[WORLDS[Math.ceil(r.level / 6) - 1].boss].name}` }); } catch {} }
      try { report('botti', { type: 'win' }); } catch {}
    }
  } else if (r.mode === 'sfida') {
    if (r.won) {
      const d = dailySpec(), prev = st.daily?.key === d.key ? st.daily : null, t = Math.round(r.time * 10) / 10;
      r.newBest = !prev?.done || t < prev.best; st.daily = { key: d.key, done: true, best: prev?.done ? Math.min(prev.best, t) : t }; st.wins++;
      if (!prev?.done) try { report('botti', { type: 'daily' }); } catch {}
    }
  } else {
    st.rounds += r.round || 0;
    const me = r.online ? V.run?.net?.me ?? 0 : -1;
    r.seats.forEach((s, i) => { if (!s.cpu && (!r.online || i === me)) st.kills += r.kills[i] || 0; });
    if (r.winner >= 0 && !r.seats[r.winner].cpu && (!r.online || r.winner === me)) { st.wins++; try { report('botti', { type: 'win' }); } catch {} }
  }
  btSave(st);
  return st;
}

function stopGame() { V.game?.destroy(); V.game = null; window.__botti = null; }
function closeRoom() { for (const f of V.roomOff) f(); V.roomOff = []; try { V.room?.close(); } catch (e) { console.warn(e); } V.room = null; }
function runCfg(p) {
  const pickArena = () => (p.arena === 'random' || !ARENAS.some((a) => a.id === p.arena) ? ARENAS[Math.floor(Math.random() * ARENAS.length)].id : p.arena);
  if (p.mode === 'avventura') return { mode: 'avventura', level: p.level, seats: [{ dev: soloDev(), char: 0 }] };
  if (p.mode === 'sfida') { const d = dailySpec(); return { mode: 'sfida', daily: d, seed: d.seed, seats: [{ dev: soloDev(), char: 0 }] }; }
  const ch = fixChars(p);
  return { mode: 'battaglia', arena: pickArena(), rounds: p.target, diff: p.diff, roundTime: p.roundTime, seats: fixSeats(p).map((dev, i) => ({ dev, char: ch[i] })) };
}
function play(run) { stopGame(); V.run = run; V.playing = true; V.result = null; App.refresh(); }

// ---- online: host-authoritative rooms (src/net/lobby.js)
function onlineCfg(room) {
  const p = btLoad(), seats = room.seats.filter((s) => s.connected).sort((a, b) => a.seat - b.seat).slice(0, 4);
  const order = seats.map((s) => s.seat), names = seats.map((s) => String(s.name || '').slice(0, 16));
  if (p.online.cpu) while (order.length < 4) { order.push(-1); names.push(`${CHARS[order.length - 1].name} (CPU)`); }
  const arena = p.arena === 'random' || !ARENAS.some((a) => a.id === p.arena) ? ARENAS[Math.floor(Math.random() * ARENAS.length)].id : p.arena;
  return { game: 'botti', order, names, arena, rounds: p.target, diff: p.diff, roundTime: p.roundTime, seed: (Date.now() & 0xffffff) + 11 };
}
function startOnline(room, cfg) {
  const me = Array.isArray(cfg?.order) ? cfg.order.indexOf(room.mySeat) : -1;
  if (me < 0 || cfg.game !== 'botti' || cfg.order.length < 2 || cfg.order.length > 4) { App.toast('Stanza non valida', 'Questa stanza non è una partita di Botti.', 'bad'); closeRoom(); V.playing = false; App.refresh(); return; }
  stopGame();
  const seats = cfg.order.map((seat, i) => ({ dev: seat < 0 ? 'cpu' : i === me ? soloDev() : 'remote', char: i, name: cfg.names?.[i] || CHARS[i].name }));
  V.run = { mode: 'online', arena: ARENAS.some((a) => a.id === cfg.arena) ? cfg.arena : 'classica', rounds: Math.max(1, Math.min(9, cfg.rounds | 0 || 3)), diff: DIFFS[cfg.diff] ? cfg.diff : 'normale', roundTime: Math.max(30, Math.min(300, cfg.roundTime | 0 || 90)), seed: cfg.seed | 0, seats, net: { role: room.isHost ? 'host' : 'guest', room, me, order: cfg.order, names: cfg.names } };
  V.playing = true; V.result = null;
  try { sfx.ok?.(); } catch {}
  if (App.cur === 'botti') App.refresh();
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
        const ov = document.getElementById('bt-over');
        if (ov) ov.innerHTML = `<div class="bt-pause" role="dialog" aria-label="Stanza chiusa"><h2>Partita interrotta</h2><p>${esc(why === 'host-left' ? 'Chi ha creato la stanza l’ha chiusa.' : why === 'lost' ? 'Collegamento perso.' : 'La stanza è stata chiusa.')}</p><button class="btn primary" data-a="bt-net-leave">${icon('left')} Menu di Botti</button></div>`;
      } else App.toast('Stanza chiusa', 'La stanza online non è più aperta.', 'bad');
    }));
  }
  startOnline(room, cfg);
}
async function lobby(mode, extra = {}) {
  const { openLobby } = await import('../net/lobby.js');
  const p = btLoad(), A = ARENAS.find((a) => a.id === p.arena);
  const what = `${A ? A.name : 'Arena casuale'} · primo a ${p.target}`;
  openLobby({
    game: 'botti', title: 'Botti online', sub: mode === 'host' ? `${what} · da 2 a 4 giocatori${p.online.cpu ? ', i posti vuoti li gioca la CPU' : ''}.` : 'Battaglia da 2 a 4, ognuno sul suo dispositivo.',
    max: 4, min: 2, fast: true, meta: { what }, mode, ...extra,
    startCfg: (room) => onlineCfg(room), onStart: (room, cfg) => playOnline(room, cfg),
  });
}

registerScreen({
  id: 'botti', full: true,
  render(params) {
    if (params?.from) V.from = params.from;
    if (params?.join) { V.join = { code: params.join, local: !!params.local }; delete params.join; delete params.local; stopGame(); closeRoom(); V.playing = false; const p = btLoad(); p.mode = 'online'; btSave(p); }
    if (params?.mode && MODES[params.mode] && !V.playing) {
      const p = btLoad(); p.mode = params.mode; if (params.level) p.level = Math.max(1, Math.min(LEVELS, params.level | 0)); btSave(p);
      if (params.quick && !V.quickDone && (p.mode === 'avventura' || p.mode === 'sfida' || p.mode === 'battaglia')) { V.quickDone = true; V.run = runCfg(p); V.playing = true; V.result = null; }
      delete params.mode; delete params.level; delete params.quick;
    }
    if (V.playing) return `<div class="bt-stage dz-root" id="bt-stage"><div class="bt-root" id="bt-root"><div class="bt-loading">I Botti si caricano la molla…</div></div><div class="bt-over" id="bt-over"></div></div>`;
    return menu(btLoad());
  },
  async mount() {
    if (V.join && !V.playing) { const j = V.join; V.join = null; lobby('join', { code: j.code, local: j.local }); return; }
    if (!V.playing) { requestAnimationFrame(() => document.querySelector('.bt-go .btn.primary')?.focus({ preventScroll: true })); return; }
    const root = document.getElementById('bt-root'), run = V.run;
    try { music.setMood?.('orda'); } catch {}
    const { BottiGame } = await import('../botti/game.js');
    if (!V.playing || !root?.isConnected || V.run !== run) return;
    const s = getSettings();
    const g = V.game = new BottiGame(root, {
      ...run, tier: gfxTier(), touchUI: wantsTouch(), volume: s.sound === false ? 0 : 0.7,
      onPause: (on) => {
        const ov = document.getElementById('bt-over'); if (!ov || V.result) return;
        if (run.net) ov.innerHTML = on ? `<div class="bt-pause" role="dialog" aria-label="Pausa"><h2>Pausa</h2><p>Online la partita non si ferma: il tuo Botto resta fermo finché non riprendi.</p><button class="btn primary" data-a="bt-resume">${icon('play')} Riprendi</button><button class="btn ghost" data-a="bt-net-leave">${icon('left')} ${run.net.role === 'host' ? 'Chiudi la stanza' : 'Esci dalla stanza'}</button></div>` : '';
        else ov.innerHTML = on ? `<div class="bt-pause" role="dialog" aria-label="Pausa"><h2>Pausa</h2><button class="btn primary" data-a="bt-resume">${icon('play')} Riprendi</button><button class="btn" data-a="bt-restart">${icon('replay')} Ricomincia</button><button class="btn ghost" data-a="bt-quit">${icon('left')} Esci</button></div>` : '';
        if (on) requestAnimationFrame(() => ov.querySelector('.btn')?.focus());
      },
      onEnd: (r) => {
        record(r); V.result = r;
        setTimeout(() => {
          const ov = document.getElementById('bt-over'); if (!ov || !V.playing || V.result !== r) return;
          ov.innerHTML = r.mode === 'avventura' ? resultAdventure(r) : r.mode === 'sfida' ? resultDaily(r) : resultBattle(r);
          const good = r.won || (r.winner >= 0 && !r.seats?.[r.winner]?.cpu);
          try { good ? sfx.win() : sfx.ok(); } catch {}
          requestAnimationFrame(() => ov.querySelector('.btn.primary, .btn')?.focus({ preventScroll: true }));
        }, 350);
      },
    });
    window.__botti = { game: g, get sim() { return g.sim; }, get hold() { return g.hold; }, set hold(v) { g.hold = v; }, step: (dt) => g.step(dt), render: () => g.render() };
    try { await g.start(); } catch (e) { console.error(e); root.innerHTML = `<div class="bt-loading">Impossibile avviare il gioco: ${esc(e.message || String(e))}<br><button class="btn mt16" data-a="bt-back">Indietro</button></div>`; }
  },
  unmount() { stopGame(); closeRoom(); V.playing = false; V.quickDone = false; V.result = null; },
  actions: {
    'bt-mode'(el) { const p = btLoad(); p.mode = el.dataset.id; btSave(p); App.refresh(); },
    'bt-level'(el) { const p = btLoad(), n = +el.dataset.id; if (!levelOpen(p, n)) { try { sfx.bad?.(); } catch {} App.toast('Livello bloccato', `Supera il livello ${n - 1} per aprire il ${n}.`, 'bad'); return; } p.level = n; btSave(p); App.refresh(); },
    'bt-diff'(el) { const p = btLoad(); p.diff = el.dataset.id; btSave(p); App.refresh(); },
    'bt-target'(el) { const p = btLoad(); p.target = +el.dataset.id; btSave(p); App.refresh(); },
    'bt-time'(el) { const p = btLoad(); p.roundTime = +el.dataset.id; btSave(p); App.refresh(); },
    'bt-n'(el) { const p = btLoad(); p.n = +el.dataset.id; btSave(p); App.refresh(); },
    'bt-arena'(el) { const p = btLoad(); p.arena = el.dataset.id; btSave(p); App.refresh(); },
    'bt-net-cpu'(el) { const p = btLoad(); p.online.cpu = el.dataset.id === '1'; btSave(p); App.refresh(); },
    'bt-dev'(el) { const p = btLoad(); cycleDev(p, +el.dataset.i); btSave(p); App.refresh(); },
    'bt-char'(el) { const p = btLoad(); cycleChar(p, +el.dataset.i); btSave(p); App.refresh(); },
    'bt-play'() { const p = btLoad(); if (p.mode === 'online') { lobby('host'); return; } p.seats = fixSeats(p).concat(p.seats.slice(fixSeats(p).length)); p.chars = fixChars(p); btSave(p); play(runCfg(p)); },
    'bt-resume'() { V.game?.togglePause(false); },
    'bt-restart'() { const r = V.run; play(r.mode === 'battaglia' ? { ...r, seed: undefined } : r); },
    'bt-retry'() { const r = V.run; play(r.mode === 'battaglia' ? { ...r, seed: undefined } : r); },
    'bt-next'() { const p = btLoad(), n = Math.min(LEVELS, (V.run?.level || p.level) + 1); p.level = n; btSave(p); play({ ...V.run, level: n }); },
    'bt-quit'() { stopGame(); V.playing = false; App.refresh(); },
    'bt-back'() { stopGame(); V.playing = false; App.refresh(); },
    'bt-hall'() { stopGame(); V.playing = false; App.go('launcher'); },
    'bt-net-host'() { lobby('host'); },
    'bt-net-join'() { lobby('choose', { canHost: false }); },
    'bt-net-again'() { if (V.room?.isHost) V.room.start(onlineCfg(V.room)); },
    'bt-net-leave'() { stopGame(); closeRoom(); V.playing = false; V.result = null; App.refresh(); },
  },
});
