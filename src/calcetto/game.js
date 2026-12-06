// Calcetto Baso — the live game: wires the simulation (sim.js), the three.js view (view.js), input
// (keyboard zones, pads, touch), the HUD, commentary text, sounds, goal replays and the pause menu hooks.
//   const g = new CalcettoGame(root, { variant, teams: ['stelle', 'pomodori'], seats: [{ team: 0, dev: 'kb1' }], ... });
//   await g.start();  g.step(dt); g.togglePause(); g.destroy();   onPause(on) / onEnd(result) callbacks.
// Online (o.net = { role: 'host'|'guest', room, me, order, names }): every human is one sim seat; the host runs the
// sim and serves the guests (CcHost), a guest draws a mirror sim fed by snapshots (CcGuest, src/calcetto/online.js).
import * as THREE from 'three';
import { pixelRatio } from '../ui/quality.js';
import { FrameGuard } from '../ui/perfguard.js';
import { rumble } from '../ui/gamepad.js';
import { csfx, music } from '../ui/audio.js';
import { Sim, RigoriSim } from './sim.js';
import { CalcettoView } from './view.js';
import { CalcettoInput, CalcettoTouch, KEYHELP } from './input.js';
import { teamById, kitsFor, crestSvg, SEAT_COLORS, SAY, pick } from './data.js';
import { CcHost, CcGuest } from './online.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const mmss = (t) => `${Math.floor(Math.max(0, t) / 60)}:${String(Math.floor(Math.max(0, t) % 60)).padStart(2, '0')}`;

