// Cingoli — input for up to 4 local seats: mouse + WASD, two keyboard-only layouts (turret keys, auto-aim),
// gamepads (twin stick) and on-screen twin sticks. Every seat ends up as the same record the sim reads:
//   { mx, my, ax, ay, tr, fire, mine }  (world space: the game turns screen directions into world ones)
// Devices: 'mouse' | 'kb1' | 'kb2' | 'pad0'..'pad3' | 'touch' | 'cpu'.
export const KEYS = {
  mouse: { u: ['KeyW'], d: ['KeyS'], l: ['KeyA'], r: ['KeyD'], fire: [], mine: ['KeyE'], rl: [], rr: [] },
  kb1: { u: ['KeyW'], d: ['KeyS'], l: ['KeyA'], r: ['KeyD'], fire: ['Space'], mine: ['KeyF'], rl: ['KeyQ'], rr: ['KeyE'] },
  kb2: { u: ['ArrowUp'], d: ['ArrowDown'], l: ['ArrowLeft'], r: ['ArrowRight'], fire: ['Enter', 'NumpadEnter'], mine: ['ShiftRight', 'Slash'], rl: ['Comma', 'Numpad1'], rr: ['Period', 'Numpad3'] },
};
const GAME_KEYS = new Set(Object.values(KEYS).flatMap((m) => Object.values(m).flat()));
const CONFIRM = new Set(['Enter', 'NumpadEnter', 'Space']); // held on "Riprendi" they must not fire as the game resumes
export const AID = { mouse: 0, kb1: 2, kb2: 2, touch: 1, pad: 1 };
export const aidOf = (dev) => (dev?.startsWith('pad') ? AID.pad : AID[dev] ?? 0);
export function wantsTouch() {
  try { if (/[?&]touch\b/.test(location.search)) return true; return !!(window.matchMedia?.('(pointer: coarse)').matches || (navigator.maxTouchPoints > 1 && !window.matchMedia?.('(pointer: fine)').matches)); } catch { return false; }
}

