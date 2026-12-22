// Calcetto Baso — menu (Amichevole, Coppa Baso, Dischetto, Rigori), the live match, pause and results.
// Game rules and AI live in src/calcetto (sim.js is pure, view.js is three.js, game.js wires them).
// Online Amichevole (1 contro 1 … 2 contro 2, each on their own device): host-authoritative rooms through
// src/net/lobby.js and src/calcetto/online.js; ?join=CODE&g=calcetto opens the lobby straight away.
import { App, registerScreen } from '../app.js';
import { icon } from '../ui/icons.js';
import { esc, pageHead } from '../ui/dom.js';
import { sfx, music } from '../ui/audio.js';
import { getSettings } from '../engine/state.js';
import { gfxTier } from '../ui/quality.js';
import { TEAMS, teamById, crestSvg, MODES, DIFFS, diffSkill, SEAT_COLORS, DURATIONS, makeCup, myTie, playCupRound, finishCup, ROUND_NAMES, dailySpec, makeLeague, leagueTie, leagueTable, playLeagueDay, finishLeague, LEAGUE_SIZES } from '../calcetto/data.js';
import { DEVICES, devById, defaultDevices, isTouchDevice, KEYHELP } from '../calcetto/input.js';
import { cbLoad, cbSave } from '../calcetto/store.js';
import '../calcetto/calcetto.css';

const V = { playing: false, game: null, from: 'launcher', page: 'home', run: null, result: null, quickDone: false, room: null, roomOff: [], join: null };
const seed = () => (Date.now() & 0xffffff) + 5;
const PICK = DEVICES.filter((d) => d.id !== 'cpu');
const stopGame = () => { V.game?.destroy(); V.game = null; window.__calcetto = null; };
const MODE_ORDER = ['amichevole', 'online', 'coppa', 'campionato', 'dischetto', 'rigori'];

// ───────── helpers
function devs(p) {
  const d = (p.devs && p.devs.length === 4 ? p.devs.slice() : defaultDevices(4, isTouchDevice())).map((x) => x || 'kb1');
  const base = defaultDevices(Math.max(1, p.players), isTouchDevice());
  return d.map((x, i) => (p.devs ? x : base[i] || 'cpu'));
}
function seatTeams(p, page) {
  const n = p.players;
  if (page === 'coppa' || page === 'campionato') return Array.from({ length: n }, () => 0);
  if (page === 'rigori') return Array.from({ length: n }, (_, i) => i % 2);
  return Array.from({ length: n }, (_, i) => p.seatTeam[i] ?? 0);
}
function runSeats(p, page) { const d = devs(p), t = seatTeams(p, page); return Array.from({ length: p.players }, (_, i) => ({ team: t[i], dev: d[i] })); }
const sk = (p, A, B) => [Math.min(0.9, diffSkill(A, 'normale') * 0.97), diffSkill(B, p.diff)];

function buildRun(page, p, extra = {}) {
  const A = teamById(p.team);
  let B = teamById(p.opp === p.team ? TEAMS.find((t) => t.id !== p.team).id : p.opp);
  const base = { replay: p.opt.replay, seed: seed(), tier: gfxTier() };
  if (page === 'amichevole' || page === 'dischetto') {
    return { ...base, page, variant: page === 'dischetto' ? 'dischetto' : 'calcio', teams: [A.id, B.id], seats: runSeats(p, page), skill: sk(p, A, B), duration: page === 'dischetto' ? 120 : p.time, per: page === 'dischetto' ? p.per : 1, label: `${MODES[page].name} · ${DIFFS[p.diff].name}`, ...extra };
  }
  if (page === 'coppa') {
    const t = myTie(p.cup), oppId = t.a === p.cup.team ? t.b : t.a; B = teamById(oppId);
    return { ...base, page, variant: 'calcio', teams: [p.cup.team, oppId], seats: runSeats(p, 'coppa'), skill: sk(p, teamById(p.cup.team), B), duration: p.time, per: 1, cupTie: true, label: `Coppa Baso · ${ROUND_NAMES[p.cup.round]}`, ...extra };
  }
  if (page === 'campionato') {
    const lg = p.league, t = leagueTie(lg), oppId = t.a === lg.team ? t.b : t.a; B = teamById(oppId);
    return { ...base, page, variant: 'calcio', teams: [lg.team, oppId], seats: runSeats(p, 'campionato'), skill: sk(p, teamById(lg.team), B), duration: p.time, per: 1, leagueTie: true, label: `Campionato · Giornata ${lg.day + 1} di ${lg.days.length}`, ...extra };
  }
  if (page === 'rigori') {
    return { ...base, page, variant: 'rigori', teams: [A.id, B.id], seats: runSeats(p, 'rigori'), skill: [sk(p, A, B)[0], sk(p, A, B)[1]], kicks: 5, first: 0, label: `Rigori · ${DIFFS[p.diff].name}`, solo: false, ...extra };
  }
  return null;
}
function playRun(run) { V.run = run; V.result = null; V.playing = true; App.refresh(); }

// ───────── menu pieces
const crestCard = (t, sel, action, extra = '') => `<div class="cc-tcard ${sel ? 'on' : ''}" data-a="${action}" data-id="${t.id}" tabindex="0" style="--c1:${t.c1};--c2:${t.c2}">${crestSvg(t, 54)}<b>${esc(t.name)}</b><span>${esc(t.tag)}</span><div class="cc-skill" title="Forza"><i style="width:${Math.round(t.skill * 100)}%"></i></div>${extra}</div>`;
function seg(action, list, cur) { return `<div class="cc-seg">${list.map(([id, label]) => `<button class="${String(cur) === String(id) ? 'on' : ''}" data-a="${action}" data-id="${id}">${label}</button>`).join('')}</div>`; }
function seatRows(p, page) {
  const d = devs(p), t = seatTeams(p, page), A = teamById(p.team), B = teamById(p.opp);
  const teamBtn = (i) => (page === 'amichevole' || page === 'dischetto') ? `<button class="cc-st ${t[i] ? 'b' : 'a'}" data-a="cc-sidet" data-i="${i}" title="Cambia squadra" style="--c:${t[i] ? B.c1 : A.c1}">${crestSvg(t[i] ? B : A, 22)}<span>${esc(t[i] ? B.short : A.short)}</span></button>` : (page === 'rigori' ? `<span class="cc-st static" style="--c:${(t[i] ? B : A).c1}">${crestSvg(t[i] ? B : A, 22)}<span>${esc((t[i] ? B : A).short)}</span></span>` : '');
  return `<div class="cc-seats">${Array.from({ length: p.players }, (_, i) => { const dv = devById(d[i]), k = KEYHELP[dv.id] || KEYHELP[dv.id.startsWith('pad') ? 'pad' : 'touch']; return `<div class="cc-seat" style="--c:${SEAT_COLORS[i]}"><b class="cc-sn">G${i + 1}</b><button class="cc-dev" data-a="cc-dev" data-i="${i}" title="Cambia comandi">${icon(dv.id === 'touch' ? 'fullscreen' : dv.id.startsWith('pad') ? 'gamepad' : 'keyboard')}<span>${esc(dv.name)}</span></button>${teamBtn(i)}<small>${k ? `${k[0]} · ${k[1]} · ${k[2]}` : ''}</small></div>`; }).join('')}</div>`;
}
function statsLine(p) { return p.games ? `${p.wins} vittorie su ${p.games} · ${p.goalsFor} gol fatti · ${p.cups} coppe` : 'Nessuna partita ancora'; }

