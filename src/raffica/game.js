// Raffica — a live run: simulation (fixed 60 Hz with an accumulator, at most 4 steps a frame) + view +
// HUD + input + sound, hit-stop, the level-up card picks, pause, the end of the run.
// window.__raffica (set by the screen) = { game, sim, step, hold } for deterministic headless tests.
// Online (o.net = { role: 'host'|'guest', room, me, order, names }): the host runs the sim and serves the
// guests through NetHost; a guest draws a mirror sim fed by NetGuest (src/raffica/online.js). Online the
// pause menu does not stop the run.
import { RafficaSim, DT } from './sim.js';
import { RafficaView } from './view.js';
import { RafficaHud } from './hud.js';
import { RafficaInput } from './input.js';
import { RafficaSound } from './sound.js';
import { WEAPONS, GADGETS, ENEMIES, ENEMY_IDS, BOSSES, MISSIONS, CARDS, missionStars, runGettoni } from './meta.js';
import { pickCard } from './ai.js';
import { NetHost, NetGuest } from './online.js';
import { pixelRatio } from '../ui/quality.js';
import { FrameGuard } from '../ui/perfguard.js';

const GADGET_SHORT = { torretta: 'Torretta', mina: 'Mina', bolla: 'Bolla', rallenta: 'Rallenta' };

