// Cometa — a live sortie: simulation (fixed 60 Hz with an accumulator, at most 4 steps a frame) + view + HUD +
// input + sound, a touch of hit-stop, pause, the end of the match.
// window.__cometa (set by the screen) = { game, sim, step, render, hold } for deterministic headless tests.
import { CometaSim, DT } from './sim.js';
import { CometaView } from './view.js';
import { CometaHud } from './hud.js';
import { CometaInput } from './input.js';
import { CometaSound } from './sound.js';
import { MISSIONS, CAPS, SUBS, missionStars } from './meta.js';
import { pixelRatio } from '../ui/quality.js';
import { FrameGuard } from '../ui/perfguard.js';

export class CometaGame {
  // o: { mode, mission, diff, daily, skirmish, seats: [{ device, hull, paint }], tier, volume, touchUI, invertY, seed, manual, preserve, onPause, onEnd }
  constructor(root, o) {
    this.root = root; this.o = o; this.paused = false; this.over = false; this.acc = 0; this.hold = false; this.stopT = 0; this.frames = 0;
    this.seed = o.seed ?? o.daily?.seed ?? ((Date.now() & 0xffffff) + 7);
  }
  async start() {
    const o = this.o, root = this.root, D = o.daily;
    root.classList.add('dz-root');
    root.innerHTML = '<canvas class="cm-cv"></canvas>';
    const sim = this.sim = new CometaSim({
      seed: this.seed, mode: o.mode, mission: o.mode === 'campagna' ? o.mission : null, diff: o.diff || 'normale', skirmish: o.skirmish, daily: D,
      players: o.seats.map((s) => ({ hull: D ? D.hull : s.hull, bot: s.device === 'cpu' })),
    });
    this.inputs = o.seats.map(() => ({}));
    this.nv = o.seats.length;
    const tier = this.tier = o.tier || 'high';
    this.view = new CometaView(root.querySelector('canvas'), sim, { tier, views: this.nv, paints: o.seats.map((s) => s.paint), preserve: o.preserve });
    this.basePR = pixelRatio(this.nv > 1 ? 1.25 : 1.6);
    this.pr = this.basePR;
    const setPR = (pr) => { if (Math.abs(this.view.renderer.getPixelRatio() - pr) < 0.01) return false; this.pr = pr; this.resize(); };
    this.guard = new FrameGuard([
      { fps: 48, run: () => setPR(Math.min(1, this.basePR)) },
      { fps: 40, run: () => this.view.setQuality('bloom') },
      { fps: 34, run: () => this.view.setQuality('particles') },
      { fps: 30, run: () => this.view.setQuality('rocks') },
      { fps: 26, run: () => setPR(0.75) },
    ]);
    this.hud = new CometaHud(root, sim, { nv: this.nv, touchUI: o.touchUI, onPause: () => this.togglePause() });
    this.input = new CometaInput(root, o.seats.map((s) => s.device), this.view, { onPause: () => this.togglePause(), touchUI: o.touchUI, invertY: o.invertY, live: () => !this.paused && !(this.over && performance.now() > this.overAt + 900) });
    this.snd = new CometaSound((o.volume ?? 1) > 0);
    this.resize();
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(root);
    this.onVis = () => { if (document.hidden && !this.paused && !this.over) this.togglePause(true); };
    document.addEventListener('visibilitychange', this.onVis);
    const M = sim.mission;
    if (D) this.hud.banner('Sfida del giorno', `${D.twist.name} · ${D.waves} ondate`, 'big', 2.6);
    else if (M) this.hud.banner(`Missione ${M.id} · ${M.name}`, M.tip, 'big', 3.2);
    else if (sim.type === 'skirmish') this.hud.banner(o.skirmish?.kind === 'squadre' ? 'Squadre' : 'Tutti contro tutti', `Primo a ${sim.limit} abbattimenti`, 'big', 2.4);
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
    this.hud.layout(this.view.vps);
    const h = this.hud.el; h.classList.toggle('compact', W < 760 || H < 520); h.classList.toggle('portrait', H > W);
  }
  loop(now) {
    this.raf = requestAnimationFrame(this.loop);
    const dt = Math.max(0, Math.min(0.1, (now - this.last) / 1000)); this.last = now;
    if (this.hold) return; // tests drive step() / render() themselves
    this.step(dt);
    this.render();
    if (!this.paused) this.guard.tick();
  }
  step(dt) {
    if (this.paused) { this.pollPause(); return; }
    if (this.stopT > 0) this.stopT -= dt;
    else {
      this.acc += dt;
      let n = 0;
      while (this.acc >= DT && n < 4) { this.tick(); this.acc -= DT; n++; if (this.stopT > 0) { this.acc = 0; break; } }
      if (n >= 4) this.acc = 0;
    }
    this.view.update(this.paused ? 0 : dt);
    this.hud.update(dt, this.view, this.input);
  }
  pollPause() { for (let i = 0; i < this.inputs.length; i++) this.input.read(i, this.sim, this.inputs[i]); }
  tick() {
    const S = this.sim;
    for (let i = 0; i < this.inputs.length; i++) this.input.read(i, S, this.inputs[i]);
    S.step(DT, this.inputs);
    this.frames++;
    for (const e of S.ev) this.onEvent(e);
    S.ev.length = 0;
    if ((S.state === 'won' || S.state === 'lost') && !this.over) this.end();
  }
  local(p) { return p != null && p >= 0 && p < this.nv && this.o.seats[p]?.device !== 'cpu'; }
  near(e) {
    if (e.x == null) return 1e9;
    let d = 1e9; for (let i = 0; i < this.nv; i++) { const s = this.sim.S[i]; if (s?.alive) d = Math.min(d, Math.hypot(s.x - e.x, s.y - e.y, s.z - e.z)); }
    return d;
  }
  onEvent(e) {
    const S = this.sim, H = this.hud, mine = this.local(e.p);
    this.view.onEvent(e);
    H.event(e);
    this.snd.event(e, mine, this.near(e));
    switch (e.k) {
      case 'go': H.banner('Via!', S.type === 'skirmish' ? '' : 'Ingaggia i Corsari', '', 1.2); break;
      case 'wave': if (e.n > 1 || !S.mission) H.banner(e.total ? `Ondata ${e.n} di ${e.total}` : `Ondata ${e.n}`, e.aces ? 'Un asso corsaro guida l’attacco!' : 'Corsari in avvicinamento', e.aces ? 'bad' : '', 1.8); break;
      case 'clear': if (!e.last) H.banner('Ondata respinta!', S.type === 'survival' ? 'Scafo riparato, missili ricaricati' : '', 'good', 1.6); break;
      case 'kill':
        if (mine) this.stopT = Math.max(this.stopT, 0.035);
        if (S.type === 'skirmish') H.feedLine(`<b>${H.nameOf(e.by) || 'Asteroide'}</b> ➜ ${H.nameOf(e.i)}`);
        else if (e.victim >= 0 && this.nv > 1) H.feedLine(`${H.nameOf(e.i)} abbattuto`);
        break;
      case 'down': if (this.local(e.p) && S.type !== 'skirmish') H.banner(this.nv > 1 ? `G${e.p + 1} abbattuto!` : 'Abbattuto!', e.lives > 0 ? `Rientri in volo · ${e.lives} ${e.lives === 1 ? 'nave rimasta' : 'navi rimaste'}` : 'Nessuna nave di riserva', 'bad', 2); break;
      case 'shields-down': H.banner('Scudi abbattuti!', 'Lo scafo è vulnerabile: colpiscilo', 'good', 2.2); break;
      case 'engines': H.banner('Motori distrutti', `${CAPS[S.C[e.c].kind].name} rallenta`, 'good', 1.8); break;
      case 'sub': if (e.sub === 'hangar') H.banner('Hangar distrutto', 'Niente più rinforzi', 'good', 1.6); break;
      case 'cap-dead':
        if (e.team === 1) { H.banner(CAPS[e.kind].pts >= 3000 ? `${CAPS[e.kind].name} distrutta!` : `${CAPS[e.kind].name} distrutta`, '', 'good big', 2.4); this.stopT = Math.max(this.stopT, CAPS[e.kind].pts >= 3000 ? 0.2 : 0.08); }
        else H.banner(e.kind === 'cargo' ? 'Cargo perso!' : 'Stazione distrutta!', '', 'bad', 2);
        break;
      case 'jump': H.banner('Cargo al sicuro!', 'Salto completato', 'good', 1.6); break;
      case 'ally-hit': if (S.type === 'intercept' || S.type === 'escort') { const c = S.C[e.c]; if (c && c.hp < c.maxHp * 0.6) H.banner(S.type === 'intercept' ? 'La Polaris è sotto attacco!' : 'Un cargo è sotto attacco!', `${Math.round((c.hp / c.maxHp) * 100)}%`, 'bad', 1.4); } break;
    }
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
    this.over = true; this.overAt = performance.now();
    this.root.classList.remove('dz-root');
    this.input.touch?.show(false);
    const S = this.sim, R = S.result, o = this.o;
    const r = { ...R, mode: o.mode, mission: S.mission?.id || null, diff: o.diff || 'normale', daily: o.daily?.key || null, twist: S.twist, n: this.nv, skirmish: o.skirmish || null, hull: S.S[0].kind };
    if (S.mission) r.stars = missionStars(S.mission, R);
    const title = R.won ? (S.mission ? 'Missione compiuta!' : S.type === 'skirmish' ? 'Vittoria!' : 'Completata!') : S.type === 'survival' && !o.daily ? `Resistito ${R.waves} ondate` : S.type === 'skirmish' ? 'Sconfitta' : 'Missione fallita';
    const why = { cargo: 'Troppi cargo persi', station: 'La Polaris è caduta', pilots: 'Nessun pilota rimasto' }[R.why] || '';
    this.hud.banner(title, R.won ? '' : why, R.won ? 'good big' : 'bad big', 3);
    setTimeout(() => o.onEnd?.(r), o.endDelay ?? 1800);
  }
  destroy() {
    cancelAnimationFrame(this.raf);
    this.ro?.disconnect(); document.removeEventListener('visibilitychange', this.onVis);
    this.input?.destroy(); this.hud?.destroy();
    this.view?.dispose();
    this.root.innerHTML = ''; this.root.classList.remove('dz-root');
  }
}
export { MISSIONS, SUBS };
