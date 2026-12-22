// Tavolo Baso · Backgammon — vs the computer (expectimax in the worker), two players on one device, or online.
// Tap the dice (or "Tira") to roll, tap a checker then where it goes (a point, the bar, the tray); a lone legal
// move plays itself. The doubling cube is optional. The game is the token list of src/tavolo/backgammon/core.js:
// that list is also what travels online (the host validates every token) and what the computer thinks about.
import { newGame, newToken, replay, play as bgPlay, legalSteps, legalTokens, canDouble, tokenOf, parseStep, undoStep, beforeTurn, status, stepText, pips, BG_LEVELS, cloneGame } from '../backgammon/core.js';
import { think, cancelThinking } from '../ai-client.js';
import { Shell, snd } from './shell.js';
import { makeView, award, resultCard, pauseCard, wait, keep, resumed } from './common.js';
import { CellOverlay } from '../view/overlay.js';
import { NetPlay } from './netplay.js';
import { esc } from '../../ui/dom.js';

const abs = (p, r) => (p === 1 ? r : 25 - r);
const cellFrom = (p, st) => (st.from === 25 ? `bar${p}` : String(abs(p, st.from)));
const cellTo = (p, st) => (st.to === 0 ? `off${p}` : String(abs(p, st.to)));
const KIND = { single: 'partita semplice', gammon: 'gammon (×2)', backgammon: 'backgammon (×3)', drop: 'il raddoppio non è accettato', abbandono: 'abbandono' };

