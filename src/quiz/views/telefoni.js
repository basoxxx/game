// Quiz — Sfida e Quiz party con i telefoni. The TV (this view) hosts the room, shows each question and owns the
// timer; every phone (up to 8) is an answer pad (src/quiz/net.js). The rules and the scoring live in netgame.js.
//   Sfida       10-20 questions one after the other, a final scoreboard and podium.
//   Quiz party  quick rounds of 3 questions, each round a category, a scoreboard between rounds, the last round
//               mixes every category and counts double; final scoreboard and podium.
// "Who was first" is decided by the host's receive time of each answer (see QuizNet._msg / NetQuiz.answer).
import { qzLoad, qzSave } from '../store.js';
import { CATS, catById, loadCats, pickFrom, markSeen, dealQuestion } from '../bank.js';
import { head, fmt, esc, play, coinBurst, updateWallet, copyText } from '../ui.js';
import { QuizNet } from '../net.js';
import { NetQuiz, OPT_COLORS, OPT_SHAPES, PLAYER_COLORS, MAX_PADS } from '../netgame.js';

const T = { mode: 'party', ctx: null, root: null, net: null, game: null, tick: 0, autoAt: 0, offs: [], qr: null, busy: false, closing: 0, coins: 0 };
const setup = { questions: 10, rounds: 5, time: 15 };
const TITLE = { party: 'Quiz party', sfida: 'Sfida con i telefoni' };
const REVEAL_MS = 6500, BETWEEN_MS = 7500;
const dis = (k) => !T.net?.isUp(k);

