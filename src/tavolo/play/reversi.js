// Tavolo Baso · Reversi — vs the computer (alpha-beta in the worker), two players on one device, or online.
// Tap/click a square (dots show the legal ones), arrows + Enter, or the controller. A player with no move
// passes by itself (announced); the game ends when nobody can move.
import { newReversi, play as rvPlay, undo as rvUndo, legalMoves, status, count, replay, sqName, REVERSI_LEVELS, flipsAt } from '../reversi/core.js';
import { think, cancelThinking } from '../ai-client.js';
import { Shell, snd } from './shell.js';
import { makeView, award, resultCard, pauseCard, keep, resumed } from './common.js';
import { CellOverlay } from '../view/overlay.js';
import { tvLoad, tvSave } from '../store.js';
import { NetPlay } from './netplay.js';

const sqOf = (id) => { const [x, y] = id.split(',').map(Number); return y * 8 + x; };
export class ReversiGame {
  constructor(root, cfg, { onExit, room }) {
    this.cfg = cfg; this.onExit = onExit;
    const res = resumed(cfg);
    if (cfg.mode === 'online' && !room) throw new Error('Stanza online non disponibile');
    this.s = newReversi(); this.over = null; this.busy = false; this.hint = -1; this.cur = -1; this.last = -1;
    this.level = cfg.level ?? 1;
    const first = cfg.first === 0 ? (Math.random() < 0.5 ? 1 : 2) : cfg.first || 1;
    this.me = cfg.mode === '2p' ? 1 : first === 1 ? 1 : 2;
    this.humans = cfg.mode === '2p' ? { 1: true, 2: true } : { [this.me]: true, [3 - this.me]: false };
    if (cfg.mode === 'online') { this.net = new NetPlay(this, room, cfg); this.me = this.net.myC + 1; this.humans = { [this.me]: true, [3 - this.me]: false }; }
    if (res && !this.net) { const r = replay(res.moves); if (r && !status(r).over) { this.s = r; this.last = r.moves[r.moves.length - 1] ?? -1; if (res.me && cfg.mode === 'cpu') { this.me = res.me; this.humans = { [res.me]: true, [3 - res.me]: false }; } } }
    this.dots = cfg.dots !== false;
    const tools = this.net ? [{ id: 'pause', ic: 'pause', label: 'Menu' }, { id: 'dots', ic: 'eye', label: 'Mosse', key: 'm' }]
      : [{ id: 'pause', ic: 'pause', label: 'Menu' }, { id: 'undo', ic: 'left', label: 'Annulla', key: 'u' }, { id: 'hint', ic: 'bulb', label: 'Suggerimento', key: 'h' }, { id: 'dots', ic: 'eye', label: 'Mosse', key: 'm' }];
    this.shell = new Shell(root, { game: 'reversi', accent: '#2e9b55', flat: !!cfg.flat && cfg.mode === '2p', tools, side: '<div class="tv-side-h">Partita</div><ol class="tv-moves"></ol><div class="tv-side-f"></div>', onTool: (id) => this.tool(id), onPause: () => this.pause() });
    this.movesEl = this.shell.sideEl.querySelector('.tv-moves'); this.sideF = this.shell.sideEl.querySelector('.tv-side-f');
    window.__tavolo = this;
  }
  async start() {
    const S = this.shell, opts = { theme: S.theme, set: S.set, flat: S.flat };
    this.view = await makeView(S, 'reversi', async (stage) => { const { Reversi3D } = await import('../view/reversi3d.js'); return new Reversi3D(stage, opts); }, async (c) => { const { Reversi2D } = await import('../view/reversi2d.js'); return new Reversi2D(c, opts); });
    if (!this.shell) return;
    this.overlay = new CellOverlay(S.stageEl, {
      onActivate: (id) => this.tap(sqOf(id)), onFocus: (id) => { this.cur = id == null ? -1 : sqOf(id); this.marks(); },
      label: (id) => { const sq = sqOf(id), v = this.s.b[sq]; return `${sqName(sq)}${v ? `, disco del giocatore ${v}` : this.legalSet().has(sq) ? ', mossa possibile' : ''}`; }, cls: 'sq',
    });
    this.view.onLayout = () => this.overlay.update(this.view.quads());
    this.view.onLayout();
    this.view.setBoard(this.s.b, { instant: true }); this.refresh(); this.marks();
    requestAnimationFrame(() => this.overlay?.focus('3,2'));
    this.net?.ready();
    this.maybeCPU();
  }
  legalSet() { return this.over ? new Set() : new Set(legalMoves(this.s)); }
  turnHuman() { return !this.over && !this.busy && this.humans[this.s.turn]; }
  marks() {
    if (!this.view) return;
    const show = this.dots && this.turnHuman();
    this.view.setMarks({ moves: show ? legalMoves(this.s) : [], mine: this.s.turn, last: this.last, hint: this.hint, cursor: this.cur >= 0 ? this.cur : null });
  }
  async tap(sq) {
    if (!this.turnHuman()) { if (this.busy && !this.over) this.shell.msg('Aspetta il tuo turno'); return; }
    if (!flipsAt(this.s.b, sq, this.s.turn).length) { snd('bad'); this.shell.msg(this.s.b[sq] ? 'Casa occupata' : 'Mossa non valida: devi chiudere almeno un disco avversario', 'bad'); return; }
    if (this.net) { if (this.net.ended) return; await this.net.playLocal(sq, () => this.play(sq, false, true)); return; }
    await this.play(sq);
  }
  // online: the host's move list (src/tavolo/play/netplay.js); end: { resign: colour }
  async netSync(moves, end) {
    const loc = this.s.moves;
    const prefix = loc.length <= moves.length && loc.every((c, i) => c === moves[i]);
    if (!prefix) {
      this.s = replay(moves) || newReversi(); this.over = null; this.busy = false; this.hint = -1; this.last = moves.length ? moves[moves.length - 1] : -1;
      this.view.setBoard(this.s.b, { instant: true }); this.refresh(); this.marks();
      const st = status(this.s); if (st.over) this.finish(st);
    } else for (let i = loc.length; i < moves.length; i++) { if (!this.shell || this.over) return; await this.play(moves[i], true, true); }
    if (end?.resign != null && !this.over && this.shell) this.finish({ over: true, winner: 2 - end.resign, why: 'abbandono', score: count(this.s) });
  }
  async play(sq, cpu = false, fromNet = false) {
    void fromNet;
    const who = this.s.turn, r = rvPlay(this.s, sq);
    if (!r) return;
    this.save(); this.hint = -1; this.last = sq; this.busy = true; this.marks(); this.refresh();
    snd('whoosh');
    await this.view.setBoard(this.s.b, { from: sq, flips: r.flips }); if (!this.shell) return;
    snd('click');
    this.busy = false;
    const st = status(this.s);
    this.refresh(); this.marks(); this.overlay.relabel();
    if (st.over) { this.finish(st); return; }
    if (r.pass) { snd('ok'); this.shell.msg(`${this.nameOf(r.pass)} non ha mosse e passa: tocca ancora a ${this.nameOf(who)}`, 'big', 2800); }
    void cpu;
    this.maybeCPU();
  }
  async maybeCPU() {
    if (this.net || this.over || this.humans[this.s.turn] || this.busy) return;
    this.busy = true; this.shell.thinking(true); this.refresh(); this.marks();
    const gen = this.gen = (this.gen || 0) + 1;
    let sq = -1;
    try { sq = await think({ kind: 'reversi', b: Array.from(this.s.b), turn: this.s.turn, level: this.level }, 450); } catch (e) { console.error(e); }
    if (gen !== this.gen || !this.shell) return;
    this.shell.thinking(false); this.busy = false;
    if (sq < 0 || !flipsAt(this.s.b, sq, this.s.turn).length) sq = legalMoves(this.s)[0];
    await this.play(sq, true);
  }
  async tool(id) {
    if (id === 'pause') return this.pause();
    if (id === 'undo') return this.undo();
    if (id === 'dots') { this.dots = !this.dots; const d = tvLoad(); d.opts.reversi.dots = this.dots; tvSave(d); this.shell.msg(this.dots ? 'Mosse possibili: sì' : 'Mosse possibili: nascoste'); this.marks(); return; }
    if (id === 'hint') {
      if (!this.turnHuman() || this.net) return;
      this.busy = true; this.shell.thinking(true); const gen = this.gen = (this.gen || 0) + 1; let sq = -1;
      try { sq = await think({ kind: 'reversi', b: Array.from(this.s.b), turn: this.s.turn, hint: true }, 200); } catch {}
      if (gen !== this.gen || !this.shell) return;
      this.busy = false; this.shell.thinking(false);
      if (sq >= 0) { this.hint = sq; this.shell.msg(`Suggerimento: ${sqName(sq)}`); this.marks(); }
    }
  }
  undo() {
    if (!this.s.hist.length) return;
    cancelThinking(); this.gen = (this.gen || 0) + 1; this.busy = false; this.shell.thinking(false); this.shell.closeDialog();
    if (this.cfg.mode === '2p') rvUndo(this.s);
    else while (this.s.hist.length) { const h = this.s.hist[this.s.hist.length - 1]; rvUndo(this.s); if (this.humans[h.p]) break; }
    this.over = null; this.save(); this.hint = -1; this.last = this.s.moves.length ? this.s.moves[this.s.moves.length - 1] : -1;
    this.view.setBoard(this.s.b, { instant: true }); this.refresh(); this.marks(); snd('back');
    this.maybeCPU();
  }
  nameOf(p) {
    if (this.net) return this.net.name(p - 1);
    return this.cfg.mode === '2p' ? `Giocatore ${p}` : this.humans[p] ? 'Tu' : 'Il computer';
  }
  refresh() {
    const S = this.shell, [n1, n2] = count(this.s), cnt = { 1: n1, 2: n2 };
    for (const p of [1, 2]) {
      const human = this.humans[p], turn = !this.over && this.s.turn === p;
      const name = this.net ? this.net.name(p - 1) : this.cfg.mode === '2p' ? `Giocatore ${p}` : human ? 'Tu' : `Computer · ${REVERSI_LEVELS[this.level].name}`;
      const sub = this.net && turn ? this.net.sub(p - 1, true) : turn ? (this.busy && !human ? 'sta pensando…' : human ? 'tocca a te' : 'tocca al computer') : (p === 1 ? 'inizia' : 'secondo');
      const seat = this.cfg.mode === '2p' ? (p === 1 ? 0 : 1) : (p === this.me ? 0 : 1);
      S.seat(seat, { name, sub, color: S.set.discs[p - 1], active: turn, extra: `<em class="tv-cnt">${cnt[p]}</em>` });
    }
    const passAt = new Set(this.s.passes);
    const items = [];
    this.s.moves.forEach((sq, i) => { items.push(`<li><span>${i + 1}.</span><b class="${i === this.s.moves.length - 1 && !passAt.has(i + 1) ? 'cur' : ''}">${sqName(sq)}</b></li>`); if (passAt.has(i + 1)) items.push('<li><span>·</span><b class="cur">passa</b></li>'); });
    this.movesEl.innerHTML = items.length ? items.join('') : '<li class="tv-empty">Posa il primo disco.</li>';
    this.movesEl.scrollTop = 1e6; this.movesEl.scrollLeft = 1e6;
    this.sideF.innerHTML = `<p class="tv-note">${this.net ? this.net.note() : this.cfg.mode === '2p' ? 'Due giocatori' : `Contro il computer · ${REVERSI_LEVELS[this.level].name}`} · ${this.nameOf(1).toLowerCase()} ${n1}, ${this.nameOf(2).toLowerCase()} ${n2}</p>`;
    S.enableTool('undo', this.s.hist.length > 0);
  }
  save() { keep('reversi', this.cfg, this.over, this.s.moves, { me: this.me }); }
  finish(st) {
    this.over = st; this.save(); this.gen = (this.gen || 0) + 1; cancelThinking(); this.busy = false; this.shell.thinking(false);
    this.hint = -1; this.marks(); this.refresh();
    const [a, b] = count(this.s), score = `${a} a ${b}`;
    let title, outcome;
    if (this.net) { outcome = this.net.outcome(st.winner ? st.winner - 1 : -1); title = st.why === 'abbandono' ? (outcome === 'win' ? `${this.net.oppName} abbandona: hai vinto!` : 'Hai abbandonato') : this.net.title(outcome); }
    else if (this.cfg.mode === '2p') { outcome = '2p'; title = st.winner ? `Vince il giocatore ${st.winner}` : 'Pareggio'; }
    else { outcome = !st.winner ? 'draw' : st.winner === this.me ? 'win' : 'loss'; title = outcome === 'win' ? 'Hai vinto!' : outcome === 'loss' ? 'Ha vinto il computer' : 'Pareggio'; }
    const r = award('reversi', outcome, { level: this.level, mode: this.cfg.mode === '2p' || this.net ? '2p' : 'cpu' });
    snd(outcome === 'win' || outcome === '2p' ? 'win' : outcome === 'loss' ? 'bad' : 'ok');
    setTimeout(() => {
      if (!this.shell) return;
      this.shell.dialog(resultCard({ title, sub: `${score} · ${this.s.moves.length} mosse`, coins: r.coins, record: r.record, buttons: [{ id: 'again', label: 'Rivincita', ic: 'replay', primary: true }, { id: 'look', label: 'Guarda la scacchiera', ic: 'eye' }, { id: 'menu', label: 'Menu Tavolo', ic: 'left', ghost: true }] }),
        { again: () => (this.net ? (this.shell.closeDialog(), this.net.rematch()) : this.onExit('again')), look: () => this.shell.closeDialog(), menu: () => this.onExit('menu') }, { cancel: () => this.shell.closeDialog() });
    }, 1100);
  }
  pause() {
    if (this.net) return this.net.pause();
    this.shell.dialog(pauseCard({ lines: [`${this.cfg.mode === '2p' ? 'Partita a due' : `Contro il computer · ${REVERSI_LEVELS[this.level].name}`} · ${this.s.moves.length} mosse`],
      buttons: [{ id: 'resume', label: 'Riprendi', ic: 'play', primary: true }, { id: 'restart', label: 'Ricomincia', ic: 'replay' }, { id: 'menu', label: 'Esci al menu', ic: 'left', ghost: true }] }), {
      resume: () => this.shell.closeDialog(), restart: () => this.onExit('again'), menu: () => this.onExit('menu'),
    }, { cancel: () => this.shell.closeDialog() });
  }
  state() { return { moves: this.s.moves.slice(), turn: this.s.turn, over: this.over, busy: this.busy, me: this.me, b: Array.from(this.s.b), legal: legalMoves(this.s), count: count(this.s), passes: this.s.passes.slice(), online: !!this.net, myTurn: this.net ? this.net.myTurn && this.turnHuman() : undefined }; }
  dispose() {
    this.gen = (this.gen || 0) + 1; cancelThinking(); this.net?.dispose();
    this.overlay?.dispose(); this.view?.stage?.dispose ? this.view.stage.dispose() : this.view?.dispose?.();
    this.shell?.dispose(); this.shell = null;
    if (window.__tavolo === this) window.__tavolo = null;
  }
}