function home(p) {
  const d = dailySpec(), done = p.daily?.key === d.key && p.daily.done;
  const cards = MODE_ORDER.map((id) => {
    const m = MODES[id];
    return `<div class="cc-mode" data-a="cc-page" data-id="${id}" tabindex="0" data-mode="${id}"><i class="cc-mode-art">${modeArt(id)}</i><div><b>${esc(m.name)}</b><span>${esc(m.sub)}</span>${id === 'coppa' && p.cup && p.cup.round < 3 && !p.cup.out ? `<em>In corso · ${ROUND_NAMES[p.cup.round]}</em>` : ''}${id === 'rigori' ? `<em>${done ? `Oggi: ${p.daily.best}/5` : 'Sfida del giorno nuova'}</em>` : ''}${id === 'coppa' && p.trophies.length ? `<em>${p.trophies.length} ${p.trophies.length === 1 ? 'coppa vinta' : 'coppe vinte'}</em>` : ''}</div></div>`;
  }).join('');
  const A = teamById(p.team);
  return `<div class="cc-home">
    <section class="cc-hero" style="--c1:${A.c1};--c2:${A.c2}">
      <div class="cc-hero-art">${pitchArt()}</div>
      <div class="cc-hero-body"><div class="cc-k">Calcio arcade</div><h2>3 contro 3,<br>un solo pulsante</h2>
        <p>Campo chiuso senza rimesse: tieni premuto <b>TIRA</b> per caricare il tiro, tocca per passare, <b>SCATTO</b> per correre e contrastare. Fino a 4 giocatori sullo stesso schermo.</p>
        <div class="cc-hero-btns"><button class="btn primary big" data-a="cc-quick">${icon('play')} Gioca subito</button><button class="btn" data-a="cc-page" data-id="coppa">${icon('trophy')} Coppa Baso</button></div>
      </div>
    </section>
    <h3 class="cc-h">Modalità</h3><div class="cc-modes">${cards}</div>
    <h3 class="cc-h">Comandi</h3>
    <div class="cc-help">
      <div><b>${icon('keyboard')} Tastiera</b><span><kbd>W A S D</kbd> o <kbd>frecce</kbd> muovi · <kbd>Spazio</kbd> / <kbd>Invio</kbd> tira e passa · <kbd>Maiusc</kbd> scatto e contrasto (senza palla, un tocco passa al compagno più vicino al pallone). In più giocatori: IJKL + U/O e tastierino.</span></div>
      <div><b>${icon('gamepad')} Controller</b><span>Stick muovi · <kbd>A</kbd> / <kbd>X</kbd> tira e passa · <kbd>B</kbd> / <kbd>RB</kbd> / <kbd>RT</kbd> scatto e contrasto · <kbd>Start</kbd> pausa.</span></div>
      <div><b>${icon('fullscreen')} Touch</b><span>Trascina a sinistra per muoverti, <b>TIRA</b> a destra (tieni premuto per la potenza), <b>SCATTO</b> per correre e contrastare.</span></div>
      <div><b>${icon('target')} Regole</b><span>Passa con un tocco verso un compagno, tira tenendo premuto. Il giocatore più vicino alla palla passa subito sotto il tuo controllo. Pari? Gol d’oro.</span></div>
    </div>
  </div>`;
}
const modeArt = (id) => ({
  amichevole: '<svg viewBox="0 0 64 40" aria-hidden="true"><rect width="64" height="40" rx="4" fill="#2f9e44"/><path d="M32 2v36M2 20h0" stroke="#fff" stroke-width="1.5" opacity=".8"/><circle cx="32" cy="20" r="7" fill="none" stroke="#fff" stroke-width="1.5" opacity=".8"/><circle cx="32" cy="20" r="3.4" fill="#fff"/></svg>',
  coppa: '<svg viewBox="0 0 64 40" aria-hidden="true"><rect width="64" height="40" rx="4" fill="#1b2a4a"/><path d="M22 8h20v8c0 7-4 11-10 11s-10-4-10-11zM22 11h-5c0 5 2 8 6 9M42 11h5c0 5-2 8-6 9M32 27v5M25 33h14" stroke="#ffd23f" stroke-width="2.4" fill="#ffd23f" stroke-linejoin="round"/></svg>',
  campionato: '<svg viewBox="0 0 64 40" aria-hidden="true"><rect width="64" height="40" rx="4" fill="#1b2a4a"/><g fill="#fff" opacity=".35"><rect x="17" y="15.5" width="30" height="4" rx="1"/><rect x="17" y="22.5" width="24" height="4" rx="1"/><rect x="17" y="29.5" width="18" height="4" rx="1"/></g><rect x="17" y="7.5" width="36" height="5" rx="1" fill="#ffd23f"/><g><circle cx="11" cy="10" r="2.6" fill="#ffd23f"/><circle cx="11" cy="17.5" r="2.2" fill="#38e1ff"/><circle cx="11" cy="24.5" r="2.2" fill="#ff5ca8"/><circle cx="11" cy="31.5" r="2.2" fill="#7dff7a"/></g></svg>',
  dischetto: '<svg viewBox="0 0 64 40" aria-hidden="true"><rect width="64" height="40" rx="4" fill="#1d3b7a"/><rect x="3" y="3" width="58" height="34" rx="6" fill="none" stroke="#fff" opacity=".7" stroke-width="1.4"/><path d="M32 3v34" stroke="#fff" opacity=".6"/><circle cx="18" cy="20" r="5" fill="#ff5ca8"/><circle cx="46" cy="20" r="5" fill="#38e1ff"/><circle cx="34" cy="14" r="2.8" fill="#ffd23f"/></svg>',
  rigori: '<svg viewBox="0 0 64 40" aria-hidden="true"><rect width="64" height="40" rx="4" fill="#2f9e44"/><path d="M12 36V10h40v26" stroke="#fff" stroke-width="2.4" fill="none"/><path d="M14 12h36" stroke="#fff" opacity=".4"/><circle cx="32" cy="30" r="3.4" fill="#fff"/><circle cx="24" cy="18" r="3" fill="#ffd23f"/></svg>',
  online: '<svg viewBox="0 0 64 40" aria-hidden="true"><rect width="64" height="40" rx="4" fill="#1b2a4a"/><path d="M32 2v36" stroke="#fff" stroke-width="1.4" opacity=".5"/><circle cx="32" cy="20" r="11" fill="none" stroke="#38e1ff" stroke-width="2"/><path d="M21 20h22M32 9c-5 6-5 16 0 22M32 9c5 6 5 16 0 22" stroke="#38e1ff" stroke-width="1.6" fill="none"/><circle cx="12" cy="20" r="4" fill="#ffd23f"/><circle cx="52" cy="20" r="4" fill="#ff5ca8"/></svg>',
})[id];
function pitchArt() {
  return `<svg viewBox="0 0 320 180" aria-hidden="true"><rect width="320" height="180" fill="#2f9e44"/>${Array.from({ length: 8 }, (_, i) => `<rect x="${i * 40}" width="20" height="180" fill="#37b24d"/>`).join('')}<g stroke="#fff" stroke-width="3" fill="none" opacity=".9"><rect x="14" y="14" width="292" height="152" rx="16"/><path d="M160 14v152"/><circle cx="160" cy="90" r="26"/><rect x="14" y="56" width="40" height="68"/><rect x="266" y="56" width="40" height="68"/></g><circle cx="160" cy="90" r="9" fill="#fff"/><g><circle cx="110" cy="84" r="12" fill="var(--c1)"/><circle cx="214" cy="104" r="12" fill="var(--c2)"/><circle cx="80" cy="120" r="12" fill="var(--c1)"/><circle cx="240" cy="64" r="12" fill="var(--c2)"/></g></svg>`;
}

