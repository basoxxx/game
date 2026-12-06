// Calcetto Baso — input for 1-4 local players: four keyboard zones, gamepads and touch (a floating stick
// plus two buttons per player). Every seat ends up as the same { x, y, a, b } in SCREEN space (the game
// turns it into pitch space): a = pass / shoot (hold for power), b = sprint / tackle.
import { DEVICES, devById, defaultDevices, isTouchDevice } from '../festa/input.js';
export { DEVICES, devById, defaultDevices, isTouchDevice };

export const KEYMAP = {
  kb1: { u: ['KeyW'], d: ['KeyS'], l: ['KeyA'], r: ['KeyD'], a: ['Space', 'KeyF'], b: ['ShiftLeft', 'KeyG'] },
  kb2: { u: ['ArrowUp'], d: ['ArrowDown'], l: ['ArrowLeft'], r: ['ArrowRight'], a: ['Enter', 'Period'], b: ['ShiftRight', 'ControlRight', 'Comma'] },
  kb3: { u: ['KeyI'], d: ['KeyK'], l: ['KeyJ'], r: ['KeyL'], a: ['KeyU'], b: ['KeyO'] },
  kb4: { u: ['Numpad8'], d: ['Numpad5', 'Numpad2'], l: ['Numpad4'], r: ['Numpad6'], a: ['Numpad0'], b: ['NumpadEnter', 'NumpadAdd'] },
};
export const KEYHELP = {
  kb1: ['W A S D', 'Spazio', 'Maiusc sx'], kb2: ['← ↑ → ↓', 'Invio', 'Maiusc dx'], kb3: ['I J K L', 'U', 'O'], kb4: ['8 4 5 6', '0', 'Invio tastierino'],
  pad: ['Stick', 'A / X', 'B / RB / RT'], touch: ['Levetta', 'TIRA', 'SCATTO'], any: ['WASD / frecce / stick', 'Spazio / Invio / A', 'Maiusc / B'],
};
const merge = (a, b) => Object.fromEntries(Object.keys(a).map((k) => [k, [...a[k], ...b[k]]]));
const GAME_KEYS = new Set(Object.values(KEYMAP).flatMap((m) => Object.values(m).flat()));

export class CalcettoInput {
  // devs: device id per seat ('cpu' seats read as idle)
  constructor(devs, { onPause } = {}) {
    this.devs = devs.slice(); this.keys = new Set(); this.onPause = onPause;
    this.prevStart = devs.map(() => false);
    this.virt = devs.map(() => ({ x: 0, y: 0, a: false, b: false })); // touch zones and tests write here
    // a single keyboard player gets both layouts (WASD and the arrows)
    const kbs = devs.filter((d) => d === 'kb1' || d === 'kb2');
    this.solo = kbs.length === 1 && !devs.includes('kb3') && !devs.includes('kb4');
    this.kd = (e) => {
      if (!e.isTrusted || e.target?.closest?.('input, textarea, select')) return;
      if (e.code === 'Escape' || e.code === 'KeyP') { if (!e.repeat) this.onPause?.(); e.preventDefault(); e.stopPropagation(); return; }
      if (GAME_KEYS.has(e.code)) { this.keys.add(e.code); e.preventDefault(); e.stopPropagation(); }
    };
    this.ku = (e) => this.keys.delete(e.code);
    this.blur = () => this.keys.clear();
    window.addEventListener('keydown', this.kd, true); window.addEventListener('keyup', this.ku, true); window.addEventListener('blur', this.blur);
  }
  any(l) { for (const c of l) if (this.keys.has(c)) return true; return false; }
  pads() { try { return [...(navigator.getGamepads?.() || [])].filter(Boolean); } catch { return []; } }
  keymapFor(dev) { if (dev === 'any') return merge(KEYMAP.kb1, KEYMAP.kb2); const K = KEYMAP[dev]; if (!K) return null; return this.solo && (dev === 'kb1' || dev === 'kb2') ? merge(KEYMAP.kb1, KEYMAP.kb2) : K; }
  read(i, out) {
    const dev = this.devs[i]; let x = 0, y = 0, a = false, b = false;
    const K = this.keymapFor(dev);
    if (K) { x = (this.any(K.r) ? 1 : 0) - (this.any(K.l) ? 1 : 0); y = (this.any(K.d) ? 1 : 0) - (this.any(K.u) ? 1 : 0); a = this.any(K.a); b = this.any(K.b); }
    // 'any' (online, one player per device): the keyboard and the first controller together
    if (dev?.startsWith('pad') || dev === 'any') {
      const n = dev === 'any' ? -1 : +dev.slice(3), gp = n < 0 ? this.pads()[0] : this.pads().find((p) => p.index === n) || this.pads()[n];
      if (gp) {
        const bt = (k) => !!gp.buttons[k]?.pressed;
        let ax = gp.axes[0] || 0, ay = gp.axes[1] || 0; if (Math.hypot(ax, ay) < 0.2) ax = ay = 0;
        x += ax + (bt(15) ? 1 : 0) - (bt(14) ? 1 : 0); y += ay + (bt(13) ? 1 : 0) - (bt(12) ? 1 : 0);
        a = a || bt(0) || bt(2); b = b || bt(1) || bt(3) || bt(5) || bt(4) || (gp.buttons[7]?.value || 0) > 0.4 || (gp.buttons[6]?.value || 0) > 0.4;
        const st = bt(9); if (st && !this.prevStart[i]) this.onPause?.(); this.prevStart[i] = st;
      }
    }
    const v = this.virt[i]; if (v) { x += v.x; y += v.y; a = a || v.a; b = b || v.b; }
    const m = Math.hypot(x, y); if (m > 1) { x /= m; y /= m; }
    out.x = x; out.y = y; out.a = a; out.b = b;
    return out;
  }
  destroy() { window.removeEventListener('keydown', this.kd, true); window.removeEventListener('keyup', this.ku, true); window.removeEventListener('blur', this.blur); }
}