export class BackgammonGame {
  constructor(root, cfg, { onExit, room }) {
    this.cfg = cfg; this.onExit = onExit;
    const res = resumed(cfg);
    if (cfg.mode === 'online' && !room) throw new Error('Stanza online non disponibile');
    this.level = cfg.level ?? 1; this.over = null; this.busy = false; this.hint = []; this.sel = null; this.cur = null; this.gen = 0;
    this.cube = cfg.mode === 'online' ? !!cfg.cube : cfg.cube !== false;
    this.s = null;
    if (cfg.mode === 'online') { this.net = new NetPlay(this, room, cfg, { init: () => ({ moves: [newToken(undefined, this.cube)], end: null }) }); this.me = this.net.myC + 1; this.humans = { [this.me]: true, [3 - this.me]: false }; }
    else {
      this.me = 1; this.humans = cfg.mode === '2p' ? { 1: true, 2: true } : { 1: true, 2: false };
      const old = res && replay(res.moves);
      this.s = old && !old.result ? old : newGame(newToken(undefined, this.cube));
      this.cube = this.s.cubeOn;
    }
    const tools = [{ id: 'pause', ic: 'pause', label: 'Menu' }, { id: 'roll', ic: 'play', label: 'Tira', key: 'r' }, ...(this.cube ? [{ id: 'double', ic: 'coin', label: 'Raddoppia', key: 'd' }] : []),
      ...(this.net ? [] : [{ id: 'undo', ic: 'left', label: 'Annulla', key: 'u' }, { id: 'hint', ic: 'bulb', label: 'Suggerimento', key: 'h' }])];
    this.shell = new Shell(root, { game: 'backgammon', accent: '#b5651d', flat: false, tools, side: '<div class="tv-side-h">Partita</div><ol class="tv-moves"></ol><div class="tv-side-f"></div>', onTool: (id) => this.tool(id), onPause: () => this.pause() });
    this.shell.use3d = false; // a backgammon board is flat: always drawn in 2D
    this.movesEl = this.shell.sideEl.querySelector('.tv-moves'); this.sideF = this.shell.sideEl.querySelector('.tv-side-f');
    window.__tavolo = this;
  }
  async start() {
    const S = this.shell, opts = { theme: S.theme, set: S.set };
    this.view = await makeView(S, 'backgammon', null, async (c) => { const { Backgammon2D } = await import('../view/backgammon2d.js'); return new Backgammon2D(c, opts); });
    if (!this.shell) return;
    this.view.setViewer(this.me);
    this.overlay = new CellOverlay(S.stageEl, {
      onActivate: (id) => this.tap(id), onFocus: (id) => { this.cur = id; this.marks(); },
      label: (id) => this.label(id), cls: 'bgcells',
    });
    this.view.onLayout = () => this.overlay.update(this.view.quads());
    this.view.onLayout();
    if (this.s) this.view.setModel(this.s);
    this.refresh(); this.marks();
    requestAnimationFrame(() => this.overlay?.focus('dice'));
    this.net?.ready();
    if (this.s) { this.announce(); this.next(); }
  }
  label(id) {
    if (id === 'dice') return 'Dadi';
    if (id === 'cube') return 'Cubo del raddoppio';
    if (id.startsWith('bar')) return `Barra del giocatore ${id.slice(3)}`;
    if (id.startsWith('off')) return `Fuori, giocatore ${id.slice(3)}`;
    const c = this.s?.b[+id] || 0;
    return `Punto ${this.view?.rel(+id) ?? id}${c ? `, ${Math.abs(c)} dama del giocatore ${c > 0 ? 1 : 2}` : ''}`;
  }
  turnHuman() { return !!this.s && !this.over && !this.busy && this.humans[this.s.turn]; }
  steps() { const s = this.s; return s && s.phase === 'move' ? legalSteps(s, s.turn, s.left) : []; }
  marks() {
    if (!this.view || !this.s) return;
    const s = this.s, m = { cursor: this.cur, hint: this.hint, pulse: false };
    if (this.turnHuman()) {
      const p = s.turn;
      if (s.phase === 'pre') { m.rollHint = true; m.pulse = true; m.cubeHot = canDouble(s); }
      if (s.phase === 'move' && this.sel) { m.sel = this.sel; m.targets = this.steps().filter((st) => cellFrom(p, st) === this.sel).map((st) => cellTo(p, st)); }
      else if (s.phase === 'move') m.from = [...new Set(this.steps().map((st) => cellFrom(p, st)))];
    }
    this.view.setMarks(m);
  }
  announce() {
    const s = this.s; if (!s || s.moves.length !== 1) return;
    this.shell.msg(`${this.nameOf(s.turn)} ${s.turn === this.me && !this.net ? 'inizi' : 'inizia'} con ${s.dice.join('-')}`, '', 2600);
  }
  // ── input
  async tap(id) {
    if (!this.turnHuman()) { if (this.busy && !this.over) this.shell.msg('Aspetta il tuo turno'); return; }
    const s = this.s, p = s.turn;
    if (s.phase === 'pre') {
      if (id === 'cube') return canDouble(s) ? this.commit('d') : (snd('bad'), this.shell.msg('Non puoi raddoppiare adesso', 'bad'));
      return this.commit('r');
    }
    if (s.phase !== 'move') return;
    const st = this.steps();
    if (this.sel && st.some((x) => cellFrom(p, x) === this.sel && cellTo(p, x) === id)) { const x = this.pickStep(st, this.sel, id); return this.step(x); }
    const mine = st.filter((x) => cellFrom(p, x) === id);
    if (mine.length) { this.sel = this.sel === id ? null : id; snd('click'); this.marks(); return; }
    const into = st.filter((x) => cellTo(p, x) === id);
    const from = [...new Set(into.map((x) => cellFrom(p, x)))];
    if (from.length === 1) return this.step(this.pickStep(st, from[0], id));
    snd('bad'); this.sel = null; this.marks();
    this.shell.msg(from.length ? 'Scegli prima la dama da muovere' : this.ownAt(id, p) ? 'Questa dama non può muoversi' : 'Mossa non valida con questi dadi', 'bad');
  }
  ownAt(id, p) { if (id.startsWith('bar')) return this.s.bar[p] > 0; if (/^\d+$/.test(id)) { const c = this.s.b[+id]; return p === 1 ? c > 0 : c < 0; } return false; }
  // among the legal steps from -> to, the one that uses the smallest die (the exact one when it exists)
  pickStep(st, from, to) { const p = this.s.turn; return st.filter((x) => cellFrom(p, x) === from && cellTo(p, x) === to).sort((a, b) => a.die - b.die)[0]; }
  step(st) { this.sel = null; return this.commit(tokenOf(st)); }
  async commit(t) {
    this.hint = [];
    if (this.net) { if (this.net.ended) return; await this.net.playLocal(t, () => this.apply(t, false)); return; }
    await this.apply(t, false);
  }
  // ── playing a token
  async apply(t, cpu = false) {
    const s = this.s; if (!s || !this.shell) return;
    if (!legalTokens(s).includes(t)) return;
    const p = s.turn, old = cloneGame(s);
    bgPlay(s, t); this.save();
    this.sel = null; this.hint = []; this.busy = true; this.marks();
    if (t === 'r') {
      snd('whoosh'); this.view.setModel({ ...old, dice: null, left: [] }); this.view.setMarks({}); await this.view.rollDice(s.dice);
      if (!this.shell || this.s !== s) return; // closed, or taken back meanwhile
      this.view.setModel(s); snd('click');
      if (s.passed) { this.shell.msg(`${this.nameOf(p)}: nessuna mossa possibile con ${s.passed.dice.join('-')}`, s.passed.p === this.me ? 'bad' : '', 2300); await wait(900); if (this.s !== s) return; }
    } else if (t === 'd') { this.view.setModel(s); snd('ok'); this.shell.msg(`${this.nameOf(p)} raddoppia: posta ×${s.cube * 2}`, 'big', 2200); }
    else if (t === 't') { this.view.setModel(s); snd('ok'); this.shell.msg(`${this.nameOf(3 - p)} accetta il raddoppio: posta ×${s.cube}`, '', 2200); }
    else if (t === 'p') { this.view.setModel(s); }
    else {
      const st = parseStep(t); snd('whoosh');
      await this.view.moveStep(p, st.from === 25 ? 'bar' : abs(p, st.from), st.to === 0 ? 'off' : abs(p, st.to), s, old);
      if (!this.shell || this.s !== s) return; // closed, or taken back meanwhile
      snd(st.to === 0 ? 'ok' : 'click');
      if (st.to && (p === 1 ? old.b[st.to] === -1 : old.b[25 - st.to] === 1)) { snd('bad'); this.shell.msg(`${this.nameOf(p)} colpisce una dama!`, '', 1500); }
      if (s.passed) { this.shell.msg(`${this.nameOf(s.passed.p)}: nessun'altra mossa possibile`, '', 1500); await wait(500); if (this.s !== s) return; }
    }
    this.busy = false; this.view.setModel(s);
    this.refresh(); this.marks(); this.overlay?.relabel();
    const r = status(s); if (r.over) { this.finish(r); return; }
    this.next();
  }
  // what happens after a token: the computer moves, a lone legal step plays itself, a double asks the human
  async next() {
    const s = this.s; if (!s || this.over || this.busy || !this.shell || this.cpuRun) return;
    if (s.phase === 'offer') { this.offerDialog(); return; }
    if (!this.net && !this.humans[s.turn]) return this.maybeCPU();
    if (this.turnHuman() && s.phase === 'move' && this.steps().length === 1) {
      const g = ++this.gen; await wait(450);
      if (g === this.gen && this.shell && !this.busy && !this.over && this.s.turn === s.turn && this.steps().length === 1) this.step(this.steps()[0]);
    }
  }
  offerDialog() {
    const s = this.s; if (!s || s.phase !== 'offer' || !this.humans[s.turn] || this.over) return;
    const d = 3 - s.turn, who = this.nameOf(d);
    this.shell.dialog(pauseCard({ title: 'Raddoppio!', lines: [`${esc(who)} raddoppia la posta a <b>×${s.cube * 2}</b>.`, 'Se accetti il cubo passa a te e giochi per il doppio; se rifiuti perdi la partita (×' + s.cube + ').'], buttons: [{ id: 'take', label: 'Accetta', ic: 'check', primary: true }, { id: 'drop', label: 'Rifiuta', ic: 'x' }] }),
      { take: () => { this.shell.closeDialog(); this.commit('t'); }, drop: () => { this.shell.closeDialog(); this.commit('p'); } }, {});
  }
  async maybeCPU() {
    const s = this.s;
    if (this.net || this.over || !s || this.humans[s.turn] || this.busy) return;
    this.busy = true; this.shell.thinking(true); this.refresh(); this.marks();
    const gen = this.gen = (this.gen || 0) + 1;
    let acts = null;
    try { acts = await think({ kind: 'backgammon', moves: s.moves, level: this.level }, s.phase === 'move' ? 500 : 350); } catch (e) { console.error(e); }
    if (gen !== this.gen || !this.shell) return;
    this.shell.thinking(false); this.busy = false;
    const legal = legalTokens(s);
    if (!acts?.length || !legal.includes(acts[0])) acts = [legal[0]];
    this.cpuRun = gen;
    try {
      for (let i = 0; i < acts.length; i++) {
        if (gen !== this.gen || !this.shell || this.over) return;
        if (!legalTokens(this.s).includes(acts[i])) break;
        await this.apply(acts[i], true);
        if (this.over) return;
        if (i < acts.length - 1) await wait(120);
      }
    } finally { if (this.cpuRun === gen) this.cpuRun = 0; }
    if (gen === this.gen && this.shell && !this.over) this.next();
  }
  // online: the host's token list (src/tavolo/play/netplay.js); end: { resign: colour }
  async netSync(moves, end) {
    const cur = this.s?.moves, prefix = cur && cur.length <= moves.length && cur.every((c, i) => c === moves[i]);
    if (!this.s || !prefix) {
      const ns = replay(moves); if (!ns) return;
      this.s = ns; this.over = null; this.busy = false; this.sel = null; this.hint = []; this.shell.closeDialog();
      this.view.setModel(this.s); this.refresh(); this.marks(); this.overlay?.relabel(); this.announce();
      const r = status(this.s); if (r.over) this.finish(r); else this.next();
    } else for (let i = cur.length; i < moves.length; i++) { if (!this.shell || this.over) return; await this.apply(moves[i], true); }
    if (end?.resign != null && !this.over && this.shell) this.finish({ over: true, winner: 2 - end.resign, kind: 'abbandono', pts: this.s.cube, mult: 1, why: 'abbandono' });
    if (this.shell && !this.over) this.next();
  }
  async tool(id) {
    if (id === 'pause') return this.pause();
    if (id === 'undo') return this.undo();
    if (id === 'roll') { if (this.turnHuman() && this.s.phase === 'pre') this.commit('r'); else if (this.turnHuman()) this.shell.msg('Hai già tirato: muovi le dame', 'bad'); return; }
    if (id === 'double') { if (this.turnHuman() && canDouble(this.s)) this.commit('d'); else this.shell.msg(this.s?.phase === 'pre' ? 'Il cubo è dell’avversario' : 'Puoi raddoppiare solo prima di tirare i dadi', 'bad'); return; }
    if (id === 'hint') {
      if (!this.turnHuman() || this.net) return;
      this.busy = true; this.shell.thinking(true); const gen = this.gen = (this.gen || 0) + 1; let t = null;
      try { t = await think({ kind: 'backgammon', moves: this.s.moves, hint: true }, 200); } catch {}
      if (gen !== this.gen || !this.shell) return;
      this.busy = false; this.shell.thinking(false);
      const st = t && parseStep(t);
      if (st) { const p = this.s.turn; this.hint = [cellFrom(p, st), cellTo(p, st)]; this.shell.msg(`Suggerimento: ${stepText(t)}`); }
      else if (t) this.shell.msg(t === 'r' ? 'Suggerimento: tira i dadi' : t === 'd' ? 'Suggerimento: raddoppia' : t === 't' ? 'Suggerimento: accetta' : 'Suggerimento: rifiuta');
      this.marks();
    }
  }
  // what Annulla goes back to: one step of the turn in progress, or the whole last turn once it is finished (vs the
  // computer mine, also after its reply; in two only until the other player rolls)
  undoTo() {
    const s = this.s; if (!s || this.net || this.over) return null;
    if (this.humans[s.turn] && s.phase === 'move' && s.hist.length) return 'step';
    if (this.cfg.mode === '2p') return s.phase === 'pre' ? beforeTurn(s.moves, 3 - s.turn) : null;
    return beforeTurn(s.moves, this.me);
  }
  undo() {
    const to = this.undoTo();
    if (!to) { this.shell.msg('Non c’è ancora niente da annullare', 'bad'); return; }
    cancelThinking(); this.gen++; this.busy = false; this.shell.thinking(false); this.shell.closeDialog(); this.sel = null; this.hint = [];
    if (to === 'step') undoStep(this.s); else this.s = replay(to);
    this.cpuRun = 0;
    const s = this.s; this.save(); this.view.flush(); this.view.setModel(s); this.refresh(); this.marks(); snd('back');
  }
  nameOf(p) {
    if (this.net) return this.net.name(p - 1);
    return this.cfg.mode === '2p' ? `Giocatore ${p}` : this.humans[p] ? 'Tu' : 'Il computer';
  }
  logLines() {
    const moves = this.s.moves, s = newGame(moves[0]); if (!s) return [];
    const L = [{ p: s.turn, dice: s.dice.join('-'), steps: [] }]; let cur = L[0];
    for (let i = 1; i < moves.length; i++) {
      const t = moves[i], p = s.turn; bgPlay(s, t);
      if (t === 'r') { cur = { p, dice: (s.dice || s.passed?.dice || []).join('-'), steps: [] }; L.push(cur); }
      else if (t === 'd' || t === 't' || t === 'p') L.push({ p, note: stepText(t) });
      else cur.steps.push(stepText(t));
    }
    return L;
  }
  refresh() {
    const S = this.shell, s = this.s; if (!S || !s) return;
    for (const p of [1, 2]) {
      const human = this.humans[p], turn = !this.over && s.turn === p;
      const name = this.net ? this.net.name(p - 1) : this.cfg.mode === '2p' ? `Giocatore ${p}` : human ? 'Tu' : `Computer · ${BG_LEVELS[this.level].name}`;
      const act = s.phase === 'pre' ? 'tira i dadi' : s.phase === 'offer' ? 'risponde al raddoppio' : `muovi (${s.left.join('·')})`;
      const sub = this.net && turn ? this.net.sub(p - 1, true) : turn ? (this.busy && !human ? 'sta pensando…' : human ? `tocca a te · ${act}` : 'tocca al computer') : (s.owner === p ? 'ha il cubo' : '');
      const seat = this.cfg.mode === '2p' ? (p === 1 ? 0 : 1) : (p === this.me ? 0 : 1);
      S.seat(seat, { name, sub, color: S.set.discs[p - 1], active: turn, extra: `<em class="tv-cnt" title="punti da fare · dame fuori">${pips(s, p)} · ${s.off[p]}/15</em>` });
    }
    this.movesEl.innerHTML = this.logLines().map((l) => `<li><span>${l.p === 1 ? '●' : '○'}</span><b>${l.note ? esc(l.note) : `${l.dice}: ${l.steps.length ? l.steps.join(' ') : '—'}`}</b></li>`).join('');
    this.movesEl.scrollTop = 1e6;
    this.sideF.innerHTML = `<p class="tv-note">${this.net ? this.net.note() : this.cfg.mode === '2p' ? 'Due giocatori' : `Contro il computer · ${BG_LEVELS[this.level].name}`}<br>${this.cube ? `Posta ×${s.cube}${s.owner ? ` · cubo al giocatore ${s.owner}` : ' · cubo al centro'}` : 'Senza cubo'} · punti ${pips(s, 1)} / ${pips(s, 2)}</p>`;
    const mine = this.turnHuman();
    S.enableTool('roll', mine && s.phase === 'pre'); S.enableTool('double', mine && canDouble(s));
    S.enableTool('undo', !!this.undoTo());
  }
  save() { keep('backgammon', this.cfg, this.over, this.s.moves.length > 1 ? this.s.moves : []); }
  finish(r) {
    this.over = r; this.save(); this.gen++; cancelThinking(); this.busy = false; this.sel = null; this.shell.thinking(false); this.shell.closeDialog();
    this.hint = []; this.marks(); this.refresh();
    let title, outcome;
    if (this.net) { outcome = this.net.outcome(r.winner - 1); title = r.kind === 'abbandono' ? (outcome === 'win' ? `${this.net.oppName} abbandona: hai vinto!` : 'Hai abbandonato') : this.net.title(outcome); }
    else if (this.cfg.mode === '2p') { outcome = '2p'; title = `Vince il giocatore ${r.winner}`; }
    else { outcome = r.winner === this.me ? 'win' : 'loss'; title = outcome === 'win' ? 'Hai vinto!' : 'Ha vinto il computer'; }
    const bonus = outcome === 'win' && !this.net && this.cfg.mode !== '2p' ? Math.min(40, (r.pts - 1) * 10) : 0;
    const a = award('backgammon', outcome, { level: this.level, mode: this.cfg.mode === '2p' || this.net ? '2p' : 'cpu', bonus });
    snd(outcome === 'win' || outcome === '2p' ? 'win' : 'bad');
    setTimeout(() => {
      if (!this.shell) return;
      this.shell.dialog(resultCard({ title, sub: `${KIND[r.kind] || r.kind} · ${r.pts} ${r.pts === 1 ? 'punto' : 'punti'}${this.cube ? ` (cubo ×${r.cube})` : ''}`, coins: a.coins, record: a.record, buttons: [{ id: 'again', label: 'Rivincita', ic: 'replay', primary: true }, { id: 'look', label: 'Guarda la tavola', ic: 'eye' }, { id: 'menu', label: 'Menu Tavolo', ic: 'left', ghost: true }] }),
        { again: () => (this.net ? (this.shell.closeDialog(), this.net.rematch()) : this.onExit('again')), look: () => this.shell.closeDialog(), menu: () => this.onExit('menu') }, { cancel: () => this.shell.closeDialog() });
    }, 1100);
  }
  pause() {
    if (this.net) return this.net.pause();
    this.shell.dialog(pauseCard({ lines: [`${this.cfg.mode === '2p' ? 'Partita a due' : `Contro il computer · ${BG_LEVELS[this.level].name}`} · ${this.s.moves.length - 1} mosse`],
      buttons: [{ id: 'resume', label: 'Riprendi', ic: 'play', primary: true }, { id: 'restart', label: 'Ricomincia', ic: 'replay' }, { id: 'menu', label: 'Esci al menu', ic: 'left', ghost: true }] }), {
      resume: () => this.shell.closeDialog(), restart: () => this.onExit('again'), menu: () => this.onExit('menu'),
    }, { cancel: () => this.shell.closeDialog() });
  }
  // for the tests (window.__tavolo.state())
  state() { const s = this.s; return s && { moves: s.moves.slice(), turn: s.turn, phase: s.phase, left: s.left.slice(), dice: s.dice && s.dice.slice(), over: this.over, busy: this.busy, me: this.me, online: !!this.net, myTurn: this.net ? this.net.myTurn && this.turnHuman() : this.turnHuman(), legal: legalTokens(s), cube: s.cube, owner: s.owner, off: s.off.slice(), bar: s.bar.slice(), b: s.b.slice(), result: s.result }; }
  dispose() {
    this.gen = (this.gen || 0) + 1; cancelThinking(); this.net?.dispose();
    this.overlay?.dispose(); this.view?.dispose?.();
    this.shell?.dispose(); this.shell = null;
    if (window.__tavolo === this) window.__tavolo = null;
  }
}