function setup(p) {
  const page = V.page, m = MODES[page], A = teamById(p.team), B = teamById(p.opp);
  const playersSeg = seg('cc-players', (page === 'coppa' || page === 'campionato' ? [1, 2, 3] : page === 'rigori' ? [1, 2] : [1, 2, 3, 4]).map((n) => [n, n === 1 ? '1 giocatore' : `${n} giocatori`]), Math.min(p.players, page === 'coppa' || page === 'campionato' ? 3 : page === 'rigori' ? 2 : 4));
  let body = '';
  if (page === 'online') {
    body = `<h3 class="cc-h">Squadra di chi crea la stanza</h3><div class="cc-teams">${TEAMS.map((t) => crestCard(t, p.team === t.id, 'cc-team')).join('')}</div>
      <div class="cc-row2"><div><h3 class="cc-h">Squadra avversaria</h3><div class="cc-teams mini">${TEAMS.map((t) => crestCard(t, p.opp === t.id, 'cc-opp')).join('')}</div></div>
      <div><h3 class="cc-h">Impostazioni</h3>
        <div class="cc-opt"><span>Compagni CPU</span>${seg('cc-diff', Object.entries(DIFFS).map(([id, x]) => [id, x.name]), p.diff)}</div>
        <div class="cc-opt"><span>Durata</span>${seg('cc-time', DURATIONS, p.time)}</div>
        <p class="cc-note">Da 2 a 4 giocatori, ognuno sul suo dispositivo: in due è 1 contro 1, in quattro 2 contro 2. Ognuno guida il suo giocatore e passa da solo al compagno più vicino alla palla; gli altri e i portieri li gioca la CPU. Pari allo scadere? Gol d’oro.</p>
        <p class="cc-note">Chi crea la stanza gioca con ${esc(A.name)} e fa da arbitro: serve una connessione stabile. Si gioca con tastiera, controller o touch.</p>
      </div></div>
      <div class="cc-go"><div class="cc-vs">${crestSvg(A, 40)}<b>${esc(A.name)}</b><i>contro</i><b>${esc(B.name)}</b>${crestSvg(B, 40)}</div><button class="btn" data-a="cc-net-join">${icon('right')} Entra con un codice</button><button class="btn primary big" data-a="cc-net-host">${icon('globe')} Crea una stanza</button></div>`;
  } else if (page === 'rigori') {
    const d = dailySpec(), done = p.daily?.key === d.key && p.daily.done, dA = teamById(d.you), dB = teamById(d.them);
    body = `<section class="cc-daily"><div><div class="cc-k">${icon('calendar')} Sfida del giorno · ${esc(new Date().toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' }))}</div>
      <b>Cinque rigori contro ${esc(d.keeper)}</b><span>Il portiere di oggi è lo stesso per tutti. Tieni premuto <b>TIRA</b> per la potenza: troppa forza fa sbagliare mira. ${done ? `Il tuo record di oggi: <em>${p.daily.best}/5</em>.` : 'Segna almeno 3 rigori per la prima stella.'}</span></div>
      <button class="btn primary big" data-a="cc-daily-go">${icon('play')} ${done ? 'Riprova' : 'Tira i rigori'}</button></section>
      ${rigoriTable(p)}
      <h3 class="cc-h">Rigori liberi</h3><p class="cc-note">Sfida un avversario a cinque rigori a testa: si tira e si para. Con due giocatori ci si alterna. Se finisce pari si va a oltranza.</p>
      <h3 class="cc-h">Giocatori</h3>${playersSeg}${seatRows(p, page)}
      <h3 class="cc-h">Avversario</h3><div class="cc-teams">${TEAMS.map((t) => crestCard(t, p.opp === t.id, 'cc-opp')).join('')}</div>
      <h3 class="cc-h">Difficoltà</h3>${seg('cc-diff', Object.entries(DIFFS).map(([id, x]) => [id, x.name]), p.diff)}
      <div class="cc-go"><button class="btn primary big" data-a="cc-go">${icon('play')} Rigori contro ${esc(B.name)}</button></div>`;
  } else if (page === 'coppa') {
    body = cupBody(p, playersSeg);
  } else if (page === 'campionato') {
    body = leagueBody(p, playersSeg);
  } else {
    body = `<h3 class="cc-h">${page === 'dischetto' ? 'La tua squadra (colori)' : 'La tua squadra'}</h3><div class="cc-teams">${TEAMS.map((t) => crestCard(t, p.team === t.id, 'cc-team')).join('')}</div>
      <div class="cc-row2"><div><h3 class="cc-h">Avversario</h3><div class="cc-teams mini">${TEAMS.map((t) => crestCard(t, p.opp === t.id, 'cc-opp')).join('')}</div></div>
      <div><h3 class="cc-h">Impostazioni</h3>
        <div class="cc-opt"><span>Giocatori</span>${playersSeg}</div>
        <div class="cc-opt"><span>Difficoltà</span>${seg('cc-diff', Object.entries(DIFFS).map(([id, x]) => [id, x.name]), p.diff)}</div>
        ${page === 'amichevole' ? `<div class="cc-opt"><span>Durata</span>${seg('cc-time', DURATIONS, p.time)}</div>` : `<div class="cc-opt"><span>Strisciatori</span>${seg('cc-per', [[1, '1 contro 1'], [2, '2 contro 2']], p.per)}</div>`}
        <h3 class="cc-h mt16">Comandi</h3>${seatRows(p, page)}
        <p class="cc-note">${page === 'dischetto' ? 'Hockey da tavolo: ognuno resta nella sua metà, <b>TIRA</b> carica una battuta, <b>SCATTO</b> per scivolare più veloce. Il primo a 7 gol vince.' : 'I compagni senza comandi giocano da soli: controlli sempre il più vicino alla palla.'}</p>
      </div></div>
      <div class="cc-go"><div class="cc-vs">${crestSvg(A, 40)}<b>${esc(A.name)}</b><i>contro</i><b>${esc(B.name)}</b>${crestSvg(B, 40)}</div><button class="btn primary big" data-a="cc-go">${icon('play')} Calcio d’inizio</button></div>`;
  }
  return `<div class="cc-setup" data-page="${page}"><div class="cc-ph"><button class="btn ghost" data-a="cc-home">${icon('left')} Modalità</button><div><div class="cc-k">${esc(m.name)}</div><span>${esc(m.sub)}</span></div></div>${body}</div>`;
}
const fmtDate = (t) => new Date(t).toLocaleDateString('it-IT', { day: 'numeric', month: 'short' });
function rigoriTable(p) {
  const log = [...(p.rigoriLog || [])].sort((a, b) => b.g / b.n - a.g / a.n || b.g - a.g || b.t - a.t).slice(0, 6), st = p.rigoriStats || { sessions: 0, goals: 0, kicks: 0 };
  const rows = log.length ? log.map((e, i) => `<tr><td>${i + 1}</td><td>${esc(e.what)}</td><td><b>${e.g}/${e.n}</b></td><td>${fmtDate(e.t)}</td></tr>`).join('') : '<tr><td colspan="4" class="cc-empty">Nessun rigore tirato: il primo record è il più facile.</td></tr>';
  return `<h3 class="cc-h">Albo dei rigori</h3><div class="cc-record"><table class="cc-tbl" aria-label="Albo dei rigori"><thead><tr><th>#</th><th>Sfida</th><th>Gol</th><th>Data</th></tr></thead><tbody>${rows}</tbody></table><div class="cc-rec-sum"><div><b>${p.rigoriBest || 0}/5</b><span>Miglior sfida</span></div><div><b>${st.kicks ? Math.round((st.goals / st.kicks) * 100) : 0}%</b><span>Precisione</span></div><div><b>${st.goals}</b><span>Gol su ${st.kicks} tiri</span></div></div></div>`;
}
function leagueTableHtml(lg, compact) {
  const rows = leagueTable(lg).map((r, i) => { const t = teamById(r.id); return `<tr class="${r.id === lg.team ? 'me' : ''} ${lg.done && i === 0 ? 'champ' : ''}"><td>${i + 1}</td><td class="tn">${crestSvg(t, 22)}<span>${esc(compact ? t.short : t.name)}</span></td><td>${r.p}</td><td class="hide-s">${r.w}</td><td class="hide-s">${r.d}</td><td class="hide-s">${r.l}</td><td>${r.gf}:${r.ga}</td><td><b>${r.pts}</b></td></tr>`; }).join('');
  return `<table class="cc-tbl cc-league" aria-label="Classifica"><thead><tr><th>#</th><th>Squadra</th><th>G</th><th class="hide-s">V</th><th class="hide-s">N</th><th class="hide-s">P</th><th>Reti</th><th>Pt</th></tr></thead><tbody>${rows}</tbody></table>`;
}
function leagueDays(lg) {
  const last = lg.days[lg.day - 1];
  if (!last) return '';
  return `<div class="cc-lgday"><div class="cc-k">Giornata ${lg.day} · risultati</div>${last.map((m) => { const a = teamById(m.a), b = teamById(m.b), mine = m.a === lg.team || m.b === lg.team; return `<div class="${mine ? 'me' : ''}"><span>${esc(a.short)}</span>${crestSvg(a, 20)}<b>${m.score[0]} – ${m.score[1]}</b>${crestSvg(b, 20)}<span>${esc(b.short)}</span></div>`; }).join('')}</div>`;
}
function leagueBody(p, playersSeg) {
  const lg = p.league, A = teamById(p.team);
  if (!lg) {
    return `<h3 class="cc-h">Scegli la tua squadra</h3><div class="cc-teams">${TEAMS.map((t) => crestCard(t, p.team === t.id, 'cc-team')).join('')}</div>
      <div class="cc-row2"><div><h3 class="cc-h">Impostazioni</h3><div class="cc-opt"><span>Squadre</span>${seg('cc-lgsize', LEAGUE_SIZES, p.lgSize || 6)}</div><div class="cc-opt"><span>Giocatori</span>${playersSeg}</div><div class="cc-opt"><span>Difficoltà</span>${seg('cc-diff', Object.entries(DIFFS).map(([id, x]) => [id, x.name]), p.diff)}</div><div class="cc-opt"><span>Durata</span>${seg('cc-time', DURATIONS, p.time)}</div></div><div><h3 class="cc-h">Comandi</h3>${seatRows(p, 'campionato')}</div></div>
      <p class="cc-note">Tutti contro tutti, una partita a squadra per giornata: 3 punti per la vittoria, 1 per il pari. Le altre partite le gioca la CPU. Chi chiude in testa vince il trofeo.</p>
      <div class="cc-go"><div class="cc-vs">${crestSvg(A, 40)}<b>${esc(A.name)}</b></div><button class="btn primary big" data-a="cc-lg-new">${icon('chart')} Inizia il Campionato</button></div>`;
  }
  const t = lg.done ? null : leagueTie(lg), opp = t ? teamById(t.a === lg.team ? t.b : t.a) : null, me = teamById(lg.team), champ = lg.done ? teamById(lg.champion) : null;
  return `<div class="cc-lgwrap"><div>${leagueTableHtml(lg)}</div><div>${leagueDays(lg)}</div></div>
    ${!lg.done ? `<div class="cc-next"><div class="cc-k">Giornata ${lg.day + 1} di ${lg.days.length}</div><div class="cc-vs">${crestSvg(me, 48)}<b>${esc(me.name)}</b><i>contro</i><b>${esc(opp.name)}</b>${crestSvg(opp, 48)}</div></div>
      <div class="cc-row2"><div><h3 class="cc-h">Giocatori</h3>${playersSeg}</div><div><h3 class="cc-h">Comandi</h3>${seatRows(p, 'campionato')}</div></div>
      <div class="cc-go"><button class="btn" data-a="cc-lg-reset">${icon('reset')} Abbandona il Campionato</button><button class="btn primary big" data-a="cc-lg-go">${icon('play')} Gioca la giornata ${lg.day + 1}</button></div>`
      : `<div class="cc-next done"><div class="cc-k">${icon('trophy')} Campionato concluso</div><div class="cc-vs">${crestSvg(champ, 56)}<b>${esc(champ.name)}</b></div><p>${champ.id === lg.team ? 'Hai vinto il Campionato Baso!' : `Hai chiuso al ${leagueTable(lg).findIndex((r) => r.id === lg.team) + 1}° posto.`}</p></div>
      <div class="cc-go"><button class="btn primary big" data-a="cc-lg-reset">${icon('trophy')} Nuovo Campionato</button></div>`}`;
}
function bracket(cup) {
  const col = (r, title) => `<div class="cc-col"><h4>${title}</h4>${(cup.rounds[r].length ? cup.rounds[r] : [{ a: null, b: null }, ...(r === 1 ? [{ a: null, b: null }] : [])]).map((m) => {
    const T = (id, i) => { const t = id && teamById(id); const won = m.winner && m.winner === id; return `<div class="cc-bt ${won ? 'won' : m.winner ? 'lost' : ''} ${id === cup.team ? 'me' : ''}">${t ? crestSvg(t, 24) : '<i class="cc-q">?</i>'}<span>${t ? esc(t.name) : 'Da stabilire'}</span><b>${m.score ? m.score[i] : ''}</b></div>`; };
    return `<div class="cc-tie">${T(m.a, 0)}${T(m.b, 1)}${m.pens ? '<small>ai rigori</small>' : ''}</div>`;
  }).join('')}</div>`;
  return `<div class="cc-bracket">${col(0, 'Quarti')}${col(1, 'Semifinale')}${col(2, 'Finale')}</div>`;
}
function cupBody(p, playersSeg) {
  const cup = p.cup, live = cup && cup.round < 3 && !cup.out;
  const A = teamById(p.team);
  if (!cup) {
    return `<h3 class="cc-h">Scegli la tua squadra</h3><div class="cc-teams">${TEAMS.map((t) => crestCard(t, p.team === t.id, 'cc-team')).join('')}</div>
      <div class="cc-row2"><div><h3 class="cc-h">Impostazioni</h3><div class="cc-opt"><span>Giocatori</span>${playersSeg}</div><div class="cc-opt"><span>Difficoltà</span>${seg('cc-diff', Object.entries(DIFFS).map(([id, x]) => [id, x.name]), p.diff)}</div><div class="cc-opt"><span>Durata</span>${seg('cc-time', DURATIONS, p.time)}</div></div><div><h3 class="cc-h">Comandi</h3>${seatRows(p, 'coppa')}</div></div>
      <p class="cc-note">Otto squadre, tre turni a eliminazione diretta. Se dopo il gol d’oro è ancora pari, si decide ai rigori.</p>
      <div class="cc-go"><div class="cc-vs">${crestSvg(A, 40)}<b>${esc(A.name)}</b></div><button class="btn primary big" data-a="cc-cup-new">${icon('trophy')} Inizia la Coppa</button></div>`;
  }
  const t = live ? myTie(cup) : null, opp = t ? teamById(t.a === cup.team ? t.b : t.a) : null, me = teamById(cup.team);
  const champion = cup.round >= 3 ? teamById(cup.winner) : null;
  return `${bracket(cup)}
    ${live ? `<div class="cc-next"><div class="cc-k">${ROUND_NAMES[cup.round]}</div><div class="cc-vs">${crestSvg(me, 48)}<b>${esc(me.name)}</b><i>contro</i><b>${esc(opp.name)}</b>${crestSvg(opp, 48)}</div></div>
      <div class="cc-row2"><div><h3 class="cc-h">Giocatori</h3>${playersSeg}</div><div><h3 class="cc-h">Comandi</h3>${seatRows(p, 'coppa')}</div></div>
      <div class="cc-go"><button class="btn" data-a="cc-cup-reset">${icon('reset')} Abbandona la Coppa</button><button class="btn primary big" data-a="cc-cup-go">${icon('play')} Gioca ${ROUND_NAMES[cup.round].toLowerCase()}</button></div>`
      : `<div class="cc-next done">${champion ? `<div class="cc-k">${icon('trophy')} Coppa conclusa</div><div class="cc-vs">${crestSvg(champion, 56)}<b>${esc(champion.name)}</b></div><p>${champion.id === cup.team ? 'Hai vinto la Coppa Baso!' : cup.out ? 'La tua Coppa è finita, ma si è giocata fino alla finale.' : ''}</p>` : ''}</div>
      <div class="cc-go"><button class="btn primary big" data-a="cc-cup-reset">${icon('trophy')} Nuova Coppa</button></div>`}`;
}