// ───────────────────────────── the waiting room (lobby)
function renderLobby() {
  const d = qzLoad(), party = T.mode === 'party';
  const sel = d.opts.cats ? `${d.opts.cats.length} categorie` : 'tutte le categorie';
  const seg = (name, val, list) => `<div class="qz-seg">${list.map(([v, l]) => `<button class="${val === v ? 'on' : ''}" data-a="qz" data-do="${name}" data-v="${v}">${l}</button>`).join('')}</div>`;
  return `<div class="qz-page qn-lobby">
    ${head({ title: TITLE[T.mode], sub: party ? 'Fino a 8 telefoni come pulsantiera: round veloci con argomenti diversi, classifica tra un round e l’altro e il podio finale. L’ultimo round vale doppio.' : 'Fino a 8 telefoni come pulsantiera: tutti rispondono alla stessa domanda, chi risponde giusto e più in fretta fa più punti.', backDo: 'quizmenu' })}
    <section class="qz-sec"><h3>Collega i telefoni <small data-qn-count>(0/${MAX_PADS})</small></h3>
      <div class="qn-card"><div class="qn-qr" id="qn-qr" aria-label="Codice QR per entrare con il telefono"></div>
        <div class="qn-info"><div class="qn-lab">Codice della stanza</div><div class="qn-code" id="qn-code" data-code="">······</div>
          <p class="qz-note" id="qn-status">Apro la stanza…</p>
          <div class="qn-link"><input readonly id="qn-url" aria-label="Link per i telefoni" value=""><button class="btn sm" data-a="qz" data-do="nwin">Prova in una finestra</button></div>
          <p class="qz-note">Inquadra il QR con il telefono (stessa rete Wi-Fi) oppure apri il link: scegli un nome e sei dentro. Se il telefono si spegne o perde il collegamento, riapri il link: il posto e i punti restano tuoi.</p></div></div>
      <div class="qn-slots" id="qn-slots"></div></section>
    <section class="qz-sec qz-opts">
      ${party ? `<div><h3>Round</h3>${seg('nr', setup.rounds, [[3, '3'], [5, '5'], [7, '7']])}<p class="qz-note">${setup.rounds} round da 3 domande</p></div>`
      : `<div><h3>Domande</h3>${seg('nq', setup.questions, [[10, '10'], [15, '15'], [20, '20']])}</div>`}
      <div><h3>Tempo per domanda</h3>${seg('nt', setup.time, [[10, '10 s'], [15, '15 s'], [20, '20 s']])}</div>
      <div><h3>Argomenti</h3><p class="qz-note">${sel} · ${['difficoltà mista', 'facili', 'medie', 'difficili'][d.opts.diff]} (si cambiano nel menu del quiz)</p></div></section>
    <p class="qz-note">Punti: giusta 100, più fino a 100 di bonus velocità, più 50 a chi risponde giusto per primo (conta l’arrivo della risposta alla TV). Sbagliare non toglie punti.${party ? ' L’ultimo round vale il doppio.' : ''}</p>
    <div class="qz-go"><button class="btn primary big" id="qn-start" data-a="qz" data-do="nstart">Si comincia!</button></div>
  </div>`;
}
function fillLobby() {
  const root = T.root, N = T.net; if (!root || !N) return;
  const code = root.querySelector('#qn-code'); if (code) { code.dataset.code = N.code; code.textContent = `${N.code.slice(0, 3)} ${N.code.slice(3)}`; }
  const url = root.querySelector('#qn-url'); if (url) url.value = N.url;
  updateSlots(); qr();
}
function updateSlots() {
  const root = T.root, N = T.net; if (!root || !N) return;
  const st = N.status || {}, dot = st.state === 'ready' ? 'ok' : st.state === 'error' ? 'bad' : 'wait';
  const txt = st.state === 'ready' ? 'Stanza aperta: inquadra il QR con il telefono.' : st.state === 'error' ? 'Server di abbinamento non raggiungibile (riprovo): funziona comunque in un’altra finestra di questo browser.' : 'Apro la stanza…';
  const s = root.querySelector('#qn-status'); if (s) s.innerHTML = `<span class="qn-dot ${dot}"></span>${esc(txt)}`;
  const el = root.querySelector('#qn-slots');
  if (el) el.innerHTML = Array.from({ length: MAX_PADS }, (_, k) => { const p = N.pads[k]; return `<div class="qn-slot ${p ? (p.connected ? 'on' : 'off') : 'empty'}" style="--c:${PLAYER_COLORS[k]}"><b>P${k + 1}</b><span>${p ? esc(p.name) : 'libero'}</span><small>${!p ? 'in attesa…' : p.connected ? 'collegato' : 'scollegato'}</small></div>`; }).join('');
  const c = root.querySelector('[data-qn-count]'); if (c) c.textContent = `(${N.connected()}/${MAX_PADS})`;
}
function qr() {
  const N = T.net, el = document.getElementById('qn-qr'); if (!N || !el) return;
  if (T.qr?.url === N.url) { el.innerHTML = T.qr.svg; return; }
  import('qrcode').then((m) => (m.default || m).toString(N.url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#0b0d12', light: '#ffffff' } }))
    .then((svg) => { T.qr = { url: N.url, svg }; const e = document.getElementById('qn-qr'); if (e) e.innerHTML = svg; })
    .catch((e) => console.warn('qr', e));
}
function wireNet() {
  const N = T.net;
  if (N._wired) return;
  N._wired = true;
  N.on('pads', () => { if (!T.game) updateSlots(); else board(); });
  N.on('join', (k) => { const G = T.game; if (G) { G.addPlayer(k, N.nameOf(k)); board(); N.sync(); play('select'); } });
  N.on('back', () => { if (T.game) { board(); } });
  N.on('left', () => { if (T.game?.ph === 'ask' && T.game.allIn((k) => N.isUp(k))) closeSoon(); });
  N.on('replaced', (k) => { /* a phone that left the waiting room made room for a new one */ });
  N.on('ans', (k, d, t) => onAnswer(k, d, t));
}

// ───────────────────────────── the game (host side)
const G = () => T.game;
function playShell() {
  return `<div class="qz-play qz-nq">
    <div class="qz-bar"><button class="btn icon-btn qz-exit" data-a="qz" data-do="nexit" aria-label="Esci (Esc)">✕</button><div class="qz-bar-t">${TITLE[T.mode]}</div><div class="qz-bar-r"><span class="qz-num" data-qn-num></span></div></div>
    <div class="qn-board" data-qn-board></div>
    <div class="qz-stage qn-stage" aria-live="polite"></div></div>`;
}
const stage = () => T.root?.querySelector('.qn-stage');
function board() {
  const g = G(), el = T.root?.querySelector('[data-qn-board]'); if (!g || !el) return;
  const asking = g.ph === 'ask';
  el.innerHTML = g.list.map((p) => `<div class="qn-p ${dis(p.k) ? 'off' : ''} ${asking && p.ans ? 'got' : ''}" data-k="${p.k}" style="--c:${PLAYER_COLORS[p.k]}"><b>${esc(p.name)}</b><span class="qn-pts">${fmt(p.score)}</span><i class="qn-tick" aria-hidden="true">✓</i></div>`).join('');
  const got = T.root.querySelector('[data-qn-got]'); if (got) { const up = g.list.filter((p) => !dis(p.k)).length; got.textContent = `${g.list.filter((p) => p.ans && !dis(p.k)).length} su ${up} hanno risposto`; }
}

async function start() {
  if (T.busy) return;
  const N = T.net, d = qzLoad();
  if (!N || N.connected() < 1) { T.ctx.App.toast('Nessun telefono collegato', 'Collega almeno un telefono con il QR o con il codice.', 'bad'); return; }
  T.busy = true;
  try {
    const cats = d.opts.cats || CATS.map((c) => c.id);
    stopTick();
    T.root.innerHTML = playShell();
    stage().innerHTML = '<div class="qz-ready"><b>Carico le domande…</b></div>';
    document.activeElement?.blur?.();
    const bank = await loadCats(cats);
    if (!T.root?.isConnected || !T.net) return;
    const cfg = { mode: T.mode, questions: setup.questions, rounds: setup.rounds, perRound: 3, time: setup.time, cats, diff: d.opts.diff };
    const g = T.game = new NetQuiz({ cfg, bank, pick: pickFrom, deal: dealQuestion });
    for (const p of N.pads) if (p) g.addPlayer(p.k, p.name);
    N.locked = true; N.session = { padUi };
    g.start(); T.roundStart = new Map(); startRound();
    stage().innerHTML = `<div class="qz-ready"><b>Pronti?</b><span>${g.list.map((p) => `<i style="color:${PLAYER_COLORS[p.k]}">${esc(p.name)}</i>`).join(' · ')}</span></div>`;
    N.sync(); board();
    await new Promise((r) => setTimeout(r, 1400));
    if (!T.root?.isConnected || T.game !== g) return;
    drawAsk(); N.sync(); runTick();
  } finally { T.busy = false; }
}
function startRound() { const g = G(); for (const p of g.list) T.roundStart.set(p.k, p.score); }
function onAnswer(k, d, t) {
  const g = G(); if (!g || g.ph !== 'ask') return;
  const a = g.answer(k, +d?.i, t, +d?.s);
  if (!a) return;
  T.net.sync(k); board(); play('select');
  if (g.allIn((x) => T.net.isUp(x))) closeSoon();
}
function closeSoon() { clearTimeout(T.closing); T.closing = setTimeout(() => { if (G()?.ph === 'ask') revealNow(); }, 700); }

function drawAsk() {
  const g = G(), q = g.q, c = catById(q.cat), r = g.roundInfo, st = stage(); if (!st) return;
  st.className = 'qz-stage qn-stage';
  st.innerHTML = `<div class="qz-qhead"><span class="qz-catpill" style="--c:${c.color}">${c.icon} ${c.name}</span><span class="qn-round">${esc(r.label)}${r.mult > 1 ? ' · ×2' : ''}</span><span class="qz-num">${g.n + 1}/${g.total}</span></div>
    <div class="qz-timer" role="timer"><i style="transform:scaleX(1)"></i><b>${Math.ceil(g.totalMs / 1000)}</b></div>
    <h2 class="qz-q">${esc(q.q)}</h2>
    <div class="qn-ans">${q.a.map((a, i) => `<div class="qn-opt" data-i="${i}" style="--oc:${OPT_COLORS[i]}"><i class="qn-sh">${OPT_SHAPES[i]}</i><b>${'ABCD'[i]}</b><span>${esc(a)}</span><em data-cnt></em></div>`).join('')}</div>
    <div class="qn-foot"><span data-qn-got class="qz-note"></span><button class="btn sm" data-a="qz" data-do="nskip">Chiudi ora</button></div>
    <div class="qz-explain" hidden></div>`;
  T.root.querySelector('[data-qn-num]').textContent = `${g.n + 1}/${g.total}`;
  board(); play('go');
}
function revealNow() {
  const g = G(); if (!g || g.ph !== 'ask') return;
  clearTimeout(T.closing);
  const res = g.reveal(); markSeen(g.q);
  const st = stage(), q = g.q;
  if (st) {
    st.querySelector('.qz-timer')?.classList.add('stop');
    st.querySelectorAll('.qn-opt').forEach((b, i) => { b.classList.toggle('right', i === q.c); b.classList.toggle('wrongs', i !== q.c); b.querySelector('[data-cnt]').textContent = res.counts[i] ? `${res.counts[i]}` : ''; });
    const ok = g.list.filter((p) => p.last?.ok), fast = res.firstK != null ? g.players.get(res.firstK) : null;
    const ex = st.querySelector('.qz-explain'); ex.hidden = false;
    ex.innerHTML = `<div class="qz-verdict">${ok.length ? `${ok.length} ${ok.length === 1 ? 'ha risposto giusto' : 'hanno risposto giusto'}` : 'Nessuno ha indovinato'}${fast ? ` · il più veloce è <b style="color:${PLAYER_COLORS[fast.k]}">${esc(fast.name)}</b> (${(fast.last.ms / 1000).toFixed(1).replace('.', ',')} s)` : ''}</div>
      <div class="qz-right">Risposta: <b>${esc(q.a[q.c])}</b></div><p>${esc(q.e)}</p>
      <div class="qn-gains">${g.list.map((p) => `<span class="qn-gain ${p.last?.ok ? 'ok' : p.last?.i < 0 ? 'none' : 'bad'}" style="--c:${PLAYER_COLORS[p.k]}">${esc(p.name)} <b>${p.last?.ok ? `+${p.last.pts}` : p.last?.i < 0 ? '–' : '0'}</b></span>`).join('')}</div>
      <div class="qn-foot"><small class="qz-note">Si va avanti da solo · Invio o Avanti per proseguire</small><button class="btn primary sm" data-a="qz" data-do="nnext">Avanti</button></div>`;
  }
  // verdict on every phone
  for (const p of g.list) { const k = p.k; if (!T.net.isUp(k)) continue; T.net.vib(k, p.last?.ok ? (p.k === res.firstK ? [40, 40, 40, 40, 80] : [60]) : p.last?.i < 0 ? [30] : [220]); }
  T.net.sync(); board(); play(g.list.some((p) => p.last?.ok) ? 'ok' : 'bad');
  T.autoAt = performance.now() + REVEAL_MS; T.minAt = performance.now() + 900;
}
function advance(force) {
  const g = G(); if (!g || (g.ph !== 'reveal' && g.ph !== 'between')) return;
  if (!force && performance.now() < (T.minAt || 0)) return;
  const was = g.ph, r = g.advance();
  if (r === 'end') { finish(); return; }
  if (r === 'between') { drawBetween(); T.net.sync(); T.autoAt = performance.now() + BETWEEN_MS; T.minAt = performance.now() + 1200; return; }
  if (was === 'between') startRound();
  drawAsk(); T.net.sync();
}
function standings(g, delta) {
  const rm = g.rankMap();
  return g.ranking().map((p) => `<div class="qn-row" style="--c:${PLAYER_COLORS[p.k]}"><span class="qn-rk">${rm.get(p.k)}°</span><b>${esc(p.name)}</b><em>${fmt(p.score)}</em>${delta ? `<small>+${fmt(p.score - (T.roundStart.get(p.k) || 0))}</small>` : ''}</div>`).join('');
}
function drawBetween() {
  const g = G(), st = stage(), next = g.rounds[g.round + 1]; if (!st) return;
  const nc = next?.cat ? catById(next.cat) : null;
  st.innerHTML = `<div class="qz-end qn-between"><div class="qz-end-h"><small>${esc(g.roundInfo.label)} completato</small><h2>Classifica</h2></div>
    <div class="qn-rows">${standings(g, true)}</div>
    <div class="qn-next"><span>Prossimo:</span> <b>${esc(next?.label || '')}</b> ${nc ? `<span class="qz-catpill" style="--c:${nc.color}">${nc.icon} ${nc.name}</span>` : '<span class="qz-catpill" style="--c:#ffc845">🎲 Tutte le categorie</span>'}</div>
    <div class="qn-foot"><small class="qz-note">Si riparte da solo</small><button class="btn primary sm" data-a="qz" data-do="nnext">Avanti</button></div></div>`;
  play('win'); board();
}
function finish() {
  const g = G(); if (!g) return;
  g.ph = 'end'; stopTick();
  const rank = g.ranking(), rm = g.rankMap(), d = qzLoad();
  const right = g.list.reduce((n, p) => n + p.right, 0), coins = Math.min(80, 5 + right); T.coins = coins;
  d.quiz.sfide++; d.coins += coins; qzSave(d);
  T.net.sync(); for (const p of g.list) if (T.net.isUp(p.k)) T.net.vib(p.k, rm.get(p.k) === 1 ? [80, 60, 80, 60, 200] : [120]);
  const st = stage(); if (!st) return;
  const top = rank.slice(0, 3), rest = rank.slice(3), tie = rank.length > 1 && rank[0].score === rank[1].score;
  st.innerHTML = `<div class="qz-end"><div class="qz-end-h"><small>${TITLE[T.mode]} · ${g.total} domande</small><h2>${tie ? 'Pareggio in vetta!' : `Vince ${esc(rank[0].name)}!`}</h2></div>
    <div class="qz-podium qn-podium">${top.map((p, k) => `<div class="qz-pod p${k + 1}" style="--c:${PLAYER_COLORS[p.k]}"><span class="qz-pod-n">${rm.get(p.k)}°</span><b>${esc(p.name)}</b><em>${fmt(p.score)}</em><small>${p.right} giuste${p.firsts ? ` · ${p.firsts} volte primo` : ''}</small></div>`).join('')}</div>
    ${rest.length ? `<div class="qn-rows rest">${rest.map((p) => `<div class="qn-row" style="--c:${PLAYER_COLORS[p.k]}"><span class="qn-rk">${rm.get(p.k)}°</span><b>${esc(p.name)}</b><em>${fmt(p.score)}</em><small>${p.right} giuste</small></div>`).join('')}</div>` : ''}
    <div class="qz-end-row"><span class="qz-gain"><span class="qz-coin"></span> +${coins} monete</span></div>
    <div class="qz-end-btns"><button class="btn primary" data-a="qz" data-do="nagain">Rivincita</button><button class="btn" data-a="qz" data-do="nsetup">Cambia opzioni</button><button class="btn" data-a="qz" data-do="nmenu">Menu del quiz</button></div></div>`;
  T.root.querySelector('[data-qn-num]').textContent = '';
  play('win'); coinBurst(T.root, coins); updateWallet(T.root); board();
  requestAnimationFrame(() => st.querySelector('.btn.primary')?.focus({ preventScroll: true }));
}

// what a phone should show right now
function padUi(k) {
  const g = G(), pad = T.net?.pads[k]; if (!g || !pad) return null;
  const p = g.players.get(k) || g.addPlayer(k, pad.name);
  const base = { k, tag: `P${k + 1}`, name: pad.name, color: PLAYER_COLORS[k], score: p.score, rank: p.rank || 0, of: g.players.size };
  if (g.ph === 'ask') {
    const q = g.q, left = Math.max(0, g.totalMs - (performance.now() - g.t0)), r = g.roundInfo;
    return { ...base, ph: 'ask', q: { seq: g.seq, n: g.n + 1, total: g.total, label: r.label, mult: r.mult, cat: catById(q.cat).name, opts: q.a, ms: g.totalMs, left: Math.round(left), mine: p.ans ? p.ans.i : -1 } };
  }
  if (g.ph === 'reveal') {
    const l = p.last || { i: -1, ok: false, pts: 0, speed: 0, first: false };
    return { ...base, ph: 'res', r: { ok: l.ok, none: l.i < 0, pts: l.pts, speed: l.speed, first: l.first, mine: l.i, correct: g.q.c, correctText: g.q.a[g.q.c] } };
  }
  if (g.ph === 'between') return { ...base, ph: 'between', title: `${g.roundInfo.label}: classifica`, hint: 'Guarda la classifica sulla TV.' };
  if (g.ph === 'end') return { ...base, ph: 'end', title: p.rank === 1 ? 'Hai vinto!' : 'Partita finita', hint: `${p.right} risposte giuste su ${g.total}` };
  return { ...base, ph: 'lobby', title: 'Sei collegato!', hint: 'Si comincia tra un momento…' };
}

function runTick() {
  stopTick();
  T.tick = setInterval(() => {
    const g = G(); if (!g || !T.root?.isConnected) { stopTick(); return; }
    const now = performance.now();
    if (g.ph === 'ask') {
      const l = Math.max(0, g.totalMs - (now - g.t0)) / 1000, bar = T.root.querySelector('.qz-timer i'), n = T.root.querySelector('.qz-timer b');
      if (bar) { bar.style.transform = `scaleX(${l / (g.totalMs / 1000)})`; bar.parentElement.classList.toggle('low', l < 4); }
      if (n) n.textContent = Math.ceil(l);
      if (l <= 0) revealNow();
    } else if ((g.ph === 'reveal' || g.ph === 'between') && now > T.autoAt) advance(true);
  }, 100);
}
function stopTick() { clearInterval(T.tick); T.tick = 0; clearTimeout(T.closing); }

function toLobby() {
  stopTick(); T.game = null; if (T.net) { T.net.locked = false; T.net.session = null; T.net.sync(); }
  T.root.innerHTML = renderLobby(); fillLobby(); requestAnimationFrame(() => T.root.querySelector('.qz-go .btn')?.focus({ preventScroll: true }));
}

export default {
  render(params) { T.mode = params?.mode === 'sfida' ? 'sfida' : 'party'; T.game = null; return renderLobby(); },
  mount(root, params, ctx) {
    T.root = root; T.ctx = ctx;
    T.net = QuizNet.ensure(); T.net.locked = false; T.net.session = null; wireNet();
    fillLobby();
    requestAnimationFrame(() => root.querySelector('.qz-go .btn')?.focus({ preventScroll: true }));
  },
  unmount() { stopTick(); T.game = null; T.root = null; QuizNet.close(); T.net = null; },
  onKey(e, ctx) {
    if (!T.game) return;
    if (!e.isTrusted) { e.preventDefault(); return; }
    if (e.key === 'Escape') { e.preventDefault(); this.act('nexit', null, ctx); return; }
    if ((e.key === 'Enter' || e.key === ' ') && !e.target?.closest?.('button')) { e.preventDefault(); const g = G(); if (g.ph === 'ask') revealNow(); else advance(); }
  },
  act(n, el, ctx) {
    const d = qzLoad();
    if (n === 'nq' || n === 'nr' || n === 'nt') {
      const v = +el.dataset.v; if (n === 'nq') setup.questions = v; else if (n === 'nr') setup.rounds = v; else setup.time = v;
      T.root.innerHTML = renderLobby(); fillLobby();
      requestAnimationFrame(() => T.root?.querySelector(`[data-do="${n}"][data-v="${v}"]`)?.focus({ preventScroll: true }));
      return;
    }
    if (n === 'nwin') { const N = T.net; if (!N) return; const u = new URL(N.url); u.searchParams.set('local', '1'); const w = window.open(u.href, '_blank'); if (!w) ctx.App.toast('Finestra bloccata', 'Il browser ha bloccato la nuova finestra: consenti i popup e riprova.', 'bad'); return; }
    if (n === 'nstart' || n === 'nagain') { if (n === 'nagain') { T.game = null; } start(); return; }
    if (n === 'nskip') { revealNow(); return; }
    if (n === 'nnext') { const g = G(); if (g?.ph === 'ask') revealNow(); else advance(); return; }
    if (n === 'nsetup') { toLobby(); return; }
    if (n === 'nmenu') { ctx.back('quizmenu'); return; }
    if (n === 'exit' || n === 'nexit') {
      const g = G();
      if (!g || g.ph === 'end') { ctx.back('quizmenu'); return; }
      ctx.App.confirm('Interrompere la partita?', 'I punteggi di questa partita andranno persi.', () => { ctx.back('quizmenu'); }, 'Esci', true);
    }
  },
  get state() {
    const g = T.game, N = T.net;
    return { ph: g ? g.ph : 'lobby', code: N?.code, connected: N?.connected() || 0, n: g?.n, total: g?.total, c: g?.q?.c, seq: g?.seq, round: g ? g.round + 1 : 0, mode: T.mode,
      scores: g ? Object.fromEntries(g.list.map((p) => [p.name, p.score])) : {}, answered: g ? g.answered() : 0, firstK: g?.firstK ?? null,
      players: g ? g.list.map((p) => ({ k: p.k, name: p.name, score: p.score, right: p.right, firsts: p.firsts, rank: p.rank })) : [] };
  },
  test: { reveal: () => revealNow(), advance: () => advance(true), net: () => T.net },
};
