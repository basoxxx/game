// Raffica — a live run: simulation (fixed 60 Hz with an accumulator, at most 4 steps a frame) + view +
// HUD + input + sound, hit-stop, the level-up card picks, pause, the end of the run.
// window.__raffica (set by the screen) = { game, sim, step, hold } for deterministic headless tests.
import { RafficaSim, DT } from './sim.js';
import { RafficaView } from './view.js';
import { RafficaHud } from './hud.js';
import { RafficaInput } from './input.js';
import { RafficaSound } from './sound.js';
import { WEAPONS, ENEMIES, ENEMY_IDS, BOSSES, MISSIONS, CARDS, missionStars, runGettoni } from './meta.js';
import { pickCard } from './ai.js';
import { pixelRatio } from '../ui/quality.js';
import { FrameGuard } from '../ui/perfguard.js';

export class RafficaGame {
  // o: { mode, mission, arena, diff, daily, seats: [{ device, weapon, gadget, shell, trail, shot, perks }], tier, volume, touchUI, autoAim, seed, onPause, onEnd }
  constructor(root, o) {
    this.root = root; this.o = o; this.paused = false; this.over = false; this.acc = 0; this.hold = false; this.stopT = 0; this.frames = 0;
    this.seed = o.seed ?? o.daily?.seed ?? ((Date.now() & 0xffffff) + 17);
  }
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
    this.hud = new RafficaHud(root, sim, { touchUI: o.touchUI, onPause: () => this.togglePause() });
    this.input = new RafficaInput(root, o.seats.map((s) => s.device), this.view, { onPause: () => this.togglePause(), touchUI: o.touchUI, autoAim: o.autoAim });
    this.snd = new RafficaSound((o.volume ?? 1) > 0);
    this.resize();
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(root);
    this.onVis = () => { if (document.hidden && !this.paused && !this.over) this.togglePause(true); };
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
    if (this.paused) { this.pollPause(); this.input.endFrame(); return; }
    const S = this.sim;
    if (S.state === 'choose') this.cardsInput();
    if (this.stopT > 0) this.stopT -= dt;
    else {
      this.acc += dt;
      let n = 0;
      while (this.acc >= DT && n < 4) { this.tick(); this.acc -= DT; n++; if (this.stopT > 0) { this.acc = 0; break; } }
      if (n === 4) this.acc = 0;
    }
    this.input.endFrame();
    this.view.update(this.paused ? 0 : dt);
    this.hud.update(dt, this.view);
  }
  pollPause() { for (let i = 0; i < this.inputs.length; i++) this.input.read(i, this.sim, this.inputs[i]); }
  tick() {
    const S = this.sim;
    for (let i = 0; i < S.players.length; i++) {
      const rec = this.input.read(i, S, this.inputs[i]);
      if (S.state === 'choose') rec.pick = this.pendingPick?.[i] ?? (this.o.seats[i].device === 'cpu' ? pickCard(S.players[i].offer) : -1);
    }
    if (this.pendingPick) this.pendingPick = null;
    const was = S.state;
    S.step(DT, this.inputs);
    this.frames++;
    for (const e of S.ev) this.onEvent(e);
    S.ev.length = 0;
    if (was !== 'choose' && S.state === 'choose') this.hud.openCards();
    if (was === 'choose' && S.state !== 'choose') this.hud.closeCards();
    else if (S.state === 'choose' && this.hud.cardsOpen) this.hud.markCursor();
    if ((S.state === 'won' || S.state === 'lost') && !this.over) this.end();
  }
  onEvent(e) {
    const S = this.sim, H = this.hud, V = this.view, human = e.p != null && this.o.seats[e.p]?.device !== 'cpu';
    V.onEvent(e);
    this.snd.event(e, human);
    switch (e.k) {
      case 'kill':
        if (e.elite) { this.stopT = Math.max(this.stopT, 0.07); H.pop(e.x, e.y, `+${e.pts}`, 'big gold'); }
        else if (e.mult >= 2 && e.pts) H.pop(e.x, e.y, `+${e.pts}`, 'small');
        break;
      case 'crit': H.pop(e.x, e.y, `${e.dmg}!`, 'crit'); break;
      case 'hurt': if (human) { this.stopT = Math.max(this.stopT, 0.05); H.hurt(); } break;
      case 'wave': H.banner(e.total ? `Ondata ${e.n} di ${e.total}` : `Ondata ${e.n}`, e.elite ? 'Arriva un’élite!' : '', e.elite ? 'elite' : '', 1.8); break;
      case 'clear': if (!e.last) H.banner('Ondata superata!', `+${(e.n * 100).toLocaleString('it-IT')} punti`, 'good', 1.6); break;
      case 'boss-in': H.banner('Attenzione!', BOSSES[S.o.boss]?.name + ' sta arrivando', 'boss', 2.2); break;
      case 'phase': this.stopT = Math.max(this.stopT, 0.12); H.banner(`Fase ${e.phase + 1}`, e.phase === 2 ? 'Ultimo sforzo!' : 'Si arrabbia…', 'boss', 1.6); break;
      case 'boss-dead': this.stopT = Math.max(this.stopT, 0.25); H.banner(`${BOSSES[e.id].name} distrutto!`, '', 'good big', 2.5); break;
      case 'weapon': H.pop(e.x, e.y, e.max ? 'Arma al massimo! +250' : e.up ? `${WEAPONS[e.w].name} Lv ${e.lv}!` : WEAPONS[e.w].name, 'big'); break;
      case 'heal': H.pop(e.x, e.y, `+${e.v} vita`, 'heal'); break;
      case 'shield': H.pop(e.x, e.y, 'Scudo!', 'heal'); break;
      case 'down': H.banner(`G${e.p + 1} è a terra!`, 'Stagli vicino 2 secondi per rialzarlo', 'bad', 2); break;
      case 'revive': H.pop(e.x, e.y, 'In piedi!', 'heal'); break;
      case 'second': H.banner('Seconda vita!', '', 'good', 1.5); break;
      case 'combo-lost': H.pop(S.players[0].x, S.players[0].y, `Combo ${e.n}`, 'small'); break;
      case 'airlock-warn': H.banner('Portellone in apertura!', 'Tieniti lontano dai pozzi', 'bad', 1.6); break;
      case 'fall': H.pop(e.x, e.y, 'Caduto!', 'crit'); break;
      case 'gadget': H.pop(e.x, e.y, ({ torretta: 'Torretta!', mina: 'Mina!', bolla: 'Bolla!', rallenta: 'Rallenta!' })[e.g], 'small'); break;
    }
  }
  // the level-up cards: keys / controllers move a cursor per seat (mouse and touch click the cards)
  cardsInput() {
    const S = this.sim;
    S.players.forEach((p, i) => {
      if (p.picked || this.o.seats[i].device === 'cpu') return;
      const n = this.input.nav(i);
      if (n.num >= 0 && n.num < p.offer.length) { this.pickCard(i, n.num); return; }
      if (n.reroll && p.rerolls > 0) { this.pickCard(i, 9); return; }
      if (n.dx) { this.hud.cursor[i] = (this.hud.cursor[i] + n.dx + p.offer.length) % p.offer.length; this.hud.markCursor(); this.snd.event({ k: 'pick' }); }
      if (n.ok) this.pickCard(i, this.hud.cursor[i]);
    });
  }
  pickCard(i, k) {
    const p = this.sim.players[i]; if (!p || p.picked || this.sim.state !== 'choose') return;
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
    this.o.onPause?.(on);
    this.last = performance.now();
  }
  end() {
    if (this.over) return;
    this.over = true;
    this.root.classList.remove('dz-root');
    this.input.touch?.show(false);
    const S = this.sim, R = S.result, o = this.o;
    const r = { ...R, mode: o.mode, mission: S.mission?.id || null, arena: S.o.arena, diff: o.diff || 'normale', daily: o.daily?.key || null, twist: S.twist, players: R.players, n: S.players.length };
    if (S.mission) r.stars = missionStars(S.mission, R);
    r.gettoni = runGettoni({ ...r, waves: R.waves });
    this.hud.banner(R.won ? (S.mission ? 'Missione compiuta!' : 'Vittoria!') : o.mode === 'sopravvivenza' ? `Resistito ${R.waves} ondate` : 'Sconfitto!', '', R.won ? 'good big' : 'bad big', 3);
    setTimeout(() => o.onEnd?.(r), o.endDelay ?? 1600);
  }
  destroy() {
    cancelAnimationFrame(this.raf);
    this.ro?.disconnect(); document.removeEventListener('visibilitychange', this.onVis);
    this.input?.destroy(); this.hud?.destroy();
    this.view?.dispose();
    this.root.innerHTML = ''; this.root.classList.remove('dz-root');
  }
}
export { MISSIONS, ENEMIES, ENEMY_IDS, CARDS };