function menu(p) {
  const body = V.page === 'home' ? home(p) : setup(p);
  return `<div class="full-screen cc-menu">${pageHead({ back: V.from, eyebrow: 'Baso Hub · Sport', title: 'Calcetto Baso', sub: 'Calcio arcade 3 contro 3 in un campo chiuso: un pulsante per passare e tirare, uno per scattare e contrastare.', right: `<div class="cc-wallet"><div class="w-k">Carriera</div><b>${p.wins}<small>vittorie</small></b><div class="w-s">${esc(statsLine(p))}</div></div>` })}${body}</div>`;
}

// ───────── results
function pct(a, b) { return a + b > 0 ? Math.round((a / (a + b)) * 100) : 50; }
function resultsHtml(r, ctx) {
  const A = teamById(r.teams[0]), B = teamById(r.teams[1]);
  const humans = r.humanTeams, mine = r.online ? r.seats[V.run?.net?.me ?? 0]?.team ?? -1 : humans.length === 1 ? humans[0] : -1;
  const win = r.winner >= 0 && (mine < 0 || r.winner === mine), lose = r.winner >= 0 && mine >= 0 && r.winner !== mine;
  let title;
  if (r.draw) title = 'Pareggio'; else if (mine < 0) title = `Vince ${teamById(r.teams[r.winner]).name}!`; else title = win ? 'Vittoria!' : 'Sconfitta';
  if (r.variant === 'rigori' && r.kicks && ctx.solo) title = `${r.kicks.goals[0]} rigori su ${r.kicks.n}`;
  const S = r.stats, P = r.penalties;
  const scoreLine = `${r.score[0]} – ${r.score[1]}`;
  const sub = r.variant === 'rigori' ? (ctx.solo ? 'Sfida del giorno' : 'Rigori') : r.golden ? 'Deciso dal gol d’oro' : r.draw ? 'Finita in parità' : 'Fischio finale';
  const stats = r.variant === 'calcio' ? `<div class="cc-rstats">${[['Tiri', S[0].shots, S[1].shots], ['Passaggi', S[0].passes, S[1].passes], ['Contrasti', S[0].tackles, S[1].tackles], ['Possesso', pct(S[0].poss, S[1].poss) + '%', (100 - pct(S[0].poss, S[1].poss)) + '%']].map(([n, a, b]) => `<div><b>${a}</b><span>${n}</span><b>${b}</b></div>`).join('')}</div>` : '';
  const stars = ctx.solo ? [1, 2, 3].map((i) => `<i class="${r.kicks.goals[0] >= i + 2 ? 'on' : ''}">★</i>`).join('') : '';
  return `<div class="cc-res" role="dialog" aria-label="Risultati"><div class="cc-res-card ${win ? 'win' : lose ? 'lose' : ''}">
    <div class="cc-k">${esc(r.label || '')}</div><h2>${esc(title)}</h2>${stars ? `<div class="cc-stars">${stars}</div>` : ''}
    <div class="cc-rscore"><div>${crestSvg(A, 64)}<b>${esc(A.name)}</b></div><strong>${scoreLine}${P && r.variant !== 'rigori' ? '' : ''}</strong><div>${crestSvg(B, 64)}<b>${esc(B.name)}</b></div></div>
    <div class="cc-rsub">${esc(sub)}${ctx.pensNote ? ` · ${esc(ctx.pensNote)}` : ''}</div>
    ${r.online && r.names ? `<div class="cc-rsub">${[0, 1].map((t) => r.seats.map((s, i) => (s.team === t ? esc(r.names[i] || `G${i + 1}`) : '')).filter(Boolean).join(' e ') || 'CPU').join(' contro ')}</div>` : ''}
    ${stats}${ctx.extra || ''}
    <div class="cc-res-btns">${ctx.btns}</div></div></div>`;
}

