// Cometa — input for one or two pilots. Every device ends up as the record the simulation reads (and an
// online client would send):  { sx, sy, roll, thr, boost, fire, miss, dodge, next, assist, auto }
// Devices per seat:
//   auto   single player: mouse + keys, any controller, touch (whatever was used last)
//   kbm    mouse = virtual joystick (distance from the centre of your view), W/S throttle, A/D roll, Q/E roll
//          dodge, Space/Shift boost, left click fire, right click hold = lock / release = missile, T / Tab target
//   kb1    WASD steer, Space fire, Shift boost, E missile, Q dodge, R target (no mouse)
//   kb2    IJKL steer, H fire, U missile, N boost, Y dodge, O target
//   pad0-1 LS steer, RS roll + throttle, RT fire, LT lock / missile, A boost, B dodge (LB / RB to a side),
//          Y / X next target, Start pause; a little aim help
//   touch  floating stick (left), Turbo / Rollio / Missile / Fuoco / Bersaglio buttons; auto fire + aim help
//   cpu    the autopilot
import { autopilot } from './ai.js';

export const DEVICES = [
  { id: 'kbm', name: 'Tastiera e mouse', hint: 'Mouse guida · clic spara · clic destro missile · Spazio turbo · Q/E rollio' },
  { id: 'kb1', name: 'Tastiera WASD', hint: 'WASD guida · Spazio spara · Shift turbo · E missile · Q rollio' },
  { id: 'kb2', name: 'Tastiera IJKL', hint: 'IJKL guida · H spara · U missile · N turbo · Y rollio' },
  { id: 'pad0', name: 'Controller 1', hint: 'Stick sx guida · RT spara · LT missile · A turbo · B rollio' },
  { id: 'pad1', name: 'Controller 2', hint: 'Stick sx guida · RT spara · LT missile · A turbo · B rollio' },
  { id: 'cpu', name: 'Pilota automatico', hint: 'Vola da solo' },
];
export const devName = (id) => DEVICES.find((d) => d.id === id)?.name || 'Automatico';
export const isTouch = () => { try { return /[?&]touch\b/.test(location.search) || !!matchMedia('(pointer: coarse)').matches; } catch { return false; } };
export function padCount() { try { return [...(navigator.getGamepads?.() || [])].filter(Boolean).length; } catch { return 0; } }
export function defaultSeats(n) {
  if (n <= 1) return ['auto'];
  const pads = padCount();
  if (pads >= 2) return ['pad0', 'pad1'];
  if (pads === 1) return ['kbm', 'pad0'];
  return ['kbm', 'kb2'];
}

const K = {
  steer: { kb1: ['KeyW', 'KeyS', 'KeyA', 'KeyD'], kb2: ['KeyI', 'KeyK', 'KeyJ', 'KeyL'], kbm: ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'], auto: ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'] },
  thr: { kbm: ['KeyW', 'KeyS'], auto: ['KeyW', 'KeyS'] },
  roll: { kbm: ['KeyA', 'KeyD'], auto: ['KeyA', 'KeyD'] },
  dodgeL: { kbm: ['KeyQ'], auto: ['KeyQ'] }, dodgeR: { kbm: ['KeyE'], auto: ['KeyE'] },
  dodge: { kb1: ['KeyQ'], kb2: ['KeyY'] },
  boost: { kbm: ['Space', 'ShiftLeft'], auto: ['Space', 'ShiftLeft'], kb1: ['ShiftLeft'], kb2: ['KeyN'] },
  fire: { kbm: ['KeyF'], auto: ['KeyF'], kb1: ['Space'], kb2: ['KeyH'] },
  miss: { kbm: ['KeyR'], auto: ['KeyR'], kb1: ['KeyE'], kb2: ['KeyU'] },
  next: { kbm: ['KeyT', 'Tab'], auto: ['KeyT', 'Tab'], kb1: ['KeyR'], kb2: ['KeyO'] },
};
const GAME_KEYS = new Set(Object.values(K).flatMap((m) => Object.values(m).flat()));
const dz = (v, d = 0.15) => { const a = Math.abs(v); return a < d ? 0 : Math.sign(v) * Math.min(1, (a - d) / (1 - d)); };

