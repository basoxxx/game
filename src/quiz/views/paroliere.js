// Paroliere — a 4x4 grid of letters and three minutes: chain adjacent letters (drag a finger or the mouse
// across them, or tap them one by one) to spell Italian words of 3-7 letters. The grid is seeded, so the
// daily one is the same for everybody. It uses the Anagrammi dictionary; at the end the words you missed
// are listed. Pure grid logic lives in src/quiz/paroliere.js.
import { qzLoad, qzSave } from '../store.js';
import { loadAnagram } from '../words.js';
import { dateKey, dayNumber, fold } from '../daily.js';
import { N, CELLS, adjacent, buildPrefixes, makeGrid, findPath, wordPts, PTS } from '../paroliere.js';
import { bar, fmt, play, coinBurst, updateWallet, countdown, vibrate } from '../ui.js';

const TIME = 180;
let A = null, PRE = null, G = null, root = null, raf = 0;

function newRound(daily) {
  const seed = daily ? `d${dayNumber()}` : `f${Math.floor(Math.random() * 1e9)}`;
  const g = makeGrid(seed, A.set, PRE);
  G = { daily, seed, grid: g.grid, sol: g.solution, found: [], bonus: [], pick: [], score: 0, t0: 0, ph: 'ready', paused: 0, pauseAt: 0, drag: false, moved: false, tapLast: false };
}
const left = () => Math.max(0, TIME - (performance.now() - G.t0 - G.paused) / 1000);
const cur = () => G.pick.map((i) => G.grid[i]).join('');
const fmtClock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

