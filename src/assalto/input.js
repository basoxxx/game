// Assalto Baso — local input for one player: keyboard + mouse (pointer lock), gamepad and touch.
// read(rec, dt) fills a sim input record (everything but yaw/pitch) and returns the view rotation of
// this frame in look.dyaw / look.dpitch (the game owns the local view angles for zero-latency aiming).
// Keyboard: WASD move, Space jump, Ctrl/C crouch, Shift sprint, R reload, E use (plant/defuse/buy/revive),
//   G grenade, 1-4 weapons, Q last weapon, V knife, wheel next/prev, Tab scoreboard, B buy menu, Esc/P pause.
// Mouse: left fire, right aim down sights. Pad: LS move (click sprint), RS look, RT fire, LT aim, A jump,
//   B crouch, X reload / hold use, Y next weapon, LB grenade, RB knife, Start pause, Back scoreboard,
//   D-pad up buy menu. Touch: floating left stick, drag the right side to look, buttons.
// Melee modes (o.melee, see melee/core.js) also fill rec.x: F / middle click heavy, X dodge (or Space while
//   blocking), Z lock-on; pad RB heavy, R3 lock-on; touch buttons for heavy, dodge and lock-on.
const DZ = 0.16;
const dead = (v) => (Math.abs(v) < DZ ? 0 : Math.sign(v) * ((Math.abs(v) - DZ) / (1 - DZ)));

