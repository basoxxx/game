// Biliardo Baso — menu (Gioca: Palla 8, Palla 9, 5 birilli vs computer, in due o online · Tiri artistici: the
// trick of the day and 30 hand-made trick shots · Regole e comandi), the live table, results.
// Online (src/net/lobby.js + net/turns.js inside the game): the host is the referee; ?join=CODE&g=biliardo
// opens the lobby straight away.
import { App, registerScreen } from '../app.js';
import { icon } from '../ui/icons.js';
import { esc, pageHead } from '../ui/dom.js';
import { sfx, music } from '../ui/audio.js';
import { getSettings } from '../engine/state.js';
import { gfxTier } from '../ui/quality.js';
import { report } from '../platform/progress.js';
import { blLoad, blSave } from '../biliardo/store.js';
import { MODE_INFO, CPU_NAMES, CPU_SUB, TARGETS, ballColor, trickStars, dayKey, dailyIndex } from '../biliardo/meta.js';
import { TRICKS, TRICK_TABLE } from '../biliardo/tricks.js';
import '../biliardo/biliardo.css';

const V = { playing: false, game: null, from: 'launcher', tab: 'gioca', run: null, result: null, room: null, roomOff: [], join: null, quickDone: false };
const fmt = (n) => Math.round(n || 0).toLocaleString('it-IT');
const TABS = [['gioca', 'play', 'Gioca'], ['tiri', 'target', 'Tiri artistici'], ['regole', 'book', 'Regole e comandi']];
const starsHtml = (n, max = 3) => `<span class="bl-stars">${Array.from({ length: max }, (_, i) => `<i class="${i < n ? 'on' : ''}">★</i>`).join('')}</span>`;
const todayTrick = () => TRICKS[dailyIndex()];
const tricksDone = (p) => Object.values(p.tricks).filter((t) => t?.done).length;

