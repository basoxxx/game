// Rompicapo · Nonogrammi — the live puzzle: clues, filling by tap or drag (along a row or a column),
// X marks, undo, hints, timer. Every puzzle has one solution reachable by logic (see nonogram.js).
// Input: tap/click/drag, right click for X, keyboard (arrows, Spazio riempi, X segna, Z annulla, H aiuto),
// gamepad (croce, A riempi, X/B segna, LB annulla, Y aiuto). Menu and results: src/screens/rompicapo.js.
import { puzzleOf, dailyPuzzle, randomPuzzle, SIZE, satisfies, lineDone, nextHint } from './nonogram.js';
import { Shell, Clock } from './shell.js';
import { snd } from './sound.js';
import { padPoll } from './fx.js';
import { fmtT } from './util.js';
import { ico } from './sudoku-ui.js';

export class NonoGame {
  constructor(root, o) {
    this.o = o; const P = o.params;
    this.S = SIZE[P.size] || SIZE.s5; this.n = this.S.n;
    this.puz = P.kind === 'daily' ? dailyPuzzle(this.S.id, P.seed) : P.kind === 'random' ? randomPuzzle(this.S.id, P.seed) : puzzleOf(this.S.id, P.idx || 0);
    this.sh = new Shell(root, { game: 'nonogrammi', title: P.title || `Nonogrammi · ${this.S.name}`, sub: P.sub || '', theme: o.theme, onPause: (on) => this.onPause(on) });
    const n = this.n; this.cur = new Uint8Array(n * n); this.hints = 0; this.undoStack = []; this.done = false; this.tool = 'fill'; this.sel = 0; this.drag = null;
    this.clock = new Clock(0);
    if (P.resume) { const s = P.resume; for (let i = 0; i < n * n; i++) this.cur[i] = +s.cur[i] || 0; this.hints = s.hints || 0; this.clock = new Clock(s.time || 0); }
    this.build();
  }
  build() {
    const sh = this.sh, n = this.n, { rows, cols } = this.puz;
    const clueHtml = (c) => c.map((v) => `<i>${v}</i>`).join('');
    sh.wrap.innerHTML = `<div class="ng" style="--n:${n}">
      <div class="ng-corner"></div>
      <div class="ng-cols">${cols.map((c, i) => `<div class="ng-cc ${(i + 1) % 5 === 0 && i < n - 1 ? 'g5' : ''}" data-c="${i}">${clueHtml(c)}</div>`).join('')}</div>
      <div class="ng-rows">${rows.map((c, i) => `<div class="ng-rc ${(i + 1) % 5 === 0 && i < n - 1 ? 'g5' : ''}" data-r="${i}">${clueHtml(c)}</div>`).join('')}</div>
      <div class="ng-grid" role="grid" aria-label="Griglia ${n} per ${n}">${Array.from({ length: n * n }, (_, i) => `<div class="ng-c ${(i % n + 1) % 5 === 0 && i % n < n - 1 ? 'cg' : ''} ${(Math.floor(i / n) + 1) % 5 === 0 && Math.floor(i / n) < n - 1 ? 'rg' : ''}" data-i="${i}" role="gridcell"></div>`).join('')}</div>
    </div>`;
    sh.side.innerHTML = `<div class="sd-tools">
        <button type="button" class="rp-tool on" data-t="fill" aria-label="Riempi">${ico('hold')}<span>Riempi</span></button>
        <button type="button" class="rp-tool" data-t="mark" aria-label="Segna come vuota (X)">${ico('erase')}<span>Segna X</span></button>
        <button type="button" class="rp-tool" data-t="undo" aria-label="Annulla (Z)">${ico('undo')}<span>Annulla</span></button>
        <button type="button" class="rp-tool" data-t="hint" aria-label="Aiuto (H)">${ico('bulb')}<span>Aiuto</span></button>
      </div>
      <p class="ms-help">Ogni numero è una fila di caselle piene di fila in quella riga o colonna, separate da almeno una vuota. Trascina per riempire più caselle; la X serve a ricordarti le vuote.</p>`;
    this.ng = sh.wrap.querySelector('.ng'); this.grid = sh.wrap.querySelector('.ng-grid');
    this.cells = [...this.grid.children]; this.rc = [...sh.wrap.querySelectorAll('.ng-rc')]; this.cc = [...sh.wrap.querySelectorAll('.ng-cc')];
    const g = this.grid;
    g.addEventListener('pointerdown', (e) => this.down(e));
    g.addEventListener('pointermove', (e) => this.move(e));
    g.addEventListener('pointerup', () => this.up());
    g.addEventListener('pointercancel', () => this.up());
    g.addEventListener('contextmenu', (e) => e.preventDefault());
    sh.side.addEventListener('click', (e) => {
      const t = e.target.closest('.rp-tool'); if (!t) return;
      ({ fill: () => this.setTool('fill'), mark: () => this.setTool('mark'), undo: () => this.undo(), hint: () => this.hint() })[t.dataset.t]?.();
    });
    sh.onResize = () => this.fit();
    this.fit(); this.render(); this.hud();
  }
  fit() {
    const r = this.sh.wrap.getBoundingClientRect(), n = this.n, { rows, cols } = this.puz;
    // clue areas in units of the cell size: widest row clue and tallest column clue
    const rowW = Math.max(...rows.map((c) => c.reduce((a, v) => a + String(v).length * 0.36 + 0.3, 0.3))), colH = Math.max(...cols.map((c) => c.length * 0.66 + 0.3));
    const size = (f) => Math.max(14, Math.min(48, Math.floor(Math.min((r.width - 8) / (n + rowW * f), (r.height - 8) / (n + colH * f)))));
    let f = 1, cs = size(1); if (cs < 22) { f = 1.3; cs = size(f); } // small cells (15×15 on a phone): larger clues, or they cannot be read
    this.ng.style.setProperty('--cs', `${cs}px`); this.ng.style.setProperty('--cf', `${(cs * f * 0.5).toFixed(1)}px`);
  }
  start() {
    this.clock.start();
    this.tick = setInterval(() => this.hud(), 500);
    this.unpad = padPoll((b, down) => this.pad(b, down));
    window.__rompicapo = this;
  }
  hud() { const sh = this.sh; sh.chip('t', 'Tempo', fmtT(this.clock.sec)); sh.chip('f', 'Caselle', `${this.filled()}/${this.total()}`); if (this.hints) sh.chip('h', 'Aiuti', this.hints); }
  filled() { let k = 0; for (const v of this.cur) if (v === 1) k++; return k; }
  total() { let k = 0; for (const v of this.puz.grid) if (v) k++; return k; }
  setTool(t) { this.tool = t; snd.select(); this.sh.side.querySelectorAll('[data-t="fill"],[data-t="mark"]').forEach((b) => { b.classList.toggle('on', b.dataset.t === t); }); }
  // ---------------------------------------------------------------- rendering
  render() {
    const n = this.n, cur = this.cur;
    for (let i = 0; i < n * n; i++) {
      const c = this.cells[i], v = cur[i];
      const cls = `ng-c${(i % n + 1) % 5 === 0 && i % n < n - 1 ? ' cg' : ''}${(Math.floor(i / n) + 1) % 5 === 0 && Math.floor(i / n) < n - 1 ? ' rg' : ''}${v === 1 ? ' on' : v === 2 ? ' x' : ''}${i === this.sel ? ' sel' : ''}${this.done ? ' fin' : ''}`;
      if (c.className !== cls) c.className = cls;
    }
    for (let r = 0; r < n; r++) this.rc[r].classList.toggle('ok', lineDone(Array.from({ length: n }, (_, c) => cur[r * n + c]), this.puz.rows[r]));
    for (let c = 0; c < n; c++) this.cc[c].classList.toggle('ok', lineDone(Array.from({ length: n }, (_, r) => cur[r * n + c]), this.puz.cols[c]));
    this.sh.side.querySelector('[data-t="undo"]').disabled = !this.undoStack.length;
  }
  snapshot() { this.undoStack.push(this.cur.slice()); if (this.undoStack.length > 200) this.undoStack.shift(); }
  setCell(i, v) { this.cur[i] = v; }
  after() {
    this.render(); this.hud(); this.save();
    if (satisfies(this.cur, this.n, this.puz.rows, this.puz.cols)) this.win();
  }
  // ---------------------------------------------------------------- pointer input (tap, drag along a line)
  cellAt(e) {
    const r = this.grid.getBoundingClientRect(), n = this.n;
    const c = Math.floor(((e.clientX - r.left) / r.width) * n), rr = Math.floor(((e.clientY - r.top) / r.height) * n);
    return c < 0 || rr < 0 || c >= n || rr >= n ? -1 : rr * n + c;
  }
  down(e) {
    if (this.done || this.sh.paused) return;
    if (e.pointerType === 'mouse' && e.button > 2) return;
    const i = this.cellAt(e); if (i < 0) return;
    e.preventDefault();
    const tool = e.pointerType === 'mouse' && e.button === 2 ? 'mark' : this.tool, v = this.cur[i];
    // what this stroke paints: toggles from the first cell (fill <-> empty, X <-> empty)
    const val = tool === 'fill' ? (v === 1 ? 0 : 1) : (v === 2 ? 0 : 2);
    this.drag = { tool, val, axis: null, start: i, last: i, snap: false };
    try { this.grid.setPointerCapture(e.pointerId); } catch {}
    this.sel = i; this.paint(i);
  }
  move(e) {
    const d = this.drag; if (!d) return;
    const i = this.cellAt(e); if (i < 0 || i === d.last) return;
    const n = this.n, sr = Math.floor(d.start / n), sc = d.start % n, r = Math.floor(i / n), c = i % n;
    if (!d.axis) { if (r === sr && c !== sc) d.axis = 'row'; else if (c === sc && r !== sr) d.axis = 'col'; else if (r !== sr && c !== sc) return; }
    // stay on the start line; fill the cells passed over too when the pointer jumps
    const ti = d.axis === 'row' ? sr * n + c : r * n + sc;
    const from = d.last, to = ti, step = d.axis === 'row' ? 1 : n, dir = Math.sign(to - from);
    if (!dir) return;
    for (let k = from + dir * step; dir > 0 ? k <= to : k >= to; k += dir * step) this.paint(k);
    d.last = ti; this.sel = ti;
  }
  up() { const d = this.drag; this.drag = null; if (d && d.snap) this.after(); }
  paint(i) {
    const d = this.drag, v = this.cur[i];
    let nv = v;
    if (d.tool === 'fill') { if (d.val === 1 && v !== 1) nv = 1; else if (d.val === 0 && v === 1) nv = 0; }
    else if (d.val === 2 && v === 0) nv = 2; else if (d.val === 0 && v === 2) nv = 0;
    if (nv === v) { this.render(); return; }
    if (!d.snap) { this.snapshot(); d.snap = true; }
    this.cur[i] = nv; snd.knock(nv === 1 ? 1.15 : 0.9); this.render();
  }
  // ---------------------------------------------------------------- actions
  toggle(i, kind) {
    if (this.done || this.sh.paused) return;
    const v = this.cur[i], nv = kind === 'fill' ? (v === 1 ? 0 : 1) : (v === 2 ? 0 : 2);
    this.snapshot(); this.cur[i] = nv; snd.knock(nv === 1 ? 1.15 : 0.9); this.after();
  }
  undo() {
    if (this.done) return; const s = this.undoStack.pop(); if (!s) { snd.nope(); return; }
    this.cur = s; snd.erase(); this.after();
  }
  hint() {
    if (this.done || this.sh.paused) return;
    const h = nextHint(this.cur, this.puz); if (!h) return;
    this.snapshot(); this.hints++;
    const i = h.i; this.cur[i] = h.wrong ? 2 : 1; this.sel = i;
    const c = this.cells[i]; c.classList.remove('pulse'); void c.offsetWidth; c.classList.add('pulse');
    // show the line that proves it, so the hint teaches the next step
    const ln = h.line, el = ln && (ln.row != null ? this.rc[ln.row] : this.cc[ln.col]);
    if (el) { el.classList.add('why'); setTimeout(() => el.classList.remove('why'), 4000); }
    this.sh.msg(h.wrong ? 'Quella casella andava lasciata vuota.' : ln ? `${ln.row != null ? `Riga ${ln.row + 1}` : `Colonna ${ln.col + 1}`}: qui la casella è piena per forza.` : 'Ecco una casella piena.', 'tip', 4000); snd.sparkle(2);
    this.after();
  }
  win() {
    this.done = true; this.clock.stop(); clearInterval(this.tick); this.sh.end(); this.o.onSave?.(null);
    for (let i = 0; i < this.n * this.n; i++) if (this.cur[i] === 2) this.cur[i] = 0;
    this.render();
    this.cells.forEach((c, i) => { c.style.setProperty('--d', `${(Math.floor(i / this.n) + (i % this.n)) * 26}ms`); });
    this.ng.classList.add('revealed'); snd.sparkle(3);
    this.sh.msg(`Ecco: ${this.puz.name}!`, 'good', 2400);
    setTimeout(() => this.sh.fx.confetti(120), 350);
    const stars = this.hints === 0 ? 3 : this.hints <= 2 ? 2 : 1;
    setTimeout(() => this.o.onEnd({ win: true, size: this.S.id, time: this.clock.sec, hints: this.hints, stars, name: this.puz.name, idx: this.puz.idx, cells: this.total() }), 1500);
  }
  save() {
    if (this.done) return;
    const P = this.o.params;
    this.o.onSave?.({ kind: P.kind, size: this.S.id, idx: P.idx, seed: P.seed, key: P.key, cur: Array.from(this.cur).join(''), time: Math.round(this.clock.sec), hints: this.hints });
  }
  // for the browser test: the centre of a cell on screen
  screenOf(i) { const r = this.cells[i].getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }
  // ---------------------------------------------------------------- keyboard and gamepad
  move2(dx, dy) { const n = this.n, r = (Math.floor(this.sel / n) + dy + n) % n, c = ((this.sel % n) + dx + n) % n; this.sel = r * n + c; this.render(); snd.select(); }
  onKey(e) {
    if (this.done) return;
    const k = e.key;
    if (k === 'Escape' || k === 'p' || k === 'P') { e.preventDefault(); this.sh.pause(!this.sh.paused); return; }
    if (this.sh.paused) return;
    const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (arrows[k]) { e.preventDefault(); this.move2(...arrows[k]); return; }
    if (k === ' ' || k === 'Enter') { e.preventDefault(); this.toggle(this.sel, 'fill'); return; }
    if (k === 'x' || k === 'X') { e.preventDefault(); this.toggle(this.sel, 'mark'); return; }
    if (k === 'z' || k === 'Z' || k === 'u') { e.preventDefault(); this.undo(); return; }
    if (k === 'h' || k === 'H') { e.preventDefault(); this.hint(); }
  }
  pad(b, down) {
    if (!down || this.done) return;
    if (b === 'start') { this.sh.pause(!this.sh.paused); return; }
    if (this.sh.paused) return;
    const dirs = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };
    if (dirs[b]) { this.move2(...dirs[b]); return; }
    if (b === 'a') this.toggle(this.sel, 'fill');
    else if (b === 'x' || b === 'b') this.toggle(this.sel, 'mark');
    else if (b === 'lb' || b === 'sel') this.undo();
    else if (b === 'y') this.hint();
  }
  onPause(on) { if (on) this.clock.stop(); else this.clock.start(); this.drag = null; this.o.onPause?.(on); this.save(); }
  togglePause(on) { this.sh.pause(on); }
  destroy() { clearInterval(this.tick); this.unpad?.(); this.sh.destroy(); if (window.__rompicapo === this) window.__rompicapo = null; }
}
