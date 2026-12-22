// Botti — input for up to 4 local seats: three keyboard zones, gamepads (per pad index) and an on-screen stick
// with Bomba / Azione buttons. Every seat ends up as the record the sim reads: { mx, my, bomb, act }
// (screen right = +x, screen down = +y = world z: the camera looks at the board from the south).
// Devices: 'kb1' | 'kb2' | 'kb3' | 'pad0'..'pad3' | 'touch' | 'cpu' | 'auto' (one player: everything at once).
export const KEYS = {
  kb1: { u: ['KeyW'], d: ['KeyS'], l: ['KeyA'], r: ['KeyD'], bomb: ['Space'], act: ['KeyE', 'KeyQ'] },
  kb2: { u: ['ArrowUp'], d: ['ArrowDown'], l: ['ArrowLeft'], r: ['ArrowRight'], bomb: ['Enter', 'NumpadEnter', 'Numpad0'], act: ['ShiftRight', 'Slash', 'NumpadDecimal'] },
  kb3: { u: ['KeyI'], d: ['KeyK'], l: ['KeyJ'], r: ['KeyL'], bomb: ['KeyO'], act: ['KeyU'] },
};
const GAME_KEYS = new Set(Object.values(KEYS).flatMap((m) => Object.values(m).flat()));
const CONFIRM = new Set(['Enter', 'NumpadEnter', 'Space']); // held on "Riprendi" they must not drop a bomb as the game resumes
export function wantsTouch() {
  try { if (/[?&]touch\b/.test(location.search)) return true; return !!(window.matchMedia?.('(pointer: coarse)').matches || (navigator.maxTouchPoints > 1 && !window.matchMedia?.('(pointer: fine)').matches)); } catch { return false; }
}

export class BottiInput {
  constructor(seats, { onPause, live } = {}) {
    this.live = live; // false while the menus own the keyboard
    this.seats = seats.slice(); this.keys = new Set(); this.onPause = onPause;
    this.prevStart = {}; this.touch = null; this.virt = seats.map(() => null); // tests may write records here
    this.kd = (e) => {
      if (!e.isTrusted && !e.__test) return;
      if (e.target?.closest?.('input, textarea, select')) return;
      if (e.code === 'Escape' || e.code === 'KeyP') { if (!e.repeat) this.onPause?.(); e.preventDefault(); e.stopPropagation(); return; }
      if (this.live && !this.live()) return; // pause and results: the buttons need Enter, Space and the arrows
      if (GAME_KEYS.has(e.code)) { if (!this.keys.has(e.code) && !(e.repeat && CONFIRM.has(e.code))) this.keys.add(e.code); e.preventDefault(); e.stopPropagation(); }
    };
    this.ku = (e) => this.keys.delete(e.code);
    this.blur = () => this.keys.clear();
    window.addEventListener('keydown', this.kd, true); window.addEventListener('keyup', this.ku, true); window.addEventListener('blur', this.blur);
  }
  any(l) { for (const c of l) if (this.keys.has(c)) return true; return false; }
  last(l) { let n = 0, k = 0; for (const c of this.keys) { k++; if (l.includes(c)) n = k; } return n; } // the Set keeps the order of the presses
  pads() { try { return [...(navigator.getGamepads?.() || [])].filter(Boolean); } catch { return []; } }
  // Start on any pad used by a seat pauses (polled even while paused, edge per pad index)
  pollPause() {
    for (const dev of this.seats) {
      if (dev === 'auto') { for (const gp of this.pads()) { const st = !!gp.buttons[9]?.pressed; if (st && !this.prevStart[gp.index]) this.onPause?.(); this.prevStart[gp.index] = st; } continue; }
      if (!dev?.startsWith('pad')) continue;
      const n = +dev.slice(3), gp = this.pads().find((p) => p.index === n);
      const st = !!gp?.buttons[9]?.pressed; if (st && !this.prevStart[n]) this.onPause?.(); this.prevStart[n] = st;
    }
  }
  read(i, out) {
    const dev = this.seats[i];
    out.mx = out.my = 0; out.bomb = false; out.act = false;
    const v = this.virt[i]; if (v) { Object.assign(out, v); return out; }
    if (dev === 'auto') {
      // one player alone: every keyboard zone, every controller and the touch controls
      const t = { mx: 0, my: 0, bomb: false, act: false };
      for (const d of ['kb1', 'kb2', 'kb3', 'pad0', 'pad1', 'pad2', 'pad3', 'touch']) {
        this.seats[i] = d; this.read(i, t);
        if (Math.abs(t.mx) + Math.abs(t.my) > Math.abs(out.mx) + Math.abs(out.my)) { out.mx = t.mx; out.my = t.my; }
        out.bomb ||= t.bomb; out.act ||= t.act;
      }
      this.seats[i] = 'auto';
      return out;
    }
    if (KEYS[dev]) {
      const K = KEYS[dev];
      let sx = (this.any(K.r) ? 1 : 0) - (this.any(K.l) ? 1 : 0), sy = (this.any(K.d) ? 1 : 0) - (this.any(K.u) ? 1 : 0);
      out.bomb = this.any(K.bomb); out.act = this.any(K.act);
      // alone on the keyboard: the arrows and Enter work too
      if (dev === 'kb1' && !this.seats.includes('kb2')) { const B = KEYS.kb2; sx += (this.any(B.r) ? 1 : 0) - (this.any(B.l) ? 1 : 0); sy += (this.any(B.d) ? 1 : 0) - (this.any(B.u) ? 1 : 0); out.bomb ||= this.any(B.bomb); out.act ||= this.any(B.act); }
      out.mx = Math.max(-1, Math.min(1, sx)); out.my = Math.max(-1, Math.min(1, sy));
      // two directions held: the last one pressed leads (the sim turns there as soon as a gap opens, and keeps
      // going the old way until then), so a corner can be asked for before reaching it
      if (out.mx && out.my) { const B = dev === 'kb1' && !this.seats.includes('kb2') ? KEYS.kb2 : K; if (this.last([...K.l, ...K.r, ...B.l, ...B.r]) > this.last([...K.u, ...K.d, ...B.u, ...B.d])) out.my *= 0.7; else out.mx *= 0.7; }
    } else if (dev?.startsWith('pad')) {
      const n = +dev.slice(3), gp = this.pads().find((p) => p.index === n);
      if (gp) {
        const b = (k) => !!gp.buttons[k]?.pressed;
        let lx = gp.axes[0] || 0, ly = gp.axes[1] || 0; if (Math.hypot(lx, ly) < 0.3) lx = ly = 0;
        out.mx = Math.max(-1, Math.min(1, lx + (b(15) ? 1 : 0) - (b(14) ? 1 : 0))); out.my = Math.max(-1, Math.min(1, ly + (b(13) ? 1 : 0) - (b(12) ? 1 : 0)));
        out.bomb = b(0) || b(5) || (gp.buttons[7]?.value || 0) > 0.4; out.act = b(1) || b(2) || b(4);
      }
    } else if (dev === 'touch' && this.touch) {
      const t = this.touch.s; out.mx = t.mx; out.my = t.my; out.bomb = t.bomb; out.act = t.act;
    }
    return out;
  }
  destroy() {
    window.removeEventListener('keydown', this.kd, true); window.removeEventListener('keyup', this.ku, true); window.removeEventListener('blur', this.blur);
    this.touch?.destroy();
  }
}