export class CometaInput {
  // seats: device per pilot; view: for the mouse joystick centre; o: { onPause, touchUI, invertY, live() (false while the menus own the keyboard) }
  constructor(root, seats, view, o = {}) {
    this.root = root; this.seats = seats.slice(); this.view = view; this.o = o; this.inv = o.invertY ? -1 : 1;
    this.keys = new Set(); this.mouse = { x: 0, y: 0, on: false, l: false, r: false };
    this.last = seats.map((d) => (d === 'auto' && o.touchUI ? 'touch' : 'kb')); this.prevStart = {}; this.alt = seats.map(() => 1);
    this.virt = seats.map(() => null); // tests / online can override a seat's record
    this.kd = (e) => {
      if (!e.isTrusted && !e.__cometa) return; // the menu pad bridge sends synthetic keys
      if (e.target?.closest?.('input, textarea, select')) return;
      if (e.code === 'Escape' || e.code === 'KeyP') { if (!e.repeat) this.o.onPause?.(); e.preventDefault(); e.stopPropagation(); return; }
      if (this.o.live && !this.o.live()) return; // pause and results: the buttons need Space, Tab and the arrows
      if (GAME_KEYS.has(e.code)) { e.preventDefault(); e.stopPropagation(); if (e.repeat && e.code === 'Space') return; this.keys.add(e.code); if (e.code.startsWith('Arrow')) this.mouse.on = false; }
    };
    this.ku = (e) => this.keys.delete(e.code);
    this.blur = () => { this.keys.clear(); this.mouse.l = this.mouse.r = false; };
    window.addEventListener('keydown', this.kd, true); window.addEventListener('keyup', this.ku, true); window.addEventListener('blur', this.blur);
    const cv = this.cv = root.querySelector('canvas');
    this.pm = (e) => { if (e.pointerType !== 'mouse') return; const R = cv.getBoundingClientRect(); this.mouse.x = e.clientX - R.left; this.mouse.y = e.clientY - R.top; this.mouse.on = true; };
    this.pd = (e) => { if (e.pointerType !== 'mouse') return; this.pm(e); if (e.button === 0) this.mouse.l = true; if (e.button === 2) this.mouse.r = true; e.preventDefault(); };
    this.pu = (e) => { if (e.pointerType !== 'mouse') return; if (e.button === 0) this.mouse.l = false; if (e.button === 2) this.mouse.r = false; };
    this.ctx = (e) => e.preventDefault();
    cv.addEventListener('pointermove', this.pm); cv.addEventListener('pointerdown', this.pd); window.addEventListener('pointerup', this.pu); cv.addEventListener('contextmenu', this.ctx);
    const ts = seats.findIndex((d) => d === 'auto' && o.touchUI);
    this.touch = ts >= 0 ? new TouchFlight(root, ts) : null;
  }
  any(l) { if (!l) return false; for (const c of l) if (this.keys.has(c)) return true; return false; }
  pads() { try { return [...(navigator.getGamepads?.() || [])].filter(Boolean); } catch { return []; } }
  pad(n) { const P = this.pads(); return P.find((p) => p.index === n) || P[n] || null; }
  // the mouse as a virtual joystick around the centre of the pilot's view: [sx, sy] or null
  mouseStick(i) {
    if (!this.mouse.on || !this.view?.vps) return null;
    const v = this.view.vps[i] || this.view.vps[0], cx = v.x + v.w / 2, cy = v.y + v.h / 2, R = Math.min(v.w, v.h) * 0.3;
    let x = (this.mouse.x - cx) / R, y = -(this.mouse.y - cy) / R;
    const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
    return [dz(x, 0.06), dz(y, 0.06)];
  }
  read(i, sim, out) {
    const dev = this.seats[i];
    out.sx = 0; out.sy = 0; out.roll = 0; out.thr = 0; out.boost = false; out.fire = false; out.miss = false; out.dodge = 0; out.next = false; out.assist = 0; out.auto = false; out.ap = false;
    if (this.virt[i]) { Object.assign(out, this.virt[i]); return out; }
    if (dev === 'cpu') return autopilot(sim, i, out);
    const kb = dev;
    // keyboard
    const st = K.steer[kb];
    if (st) { const y = (this.any([st[0]]) ? 1 : 0) - (this.any([st[1]]) ? 1 : 0), x = (this.any([st[3]]) ? 1 : 0) - (this.any([st[2]]) ? 1 : 0); if (x || y) { out.sx = x; out.sy = y * this.inv; this.last[i] = 'kb'; } }
    const th = K.thr[kb]; if (th) out.thr = (this.any([th[0]]) ? 1 : 0) - (this.any([th[1]]) ? 1 : 0);
    const ro = K.roll[kb]; if (ro) out.roll = (this.any([ro[1]]) ? 1 : 0) - (this.any([ro[0]]) ? 1 : 0);
    if (this.any(K.dodgeL[kb])) out.dodge = -1; if (this.any(K.dodgeR[kb])) out.dodge = 1;
    if (this.any(K.dodge[kb])) out.dodge = (st && this.any([st[2]])) ? -1 : (st && this.any([st[3]])) ? 1 : this.alt[i];
    out.boost = this.any(K.boost[kb]); out.fire = this.any(K.fire[kb]); out.miss = this.any(K.miss[kb]); out.next = this.any(K.next[kb]);
    // mouse joystick
    if ((dev === 'kbm' || dev === 'auto') && this.mouse.on && !out.sx && !out.sy) {
      const m = this.mouseStick(i); if (m) { out.sx = m[0]; out.sy = m[1] * this.inv; }
      if (this.mouse.l) out.fire = true; if (this.mouse.r) out.miss = true;
      if (dev === 'auto') this.last[i] = 'mouse';
    }
    // controller
    const pn = dev === 'auto' ? -1 : dev.startsWith('pad') ? +dev.slice(3) : null;
    const gp = pn === -1 ? this.pads().find((q) => q.buttons.some((b) => b.pressed) || Math.hypot(q.axes[0] || 0, q.axes[1] || 0) > 0.25 || Math.hypot(q.axes[2] || 0, q.axes[3] || 0) > 0.3) || (this.last[i] === 'pad' ? this.pads()[0] : null) : pn != null ? this.pad(pn) : null;
    if (gp) {
      const b = (k) => !!gp.buttons[k]?.pressed, v = (k) => gp.buttons[k]?.value || 0;
      const lx = dz(gp.axes[0] || 0), ly = dz(gp.axes[1] || 0), rx = dz(gp.axes[2] || 0, 0.2), ry = dz(gp.axes[3] || 0, 0.2);
      const used = lx || ly || rx || ry || gp.buttons.some((q) => q.pressed);
      if (used && dev === 'auto') { this.last[i] = 'pad'; this.mouse.on = false; }
      if (lx || ly) { out.sx = lx; out.sy = -ly * this.inv; }
      if (b(12) || b(13) || b(14) || b(15)) { out.sx = (b(15) ? 1 : 0) - (b(14) ? 1 : 0); out.sy = ((b(12) ? 1 : 0) - (b(13) ? 1 : 0)) * this.inv; }
      if (rx) out.roll = rx; if (ry) out.thr = -ry;
      if (v(7) > 0.3 || b(2)) out.fire = true;
      if (v(6) > 0.3) out.miss = true;
      if (b(0)) out.boost = true;
      if (b(1)) out.dodge = lx < -0.3 || rx < -0.3 ? -1 : lx > 0.3 || rx > 0.3 ? 1 : this.alt[i];
      if (b(4)) out.dodge = -1; if (b(5)) out.dodge = 1;
      if (b(3)) out.next = true;
      if (this.last[i] === 'pad' || dev !== 'auto') out.assist = 0.6;
      const st2 = b(9), k = gp.index;
      if (st2 && !this.prevStart[k]) this.o.onPause?.();
      this.prevStart[k] = st2;
    }
    // touch
    if (this.touch && this.touch.seat === i) {
      const T = this.touch.s;
      if (T.on) { out.sx = T.sx; out.sy = T.sy * this.inv; this.last[i] = 'touch'; }
      if (T.boost) out.boost = true; if (T.fire) out.fire = true; if (T.miss) out.miss = true; if (T.next) out.next = true;
      if (T.dodge) out.dodge = T.sx < -0.25 ? -1 : T.sx > 0.25 ? 1 : this.alt[i];
      if (this.last[i] === 'touch') { out.auto = true; out.assist = 1; }
    }
    if (!out.dodge && this.prevDodge?.[i]) this.alt[i] = -this.alt[i];
    (this.prevDodge ||= [])[i] = out.dodge;
    return out;
  }
  // a seat's mouse cursor for the HUD (css px) or null
  cursor(i) { const d = this.seats[i]; if ((d !== 'kbm' && d !== 'auto') || !this.mouse.on || this.last[i] !== 'mouse') return null; return this.mouse; }
  clear() { this.keys.clear(); this.mouse.l = this.mouse.r = false; this.touch?.reset(); }
  destroy() {
    window.removeEventListener('keydown', this.kd, true); window.removeEventListener('keyup', this.ku, true); window.removeEventListener('blur', this.blur);
    window.removeEventListener('pointerup', this.pu);
    this.cv.removeEventListener('pointermove', this.pm); this.cv.removeEventListener('pointerdown', this.pd); this.cv.removeEventListener('contextmenu', this.ctx);
    this.touch?.destroy();
  }
}

