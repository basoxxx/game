// Rompicapo · Ponti — the live board (Hashiwokakero). Every puzzle has exactly one solution (see ponti.js).
// Input: tap an island and then another one (or drag from one to the other) to build a bridge; repeat to make
// it double and then remove it; tap a bridge to cycle it. Keyboard: arrows pick an island, Space/Invio select and
// connect, Maiusc+freccia cycles the bridge towards the neighbour, Z undo, H hint. Gamepad: croce, A, B, X, Y.
// Menu and results live in src/screens/rompicapo.js.
import { Ponti, SIZE } from './ponti.js';
import { Shell, Clock } from './shell.js';
import { snd } from './sound.js';
import { padPoll } from './fx.js';
import { fmtT } from './util.js';

const U = 100, R = 38; // svg units per cell, island radius
const ico = (d) => `<svg class="rp-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const UNDO = ico('<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>'), BULB = ico('<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-4 10.5c.8.8 1 1.5 1 2.5h6c0-1 .2-1.7 1-2.5A6 6 0 0 0 12 3z"/>'), CLEAR = ico('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>');

export class PontiGame {
  constructor(root, o) {
    this.o = o; const P = o.params;
    this.S = SIZE[P.size] || SIZE.facile;
    this.sh = new Shell(root, { game: 'ponti', title: P.title || `Ponti · ${this.S.name}`, sub: P.sub || `${this.S.cols}×${this.S.rows}`, theme: o.theme, onPause: (on) => this.onPause(on) });
    this.eng = new Ponti({ size: this.S.id, seed: P.seed });
    if (P.resume) this.eng.load(P.resume);
    this.clock = new Clock(P.resume?.time || 0); this.hints = P.resume?.hints || 0; this.done = false; this.sel = -1; this.cur = 0; this.hint = null; this.drag = null;
    // start the cursor on the island nearest the centre
    let bd = 1e9; this.eng.isl.forEach((s, i) => { const d = Math.hypot(s.r - this.S.rows / 2, s.c - this.S.cols / 2); if (d < bd) { bd = d; this.cur = i; } });
    this.build();
  }
  build() {
    const sh = this.sh, e = this.eng, W = e.cols * U, H = e.rows * U;
    const grid = []; for (let r = 0; r < e.rows; r++) for (let c = 0; c < e.cols; c++) grid.push(`<circle cx="${(c + 0.5) * U}" cy="${(r + 0.5) * U}" r="2.6" class="pt-dot"/>`);
    sh.wrap.innerHTML = `<div class="pt-wrap"><svg class="pt-board" viewBox="0 0 ${W} ${H}" role="application" aria-label="Ponti ${e.cols} per ${e.rows}" style="aspect-ratio:${e.cols}/${e.rows}">
      <g>${grid.join('')}</g><g class="pt-bridges"></g><line class="pt-aim"/>
      <g class="pt-isles">${e.isl.map((s, i) => `<g class="pt-isl" data-i="${i}" role="button" aria-label="Isola ${s.n}, riga ${s.r + 1}, colonna ${s.c + 1}"><circle cx="${(s.c + 0.5) * U}" cy="${(s.r + 0.5) * U}" r="${R}" class="pt-ic"/><text x="${(s.c + 0.5) * U}" y="${(s.r + 0.5) * U + 1}" class="pt-n">${s.n}</text></g>`).join('')}</g></svg></div>`;
    sh.side.innerHTML = `<div class="sd-tools">
        <button type="button" class="rp-tool" data-t="undo" aria-label="Annulla (Z)">${UNDO}<span>Annulla</span></button>
        <button type="button" class="rp-tool" data-t="hint" aria-label="Aiuto (H)">${BULB}<span>Aiuto</span></button>
        <button type="button" class="rp-tool" data-t="clear" aria-label="Svuota">${CLEAR}<span>Svuota</span></button>
      </div>
      <p class="ms-help">Tocca un’isola e poi un’altra che le sta di fronte (o trascina): un ponte. Ancora: ponte doppio, ancora: via. Ogni isola deve avere tanti ponti quanto il suo numero, senza incroci, e tutte devono essere unite.</p>`;
    this.svg = sh.wrap.querySelector('.pt-board'); this.gB = this.svg.querySelector('.pt-bridges'); this.aimEl = this.svg.querySelector('.pt-aim'); this.isles = [...this.svg.querySelectorAll('.pt-isl')]; this.wrapEl = sh.wrap.querySelector('.pt-wrap');
    this.svg.addEventListener('pointerdown', (ev) => this.down(ev));
    window.addEventListener('pointerup', this.onUp = (ev) => this.up(ev));
    window.addEventListener('pointermove', this.onMove = (ev) => this.move(ev));
    window.addEventListener('pointercancel', this.onCancel = () => this.endDrag());
    sh.side.addEventListener('click', (ev) => { const t = ev.target.closest('.rp-tool'); if (!t) return; ({ undo: () => this.undo(), hint: () => this.giveHint(), clear: () => this.clearAll() })[t.dataset.t]?.(); });
    sh.onResize = () => this.fit();
    this.fit(); this.render(); this.hud();
  }
  fit() {
    const r = this.sh.wrap.getBoundingClientRect(), e = this.eng;
    const cs = Math.max(26, Math.min(80, Math.floor(Math.min((r.width - 12) / e.cols, (r.height - 12) / e.rows))));
    this.svg.style.width = `${cs * e.cols}px`; this.svg.style.height = `${cs * e.rows}px`;
  }
  start() {
    this.unpad = padPoll((b, down) => this.pad(b, down));
    this.tick = setInterval(() => this.hud(), 500);
    window.__rompicapo = this;
    this.clock.start();
    this.sh.msg(this.o.params.resume ? 'Si riparte da dove eri rimasto.' : this.o.params.daily ? 'Il puzzle del giorno: stessa soluzione unica per tutti.' : 'Ogni puzzle ha una sola soluzione.', 'tip', 2600);
  }
  hud() { const sh = this.sh; sh.chip('t', 'Tempo', fmtT(this.clock.sec)); sh.chip('i', 'Isole', `${this.eng.nDone}/${this.eng.isl.length}`); if (this.hints) sh.chip('h', 'Aiuti', this.hints); }
  // ---------------------------------------------------------------- rendering
  center(i) { const s = this.eng.isl[i]; return [(s.c + 0.5) * U, (s.r + 0.5) * U]; }
  render() {
    const e = this.eng; let html = '';
    e.edges.forEach((ed, ei) => {
      const v = e.v[ei], hint = this.hint?.edge === ei;
      if (!v && !hint) return;
      const [x1, y1] = this.center(ed.a), [x2, y2] = this.center(ed.b), cls = `pt-br${v ? '' : ' ghost'}${hint ? ' hint' : ''}${hint && this.hint.kind === 'wrong' ? ' bad' : ''}`;
      const off = v === 2 ? [-9, 9] : [0];
      for (const o of off) { const dx = ed.horiz ? 0 : o, dy = ed.horiz ? o : 0; html += `<line class="${cls}" x1="${x1 + dx}" y1="${y1 + dy}" x2="${x2 + dx}" y2="${y2 + dy}"/>`; }
      html += `<line class="pt-hit" data-e="${ei}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;
    });
    if (this.gB._h !== html) { this.gB.innerHTML = html; this.gB._h = html; }
    this.isles.forEach((g, i) => {
      const st = e.state(i), cls = `pt-isl ${st}${i === this.sel ? ' sel' : ''}${i === this.cur ? ' cur' : ''}${this.hint && (e.edges[this.hint.edge].a === i || e.edges[this.hint.edge].b === i) ? ' hint' : ''}`;
      if (g.getAttribute('class') !== cls) g.setAttribute('class', cls);
    });
  }
  bump(i) { const g = this.isles[i]; g.classList.remove('shake'); void g.getBoundingClientRect(); g.classList.add('shake'); setTimeout(() => g.classList.remove('shake'), 420); }
  // ---------------------------------------------------------------- actions
  connect(a, b) {
    if (this.done || this.sh.paused) return;
    const e = this.eng, ei = e.edgeOf(a, b);
    if (ei < 0) { snd.nope(); this.bump(b); this.sh.msg('Queste due isole non si “vedono”: devono essere in linea retta, senza isole in mezzo.', '', 2200); return; }
    const r = e.cycle(ei);
    if (!r.ok) { snd.nope(); this.bump(a); this.bump(b); this.sh.msg('Un ponte ne incrocerebbe un altro.', 'bad', 1800); return; }
    this.hint = null; this.sel = -1;
    if (r.v === 0) snd.erase(); else snd.knock(r.v === 2 ? 1.2 : 1);
    this.render(); this.hud(); this.afterMove(ei);
  }
  cycleEdge(ei) {
    if (this.done || this.sh.paused) return;
    const r = this.eng.cycle(ei);
    if (!r.ok) { snd.nope(); this.sh.msg('Un ponte ne incrocerebbe un altro.', 'bad', 1800); return; }
    this.hint = null; snd.knock(r.v === 2 ? 1.2 : r.v ? 1 : 0.8); this.render(); this.hud(); this.afterMove(ei);
  }
  afterMove(ei) {
    const e = this.eng;
    if (e.solved) { this.win(); return; }
    this.save();
    if (e.complete && !e.connected()) this.sh.msg('Tutte le isole sono complete, ma non sono tutte unite: rivedi i ponti.', 'bad', 3200);
    else { const ed = e.edges[ei]; for (const i of [ed.a, ed.b]) if (e.state(i) === 'ok') { const g = this.isles[i]; g.classList.remove('pop'); void g.getBoundingClientRect(); g.classList.add('pop'); snd.note(); } }
  }
  select(i) {
    if (this.done || this.sh.paused) return;
    this.cur = i;
    if (this.sel >= 0 && this.sel !== i) { const a = this.sel; if (this.eng.edgeOf(a, i) >= 0) { this.connect(a, i); return; } }
    this.sel = this.sel === i ? -1 : i; snd.select(); this.render();
  }
  undo() { if (this.done || this.sh.paused) return; const ei = this.eng.undo(); if (ei === null) { snd.nope(); return; } this.hint = null; snd.erase(); this.render(); this.hud(); this.save(); }
  clearAll() { if (this.done || this.sh.paused || !this.eng.v.some((x) => x)) return; this.eng.reset(); this.hint = null; this.sel = -1; snd.erase(); this.render(); this.hud(); this.save(); this.sh.msg('Ponti tolti: con «Annulla» tornano.', '', 2200); }
  giveHint() {
    if (this.done || this.sh.paused) return;
    const h = this.eng.hint(); if (!h) return;
    this.hints++; this.hint = h; this.cur = this.eng.edges[h.edge].a; snd.sparkle(2); this.render(); this.hud(); this.sh.msg(h.text, 'tip', 4200); this.save();
  }
  save() {
    if (this.done) return; const P = this.o.params;
    this.o.onSave?.({ ...this.eng.save(), kind: P.kind, size: this.S.id, seed: P.seed, key: P.key, time: Math.round(this.clock.sec), hints: this.hints });
  }
  // for the browser test: the next solution bridge to build (isle indices) and where an island is on screen
  nextMove() { const e = this.eng; const ei = e.P.sol.findIndex((x, i) => x > e.v[i]); return ei < 0 ? null : { edge: ei, a: e.edges[ei].a, b: e.edges[ei].b }; }
  screenOf(i) { const r = this.isles[i].getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }
  win() {
    this.done = true; this.o.onSave?.(null); this.clock.stop(); clearInterval(this.tick); this.sh.end(); this.hint = null; this.sel = -1; this.render(); snd.sparkle(3);
    this.isles.forEach((g, i) => { g.style.setProperty('--d', `${i * 45}ms`); g.classList.add('winw'); });
    setTimeout(() => this.sh.fx.confetti(140), 250);
    const stars = this.hints === 0 ? 3 : this.hints <= 2 ? 2 : 1;
    setTimeout(() => this.o.onEnd({ win: true, size: this.S.id, time: this.clock.sec, hints: this.hints, stars, moves: this.eng.moves, islands: this.eng.isl.length, daily: !!this.o.params.daily }), 1100);
  }
  // ---------------------------------------------------------------- pointer input
  // the island under the finger, or the nearest one within reach: on a phone the big maps have small circles
  islOf(ev) {
    const r = this.svg.getBoundingClientRect(), e = this.eng, cs = r.width / e.cols; let best = -1, bd = Math.max(cs * 0.62, 16);
    e.isl.forEach((s, i) => { const d = Math.hypot(r.left + (s.c + 0.5) * cs - ev.clientX, r.top + (s.r + 0.5) * cs - ev.clientY); if (d < bd) { bd = d; best = i; } });
    return best;
  }
  // the island a drag from `i` points to: its neighbour in the direction the finger has moved
  aim(d, ev) {
    const dx = ev.clientX - d.x, dy = ev.clientY - d.y, ax = Math.abs(dx), ay = Math.abs(dy);
    if (Math.max(ax, ay) < Math.max(14, this.svg.getBoundingClientRect().width / this.eng.cols * 0.55) || Math.max(ax, ay) < Math.min(ax, ay) * 1.4) return -1;
    return this.eng.toward(d.i, ax > ay ? Math.sign(dx) : 0, ax > ay ? 0 : Math.sign(dy));
  }
  down(ev) {
    if (this.done || this.sh.paused) return;
    if (ev.pointerType === 'mouse' && ev.button !== 0) return;
    this.endDrag();
    const i = this.islOf(ev), h = ev.target.closest?.('.pt-hit');
    if (i >= 0) { this.drag = { i, x: ev.clientX, y: ev.clientY, to: -1 }; ev.preventDefault(); }
    else if (h) { this.cycleEdge(+h.dataset.e); }
    else if (this.sel >= 0) { this.sel = -1; this.render(); }
  }
  move(ev) {
    const d = this.drag; if (!d) return;
    d.to = this.aim(d, ev);
    this.aimEl.classList.toggle('on', d.to >= 0);
    if (d.to >= 0) { const [x1, y1] = this.center(d.i), [x2, y2] = this.center(d.to); for (const [k, v] of Object.entries({ x1, y1, x2, y2 })) this.aimEl.setAttribute(k, v); }
  }
  endDrag() { this.drag = null; this.aimEl.classList.remove('on'); }
  up(ev) {
    const d = this.drag; if (!d) return; this.endDrag();
    if (this.done || this.sh.paused) return;
    const j = this.islOf(ev);
    if (j === d.i) { this.select(j); return; }
    const to = j >= 0 && this.eng.edgeOf(d.i, j) >= 0 ? j : this.aim(d, ev);
    if (to >= 0) { this.cur = to; this.connect(d.i, to); } else if (j >= 0) this.connect(d.i, j);
  }
  // ---------------------------------------------------------------- keyboard and gamepad
  step(dx, dy) {
    const e = this.eng, c = e.isl[this.cur]; let best = -1, bs = 1e9;
    e.isl.forEach((s, i) => { if (i === this.cur) return; const mx = (s.c - c.c) * dx + (s.r - c.r) * dy; if (mx <= 0) return; const off = Math.abs((s.c - c.c) * dy) + Math.abs((s.r - c.r) * dx); const sc = mx + off * 2.5; if (sc < bs) { bs = sc; best = i; } });
    return best;
  }
  move2(dx, dy, bridge) {
    const e = this.eng;
    if (bridge) { const j = this.step(dx, dy); if (j >= 0 && e.edgeOf(this.cur, j) >= 0) this.connect(this.cur, j); else { snd.nope(); } return; }
    const j = this.step(dx, dy); if (j >= 0) { this.cur = j; snd.select(); this.render(); } else snd.nope();
  }
  onKey(e) {
    if (this.done) return;
    const k = e.key;
    if (k === 'Escape' || k === 'p' || k === 'P') { e.preventDefault(); this.sh.pause(!this.sh.paused); return; }
    if (this.sh.paused) return;
    const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (arrows[k]) { e.preventDefault(); this.move2(...arrows[k], e.shiftKey); return; }
    if (k === ' ' || k === 'Enter') { e.preventDefault(); this.select(this.cur); return; }
    if (k === 'z' || k === 'Z') { e.preventDefault(); this.undo(); return; }
    if (k === 'h' || k === 'H') { e.preventDefault(); this.giveHint(); }
  }
  pad(b, down) {
    if (!down || this.done) return;
    if (b === 'start') { this.sh.pause(!this.sh.paused); return; }
    if (this.sh.paused) return;
    const dirs = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };
    if (dirs[b]) { this.move2(...dirs[b], false); return; }
    if (b === 'a') this.select(this.cur);
    else if (b === 'b') { this.sel = -1; this.render(); }
    else if (b === 'x') this.undo();
    else if (b === 'y') this.giveHint();
  }
  onPause(on) { if (on) this.clock.stop(); else if (!this.done) this.clock.start(); this.endDrag(); this.o.onPause?.(on); this.save(); }
  togglePause(on) { this.sh.pause(on); }
  destroy() { clearInterval(this.tick); window.removeEventListener('pointerup', this.onUp); window.removeEventListener('pointermove', this.onMove); window.removeEventListener('pointercancel', this.onCancel); this.unpad?.(); this.sh.destroy(); if (window.__rompicapo === this) window.__rompicapo = null; }
}