// a small top-down drawing of a table with balls (hero art and trick cards)
function tableSvg(balls, { zone = null, w = 300, pins = false, carom = false, cue = null } = {}) {
  const T = TRICK_TABLE, L = T.L, W = T.W, pad = 0.09, S = 100;
  const X = (x) => (x + L / 2 + pad) * S, Z = (z) => (z + W / 2 + pad) * S, vw = (L + 2 * pad) * S, vh = (W + 2 * pad) * S;
  const kx = T.hx - T.R, kz = T.hz - T.R;
  let s = `<svg class="bl-mini" viewBox="0 0 ${vw.toFixed(0)} ${vh.toFixed(0)}" width="${w}" aria-hidden="true"><rect x="0" y="0" width="${vw}" height="${vh}" rx="10" fill="#5a2f17"/><rect x="${pad * S - 3}" y="${pad * S - 3}" width="${L * S + 6}" height="${W * S + 6}" rx="3" fill="${carom ? '#164478' : '#14563a'}"/><rect x="${pad * S}" y="${pad * S}" width="${L * S}" height="${W * S}" fill="${carom ? '#1d5fa8' : '#1f7a4a'}"/>`;
  if (zone) s += `<rect x="${X(zone[0] * kx)}" y="${Z(zone[2] * kz)}" width="${(zone[1] - zone[0]) * kx * S}" height="${(zone[3] - zone[2]) * kz * S}" fill="#5dff8f" fill-opacity=".25" stroke="#5dff8f" stroke-opacity=".6"/>`;
  if (!carom) for (const p of T.pockets) s += `<circle cx="${X(p.x * 0.985)}" cy="${Z(p.z * 0.97)}" r="${6.2}" fill="#050505"/>`;
  if (pins) for (const [x, z, r] of [[0, 0, 1], [-0.07, 0], [0.07, 0], [0, -0.07], [0, 0.07]]) s += `<circle cx="${X(x)}" cy="${Z(z)}" r="1.4" fill="${r ? '#d02a2a' : '#fff'}"/>`;
  if (cue) s += `<line x1="${X(cue[0])}" y1="${Z(cue[1])}" x2="${X(cue[2])}" y2="${Z(cue[3])}" stroke="#e9d2a2" stroke-width="2.4" stroke-linecap="round"/>`;
  for (const b of balls) {
    const c = ballColor(b.id, carom ? 'bir' : 'p8'), st = !carom && b.id > 8;
    s += `<circle cx="${X(b.x)}" cy="${Z(b.z)}" r="${T.R * S * 1.05}" fill="${st ? '#f6f1e3' : c}" stroke="#0006" stroke-width=".6"/>`;
    if (st) s += `<rect x="${X(b.x) - T.R * S}" y="${Z(b.z) - T.R * S * 0.45}" width="${T.R * S * 2}" height="${T.R * S * 0.9}" fill="${c}"/>`;
  }
  return s + '</svg>';
}
function heroArt() {
  const T = TRICK_TABLE, R = T.R * 1.01, balls = [{ id: 0, x: T.head - 0.25, z: 0.12 }];
  const ids = [1, 9, 2, 10, 8, 3, 11, 4, 12, 5, 13, 6, 14, 7, 15]; let k = 0;
  for (let r = 0; r < 5; r++) for (let j = 0; j <= r; j++) balls.push({ id: ids[k++], x: T.foot + r * R * Math.sqrt(3), z: (j - r / 2) * 2 * R });
  return tableSvg(balls, { w: 300, cue: [T.head - 0.25 - 0.06, 0.12 + 0.004, T.head - 1.05, 0.12 + 0.06] });
}
function wallet(p) {
  return `<div class="bl-wallet"><div class="w-k">Partite</div><b>${fmt(p.games)}</b><div class="w-s">${fmt(p.wins)} vinte · ${tricksDone(p)}/${TRICKS.length} tiri artistici</div></div>`;
}
function menu(p) {
  const tab = TABS.some((t) => t[0] === V.tab) ? V.tab : 'gioca';
  const body = tab === 'tiri' ? tiri(p) : tab === 'regole' ? regole() : gioca(p);
  return `<div class="full-screen bl-menu">
    ${pageHead({ back: V.from, eyebrow: 'Baso Hub · Sport', title: 'Biliardo Baso', sub: 'Stecca, gesso e fisica vera: Palla 8, Palla 9 e 5 birilli contro il computer, in due o online. E un tiro artistico ogni giorno.', right: wallet(p) })}
    <nav class="bl-tabs" role="tablist">${TABS.map(([id, ic, n]) => `<button role="tab" class="${tab === id ? 'on' : ''}" data-a="bl-tab" data-id="${id}">${icon(ic)} ${n}</button>`).join('')}</nav>
    ${body}
  </div>`;
}
const seg = (a, val, list) => `<div class="bl-seg">${list.map(([v, l]) => `<button class="${String(val) === String(v) ? 'on' : ''}" data-a="${a}" data-v="${v}">${l}</button>`).join('')}</div>`;
function gioca(p) {
  const o = p.opts, mode = MODE_INFO[o.mode] ? o.mode : 'p8', dt = todayTrick(), dd = p.daily[dayKey()];
  const ms = p.modes[mode];
  const setup = `<div class="bl-setup">
    <div><h3>Avversario</h3>${seg('bl-opp', o.opp, [['cpu', 'Computer'], ['2p', 'In due'], ['online', 'Online']])}</div>
    ${mode === 'bir' ? `<div><h3>Si gioca a</h3>${seg('bl-target', o.target, TARGETS.map((t) => [t, `${t} punti`]))}</div>` : ''}
    ${o.opp === 'cpu' ? `<div class="bl-full"><h3>Livello del computer</h3><div class="bl-levels">${CPU_NAMES.map((n, i) => `<button class="bl-lv ${o.level === i ? 'on' : ''}" data-a="bl-level" data-v="${i}"><b>${n}</b><span>${CPU_SUB[i]}</span>${p.beaten[mode] >= i ? `<em>${icon('check')} battuto</em>` : ''}</button>`).join('')}</div></div>` : ''}
    ${o.opp === '2p' ? `<div class="bl-full"><h3>Giocatori</h3><div class="bl-names">${[0, 1].map((i) => `<input class="bl-name" data-i="${i}" maxlength="16" value="${esc(o.names[i])}" aria-label="Nome giocatore ${i + 1}">`).join('')}</div><p class="bl-note" style="margin-top:8px">Sullo stesso dispositivo, a turno: la stecca passa di mano.</p></div>` : ''}
    ${o.opp === 'online' ? '<p class="bl-note bl-full">Online: crea una stanza e passa il codice (o il QR) all’altro giocatore, oppure entra con il suo codice. L’host fa da arbitro: i tiri viaggiano come mira, forza ed effetto e la fisica è identica sui due dispositivi.</p>' : ''}
    <div class="bl-go bl-full">${o.opp === 'online' ? `<button class="btn" data-a="bl-net-join">${icon('right')} Entra con un codice</button><button class="btn primary big" data-a="bl-net-host">${icon('globe')} Crea una stanza</button>` : `<button class="btn primary big" data-a="bl-play">${icon('play')} Gioca a ${esc(MODE_INFO[mode].name)}</button>`}</div>
  </div>`;
  return `<section class="bl-hero"><div><div class="bl-k">${icon('target')} ${esc(MODE_INFO[mode].name)} · ${ms.played} partite · ${ms.won} vinte</div><h2>Al tavolo verde</h2><p>Mira con la bilia fantasma, scegli l’effetto sul pallino della bianca (alto, basso, a lato) e carica la stecca trascinando all’indietro. Ogni rimbalzo è calcolato davvero.</p>
      <div class="bl-row"><button class="btn primary big" data-a="bl-play">${icon('play')} Gioca</button><button class="btn" data-a="bl-daily">${icon('calendar')} Tiro del giorno</button></div></div>
      <div class="bl-hero-art">${heroArt()}</div></section>
    <h3 class="bl-h">Gioco</h3>
    <div class="bl-modes">${Object.entries(MODE_INFO).map(([id, m]) => `<button class="bl-mode ${mode === id ? 'on' : ''}" data-a="bl-mode" data-id="${id}">${icon(m.icon)}<b>${m.name}</b><span>${m.desc}</span><em>${p.modes[id].won}/${p.modes[id].played} vinte</em></button>`).join('')}</div>
    ${setup}
    <section class="bl-daily"><div class="bl-daily-t"><div class="bl-k">${icon('calendar')} Tiro artistico del giorno · ${esc(new Date().toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' }))}</div>
      <b>${esc(dt.name)}</b><span>${esc(dt.desc)} ${dd?.done ? `<em>Fatto in ${dd.tries} ${dd.tries === 1 ? 'tentativo' : 'tentativi'}</em> · serie ${p.streak}` : '<em>Nuovo</em>'}</span></div>
      <button class="btn primary" data-a="bl-daily">${icon('play')} ${dd?.done ? 'Rigioca' : 'Prova'}</button></section>
    <h3 class="bl-h">Statistiche</h3>
    <div class="bl-stats"><div><b>${fmt(p.games)}</b><span>partite</span></div><div><b>${fmt(p.wins)}</b><span>vittorie</span></div><div><b>${fmt(p.pots)}</b><span>bilie imbucate</span></div><div><b>${tricksDone(p)}/${TRICKS.length}</b><span>tiri artistici riusciti</span></div><div><b>${p.modes.bir.best || 0}</b><span>record ai 5 birilli</span></div></div>`;
}
function tiri(p) {
  const dt = todayTrick(), dd = p.daily[dayKey()];
  return `<section class="bl-daily"><div class="bl-daily-t"><div class="bl-k">${icon('calendar')} Tiro del giorno</div><b>${dt.id}. ${esc(dt.name)}</b><span>${esc(dt.desc)} ${dd?.done ? `<em>Fatto · ${dd.tries} ${dd.tries === 1 ? 'tentativo' : 'tentativi'}</em>` : '<em>Lo stesso per tutti, oggi</em>'} · serie: <em>${p.streak || 0}</em></span></div><button class="btn primary" data-a="bl-daily">${icon('play')} Prova</button></section>
    <h3 class="bl-h">30 tiri artistici · ${tricksDone(p)} riusciti</h3>
    <p class="bl-note">Ogni tiro ha una soluzione verificata dal risolutore. Al primo colpo valgono ★★★, entro tre ★★. Dopo tre tentativi puoi farti mostrare la soluzione.</p>
    <div class="bl-tricks" style="margin-top:12px">${TRICKS.map((t) => { const s = p.tricks[t.id]; return `<button class="bl-tr ${t.id === dt.id ? 'today' : ''}" data-a="bl-trick" data-id="${t.id}">${tableSvg(t.balls, { zone: t.goal.zone, w: 180 })}<b>${t.id}. ${esc(t.name)}</b><span>${s?.done ? starsHtml(s.stars || 1) : '<i>da fare</i>'}${t.id === dt.id ? '<em style="color:#ffd23f;font-style:normal">oggi</em>' : ''}</span></button>`; }).join('')}</div>`;
}
function regole() {
  return `<h3 class="bl-h">Comandi</h3><ul class="bl-howto">
    <li><b>Mira</b>: con la vista dall’alto muovi il mouse (o tocca il tavolo); con la vista 3D trascina di lato. Frecce ← → (Maiusc per il fine), rotella per il millimetro.</li>
    <li><b>Forza</b>: trascina all’indietro partendo dalla bianca e rilascia, oppure trascina la barra a destra. Tieni premuto Spazio e rilascia al momento giusto; ↑ ↓ e Invio per una forza precisa.</li>
    <li><b>Effetto</b>: tocca un punto del pallino bianco in basso a sinistra. In alto = seguito, in basso = effetto indietro, ai lati = effetto laterale (cambia l’angolo sulle sponde). Tasti W S Q D, C azzera.</li>
    <li><b>Bilia in mano</b>: muovi la bianca e fai clic (o Conferma). <b>V</b> cambia visuale, <b>+ −</b> zoom, tieni premuto durante il tiro per accelerare.</li>
    <li><b>Controller</b>: levetta sinistra mira (LB fine), levetta destra effetto, grilletti forza, tieni A e rilascia per tirare (X tira subito), Y visuale, Start pausa.</li></ul>
    <h3 class="bl-h">Palla 8</h3><ul class="bl-howto"><li>Apertura da dietro la linea di testa. Il primo che imbuca dopo l’apertura sceglie il gruppo: piene (1-7) o rigate (9-15).</li><li>Colpisci per prima una delle tue; dopo il contatto una bilia deve finire in buca o toccare una sponda. Se imbuchi una delle tue tiri ancora.</li><li>Finite le tue, imbuca la nera e vinci. La nera in buca prima del tempo, o con un fallo, fa perdere. Fallo = bilia in mano all’avversario, ovunque.</li></ul>
    <h3 class="bl-h">Palla 9</h3><ul class="bl-howto"><li>Colpisci sempre per prima la bilia col numero più basso. Qualunque bilia imbucata con un tiro valido ti fa continuare.</li><li>La 9 in buca con un tiro valido vince, anche sull’apertura o di combinazione. Tre falli di fila fanno perdere.</li></ul>
    <h3 class="bl-h">5 birilli</h3><ul class="bl-howto"><li>Tavolo senza buche, tre bilie: la tua (bianca o gialla), quella dell’avversario e il pallino rosso. Cinque birilli al centro.</li><li>Con la tua bilia colpisci per prima quella avversaria: i birilli che lei (o il pallino) abbatte sono punti tuoi. Birillo bianco 2, rosso 4, il rosso da solo 10. Bilia avversaria sul pallino: 3.</li><li>Falli (2 punti più i birilli all’avversario): mancare la bilia avversaria, toccare prima il pallino, abbattere birilli con la propria bilia. Si tira uno alla volta; vince chi arriva per primo al punteggio.</li></ul>`;
}

