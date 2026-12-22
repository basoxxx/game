// Kart Baso — input for up to 4 local players: two keyboard layouts, gamepads and on-screen touch
// controls (single player on phones and tablets).
//   kb1: W A S D · drift Space / Shift sx · item E / F / Q · look back R
//   kb2: frecce · drift Shift dx / Ctrl dx / 0 tastierino / . · item Invio / - / tastierino Invio · look back L
//   pad: stick / croce sterza · A o RT gas · B o LT freno · RB o R3 derapata · LB o X oggetto · Y guarda dietro · Start pausa
export const KB = {
  kb1: { left: ['KeyA'], right: ['KeyD'], thr: ['KeyW'], brk: ['KeyS'], drift: ['Space', 'ShiftLeft'], item: ['KeyE', 'KeyF', 'KeyQ'], rear: ['KeyR'] },
  kb2: { left: ['ArrowLeft'], right: ['ArrowRight'], thr: ['ArrowUp'], brk: ['ArrowDown'], drift: ['ShiftRight', 'ControlRight', 'Numpad0', 'Period'], item: ['Enter', 'NumpadEnter', 'Minus', 'Slash'], rear: ['KeyL'] },
};
KB.all = Object.fromEntries(Object.keys(KB.kb1).map((k) => [k, [...KB.kb1[k], ...KB.kb2[k], ...(k === 'drift' ? ['KeyX', 'KeyK'] : k === 'item' ? ['KeyZ', 'KeyJ'] : [])]]));
const GAME_KEYS = new Set(Object.values(KB.all).flat());

export function wantsTouch() {
  try { if (/[?&]touch\b/.test(location.search)) return true; return !!(window.matchMedia?.('(pointer: coarse)').matches || (navigator.maxTouchPoints > 1 && !window.matchMedia?.('(pointer: fine)').matches)); } catch { return false; }
}

