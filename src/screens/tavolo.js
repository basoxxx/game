// Tavolo Baso — menus (the four games, setup per game, puzzles of the day, practice puzzles, tables and
// piece sets shop, stats) and the full-screen match (src/tavolo/play/*.js own the board, the HUD and the AI).
import { App, registerScreen } from '../app.js';
import { icon } from '../ui/icons.js';
import { esc, pageHead } from '../ui/dom.js';
import { sfx, music } from '../ui/audio.js';
import { gfxTier } from '../ui/quality.js';
import { tvLoad, tvSave, daily, dayNumber } from '../tavolo/store.js';
import { BOARDS, PIECES, boardById, piecesById } from '../tavolo/sets.js';
import { LEVELS } from '../tavolo/chess/ai.js';
import { DAMA_LEVELS } from '../tavolo/dama/core.js';
import { FOUR_LEVELS } from '../tavolo/four/core.js';
import { NAV_LEVELS } from '../tavolo/navale/core.js';
import { REVERSI_LEVELS } from '../tavolo/reversi/core.js';
import { MULINO_LEVELS } from '../tavolo/mulino/core.js';
import { BG_LEVELS } from '../tavolo/backgammon/core.js';
import { MATE2 } from '../tavolo/chess/puzzles.js';
import { pieceIcon, damaIcon } from '../tavolo/play/icons.js';
import '../tavolo/tavolo.css';

const V = { page: 'home', from: 'launcher', playing: false, game: null, cfg: null, ctl: null, room: null, roomOff: [] };
const ONLINE = { chess: true, dama: true, four: true, navale: true, reversi: true, mulino: true, backgammon: true };
const FIRST = ['four', 'navale', 'reversi', 'mulino']; // games where the first mover is a setting
const fmt = (n) => Math.round(n || 0).toLocaleString('it-IT');
export const GAMES = {
  chess: { name: 'Scacchi', ic: 'board', color: '#d9a441', desc: 'Regole complete: arrocco, en passant, promozione, patte per stallo, 50 mosse, ripetizione e materiale. Motore a 6 livelli, suggerimenti, annulla, orologi, PGN e FEN.' },
  dama: { name: 'Dama italiana', ic: 'target', color: '#c0583a', desc: 'Regole italiane: le pedine non mangiano la dama, presa obbligatoria con le priorità (più pezzi, con la dama, più dame, la dama prima). Dama che muove di una casa.' },
  four: { name: 'Quattro in fila', ic: 'chart', color: '#3d7fd9', desc: 'Griglia 7×6: lascia cadere i dischi e allinea quattro in orizzontale, verticale o diagonale prima dell’avversario.' },
  reversi: { name: 'Reversi', ic: 'swap', color: '#2e9b55', desc: 'Scacchiera 8×8: chiudi i dischi avversari tra due dei tuoi per ribaltarli. Gli angoli valgono oro; chi non ha mosse passa. Vince chi ha più dischi alla fine.' },
  mulino: { name: 'Mulino', ic: 'shield', color: '#c9803a', desc: 'Filetto a nove uomini: posa, muovi lungo le linee e vola quando ne restano tre. Ogni mulino (tre in fila) toglie un uomo avversario.' },
  backgammon: { name: 'Backgammon', ic: 'scales', color: '#b5651d', desc: 'Tavola reale: tira i dadi, porta a casa le tue quindici dame colpendo i blot avversari. Cubo del raddoppio opzionale, gammon e backgammon, computer a tre livelli.' },
  navale: { name: 'Battaglia navale', ic: 'compass', color: '#2aa6a1', desc: 'Schiera cinque navi su 10×10 (trascina e ruota), poi spara a turno. In due: schermo nascosto e passaggio del dispositivo.' },
};
const LV = { chess: LEVELS, dama: DAMA_LEVELS, four: FOUR_LEVELS, navale: NAV_LEVELS, reversi: REVERSI_LEVELS, mulino: MULINO_LEVELS, backgammon: BG_LEVELS };
const isTouch = () => { try { return matchMedia('(pointer: coarse)').matches; } catch { return false; } };