export class CalcettoGame {
  constructor(root, opts) {
    this.root = root;
    this.o = { variant: 'calcio', teams: ['stelle', 'pomodori'], seats: [{ team: 0, dev: 'kb1' }], skill: [0.7, 0.7], duration: 180, per: 1, seed: null, tier: 'high', volume: 1, replay: true, kicks: 5, first: 0, label: '', ...opts };
    this.seed = this.o.seed ?? ((Date.now() & 0xffffff) + 7);
    this.paused = false; this.over = false; this.clock = 0; this.hold = false; this.sayN = 0; this.rec = []; this.replay = null; this.goalAt = -1; this.replayDone = false; this.hintT = 0; this.ended = false;
    this.tmp = { x: 0, y: 0, a: false, b: false };
    this.online = this.o.net || null; this.guest = this.online?.role === 'guest'; this.me = this.online?.me ?? 0;
    if (this.online) this.o.replay = false; // the match never stops online
  }
  async start() {
    const o = this.o, root = this.root, rig = o.variant === 'rigori';
    const A = teamById(o.teams[0]), B = teamById(o.teams[1]);
    this.teams = [A, B]; this.kits = kitsFor(A, B);
    const humans = o.seats.filter((s) => s.dev && s.dev !== 'cpu');
    this.seatInfo = humans.map((s, i) => ({ ...s, color: SEAT_COLORS[i], label: this.online ? (i === this.me ? 'TU' : String(s.name || `G${i + 1}`).slice(0, 2).toUpperCase()) : `G${i + 1}` }));
    const base = { seed: this.seed, skill: o.skill, seats: this.seatInfo.map((s) => ({ team: s.team })), per: o.per, duration: o.duration };
    this.sim = rig ? new RigoriSim({ ...base, kicks: o.kicks, first: o.first }) : new Sim({ ...base, variant: o.variant });
    root.innerHTML = `<canvas class="cc-cv"></canvas><div class="cc-hud ${rig ? 'rig' : ''} ${o.variant === 'dischetto' ? 'puck' : ''}">
      <div class="cc-top">
        <div class="cc-team l" style="--c:${this.kits[0].c1}">${crestSvg(A, 44)}<div><b>${esc(A.name)}</b><small id="cc-sl"></small></div></div>
        <div class="cc-board"><b class="cc-s0" id="cc-s0">0</b><div class="cc-clock"><span id="cc-clock">${rig ? 'Rigori' : mmss(this.sim.clock)}</span><em id="cc-tag"></em></div><b class="cc-s1" id="cc-s1">0</b></div>
        <div class="cc-team r" style="--c:${this.kits[1].c1}"><div><b>${esc(B.name)}</b><small id="cc-sr"></small></div>${crestSvg(B, 44)}</div>
      </div>
      ${rig ? '<div class="cc-dots" id="cc-dots"></div>' : ''}
      <div class="cc-label">${esc(o.label || '')}</div>
      <div class="cc-say" id="cc-say"></div><div class="cc-sub" id="cc-sub"></div>
      <div class="cc-count" id="cc-count"></div>
      <div class="cc-replay" id="cc-replay"><i></i><b>Replay</b><button class="cc-skip" data-a="cc-skip" id="cc-skip">Salta</button></div>
      <div class="cc-hint" id="cc-hint"></div>
      <button class="cc-pausebtn" id="cc-pausebtn" aria-label="Pausa">II</button>
      <div class="cc-flash" id="cc-flash"></div>
    </div>`;
    this.cv = root.querySelector('.cc-cv'); this.$ = (id) => root.querySelector('#' + id);
    const tier = this.tier = o.tier;
    const r = this.renderer = new THREE.WebGLRenderer({ canvas: this.cv, antialias: tier !== 'low', powerPreference: 'high-performance' });
    r.setPixelRatio(pixelRatio(1.75)); r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.0;
    const setPR = (pr) => { if (Math.abs(r.getPixelRatio() - pr) < 0.01) return false; r.setPixelRatio(pr); this.resize(); };
    this.guard = new FrameGuard([
      { fps: 45, run: () => setPR(1) },
      { fps: 34, run: () => { if (this.view.crowdN < 400) return false; this.view.crowd.heads.visible = this.view.crowd.bodies.visible = false; } },
      { fps: 26, run: () => setPR(0.75) },
    ]);
    const touchSeats = this.seatInfo.map((s, i) => ({ ...s, i })).filter((s) => s.dev === 'touch');
    this.touchUI = touchSeats.length > 0;
    this.view = new CalcettoView(r, this.sim, this.kits, { tier, seats: this.seatInfo, w: root.clientWidth || innerWidth, h: root.clientHeight || innerHeight });
    this.input = new CalcettoInput(this.seatInfo.map((s) => s.dev), { onPause: () => this.togglePause() });
    if (touchSeats.length) this.touch = new CalcettoTouch(root.querySelector('.cc-hud'), touchSeats, this.input);
    root.querySelector('#cc-pausebtn').addEventListener('click', () => this.togglePause());
    root.querySelector('#cc-skip').addEventListener('click', () => this.skipReplay());
    this.onVis = () => { if (document.hidden && !this.paused && !this.over && !this.online) this.togglePause(true); };
    document.addEventListener('visibilitychange', this.onVis);
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(root);
    this.resize();
    try { music.setMood?.('derby'); csfx.crowd(0.28); } catch {}
    if (this.online) this.startNet();
    this.updateHud(true);
    this.showHint();
    this.last = performance.now();
    this.loop = this.loop.bind(this);
    this.raf = requestAnimationFrame(this.loop);
    document.activeElement?.blur?.();
  }
  startNet() {
    const N = this.online;
    if (N.role === 'host') {
      this.net = new CcHost(N.room, this.sim, { order: N.order });
      this.net.onAway = (i, away) => this.sub(`${this.seatInfo[i]?.name || `G${i + 1}`} ${away ? 'si è disconnesso: gioca la CPU' : 'è tornato'}`, 2600);
    } else {
      this.net = new CcGuest(N.room, this.sim, { me: this.me });
      this.net.onEnd = (r) => { if (this.ended) return; this.ended = true; this.over = true; this.result = r; try { csfx.crowd(0.1); } catch {} this.o.onEnd?.(r); };
    }
  }
  resize() {
    const w = this.root.clientWidth || innerWidth, h = this.root.clientHeight || innerHeight;
    this.W = w; this.H = h; this.renderer.setSize(w, h, false);
    const port = h > w, hud = this.root.querySelector('.cc-hud');
    hud.classList.toggle('port', port); hud.classList.toggle('compact', w < 760 || h < 520); hud.classList.toggle('touch', this.touchUI);
    const topPad = w < 760 ? 0.2 : 0.17;
    this.view.layout(w, h, [this.touchUI && port ? -0.6 : -0.95, 1 - topPad * 1.45]);
  }
  showHint() {
    const el = this.$('cc-hint'); if (!el) return;
    const rows = this.seatInfo.map((s, i) => { if (this.online && i !== this.me) return ''; const k = KEYHELP[s.dev] || KEYHELP[(s.dev || '').startsWith('pad') ? 'pad' : 'touch'] || ['', '', '']; return s.dev === 'touch' && this.seatInfo.length === 1 ? '' : `<span style="--c:${s.color}"><i></i>${this.seatInfo.length > 1 && !this.online ? `G${i + 1} ` : ''}<b>${k[0]}</b> muovi · <b>${k[1]}</b> ${this.o.variant === 'rigori' ? 'tira' : 'passa / tira'} · <b>${k[2]}</b> ${this.o.variant === 'rigori' ? 'tuffo' : this.o.variant === 'dischetto' ? 'scatto' : 'scatto · contrasto · cambia'}</span>`; }).filter(Boolean);
    el.innerHTML = rows.join('');
    el.classList.toggle('on', rows.length > 0); this.hintT = 6.5;
  }