export class Inputs {
  // players: [{ kb: 'all'|'kb1'|'kb2'|null, pad: index|null, touch: bool }]
  constructor(players, { onPause } = {}) {
    this.players = players; this.keys = new Set(); this.onPause = onPause;
    this.virt = players.map(() => ({ steer: 0, thr: 0, brk: 0, drift: 0, item: 0, back: 0 })); // test/touch overrides
    this.prevStart = players.map(() => false);
    this.kd = (e) => {
      if (e.repeat && GAME_KEYS.has(e.code)) { e.preventDefault(); return; }
      if (e.code === 'Escape' || e.code === 'KeyP') { if (!e.repeat) this.onPause?.(); e.preventDefault(); return; }
      if (GAME_KEYS.has(e.code)) { this.keys.add(e.code); e.preventDefault(); }
    };
    this.ku = (e) => { this.keys.delete(e.code); };
    this.blur = () => this.keys.clear();
    window.addEventListener('keydown', this.kd, true); window.addEventListener('keyup', this.ku, true); window.addEventListener('blur', this.blur);
    this.touch = null;
  }
  any(list) { for (const c of list) if (this.keys.has(c)) return true; return false; }
  // connected pads, polled once per rendered frame (beginFrame) instead of once per player per fixed step
  beginFrame() { this._padsOk = false; }
  pads() {
    if (this._padsOk) return this._pl;
    const L = this._pl || (this._pl = []); L.length = 0;
    try { const g = navigator.getGamepads?.(); if (g) for (let i = 0; i < g.length; i++) if (g[i]) L.push(g[i]); } catch {}
    this._padsOk = true;
    return L;
  }
  padFor(idx) { const L = this.pads(); for (let i = 0; i < L.length; i++) if (L[i].index === idx) return L[i]; return idx === 0 ? L[0] : undefined; }
  // look back while held (camera only: it never reaches the simulation)
  rear(i) { const P = this.players[i], K = P.kb && KB[P.kb]; return !!((K && this.any(K.rear)) || (P.pad != null && this.padFor(P.pad)?.buttons[3]?.pressed)); }
  read(i, out) {
    const P = this.players[i], v = this.virt[i];
    let steer = 0, thr = 0, brk = 0, drift = 0, item = 0, back = 0, fwdAim = 0;
    const K = P.kb && KB[P.kb];
    if (K) {
      steer += (this.any(K.right) ? 1 : 0) - (this.any(K.left) ? 1 : 0);
      thr = this.any(K.thr) ? 1 : 0; brk = this.any(K.brk) ? 1 : 0; drift = this.any(K.drift) ? 1 : 0; item = this.any(K.item) ? 1 : 0;
      back = brk;
    }
    if (P.pad != null) {
      const gp = this.padFor(P.pad);
      if (gp) {
        const b = (n) => !!gp.buttons[n]?.pressed, val = (n) => gp.buttons[n]?.value || 0;
        let ax = gp.axes[0] || 0; if (Math.abs(ax) < 0.15) ax = 0;
        const ay = gp.axes[1] || 0;
        steer += ax + (b(15) ? 1 : 0) - (b(14) ? 1 : 0);
        thr = Math.max(thr, b(0) || val(7) > 0.3 ? 1 : 0); brk = Math.max(brk, b(1) || val(6) > 0.3 ? 1 : 0);
        drift = Math.max(drift, b(5) || b(10) ? 1 : 0); item = Math.max(item, b(4) || b(2) ? 1 : 0);
        back = Math.max(back, ay > 0.5 || b(13) ? 1 : 0); fwdAim = ay < -0.5 || b(12) ? 1 : 0;
        const st = b(9);
        if (st && !this.prevStart[i]) this.onPause?.();
        this.prevStart[i] = st;
      }
    }
    if (P.touch && this.touch) { const t = this.touch.s; steer += t.steer; thr = Math.max(thr, t.thr); brk = Math.max(brk, t.brk); drift = Math.max(drift, t.drift); item = Math.max(item, t.item); back = Math.max(back, t.brk); }
    steer += v.steer; thr = Math.max(thr, v.thr); brk = Math.max(brk, v.brk); drift = Math.max(drift, v.drift); item = Math.max(item, v.item); back = Math.max(back, v.back);
    out.steer = Math.max(-1, Math.min(1, steer)); out.thr = thr; out.brk = brk; out.drift = drift; out.item = item; out.back = back; out.fwdAim = fwdAim;
    return out;
  }
  destroy() { window.removeEventListener('keydown', this.kd, true); window.removeEventListener('keyup', this.ku, true); window.removeEventListener('blur', this.blur); this.touch?.destroy(); }
}