function pushRigori(p, e) {
  p.rigoriLog = [...(p.rigoriLog || []), { ...e, t: Date.now() }].slice(-40);
  const st = p.rigoriStats = { sessions: 0, goals: 0, kicks: 0, ...(p.rigoriStats || {}) };
  st.sessions++; st.goals += e.g; st.kicks += e.n;
}
function finishMatch(r) {
  const p = cbLoad(), run = V.run, humans = r.humanTeams, mine = r.online ? r.seats[run?.net?.me ?? 0]?.team ?? 0 : humans.length === 1 ? humans[0] : -1;
  const ctx = { btns: '', extra: '', solo: false };
  const hasHuman = r.seats.length > 0;
  const win = r.winner >= 0 && (mine < 0 || r.winner === mine);
  // statistics
  if (r.variant === 'calcio' || r.variant === 'dischetto') {
    const me = mine < 0 ? 0 : mine;
    if (r.variant === 'calcio') { p.games++; p.goalsFor += r.score[me]; p.goalsAgainst += r.score[1 - me]; if (r.draw) p.draws++; else if (win && mine >= 0) { p.wins++; p.streak++; p.bestStreak = Math.max(p.bestStreak, p.streak); } else if (mine >= 0) p.streak = 0; else if (r.winner >= 0) p.wins++; }
    else { p.hockey.games++; if (win && mine >= 0) p.hockey.wins++; }
  }
  const again = `<button class="btn primary" data-a="cc-again">${icon('replay')} Rivincita</button>`;
  const tail = `<button class="btn" data-a="cc-back">${icon('left')} Menu Calcetto</button><button class="btn ghost" data-a="cc-hall">${icon('gamepad')} Baso Hub</button>`;
  if (r.online) {
    ctx.btns = (V.room ? (V.room.isHost ? `<button class="btn primary" data-a="cc-net-again">${icon('replay')} Rivincita</button>` : '<p class="cc-note">Aspetta che chi ha creato la stanza avvii la rivincita…</p>') + `<button class="btn ghost" data-a="cc-net-leave">${icon('left')} Esci dalla stanza</button>` : `<button class="btn primary" data-a="cc-net-leave">${icon('left')} Menu Calcetto</button>`);
  } else if (run.cupTie || (run.cupPens)) {
    // the cup: a draw goes to penalties, anything else decides the tie
    if (r.draw && r.variant === 'calcio') {
      ctx.btns = `<button class="btn primary" data-a="cc-pens">${icon('target')} Si va ai rigori!</button>`;
      ctx.pensNote = 'ancora pari dopo il gol d’oro';
      V.pending = { score: r.score.slice() };
    } else {
      const score = r.variant === 'rigori' ? (V.pending?.score || [0, 0]) : r.score;
      const wonTie = r.winner === 0 || (mine >= 0 && r.winner === mine);
      let cup = playCupRound(p.cup, { winner: wonTie ? 0 : 1, score, pens: r.penalties });
      const out = cup.out;
      if (out) cup = finishCup(cup);
      p.cup = cup;
      if (cup.round >= 3) {
        if (cup.winner === cup.team) { p.cups++; p.trophies.push({ team: cup.team, date: Date.now() }); ctx.extra = `<div class="cc-trophy">${icon('trophy')}<b>Hai vinto la Coppa Baso!</b></div>`; }
      }
      ctx.pensNote = r.penalties ? `rigori ${r.score[0]}–${r.score[1]}` : '';
      ctx.btns = (cup.round < 3 && !cup.out ? `<button class="btn primary" data-a="cc-cup-next">${icon('play')} ${ROUND_NAMES[cup.round]}</button>` : `<button class="btn primary" data-a="cc-cup-view">${icon('trophy')} Tabellone</button>`) + tail;
      ctx.extra += `<div class="cc-mini-bracket">${bracket(cup)}</div>`;
      V.pending = null;
    }
  } else if (run.leagueTie) {
    const me = mine < 0 ? 0 : mine, lg = playLeagueDay(p.league, { score: [r.score[me], r.score[1 - me]] });
    p.league = lg;
    const tbl = leagueTable(lg), pos = tbl.findIndex((x) => x.id === lg.team) + 1;
    if (lg.done && lg.champion === lg.team) { p.titles = (p.titles || 0) + 1; p.trophies.push({ team: lg.team, date: Date.now(), kind: 'campionato' }); ctx.extra = `<div class="cc-trophy">${icon('trophy')}<b>Hai vinto il Campionato Baso!</b></div>`; }
    ctx.pensNote = lg.done ? `chiudi al ${pos}° posto` : `${pos}° in classifica`;
    ctx.extra = (ctx.extra || '') + `<div class="cc-mini-table">${leagueTableHtml(lg, true)}</div>`;
    ctx.btns = (!lg.done ? `<button class="btn primary" data-a="cc-lg-next">${icon('play')} Giornata ${lg.day + 1}</button>` : `<button class="btn primary" data-a="cc-lg-next">${icon('trophy')} Classifica finale</button>`) + tail;
  } else if (r.variant === 'rigori') {
    if (!run.solo && humans.length === 1 && r.kicks) { const g = r.kicks.goals[mine], n = r.kicks.n; pushRigori(p, { what: `Rigori liberi · ${teamById(r.teams[mine]).short}`, g: Math.min(g, n), n }); }
    if (run.solo) {
      ctx.solo = true; const g = r.kicks.goals[0], d = dailySpec();
      const first = p.daily?.key !== d.key || !p.daily.done;
      pushRigori(p, { what: `Sfida del giorno · ${d.keeper}`, g, n: 5 });
      p.daily = { key: d.key, done: true, best: Math.max(p.daily?.key === d.key ? p.daily.best || 0 : 0, g) };
      if (g > (p.rigoriBest || 0)) { p.rigoriBest = g; ctx.extra = '<div class="cc-res-big">Nuovo record personale!</div>'; }
      if (first && g >= 3) ctx.extra += '<div class="cc-res-big">Sfida del giorno superata</div>';
      ctx.btns = `<button class="btn primary" data-a="cc-daily-go">${icon('replay')} Riprova</button>` + tail;
    } else { ctx.btns = again + tail; }
    p.games += 0;
  } else ctx.btns = again + tail;
  cbSave(p);
  V.result = { r, ctx };
  const ov = document.getElementById('cc-over'); if (!ov || !V.playing) return;
  ov.innerHTML = resultsHtml(r, ctx);
  try { win && hasHuman ? sfx.win() : sfx.ok(); } catch {}
  requestAnimationFrame(() => ov.querySelector('.btn.primary')?.focus({ preventScroll: true }));
}

