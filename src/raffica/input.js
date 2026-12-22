// Raffica — input for 1-4 players on one screen. Every device ends up as the same input record the
// simulation reads (and an online client would send):
//   { mx, my, ax, ay, fire, dash, gadget, swap, pick, auto, assist }
// Devices per seat:
//   auto   single player: WASD/frecce + mouse, any controller, touch (whatever was used last)
//   kbm    WASD + mouse (LMB fire, RMB / E gadget, Space dash, Q swap)
//   kb1    WASD move, arrows aim and fire, Space dash, E gadget, Q swap
//   kb2    IJKL move + auto-aim, U dash, O gadget, Y swap
//   pad0-3 LS move, RS aim (fires past 0.35), RT fire, LB/A dash, RB/X gadget, Y swap, Start pause
//   touch  floating twin sticks + Scatto / Gadget / Cambio buttons ("mira automatica": no right stick)
//   cpu    a robot ally (autopilot)
import { autopilot } from './ai.js';

export const DEVICES = [
  { id: 'kbm', name: 'Tastiera e mouse', hint: 'WASD · mouse mira · clic spara · Spazio scatto · E gadget' },
  { id: 'kb1', name: 'Tastiera WASD + frecce', hint: 'WASD muovi · frecce mira e spara · Spazio scatto · E gadget' },
  { id: 'kb2', name: 'Tastiera IJKL', hint: 'IJKL muovi · mira automatica · U scatto · O gadget' },
  { id: 'pad0', name: 'Controller 1', hint: 'Stick sx muovi · stick dx mira · LB scatto · RB gadget' },
  { id: 'pad1', name: 'Controller 2', hint: 'Stick sx muovi · stick dx mira · LB scatto · RB gadget' },
  { id: 'pad2', name: 'Controller 3', hint: 'Stick sx muovi · stick dx mira · LB scatto · RB gadget' },
  { id: 'pad3', name: 'Controller 4', hint: 'Stick sx muovi · stick dx mira · LB scatto · RB gadget' },
  { id: 'touch', name: 'Touch', hint: 'Due levette sullo schermo' },
  { id: 'cpu', name: 'Robot alleato (CPU)', hint: 'Gioca da solo' },
];
export const devName = (id) => DEVICES.find((d) => d.id === id)?.name || 'Automatico';
export const isTouch = () => { try { return /[?&]touch\b/.test(location.search) || !!matchMedia('(pointer: coarse)').matches; } catch { return false; } };
export function padCount() { try { return [...(navigator.getGamepads?.() || [])].filter(Boolean).length; } catch { return 0; } }
// sensible devices for n seats
export function defaultSeats(n, touch = isTouch()) {
  if (n <= 1) return ['auto'];
  const pads = padCount();
  if (touch && !pads) return Array.from({ length: n }, (_, i) => (i === 0 ? 'touch' : 'cpu'));
  const list = [...Array.from({ length: pads }, (_, i) => `pad${i}`), 'kbm', 'kb2', 'kb1'];
  return Array.from({ length: n }, (_, i) => list[i] || 'cpu');
}

const KEYS = {
  move: { kbm: ['KeyW', 'KeyS', 'KeyA', 'KeyD'], kb1: ['KeyW', 'KeyS', 'KeyA', 'KeyD'], kb2: ['KeyI', 'KeyK', 'KeyJ', 'KeyL'], auto: ['KeyW', 'KeyS', 'KeyA', 'KeyD'] },
  aim: { kb1: ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'], auto: ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'] },
  dash: { kbm: ['Space', 'ShiftLeft'], kb1: ['Space', 'ShiftLeft'], kb2: ['KeyU', 'KeyH'], auto: ['Space', 'ShiftLeft'] },
  gadget: { kbm: ['KeyE'], kb1: ['KeyE'], kb2: ['KeyO'], auto: ['KeyE'] },
  swap: { kbm: ['KeyQ'], kb1: ['KeyQ'], kb2: ['KeyY'], auto: ['KeyQ'] },
  fire: { kbm: ['KeyF'], kb1: ['KeyF'], auto: ['KeyF'] },
};
const CONFIRM = new Set(['Enter', 'NumpadEnter', 'Space']); // held on "Riprendi" they must not dash as the run resumes
const GAME_KEYS = new Set(Object.values(KEYS).flatMap((m) => Object.values(m).flat()).concat(['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Enter', 'KeyR']));