// ───────── touch controls: steering pad on the left, DRIFT / OGGETTO / FRENO on the right, auto gas
const CSS = `
.ktt{position:absolute;inset:0;z-index:30;pointer-events:none;user-select:none;-webkit-user-select:none;touch-action:none}
.ktt-zone{position:absolute;left:0;bottom:0;width:48%;height:62%;pointer-events:auto;touch-action:none}
.ktt-base{position:absolute;left:calc(env(safe-area-inset-left) + 34px);bottom:calc(env(safe-area-inset-bottom) + 30px);width:150px;height:76px;border-radius:40px;border:2px solid rgba(255,255,255,.35);background:rgba(10,12,20,.32);transition:opacity .15s;opacity:.7}
.ktt-base.on{opacity:1}
.ktt-base::before,.ktt-base::after{content:'';position:absolute;top:50%;margin-top:-9px;border:9px solid transparent}
.ktt-base::before{left:10px;border-right-color:rgba(255,255,255,.5)}
.ktt-base::after{right:10px;border-left-color:rgba(255,255,255,.5)}
.ktt-knob{position:absolute;left:50%;top:50%;width:62px;height:62px;margin:-31px 0 0 -31px;border-radius:50%;background:rgba(255,255,255,.85);box-shadow:0 3px 12px rgba(0,0,0,.4)}
.ktt-b{position:absolute;pointer-events:auto;touch-action:none;border-radius:50%;display:flex;align-items:center;justify-content:center;color:#fff;font:italic 900 13px/1 'Barlow Condensed','Exo 2',sans-serif;letter-spacing:.04em;text-transform:uppercase;text-shadow:0 1px 3px rgba(0,0,0,.6);border:2px solid rgba(255,255,255,.4);background:rgba(10,12,20,.35)}
.ktt-b.on{transform:scale(.93);background:rgba(255,255,255,.3)}
.ktt-drift{right:calc(env(safe-area-inset-right) + 24px);bottom:calc(env(safe-area-inset-bottom) + 26px);width:108px;height:108px;background:rgba(255,138,31,.45);font-size:17px}
.ktt-item{right:calc(env(safe-area-inset-right) + 138px);bottom:calc(env(safe-area-inset-bottom) + 70px);width:80px;height:80px;background:rgba(178,139,255,.45)}
.ktt-brk{right:calc(env(safe-area-inset-right) + 40px);bottom:calc(env(safe-area-inset-bottom) + 150px);width:64px;height:64px;background:rgba(229,20,95,.4);font-size:11px}
.ktt-gas{right:calc(env(safe-area-inset-right) + 132px);bottom:calc(env(safe-area-inset-bottom) + 166px);width:56px;height:56px;font-size:10px}
.ktt-gas.auto{background:rgba(47,215,127,.45)}
.ktt.count .ktt-gas{animation:ktt-pulse .5s ease-in-out infinite alternate}.ktt:not(.count) .ktt-gas.auto{display:none}.ktt-gas.on{background:rgba(255,201,40,.6)}
@keyframes ktt-pulse{to{transform:scale(1.12);border-color:#ffe14a}}
.ktt-item svg{width:62%;height:62%;pointer-events:none;filter:drop-shadow(0 2px 2px rgba(0,0,0,.45))}
.ktt-item em{position:absolute;right:-4px;bottom:-4px;padding:3px 7px;border-radius:10px;background:#ff3b6b;font-size:14px}.ktt-item em:empty{display:none}
.ktt-item.none{opacity:.45;font-size:11px}.ktt-item.has{border-color:#ffd23f;background:rgba(178,139,255,.7);box-shadow:0 0 16px rgba(255,210,63,.45)}
@media (max-width:460px){.ktt-base{left:calc(env(safe-area-inset-left) + 14px)}.ktt-item{right:calc(env(safe-area-inset-right) + 126px);bottom:calc(env(safe-area-inset-bottom) + 82px);width:74px;height:74px}.ktt-gas{right:calc(env(safe-area-inset-right) + 118px)}}
@media (max-height:460px){.ktt-drift{width:88px;height:88px}.ktt-item{width:66px;height:66px;right:118px;bottom:56px}.ktt-brk{width:54px;height:54px;bottom:120px}.ktt-gas{bottom:128px;right:112px}.ktt-base{width:132px;height:66px}}
`;
export class TouchControls {
  constructor(root, { auto = true, onPause } = {}) {
    this.s = { steer: 0, thr: 0, brk: 0, drift: 0, item: 0 }; this.auto = auto; this.gas = 0;
    if (!document.getElementById('ktt-css')) { const st = document.createElement('style'); st.id = 'ktt-css'; st.textContent = CSS; document.head.appendChild(st); }
    const el = this.el = document.createElement('div'); el.className = 'ktt';
    el.innerHTML = `<div class="ktt-zone"><div class="ktt-base"><div class="ktt-knob"></div></div></div>
      <div class="ktt-b ktt-drift" data-k="drift">Derapa</div><div class="ktt-b ktt-item" data-k="item">Oggetto</div><div class="ktt-b ktt-brk" data-k="brk">Freno</div><div class="ktt-b ktt-gas ${auto ? 'auto' : ''}" data-k="thr">${auto ? 'Gas auto' : 'Gas'}</div>`;
    root.appendChild(el);
    const zone = el.querySelector('.ktt-zone'), base = el.querySelector('.ktt-base'), knob = el.querySelector('.ktt-knob');
    this.knob = knob; this.base = base; this.itemEl = el.querySelector('.ktt-item'); this.itemEl.classList.add('none');
    let stick = null, cx = 0; const R = 52;
    const move = (e) => { let dx = e.clientX - cx; dx = Math.max(-R, Math.min(R, dx)); knob.style.transform = `translateX(${dx}px)`; this.s.steer = Math.abs(dx) < 6 ? 0 : dx / R; };
    // the pad comes to the thumb: a touch away from its resting place moves it there (centred, so the kart
    // does not swerve at the first contact); a touch on the pad steers at once, as before
    const seat = (e) => {
      const r = base.getBoundingClientRect(), pad = 14;
      cx = r.left + r.width / 2;
      if (e.clientX > r.left - pad && e.clientX < r.right + pad && e.clientY > r.top - pad && e.clientY < r.bottom + pad) return;
      const z = zone.getBoundingClientRect(), hw = r.width / 2, hh = r.height / 2;
      const nx = Math.max(z.left + hw * 0.6, Math.min(z.right - hw * 0.6, e.clientX)), ny = Math.max(z.top + hh, Math.min(z.bottom - hh, e.clientY));
      base.style.transform = `translate(${nx - cx}px,${ny - (r.top + hh)}px)`; cx = nx;
    };
    zone.addEventListener('pointerdown', (e) => { e.preventDefault(); if (stick != null) return; stick = e.pointerId; seat(e); base.classList.add('on'); try { zone.setPointerCapture?.(e.pointerId); } catch {} move(e); });
    zone.addEventListener('pointermove', (e) => { if (e.pointerId !== stick) return; e.preventDefault(); move(e); });
    const end = (e) => { if (e.pointerId !== stick) return; stick = null; this.s.steer = 0; knob.style.transform = ''; base.style.transform = ''; base.classList.remove('on'); };
    zone.addEventListener('pointerup', end); zone.addEventListener('pointercancel', end); zone.addEventListener('lostpointercapture', end);
    for (const b of el.querySelectorAll('[data-k]')) {
      const k = b.dataset.k, ids = new Set();
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); ids.add(e.pointerId); try { b.setPointerCapture?.(e.pointerId); } catch {} if (k === 'thr') this.gas = 1; else this.s[k] = 1; b.classList.add('on'); try { navigator.vibrate?.(8); } catch {} });
      const off = (e) => { ids.delete(e.pointerId); if (!ids.size) { if (k === 'thr') this.gas = 0; else this.s[k] = 0; b.classList.remove('on'); } };
      b.addEventListener('pointerup', off); b.addEventListener('pointercancel', off); b.addEventListener('lostpointercapture', off);
    }
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    this.onPause = onPause;
  }
  // auto gas (default, set in the Comandi tab): always on once the race starts, the brake wins;
  // otherwise hold GAS. During the countdown GAS is always manual: hold it at the right moment for a
  // rocket start (auto gas used to press it from the first frame, which always stalled the engine)
  // (called every fixed step, before the inputs are read)
  gasFor(count) {
    this.s.thr = (this.auto && !count) || this.gas ? 1 : 0;
    if (count !== this.count) { this.count = count; this.el.classList.toggle('count', count); }
  }
  // the item in hand is drawn on its button (no need to look at the slot at the top of the screen)
  setItem(html, uses) {
    const key = html ? html.length + '·' + uses : '';
    if (key === this.itemKey) return; this.itemKey = key;
    this.itemEl.innerHTML = html ? `${html}<em>${uses > 1 ? '×' + uses : ''}</em>` : 'Oggetto';
    this.itemEl.classList.toggle('has', !!html); this.itemEl.classList.toggle('none', !html);
  }
  update(racing) { this.el.style.display = racing ? '' : 'none'; }
  destroy() { this.el.remove(); }
}