// ───────── touch: a floating stick on the left half, Bomba (big) and Azione buttons on the right
export class TouchPad {
  constructor(root) {
    this.s = { mx: 0, my: 0, bomb: false, act: false };
    const el = this.el = document.createElement('div'); el.className = 'bt-touch';
    el.innerHTML = '<div class="bt-tz"></div><div class="bt-tstick"><i></i></div><button class="bt-bb" aria-label="Bomba">Bomba</button><button class="bt-ab" aria-label="Azione">Azione</button>';
    root.appendChild(el);
    const zone = el.querySelector('.bt-tz'), stick = el.querySelector('.bt-tstick'), knob = stick.firstElementChild, R = 50;
    let id = null, cx = 0, cy = 0;
    zone.addEventListener('pointerdown', (e) => {
      if (id != null) return; e.preventDefault(); id = e.pointerId; try { zone.setPointerCapture(id); } catch {}
      const r = el.getBoundingClientRect(); cx = e.clientX; cy = e.clientY;
      stick.style.left = `${cx - r.left}px`; stick.style.top = `${cy - r.top}px`; stick.classList.add('on'); knob.style.transform = '';
    });
    zone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== id) return; e.preventDefault();
      let dx = e.clientX - cx, dy = e.clientY - cy; const d = Math.hypot(dx, dy);
      if (d > R) { dx = (dx / d) * R; dy = (dy / d) * R; }
      knob.style.transform = `translate(${dx}px,${dy}px)`;
      const m = Math.hypot(dx, dy) / R; this.s.mx = m < 0.25 ? 0 : dx / R; this.s.my = m < 0.25 ? 0 : dy / R;
    });
    const end = (e) => { if (e.pointerId !== id) return; id = null; stick.classList.remove('on'); knob.style.transform = ''; this.s.mx = this.s.my = 0; };
    zone.addEventListener('pointerup', end); zone.addEventListener('pointercancel', end); zone.addEventListener('lostpointercapture', end);
    for (const [sel, k] of [['.bt-bb', 'bomb'], ['.bt-ab', 'act']]) {
      const b = el.querySelector(sel);
      let at = 0, rel = 0; // a very quick tap still lasts long enough for a slow phone to see it
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); clearTimeout(rel); at = performance.now(); this.s[k] = true; b.classList.add('on'); try { b.setPointerCapture(e.pointerId); } catch {} });
      const off = () => { b.classList.remove('on'); clearTimeout(rel); rel = setTimeout(() => { this.s[k] = false; }, Math.max(0, 80 - (performance.now() - at))); };
      b.addEventListener('pointerup', off); b.addEventListener('pointercancel', off); b.addEventListener('lostpointercapture', off);
    }
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  setAct(on) { this.el.classList.toggle('noact', !on); }
  show(on) { this.el.style.display = on ? '' : 'none'; }
  destroy() { this.el.remove(); }
}