  // ───────── frame
  loop(now) {
    this.raf = requestAnimationFrame(this.loop);
    const dt = Math.max(0, Math.min(0.05, (now - this.last) / 1000)); this.last = Math.max(this.last, now);
    if (this.hold) return; // tests drive step() / render() themselves
    if (!this.paused || this.online) this.step(dt);
    this.render();
    if (!this.paused && !this.replay) this.guard?.tick();
  }
  readInput() {
    const sim = this.sim, o = this.tmp;
    this.seatInfo.forEach((s, i) => {
      if (this.online && i !== this.me) { if (this.net instanceof CcHost) sim.setInput(i, this.net.input(i)); return; }
      if (this.paused) { sim.setInput(i, { x: 0, y: 0, a: false, b: false }); return; }
      this.input.read(i, o);
      const [px, py] = this.view.screenToPitch(o.x, o.y);
      this.pressed = this.pressed || (o.a || o.b);
      sim.setInput(i, { x: px, y: py, a: o.a, b: o.b });
    });
  }
  step(dt) {
    if (this.over && this.ended) { this.view.sync(dt, this.sim); return; }
    this.clock += dt;
    if (this.guest) { this.stepGuest(dt); return; }
    if (this.replay) { this.stepReplay(dt); return; }
    this.pressed = false;
    this.readInput();
    const sim = this.sim, t0 = sim.tick;
    sim.step(dt);
    const evs = sim.drainEvents();
    if (this.net) { for (const e of evs) this.net.event(e); if (!this.ended) this.net.update(dt); }
    this.handleEvents(evs);
    if (sim.tick !== t0) this.record();
    this.maybeReplay();
    this.view.sync(dt, sim);
    this.hudT = (this.hudT || 0) - dt; if (this.hudT <= 0) { this.hudT = 0.1; this.updateHud(); }
    if (this.hintT > 0 && sim.phase === 'play') { this.hintT -= dt; if (this.hintT <= 0 || this.pressedEver) this.$('cc-hint')?.classList.remove('on'); }
    if (this.pressed) this.pressedEver = true;
    if (sim.phase === 'over' && sim.overT > (sim.rs ? 2.6 : 3.2)) this.finish();
  }
  // guest: input up, the host's world down (the mirror sim is never stepped here)
  stepGuest(dt) {
    const sim = this.sim, o = this.tmp;
    this.input.read(this.me, o);
    const [px, py] = this.view.screenToPitch(o.x, o.y);
    if (o.a || o.b) this.pressedEver = true;
    this.net.sendInput(this.paused || this.ended ? { x: 0, y: 0, a: false, b: false } : { x: px, y: py, a: o.a, b: o.b }, dt);
    this.net.update();
    this.handleEvents(this.net.takeEvents());
    this.view.sync(dt, sim);
    this.hudT = (this.hudT || 0) - dt; if (this.hudT <= 0) { this.hudT = 0.1; this.updateHud(); }
    if (this.hintT > 0 && sim.phase === 'play') { this.hintT -= dt; if (this.hintT <= 0 || this.pressedEver) this.$('cc-hint')?.classList.remove('on'); }
  }
  render() { this.view.render(); }

