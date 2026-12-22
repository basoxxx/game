// Vero o falso lampo — 60 seconds, one short statement at a time: «Vero» or «Falso». A right answer scores
// more the longer the streak, a wrong one breaks it and costs 3 seconds. The statements come from
// src/quiz/data/vf.js; the ones already seen come round again only when the whole set has been used.
import { qzLoad, qzSave } from '../store.js';
import { shuffle } from '../daily.js';
import { VF } from '../data/vf.js';
import { bar, fmt, play, coinBurst, updateWallet, countdown, vibrate, esc } from '../ui.js';

const TIME = 60, PENALTY = 3;
let G = null, root = null, raf = 0;

function deck() {
  const d = qzLoad(); let seen = new Set(d.seen.vf || []);
  let fresh = VF.map((_, i) => i).filter((i) => !seen.has(i));
  if (fresh.length < 70) { d.seen.vf = []; qzSave(d); seen = new Set(); const rest = VF.map((_, i) => i).filter((i) => !fresh.includes(i)); return shuffle(fresh).concat(shuffle(rest)); }
  return shuffle(fresh);
}
function newRound() {
  G = { cards: deck(), n: 0, score: 0, streak: 0, best: 0, answered: 0, correct: 0, wrong: [], extra: 0, t0: 0, paused: 0, pauseAt: 0, ph: 'ready', lock: 0 };
}
const left = () => Math.max(0, TIME + G.extra - (performance.now() - G.t0 - G.paused) / 1000);
const card = () => VF[G.cards[G.n % G.cards.length]];