export class CingoliInput {
  // seats: device id per seat. cv = canvas (mouse); pick(clientX, clientY) -> [wx, wy] | null
  constructor(seats, { cv, pick, onPause, live } = {}) {
    this.live = live; // false while the menus own the keyboard
    this.seats = seats.slice(); this.keys = new Set(); this.cv = cv; this.pick = pick; this.onPause = onPause;
    this.mouse = { x: 0, y: 0, on: false, l: false, r: false, world: null };
    this.prevStart = seats.map(() => false);
    this.touch = null; this.virt = seats.map(() => null); // tests may write world-space records here
    this.kd = (e) => {
      if (!e.isTrusted && !e.__test) return;
      if (e.target?.closest?.('input, textarea, select')) return;
      if (e.code === 'Escape' || e.code === 'KeyP') { if (!e.repeat) this.onPause?.(); e.preventDefault(); e.stopPropagation(); return; }
      if (this.live && !this.live()) return; // pause and results: the buttons need Enter, Space and the arrows
      if (GAME_KEYS.has(e.code)) { if (!e.repeat || !CONFIRM.has(e.code)) this.keys.add(e.code); e.preventDefault(); e.stopPropagation(); }
    };
    this.ku = (e) => this.keys.delete(e.code);
    this.blur = () => { this.keys.clear(); this.mouse.l = this.mouse.r = false; };
    this.mm = (e) => { this.mouse.x = e.clientX; this.mouse.y = e.clientY; this.mouse.on = e.pointerType !== 'touch'; };
    this.md = (e) => { if (e.pointerType === 'touch') return; this.mm(e); if (e.button === 0) this.mouse.l = true; else if (e.button === 2) this.mouse.r = true; };
    this.mu = (e) => { if (e.button === 0) this.mouse.l = false; else if (e.button === 2) this.mouse.r = false; };
    this.cm = (e) => e.preventDefault();
    window.addEventListener('keydown', this.kd, true); window.addEventListener('keyup', this.ku, true); window.addEventListener('blur', this.blur);
    window.addEventListener('pointermove', this.mm); window.addEventListener('pointerdown', this.md); window.addEventListener('pointerup', this.mu);
    cv?.addEventListener('contextmenu', this.cm);
  }
  any(l) { for (const c of l) if (this.keys.has(c)) return true; return false; }
  pads() { try { return [...(navigator.getGamepads?.() || [])].filter(Boolean); } catch { return []; } }
  // toWorld(sx, sy) maps a screen direction (x right, y down) to world space
  read(i, out, tank, toWorld) {
    const dev = this.seats[i];
    out.mx = out.my = out.ax = out.ay = out.tr = 0; out.fire = false; out.mine = false;
    const v = this.virt[i]; if (v) { Object.assign(out, v); return out; }
    let sx = 0, sy = 0, ax = 0, ay = 0, haveAim = false;
    const W = (x, y) => toWorld(x, y);
    if (dev === 'mouse' || dev === 'kb1' || dev === 'kb2') {
      const K = KEYS[dev];
      sx = (this.any(K.r) ? 1 : 0) - (this.any(K.l) ? 1 : 0); sy = (this.any(K.d) ? 1 : 0) - (this.any(K.u) ? 1 : 0);
      if (dev === 'mouse' && !this.seats.includes('kb2')) { sx += (this.keys.has('ArrowRight') ? 1 : 0) - (this.keys.has('ArrowLeft') ? 1 : 0); sy += (this.keys.has('ArrowDown') ? 1 : 0) - (this.keys.has('ArrowUp') ? 1 : 0); }
      out.tr = (this.any(K.rr) ? 1 : 0) - (this.any(K.rl) ? 1 : 0);
      out.fire = this.any(K.fire); out.mine = this.any(K.mine);
      if (dev === 'mouse') {
        if (this.mouse.on && this.pick && tank) {
          const w = this.pick(this.mouse.x, this.mouse.y);
          if (w) { ax = w[0] - tank.x; ay = w[1] - tank.y; haveAim = true; }
        }
        if (this.mouse.l) out.fire = true; if (this.mouse.r) out.mine = true;
        if (!this.seats.includes('kb1') && this.keys.has('Space')) out.fire = true;
      }
    } else if (dev?.startsWith('pad')) {
      const n = +dev.slice(3), gp = this.pads().find((p) => p.index === n) || this.pads()[n];
      if (gp) {
        const b = (k) => !!gp.buttons[k]?.pressed, val = (k) => gp.buttons[k]?.value || 0;
        let lx = gp.axes[0] || 0, ly = gp.axes[1] || 0; if (Math.hypot(lx, ly) < 0.2) lx = ly = 0;
        sx = lx + (b(15) ? 1 : 0) - (b(14) ? 1 : 0); sy = ly + (b(13) ? 1 : 0) - (b(12) ? 1 : 0);
        let rx = gp.axes[2] || 0, ry = gp.axes[3] || 0;
        if (Math.hypot(rx, ry) > 0.3) { const [wx, wy] = W(rx, ry); ax = wx; ay = wy; haveAim = true; }
        out.fire = b(0) || val(7) > 0.35 || b(5); out.mine = b(4) || b(2) || val(6) > 0.35 || b(1);
        const st = b(9); if (st && !this.prevStart[i]) this.onPause?.(); this.prevStart[i] = st;
      }
    } else if (dev === 'touch' && this.touch) {
      const t = this.touch.s; sx = t.mx; sy = t.my;
      if (Math.hypot(t.ax, t.ay) > 0.2) { const [wx, wy] = W(t.ax, t.ay); ax = wx; ay = wy; haveAim = true; }
      out.fire = t.fire; out.mine = t.mine;
    }
    const m = Math.hypot(sx, sy);
    if (m > 0.01) { const k = m > 1 ? 1 / m : 1, [wx, wy] = W(sx * k, sy * k); out.mx = wx; out.my = wy; }
    if (haveAim) { const l = Math.hypot(ax, ay) || 1; out.ax = ax / l; out.ay = ay / l; }
    return out;
  }
  destroy() {
    window.removeEventListener('keydown', this.kd, true); window.removeEventListener('keyup', this.ku, true); window.removeEventListener('blur', this.blur);
    window.removeEventListener('pointermove', this.mm); window.removeEventListener('pointerdown', this.md); window.removeEventListener('pointerup', this.mu);
    this.cv?.removeEventListener('contextmenu', this.cm); this.touch?.destroy();
  }
}