  // ───────── events: sounds, commentary, rumble
  say(text, cls = '', ms = 1700) {
    const el = this.$('cc-say'); if (!el) return;
    el.textContent = text; el.className = `cc-say on ${cls}`; void el.offsetWidth; el.classList.add('pop');
    clearTimeout(this.sayTO); this.sayTO = setTimeout(() => { el.className = 'cc-say'; }, ms);
  }
  sub(text, ms = 2600) { const el = this.$('cc-sub'); if (!el) return; el.textContent = text; el.classList.toggle('on', !!text); clearTimeout(this.subTO); if (text) this.subTO = setTimeout(() => el.classList.remove('on'), ms); }
  handleEvents(evs) {
    const sim = this.sim, snd = this.o.volume > 0;
    for (const e of evs) {
      this.view.event(e);
      const p = (f) => { if (snd) try { f(); } catch {} };
      this.sayN++;
      switch (e.k) {
        case 'count': p(() => csfx.count(e.n)); { const el = this.$('cc-count'); el.textContent = e.n; el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); } break;
        case 'whistle':
          p(() => csfx.whistle(e.type === 'end'));
          if (e.type === 'start') { const el = this.$('cc-count'); el.textContent = sim.rs ? '' : 'Via!'; el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); setTimeout(() => { if (el.textContent === 'Via!') el.textContent = ''; }, 700); }
          else { this.say(e.winner < 0 ? 'FISCHIO FINALE' : 'FINITA!', 'end', 2400); }
          break;
        case 'kick': p(() => csfx.kick(e.s / 38, e.pass)); if (e.s > 33 && !sim.rs) this.say(pick(SAY.power, this.sayN), 'small', 900); break;
        case 'bump': p(() => csfx.touch()); break;
        case 'trap': p(() => csfx.touch()); break;
        case 'wall': p(() => csfx.wall(e.s)); break;
        case 'post': p(() => csfx.post()); this.say(pick(SAY.post, this.sayN), 'small', 1200); rumble(0.2, 100); break;
        case 'net': p(() => csfx.net()); break;
        case 'dash': p(() => csfx.dash()); break;
        case 'smash': p(() => csfx.smash()); break;
        case 'tackle': p(() => csfx.tackle()); this.say(pick(SAY.tackle, this.sayN), 'small', 900); rumble(0.3, 120); break;
        case 'save': p(() => csfx.save()); if (!e.grab || sim.rs) this.say(pick(SAY.save, this.sayN), 'small', 1200); break;
        case 'golden': this.say('GOL D’ORO!', 'gold', 2600); this.sub('Il prossimo gol vince la partita', 3200); p(() => csfx.whistle()); break;
        case 'goal': {
          p(() => csfx.goal(e.golden ? 1.4 : 1)); rumble(0.7, 360);
          const T = this.teams[e.team];
          this.say(e.golden ? 'GOL D’ORO!' : pick(SAY.goal, sim.tick), `goal ${e.golden ? 'gold' : ''}`, 2800);
          this.sub(sim.rs ? `${T.name} segna!` : `${T.name} · ${e.score[0]} – ${e.score[1]}`, 3000);
          this.$('cc-flash').className = 'cc-flash on'; setTimeout(() => this.$('cc-flash')?.classList.remove('on'), 160);
          this.goalAt = this.clock; this.replayDone = false; this.replayFrom = this.clock;
          this.updateHud(true);
          break;
        }
        case 'miss': p(() => csfx.miss()); this.say(e.out === 'saved' ? 'PARATO!' : pick(SAY.miss, this.sayN), 'miss', 1600); break;
        case 'round': {
          const T = this.teams[e.team], humanK = this.seatInfo.some((s) => s.team === e.team), humanG = this.seatInfo.some((s) => s.team !== e.team);
          this.sub(`Rigore per ${T.name}${e.sudden ? ' · a oltranza' : ''}`, 2200);
          const el = this.$('cc-hint'); if (el && (humanK || humanG)) { el.innerHTML = humanK ? '<span><b>Su / Giù</b> mira · tieni <b>TIRA</b> per la potenza e rilascia</span>' : '<span><b>Stick</b> muovi il portiere · <b>TIRA</b> o <b>SCATTO</b> per tuffarti</span>'; el.classList.add('on'); this.hintT = 3.4; }
          break;
        }
        default:
      }
    }
  }
  updateHud(force) {
    const sim = this.sim, s = sim.score;
    const set = (id, v) => { const el = this.$(id); if (el && el.textContent !== String(v)) { el.textContent = v; el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); } };
    set('cc-s0', s[0]); set('cc-s1', s[1]);
    const clk = this.$('cc-clock'), tag = this.$('cc-tag');
    if (sim.rs) {
      const r = sim.rs; clk.textContent = r.sudden ? 'A oltranza' : `${Math.min(r.n, Math.max(r.taken[0], r.taken[1]) + (r.st === 'result' ? 0 : 1))}/${r.n}`; tag.textContent = '';
      const dots = this.$('cc-dots');
      if (dots) { const row = (t) => { const arr = r.res[t], n = Math.max(r.n, arr.length); return `<div style="--c:${this.kits[t].c1}">${Array.from({ length: n }, (_, i) => `<i class="${arr[i] === 1 ? 'g' : arr[i] === 0 ? 'm' : ''}"></i>`).join('')}</div>`; }; const h = row(0) + row(1); if (this.dotsH !== h) { dots.innerHTML = h; this.dotsH = h; } }
    } else {
      clk.textContent = sim.golden ? mmss(sim.goldenT) : mmss(sim.clock);
      tag.textContent = sim.golden ? 'Gol d’oro' : sim.cfg.scoreLimit ? `primo a ${sim.cfg.scoreLimit}` : '';
      clk.classList.toggle('low', !sim.golden && sim.clock < 20 && sim.phase === 'play');
    }
    if (force) this.root.querySelector('.cc-hud')?.classList.toggle('golden', !!sim.golden);
  }

  // ───────── goal replays: a small ring buffer of states, played back slowly after the celebration
  record() {
    const sim = this.sim; if (sim.rs) return;
    const b = sim.ball;
    this.rec.push({ t: this.clock, phase: sim.phase, ball: { x: b.x, y: b.y, vx: b.vx, vy: b.vy, owner: b.owner }, players: sim.players.map((p) => ({ id: p.id, team: p.team, role: p.role, x: p.x, y: p.y, vx: p.vx, vy: p.vy, fx: p.fx, fy: p.fy, dash: p.dash, dx: p.dx, dy: p.dy, stun: p.stun, rec: p.rec, charge: p.charge, stam: p.stam, exh: p.exh, ctrl: -1, inp: { x: p.inp.x, y: p.inp.y } })) });
    while (this.rec.length && this.rec[0].t < this.clock - 7) this.rec.shift();
  }
  maybeReplay() {
    const sim = this.sim;
    if (!this.o.replay || sim.rs || this.replayDone || this.goalAt < 0 || (sim.phase !== 'goal')) return;
    if (this.clock - this.goalAt < 1.5 && sim.t > 0.9) return;
    if (this.seatInfo.length === 0 && false) return;
    this.replayDone = true;
    const from = this.goalAt - 3.4, frames = this.rec.filter((f) => f.t >= from);
    if (frames.length < 20) return;
    this.replay = { frames, t: frames[0].t, end: frames[frames.length - 1].t, speed: 0.7 }; this.armed = false;
    this.root.querySelector('.cc-hud').classList.add('replaying'); this.$('cc-say').className = 'cc-say'; this.sub('');
  }
  stepReplay(dt) {
    const R = this.replay; R.t += dt * R.speed;
    let any = false; { const o = this.tmp; this.seatInfo.forEach((q, i) => { this.input.read(i, o); if (o.a || o.b) any = true; }); }
    if (!any) this.armed = true; else if (this.armed) { this.skipReplay(); return; }
    if (!this.replay) return;
    if (R.t >= R.end) { this.skipReplay(); return; }
    const f = R.frames; let i = 0; while (i < f.length - 2 && f[i + 1].t < R.t) i++;
    const A = f[i], B = f[i + 1] || A, k = B.t > A.t ? Math.min(1, Math.max(0, (R.t - A.t) / (B.t - A.t))) : 0, L = (a, b) => a + (b - a) * k;
    const S = this.rs || (this.rs = { players: A.players.map((p) => ({ ...p, inp: { x: 0, y: 0 } })), ball: { ...A.ball } });
    S.phase = A.phase;
    S.players.forEach((p, j) => { const a = A.players[j], b = B.players[j]; Object.assign(p, a, { x: L(a.x, b.x), y: L(a.y, b.y), vx: a.vx, vy: a.vy, ctrl: -1 }); p.inp = a.inp; });
    Object.assign(S.ball, A.ball, { x: L(A.ball.x, B.ball.x), y: L(A.ball.y, B.ball.y) });
    this.view.sync(dt * R.speed, S);
  }
  skipReplay() {
    if (!this.replay) return;
    this.replay = null; this.rs = null; this.armed = false;
    this.root.querySelector('.cc-hud').classList.remove('replaying');
    this.view.hop.h = 0; this.view.hop.v = 0;
    this.last = performance.now();
  }

  // ───────── pause / end
  togglePause(force) {
    if (this.over) return;
    this.paused = force ?? !this.paused;
    this.input.keys.clear();
    if (!this.guest) for (const s of this.seatInfo) { const i = this.seatInfo.indexOf(s); if (!this.online || i === this.me) this.sim.setInput(i, { x: 0, y: 0, a: false, b: false }); }
    this.root.classList.toggle('dz-root', !this.paused);
    try { csfx.crowd(this.paused ? 0.05 : 0.28); } catch {}
    this.o.onPause?.(this.paused);
  }
  finish() {
    if (this.ended) return;
    this.ended = true; this.over = true;
    const sim = this.sim, R = sim.result || { winner: -1, score: sim.score.slice() };
    const r = {
      variant: this.o.variant, teams: this.o.teams.slice(), score: R.score.slice(), winner: R.winner, why: R.why, golden: !!R.golden, penalties: !!R.penalties, draw: !!R.draw,
      stats: sim.stats, seats: this.seatInfo.map((s) => ({ team: s.team, dev: s.dev })), humanTeams: [...new Set(this.seatInfo.map((s) => s.team))], duration: this.o.duration, seed: this.seed, label: this.o.label,
      kicks: sim.rs ? { goals: sim.rs.goals.slice(), res: sim.rs.res.map((a) => a.slice()), n: sim.rs.n } : null, shootout: sim.rs ? sim.rs.goals.slice() : null,
    };
    if (this.online) { r.online = true; r.names = this.seatInfo.map((s) => String(s.name || '')); }
    this.result = r;
    try { csfx.crowd(0.1); } catch {}
    if (this.net instanceof CcHost) this.net.end(r);
    this.o.onEnd?.(r);
  }
  destroy() {
    cancelAnimationFrame(this.raf); clearTimeout(this.sayTO); clearTimeout(this.subTO);
    this.net?.dispose?.(); this.net = null;
    document.removeEventListener('visibilitychange', this.onVis);
    this.ro?.disconnect(); this.input?.destroy(); this.touch?.destroy();
    try { csfx.crowd(0); } catch {}
    this.view?.dispose();
    this.renderer?.dispose(); this.renderer?.forceContextLoss?.();
    this.root.innerHTML = '';
  }
}