function boardHtml() {
  return `<div class="qz-pl-board" role="group" aria-label="Griglia di lettere">
    <svg class="qz-pl-path" viewBox="0 0 ${N} ${N}" aria-hidden="true"><polyline points="" /></svg>
    ${G.grid.map((ch, i) => `<button type="button" class="qz-pl-c" data-i="${i}" aria-label="Lettera ${ch.toUpperCase()}, riga ${Math.floor(i / N) + 1}, colonna ${(i % N) + 1}" disabled>${ch.toUpperCase()}</button>`).join('')}
  </div>`;
}
function draw() {
  const el = root.querySelector('.qz-pl'); if (!el || !G) return;
  const word = cur();
  el.querySelectorAll('.qz-pl-c').forEach((b, i) => {
    const k = G.pick.indexOf(i);
    b.disabled = G.ph !== 'play'; b.classList.toggle('on', k >= 0); b.classList.toggle('last', k >= 0 && k === G.pick.length - 1);
    b.dataset.k = k >= 0 ? k + 1 : '';
  });
  const pts = G.pick.map((i) => `${(i % N) + 0.5},${Math.floor(i / N) + 0.5}`).join(' ');
  el.querySelector('.qz-pl-path polyline').setAttribute('points', G.pick.length > 1 ? pts : '');
  el.querySelector('.qz-pl-cur').innerHTML = word ? [...word].map((c) => `<span>${c.toUpperCase()}</span>`).join('') : '<em>Trascina sulle lettere vicine, o toccale una per una</em>';
  el.querySelector('.qz-pl-found').innerHTML = G.found.concat(G.bonus).reverse().map((w) => `<span class="l${Math.min(7, w.length)}">${w.toUpperCase()}</span>`).join('') || '<em>Nessuna parola ancora</em>';
  root.querySelector('.qz-bar-r').innerHTML = `<span class="qz-num">${G.found.length}/${G.sol.size}</span><span class="qz-score"><b>${fmt(G.score)}</b> punti</span>`;
}
function flash(kind, text) {
  const c = root.querySelector('.qz-pl-cur'); if (!c) return;
  c.classList.remove('good', 'bad', 'same'); void c.offsetWidth; if (kind) c.classList.add(kind);
  const m = root.querySelector('.qz-an-msg'); if (m && text) { m.textContent = text; m.classList.add('on'); clearTimeout(flash.t); flash.t = setTimeout(() => m.classList.remove('on'), 1300); }
}
function submit() {
  if (!G || G.ph !== 'play') return;
  const w = cur();
  if (!w) return;
  if (w.length < 3) { flash('bad', 'Almeno tre lettere'); play('bad'); G.pick = []; draw(); return; }
  if (G.found.includes(w) || G.bonus.includes(w)) { flash('same', 'Già trovata'); play('tick'); G.pick = []; draw(); return; }
  const extra = !G.sol.has(w); // a real word outside the list: it counts too
  if (extra && !A.more.has(w)) { flash('bad', 'Non è nel dizionario'); play('bad'); vibrate(40); G.pick = []; draw(); return; }
  const pts = wordPts(w);
  (extra ? G.bonus : G.found).push(w); G.score += pts; G.pick = [];
  play(w.length >= 6 ? 'win' : 'ok');
  draw(); flash('good', extra ? `Parola extra! +${pts}` : `+${pts}`);
  if (G.found.length === G.sol.size) end();
}
function clear() { if (G?.ph === 'play') { G.pick = []; draw(); } }
function back() { if (G?.ph === 'play' && G.pick.length) { G.pick.pop(); draw(); } }
function typeCh(ch) {
  if (!G || G.ph !== 'play') return;
  ch = fold(ch); if (!/^[a-z]$/.test(ch)) return;
  const p = findPath(G.grid, cur() + ch);
  if (p) { G.pick = p; play('tick'); draw(); } else flash('bad');
}
// ---------------------------------------------------------------- pointer input
function cellAt(e, strict) {
  const b = root.querySelector('.qz-pl-board'); if (!b) return -1;
  const r = b.getBoundingClientRect(), cw = r.width / N, ch = r.height / N;
  const x = (e.clientX - r.left) / cw, y = (e.clientY - r.top) / ch;
  if (x < 0 || y < 0 || x >= N || y >= N) return -1;
  const c = Math.floor(x), rr = Math.floor(y);
  // while dragging, only the middle of a cell counts: cutting a corner must not pick the diagonal cell
  if (strict && Math.hypot(x - c - 0.5, y - rr - 0.5) > 0.46) return -1;
  return rr * N + c;
}
function down(e) {
  if (!G || G.ph !== 'play' || e.button > 0) return;
  const i = cellAt(e, false); if (i < 0) return;
  e.preventDefault();
  const p = G.pick, last = p[p.length - 1];
  G.drag = true; G.moved = false; G.tapLast = false;
  try { e.currentTarget.setPointerCapture(e.pointerId); } catch {}
  if (!p.length) p.push(i);
  else if (i === last) G.tapLast = true;
  else if (p.includes(i)) p.length = p.indexOf(i) + 1;
  else if (adjacent(last, i)) p.push(i);
  else G.pick = [i];
  play('tick'); draw();
}
function move(e) {
  if (!G || !G.drag || G.ph !== 'play') return;
  const i = cellAt(e, true); if (i < 0) return;
  const p = G.pick, last = p[p.length - 1];
  if (i === last) return;
  if (p.length >= 2 && i === p[p.length - 2]) { p.pop(); G.moved = true; play('tick'); draw(); return; }
  if (!p.includes(i) && adjacent(last, i)) { p.push(i); G.moved = true; play('tick'); draw(); }
}
function up() {
  if (!G || !G.drag) return;
  G.drag = false;
  if (G.ph === 'play' && (G.moved || G.tapLast)) submit();
}
// ---------------------------------------------------------------- clock and end
function loop() {
  cancelAnimationFrame(raf);
  const tick = () => {
    if (!G || G.ph !== 'play' || !root?.isConnected) return;
    if (document.querySelector('.modal-wrap')) { if (!G.pauseAt) G.pauseAt = performance.now(); raf = requestAnimationFrame(tick); return; }
    if (G.pauseAt) { G.paused += performance.now() - G.pauseAt; G.pauseAt = 0; }
    const l = left(), t = root.querySelector('.qz-timer');
    if (t) { t.querySelector('i').style.transform = `scaleX(${Math.min(1, l / TIME)})`; t.classList.toggle('low', l < 20); const b = t.querySelector('b'); const s = fmtClock(Math.ceil(l)); if (b.textContent !== s) { b.textContent = s; if (l < 6 && l > 0) play('tick'); } }
    if (l <= 0) { end(); return; }
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
}
function end() {
  if (!G || G.ph === 'end') return;
  G.ph = 'end'; G.drag = false; cancelAnimationFrame(raf);
  const d = qzLoad(), a = d.par, rec = G.score > a.best && a.best > 0;
  a.played++; a.words += G.found.length + G.bonus.length; a.best = Math.max(a.best, G.score);
  a.longest = Math.max(a.longest, ...G.found.concat(G.bonus).map((w) => w.length), 0);
  const coins = Math.floor(G.score / 25) + (G.daily ? 5 : 0);
  d.coins += coins;
  if (G.daily) a.day = { key: dateKey(), score: G.score, found: G.found.length, total: G.sol.size };
  qzSave(d); play('notify');
  const all = [...G.sol.keys()].sort((x, y) => y.length - x.length || x.localeCompare(y));
  const missed = all.filter((w) => !G.found.includes(w)), maxPts = all.reduce((s, w) => s + wordPts(w), 0);
  const el = root.querySelector('.qz-an-play');
  el.innerHTML = `<div class="qz-end"><div class="qz-end-h"><small>Paroliere${G.daily ? ` · griglia del giorno n° ${dayNumber()}` : ''}</small><h2>${G.found.length >= G.sol.size * 0.4 ? 'Maestro delle parole!' : G.found.length >= 12 ? 'Bel colpo d’occhio!' : 'Tempo scaduto!'}</h2>
    <div class="qz-end-score"><b>${fmt(G.score)}</b><span>punti su ${fmt(maxPts)} possibili</span></div>
    <div class="qz-end-row"><span>📝 ${G.found.length}/${G.sol.size} parole${G.bonus.length ? ` + ${G.bonus.length} extra` : ''}</span><span>La più lunga: <b>${(all[0] || '—').toUpperCase()}</b></span>${rec ? '<span><b>Nuovo record!</b></span>' : ''}<span class="qz-gain"><span class="qz-coin"></span> +${coins}</span></div></div>
    <div class="qz-end-btns"><button class="btn primary" data-a="qz" data-do="again">Nuova griglia</button>${G.daily ? '' : '<button class="btn" data-a="qz" data-do="daily">Griglia del giorno</button>'}<button class="btn" data-a="qz" data-do="exit">Menu</button></div>
    <div class="qz-pl-endboard">${G.grid.map((c) => `<i>${c.toUpperCase()}</i>`).join('')}</div>
    <h3>Trovate</h3><div class="qz-an-found">${G.found.concat(G.bonus).map((w) => `<span class="l${Math.min(7, w.length)}">${w.toUpperCase()}</span>`).join('') || '<em>Nessuna</em>'}</div>
    <h3>Ti sono sfuggite <small>(${missed.length})</small></h3><div class="qz-an-found miss">${missed.slice(0, 120).map((w) => `<span class="l${Math.min(7, w.length)}">${w.toUpperCase()}</span>`).join('')}${missed.length > 120 ? `<em>…e altre ${missed.length - 120}</em>` : ''}</div></div>`;
  coinBurst(root, coins); updateWallet(root);
  requestAnimationFrame(() => el.querySelector('.btn.primary')?.focus({ preventScroll: true }));
}
function playHtml() {
  return `<div class="qz-pl"><div class="qz-timer"><i></i><b>${fmtClock(TIME)}</b></div>
    <div class="qz-an-msg" role="status" aria-live="polite"></div>
    <div class="qz-pl-main"><div class="qz-pl-left">${boardHtml()}</div>
      <div class="qz-pl-right"><div class="qz-an-cur qz-pl-cur"></div>
        <div class="qz-an-btns"><button class="btn sm" data-a="qz" data-do="back">⌫ Indietro</button><button class="btn sm" data-a="qz" data-do="clear">Svuota</button><button class="btn sm primary" data-a="qz" data-do="send">Invia <kbd>Invio</kbd></button></div>
        <div class="qz-an-found qz-pl-found"></div></div></div></div>`;
}
async function begin(daily) {
  newRound(daily);
  const el = root.querySelector('.qz-an-play');
  const dd = qzLoad().par.day;
  if (daily && dd?.key === dateKey()) {
    el.innerHTML = `<div class="qz-ready"><b>Griglia del giorno già giocata</b><span>${fmt(dd.score)} punti · ${dd.found}/${dd.total} parole. Torna domani!</span><button class="btn primary" data-a="qz" data-do="again">Gioca una griglia nuova</button></div>`;
    G = null; return;
  }
  el.innerHTML = playHtml();
  const b = el.querySelector('.qz-pl-board');
  b.addEventListener('pointerdown', down); b.addEventListener('pointermove', move); b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up);
  b.addEventListener('click', (e) => { const c = e.target.closest('.qz-pl-c'); if (c && e.detail === 0 && G?.ph === 'play') { const i = +c.dataset.i, p = G.pick; if (p.includes(i)) { if (i === p[p.length - 1]) submit(); else { p.length = p.indexOf(i) + 1; draw(); } } else if (!p.length || adjacent(p[p.length - 1], i)) { p.push(i); draw(); } else { G.pick = [i]; draw(); } } });
  draw();
  await countdown(root);
  if (!G || !root?.isConnected) return;
  G.ph = 'play'; G.t0 = performance.now(); draw(); loop();
  requestAnimationFrame(() => root.querySelector('.qz-pl-c')?.focus({ preventScroll: true }));
}