export class RafficaInput {
  // seats: device id per player; view gives ground(px, py) for the mouse; opts: { onPause, autoAim (touch) }
  constructor(root, seats, view, o = {}) {
    this.root = root; this.seats = seats.slice(); this.view = view; this.o = o;
    this.keys = new Set(); this.kdown = []; this.mouse = { x: 0, y: 0, on: false, l: false, r: false, moved: 0 };
    this.last = seats.map(() => 'kb'); // 'auto' seat: which source was used last
    this.prevPad = {}; this.virt = seats.map(() => null); // tests / online can override a seat's record
    this.kd = (e) => {
      if (!e.isTrusted && !e.__raffica) return; // the menu pad bridge sends synthetic keys
      if (e.target?.closest?.('input, textarea, select')) return;
      if (e.code === 'Escape' || e.code === 'KeyP') { if (!e.repeat) this.o.onPause?.(); e.preventDefault(); e.stopPropagation(); return; }
      if (this.o.live && !this.o.live()) return; // pause and results: the buttons need Enter, Space and the arrows
      if (GAME_KEYS.has(e.code)) { e.preventDefault(); e.stopPropagation(); if (!e.repeat) this.kdown.push(e.code); if (!e.repeat || !CONFIRM.has(e.code)) this.keys.add(e.code); if (e.code.startsWith('Arrow')) this.mouse.on = false; }
    };
    this.ku = (e) => this.keys.delete(e.code);
    this.blur = () => { this.keys.clear(); this.mouse.l = this.mouse.r = false; };
    window.addEventListener('keydown', this.kd, true); window.addEventListener('keyup', this.ku, true); window.addEventListener('blur', this.blur);
    const cv = root.querySelector('canvas');
    this.pm = (e) => { if (e.pointerType !== 'mouse') return; const R = cv.getBoundingClientRect(); this.mouse.x = e.clientX - R.left; this.mouse.y = e.clientY - R.top; this.mouse.on = true; this.mouse.moved = performance.now(); };
    this.pd = (e) => { if (e.pointerType !== 'mouse') return; this.pm(e); if (e.button === 0) this.mouse.l = true; if (e.button === 2) this.mouse.r = true; };
    this.pu = (e) => { if (e.pointerType !== 'mouse') return; if (e.button === 0) this.mouse.l = false; if (e.button === 2) this.mouse.r = false; };
    this.ctx = (e) => e.preventDefault();
    cv.addEventListener('pointermove', this.pm); cv.addEventListener('pointerdown', this.pd); window.addEventListener('pointerup', this.pu); cv.addEventListener('contextmenu', this.ctx);
    const touchSeats = seats.map((d, i) => (d === 'touch' || (d === 'auto' && o.touchUI) ? i : -1)).filter((i) => i >= 0);
    this.touch = touchSeats.length ? new TouchSticks(root, touchSeats[0], { auto: !!o.autoAim }) : null;
  }
  any(list) { if (!list) return false; for (const c of list) if (this.keys.has(c)) return true; return false; }
  pads() { try { return [...(navigator.getGamepads?.() || [])].filter(Boolean); } catch { return []; } }
  pad(n) { const P = this.pads(); return P.find((p) => p.index === n) || P[n] || null; }
  // fills the record for seat i (sim gives the player's position for mouse aim and the autopilot)
  read(i, sim, out) {
    const dev = this.seats[i], p = sim.players[i];
    out.mx = 0; out.my = 0; out.ax = 0; out.ay = 0; out.fire = false; out.dash = false; out.gadget = false; out.swap = false; out.pick = -1; out.auto = false; out.assist = false;
    if (this.virt[i]) { Object.assign(out, this.virt[i]); return out; }
    if (dev === 'cpu') return autopilot(sim, i, out);
    const kb = dev === 'auto' ? 'auto' : dev;
    // keyboard
    const M = KEYS.move[kb];
    if (M) { out.my = (this.any([M[1]]) ? 1 : 0) - (this.any([M[0]]) ? 1 : 0); out.mx = (this.any([M[3]]) ? 1 : 0) - (this.any([M[2]]) ? 1 : 0); if (dev === 'auto' && (out.mx || out.my)) this.last[i] = 'kb'; }
    const AK = KEYS.aim[kb];
    if (AK) { const ay = (this.any([AK[1]]) ? 1 : 0) - (this.any([AK[0]]) ? 1 : 0), ax = (this.any([AK[3]]) ? 1 : 0) - (this.any([AK[2]]) ? 1 : 0); if (ax || ay) { out.ax = ax; out.ay = ay; out.fire = true; } }
    out.dash = this.any(KEYS.dash[kb]); out.gadget = this.any(KEYS.gadget[kb]); out.swap = this.any(KEYS.swap[kb]);
    if (this.any(KEYS.fire[kb])) out.fire = true;
    if (kb === 'kb2') out.auto = true;
    // mouse
    if ((dev === 'kbm' || dev === 'auto') && this.mouse.on && !out.ax && !out.ay && p && this.view) {
      const g = this._g || (this._g = [0, 0]);
      if (this.view.ground(this.mouse.x, this.mouse.y, g)) { const dx = g[0] - p.x, dy = g[1] - p.y, l = Math.hypot(dx, dy); if (l > 0.3) { out.ax = dx / l; out.ay = dy / l; } }
      if (this.mouse.l) out.fire = true;
      if (this.mouse.r) out.gadget = true;
      if (dev === 'auto') this.last[i] = 'mouse';
    }
    // keyboard only, nothing aimed: the sim picks the nearest target
    if (dev === 'auto' && !this.mouse.on && !out.ax && !out.ay) out.auto = true;
    // controller
    const pn = dev === 'auto' ? -1 : dev.startsWith('pad') ? +dev.slice(3) : null;
    const gp = pn === -1 ? this.pads().find((q) => q.buttons.some((b) => b.pressed) || Math.hypot(q.axes[0] || 0, q.axes[1] || 0) > 0.25 || Math.hypot(q.axes[2] || 0, q.axes[3] || 0) > 0.25) || (this.last[i] === 'pad' ? this.pads()[0] : null) : pn != null ? this.pad(pn) : null;
    if (gp) {
      const b = (k) => !!gp.buttons[k]?.pressed, v = (k) => gp.buttons[k]?.value || 0;
      let lx = gp.axes[0] || 0, ly = gp.axes[1] || 0; if (Math.hypot(lx, ly) < 0.18) lx = ly = 0;
      lx += (b(15) ? 1 : 0) - (b(14) ? 1 : 0); ly += (b(13) ? 1 : 0) - (b(12) ? 1 : 0);
      const rx = gp.axes[2] || 0, ry = gp.axes[3] || 0, rl = Math.hypot(rx, ry);
      if (lx || ly || rl > 0.25 || gp.buttons.some((q) => q.pressed)) { if (dev === 'auto') { this.last[i] = 'pad'; this.mouse.on = false; } }
      if (lx || ly) { out.mx = lx; out.my = ly; }
      if (rl > 0.25) { out.ax = rx / rl; out.ay = ry / rl; if (rl > 0.35) out.fire = true; }
      if (v(7) > 0.3) out.fire = true;
      if (b(4) || b(0)) out.dash = true;
      if (b(5) || b(2)) out.gadget = true;
      if (b(3)) out.swap = true;
      out.assist = true;
      // RT without the right stick: shoot where you walk
      if (out.fire && !out.ax && !out.ay && (lx || ly)) { const l = Math.hypot(lx, ly); out.ax = lx / l; out.ay = ly / l; }
      if (out.fire && !out.ax && !out.ay) out.auto = true;
      const key = gp.index, st = b(9);
      if (st && !this.prevPad[key]) this.o.onPause?.();
      this.prevPad[key] = st;
    }
    // touch
    if (this.touch && this.touch.seat === i) {
      const T = this.touch.s;
      if (T.mx || T.my) { out.mx = T.mx; out.my = T.my; if (dev === 'auto') this.last[i] = 'touch'; }
      if (T.ax || T.ay) { out.ax = T.ax; out.ay = T.ay; out.fire = T.fire; }
      if (T.dash) out.dash = true; if (T.gadget) out.gadget = true; if (T.swap) out.swap = true;
      if (this.touch.auto && !out.ax && !out.ay) out.auto = true;
    }
    const l = Math.hypot(out.mx, out.my); if (l > 1) { out.mx /= l; out.my /= l; }
    return out;
  }
  // edges for the level-up cards and menus: { dx, ok } per seat (keyboard / controller); keys pressed this frame
  nav(i) {
    const dev = this.seats[i], r = { dx: 0, ok: false, num: -1, reroll: false };
    const has = (c) => this.kdown.includes(c);
    if (dev === 'auto' || dev === 'kbm' || dev === 'kb1') {
      if (has('KeyA') || (dev !== 'kb1' && has('ArrowLeft'))) r.dx = -1; if (has('KeyD') || (dev !== 'kb1' && has('ArrowRight'))) r.dx = 1;
      if (has('Space') || (dev !== 'kb1' && has('Enter'))) r.ok = true;
      for (let k = 1; k <= 4; k++) if (has('Digit' + k)) r.num = k - 1;
      if (has('KeyR')) r.reroll = true;
    }
    if (dev === 'kb1') { if (has('ArrowLeft')) r.dx = -1; if (has('ArrowRight')) r.dx = 1; if (has('Enter')) r.ok = true; }
    if (dev === 'kb2') { if (has('KeyJ')) r.dx = -1; if (has('KeyL')) r.dx = 1; if (has('KeyU') || has('KeyO')) r.ok = true; }
    const pn = dev === 'auto' ? 0 : dev.startsWith('pad') ? +dev.slice(3) : null;
    const gp = pn != null ? (dev === 'auto' ? this.pads()[0] : this.pad(pn)) : null;
    if (gp) {
      const st = this.navPrev || (this.navPrev = {}), k = gp.index, b = (n) => !!gp.buttons[n]?.pressed, ax = gp.axes[0] || 0;
      const L = b(14) || ax < -0.6, R = b(15) || ax > 0.6, A = b(0), Y = b(3);
      const prev = st[k] || {};
      if (L && !prev.L) r.dx = -1; if (R && !prev.R) r.dx = 1; if (A && !prev.A) r.ok = true; if (Y && !prev.Y) r.reroll = true;
      st[k] = { L, R, A, Y };
    }
    return r;
  }
  endFrame() { this.kdown.length = 0; }
  clear() { this.keys.clear(); this.mouse.l = this.mouse.r = false; this.touch?.reset(); }
  destroy() {
    window.removeEventListener('keydown', this.kd, true); window.removeEventListener('keyup', this.ku, true); window.removeEventListener('blur', this.blur);
    window.removeEventListener('pointerup', this.pu);
    this.touch?.destroy();
  }
}