function draw() {
  const el = root?.querySelector('.qz-lp'); if (!el || !G) return;
  const c = card();
  el.querySelector('.qz-lp-card').innerHTML = G.ph === 'play' ? `<p>${esc(c[0])}</p>` : '<p>…</p>';
  el.querySelectorAll('.qz-lp-btn').forEach((b) => { b.disabled = G.ph !== 'play'; });
  root.querySelector('.qz-bar-r').innerHTML = `<span class="qz-num">${G.correct}/${G.answered}</span><span class="qz-score"><b>${fmt(G.score)}</b> punti</span>`;
  el.querySelector('.qz-lp-streak').textContent = G.streak > 1 ? `Serie di ${G.streak}` : '';
}
function answer(v) {
  if (!G || G.ph !== 'play') return;
  const c = card(), ok = c[1] === v;
  const d = qzLoad(); const id = G.cards[G.n % G.cards.length]; (d.seen.vf ||= []); if (!d.seen.vf.includes(id)) { d.seen.vf.push(id); qzSave(d); }
  G.answered++; G.n++;
  const cardEl = root.querySelector('.qz-lp-card');
  if (ok) {
    G.correct++; G.streak++; G.best = Math.max(G.best, G.streak);
    G.score += 10 + Math.min(G.streak - 1, 10) * 2; play(G.streak % 5 === 0 ? 'win' : 'ok');
  } else {
    G.streak = 0; G.extra -= PENALTY; G.wrong.push(c); play('bad'); vibrate(40);
  }
  cardEl.classList.remove('good', 'bad'); void cardEl.offsetWidth; cardEl.classList.add(ok ? 'good' : 'bad');
  const fb = root.querySelector('.qz-lp-fb'); if (fb) { fb.textContent = ok ? '' : `−${PENALTY} s · «${c[0].replace(/\.$/, '')}» era ${c[1] ? 'VERO' : 'FALSO'}. ${c[2]}`; fb.classList.toggle('on', !ok); }
  draw();
  if (left() <= 0) end();
}
function loop() {
  cancelAnimationFrame(raf);
  const tick = () => {
    if (!G || G.ph !== 'play' || !root?.isConnected) return;
    if (document.querySelector('.modal-wrap')) { if (!G.pauseAt) G.pauseAt = performance.now(); raf = requestAnimationFrame(tick); return; }
    if (G.pauseAt) { G.paused += performance.now() - G.pauseAt; G.pauseAt = 0; }
    const l = left(), t = root.querySelector('.qz-timer');
    if (t) { t.querySelector('i').style.transform = `scaleX(${Math.min(1, l / TIME)})`; t.classList.toggle('low', l < 10); const b = t.querySelector('b'); const s = String(Math.ceil(l)); if (b.textContent !== s) { b.textContent = s; if (l < 6 && l > 0) play('tick'); } }
    if (l <= 0) { end(); return; }
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
}
function end() {
  if (!G || G.ph === 'end') return;
  G.ph = 'end'; cancelAnimationFrame(raf);
  const d = qzLoad(), v = d.vf, rec = G.score > v.best && v.best > 0;
  v.played++; v.answered += G.answered; v.correct += G.correct; v.best = Math.max(v.best, G.score); v.bestStreak = Math.max(v.bestStreak, G.best);
  const coins = Math.floor(G.score / 30);
  d.coins += coins; qzSave(d); play('notify');
  const acc = G.answered ? Math.round((G.correct / G.answered) * 100) : 0;
  const el = root.querySelector('.qz-an-play');
  el.innerHTML = `<div class="qz-end"><div class="qz-end-h"><small>Vero o falso lampo</small><h2>${G.score >= 400 ? 'Fulmine!' : G.correct >= 15 ? 'Che riflessi!' : 'Tempo scaduto!'}</h2>
    <div class="qz-end-score"><b>${fmt(G.score)}</b><span>punti</span></div>
    <div class="qz-end-row"><span>✅ ${G.correct}/${G.answered} giuste (${acc}%)</span><span>Serie migliore: <b>${G.best}</b></span>${rec ? '<span><b>Nuovo record!</b></span>' : ''}<span class="qz-gain"><span class="qz-coin"></span> +${coins}</span></div></div>
    <div class="qz-end-btns"><button class="btn primary" data-a="qz" data-do="again">Ancora</button><button class="btn" data-a="qz" data-do="exit">Menu</button></div>
    <h3>Da ricordare <small>(${G.wrong.length})</small></h3>
    <div class="qz-lp-review">${G.wrong.map((c) => `<div><b>${c[1] ? 'VERO' : 'FALSO'}</b><span>${esc(c[0])}</span><em>${esc(c[2])}</em></div>`).join('') || '<em class="qz-lp-none">Nessun errore: perfetto!</em>'}</div></div>`;
  coinBurst(root, coins); updateWallet(root);
  requestAnimationFrame(() => el.querySelector('.btn.primary')?.focus({ preventScroll: true }));
}
function playHtml() {
  return `<div class="qz-lp"><div class="qz-timer"><i></i><b>${TIME}</b></div>
    <div class="qz-lp-streak" aria-live="polite"></div>
    <div class="qz-lp-card" role="status" aria-live="polite"><p>…</p></div>
    <div class="qz-lp-fb" aria-live="polite"></div>
    <div class="qz-lp-btns"><button class="qz-lp-btn t" data-a="qz" data-do="vero" disabled>VERO<kbd>V · ←</kbd></button><button class="qz-lp-btn f" data-a="qz" data-do="falso" disabled>FALSO<kbd>F · →</kbd></button></div></div>`;
}
async function begin() {
  newRound();
  const el = root.querySelector('.qz-an-play');
  el.innerHTML = playHtml(); draw();
  await countdown(root);
  if (!G || !root?.isConnected) return;
  G.ph = 'play'; G.t0 = performance.now(); draw(); loop();
  requestAnimationFrame(() => root.querySelector('.qz-lp-btn')?.focus({ preventScroll: true }));
}

export default {
  render() {
    return `<div class="qz-play qz-an qz-lampo">${bar('Vero o falso lampo')}<div class="qz-an-play"><div class="qz-ready"><b>Pronti…</b></div></div></div>`;
  },
  mount(r, params) {
    root = r;
    if (params.go) { begin(); return; }
    const v = qzLoad().vf, el = root.querySelector('.qz-an-play');
    el.innerHTML = `<div class="qz-an-intro"><h2>Vero o falso, in 60 secondi</h2><p>Ti compare una frase: è vera o falsa? Ogni risposta giusta vale punti, e di più se non sbagli di seguito. Ogni errore spezza la serie e costa <b>${PENALTY} secondi</b>. A fine gioco rivedi le frasi sbagliate con la spiegazione.</p>
      <div class="qz-an-pts"><span><b>${VF.length}</b> frasi originali</span><span>10 punti + serie</span><span>−${PENALTY} s per errore</span></div>
      <div class="qz-end-btns"><button class="btn primary big" data-a="qz" data-do="start">Gioca</button></div>
      <p class="qz-note">Record ${fmt(v.best)} punti · serie migliore ${v.bestStreak} · ${fmt(v.correct)} risposte giuste in ${v.played} partite. Tastiera: <kbd>V</kbd> vero, <kbd>F</kbd> falso (o le frecce ← →).</p></div>`;
    requestAnimationFrame(() => el.querySelector('.btn.primary')?.focus({ preventScroll: true }));
  },
  unmount() { cancelAnimationFrame(raf); G = null; },
  onKey(e, ctx) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Escape') { e.preventDefault(); this.act('exit', null, ctx); return; }
    if (!G || G.ph !== 'play') return;
    if (e.key === 'v' || e.key === 'V' || e.key === 'ArrowLeft') { e.preventDefault(); answer(true); }
    else if (e.key === 'f' || e.key === 'F' || e.key === 'ArrowRight') { e.preventDefault(); answer(false); }
  },
  act(n, el, ctx) {
    if (n === 'exit') {
      if (G?.ph === 'play') { ctx.App.confirm('Interrompere il gioco?', 'Il punteggio di questa partita non verrà contato.', () => { cancelAnimationFrame(raf); G = null; ctx.back(); }, 'Esci', true); return; }
      G = null; ctx.back(); return;
    }
    if (n === 'start' || n === 'again') { ctx.go('lampo', { go: 1 }, { replace: true }); return; }
    if (n === 'vero') answer(true);
    else if (n === 'falso') answer(false);
  },
  get state() { return G && { ph: G.ph, score: G.score, answered: G.answered, correct: G.correct, streak: G.streak, left: G.ph === 'play' ? left() : 0, now: G.ph === 'play' ? { text: card()[0], truth: card()[1] } : null, wrong: G.wrong.length }; },
  test: { answer: (v) => answer(v), end: () => end() },
};