function wallet(d) { return `<div class="tv-wallet"><div class="w-k">Monete</div><b>${icon('coin')} ${fmt(d.coins)}</b><div class="w-s">${d.stats.puzzles} puzzle · serie ${d.stats.streak} giorni</div></div>`; }
function gameArt(id, d) {
  const set = piecesById(d.pieces), th = boardById(d.board);
  if (id === 'chess') return `<div class="tv-art chk" style="--l:${th.light};--d:${th.dark}">${['K', 'Q', 'N'].map((t, i) => pieceIcon(t, i === 1 ? 1 : 0, set)).join('')}</div>`;
  if (id === 'dama') return `<div class="tv-art chk" style="--l:${th.light};--d:${th.dark}">${damaIcon(true, 0, set)}${damaIcon(false, 1, set)}${damaIcon(false, 0, set)}</div>`;
  if (id === 'four') return `<div class="tv-art four">${Array.from({ length: 12 }, (_, i) => `<i style="background:${[set.discs[0], set.discs[1], 'transparent'][(i * 7) % 3]}"></i>`).join('')}</div>`;
  if (id === 'reversi') return `<div class="tv-art rev">${Array.from({ length: 24 }, (_, i) => `<i>${[1, 4, 5, 8, 9, 10, 12, 13, 14, 16, 17].includes(i) ? `<u style="background:${set.discs[(i * 5) % 3 ? 0 : 1]}"></u>` : ''}</i>`).join('')}</div>`;
  if (id === 'mulino') return `<div class="tv-art mul" style="--l:${th.light};--d:${th.dark}"><s></s><s></s><s></s><b></b>${[[18, 18], [50, 18], [82, 82], [50, 50], [18, 82]].map(([x, y], i) => `<u style="left:${x}%;top:${y}%;background:${set.discs[i % 2]}"></u>`).join('')}</div>`;
  if (id === 'backgammon') return `<div class="tv-art bgm" style="--l:${th.light};--d:${th.dark}">${Array.from({ length: 12 }, (_, i) => `<i style="background:${i % 2 ? 'var(--d)' : 'var(--l)'}"></i>`).join('')}<u style="background:${set.discs[0]};left:14%;bottom:14px"></u><u style="background:${set.discs[0]};left:14%;bottom:36px"></u><u style="background:${set.discs[1]};left:62%;bottom:14px"></u><u style="background:${set.discs[1]};left:62%;bottom:36px"></u></div>`;
  return `<div class="tv-art sea">${'<i></i>'.repeat(16)}<b></b><b class="h"></b></div>`;
}
function home(d) {
  const dl = daily(d), solved = ['chess', 'four', 'navale'].filter((k) => dl[k]?.done).length;
  return `<div class="full-screen tv-menu">
    ${pageHead({ back: V.from, eyebrow: 'Baso Hub · Tavolo', title: 'Tavolo Baso', sub: 'Sette classici da tavolo su scacchiere 3D di legno e marmo: contro il computer o in due sullo stesso dispositivo, anche con il tablet appoggiato sul tavolo.', right: wallet(d) })}
    <div class="tv-games">${Object.entries(GAMES).map(([id, g]) => { const s = d.stats[id]; return `<button class="tv-game" data-a="tv-game" data-id="${id}" style="--c:${g.color}">${gameArt(id, d)}<b>${g.name}</b><span>${d.saved?.[id] ? `<em class="tv-open">${icon('replay')} partita in corso</em>` : s.played ? `${s.played} partite · ${s.won} vinte` : esc(g.desc.split(':')[0])}</span></button>`; }).join('')}</div>
    <div class="tv-row">
      <button class="tv-wide" data-a="tv-page" data-id="daily" style="--c:#ffd23f">${icon('calendar')}<div><b>Puzzle del giorno</b><span>${solved}/3 risolti oggi · matto in 2, vinci in 3 mosse, flotta nascosta</span></div></button>
      <button class="tv-wide" data-a="tv-net-join" style="--c:#4fd18b">${icon('globe')}<div><b>Entra in una stanza</b><span>Hai un codice? Gioca online a uno dei sette giochi</span></div></button>
      <button class="tv-wide" data-a="tv-page" data-id="shop" style="--c:#b38cff">${icon('palette')}<div><b>Tavoli e pezzi</b><span>${d.owned.boards.length}/${BOARDS.length} scacchiere · ${d.owned.pieces.length}/${PIECES.length} set di pezzi</span></div></button>
    </div>
    <section class="tv-sec"><h3>Le tue statistiche</h3><div class="tv-stats">${Object.entries(GAMES).map(([id, g]) => { const s = d.stats[id], lv = LV[id][s.best]; return `<div><b>${g.name}</b><span>${s.played} partite · ${s.won} V · ${s.drawn} P · ${s.lost} S</span><em>${lv ? `battuto: ${esc(lv.name)}` : 'nessuna vittoria contro il computer'}</em></div>`; }).join('')}</div></section>
    <section class="tv-sec"><h3>Comandi</h3><div class="tv-keys"><span><kbd>Tocco</kbd> / <kbd>clic</kbd> un pezzo poi la casa, oppure trascinalo</span><span><kbd>Frecce</kbd> muovi il cursore · <kbd>Invio</kbd> scegli</span><span><kbd>Controller</kbd> croce o stick + <kbd>A</kbd>, <kbd>B</kbd> menu</span><span><kbd>U</kbd> annulla · <kbd>H</kbd> suggerimento · <kbd>V</kbd> vista · <kbd>Esc</kbd> pausa</span></div></section>
  </div>`;
}
const seg = (a, val, list) => `<div class="tv-seg">${list.map(([v, l, tip]) => `<button class="${String(val) === String(v) ? 'on' : ''}" data-a="${a}" data-v="${v}" ${tip ? `title="${esc(tip)}"` : ''}>${l}</button>`).join('')}</div>`;
function setup(d, id) {
  const g = GAMES[id], o = d.opts[id], online = o.mode === 'online' && ONLINE[id], cpu = o.mode === 'cpu' || (o.mode === 'online' && !online), saved = d.saved?.[id];
  const levels = LV[id];
  let extra = '';
  if (id === 'chess') extra = `${cpu || online ? `<div><h3>${online ? 'Il tuo colore' : 'Colore'}</h3>${seg('tv-o', o.color, [['w', 'Bianco'], ['b', 'Nero'], ['r', 'A caso']].map(([v, l]) => [v, l]))}</div>` : ''}
    ${online ? '' : `<div><h3>Orologio</h3>${seg('tv-o-clock', o.clock, [[0, 'No'], [1, '3+2'], [2, '5′'], [3, '10′'], [4, '15+10']])}</div>`}
    ${cpu ? `<div><h3>Suggerimenti</h3>${seg('tv-o-hints', o.hints ? 1 : 0, [[1, 'Sì'], [0, 'No']])}</div>` : ''}`;
  if (id === 'dama' && (cpu || online)) extra = `<div><h3>Colore</h3>${seg('tv-o', o.color, [['w', 'Bianco (muove per primo)'], ['b', 'Nero']])}</div>`;
  if ((id === 'four' || id === 'mulino') && (cpu || online)) extra = `<div><h3>Chi inizia</h3>${seg('tv-o-first', o.first, [[1, 'Tu'], [2, online ? 'L’altro giocatore' : 'Il computer'], [0, 'A caso']])}</div>`;
  if (id === 'reversi' && (cpu || online)) extra = `<div><h3>Chi inizia (Nero)</h3>${seg('tv-o-first', o.first, [[1, 'Tu'], [2, online ? 'L’altro giocatore' : 'Il computer'], [0, 'A caso']])}</div><div><h3>Mosse possibili</h3>${seg('tv-o-dots', o.dots === false ? 0 : 1, [[1, 'Mostra i puntini'], [0, 'Nascondi']])}</div>`;
  if (id === 'backgammon') extra = `<div><h3>Cubo del raddoppio</h3>${seg('tv-o-cube', o.cube === false ? 0 : 1, [[1, 'Sì: si può raddoppiare la posta'], [0, 'No: partita semplice']])}</div>`;
  if (id === 'navale') extra = `${online ? `<div><h3>Chi spara per primo</h3>${seg('tv-o-first', o.first ?? 0, [[1, 'Tu'], [2, 'L’altro giocatore'], [0, 'A caso']])}</div>` : ''}<div><h3>Navi</h3>${seg('tv-o-touch', o.noTouch ? 1 : 0, [[1, 'Non si toccano'], [0, 'Possono toccarsi']])}</div><div><h3>Dopo un colpo a segno</h3>${seg('tv-o-again', o.again ? 1 : 0, [[0, 'Tocca all’altro'], [1, 'Spari ancora']])}</div>`;
  const two = `Due giocatori<i class="tv-xs"> · ${id === 'navale' ? 'schermo nascosto' : 'stesso dispositivo'}</i>`;
  return `<div class="full-screen tv-menu">
    ${pageHead({ backAction: 'tv-home', eyebrow: 'Tavolo Baso', title: g.name, sub: g.desc, right: wallet(d) })}
    <section class="tv-sec tv-setup">
      <div><h3>Avversario</h3>${seg('tv-mode', online ? 'online' : cpu ? 'cpu' : o.mode, [['cpu', 'Computer'], ['2p', two, id === 'navale' ? 'Schermo nascosto fra un turno e l’altro' : 'Sullo stesso dispositivo'], ...(ONLINE[id] ? [['online', 'Online', 'Contro un amico su un altro dispositivo, con un codice']] : [])])}</div>
      ${cpu ? `<div class="tv-full"><h3>Livello</h3><div class="tv-levels">${levels.map((l) => `<button class="tv-lv ${o.level === l.id ? 'on' : ''}" data-a="tv-level" data-v="${l.id}"><b>${esc(l.name)}</b><span>${esc(l.elo ? `Elo ${l.elo}` : l.sub || ['pochi calcoli, qualche distrazione', 'vede le minacce vicine', 'calcola in profondità', 'gioca quasi perfetto'][l.id] || '')}</span>${d.stats[id].best >= l.id ? `<em>${icon('check')} battuto</em>` : ''}</button>`).join('')}</div></div>` : ''}
      ${extra}
      ${online ? '<p class="tv-note tv-full">Online: crea una stanza e passa il codice (o il QR) all’altro giocatore, oppure entra con il suo codice. Annulla e suggerimenti sono disattivati.</p>' : ''}
      ${!cpu && !online && id !== 'navale' && id !== 'backgammon' ? `<div><h3>Tablet sul tavolo</h3>${seg('tv-o-flat', d.opts.flat ? 1 : 0, [[0, 'No'], [1, 'Sì: vista dall’alto, lato avversario capovolto']])}</div>` : ''}
      ${!cpu && !online && (id === 'chess' || id === 'dama') && !d.opts.flat ? `<div><h3>Ruota la scacchiera</h3>${seg('tv-o-rotate', o.rotate === false ? 0 : 1, [[1, 'A ogni turno'], [0, 'Mai']])}</div>` : ''}
      ${id === 'backgammon' ? '' : `<div><h3>Grafica</h3>${seg('tv-o-view', d.opts.view, [['3d', '3D'], ['2d', '2D']])}${gfxTier() === 'low' && d.opts.view === '3d' ? '<small class="tv-note">Qualità Bassa: si gioca in 2D.</small>' : ''}</div>`}
    </section>
    <div class="tv-go">${online ? `<button class="btn" data-a="tv-net-join">${icon('right')} Entra con un codice</button><button class="btn primary big" data-a="tv-net-host">${icon('globe')} Crea una stanza</button>` : `${saved ? `<button class="btn" data-a="tv-resume">${icon('replay')} Riprendi la partita</button>` : ''}<button class="btn primary big" data-a="tv-start">${icon('play')} Gioca</button>`}</div>
  </div>`;
}
function dailyPage(d) {
  const dl = daily(d), n = dayNumber();
  const p = MATE2[n % MATE2.length], side = / w /.test(p.fen) ? 'Il Bianco' : 'Il Nero';
  const card = (k, title, sub, st, act, c) => `<div class="tv-dcard2" style="--c:${c}"><div class="tv-dk">${icon(GAMES[k].ic)} ${GAMES[k].name}</div><b>${title}</b><span>${sub}</span>${st}<button class="btn ${dl[k]?.done ? '' : 'primary'}" data-a="${act}">${icon('play')} ${dl[k]?.done ? 'Rigioca' : 'Risolvi'}</button></div>`;
  const dt = new Date().toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' });
  return `<div class="full-screen tv-menu">
    ${pageHead({ backAction: 'tv-home', eyebrow: `Tavolo Baso · ${esc(dt)}`, title: 'Puzzle del giorno', sub: 'Tre sfide nuove ogni giorno, uguali per tutti. Il primo successo della giornata vale monete e allunga la serie.', right: wallet(d) })}
    <div class="tv-dailies">
      ${card('chess', `${side} muove e dà matto in 2`, 'Posizione originale verificata dal risolutore: una sola prima mossa vince.', dl.chess?.done ? `<em>${icon('check')} risolto</em>` : '<em>+60 monete</em>', 'tv-daily-chess', GAMES.chess.color)}
      ${card('four', 'Vinci in 3 mosse', 'Una posizione di Quattro in fila: trova la sequenza che costringe alla vittoria, qualunque cosa faccia l’avversario.', dl.four?.done ? `<em>${icon('check')} risolto</em>` : '<em>+40 monete</em>', 'tv-daily-four', GAMES.four.color)}
      ${card('navale', 'La flotta nascosta', 'Stessa flotta per tutti: affondala con meno colpi possibile.', dl.navale?.done ? `<em>${icon('check')} ${dl.navale.best} colpi</em>` : '<em>fino a +60 monete</em>', 'tv-daily-navale', GAMES.navale.color)}
    </div>
    <section class="tv-sec"><h3>Allenamento: matti in 2</h3><p class="tv-note">${MATE2.length} posizioni originali. Ogni puzzle risolto vale 10 monete.</p><div class="tv-plist">${MATE2.slice(0, 48).map((q, i) => `<button class="tv-pz" data-a="tv-pz" data-v="${i}">${i + 1}</button>`).join('')}</div></section>
  </div>`;
}
function shop(d) {
  const set = piecesById(d.pieces);
  return `<div class="full-screen tv-menu">
    ${pageHead({ backAction: 'tv-home', eyebrow: 'Tavolo Baso', title: 'Tavoli e pezzi', sub: 'Le monete si guadagnano solo giocando: vittorie, puzzle e sfide del giorno. Niente pubblicità, niente acquisti.', right: wallet(d) })}
    <section class="tv-sec"><h3>Scacchiere e tavoli</h3><div class="tv-shop">${BOARDS.map((b) => { const own = d.owned.boards.includes(b.id); return `<button class="tv-item ${d.board === b.id ? 'on' : ''} ${own ? '' : 'locked'}" data-a="tv-buy" data-k="boards" data-id="${b.id}"><i class="tv-sw" style="--l:${b.light};--d:${b.dark};--f:${b.frame}"></i><b>${esc(b.name)}</b><small>${esc(b.sub)}</small><span>${own ? (d.board === b.id ? 'In uso' : 'Tuo') : `${icon('coin')} ${b.cost}`}</span></button>`; }).join('')}</div></section>
    <section class="tv-sec"><h3>Set di pezzi</h3><div class="tv-shop">${PIECES.map((p) => { const own = d.owned.pieces.includes(p.id); return `<button class="tv-item ${d.pieces === p.id ? 'on' : ''} ${own ? '' : 'locked'}" data-a="tv-buy" data-k="pieces" data-id="${p.id}"><i class="tv-sw p">${pieceIcon('K', 0, p)}${pieceIcon('Q', 1, p)}<u style="background:${p.discs[0]}"></u><u style="background:${p.discs[1]}"></u></i><b>${esc(p.name)}</b><small>${esc(p.sub)}</small><span>${own ? (d.pieces === p.id ? 'In uso' : 'Tuo') : `${icon('coin')} ${p.cost}`}</span></button>`; }).join('')}</div></section>
    <p class="tv-note">In uso: ${esc(boardById(d.board).name)} · ${esc(set.name)}. I set valgono per tutti i giochi (i dischi di Quattro in fila, Reversi e Mulino prendono i colori del set).</p>
  </div>`;
}