// ───────── online: host-authoritative rooms (src/net/lobby.js)
function closeRoom() { for (const f of V.roomOff) f(); V.roomOff = []; try { V.room?.close(); } catch (e) { console.warn(e); } V.room = null; }
function onlineCfg(room) {
  const p = cbLoad(), A = teamById(p.team), B = teamById(p.opp === p.team ? TEAMS.find((t) => t.id !== p.team).id : p.opp);
  const seats = room.seats.filter((s) => s.connected).sort((a, b) => a.seat - b.seat).slice(0, 4);
  // players alternate between the two sides: 1 contro 1, 2 contro 1, 2 contro 2
  return { game: 'calcetto', order: seats.map((s) => s.seat), names: seats.map((s) => String(s.name || '').slice(0, 16)), sides: seats.map((_, i) => i % 2), teams: [A.id, B.id], skill: [diffSkill(A, p.diff), diffSkill(B, p.diff)], duration: p.time, diff: p.diff, seed: seed() };
}
function startOnline(room, cfg) {
  const me = Array.isArray(cfg?.order) ? cfg.order.indexOf(room.mySeat) : -1, n = Array.isArray(cfg?.order) ? cfg.order.length : 0;
  if (me < 0 || cfg.game !== 'calcetto' || n < 2 || n > 4 || !Array.isArray(cfg.teams)) { App.toast('Stanza non valida', 'Questa stanza non è una partita di Calcetto Baso.', 'bad'); closeRoom(); V.playing = false; App.refresh(); return; }
  stopGame();
  const A = teamById(cfg.teams[0]), B = teamById(cfg.teams[1]), dur = DURATIONS.some(([d]) => d === cfg.duration) ? cfg.duration : 180;
  const seats = cfg.order.map((seat, i) => ({ team: cfg.sides?.[i] ? 1 : 0, dev: i === me ? (isTouchDevice() ? 'touch' : 'any') : 'remote', name: String(cfg.names?.[i] || `G${i + 1}`).slice(0, 16) }));
  const sk = Array.isArray(cfg.skill) ? cfg.skill.map((x) => Math.max(0.3, Math.min(0.97, +x || 0.7))) : [0.7, 0.7];
  V.run = { page: 'online', variant: 'calcio', teams: [A.id, B.id], seats, skill: sk, duration: dur, per: 1, replay: false, seed: cfg.seed | 0, tier: gfxTier(), label: `Online · ${seats.filter((s) => !s.team).length} contro ${seats.filter((s) => s.team).length}`, net: { role: room.isHost ? 'host' : 'guest', room, me, order: cfg.order, names: cfg.names } };
  V.playing = true; V.result = null;
  try { sfx.ok?.(); } catch {}
  if (App.cur === 'calcetto') App.refresh();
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
        const ov = document.getElementById('cc-over');
        if (ov) ov.innerHTML = `<div class="cc-pause" role="dialog" aria-label="Stanza chiusa"><h2>Partita interrotta</h2><p>${esc(why === 'host-left' ? 'Chi ha creato la stanza l’ha chiusa.' : why === 'lost' ? 'Collegamento perso.' : 'La stanza è stata chiusa.')}</p><button class="btn primary" data-a="cc-net-leave">${icon('left')} Menu Calcetto</button></div>`;
      } else App.toast('Stanza chiusa', 'La stanza online non è più aperta.', 'bad');
    }));
  }
  startOnline(room, cfg);
}
async function lobby(mode, extra = {}) {
  const { openLobby } = await import('../net/lobby.js');
  const p = cbLoad(), A = teamById(p.team), B = teamById(p.opp);
  const what = `${A.name} contro ${B.name} · ${DURATIONS.find(([d]) => d === p.time)?.[1] || '3 min'}`;
  openLobby({
    game: 'calcetto', title: 'Calcetto Baso online', sub: mode === 'host' ? `${what} · da 2 a 4 giocatori: in due 1 contro 1, in quattro 2 contro 2.` : 'Amichevole da 2 a 4, ognuno sul suo dispositivo.',
    max: 4, min: 2, fast: true, meta: { what }, mode, ...extra,
    startCfg: (room) => onlineCfg(room), onStart: (room, cfg) => playOnline(room, cfg),
  });
}