export class AssaltoInput {
  // o: { touchUI, sens, invertY, padSens, autoFire, onPause, onScore(bool), onBuy(), lockTarget }
  constructor(root, o = {}) {
    this.root = root; this.o = o; this.keys = new Set(); this.mb = 0; this.dx = 0; this.dy = 0; this.wheel = 0; this.slot = -1; this.lastSlot = 0;
    this.pulse = { jump: 0, reload: 0, nade: 0, heavy: 0, dodge: 0, lock: 0, gad: 0, gnext: 0 }; this.prevPad = {}; this.locked = false; this.enabled = true; this.virt = null; this.touch = null;
    this.look = { dyaw: 0, dpitch: 0 };
    this.sens = o.sens ?? 1; this.invertY = !!o.invertY;
    const on = (t, ev, f, opt) => { t.addEventListener(ev, f, opt); (this.offs ||= []).push(() => t.removeEventListener(ev, f, opt)); };
    on(window, 'keydown', (e) => this.key(e, true));
    on(window, 'keyup', (e) => this.key(e, false));
    on(window, 'blur', () => { this.keys.clear(); this.mb = 0; });
    const tgt = o.lockTarget || root;
    on(tgt, 'mousedown', (e) => {
      if (e.target.closest?.('button, .as-buy, .as-pausebtn')) return;
      if (this.touchActive) return;
      if (!this.locked && this.enabled && !this.o.noLock) { try { const p = tgt.requestPointerLock?.(); p?.catch?.(() => {}); } catch {} }
      this.mb |= 1 << e.button; if (e.button === 1) { e.preventDefault(); if (this.o.melee) this.pulse.lock = 0.07; }
    });
    on(window, 'mouseup', (e) => { this.mb &= ~(1 << e.button); });
    on(window, 'mousemove', (e) => { if (this.locked || (this.mb && !this.touchActive && !this.o.touchUI)) { this.dx += e.movementX || 0; this.dy += e.movementY || 0; } });
    on(tgt, 'contextmenu', (e) => e.preventDefault());
    on(tgt, 'wheel', (e) => { this.wheel += Math.sign(e.deltaY); e.preventDefault(); }, { passive: false });
    on(document, 'pointerlockchange', () => {
      const was = this.locked; this.locked = document.pointerLockElement === tgt;
      if (was && !this.locked) { this.mb = 0; this.keys.clear(); if (this.enabled) this.o.onUnlock?.(); }
    });
    if (o.touchUI) this.touch = new TouchPad(root, this);
  }
  key(e, down) {
    if (e.target?.closest?.('input, textarea')) return;
    const c = e.code;
    if (down && (c === 'Tab')) { e.preventDefault(); this.o.onScore?.(true); return; }
    if (!down && c === 'Tab') { e.preventDefault(); this.o.onScore?.(false); return; }
    if (down && (c === 'Escape' || c === 'KeyP') && !e.repeat) { this.o.onPause?.(); return; }
    if (!this.enabled) return;
    if (down && !e.repeat) {
      if (c === 'KeyB') { this.o.onBuy?.(); return; }
      if (c >= 'Digit1' && c <= 'Digit9') {
        const n = +c.slice(5) - 1;
        if (this.o.buyOpen?.()) { this.slot = n; return; }   // the game reads it as a shop item
        if (n <= 3) this.slot = [0, 1, 3, 4][n];           // 1 main, 2 pistol, 3 knife, 4 grenades
        if (n === 4) this.slot = 2;                        // 5 gear (launcher, mines: vehicles/weapons.js)
      }
      if (c === 'KeyV') this.slot = 3;
      if (c === 'KeyQ') this.slot = -2;
      if (c === 'Space') this.pulse.jump = 0.07;
      if (c === 'KeyR') this.pulse.reload = 0.07;
      if (c === 'KeyG') this.pulse.nade = 0.07;
      if (this.o.melee) { if (c === 'KeyF') this.pulse.heavy = 0.07; if (c === 'KeyX') this.pulse.dodge = 0.07; if (c === 'KeyZ') this.pulse.lock = 0.07; }   // T: the melee view's own toggle
      else {
        if (c === 'KeyF') this.pulse.gad = 0.07;        // drones: use the gadget / give the body back
        if (c === 'KeyT') this.pulse.gnext = 0.07;      // drones: next gadget / next drone
      }
    }
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ControlLeft'].includes(c)) e.preventDefault();
    if (down) this.keys.add(c); else this.keys.delete(c);
  }
  k(...cs) { for (const c of cs) if (this.keys.has(c)) return true; return false; }
  clear() { this.keys.clear(); this.mb = 0; this.dx = this.dy = 0; this.wheel = 0; this.slot = -1; for (const k in this.pulse) this.pulse[k] = 0; this.touch?.clear(); }
  pads() { try { return [...(navigator.getGamepads?.() || [])].filter(Boolean); } catch { return []; } }
  // ctx: { fovK (zoom factor for sensitivity), assist(dyaw, dpitch) -> [dyaw, dpitch], cur (current slot) }
  read(rec, dt, ctx = {}) {
    const L = this.look; L.dyaw = 0; L.dpitch = 0;
    for (const k in this.pulse) this.pulse[k] = Math.max(0, this.pulse[k] - dt);
    if (!this.enabled) { this.dx = this.dy = 0; this.wheel = 0; this.slot = -1; Object.assign(rec, { mx: 0, mz: 0, fire: false, ads: false, jump: false, crouch: false, sprint: false, walk: false, reload: false, use: false, nade: false, slot: -1, next: 0, gad: false, gnext: false, my: 0, x: 0 }); this.pollPadMenu(); return rec; }
    const fk = ctx.fovK ?? 1;
    // mouse
    const ms = 0.0022 * this.sens * fk;
    L.dyaw -= this.dx * ms; L.dpitch -= this.dy * ms * (this.invertY ? -1 : 1); this.dx = this.dy = 0;
    let mx = (this.k('KeyD', 'ArrowRight') ? 1 : 0) - (this.k('KeyA', 'ArrowLeft') ? 1 : 0);
    let mz = (this.k('KeyW', 'ArrowUp') ? 1 : 0) - (this.k('KeyS', 'ArrowDown') ? 1 : 0);
    let fire = !!(this.mb & 1), ads = !!(this.mb & 4), crouch = this.k('ControlLeft', 'KeyC', 'ControlRight'), sprint = this.k('ShiftLeft', 'ShiftRight'), walk = this.k('AltLeft');
    let use = this.k('KeyE'), next = this.wheel; this.wheel = 0;
    let jump = this.pulse.jump > 0 || this.keys.has('Space'), reload = this.pulse.reload > 0, nade = this.pulse.nade > 0;
    let slot = this.slot; this.slot = -1;
    let heavy = this.pulse.heavy > 0 || (!!this.o.melee && this.k('KeyF')), dodge = this.pulse.dodge > 0, lock = this.pulse.lock > 0;
    let gad = this.pulse.gad > 0, gnext = this.pulse.gnext > 0, my = 0;
    const drone = ctx.drone || '';   // '' | 'level' (recon, armed: climb with the left stick) | 'fpv' (throttle on the left stick, pitch on the right)
    // gamepad
    for (const p of this.pads()) {
      const ax = p.axes, b = (i) => !!p.buttons[i]?.pressed, bv = (i) => p.buttons[i]?.value || 0;
      const pr = (this.prevPad[p.index] ||= {});
      const edge = (i) => { const v = b(i), w = pr[i]; pr[i] = v; return v && !w; };
      const lx = dead(ax[0] || 0), ly = dead(ax[1] || 0), rx = dead(ax[2] || 0), ry = dead(ax[3] || 0);
      if (drone) {
        // mode 2: left stick = throttle / climb + yaw, right stick = pitch / forward + roll / strafe
        const sp = 2.3 * (this.o.padSens ?? 1) * fk;
        if (lx) L.dyaw -= Math.sign(lx) * Math.pow(Math.abs(lx), 1.5) * sp * dt;
        if (drone === 'fpv') { mz = -ly; mx = rx; if (ry) L.dpitch -= Math.sign(ry) * Math.pow(Math.abs(ry), 1.6) * sp * dt * (this.invertY ? -1 : 1); }
        else { my = -ly; mz = -ry; mx = rx; }
        this.padLook = false;
      } else {
      if (lx || ly) { mx = lx; mz = -ly; }
      if (rx || ry) {
        const curve = (v) => Math.sign(v) * Math.pow(Math.abs(v), 1.7);
        const sp = 3.4 * (this.o.padSens ?? 1) * fk;
        let dyw = -curve(rx) * sp * dt, dpt = -curve(ry) * sp * 0.75 * dt * (this.invertY ? -1 : 1);
        L.dyaw += dyw; L.dpitch += dpt;
        this.padLook = true;
      } else this.padLook = false;
      }
      if (bv(7) > 0.35) fire = true;
      if (bv(6) > 0.35) ads = true;
      if (edge(0)) this.pulse.jump = 0.07;
      if (b(1)) crouch = true;
      if (b(2)) { this.xHeld = (this.xHeld || 0) + dt; if (this.xHeld > 0.25) use = true; } else { if (this.xHeld > 0 && this.xHeld <= 0.25) this.pulse.reload = 0.07; this.xHeld = 0; }
      if (edge(3)) next = 1;
      if (edge(4)) this.pulse.nade = 0.07;
      if (this.o.melee) { if (b(5)) heavy = true; if (edge(11)) this.pulse.lock = 0.07; lock = lock || this.pulse.lock > 0; } else if (edge(5)) slot = 3;
      if (b(10)) sprint = true;
      if (edge(9)) this.o.onPause?.();
      const back = b(8); if (back !== pr.back) { pr.back = back; this.o.onScore?.(back); }
      if (edge(12)) this.o.onBuy?.();
      if (!this.o.melee && edge(13)) this.pulse.gad = 0.07;             // d-pad down: gadget / drone
      if (!this.o.melee && edge(11)) this.pulse.gnext = 0.07;           // right stick click: next gadget / drone
      gad = gad || this.pulse.gad > 0; gnext = gnext || this.pulse.gnext > 0;
      if (edge(14)) slot = 4; if (edge(15)) slot = 1;
      jump = jump || this.pulse.jump > 0; reload = reload || this.pulse.reload > 0; nade = nade || this.pulse.nade > 0;
      this.anyPad = true;
    }
    // touch / virtual (tests)
    const T = this.touch?.read(dt, fk) || this.virt;
    if (T) {
      if (T.mx || T.mz) { mx = T.mx; mz = T.mz; }
      L.dyaw += T.dyaw || 0; L.dpitch += T.dpitch || 0;
      fire = fire || !!T.fire; ads = ads || !!T.ads; crouch = crouch || !!T.crouch; jump = jump || !!T.jump; reload = reload || !!T.reload; nade = nade || !!T.nade; use = use || !!T.use; sprint = sprint || !!T.sprint;
      if (T.gad) { gad = true; if (this.touch) T.gad = false; }
      if (T.gnext) { gnext = true; if (this.touch) T.gnext = false; }
      if (drone) { jump = jump || !!T.upH; crouch = !!T.downH || this.k('ControlLeft', 'KeyC', 'ControlRight'); }
      if (T.slot != null && T.slot >= 0) { slot = T.slot; if (this.touch) T.slot = -1; }
      if (T.next) { next = T.next; if (this.touch) T.next = 0; }
      heavy = heavy || !!T.heavy; dodge = dodge || !!T.dodge; lock = lock || !!T.lock;
      if (this.virt && this.virt.once) { this.virt.slot = -1; this.virt.next = 0; }
    }
    if (ctx.assist && (this.padLook || this.touch?.looking || ctx.assistAlways)) { const a = ctx.assist(L.dyaw, L.dpitch); L.dyaw = a[0]; L.dpitch = a[1]; }
    if (slot === -2) slot = this.lastSlot;
    if (slot >= 0 && ctx.cur != null && slot !== ctx.cur) this.lastSlot = ctx.cur;
    Object.assign(rec, { mx, mz, fire, ads, jump, crouch, sprint, walk, reload, use, nade, slot, next, gad, gnext, my, x: (heavy ? 1 : 0) | (dodge ? 2 : 0) | (lock ? 4 : 0) });
    return rec;
  }
  pollPadMenu() {
    for (const p of this.pads()) { const pr = (this.prevPad[p.index] ||= {}); const v = !!p.buttons[9]?.pressed, w = pr[9]; pr[9] = v; if (v && !w) this.o.onPause?.(); }
  }
  unlock() { if (document.pointerLockElement) try { document.exitPointerLock(); } catch {} }
  destroy() { for (const f of this.offs || []) f(); this.offs = []; this.unlock(); this.touch?.destroy(); }
}