// ───────── touch: a floating steering stick on the left, flight buttons on the right
const RING = '<svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="18" pathLength="100"/></svg>';
export class TouchFlight {
  constructor(root, seat) {
    this.seat = seat;
    this.s = { sx: 0, sy: 0, on: false, boost: false, fire: false, miss: false, dodge: false, next: false };
    const el = this.el = document.createElement('div'); el.className = 'cm-touch';
    el.innerHTML = `<div class="cm-tz" data-z="l"><div class="cm-stick"><i></i></div></div>
      <button class="cm-tb cm-tb-fire" data-b="fire" aria-label="Fuoco">${RING}<span>Fuoco</span></button>
      <button class="cm-tb cm-tb-miss" data-b="miss" aria-label="Missile">${RING}<span>Missile<em></em></span></button>
      <button class="cm-tb cm-tb-boost" data-b="boost" aria-label="Turbo">${RING}<span>Turbo</span></button>
      <button class="cm-tb cm-tb-roll" data-b="dodge" aria-label="Rollio">Rollio</button>
      <button class="cm-tb cm-tb-next" data-b="next" aria-label="Cambia bersaglio">◎</button>`;
    root.appendChild(el);
    this.ptr = null; const R = this.R = 60;
    const z = el.querySelector('.cm-tz'), stick = z.querySelector('.cm-stick'), knob = stick.querySelector('i');
    const apply = () => {
      const p = this.ptr, s = this.s;
      if (!p) { s.sx = s.sy = 0; s.on = false; knob.style.transform = ''; return; }
      let dx = (p.x - p.ox) / R, dy = (p.y - p.oy) / R; const m = Math.hypot(dx, dy); if (m > 1) { dx /= m; dy /= m; }
      knob.style.transform = `translate(${dx * R * 0.7}px, ${dy * R * 0.7}px)`;
      s.sx = dz(dx, 0.08); s.sy = -dz(dy, 0.08); s.on = true;
    };
    const down = (e) => {
      if (this.ptr) return; e.preventDefault();
      this.ptr = { id: e.pointerId, ox: e.clientX, oy: e.clientY, x: e.clientX, y: e.clientY };
      try { z.setPointerCapture(e.pointerId); } catch {}
      const r = z.getBoundingClientRect(); stick.style.left = `${e.clientX - r.left}px`; stick.style.top = `${e.clientY - r.top}px`; stick.classList.add('on');
      apply();
    };
    const move = (e) => { const p = this.ptr; if (!p || p.id !== e.pointerId) return; e.preventDefault(); p.x = e.clientX; p.y = e.clientY; const dx = p.x - p.ox, dy = p.y - p.oy, d = Math.hypot(dx, dy); if (d > R * 1.3) { p.ox += dx * (1 - (R * 1.3) / d); p.oy += dy * (1 - (R * 1.3) / d); } apply(); };
    const up = (e) => { if (!this.ptr || this.ptr.id !== e.pointerId) return; this.ptr = null; stick.classList.remove('on'); stick.style.left = ''; stick.style.top = ''; apply(); };
    z.addEventListener('pointerdown', down); z.addEventListener('pointermove', move); z.addEventListener('pointerup', up); z.addEventListener('pointercancel', up); z.addEventListener('lostpointercapture', up);
    this.apply = apply;
    for (const b of el.querySelectorAll('[data-b]')) {
      const k = b.dataset.b, ids = new Set();
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); ids.add(e.pointerId); try { b.setPointerCapture(e.pointerId); } catch {} this.s[k] = true; b.classList.add('on'); try { navigator.vibrate?.(8); } catch {} });
      const off = (e) => { ids.delete(e.pointerId); if (!ids.size) { this.s[k] = false; b.classList.remove('on'); } };
      b.addEventListener('pointerup', off); b.addEventListener('pointercancel', off); b.addEventListener('lostpointercapture', off);
    }
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    this.missBtn = el.querySelector('.cm-tb-miss'); this.missN = this.missBtn.querySelector('em'); this.fireBtn = el.querySelector('.cm-tb-fire'); this.boostBtn = el.querySelector('.cm-tb-boost');
  }
  // lock progress on the missile button (0..1), missiles left
  setLock(k, n) { const v = Math.round(k * 100); if (v !== this._lk) { this._lk = v; this.missBtn.style.setProperty('--lk', v); this.missBtn.classList.toggle('locked', k >= 1); } if (n !== this._mn) { this._mn = n; this.missBtn.classList.toggle('empty', !n); this.missN.textContent = n === Infinity ? '∞' : `×${n}`; } }
  // the bars have no room on a phone: turbo left and cannon heat are the rings of their own buttons
  setEnergy(boost, heat, over) {
    const b = Math.round(boost * 50) * 2, h = Math.round(heat * 50) * 2;
    if (b !== this._bo) { this._bo = b; this.boostBtn.style.setProperty('--lk', b); this.boostBtn.classList.toggle('low', b < 20); }
    if (h !== this._he) { this._he = h; this.fireBtn.style.setProperty('--lk', h); }
    if (over !== this._ov) { this._ov = over; this.fireBtn.classList.toggle('over', over); }
  }
  reset() { this.ptr = null; this.apply(); for (const k of ['boost', 'fire', 'miss', 'dodge', 'next']) this.s[k] = false; this.el.querySelectorAll('.on').forEach((x) => x.classList.remove('on')); }
  show(on) { this.el.style.display = on ? '' : 'none'; }
  destroy() { this.el.remove(); }
}