// ───────── touch: two floating sticks (left = drive, right = aim; pushed past 55% it also fires) and a mine button
export class TouchSticks {
  constructor(root, { onPause, mines = true } = {}) {
    this.s = { mx: 0, my: 0, ax: 0, ay: 0, fire: false, mine: false };
    const el = this.el = document.createElement('div'); el.className = 'cg-touch';
    el.innerHTML = `<div class="cg-tz l"></div><div class="cg-tz r"></div>
      <div class="cg-tstick l"><i></i></div><div class="cg-tstick r"><i></i></div>
      ${mines ? '<button class="cg-mbtn" aria-label="Mina">Mina</button>' : ''}`;
    root.appendChild(el);
    const R = 56;
    const bind = (zone, stick, onMove, onEnd) => {
      let id = null, cx = 0, cy = 0; const knob = stick.firstElementChild;
      zone.addEventListener('pointerdown', (e) => {
        if (id != null) return; e.preventDefault(); id = e.pointerId; try { zone.setPointerCapture(id); } catch {}
        const r = root.getBoundingClientRect(); cx = e.clientX; cy = e.clientY;
        stick.style.left = `${cx - r.left}px`; stick.style.top = `${cy - r.top}px`; stick.classList.add('on'); knob.style.transform = '';
        onMove(0, 0);
      });
      zone.addEventListener('pointermove', (e) => {
        if (e.pointerId !== id) return; e.preventDefault();
        let dx = e.clientX - cx, dy = e.clientY - cy; const d = Math.hypot(dx, dy);
        if (d > R) { dx = (dx / d) * R; dy = (dy / d) * R; }
        knob.style.transform = `translate(${dx}px,${dy}px)`; onMove(dx / R, dy / R);
      });
      const end = (e) => { if (e.pointerId !== id) return; id = null; stick.classList.remove('on'); knob.style.transform = ''; onEnd(); };
      zone.addEventListener('pointerup', end); zone.addEventListener('pointercancel', end); zone.addEventListener('lostpointercapture', end);
    };
    bind(el.querySelector('.cg-tz.l'), el.querySelector('.cg-tstick.l'), (x, y) => { const m = Math.hypot(x, y); this.s.mx = m < 0.12 ? 0 : x; this.s.my = m < 0.12 ? 0 : y; }, () => { this.s.mx = this.s.my = 0; });
    bind(el.querySelector('.cg-tz.r'), el.querySelector('.cg-tstick.r'), (x, y) => { const m = Math.hypot(x, y); this.s.ax = m < 0.18 ? 0 : x; this.s.ay = m < 0.18 ? 0 : y; this.s.fire = m > 0.55; }, () => { this.s.ax = this.s.ay = 0; this.s.fire = false; });
    const mb = el.querySelector('.cg-mbtn');
    if (mb) {
      mb.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); this.s.mine = true; mb.classList.add('on'); });
      const off = () => { this.s.mine = false; mb.classList.remove('on'); };
      mb.addEventListener('pointerup', off); mb.addEventListener('pointercancel', off); mb.addEventListener('lostpointercapture', off);
    }
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    this.onPause = onPause;
  }
  // the mine button is there only with mines to lay (it sits over the board on phones)
  setMines(n) { const b = this.el.querySelector('.cg-mbtn'); if (!b || this.nMines === n) return; this.nMines = n; b.classList.toggle('has', n > 0); b.textContent = n > 1 ? `Mina ×${n}` : 'Mina'; if (!n) { this.s.mine = false; b.classList.remove('on'); } }
  show(on) { this.el.style.display = on ? '' : 'none'; }
  destroy() { this.el.remove(); }
}