// ───────── touch: a floating stick on the left, drag-to-look on the right, buttons on the right edge
class TouchPad {
  constructor(root, inp) {
    this.inp = inp; this.st = { mx: 0, mz: 0, dyaw: 0, dpitch: 0, fire: false, ads: false, crouch: false, jump: false, reload: false, nade: false, use: false, slot: -1, next: 0, sprint: false, gad: false, gnext: false, upH: false, downH: false };
    this.stick = null; this.lookId = null; this.lx = 0; this.ly = 0; this.adsOn = false; this.crouchOn = false; this.auto = !!inp.o.autoFire; this.looking = false;
    const el = this.el = document.createElement('div'); el.className = 'as-touch';
    el.innerHTML = `<div class="as-stick"><i></i></div>
      <button class="as-tb fire" data-b="fire" aria-label="Spara"><span>●</span></button>
      <button class="as-tb fire2" data-b="fire" aria-label="Spara"><span>●</span></button>
      <button class="as-tb ads" data-b="ads" aria-label="Mira">◎</button>
      <button class="as-tb jump" data-b="jump" aria-label="Salta">⤒</button>
      <button class="as-tb crouch" data-b="crouch" aria-label="Accovacciati">⤓</button>
      <button class="as-tb reload" data-b="reload" aria-label="Ricarica">↻</button>
      <button class="as-tb swap" data-b="swap" aria-label="Cambia arma">⇄</button>
      <button class="as-tb nade" data-b="nade" aria-label="Granata">◒</button>
      <button class="as-tb use" data-b="use" aria-label="Usa">E</button>${inp.o.melee ? `
      <button class="as-tb mheavy" data-b="heavy" aria-label="Colpo pesante">✦</button>
      <button class="as-tb mdodge" data-b="dodge" aria-label="Schivata">↯</button>
      <button class="as-tb mlock" data-b="lock" aria-label="Aggancia">◎</button>` : `
      <button class="as-tb gad" data-b="gad" aria-label="Gadget drone">⌖</button>
      <button class="as-tb gnext" data-b="gnext" aria-label="Prossimo gadget">⟳</button>`}`;
    if (inp.o.melee) el.classList.add('melee');
    root.appendChild(el);
    this.knob = el.querySelector('.as-stick i'); this.base = el.querySelector('.as-stick');
    const opt = { passive: false };
    this.h = { s: (e) => this.start(e), m: (e) => this.move(e), e: (e) => this.end(e) };
    el.addEventListener('touchstart', this.h.s, opt); el.addEventListener('touchmove', this.h.m, opt); el.addEventListener('touchend', this.h.e, opt); el.addEventListener('touchcancel', this.h.e, opt);
    this.btnTouch = new Map();
    inp.touchActive = true;
  }
  start(e) {
    e.preventDefault();
    const W = this.el.clientWidth;
    for (const t of e.changedTouches) {
      const b = t.target.closest?.('[data-b]');
      if (b) {
        const k = b.dataset.b; this.btnTouch.set(t.identifier, { k, x: t.clientX, y: t.clientY }); b.classList.add('on');
        if (k === 'fire') { this.st.fire = true; if (this.lookId == null) { this.lookId = t.identifier; this.lx = t.clientX; this.ly = t.clientY; } }
        else if (k === 'ads') { if (this.inp.o.melee) this.st.ads = true; else { this.adsOn = !this.adsOn; this.st.ads = this.adsOn; } }   // melee: hold to guard
        else if (k === 'crouch') { this.crouchOn = !this.crouchOn; this.st.crouch = this.crouchOn; }
        else if (k === 'swap') this.st.next = 1;
        else if (k === 'jump' || k === 'reload' || k === 'nade' || k === 'dodge' || k === 'lock') this.st[k] = true, this[`${k}T`] = 0.08;
        else if (k === 'heavy') this.st.heavy = true;
        else if (k === 'use') this.st.use = true;
        else if (k === 'gad' || k === 'gnext') this.st[k] = true;
        if (k === 'jump') this.st.upH = true; else if (k === 'crouch') this.st.downH = true;
        continue;
      }
      if (t.clientX < W * 0.42 && !this.stick) { this.stick = { id: t.identifier, x: t.clientX, y: t.clientY }; this.base.style.left = `${t.clientX}px`; this.base.style.top = `${t.clientY}px`; this.base.classList.add('on'); }
      else if (this.lookId == null) { this.lookId = t.identifier; this.lx = t.clientX; this.ly = t.clientY; this.looking = true; }
    }
  }
  move(e) {
    e.preventDefault();
    for (const t of e.changedTouches) {
      if (this.stick?.id === t.identifier) {
        const dx = t.clientX - this.stick.x, dy = t.clientY - this.stick.y, R = 55, l = Math.hypot(dx, dy), k = l > R ? R / l : 1;
        this.st.mx = (dx * k) / R; this.st.mz = -(dy * k) / R; this.st.sprint = l > R * 1.6 && dy < 0;
        this.knob.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
      }
      if (this.lookId === t.identifier) {
        const s = 0.0055 * this.inp.sens;
        this.st.dyaw -= (t.clientX - this.lx) * s; this.st.dpitch -= (t.clientY - this.ly) * s * 0.8;
        this.lx = t.clientX; this.ly = t.clientY; this.looking = true;
      }
    }
  }
  end(e) {
    for (const t of e.changedTouches) {
      if (this.stick?.id === t.identifier) { this.stick = null; this.st.mx = this.st.mz = 0; this.st.sprint = false; this.knob.style.transform = ''; this.base.classList.remove('on'); }
      if (this.lookId === t.identifier) { this.lookId = null; this.looking = false; }
      const b = this.btnTouch.get(t.identifier);
      if (b) {
        this.btnTouch.delete(t.identifier);
        this.el.querySelectorAll(`[data-b="${b.k}"]`).forEach((x) => { if (![...this.btnTouch.values()].some((o) => o.k === b.k)) x.classList.remove('on'); });
        if (b.k === 'fire' && ![...this.btnTouch.values()].some((o) => o.k === 'fire')) this.st.fire = false;
        if (b.k === 'use') this.st.use = false;
        if (b.k === 'heavy') this.st.heavy = false;
        if (b.k === 'ads' && this.inp.o.melee) this.st.ads = false;
        if (b.k === 'jump') this.st.upH = false; else if (b.k === 'crouch') this.st.downH = false;
      }
    }
  }
  read(dt, fk) {
    const s = this.st, out = { ...s, dyaw: s.dyaw * fk, dpitch: s.dpitch * fk };
    s.dyaw = 0; s.dpitch = 0;
    for (const k of ['jump', 'reload', 'nade', 'dodge', 'lock']) { if (this[`${k}T`] > 0) { this[`${k}T`] -= dt; if (this[`${k}T`] <= 0) s[k] = false; } }
    s.next = 0; s.gad = false; s.gnext = false;
    if (this.autoFire) out.fire = true;
    return out;
  }
  setUse(label) { const b = this.el.querySelector('.as-tb.use'); if (!b) return; b.classList.toggle('show', !!label); if (label && b.dataset.l !== label) { b.dataset.l = label; b.textContent = label; } }
  show(v) { this.el.style.display = v ? '' : 'none'; }
  clear() { this.st.mx = this.st.mz = 0; this.st.fire = false; this.st.heavy = false; this.stick = null; this.lookId = null; this.btnTouch.clear(); this.knob.style.transform = ''; }
  destroy() { this.el.remove(); }
}