// ───────── results
function results(r, x) {
  const p = blLoad();
  if (r.trick) {
    const t = TRICKS.find((q) => q.id === r.trick), s = p.tricks[r.trick];
    return `<div class="bl-card" role="dialog" aria-label="Risultato"><div class="bl-res-k">${x.daily ? 'Tiro del giorno' : 'Tiro artistico'} ${t.id}</div><h2>${esc(t.name)}: riuscito!</h2>
      <div>${starsHtml(trickStars(r.tries))}</div><p>${r.tries === 1 ? 'Al primo colpo.' : `In ${r.tries} tentativi.`} ${s?.best ? `Il tuo migliore: ${s.best}.` : ''}${x.daily ? ` Serie del giorno: ${p.streak}.` : ''}</p>
      <div class="bl-btns">${TRICKS.find((q) => q.id === t.id + 1) ? `<button class="btn primary" data-a="bl-trick" data-id="${t.id + 1}">${icon('right')} Tiro ${t.id + 1}</button>` : ''}<button class="btn" data-a="bl-trick" data-id="${t.id}">${icon('replay')} Rigioca</button><button class="btn ghost" data-a="bl-menu">${icon('left')} Menu biliardo</button></div></div>`;
  }
  const m = r.match, me = r.online ? r.me : 0, vsCpu = r.players.some((q) => q.cpu != null);
  const W = r.players[m.winner]?.name || '';
  const title = r.online ? (m.winner === me ? 'Hai vinto!' : `Ha vinto ${esc(W)}`) : vsCpu ? (m.winner === 0 ? 'Hai vinto!' : 'Ha vinto il computer') : `Vince ${esc(W)}!`;
  const rows = [0, 1].map((i) => `<tr><td>${esc(r.players[i].name)}</td><td>${m.stats[i].shots}</td><td>${m.mode === 'bir' ? m.score[i] : m.stats[i].pots}</td><td>${m.stats[i].fouls}</td></tr>`).join('');
  const btns = r.online
    ? (V.room?.isHost ? `<button class="btn primary" data-a="bl-net-again">${icon('replay')} Rivincita</button>` : `<button class="btn primary" data-a="bl-net-again">${icon('replay')} Chiedi la rivincita</button>`) + `<button class="btn ghost" data-a="bl-net-leave">${icon('left')} Esci dalla stanza</button>`
    : `<button class="btn primary" data-a="bl-again">${icon('replay')} Rigioca</button><button class="btn" data-a="bl-menu">${icon('left')} Menu biliardo</button><button class="btn ghost" data-a="bl-hub">${icon('gamepad')} Baso Hub</button>`;
  return `<div class="bl-card" role="dialog" aria-label="Fine partita"><div class="bl-res-k">${esc(MODE_INFO[m.mode].name)}${r.online ? ' · online' : vsCpu ? ` · computer ${CPU_NAMES[r.players[1].cpu] || ''}` : ''}</div><h2>${title}</h2><p>${esc(m.msg || '')}</p>
    <table class="bl-res-tab"><tr><th>Giocatore</th><th>Tiri</th><th>${m.mode === 'bir' ? 'Punti' : 'In buca'}</th><th>Falli</th></tr>${rows}</table>
    ${x.unlock ? `<p class="bl-res-unl">${esc(x.unlock)}</p>` : ''}
    <div class="bl-btns">${btns}</div></div>`;
}
function record(r) {
  const p = blLoad(), x = {};
  if (r.trick) {
    const s = p.tricks[r.trick] || { done: false, tries: 0, best: 0, stars: 0 };
    s.tries += r.tries; s.done = true; s.best = s.best ? Math.min(s.best, r.tries) : r.tries; s.stars = Math.max(s.stars || 0, trickStars(r.tries));
    p.tricks[r.trick] = s;
    if (V.run?.daily) {
      const k = dayKey(), d = p.daily[k];
      if (!d?.done) {
        const y = new Date(); y.setDate(y.getDate() - 1);
        p.streak = p.lastDaily === dayKey(y) ? (p.streak || 0) + 1 : 1; p.lastDaily = k;
        p.daily[k] = { id: r.trick, done: true, tries: r.tries };
        x.daily = true;
        try { report('biliardo', { type: 'daily' }); } catch {}
      } else x.daily = true;
    }
    blSave(p); return x;
  }
  const m = r.match, me = r.online ? r.me : 0;
  p.games++; p.modes[m.mode].played++; p.shots += m.stats[me].shots; p.pots += m.mode === 'bir' ? 0 : m.stats[me].pots;
  const human2 = !r.online && r.players.every((q) => q.cpu == null);
  const won = human2 ? false : m.winner === me;
  if (won) {
    p.wins++; p.modes[m.mode].won++;
    const lv = r.players[1 - me]?.cpu;
    if (lv != null && lv > p.beaten[m.mode]) { p.beaten[m.mode] = lv; x.unlock = `Hai battuto il computer ${CPU_NAMES[lv]} a ${MODE_INFO[m.mode].name}!`; }
    try { report('biliardo', { type: 'win' }); } catch {}
  }
  if (m.mode === 'bir') p.modes.bir.best = Math.max(p.modes.bir.best || 0, m.score[me]);
  blSave(p);
  return x;
}