function stop() { try { V.ctl?.dispose(); } catch (e) { console.warn(e); } V.ctl = null; }
// ── online (src/net/*): the lobby hands over a started room; the room outlives the controller (rematches)
function closeRoom() { for (const f of V.roomOff) f(); V.roomOff = []; try { V.room?.close(); } catch (e) { console.warn(e); } V.room = null; }
function hostColor(game) {
  const o = tvLoad().opts[game], rnd = () => (Math.random() < 0.5 ? 0 : 1);
  if (FIRST.includes(game)) return o.first === 1 ? 0 : o.first === 2 ? 1 : rnd();
  return o.color === 'b' ? 1 : o.color === 'w' || game === 'dama' ? 0 : rnd();
}
function onlineCfg(cfg, room) { return { game: cfg.game, mode: 'online', hostC: cfg.hostC, seat: room.mySeat, level: 0, clock: 0, hints: false, flat: false, noSave: true, coords: true, ...(cfg.game === 'navale' ? { noTouch: cfg.noTouch !== false, again: !!cfg.again } : {}), ...(cfg.game === 'backgammon' ? { cube: !!cfg.cube } : {}) }; }
function playOnline(room, cfg) {
  if (V.room !== room) {
    closeRoom(); V.room = room;
    V.roomOff.push(room.on('start', (c) => { if (V.room !== room || !GAMES[c?.game]) return; stop(); V.cfg = onlineCfg(c, room); V.page = c.game; V.playing = true; if (App.cur === 'tavolo') App.refresh(); }));
    // the guest asks for a rematch: the host starts it (colours swapped)
    if (room.isHost) V.roomOff.push(room.on('msg', (k) => { if (k === 'again' && V.room === room && V.cfg?.mode === 'online') { App.toast('Rivincita', 'L’avversario vuole la rivincita: si riparte a colori invertiti.', 'good'); room.start({ ...room.cfg, hostC: 1 - V.cfg.hostC }); } }));
  }
  if (!GAMES[cfg?.game]) { App.toast('Stanza non valida', 'Questa stanza non è di Tavolo Baso.', 'bad'); closeRoom(); return; }
  stop(); V.cfg = onlineCfg(cfg, room); V.page = cfg.game; V.playing = true; sfx.ok?.(); App.refresh();
}
async function lobby(mode, extra = {}) {
  const { openLobby } = await import('../net/lobby.js');
  const game = extra.game || (GAMES[V.page] ? V.page : null);
  openLobby({ game: 'tavolo', title: game ? `${GAMES[game].name} online` : 'Tavolo Baso online', sub: 'Due giocatori, ognuno sul suo dispositivo.', max: 2, min: 2, meta: { game }, mode, ...extra,
    startCfg: () => ({ game, hostC: hostColor(game), ...(game === 'backgammon' ? { cube: tvLoad().opts.backgammon.cube !== false } : {}), ...(game === 'navale' ? { noTouch: tvLoad().opts.navale.noTouch !== false, again: !!tvLoad().opts.navale.again } : {}) }), onStart: (room, cfg) => playOnline(room, cfg) });
}
function buildCfg(game, extra = {}) {
  const d = tvLoad(), o = d.opts[game];
  return { game, ...o, flat: o.mode === '2p' && d.opts.flat, ...extra };
}
async function startGame(root) {
  const cfg = V.cfg, mods = { chess: () => import('../tavolo/play/chess.js'), dama: () => import('../tavolo/play/dama.js'), four: () => import('../tavolo/play/four.js'), reversi: () => import('../tavolo/play/reversi.js'), mulino: () => import('../tavolo/play/mulino.js'), navale: () => import('../tavolo/play/navale.js'), backgammon: () => import('../tavolo/play/backgammon.js') };
  const m = await mods[cfg.game]();
  if (!V.playing || !root?.isConnected) return;
  const Ctl = m.ChessGame || m.DamaGame || m.FourGame || m.ReversiGame || m.MulinoGame || m.NavaleGame || m.BackgammonGame;
  if (cfg.mode === 'online' && (!V.room || V.room.closed)) { V.playing = false; closeRoom(); App.toast('Stanza chiusa', 'La partita online non è più disponibile.', 'bad'); App.refresh(); return; }
  const ctl = V.ctl = new Ctl(root, cfg, { onExit: (to) => exitGame(to), room: cfg.mode === 'online' ? V.room : null });
  try { await ctl.start(); } catch (e) { console.error(e); root.innerHTML = `<div class="tv-loading">Impossibile avviare il gioco: ${esc(e.message || String(e))}<br><button class="btn" data-a="tv-home">Indietro</button></div>`; }
}
function exitGame(to) {
  const cfg = V.cfg; stop();
  if (cfg?.mode === 'online') { closeRoom(); V.playing = false; V.page = cfg.game; if (to === 'hub') App.go('launcher'); else App.refresh(); return; }
  if (to === 'again') { App.refresh(); return; }
  if (to === 'next-puzzle' && cfg.game === 'chess') { const n = cfg.puzzle?.daily ? Math.floor(Math.random() * MATE2.length) : (cfg.puzzle.n + 1) % MATE2.length; V.cfg = puzzleCfg(n, false); App.refresh(); return; }
  if (to === 'next-puzzle' && cfg.game !== 'chess') { V.playing = false; V.page = 'daily'; App.refresh(); return; }
  V.playing = false;
  V.page = cfg.mode === 'puzzle' || cfg.daily ? 'daily' : cfg.game;
  if (to === 'hub') App.go('launcher'); else App.refresh();
}
function puzzleCfg(n, isDaily) { const p = MATE2[n]; return { game: 'chess', mode: 'puzzle', puzzle: { ...p, n, daily: isDaily }, coords: true }; }

