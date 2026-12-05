// Tavolo Baso · online glue for a game controller (four / dama / chess): the shared move list lives on the
// host (src/tavolo/online.js validates every move); each side plays its own moves at once and the host's
// echo is a no-op, the other side's moves are animated, anything else (refused move, reconnect) rebuilds
// the board from the list. The controller provides netSync(moves, end) and uses move(enc) / resign().
// Hidden-information games pass opts { turns(room, cfg, cb), init() } and get netState(view) instead (navale).
import { tavoloTurns, colorOfSeat, newOnlineState } from '../online.js';
import { CLOSED_WHY } from '../../net/lobby.js';
import { esc } from '../../ui/dom.js';
import { pauseCard } from './common.js';

export class NetPlay {
  constructor(ctl, room, cfg, opts = {}) {
    this.ctl = ctl; this.room = room; this.cfg = cfg;
    this.myC = colorOfSeat(cfg, room.mySeat);
    this.q = new Promise((r) => { this.go = r; }); // opened by the controller once its board is on screen (ready())
    this.T = (opts.turns || tavoloTurns)(room, cfg, {
      onState: opts.turns ? (v) => { const c = JSON.parse(JSON.stringify(v)); this.run(() => ctl.netState(c)); } : (s) => { const moves = s.moves.slice(), end = s.end ? { ...s.end } : null; this.run(() => ctl.netSync(moves, end)); },
      // a refused move: the guest resyncs by itself (turns.js); the host redraws from its own list
      onReject: (msg) => { ctl.shell?.msg(msg, 'bad'); if (opts.turns) { ctl.netReject?.(msg); return; } if (room.isHost && this.T.state) { const s = this.T.state; this.run(() => ctl.netSync(s.moves.slice(), s.end)); } },
    });
    this.offs = [
      room.on('left', (seat, { quit }) => this.left(quit)),
      room.on('back', () => { this.away = false; ctl.shell?.msg(`${this.oppName} è di nuovo collegato`, 'good'); }),
      room.on('closed', (why) => this.closed(why)),
      room.on('status', (s) => {
        if (room.isHost || !ctl.shell) return;
        if (s.state === 'lost' || s.state === 'connecting') { this.lost = true; ctl.shell.msg('Collegamento perso: riconnessione…', 'bad', 0); }
        else if (s.state === 'live' && this.lost) { this.lost = false; ctl.shell.msg('Di nuovo collegato', 'good'); }
      }),
    ];
    if (room.isHost) this.T.reset((opts.init || newOnlineState)()); else this.T.sync();
  }
  ready() { this.go?.(); this.go = null; }
  get oppName() { const s = (this.room.seats || []).find((x) => x.seat !== this.room.mySeat); return s?.name || 'Avversario'; }
  get myTurn() { return this.T.myTurn; }
  // serialize board updates (animations) in arrival order
  run(fn) { this.q = this.q.then(() => (this.ctl.shell ? fn() : null)).catch((e) => console.error('[tavolo online]', e)); return this.q; }
  move(enc) { this.T.move({ m: enc }); }
  // my own move: queued on the board first, then proposed (so the host's echo finds it already played)
  playLocal(enc, fn) { const p = this.run(fn); this.move(enc); return p; }
  resign() { this.T.move({ resign: this.myC }); }
  rematch() {
    if (this.room.closed) return;
    if (this.room.isHost) this.room.start({ ...this.room.cfg, hostC: 1 - this.cfg.hostC });
    else { this.room.send('again', {}); this.ctl.shell?.msg('Rivincita chiesta: si parte appena l’host è pronto'); }
  }
  left(quit) {
    const c = this.ctl; if (!c.shell) return;
    if (!quit) { this.away = true; c.shell.msg(`${this.oppName} si è disconnesso: aspetto che torni…`, 'bad', 0); return; }
    this.gone(`${this.oppName} ha lasciato la partita.`);
  }
  closed(why) { if (why === 'closed') return; this.gone(CLOSED_WHY[why] || 'La stanza è stata chiusa.'); }
  gone(text) {
    const c = this.ctl; if (!c.shell) return;
    c.shell.msg('', '', 1);
    c.shell.dialog(pauseCard({ title: 'Partita interrotta', lines: [esc(text)], buttons: [{ id: 'look', label: 'Guarda la scacchiera', ic: 'eye' }, { id: 'menu', label: 'Menu Tavolo', ic: 'left', primary: true }] }),
      { look: () => c.shell.closeDialog(), menu: () => c.onExit('menu') }, { cancel: () => c.shell.closeDialog() });
    this.ended = true;
  }
  // HUD helpers
  name(color) { return color === this.myC ? 'Tu' : this.oppName; }
  sub(color, turn) { return turn ? (color === this.myC ? 'tocca a te' : this.away ? 'disconnesso…' : 'tocca all’avversario') : null; }
  note() { return `Online · stanza ${esc(this.room.code)} · ${this.room.isHost ? 'sei l’host' : 'sei ospite'}`; }
  outcome(winnerColor) { return winnerColor == null || winnerColor < 0 ? 'draw' : winnerColor === this.myC ? 'win' : 'loss'; }
  title(outcome) { return outcome === 'win' ? 'Hai vinto!' : outcome === 'loss' ? `Ha vinto ${this.oppName}` : 'Pareggio'; }
  pause() {
    const c = this.ctl;
    c.shell.dialog(pauseCard({ title: 'Partita online', lines: [`Contro ${esc(this.oppName)} · stanza ${esc(this.room.code)}`, 'Annulla e suggerimenti non sono disponibili online.'],
      buttons: [{ id: 'resume', label: 'Riprendi', ic: 'play', primary: true }, ...(!c.over && !this.ended ? [{ id: 'resign', label: 'Abbandona', ic: 'flag' }] : []), { id: 'menu', label: 'Esci dalla stanza', ic: 'left', ghost: true }] }), {
      resume: () => c.shell.closeDialog(),
      resign: () => { c.shell.closeDialog(); this.resign(); },
      menu: () => c.onExit('menu'),
    }, { cancel: () => c.shell.closeDialog() });
  }
  dispose() { this.T.dispose(); for (const f of this.offs) f(); this.offs = []; }
}