// ───────── touch: floating twin sticks (left half moves, right half aims and fires) + buttons
export class TouchSticks {
  constructor(root, seat, { auto = false } = {}) {
    this.seat = seat; this.auto = auto;
    this.s = { mx: 0, my: 0, ax: 0, ay: 0, fire: false, dash: false, gadget: false, swap: false };
    const el = this.el = document.createElement('div'); el.className = `rf-touch ${auto ? 'auto' : ''}`;
    el.innerHTML = `<div class="rf-tz rf-tz-l" data-z="l"><div class="rf-stick"><i></i></div></div>${auto ? '' : '<div class="rf-tz rf-tz-r" data-z="r"><div class="rf-stick aim"><i></i></div></div>'}
      <button class="rf-tb rf-tb-dash" data-b="dash" aria-label="Scatto">Scatto</button><button class="rf-tb rf-tb-gad" data-b="gadget" aria-label="Gadget">Gadget</button><button class="rf-tb rf-tb-swap" data-b="swap" aria-label="Cambia arma">⇄</button>`;
    root.appendChild(el);
    this.ptr = new Map();
    const R = 56;
    const down = (e) => {
      const z = e.target.closest('.rf-tz'); if (!z) return;
      e.preventDefault();
      const side = z.dataset.z; if ([...this.ptr.values()].some((p) => p.side === side)) return;
      this.ptr.set(e.pointerId, { side, ox: e.clientX, oy: e.clientY, x: e.clientX, y: e.clientY });
      try { z.setPointerCapture(e.pointerId); } catch {}
      const st = z.querySelector('.rf-stick'), r = z.getBoundingClientRect();
      st.style.left = `${e.clientX - r.left}px`; st.style.top = `${e.clientY - r.top}px`; st.classList.add('on');
      this.apply();
    };
    const move = (e) => { const p = this.ptr.get(e.pointerId); if (!p) return; e.preventDefault(); p.x = e.clientX; p.y = e.clientY; const dx = p.x - p.ox, dy = p.y - p.oy, d = Math.hypot(dx, dy); if (d > R * 1.4) { p.ox += dx * (1 - (R * 1.4) / d); p.oy += dy * (1 - (R * 1.4) / d); } this.apply(); };
    const up = (e) => { const p = this.ptr.get(e.pointerId); if (!p) return; this.ptr.delete(e.pointerId); const st = el.querySelector(`.rf-tz-${p.side} .rf-stick`); st?.classList.remove('on'); if (st) { st.style.left = ''; st.style.top = ''; } this.apply(); };
    el.addEventListener('pointerdown', down); el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('lostpointercapture', up);
    for (const b of el.querySelectorAll('[data-b]')) {
      const k = b.dataset.b, ids = new Set(); let at = 0, rel = 0;
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); ids.add(e.pointerId); try { b.setPointerCapture(e.pointerId); } catch {} clearTimeout(rel); at = performance.now(); this.s[k] = true; b.classList.add('on'); try { navigator.vibrate?.(8); } catch {} });
      const off = (e) => { ids.delete(e.pointerId); if (!ids.size) { b.classList.remove('on'); clearTimeout(rel); rel = setTimeout(() => { this.s[k] = false; }, Math.max(0, 80 - (performance.now() - at))); } }; // a very quick tap still lasts a frame on a slow phone
      b.addEventListener('pointerup', off); b.addEventListener('pointercancel', off); b.addEventListener('lostpointercapture', off);
    }
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    this.R = R;
  }
  apply() {
    const s = this.s; s.mx = s.my = s.ax = s.ay = 0; s.fire = false;
    for (const p of this.ptr.values()) {
      const dx = (p.x - p.ox) / this.R, dy = (p.y - p.oy) / this.R, m = Math.hypot(dx, dy), k = m > 1 ? 1 / m : 1;
      const st = this.el.querySelector(`.rf-tz-${p.side} .rf-stick i`); if (st) st.style.transform = `translate(${dx * k * this.R * 0.7}px, ${dy * k * this.R * 0.7}px)`;
      if (p.side === 'l') { if (m > 0.12) { s.mx = dx * k; s.my = dy * k; } }
      else if (m > 0.15) { s.ax = dx / m; s.ay = dy / m; s.fire = m > 0.35; }
    }
  }
  reset() { this.ptr.clear(); this.apply(); for (const k of ['dash', 'gadget', 'swap']) this.s[k] = false; this.el.querySelectorAll('.on').forEach((x) => x.classList.remove('on')); }
  // the buttons show their own cooldown; no swap button with a single weapon. d, g = share of the cooldown left
  sync(d, g, gadget, swap) {
    const key = `${Math.round(d * 40)}|${Math.round(g * 60)}|${gadget}|${swap}`; if (key === this.key) return; this.key = key;
    const [D, G, W] = this.btn || (this.btn = ['dash', 'gadget', 'swap'].map((k) => this.el.querySelector(`[data-b=${k}]`)));
    D.style.setProperty('--k', d); D.classList.toggle('wait', d > 0); G.style.setProperty('--k', g); G.classList.toggle('wait', g > 0);
    if (G.textContent !== gadget) G.textContent = gadget; W.style.display = swap ? '' : 'none';
  }
  show(on) { this.el.style.display = on ? '' : 'none'; }
  destroy() { this.el.remove(); }
}