const upd = (f) => { const p = cbLoad(); f(p); cbSave(p); App.refresh(); };
const actions = {
  'cc-home'() { V.page = 'home'; App.refresh(); },
  'cc-page'(el) { V.page = el.dataset.id; App.refresh(); },
  'cc-team'(el) { upd((p) => { p.team = el.dataset.id; if (p.opp === p.team) p.opp = TEAMS.find((t) => t.id !== p.team).id; }); },
  'cc-opp'(el) { upd((p) => { p.opp = el.dataset.id; if (p.team === p.opp) p.team = TEAMS.find((t) => t.id !== p.opp).id; }); },
  'cc-diff'(el) { upd((p) => { p.diff = el.dataset.id; }); },
  'cc-time'(el) { upd((p) => { p.time = +el.dataset.id; }); },
  'cc-per'(el) { upd((p) => { p.per = +el.dataset.id; }); },
  'cc-players'(el) { upd((p) => { p.players = +el.dataset.id; p.devs = p.devs || null; if (!p.devs) p.devs = null; }); },
  'cc-dev'(el) { upd((p) => { const d = devs(p), i = +el.dataset.i, k = PICK.findIndex((x) => x.id === d[i]); d[i] = PICK[(k + 1) % PICK.length].id; p.devs = d; }); },
  'cc-sidet'(el) { upd((p) => { const i = +el.dataset.i; p.seatTeam[i] = p.seatTeam[i] ? 0 : 1; }); },
  'cc-go'() { const p = cbLoad(); if (V.page === 'coppa' || V.page === 'campionato') return; p.mode = V.page; cbSave(p); playRun(buildRun(V.page, p)); },
  'cc-quick'() { const p = cbLoad(); playRun(buildRun('amichevole', { ...p, players: 1, devs: null })); },
  'cc-cup-new'() { const p = cbLoad(); p.cup = makeCup(p.team, seed() % 100000 + 1); cbSave(p); App.refresh(); },
  'cc-cup-reset'() { const p = cbLoad(); if (p.cup && p.cup.round < 3 && !p.cup.out) { App.confirm('Abbandonare la Coppa?', 'Il tabellone in corso andrà perso.', () => { const q = cbLoad(); q.cup = null; cbSave(q); App.refresh(); }); return; } upd((q) => { q.cup = null; }); },
  'cc-lgsize'(el) { upd((p) => { p.lgSize = +el.dataset.id; }); },
  'cc-lg-new'() { const p = cbLoad(); p.league = makeLeague(p.team, seed() % 100000 + 1, p.lgSize || 6); cbSave(p); App.refresh(); },
  'cc-lg-reset'() { const p = cbLoad(); if (p.league && !p.league.done) { App.confirm('Abbandonare il Campionato?', 'La classifica in corso andrà persa.', () => { const q = cbLoad(); q.league = null; cbSave(q); App.refresh(); }); return; } upd((q) => { q.league = null; }); },
  'cc-lg-go'() { const p = cbLoad(); if (!p.league || p.league.done) return; playRun(buildRun('campionato', p)); },
  'cc-lg-next'() { stopGame(); V.playing = false; V.page = 'campionato'; App.refresh(); },
  'cc-cup-go'() { const p = cbLoad(); if (!p.cup) return; V.pending = null; playRun(buildRun('coppa', p)); },
  'cc-cup-next'() { stopGame(); V.playing = false; V.page = 'coppa'; App.refresh(); },
  'cc-cup-view'() { stopGame(); V.playing = false; V.page = 'coppa'; App.refresh(); },
  'cc-pens'() {
    const p = cbLoad(), run = V.run; stopGame();
    const A = teamById(run.teams[0]);
    V.run = { ...run, variant: 'rigori', page: 'coppa', cupPens: true, cupTie: false, kicks: 3, first: 0, seed: seed(), label: `Coppa Baso · rigori`, skill: [run.skill[0], run.skill[1]] };
    V.playing = true; App.refresh();
  },
  'cc-daily-go'() {
    const p = cbLoad(), d = dailySpec(), A = teamById(d.you), B = teamById(d.them), dv = devs(p);
    playRun({ page: 'rigori', variant: 'rigori', solo: true, teams: [A.id, B.id], seats: [{ team: 0, dev: dv[0] }], skill: [0.7, d.keeperSkill], kicks: 5, first: 0, seed: d.seed, replay: false, tier: gfxTier(), label: `Sfida del giorno · portiere ${d.keeper}` });
  },
  'cc-resume'() { V.game?.togglePause(false); },
  'cc-net-host'() { lobby('host'); },
  'cc-net-join'() { lobby('choose', { canHost: false }); },
  'cc-net-again'() { if (V.room?.isHost) V.room.start(onlineCfg(V.room)); },
  'cc-net-leave'() { stopGame(); closeRoom(); V.playing = false; V.result = null; V.page = 'online'; App.refresh(); },
  'cc-skip'() { V.game?.skipReplay(); },
  'cc-restart'() { if (V.run?.net) return; const run = V.run; stopGame(); V.run = { ...run, seed: seed() }; V.playing = true; V.result = null; App.refresh(); },
  'cc-again'() { if (V.run?.net) return; const run = V.run; stopGame(); V.run = { ...run, seed: run.solo ? run.seed : seed() }; V.playing = true; V.result = null; App.refresh(); },
  'cc-quit'() { stopGame(); V.playing = false; App.refresh(); },
  'cc-back'() { stopGame(); V.playing = false; App.refresh(); },
  'cc-hall'() { stopGame(); V.playing = false; App.go('launcher'); },
};

