// Tavolo Baso · Mulino (nine men's morris) — vs the computer (alpha-beta in the worker), two players on one
// device, or online. Place the nine men, then slide them (fly with three); close a mill and take an enemy man.
// Tap a point: an empty one while placing, a man then its destination while moving, then the man to take.
import { startMulino, play as muPlay, undo as muUndo, legalMoves, status, replay, moveKey, parseMove, phaseOf, onBoard, millsAt, moveText, ptName, sameMove, MULINO_LEVELS } from '../mulino/core.js';
import { think, cancelThinking } from '../ai-client.js';
import { Shell, snd } from './shell.js';
import { makeView, award, resultCard, pauseCard, keep, resumed } from './common.js';
import { CellOverlay } from '../view/overlay.js';
import { NetPlay } from './netplay.js';

const WHY = { uomini: ['ha meno di tre uomini', 'hai meno di tre uomini'], bloccato: ['non può più muovere', 'non puoi più muovere'], ripetizione: 'stessa posizione per tre volte', stallo: 'nessuna presa da troppe mosse' };
export class MulinoGame {
  constructor(root, cfg, { onExit, room }) {
    this.cfg = cfg; this.onExit = onExit;
    const res = resumed(cfg);
    if (cfg.mode === 'online' && !room) throw new Error('Stanza online non disponibile');
    this.s = startMulino(); this.over = null; this.busy = false; this.hint = []; this.cur = -1; this.sel = -1; this.pend = null; this.last = [];
    this.level = cfg.level ?? 1;
    const first = cfg.first === 0 ? (Math.random() < 0.5 ? 1 : 2) : cfg.first || 1;
    this.me = cfg.mode === '2p' ? 1 : first === 1 ? 1 : 2;
    this.humans = cfg.mode === '2p' ? { 1: true, 2: true } : { [this.me]: true, [3 - this.me]: false };
    if (cfg.mode === 'online') { this.net = new NetPlay(this, room, cfg); this.me = this.net.myC + 1; this.humans = { [this.me]: true, [3 - this.me]: false }; }
    if (res && !this.net) { const r = replay(res.moves); if (r && !status(r).over) { this.s = r; const lm = parseMove(res.moves[res.moves.length - 1] || ''); this.last = lm ? [lm.to] : []; if (res.me && cfg.mode === 'cpu') { this.me = res.me; this.humans = { [res.me]: true, [3 - res.me]: false }; } } }
    const tools = this.net ? [{ id: 'pause', ic: 'pause', label: 'Menu' }]
      : [{ id: 'pause', ic: 'pause', label: 'Menu' }, { id: 'undo', ic: 'left', label: 'Annulla', key: 'u' }, { id: 'hint', ic: 'bulb', label: 'Suggerimento', key: 'h' }];
    this.shell = new Shell(root, { game: 'mulino', accent: '#c9803a', flat: !!cfg.flat && cfg.mode === '2p', tools, side: '<div class="tv-side-h">Partita</div><ol class="tv-moves"></ol><div class="tv-side-f"></div>', onTool: (id) => this.tool(id), onPause: () => this.pause() });
    this.movesEl = this.shell.sideEl.querySelector('.tv-moves'); this.sideF = this.shell.sideEl.querySelector('.tv-side-f');
    window.__tavolo = this;
  }
  async start() {
    const S = this.shell, opts = { theme: S.theme, set: S.set, flat: S.flat };
    this.view = await makeView(S, 'mulino', async (stage) => { const { Mulino3D } = await import('../view/mulino3d.js'); return new Mulino3D(stage, opts); }, async (c) => { const { Mulino2D } = await import('../view/mulino2d.js'); return new Mulino2D(c, opts); });
    if (!this.shell) return;
    this.overlay = new CellOverlay(S.stageEl, {
      onActivate: (id) => this.tap(+id), onFocus: (id) => { this.cur = id == null ? -1 : +id; this.marks(); },
      label: (id) => { const v = this.s.pts[+id]; return `Punto ${ptName(+id)}${v ? `, uomo del giocatore ${v}` : ''}`; }, cls: 'pts',
    });
    this.view.onLayout = () => this.overlay.update(this.view.quads());
    this.view.onLayout();
    this.view.setMen(this.s.pts, { instant: true }); this.refresh(); this.marks();
    requestAnimationFrame(() => this.overlay?.focus('1'));
    this.net?.ready();
    this.maybeCPU();
  }
  turnHuman() { return !this.over && !this.busy && this.humans[this.s.turn]; }
  movesFrom(i) { return legalMoves(this.s).filter((m) => m.from === i); }
  marks() {
    if (!this.view) return;
    const m = { last: this.last, hint: this.hint, cursor: this.cur >= 0 ? this.cur : null };
    if (this.turnHuman()) {
      if (this.pend) m.take = [...this.pend.takes];
      else if (this.sel >= 0) { m.sel = this.sel; m.targets = [...new Set(this.movesFrom(this.sel).map((x) => x.to))]; }
    }
    this.view.setMarks(m);
  }
  async tap(i) {
    if (!this.turnHuman()) { if (this.busy && !this.over) this.shell.msg('Aspetta il tuo turno'); return; }
    const s = this.s, p = s.turn, legal = legalMoves(s), ph = phaseOf(s, p);
    if (this.pend) {
      if (!this.pend.takes.has(i)) { snd('bad'); this.shell.msg(s.pts[i] === 3 - p ? 'Quell’uomo è in un mulino: scegline un altro' : 'Tocca un uomo avversario da togliere', 'bad'); return; }
      return this.commit({ from: this.pend.from, to: this.pend.to, take: i });
    }
    let from = -1, to = i;
    if (ph !== 'place') {
      if (s.pts[i] === p) { // pick a man (or change the pick)
        if (!this.movesFrom(i).length) { snd('bad'); this.shell.msg('Quest’uomo è bloccato', 'bad'); return; }
        this.sel = this.sel === i ? -1 : i; snd('click'); this.marks(); return;
      }
      if (this.sel < 0) { snd('bad'); this.shell.msg(s.pts[i] ? 'Scegli prima uno dei tuoi uomini' : ph === 'fly' ? 'Tocca uno dei tuoi uomini: con tre puoi volare' : 'Tocca uno dei tuoi uomini, poi dove spostarlo', 'bad'); return; }
      from = this.sel;
    } else if (s.pts[i]) { snd('bad'); this.shell.msg('Punto occupato', 'bad'); return; }
    const opts = legal.filter((m) => m.from === from && m.to === to);
    if (!opts.length) { snd('bad'); this.shell.msg(s.pts[i] ? 'Punto occupato' : ph === 'fly' ? 'Mossa non valida' : 'Si muove solo lungo le linee, di un punto', 'bad'); return; }
    if (opts[0].take < 0) return this.commit(opts[0]);
    // a mill: show the man at its new place, then ask which enemy man to take
    this.pend = { from, to, takes: new Set(opts.map((m) => m.take)) };
    this.sel = -1; this.busy = true;
    const pv = s.pts.slice(); if (from >= 0) pv[from] = 0; pv[to] = p;
    snd('whoosh'); await this.view.setMen(pv, { from, to }); if (!this.shell) return;
    this.busy = false; snd('ok'); this.shell.msg('Mulino! Tocca un uomo avversario da togliere', 'big', 3000);
    this.view.setWin(millsAt(pv, to).flat()); this.marks(); this.refresh();
  }
  async commit(m) {
    this.pend = null; this.sel = -1; this.view.setWin(null);
    if (this.net) { if (this.net.ended) return; await this.net.playLocal(moveKey(m), () => this.play(m, false, true)); return; }
    await this.play(m);
  }
  // online: the host's move list (src/tavolo/play/netplay.js); end: { resign: colour }
  async netSync(moves, end) {
    const loc = this.s.moves;
    const prefix = loc.length <= moves.length && loc.every((c, i) => c === moves[i]);
    if (!prefix) {
      this.s = replay(moves) || startMulino(); this.over = null; this.busy = false; this.pend = null; this.sel = -1; this.hint = []; this.view.setWin(null);
      const lm = moves.length ? parseMove(moves[moves.length - 1]) : null; this.last = lm ? [lm.to] : [];
      this.view.setMen(this.s.pts, { instant: true }); this.refresh(); this.marks();
      const st = status(this.s); if (st.over) this.finish(st);
    } else for (let i = loc.length; i < moves.length; i++) { if (!this.shell || this.over) return; await this.play(parseMove(moves[i]), true, true); }
    if (end?.resign != null && !this.over && this.shell) this.finish({ over: true, winner: 2 - end.resign, why: 'abbandono' });
  }
  async play(m, cpu = false, fromNet = false) {
    void fromNet;
    const p = this.s.turn; if (!legalMoves(this.s).some((x) => sameMove(x, m))) return;
    muPlay(this.s, m); this.save();
    this.hint = []; this.busy = true; this.last = m.from >= 0 ? [m.from, m.to] : [m.to]; this.marks(); this.refresh();
    snd('whoosh');
    const mill = m.take >= 0 ? millsAt(this.s.pts, m.to).flat() : null;
    if (mill && (cpu || this.net)) { this.view.setWin(mill); }
    await this.view.setMen(this.s.pts, { from: m.from, to: m.to, take: m.take }); if (!this.shell) return;
    snd(m.take >= 0 ? 'ok' : 'click');
    if (m.take >= 0 && (cpu || this.net) && !this.over) this.shell.msg(`${this.nameOf(p)} chiude un mulino e toglie ${ptName(m.take)}`, '', 2200);
    this.busy = false;
    if (mill) setTimeout(() => { if (this.shell && !this.pend) this.view.setWin(null); }, 900);
    const st = status(this.s);
    this.refresh(); this.marks(); this.overlay.relabel();
    if (st.over) { this.finish(st); return; }
    this.maybeCPU();
  }
  async maybeCPU() {
    if (this.net || this.over || this.humans[this.s.turn] || this.busy) return;
    this.busy = true; this.shell.thinking(true); this.refresh(); this.marks();
    const gen = this.gen = (this.gen || 0) + 1;
    let key = null;
    try { key = await think({ kind: 'mulino', pts: Array.from(this.s.pts), turn: this.s.turn, hand: this.s.hand, quiet: this.s.quiet, seen: Array.from(this.s.seen), level: this.level }, 450); } catch (e) { console.error(e); }
    if (gen !== this.gen || !this.shell) return;
    this.shell.thinking(false); this.busy = false;
    let m = key && parseMove(key);
    if (!m || !legalMoves(this.s).some((x) => sameMove(x, m))) m = legalMoves(this.s)[0];
    await this.play(m, true);
  }
  async tool(id) {
    if (id === 'pause') return this.pause();
    if (id === 'undo') return this.undo();
    if (id === 'hint') {
      if (!this.turnHuman() || this.net || this.pend) return;
      this.busy = true; this.shell.thinking(true); const gen = this.gen = (this.gen || 0) + 1; let key = null;
      try { key = await think({ kind: 'mulino', pts: Array.from(this.s.pts), turn: this.s.turn, hand: this.s.hand, quiet: this.s.quiet, seen: Array.from(this.s.seen), hint: true }, 200); } catch {}
      if (gen !== this.gen || !this.shell) return;
      this.busy = false; this.shell.thinking(false);
      const m = key && parseMove(key);
      if (m) { this.hint = m.from >= 0 ? [m.from, m.to] : [m.to]; this.shell.msg(`Suggerimento: ${moveText(key)}`); this.marks(); }
    }
  }
  undo() {
    if (this.pend) { this.pend = null; this.view.setWin(null); this.view.setMen(this.s.pts, { instant: true }); this.refresh(); this.marks(); snd('back'); return; } // the mill is not played yet: only put the man back
    if (!this.s.hist.length) return;
    cancelThinking(); this.gen = (this.gen || 0) + 1; this.busy = false; this.pend = null; this.sel = -1; this.shell.thinking(false); this.shell.closeDialog(); this.view.setWin(null);
    if (this.cfg.mode === '2p') muUndo(this.s);
    else while (this.s.hist.length) { const h = this.s.hist[this.s.hist.length - 1]; muUndo(this.s); if (this.humans[h.p]) break; }
    this.over = null; this.save(); this.hint = [];
    const lm = this.s.moves.length ? parseMove(this.s.moves[this.s.moves.length - 1]) : null; this.last = lm ? (lm.from >= 0 ? [lm.from, lm.to] : [lm.to]) : [];
    this.view.setMen(this.s.pts, { instant: true }); this.refresh(); this.marks(); snd('back');
    this.maybeCPU();
  }
  nameOf(p) {
    if (this.net) return this.net.name(p - 1);
    return this.cfg.mode === '2p' ? `Giocatore ${p}` : this.humans[p] ? 'Tu' : 'Il computer';
  }
  refresh() {
    const S = this.shell, s = this.s;
    for (const p of [1, 2]) {
      const human = this.humans[p], turn = !this.over && s.turn === p, ph = phaseOf(s, p);
      const name = this.net ? this.net.name(p - 1) : this.cfg.mode === '2p' ? `Giocatore ${p}` : human ? 'Tu' : `Computer · ${MULINO_LEVELS[this.level].name}`;
      const act = turn ? (this.pend ? 'togli un uomo' : ph === 'fly' ? 'vola!' : ph === 'place' ? 'posa un uomo' : 'muovi un uomo') : '';
      const sub = this.net && turn ? this.net.sub(p - 1, true) : turn ? (this.busy && !human ? 'sta pensando…' : human ? `tocca a te · ${act}` : 'tocca al computer') : (p === 1 ? 'inizia' : 'secondo');
      const seat = this.cfg.mode === '2p' ? (p === 1 ? 0 : 1) : (p === this.me ? 0 : 1);
      S.seat(seat, { name, sub, color: S.set.discs[p - 1], active: turn, extra: `<em class="tv-cnt" title="uomini da posare + in gioco">${s.hand[p] ? `${s.hand[p]}+` : ''}${onBoard(s, p)}</em>` });
    }
    this.movesEl.innerHTML = s.moves.length ? s.moves.map((k, i) => `<li><span>${i + 1}.</span><b class="${i === s.moves.length - 1 ? 'cur' : ''}">${moveText(k)}</b></li>`).join('') : '<li class="tv-empty">Posa il primo uomo.</li>';
    this.movesEl.scrollTop = 1e6; this.movesEl.scrollLeft = 1e6;
    this.sideF.innerHTML = `<p class="tv-note">${this.net ? this.net.note() : this.cfg.mode === '2p' ? 'Due giocatori' : `Contro il computer · ${MULINO_LEVELS[this.level].name}`}<br>Da posare ${s.hand[1]}+${s.hand[2]} · in gioco ${onBoard(s, 1)}+${onBoard(s, 2)}</p>`;
    S.enableTool('undo', s.hist.length > 0);
  }
  save() { keep('mulino', this.cfg, this.over, this.s.moves, { me: this.me }); }
  finish(st) {
    this.over = st; this.save(); this.gen = (this.gen || 0) + 1; cancelThinking(); this.busy = false; this.pend = null; this.sel = -1; this.shell.thinking(false);
    this.hint = []; this.marks(); this.refresh();
    let title, outcome;
    if (this.net) { outcome = this.net.outcome(st.winner ? st.winner - 1 : -1); title = st.why === 'abbandono' ? (outcome === 'win' ? `${this.net.oppName} abbandona: hai vinto!` : 'Hai abbandonato') : this.net.title(outcome); }
    else if (this.cfg.mode === '2p') { outcome = '2p'; title = st.winner ? `Vince il giocatore ${st.winner}` : 'Pareggio'; }
    else { outcome = !st.winner ? 'draw' : st.winner === this.me ? 'win' : 'loss'; title = outcome === 'win' ? 'Hai vinto!' : outcome === 'loss' ? 'Ha vinto il computer' : 'Pareggio'; }
    const loser = st.winner ? 3 - st.winner : 0;
    const why = st.why === 'abbandono' ? 'Abbandono' : st.winner ? `${this.nameOf(loser)} ${WHY[st.why][this.nameOf(loser) === 'Tu' ? 1 : 0]}`.replace(/^Tu /, '') : WHY[st.why] ? `Pareggio: ${WHY[st.why]}` : '';
    const r = award('mulino', outcome, { level: this.level, mode: this.cfg.mode === '2p' || this.net ? '2p' : 'cpu' });
    snd(outcome === 'win' || outcome === '2p' ? 'win' : outcome === 'loss' ? 'bad' : 'ok');
    setTimeout(() => {
      if (!this.shell) return;
      this.shell.dialog(resultCard({ title, sub: `${why} · ${this.s.moves.length} mosse`, coins: r.coins, record: r.record, buttons: [{ id: 'again', label: 'Rivincita', ic: 'replay', primary: true }, { id: 'look', label: 'Guarda la tavola', ic: 'eye' }, { id: 'menu', label: 'Menu Tavolo', ic: 'left', ghost: true }] }),
        { again: () => (this.net ? (this.shell.closeDialog(), this.net.rematch()) : this.onExit('again')), look: () => this.shell.closeDialog(), menu: () => this.onExit('menu') }, { cancel: () => this.shell.closeDialog() });
    }, 1100);
  }
  pause() {
    if (this.net) return this.net.pause();
    this.shell.dialog(pauseCard({ lines: [`${this.cfg.mode === '2p' ? 'Partita a due' : `Contro il computer · ${MULINO_LEVELS[this.level].name}`} · ${this.s.moves.length} mosse`],
      buttons: [{ id: 'resume', label: 'Riprendi', ic: 'play', primary: true }, { id: 'restart', label: 'Ricomincia', ic: 'replay' }, { id: 'menu', label: 'Esci al menu', ic: 'left', ghost: true }] }), {
      resume: () => this.shell.closeDialog(), restart: () => this.onExit('again'), menu: () => this.onExit('menu'),
    }, { cancel: () => this.shell.closeDialog() });
  }
  state() { const s = this.s; return { moves: s.moves.slice(), turn: s.turn, over: this.over, busy: this.busy, me: this.me, pts: Array.from(s.pts), hand: s.hand.slice(), phase: phaseOf(s), legal: legalMoves(s).map(moveKey), pending: !!this.pend, online: !!this.net, myTurn: this.net ? this.net.myTurn && this.turnHuman() : undefined }; }
  dispose() {
    this.gen = (this.gen || 0) + 1; cancelThinking(); this.net?.dispose();
    this.overlay?.dispose(); this.view?.stage?.dispose ? this.view.stage.dispose() : this.view?.dispose?.();
    this.shell?.dispose(); this.shell = null;
    if (window.__tavolo === this) window.__tavolo = null;
  }
}