export class RafficaGame {
  // o: { mode, mission, arena, diff, daily, seats: [{ device, weapon, gadget, shell, trail, shot, perks }], tier, volume, touchUI, autoAim, seed, onPause, onEnd }
  constructor(root, o) {
    this.root = root; this.o = o; this.paused = false; this.over = false; this.acc = 0; this.hold = false; this.stopT = 0; this.frames = 0;
    this.seed = o.seed ?? o.daily?.seed ?? ((Date.now() & 0xffffff) + 17);
    this.online = o.net || null; this.guest = this.online?.role === 'guest'; this.me = this.online?.me ?? 0;
  }
  // a seat played with this device's input (not a CPU ally, not another device)
  isLocal(i) { return this.online ? i === this.me : this.o.seats[i]?.device !== 'cpu'; }
  async start() {
    const o = this.o, root = this.root;
    root.classList.add('dz-root');
    root.innerHTML = '<canvas class="rf-cv"></canvas>';
    const D = o.daily;
    const sim = this.sim = new RafficaSim({
      seed: this.seed, mode: o.mode, mission: o.mode === 'campagna' ? o.mission : null, arena: D ? D.arena : o.arena, diff: o.diff || 'normale', twist: D ? D.twist : null,
      waves: D ? D.waves : o.waves, lvl: D ? D.lvl : 0, weapons: o.weapons,
      players: o.seats.map((s) => ({ weapon: D ? D.weapon : s.weapon, gadget: s.gadget, perks: s.perks || [], bot: s.device === 'cpu', autoAim: false })),
    });
    this.inputs = sim.players.map(() => ({}));
    const tier = this.tier = o.tier || 'high';
    this.view = new RafficaView(root.querySelector('canvas'), sim, { tier, looks: o.seats.map((s) => ({ shell: s.shell, trail: s.trail, shot: s.shot })), preserve: o.preserve });
    this.basePR = pixelRatio(1.6);
    const setPR = (pr) => { if (Math.abs(this.view.renderer.getPixelRatio() - pr) < 0.01) return false; this.pr = pr; this.resize(); };
    this.pr = this.basePR;
    this.guard = new FrameGuard([
      { fps: 48, run: () => setPR(Math.min(1, this.basePR)) },
      { fps: 40, run: () => this.view.setQuality('bloom') },
      { fps: 34, run: () => this.view.setQuality('particles') },
      { fps: 30, run: () => this.view.setQuality('shadows') },
      { fps: 26, run: () => setPR(0.75) },
    ]);
    this.hud = new RafficaHud(root, sim, { touchUI: o.touchUI, onPause: () => this.togglePause(), names: this.online?.names, me: this.online ? this.me : -1 });
    this.input = new RafficaInput(root, o.seats.map((s) => s.device), this.view, { onPause: () => this.togglePause(), touchUI: o.touchUI, autoAim: o.autoAim, live: () => !this.paused && !(this.over && performance.now() - this.overAt > 2200) });
    this.snd = new RafficaSound((o.volume ?? 1) > 0);
    this.resize();
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(root);
    this.onVis = () => { if (document.hidden && !this.paused && !this.over && !this.online) this.togglePause(true); };
    if (this.online) this.startNet();
    document.addEventListener('visibilitychange', this.onVis);
    const M = sim.mission;
    if (D) this.hud.banner('Sfida del giorno', `${D.twist.name} · ${WEAPONS[D.weapon].name}`, 'big', 2.4);
    else if (M) this.hud.banner(`Missione ${M.id} · ${M.name}`, M.tip, 'big', 3);
    else this.hud.banner('Sopravvivenza', 'Resisti più ondate che puoi', 'big', 2.4);
    this.view.update(0);
    this.last = performance.now();
    this.loop = this.loop.bind(this);
    if (!o.manual) this.raf = requestAnimationFrame(this.loop);
    document.activeElement?.blur?.();
  }
  startNet() {
    const N = this.online, S = this.sim;
    if (!this.guest) {
      const net = this.net = new NetHost(N.room, S, { order: N.order });
      net.onPick = (i, k) => this.pickCard(i, k, true);
      net.onAway = (i, away) => {
        S.players[i].bot = away;
        const nm = N.names?.[i] || `G${i + 1}`;
        if (!this.over) this.hud.banner(away ? `${nm} si è disconnesso` : `${nm} è tornato`, away ? 'Il suo robot va in automatico finché non rientra' : '', away ? 'bad' : 'good', 2.2);
      };
      for (let i = 1; i < S.players.length; i++) if (net.away(i)) S.players[i].bot = true;
      // a hidden tab gets no animation frames: the host keeps the run going for the others on a timer
      this.bgT = setInterval(() => {
        if (!document.hidden || this.over || this.hold) return;
        const now = performance.now(), dt = Math.min(0.5, (now - this.last) / 1000); this.last = now;
        this.maxSteps = 40; try { this.step(dt); } finally { this.maxSteps = 4; }
      }, 100);
      return;
    }
    const net = this.net = new NetGuest(N.room, S, { me: this.me });
    net.onShot = (e) => { this.view.onEvent(e); if (e.k === 'shot' ? e.p === this.me : e.k === 'hit') this.snd.event(e, false); };
    net.onSync = (d) => this.applySync(d);
    net.onEnd = (r) => this.remoteEnd(r);
  }
  // guest: cards, offers and the level-up state after joining (or coming back)
  applySync(d) {
    const S = this.sim; if (!d?.players) return;
    d.players.forEach((q, i) => { const p = S.players[i]; if (!p) return; p.cards = { ...q.cards }; S.recalc(p); p.offer = q.offer || []; p.picked = q.picked; p.rerolls = q.rr; });
    S.level = d.level;
    if (d.state === 'choose' && S.players.some((p) => !p.picked)) { S.state = 'choose'; this.hud.openCards(); } else if (this.hud.cardsOpen) this.hud.closeCards();
  }
  resize() {
    const W = this.root.clientWidth || innerWidth, H = this.root.clientHeight || innerHeight;
    this.view.resize(W, H, this.pr);
    const hud = this.hud.el; hud.classList.toggle('compact', W < 760 || H < 520); hud.classList.toggle('portrait', H > W);
  }
  loop(now) {
    this.raf = requestAnimationFrame(this.loop);
    const dt = Math.max(0, Math.min(0.1, (now - this.last) / 1000)); this.last = now;
    if (this.hold) return; // tests drive step() / render() themselves
    this.step(dt);
    this.render();
    if (!this.paused && this.sim.state !== 'choose') this.guard.tick();
  }
  // real time dt: fixed simulation ticks (hit-stop freezes them for a few frames), view, HUD
  step(dt) {
    if (this.guest) { this.stepGuest(dt); return; }
    if (this.paused && !this.online) { this.pollPause(); this.input.endFrame(); return; }
    const S = this.sim;
    if (S.state === 'choose') this.cardsInput();
    if (this.stopT > 0) this.stopT -= dt;
    else {
      this.acc += dt;
      let n = 0;
      const max = this.maxSteps || 4;
      while (this.acc >= DT && n < max) { this.tick(); this.acc -= DT; n++; if (this.stopT > 0) { this.acc = 0; break; } }
      if (n >= max) this.acc = 0;
    }
    this.net?.update(dt); // snapshots, events, the level-up time limit
    this.input.endFrame();
    this.view.update(this.paused && !this.online ? 0 : dt);
    this.hud.update(dt, this.view); this.syncTouch();
  }
  syncTouch() {
    const T = this.input.touch, p = T && this.sim.players[T.seat]; if (!p) return;
    const G = GADGETS[p.gadget];
    T.sync(p.dashCd > 0 ? Math.min(1, p.dashCd / (1.2 * p.s.dcd)) : 0, p.gadgetCd > 0 ? Math.min(1, p.gadgetCd / (G.cd * p.s.gcd)) : 0, p.gadgetCd > 0 ? `${Math.ceil(p.gadgetCd)}s` : GADGET_SHORT[p.gadget], !!p.weapons[1]);
  }
  pollPause() { for (let i = 0; i < this.inputs.length; i++) this.input.read(i, this.sim, this.inputs[i]); }
  tick() {
    const S = this.sim;
    for (let i = 0; i < S.players.length; i++) {
      const net = this.net, rec = net?.remote(i) ? net.input(i, S, this.inputs[i]) : this.paused ? this.blankRec(this.input.read(i, S, this.inputs[i])) : this.input.read(i, S, this.inputs[i]);
      if (S.state === 'choose') rec.pick = this.pendingPick?.[i] ?? (this.o.seats[i].device === 'cpu' || net?.away(i) ? pickCard(S.players[i].offer) : -1);
    }
    if (this.pendingPick) this.pendingPick = null;
    const was = S.state;
    S.step(DT, this.inputs);
    this.frames++;
    for (const e of S.ev) { this.onEvent(e); this.net?.event(e); }
    S.ev.length = 0;
    if (was !== 'choose' && S.state === 'choose') this.hud.openCards();
    if (was === 'choose' && S.state !== 'choose') this.hud.closeCards();
    else if (S.state === 'choose' && this.hud.cardsOpen) this.hud.markCursor();
    if ((S.state === 'won' || S.state === 'lost') && !this.over) this.end();
  }
  blankRec(r) { r.mx = r.my = r.ax = r.ay = 0; r.fire = r.dash = r.gadget = r.swap = r.auto = r.assist = false; r.pick = -1; return r; }
  // guest frame: send the input, draw the host's world (interpolated), play its events
  stepGuest(dt) {
    const S = this.sim, N = this.net, me = this.me, rec = this.inputs[me];
    this.input.read(me, S, rec); // (also polls the controller's Start)
    if (this.paused || this.over || S.state === 'choose') this.blankRec(rec);
    if (S.state === 'choose') this.cardsInput();
    N.sendInput(rec, dt);
    if (N.update(dt, rec) && !this.live) { this.live = true; this.view.snapCam = true; }
    for (const e of N.takeEvents()) this.guestEvent(e);
    if (this.hud.cardsOpen) { if (S.state !== 'choose') { this.cardsOff = (this.cardsOff || 0) + dt; if (this.cardsOff > 1.2) this.hud.closeCards(); } else this.cardsOff = 0; }
    this.input.endFrame();
    this.view.update(dt);
    this.hud.update(dt, this.view); this.syncTouch();
  }
  guestEvent(e) {
    const S = this.sim, p = S.players[e.p];
    switch (e.k) {
      case 'levelup': S.level = e.level; S.players.forEach((q, i) => { q.offer = e.offers?.[i] || []; q.picked = q.offer.length ? 0 : 1; if (e.rr) q.rerolls = e.rr[i]; }); S.state = 'choose'; this.sentPick = false; this.cardsOff = 0; this.hud.openCards(); break;
      case 'pick': if (p) { S.applyCard(p, e.card); p.picked = 1; } if (S.players.every((q) => q.picked)) this.hud.closeCards(); else this.hud.markCursor(); break;
      case 'reroll': if (p) { p.offer = e.offer || []; p.rerolls = e.rr || 0; p.picked = 0; } if (e.p === this.me) this.sentPick = false; if (this.hud.cardsOpen) this.hud.openCards(); break;
      case 'tshot': this.net.turretShot(e); break;
      case 'won': case 'lost': S.state = e.k; break;
    }
    this.onEvent(e);
  }
  remoteEnd(r) {
    if (this.over || !r) return;
    this.over = true; this.overAt = performance.now(); this.paused = false;
    this.root.classList.remove('dz-root');
    this.input.touch?.show(false); this.hud.closeCards();
    this.hud.banner(r.won ? (r.mission ? 'Missione compiuta!' : 'Vittoria!') : r.mode === 'sopravvivenza' ? `Resistito ${r.waves} ondate` : 'Sconfitti!', '', r.won ? 'good big' : 'bad big', 3);
    setTimeout(() => this.o.onEnd?.(r), this.o.endDelay ?? 1600);
  }
  onEvent(e) {
    const S = this.sim, H = this.hud, V = this.view, human = e.p != null && this.isLocal(e.p);
    V.onEvent(e);
    this.snd.event(e, human);
    switch (e.k) {
      case 'kill':
        if (e.elite) { this.stopT = Math.max(this.stopT, 0.07); H.pop(e.x, e.y, `+${e.pts}`, 'big gold'); }
        else if (e.mult >= 2 && e.pts) H.pop(e.x, e.y, `+${e.pts}`, 'small');
        break;
      case 'crit': H.pop(e.x, e.y, `${e.dmg}!`, 'crit'); break;
      case 'hurt': if (human) { this.stopT = Math.max(this.stopT, 0.05); H.hurt(); } break;
      case 'wave': if (!e.elite && this.o.touchUI && innerWidth < 700) break; /* the HUD already shows the wave number */ H.banner(e.total ? `Ondata ${e.n} di ${e.total}` : `Ondata ${e.n}`, e.elite ? 'Arriva un’élite!' : '', e.elite ? 'elite' : '', 1.8); break;
      case 'clear': if (!e.last) H.banner('Ondata superata!', `+${(e.n * 100).toLocaleString('it-IT')} punti`, 'good', 1.6); break;
      case 'boss-in': H.banner('Attenzione!', BOSSES[e.id || S.o.boss]?.name + ' sta arrivando', 'boss', 2.2); break;
      case 'phase': this.stopT = Math.max(this.stopT, 0.12); H.banner(`Fase ${e.phase + 1}`, e.phase === 2 ? 'Ultimo sforzo!' : 'Si arrabbia…', 'boss', 1.6); break;
      case 'boss-dead': this.stopT = Math.max(this.stopT, 0.25); H.banner(`${BOSSES[e.id].name} distrutto!`, '', 'good big', 2.5); break;
      case 'weapon': H.pop(e.x, e.y, e.max ? 'Arma al massimo! +250' : e.up ? `${WEAPONS[e.w].name} Lv ${e.lv}!` : WEAPONS[e.w].name, 'big'); break;
      case 'heal': H.pop(e.x, e.y, `+${e.v} vita`, 'heal'); break;
      case 'shield': H.pop(e.x, e.y, 'Scudo!', 'heal'); break;
      case 'down': H.banner(`${this.online?.names?.[e.p] || `G${e.p + 1}`} è a terra!`, 'Stagli vicino 2 secondi per rialzarlo', 'bad', 2); break;
      case 'revive': H.pop(e.x, e.y, 'In piedi!', 'heal'); break;
      case 'second': H.banner('Seconda vita!', '', 'good', 1.5); break;
      case 'combo-lost': H.pop(S.players[0].x, S.players[0].y, `Combo ${e.n}`, 'small'); break;
      case 'airlock-warn': H.banner('Portellone in apertura!', 'Tieniti lontano dai pozzi', 'bad', 1.6); break;
      case 'fall': H.pop(e.x, e.y, 'Caduto!', 'crit'); break;
      case 'gadget': H.pop(e.x, e.y, `${GADGET_SHORT[e.g]}!`, 'small'); break;
    }
  }
  // the level-up cards: keys / controllers move a cursor per seat (mouse and touch click the cards)
  cardsInput() {
    const S = this.sim;
    S.players.forEach((p, i) => {
      if (p.picked || !this.isLocal(i) || (this.guest && this.sentPick)) return;
      const n = this.input.nav(i);
      if (n.num >= 0 && n.num < p.offer.length) { this.pickCard(i, n.num); return; }
      if (n.reroll && p.rerolls > 0) { this.pickCard(i, 9); return; }
      if (n.dx) { this.hud.cursor[i] = (this.hud.cursor[i] + n.dx + p.offer.length) % p.offer.length; this.hud.markCursor(); this.snd.event({ k: 'pick' }); }
      if (n.ok && this.hud.cardsT > 0.35) this.pickCard(i, this.hud.cursor[i]); // Space is also the dash: a press meant for that must not choose
    });
  }
  // fromNet: a guest's choice (host) — online the cards of the other players cannot be clicked here
  pickCard(i, k, fromNet = false) {
    const p = this.sim.players[i]; if (!p || p.picked || this.sim.state !== 'choose') return;
    if (this.online && !fromNet && i !== this.me) return;
    if (this.guest) {
      if (this.sentPick || this.over) return;
      if (k === 9 && !(p.rerolls > 0)) return;
      this.sentPick = true; this.net.pick(k);
      if (k !== 9) { p.picked = 1; this.hud.markCursor(); this.snd.event({ k: 'pick' }); }
      return;
    }
    (this.pendingPick ||= this.sim.players.map(() => -1))[i] = k;
    if (k === 9) setTimeout(() => this.hud.cardsOpen && this.hud.openCards(), 50);
  }
  render() { this.view.render(); }
  togglePause(force) {
    if (this.over) return;
    const on = force ?? !this.paused;
    if (on === this.paused) return;
    this.paused = on;
    this.input.clear();
    this.root.classList.toggle('dz-root', !on); // paused: the controller drives the menu focus again
    if (this.online && on) this.hud.banner('Pausa', 'Online la partita continua: il tuo robot resta fermo', '', 1.6);
    this.o.onPause?.(on);
    this.last = performance.now();
  }
  end() {
    if (this.over) return;
    this.over = true; this.overAt = performance.now();
    this.root.classList.remove('dz-root');
    this.input.touch?.show(false);
    const S = this.sim, R = S.result, o = this.o;
    const r = { ...R, mode: o.mode, mission: S.mission?.id || null, arena: S.o.arena, diff: o.diff || 'normale', daily: o.daily?.key || null, twist: S.twist, players: R.players, n: S.players.length };
    if (S.mission) r.stars = missionStars(S.mission, R);
    r.gettoni = runGettoni({ ...r, waves: R.waves });
    if (this.online) { r.online = 1; r.names = this.online.names || []; this.net?.end(r); }
    this.hud.banner(R.won ? (S.mission ? 'Missione compiuta!' : 'Vittoria!') : o.mode === 'sopravvivenza' ? `Resistito ${R.waves} ondate` : 'Sconfitto!', '', R.won ? 'good big' : 'bad big', 3);
    setTimeout(() => o.onEnd?.(r), o.endDelay ?? 1600);
  }
  destroy() {
    cancelAnimationFrame(this.raf);
    clearInterval(this.bgT); this.net?.dispose(); this.net = null;
    this.ro?.disconnect(); document.removeEventListener('visibilitychange', this.onVis);
    this.input?.destroy(); this.hud?.destroy();
    this.view?.dispose();
    this.root.innerHTML = ''; this.root.classList.remove('dz-root');
  }
}
export { MISSIONS, ENEMIES, ENEMY_IDS, CARDS };