// ───────── play
function stopGame() { try { V.game?.destroy(); } catch (e) { console.warn(e); } V.game = null; window.__biliardo = null; }
function closeRoom() { for (const f of V.roomOff) f(); V.roomOff = []; try { V.room?.close(); } catch (e) { console.warn(e); } V.room = null; }
function play(run) { V.run = run; V.playing = true; V.result = null; App.refresh(); }
function localRun() {
  const p = blLoad(), o = p.opts, mode = MODE_INFO[o.mode] ? o.mode : 'p8';
  const players = o.opp === 'cpu' ? [{ name: 'Tu' }, { name: `Computer · ${CPU_NAMES[o.level]}`, cpu: o.level }] : [{ name: o.names[0] || 'Giocatore 1' }, { name: o.names[1] || 'Giocatore 2' }];
  return { mode, players, target: o.target, first: o.opp === 'cpu' ? 0 : Math.random() < 0.5 ? 0 : 1, seed: 1 + Math.floor(Math.random() * 1e9) };
}
function trickRun(id, daily = false) { return { trick: TRICKS.find((t) => t.id === id) || TRICKS[0], daily }; }
// online
function netRun(room, cfg) {
  const seats = room.seats || [];
  const names = [0, 1].map((i) => seats.find((s) => s.seat === i)?.name || (i === 0 ? 'Host' : 'Ospite'));
  return { mode: cfg.mode, players: names.map((name) => ({ name })), net: { room, me: room.mySeat, cfg } };
}
function playOnline(room, cfg) {
  if (V.room !== room) {
    closeRoom(); V.room = room;
    V.roomOff.push(room.on('start', (c) => { if (V.room !== room || !MODE_INFO[c?.mode]) return; stopGame(); V.run = netRun(room, c); V.playing = true; V.result = null; if (App.cur === 'biliardo') App.refresh(); }));
    if (room.isHost) V.roomOff.push(room.on('msg', (k) => { if (k === 'again' && V.room === room) { App.toast('Rivincita', 'L’avversario vuole la rivincita: si riparte, apre l’altro.', 'good'); rematch(); } }));
  }
  if (!MODE_INFO[cfg?.mode]) { App.toast('Stanza non valida', 'Questa stanza non è di Biliardo Baso.', 'bad'); closeRoom(); return; }
  stopGame(); V.run = netRun(room, cfg); V.playing = true; V.result = null; sfx.ok?.(); App.refresh();
}
function rematch() { const c = V.room?.cfg; if (!V.room?.isHost || !c) return; V.room.start({ ...c, first: 1 - (c.first || 0), seed: 1 + Math.floor(Math.random() * 1e9) }); }
async function lobby(mode, extra = {}) {
  const { openLobby } = await import('../net/lobby.js');
  const p = blLoad(), gm = MODE_INFO[p.opts.mode] ? p.opts.mode : 'p8';
  openLobby({ game: 'biliardo', title: `${MODE_INFO[gm].name} online`, sub: 'Due giocatori, ognuno sul suo dispositivo.', max: 2, min: 2, meta: { mode: gm }, mode, ...extra,
    startCfg: () => ({ mode: gm, seed: 1 + Math.floor(Math.random() * 1e9), first: Math.random() < 0.5 ? 0 : 1, target: p.opts.target }),
    onStart: (room, cfg) => playOnline(room, cfg) });
}
function onNetClosed(why) {
  const txt = { 'host-left': 'L’host ha chiuso la stanza.', lost: 'Collegamento con l’host perso.' }[why] || 'La stanza è stata chiusa.';
  App.toast('Partita interrotta', txt, 'bad');
  stopGame(); closeRoom(); V.playing = false; V.tab = 'gioca'; if (App.cur === 'biliardo') App.refresh();
}