registerScreen({
  id: 'calcetto', full: true,
  render(params) {
    if (params?.from) V.from = params.from; else if (params?.to === 'calcetto') V.from = 'launcher';
    if (params?.join) { V.join = { code: params.join, local: !!params.local }; delete params.join; delete params.local; stopGame(); closeRoom(); V.playing = false; V.page = 'online'; }
    if (params?.page && !V.playing) { V.page = MODE_ORDER.includes(params.page) ? params.page : 'home'; delete params.page; }
    if (params?.daily && !V.playing) { delete params.daily; V.page = 'rigori'; setTimeout(() => actions['cc-daily-go']()); }
    if (params?.quick && !V.playing && !V.quickDone) { V.quickDone = true; delete params.quick; setTimeout(() => actions['cc-quick']()); }
    if (V.playing) return `<div class="cc-stage dz-root" id="cc-root"><div class="cc-loading"><b>Calcetto Baso</b><span>Si entra in campo…</span></div></div><div class="cc-over" id="cc-over"></div>`;
    return menu(cbLoad());
  },
  async mount() {
    if (V.join && !V.playing) { const j = V.join; V.join = null; lobby('join', { code: j.code, local: j.local }); return; }
    if (!V.playing) { requestAnimationFrame(() => document.querySelector('.cc-hero .btn.primary, .cc-go .btn.primary, .cc-daily .btn.primary')?.focus({ preventScroll: true })); return; }
    const root = document.getElementById('cc-root'), run = V.run;
    const { CalcettoGame } = await import('../calcetto/game.js');
    if (!V.playing || !root.isConnected || V.run !== run) return;
    V.result = null;
    const s = getSettings();
    const g = V.game = new CalcettoGame(root, {
      ...run, volume: s.sound === false ? 0 : 1,
      onPause: (on) => {
        const ov = document.getElementById('cc-over'); if (!ov || V.result) return;
        if (run.net) ov.innerHTML = on ? `<div class="cc-pause" role="dialog" aria-label="Pausa"><h2>Pausa</h2><p>Online la partita non si ferma: il tuo giocatore lo guida la CPU finché non riprendi.</p><button class="btn primary" data-a="cc-resume">${icon('play')} Riprendi</button><button class="btn ghost" data-a="cc-net-leave">${icon('left')} ${run.net.role === 'host' ? 'Chiudi la stanza' : 'Esci dalla stanza'}</button></div>` : '';
        else ov.innerHTML = on ? `<div class="cc-pause" role="dialog" aria-label="Pausa"><h2>Pausa</h2><p>${esc(run.label || '')}</p><button class="btn primary" data-a="cc-resume">${icon('play')} Riprendi</button><button class="btn" data-a="cc-restart">${icon('replay')} Ricomincia</button><button class="btn ghost" data-a="cc-quit">${icon('left')} Esci</button></div>` : '';
        if (on) requestAnimationFrame(() => ov.querySelector('.btn')?.focus());
      },
      onEnd: (r) => finishMatch(r),
    });
    window.__calcetto = { game: g, get sim() { return g.sim; }, step: (n, dt = 1 / 60) => { for (let i = 0; i < n; i++) g.step(dt); }, set hold(v) { g.hold = v; }, get hold() { return g.hold; }, render: () => g.render() };
    try { await g.start(); } catch (e) { console.error(e); root.innerHTML = `<div class="cc-loading"><b>Impossibile avviare la partita</b><span>${esc(e.message || String(e))}</span><button class="btn mt16" data-a="cc-back">Indietro</button></div>`; }
  },
  unmount() { stopGame(); closeRoom(); V.playing = false; V.quickDone = false; V.result = null; },
  actions,
});