registerScreen({
  id: 'tavolo', full: true,
  render(params) {
    if (params?.from) V.from = params.from;
    if (!params?.page && !V.started) { const q = new URLSearchParams(location.search).get('page'); if (q) params = { ...params, page: q }; }
    V.started = true;
    if (params?.join) { V.join = { code: params.join, local: !!params.local }; delete params.join; delete params.local; stop(); V.playing = false; V.page = 'home'; }
    if (params?.page) { const p = params.page; delete params.page; stop(); V.playing = false; V.page = GAMES[p] || p === 'daily' || p === 'shop' ? p : 'home'; }
    const d = tvLoad();
    if (V.playing) return '<div class="tv-root" id="tv-root"><div class="tv-loading">Si apparecchia il tavolo…</div></div>';
    if (GAMES[V.page]) return setup(d, V.page);
    if (V.page === 'daily') return dailyPage(d);
    if (V.page === 'shop') return shop(d);
    return home(d);
  },
  async mount() {
    try { music.setMood?.('manage'); } catch {}
    if (V.join) { const j = V.join; V.join = null; lobby('join', { code: j.code, local: j.local }); return; }
    if (!V.playing) { requestAnimationFrame(() => document.querySelector('.tv-go .btn.primary, .tv-game, .tv-dcard2 .btn')?.focus({ preventScroll: true })); return; }
    await startGame(document.getElementById('tv-root'));
  },
  unmount() { stop(); V.playing = false; closeRoom(); },
  actions: {
    'tv-home'() { stop(); V.playing = false; V.page = 'home'; App.refresh(); },
    'tv-net-host'() { lobby('host'); },
    'tv-net-join'() { lobby('choose', GAMES[V.page] ? {} : { canHost: false }); },
    'tv-game'(el) { V.page = el.dataset.id; sfx.select?.(); App.refresh(); },
    'tv-page'(el) { V.page = el.dataset.id; App.refresh(); },
    'tv-mode'(el) { const d = tvLoad(); d.opts[V.page].mode = el.dataset.v; tvSave(d); App.refresh(); },
    'tv-level'(el) { const d = tvLoad(); d.opts[V.page].level = +el.dataset.v; tvSave(d); App.refresh(); },
    'tv-o'(el) { const d = tvLoad(); d.opts[V.page].color = el.dataset.v; tvSave(d); App.refresh(); },
    'tv-o-clock'(el) { const d = tvLoad(); d.opts.chess.clock = +el.dataset.v; tvSave(d); App.refresh(); },
    'tv-o-hints'(el) { const d = tvLoad(); d.opts.chess.hints = el.dataset.v === '1'; tvSave(d); App.refresh(); },
    'tv-o-first'(el) { const d = tvLoad(), g = FIRST.includes(V.page) ? V.page : 'four'; d.opts[g].first = +el.dataset.v; tvSave(d); App.refresh(); },
    'tv-o-dots'(el) { const d = tvLoad(); d.opts.reversi.dots = el.dataset.v === '1'; tvSave(d); App.refresh(); },
    'tv-o-touch'(el) { const d = tvLoad(); d.opts.navale.noTouch = el.dataset.v === '1'; tvSave(d); App.refresh(); },
    'tv-o-again'(el) { const d = tvLoad(); d.opts.navale.again = el.dataset.v === '1'; tvSave(d); App.refresh(); },
    'tv-o-flat'(el) { const d = tvLoad(); d.opts.flat = el.dataset.v === '1'; tvSave(d); App.refresh(); },
    'tv-o-rotate'(el) { const d = tvLoad(); d.opts[V.page].rotate = el.dataset.v === '1'; tvSave(d); App.refresh(); },
    'tv-o-cube'(el) { const d = tvLoad(); d.opts.backgammon.cube = el.dataset.v === '1'; tvSave(d); App.refresh(); },
    'tv-o-view'(el) { const d = tvLoad(); d.opts.view = el.dataset.v; tvSave(d); App.refresh(); },
    'tv-start'() { const d = tvLoad(); if (d.saved?.[V.page]) { delete d.saved[V.page]; tvSave(d); } V.cfg = buildCfg(V.page); V.playing = true; sfx.ok?.(); App.refresh(); },
    'tv-resume'() { const d = tvLoad(); const s = d.saved?.[V.page]; if (!s) return; V.cfg = buildCfg(V.page, { resume: s }); V.playing = true; App.refresh(); },
    'tv-daily-chess'() { V.cfg = puzzleCfg(dayNumber() % MATE2.length, true); V.playing = true; App.refresh(); },
    'tv-daily-four'() { V.cfg = { game: 'four', mode: 'puzzle', daily: true }; V.playing = true; App.refresh(); },
    'tv-daily-navale'() { const d = tvLoad(); V.cfg = { game: 'navale', mode: 'daily', daily: true, noTouch: true, level: d.opts.navale.level }; V.playing = true; App.refresh(); },
    'tv-pz'(el) { V.cfg = puzzleCfg(+el.dataset.v, false); V.playing = true; App.refresh(); },
    'tv-buy'(el) {
      const k = el.dataset.k, id = el.dataset.id, d = tvLoad(), it = (k === 'boards' ? BOARDS : PIECES).find((x) => x.id === id); if (!it) return;
      const field = k === 'boards' ? 'board' : 'pieces';
      if (d.owned[k].includes(id)) { d[field] = id; tvSave(d); sfx.select?.(); App.refresh(); return; }
      if (d.coins < it.cost) { sfx.bad?.(); App.toast('Monete insufficienti', `Ti servono ancora ${it.cost - d.coins} monete per «${it.name}». Si guadagnano vincendo e risolvendo i puzzle.`, 'bad'); return; }
      App.confirm(`Sbloccare «${it.name}»?`, `Costa ${it.cost} monete (ne hai ${d.coins}).`, () => { const q = tvLoad(); if (q.coins < it.cost) return; q.coins -= it.cost; q.owned[k].push(id); q[field] = id; tvSave(q); try { sfx.coin?.(); } catch {} App.refresh(); });
    },
  },
});
void isTouch;
