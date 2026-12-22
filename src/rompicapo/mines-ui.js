// Rompicapo · Campo minato — the live board. The first tap is always safe and every board can be cleared
// by logic alone (see mines.js). Input: tap/click = scopri (or chord on a number), right click or long
// press = bandierina, middle click = chord, the "Bandiera" tool for touch, keyboard (arrows, Space/Invio,
// F, H) and gamepad (croce, A scopri, X/B bandierina, Y aiuto). Menu and results live in
// src/screens/rompicapo.js.
import { Mines, SIZE } from './mines.js';
import { Shell, Clock } from './shell.js';
import { snd } from './sound.js';
import { padPoll } from './fx.js';
import { fmtT } from './util.js';

const FLAG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3v18" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><path d="M8 4l12 4.5L8 13z" fill="var(--rp-bad)"/></svg>';
const MINE = '<svg viewBox="0 0 24 24" aria-hidden="true"><g stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 2v4M12 18v4M2 12h4M18 12h4M5 5l3 3M16 16l3 3M19 5l-3 3M8 16l-3 3"/></g><circle cx="12" cy="12" r="6" fill="currentColor"/><circle cx="10" cy="10" r="1.7" fill="#fff" opacity=".8"/></svg>';
const LONG = 420, SLOP = 10;

export class MinesGame {
  constructor(root, o) {
    this.o = o; const P = o.params;
    this.S = SIZE[P.size] || SIZE.piccolo;
    this.sh = new Shell(root, { game: 'campo', title: P.title || `Campo minato · ${this.S.name}`, sub: P.sub || `${this.S.cols}×${this.S.rows} · ${this.S.mines} mine`, theme: o.theme, onPause: (on) => this.onPause(on) });
    this.eng = P.resume ? Mines.load(P.resume) : new Mines({ size: this.S.id, seed: P.seed, daily: !!P.daily });
    this.clock = new Clock(P.resume?.time || 0); this.hints = P.resume?.hints || 0; this.flagMode = false; this.done = false; this.cur = Math.floor(this.S.rows / 2) * this.S.cols + Math.floor(this.S.cols / 2);
    if (this.eng.start >= 0) this.cur = this.eng.start;
    this.botMines = new Set(); this.press = null; this.lastType = 'mouse'; this.hintCell = -1;
    this.build();
  }
  build() {
    const sh = this.sh, { cols, rows } = this.S;
    sh.wrap.innerHTML = `<div class="ms-scroll"><div class="ms-board" role="grid" aria-label="Campo minato ${cols} per ${rows}" style="--cols:${cols};--rows:${rows}">${Array.from({ length: cols * rows }, (_, i) => `<div class="ms-c h" data-i="${i}" role="gridcell"></div>`).join('')}</div></div>`;
    sh.side.innerHTML = `<div class="sd-tools">
        <button type="button" class="rp-tool" data-t="flag" aria-pressed="false" aria-label="Bandiera (F)">${FLAGICO}<span>Bandiera</span><em>OFF</em></button>
        <button type="button" class="rp-tool" data-t="hint" aria-label="Aiuto (H)">${BULB}<span>Aiuto</span></button>
      </div>
      <p class="ms-help">Tocca per scoprire, tieni premuto (o tasto destro) per la bandierina. Su un numero con le bandierine giuste, un tocco scopre tutti i vicini.</p>`;
    this.cells = [...sh.wrap.querySelectorAll('.ms-c')]; this.board = sh.wrap.querySelector('.ms-board'); this.scroll = sh.wrap.querySelector('.ms-scroll');
    const b = this.board;
    b.addEventListener('pointerdown', (e) => this.down(e));
    b.addEventListener('pointermove', (e) => this.move(e));
    b.addEventListener('pointerup', (e) => this.up(e));
    b.addEventListener('pointercancel', () => this.cancelPress());
    b.addEventListener('pointerleave', () => { if (this.press && this.lastType === 'mouse') this.cancelPress(); });
    b.addEventListener('contextmenu', (e) => { e.preventDefault(); const c = e.target.closest('.ms-c'); if (c && this.lastType === 'mouse') { this.cur = +c.dataset.i; this.toggleFlag(+c.dataset.i); } });
    sh.side.addEventListener('click', (e) => { const t = e.target.closest('.rp-tool'); if (!t) return; if (t.dataset.t === 'flag') this.setFlagMode(!this.flagMode); else if (t.dataset.t === 'hint') this.hint(); });
    sh.onResize = () => this.fit();
    this.fit(); this.render(); this.hud();
  }
  fit() {
    const r = this.sh.wrap.getBoundingClientRect(), { cols, rows } = this.S;
    const touch = matchMedia('(pointer: coarse)').matches, min = touch ? 28 : 22;
    const cs = Math.max(min, Math.min(46, Math.floor(Math.min((r.width - 6 - cols * 2) / cols, (r.height - 6 - rows * 2) / rows)))); // 2 px between the cells, 4 px around
    this.board.style.setProperty('--cs', `${cs}px`);
    this.cs = cs;
  }
  start() {
    this.unpad = padPoll((b, down) => this.pad(b, down));
    this.tick = setInterval(() => this.hud(), 500);
    window.__rompicapo = this;
    if (this.eng.state === 'playing') this.clock.start(); // the daily board is already open
    this.sh.msg(this.o.params.resume ? 'Si riparte da dove eri rimasto.' : this.o.params.daily ? 'Il campo del giorno: l’apertura è già scoperta.' : 'Il primo tocco è sempre sicuro.', 'tip', 2600);
  }
  hud() {
    const sh = this.sh, e = this.eng;
    sh.chip('m', 'Mine', e.left, e.left < 0 ? 'warn' : '');
    sh.chip('t', 'Tempo', fmtT(this.clock.sec));
    if (this.hints) sh.chip('h', 'Aiuti', this.hints);
  }
  setFlagMode(on) {
    this.flagMode = on; snd.select();
    const t = this.sh.side.querySelector('[data-t="flag"]'); t.setAttribute('aria-pressed', String(on)); t.classList.toggle('on', on); t.querySelector('em').textContent = on ? 'ON' : 'OFF';
    this.sh.msg(on ? 'Bandiera attiva: ogni tocco mette o toglie una bandierina.' : 'Bandiera spenta.', '', 1400);
  }
  // ---------------------------------------------------------------- rendering
  render() {
    const e = this.eng, lost = e.state === 'lost';
    for (let i = 0; i < e.n; i++) {
      const c = this.cells[i];
      let cls = 'ms-c', html = '';
      if (e.revealed[i]) { const n = e.num[i]; cls += ` r${n ? ` n${n}` : ''}`; html = n ? String(n) : ''; }
      else if (lost && e.mines[i] && !e.flags[i]) { cls += ' m'; html = MINE; if (i === e.hit) cls += ' boom'; }
      else if (e.flags[i]) { cls += ' h f'; html = FLAG; if (lost && !e.mines[i]) { cls += ' wf'; } }
      else cls += ' h';
      if (i === this.cur) cls += ' cur';
      if (i === this.hintCell) cls += ' hint';
      if (c.className !== cls) c.className = cls;
      if (c._h !== html) { c.innerHTML = html; c._h = html; }
    }
  }
  light(list, cls, ms = 900) { list.forEach((i) => this.cells[i].classList.add(cls)); setTimeout(() => list.forEach((i) => this.cells[i]?.classList.remove(cls)), ms); }
  // ---------------------------------------------------------------- actions
  act(i, how) {
    if (this.done || this.sh.paused) return;
    const e = this.eng;
    if (how === 'flag') { this.toggleFlag(i); return; }
    if (e.revealed[i]) { this.chord(i); return; }
    if (e.flags[i]) { snd.nope(); return; }
    this.reveal(i);
  }
  reveal(i) {
    const e = this.eng, first = e.state === 'ready';
    this.hintCell = -1;
    const r = e.reveal(i);
    if (first && e.state !== 'ready') { this.clock.start(); }
    this.cur = i;
    if (r.hit) { this.lose(); return; }
    if (r.opened.length) { snd.knock(1 + Math.min(r.opened.length, 20) * 0.01); this.render(); this.wave(r.opened, i); }
    this.hud(); this.afterMove();
  }
  chord(i) {
    const e = this.eng, r = e.chord(i);
    if (!r.ok) { snd.nope(); this.bump(i); this.sh.msg('Servono tante bandierine quante il numero.', '', 1500); return; }
    this.hintCell = -1;
    if (r.hit) { this.lose(); return; }
    if (r.opened.length) { snd.knock(1.1); this.render(); this.wave(r.opened, i); }
    this.hud(); this.afterMove();
  }
  toggleFlag(i) {
    if (this.done || this.sh.paused) return;
    const e = this.eng;
    if (e.state === 'ready') { snd.nope(); this.sh.msg('Scopri prima una casella: il primo tocco è sempre sicuro.', '', 1800); return; }
    if (!e.flag(i)) { snd.nope(); return; }
    this.o.sfx?.click?.(); snd.note(); this.render(); this.hud(); this.save();
    const c = this.cells[i]; c.classList.remove('pop'); void c.offsetWidth; c.classList.add('pop');
    try { navigator.vibrate?.(12); } catch {}
  }
  bump(i) { const c = this.cells[i]; c.classList.remove('shake'); void c.offsetWidth; c.classList.add('shake'); }
  wave(list, from) {
    if (list.length < 3) return;
    const { cols } = this.S, fr = Math.floor(from / cols), fc = from % cols;
    list.slice(0, 120).forEach((i) => { const c = this.cells[i], d = Math.hypot(Math.floor(i / cols) - fr, (i % cols) - fc); c.style.setProperty('--d', `${Math.min(500, d * 28)}ms`); c.classList.remove('open'); void c.offsetWidth; c.classList.add('open'); });
  }
  hint() {
    if (this.done || this.sh.paused) return;
    const e = this.eng;
    if (e.state !== 'playing') { this.sh.msg('Scopri prima una casella.', '', 1500); return; }
    const d = this.certain();
    const pick = d.safe[0] ?? d.mine.find((i) => !e.flags[i]) ?? d.mine[0];
    if (pick === undefined) { this.sh.msg('Nessuna casella certa da qui: controlla le bandierine.', 'bad'); return; }
    this.hints++; this.hintCell = pick; this.cur = pick; this.render(); this.hud(); snd.sparkle(2);
    this.sh.msg(d.safe.length ? 'Questa casella è sicura: scoprila.' : 'Qui sotto c’è una mina: metti la bandierina.', 'tip', 3200);
  }
  // for the browser test: the certain moves right now (safe cells, mines) and where a cell is on screen
  solveStep() { return this.eng.state === 'playing' ? this.certain() : null; }
  // what the numbers on screen prove: safe cells and mines. Mines found earlier are remembered, because
  // knowing them can make more cells certain.
  certain() {
    for (;;) {
      const d = this.eng.nextMoves(this.botMines), fresh = d.mine.filter((i) => !this.botMines.has(i));
      d.mine.forEach((i) => this.botMines.add(i));
      if (d.safe.length || !fresh.length) return d;
    }
  }
  screenOf(i) { const r = this.cells[i].getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }
  afterMove() {
    if (this.eng.state === 'won') this.win(); else this.save();
  }
  save() {
    const P = this.o.params, s = this.done ? null : this.eng.save(); if (!s) return;
    this.o.onSave?.({ ...s, kind: P.kind, size: this.S.id, seed: P.seed, key: P.key, time: Math.round(this.clock.sec), hints: this.hints });
  }
  win() {
    this.done = true; this.o.onSave?.(null); this.clock.stop(); clearInterval(this.tick); this.sh.end(); this.render(); snd.sparkle(3);
    this.cells.forEach((c, i) => { c.style.setProperty('--d', `${(Math.abs(Math.floor(i / this.S.cols) - this.S.rows / 2) + Math.abs((i % this.S.cols) - this.S.cols / 2)) * 22}ms`); c.classList.add('winw'); });
    setTimeout(() => this.sh.fx.confetti(140), 250);
    const stars = this.hints === 0 ? 3 : this.hints <= 2 ? 2 : 1;
    setTimeout(() => this.o.onEnd({ win: true, size: this.S.id, time: this.clock.sec, hints: this.hints, stars, moves: this.eng.moves, daily: !!this.o.params.daily }), 1100);
  }
  lose() {
    this.done = true; this.o.onSave?.(null); this.clock.stop(); clearInterval(this.tick); this.sh.end(); this.render();
    snd.nope(); try { this.o.sfx?.bad(); } catch {}
    this.sh.fx.burst(...Object.values(this.screenOf(this.eng.hit)), ['#ff7a3d', '#ffd23f', '#ff4d6d'], 40, { speed: 320 });
    this.board.classList.add('boomed');
    setTimeout(() => this.o.onEnd({ win: false, size: this.S.id, time: this.clock.sec, hints: this.hints, stars: 0, moves: this.eng.moves, daily: !!this.o.params.daily, left: this.eng.n - this.eng.total - this.eng.nRevealed }), 1300);
  }
  // ---------------------------------------------------------------- pointer input
  cellOf(e) { const c = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('.ms-c'); return c && this.board.contains(c) ? +c.dataset.i : -1; }
  down(e) {
    this.lastType = e.pointerType || 'mouse';
    if (this.done || this.sh.paused) return;
    const i = this.cellOf(e); if (i < 0) return;
    if (e.pointerType === 'mouse') {
      if (e.button === 1) { e.preventDefault(); this.cur = i; if (this.eng.revealed[i]) this.chord(i); return; }
      if (e.button !== 0) return;
    }
    this.cancelPress();
    this.press = { i, x: e.clientX, y: e.clientY, long: false, t: 0 };
    if (e.pointerType !== 'mouse') this.press.t = setTimeout(() => { if (!this.press) return; this.press.long = true; this.act(i, 'flag'); }, LONG);
  }
  move(e) { const p = this.press; if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > SLOP) this.cancelPress(); }
  up(e) {
    const p = this.press; if (!p) return; this.press = null; clearTimeout(p.t);
    if (p.long) return;
    const i = this.cellOf(e); if (i !== p.i) return;
    this.cur = i;
    this.act(i, this.flagMode && !this.eng.revealed[i] ? 'flag' : 'tap');
  }
  cancelPress() { if (this.press) { clearTimeout(this.press.t); this.press = null; } }
  // ---------------------------------------------------------------- keyboard and gamepad
  move2(dx, dy) { const { cols, rows } = this.S, r = (Math.floor(this.cur / cols) + dy + rows) % rows, c = ((this.cur % cols) + dx + cols) % cols; this.cur = r * cols + c; this.render(); snd.select(); this.cells[this.cur].scrollIntoView?.({ block: 'nearest', inline: 'nearest' }); }
  onKey(e) {
    if (this.done) return;
    const k = e.key;
    if (k === 'Escape' || k === 'p' || k === 'P') { e.preventDefault(); this.sh.pause(!this.sh.paused); return; }
    if (this.sh.paused) return;
    const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (arrows[k]) { e.preventDefault(); this.move2(...arrows[k]); return; }
    if (k === ' ' || k === 'Enter') { e.preventDefault(); this.act(this.cur, 'tap'); return; }
    if (k === 'f' || k === 'F') { e.preventDefault(); this.toggleFlag(this.cur); return; }
    if (k === 'h' || k === 'H') { e.preventDefault(); this.hint(); }
  }
  pad(b, down) {
    if (!down || this.done) return;
    if (b === 'start') { this.sh.pause(!this.sh.paused); return; }
    if (this.sh.paused) return;
    const dirs = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };
    if (dirs[b]) { this.move2(...dirs[b]); return; }
    if (b === 'a') this.act(this.cur, 'tap');
    else if (b === 'x' || b === 'b') this.toggleFlag(this.cur);
    else if (b === 'y') this.hint();
  }
  onPause(on) { if (on) this.clock.stop(); else if (this.eng.state === 'playing') this.clock.start(); this.cancelPress(); this.o.onPause?.(on); this.save(); }
  togglePause(on) { this.sh.pause(on); }
  destroy() { clearInterval(this.tick); this.cancelPress(); this.unpad?.(); this.sh.destroy(); if (window.__rompicapo === this) window.__rompicapo = null; }
}
const FLAGICO = '<svg class="rp-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 21V4"/><path d="M6 4h12l-3 4 3 4H6"/></svg>';
const BULB = '<svg class="rp-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-4 10.5c.8.8 1 1.5 1 2.5h6c0-1 .2-1.7 1-2.5A6 6 0 0 0 12 3z"/></svg>';