export default {
  render(params) {
    return `<div class="qz-play qz-an qz-paroliere" data-daily="${params.daily ? 1 : 0}">${bar(params.daily ? `Paroliere · griglia del giorno n° ${dayNumber()}` : 'Paroliere')}
      <div class="qz-an-play"><div class="qz-ready"><b>Carico il dizionario…</b></div></div></div>`;
  },
  async mount(r, params) {
    root = r;
    A = await loadAnagram();
    if (!root?.isConnected) return;
    PRE = PRE || buildPrefixes(A.words);
    const el = root.querySelector('.qz-an-play');
    if (!params.go) {
      const a = qzLoad().par, dd = a.day?.key === dateKey();
      el.innerHTML = `<div class="qz-an-intro"><h2>Sedici lettere, tre minuti</h2><p>Unisci lettere vicine (anche in diagonale, ognuna una volta sola) per formare parole italiane di 3-7 lettere. <b>Trascina</b> il dito o il mouse sulle lettere e rilascia per inviare, oppure <b>toccale una per una</b> e premi Invia. A fine partita vedi tutte le parole che c’erano.</p>
        <div class="qz-an-pts">${Object.entries(PTS).map(([n, p]) => `<span><b>${n}</b> lettere · ${p}</span>`).join('')}</div>
        <div class="qz-end-btns"><button class="btn primary big" data-a="qz" data-do="start">Gioca</button><button class="btn big" data-a="qz" data-do="daily" ${dd ? 'disabled' : ''}>${dd ? `Griglia del giorno: ${fmt(a.day.score)} punti` : 'Griglia del giorno'}</button></div>
        <p class="qz-note">Record ${fmt(a.best)} punti · ${fmt(a.words)} parole trovate in ${a.played} partite. Tastiera: scrivi la parola, <kbd>Invio</kbd> invia, <kbd>⌫</kbd> cancella.</p></div>`;
      requestAnimationFrame(() => el.querySelector('.btn.primary')?.focus({ preventScroll: true }));
      return;
    }
    begin(!!params.daily);
  },
  unmount() { cancelAnimationFrame(raf); G = null; },
  onKey(e, ctx) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Escape') { e.preventDefault(); this.act('exit', null, ctx); return; }
    if (!G || G.ph !== 'play') return;
    if (e.key === 'Enter') { e.preventDefault(); submit(); return; }
    if (e.key === 'Backspace') { e.preventDefault(); back(); return; }
    if (e.key === 'Delete') { e.preventDefault(); clear(); return; }
    if (e.key.length === 1 && /\p{L}/u.test(e.key)) { e.preventDefault(); typeCh(e.key); }
  },
  act(n, el, ctx) {
    if (n === 'exit') {
      if (G?.ph === 'play') { ctx.App.confirm('Interrompere la partita?', 'Le parole trovate finora non verranno contate.', () => { cancelAnimationFrame(raf); G = null; ctx.back(); }, 'Esci', true); return; }
      G = null; ctx.back(); return;
    }
    if (n === 'start' || n === 'again') { ctx.go('paroliere', { go: 1 }, { replace: true }); return; }
    if (n === 'daily') { ctx.go('paroliere', { go: 1, daily: 1 }, { replace: true }); return; }
    if (n === 'back') back();
    else if (n === 'clear') clear();
    else if (n === 'send') submit();
  },
  get state() { return G && { ph: G.ph, seed: G.seed, grid: G.grid.join(''), all: G.sol.size, found: G.found.slice(), score: G.score, pick: G.pick.slice() }; },
  test: { type: (w) => { for (const ch of w) typeCh(ch); }, submit: () => submit(), words: () => G && [...G.sol.keys()].sort((a, b) => b.length - a.length), path: (w) => findPath(G.grid, w), end: () => end(), clear: () => clear(), cells: CELLS },
};