// ───────── touch: one zone per touch player — a floating stick on the left half, TIRA and SCATTO on the right
export class CalcettoTouch {
  constructor(root, seats, input) {
    this.root = root; this.seats = seats; this.input = input;
    const el = this.el = document.createElement('div'); el.className = `cc-touch n${seats.length}`;
    el.innerHTML = seats.map((s, k) => `<div class="cc-zone" data-k="${k}" style="--c:${s.color}"><div class="cc-zin"><div class="cc-stick"><i></i></div><button class="cc-btn cc-btn-b" data-b="b" aria-label="Scatto o contrasto">Scatto</button><button class="cc-btn cc-btn-a" data-b="a" aria-label="Passa o tira">Tira</button>${seats.length > 1 ? `<b class="cc-zlab">${s.label}</b>` : ''}</div></div>`).join('');
    root.appendChild(el);
    this.zones = [...el.querySelectorAll('.cc-zone')];
    this.ptr = new Map(); this.st = seats.map(() => ({ x: 0, y: 0, a: false, b: false })); this.btn = seats.map(() => ({ a: new Set(), b: new Set() }));
    const R = 46;
    this.zones.forEach((z, k) => {
      const stick = z.querySelector('.cc-stick'), knob = stick.querySelector('i');
      z.addEventListener('pointerdown', (e) => {
        const bt = e.target.closest('.cc-btn');
        e.preventDefault();
        if (bt) {
          const w = bt.dataset.b; this.btn[k][w].add(e.pointerId); bt.classList.add('on'); try { bt.setPointerCapture(e.pointerId); } catch {}
          this.ptr.set(e.pointerId, { k, btn: w, el: bt }); this.apply(); try { navigator.vibrate?.(8); } catch {} return;
        }
        const r = z.getBoundingClientRect(), lx = e.clientX - r.left, ly = e.clientY - r.top;
        if (lx > r.width * 0.5 && ly > r.height * 0.15) return; // that part belongs to the buttons
        if ([...this.ptr.values()].some((p) => p.k === k && p.stick)) return;
        this.ptr.set(e.pointerId, { k, stick: true, ox: e.clientX, oy: e.clientY, cx: e.clientX, cy: e.clientY });
        try { z.setPointerCapture(e.pointerId); } catch {}
        stick.style.left = `${lx}px`; stick.style.top = `${ly}px`; stick.classList.add('on');
        this.apply();
      });
    });
    const move = (e) => { const p = this.ptr.get(e.pointerId); if (!p || !p.stick) return; p.cx = e.clientX; p.cy = e.clientY; this.apply(); };
    const up = (e) => {
      const p = this.ptr.get(e.pointerId); if (!p) return; this.ptr.delete(e.pointerId);
      if (p.btn) { this.btn[p.k][p.btn].delete(e.pointerId); if (!this.btn[p.k][p.btn].size) p.el.classList.remove('on'); }
      else this.zones[p.k].querySelector('.cc-stick').classList.remove('on');
      this.apply();
    };
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('lostpointercapture', up);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    this.R = R;
  }
  apply() {
    this.st.forEach((s) => { s.x = 0; s.y = 0; });
    for (const p of this.ptr.values()) if (p.stick) {
      const dx = (p.cx - p.ox) / this.R, dy = (p.cy - p.oy) / this.R, m = Math.hypot(dx, dy), s = this.st[p.k];
      s.x = m > 1 ? dx / m : dx; s.y = m > 1 ? dy / m : dy;
      if (m < 0.14) { s.x = 0; s.y = 0; }
    }
    this.seats.forEach((seat, k) => {
      const s = this.st[k]; s.a = this.btn[k].a.size > 0; s.b = this.btn[k].b.size > 0;
      Object.assign(this.input.virt[seat.i], s);
      const kn = this.zones[k].querySelector('.cc-stick i'); kn.style.transform = `translate(${s.x * 30}px, ${s.y * 30}px)`;
    });
  }
  show(on) { this.el.style.display = on ? '' : 'none'; }
  destroy() { this.el.remove(); for (const s of this.seats) Object.assign(this.input.virt[s.i], { x: 0, y: 0, a: false, b: false }); }
}