registerScreen({
  id: 'biliardo', full: true,
  render(params) {
    if (params?.from) V.from = params.from;
    if (params?.tab) { V.tab = params.tab; delete params.tab; }
    if (params?.join) { V.join = { code: params.join, local: !!params.local }; delete params.join; delete params.local; stopGame(); closeRoom(); V.playing = false; V.tab = 'gioca'; }
    if (params?.mode && !V.playing) { const m = params.mode; delete params.mode; if (m === 'daily' && !V.quickDone) { V.quickDone = true; setTimeout(() => play(trickRun(todayTrick().id, true))); } else if (MODE_INFO[m]) { const p = blLoad(); p.opts.mode = m; if (p.opts.opp === 'online') p.opts.opp = 'cpu'; blSave(p); } }
    if (params?.quick && !V.playing && !V.quickDone) { V.quickDone = true; delete params.quick; setTimeout(() => play(localRun())); }
    if (V.playing) return `<div class="bl-stage dz-root" id="bl-root"><div class="bl-loading"><b>Biliardo Baso</b><span>Si gessa la stecca…</span></div></div><div class="bl-over" id="bl-res" style="position:fixed;z-index:40"></div>`;
    return menu(blLoad());
  },
  async mount() {
    try { music.setMood?.('manage'); } catch {}
    if (V.join && !V.playing) { const j = V.join; V.join = null; lobby('join', { code: j.code, local: j.local }); return; }
    if (!V.playing) {
      document.querySelectorAll('.bl-name').forEach((el) => el.addEventListener('change', () => { const p = blLoad(); p.opts.names[+el.dataset.i] = el.value.trim().slice(0, 16) || `Giocatore ${+el.dataset.i + 1}`; blSave(p); }));
      requestAnimationFrame(() => document.querySelector('.bl-go .btn.primary, .bl-hero .btn.primary')?.focus({ preventScroll: true }));
      return;
    }
    const root = document.getElementById('bl-root'), run = V.run;
    if (run.net && (!V.room || V.room.closed)) { V.playing = false; closeRoom(); App.toast('Stanza chiusa', 'La partita online non è più disponibile.', 'bad'); App.refresh(); return; }
    const { BiliardoGame } = await import('../biliardo/game.js');
    if (!V.playing || !root?.isConnected) return;
    const s = getSettings(), p = blLoad();
    const g = V.game = new BiliardoGame(root, {
      ...run, tier: gfxTier(), sound: s.sound !== false, cam: p.opts.cam, aimLine: p.opts.aimLine !== false,
      onCam: (c) => { const q = blLoad(); q.opts.cam = c; blSave(q); },
      onNetClosed,
      onExit: (to) => {
        if (to === 'restart') { const r = V.run; stopGame(); V.run = r.trick ? r : { ...r, seed: 1 + Math.floor(Math.random() * 1e9) }; App.refresh(); return; }
        stopGame(); if (V.run?.net) closeRoom(); V.playing = false; App.refresh();
      },
      onEnd: (r) => {
        const x = record(r);
        V.result = { r, x };
        const ov = document.getElementById('bl-res'); if (!ov || !V.playing) return;
        ov.innerHTML = results(r, { ...x, daily: !!V.run?.daily });
        try { (r.trick || r.winner === (r.online ? r.me : 0) || r.players?.every((q) => q.cpu == null)) ? sfx.win() : sfx.ok(); } catch {}
        requestAnimationFrame(() => ov.querySelector('.btn.primary')?.focus({ preventScroll: true }));
      },
    });
    window.__biliardo = { game: g, get match() { return g.match; }, step: (dt = 1 / 60) => { g.step(dt); g.render(); }, render: () => g.render(), state: () => g.state(), set hold(v) { g.hold = v; }, get hold() { return g.hold; } };
    try { await g.start(); } catch (e) { console.error(e); root.innerHTML = `<div class="bl-loading"><b>Impossibile avviare la partita</b><span>${esc(e.message || String(e))}</span><button class="btn" data-a="bl-menu">Indietro</button></div>`; }
  },
  unmount() { stopGame(); closeRoom(); V.playing = false; V.quickDone = false; },
  actions: {
    'bl-tab'(el) { V.tab = el.dataset.id; App.refresh(); },
    'bl-mode'(el) { const p = blLoad(); p.opts.mode = el.dataset.id; blSave(p); sfx.select?.(); App.refresh(); },
    'bl-opp'(el) { const p = blLoad(); p.opts.opp = el.dataset.v; blSave(p); App.refresh(); },
    'bl-level'(el) { const p = blLoad(); p.opts.level = +el.dataset.v; blSave(p); App.refresh(); },
    'bl-target'(el) { const p = blLoad(); p.opts.target = +el.dataset.v; blSave(p); App.refresh(); },
    'bl-play'() { const p = blLoad(); if (p.opts.opp === 'online') { lobby('host'); return; } play(localRun()); },
    'bl-daily'() { play(trickRun(todayTrick().id, true)); },
    'bl-trick'(el) { const id = +el.dataset.id; stopGame(); play(trickRun(id, id === todayTrick().id)); },
    'bl-again'() { stopGame(); play(V.run?.trick ? V.run : localRun()); },
    'bl-menu'() { stopGame(); closeRoom(); V.playing = false; App.refresh(); },
    'bl-hub'() { stopGame(); closeRoom(); V.playing = false; App.go('launcher'); },
    'bl-net-host'() { lobby('host'); },
    'bl-net-join'() { lobby('choose', { canHost: false }); },
    'bl-net-again'() { if (!V.room) return; if (V.room.isHost) rematch(); else { V.room.send('again', {}); App.toast('Rivincita chiesta', 'Si parte appena l’host accetta.', 'good'); } },
    'bl-net-leave'() { stopGame(); closeRoom(); V.playing = false; V.result = null; App.refresh(); },
  },
});
// tests and tools can start any configuration directly
if (typeof window !== 'undefined') window.__biliardoPlay = (run) => play(run.trick != null && typeof run.trick === 'number' ? trickRun(run.trick, !!run.daily) : { ...localRun(), ...run });
