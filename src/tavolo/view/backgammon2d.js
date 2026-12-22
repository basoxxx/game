// Tavolo Baso — 2D Backgammon board on a canvas (the game is always drawn flat: a backgammon board is flat
// anyway). The board is laid out in logical units (1470 x 1000) and mapped to the canvas: landscape as is,
// portrait turned by 90 degrees so the 24 points stay big enough to tap. Cell ids for the overlay:
// '1'..'24' (absolute points), 'bar1' 'bar2', 'off1' 'off2' (the trays of player 1 / 2), 'dice', 'cube'.
// The viewer (1 or 2) sits at the bottom: its own home board is bottom right.
const LW = 1470, LH = 1000, PW = 100, R = 45, TH = 400, FR = 20;
const X0 = 100, BAR = 700, X1 = 770, TRAY = 1370;
const reduce = () => document.documentElement.classList.contains('reduce-motion');
const PIPS = { 1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, -1], [-1, 1], [1, 1]], 5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]], 6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]] };

export class Backgammon2D {
  constructor(canvas, { theme, set }) {
    this.canvas = canvas; this.g = canvas.getContext('2d'); this.theme = theme; this.set = set;
    this.viewer = 1; this.m = null; this.marks = {}; this.anims = []; this.hold = null; this.fly = null; this.shake = 0; this.faces = null; this.t = 0;
    this.w = 0; this.h = 0; this.dirty = true; this.stage = { dirty: false };
    this.loop = this.loop.bind(this); this.last = performance.now(); this.raf = requestAnimationFrame(this.loop);
  }
  view() {} setFlat() {}
  // ── model: a copy of the parts of the game state that are drawn
  setModel(s, { instant = true } = {}) {
    void instant;
    this.m = { b: s.b.slice(), bar: s.bar.slice(), off: s.off.slice(), dice: s.dice && s.dice.slice(), left: s.left.slice(), cube: s.cube, owner: s.owner, cubeOn: s.cubeOn, turn: s.turn, phase: s.phase, offer: s.phase === 'offer', over: !!s.result, passed: s.passed && { ...s.passed }, last: s.dice ? s.turn : this.m?.last };
    this.dirty = true;
  }
  setViewer(v) { this.viewer = v; this.dirty = true; }
  setMarks(m = {}) { this.marks = m; this.dirty = true; }
  // ── geometry (logical units)
  rel(i) { return this.viewer === 1 ? i : 25 - i; }
  // x of the left edge of the column of viewer-relative point v
  px(v) {
    if (v >= 13) return v <= 18 ? X0 + (v - 13) * PW : X1 + (v - 19) * PW;
    return v >= 7 ? X0 + (12 - v) * PW : X1 + (6 - v) * PW;
  }
  pointRect(i) { const v = this.rel(i), x = this.px(v), top = v >= 13; return { x, y: top ? FR : LH - FR - TH, w: PW, h: TH, top }; }
  // centre of the k-th checker (0 = base) of n on absolute point i
  slotPos(i, k, n) {
    const r = this.pointRect(i), step = n <= 1 ? 0 : Math.min(2 * R, (TH - 2 * R) / (n - 1));
    return [r.x + PW / 2, r.top ? r.y + R + k * step : r.y + r.h - R - k * step];
  }
  barPos(p, k) { const own = (p === this.viewer); return [(BAR + X1) / 2, own ? 500 + R + 8 + k * (2 * R * 0.92) : 500 - R - 8 - k * (2 * R * 0.92)]; }
  offRect(p) { const own = p === this.viewer; return { x: TRAY + 10, y: own ? 520 : FR, w: 80, h: own ? 460 : 460 }; }
  // screen mapping
  tf() {
    const portrait = this.h > this.w * 1.05;
    if (portrait) { const s = Math.min(this.w / LH, this.h / LW); return { portrait, s, ox: (this.w - LH * s) / 2, oy: (this.h - LW * s) / 2 }; }
    const s = Math.min(this.w / LW, this.h / LH); return { portrait, s, ox: (this.w - LW * s) / 2, oy: (this.h - LH * s) / 2 };
  }
  toScreen(x, y) { const t = this.tf(); return t.portrait ? [t.ox + (LH - y) * t.s, t.oy + x * t.s] : [t.ox + x * t.s, t.oy + y * t.s]; }
  quads() {
    const out = [], rect = (id, x, y, w, h) => out.push({ id, pts: [this.toScreen(x, y), this.toScreen(x + w, y), this.toScreen(x + w, y + h), this.toScreen(x, y + h)] });
    for (let i = 1; i <= 24; i++) { const r = this.pointRect(i); rect(String(i), r.x, r.top ? 0 : LH - FR - TH - 20, PW, TH + FR + 20); }
    rect(this.viewer === 1 ? 'bar1' : 'bar2', BAR, 500, X1 - BAR, 500 - FR); rect(this.viewer === 1 ? 'bar2' : 'bar1', BAR, FR, X1 - BAR, 480);
    for (const p of [1, 2]) { const o = this.offRect(p); rect(`off${p}`, TRAY, o.y - (p === this.viewer ? 0 : FR), 100, o.h + (p === this.viewer ? FR : FR)); }
    const dc = this.diceCenter(); rect('dice', dc[0] - 150, 400, 300, 200);
    const cp = this.cubePos(); rect('cube', cp[0] - 50, cp[1] - 50, 100, 100);
    return out;
  }
  diceCenter() { const m = this.m; const own = !m || !m.turn || m.turn === this.viewer; return [own ? (X1 + TRAY) / 2 : (X0 + BAR) / 2, 500]; }
  cubePos() { const m = this.m; if (!m || !m.owner) return [50, 500]; return [50, m.owner === this.viewer ? 900 : 100]; }
  // ── animation
  animate(dur, fn, delay = 0) { if (reduce()) { dur = 0.05; delay = 0; } return new Promise((res) => { this.anims.push({ t: -delay, dur, fn, res }); this.dirty = true; }); }
  flush() { for (const a of this.anims.splice(0)) { a.fn(1); a.res(); } this.fly = null; this.hold = null; this.dirty = true; }
  // the model already holds the NEW position `s`; animate checker `p` from the old slot (absolute points; 'bar'/'off')
  async moveStep(p, from, to, sNew, sOld) {
    const slotOf = (st, where, forDest) => {
      if (where === 'bar') { return this.barPos(p, Math.max(0, (sOld.bar[p] || 1) - 1)); }
      if (where === 'off') { const o = this.offRect(p); return [o.x + 40, p === this.viewer ? o.y + o.h - 14 - (sOld.off[p]) * 28 : o.y + 14 + sOld.off[p] * 28]; }
      const n = Math.abs(st.b[where]); void forDest; return this.slotPos(where, Math.max(0, n - 1), n);
    };
    const a = slotOf(sOld, from, false), n2 = to === 'off' ? 0 : Math.abs(sNew.b[to]);
    const b = to === 'off' ? slotOf(sOld, 'off') : this.slotPos(to, Math.max(0, n2 - 1), n2);
    this.setModel(sNew);
    if (to !== 'off') this.hold = { i: to, n: n2 - 1 };
    else this.hold = { off: p };
    this.fly = { p, a, b, k: 0 };
    const dist = Math.hypot(b[0] - a[0], b[1] - a[1]);
    await this.animate(0.25 + Math.min(0.3, dist / 2500), (k) => { this.fly.k = k; });
    this.fly = null; this.hold = null; this.dirty = true;
  }
  async rollDice(final, ms = 520) {
    if (reduce()) { this.faces = null; this.dirty = true; return; }
    this.shake = 1; const t0 = performance.now();
    await new Promise((res) => { const tick = () => { if (performance.now() - t0 > ms) { this.shake = 0; this.faces = null; this.dirty = true; res(); return; } this.faces = [1 + (Math.random() * 6 | 0), 1 + (Math.random() * 6 | 0)]; this.dirty = true; setTimeout(tick, 70); }; tick(); });
    void final;
  }
  resize() { const c = this.canvas, w = c.clientWidth || 1, h = c.clientHeight || 1, dpr = Math.min(2, devicePixelRatio || 1); if (w === this.w && h === this.h) return false; this.w = w; this.h = h; c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); this.dpr = dpr; this.dirty = true; return true; }
  loop(now) {
    this.raf = requestAnimationFrame(this.loop);
    const dt = Math.min(0.25, (now - this.last) / 1000); this.last = now;
    if (this.resize()) this.onLayout?.();
    if (this.anims.length) { this.dirty = true; for (const a of this.anims.slice()) { a.t += dt; if (a.t < 0) continue; const k = Math.min(1, a.t / a.dur); a.fn(k); if (k >= 1) { this.anims.splice(this.anims.indexOf(a), 1); a.res(); } } }
    if (this.marks.pulse || this.shake) { this.t += dt; this.dirty = true; }
    if (!this.dirty) return; this.dirty = false; this.draw();
  }
  // ── drawing
  checker(x, y, p, a = 1, ring = null) {
    const g = this.g, col = this.set.discs[p - 1];
    g.globalAlpha = a;
    g.fillStyle = 'rgba(0,0,0,.32)'; g.beginPath(); g.ellipse(x + 3, y + 5, R, R * 0.96, 0, 0, Math.PI * 2); g.fill();
    const gr = g.createRadialGradient(x - R * 0.3, y - R * 0.35, R * 0.1, x, y, R); gr.addColorStop(0, 'rgba(255,255,255,.6)'); gr.addColorStop(0.45, col); gr.addColorStop(1, col);
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, R, 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(0,0,0,.32)'; g.lineWidth = 3; g.beginPath(); g.arc(x, y, R * 0.7, 0, Math.PI * 2); g.stroke();
    g.strokeStyle = 'rgba(0,0,0,.4)'; g.lineWidth = 2; g.beginPath(); g.arc(x, y, R - 1, 0, Math.PI * 2); g.stroke();
    if (ring) { g.strokeStyle = ring; g.lineWidth = 6; g.beginPath(); g.arc(x, y, R + 3, 0, Math.PI * 2); g.stroke(); }
    g.globalAlpha = 1;
  }
  text(str, x, y, size, color, align = 'center') {
    const g = this.g; g.save(); g.translate(x, y); if (this.tf().portrait) g.rotate(-Math.PI / 2);
    g.fillStyle = color; g.font = `700 ${size}px system-ui, sans-serif`; g.textAlign = align; g.textBaseline = 'middle'; g.fillText(str, 0, 0); g.restore();
  }
  die(x, y, size, v, dim, hot) {
    const g = this.g, h = size / 2;
    g.save(); g.globalAlpha = dim ? 0.38 : 1;
    g.fillStyle = 'rgba(0,0,0,.35)'; g.beginPath(); g.roundRect(x - h + 4, y - h + 6, size, size, size * 0.18); g.fill();
    g.fillStyle = '#f7f1e3'; g.strokeStyle = hot ? '#ffd23f' : '#3b2a1a'; g.lineWidth = hot ? 6 : 3; g.beginPath(); g.roundRect(x - h, y - h, size, size, size * 0.18); g.fill(); g.stroke();
    g.fillStyle = '#231a10'; for (const [dx, dy] of PIPS[v] || []) { g.beginPath(); g.arc(x + dx * size * 0.25, y + dy * size * 0.25, size * 0.075, 0, Math.PI * 2); g.fill(); }
    g.restore();
  }
  draw() {
    const g = this.g, t = this.tf(), th = this.theme, m = this.m, mk = this.marks;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); g.fillStyle = th.table; g.fillRect(0, 0, this.w, this.h);
    if (!m) return;
    if (t.portrait) g.setTransform(0, t.s * this.dpr, -t.s * this.dpr, 0, (t.ox + LH * t.s) * this.dpr, t.oy * this.dpr);
    else g.setTransform(t.s * this.dpr, 0, 0, t.s * this.dpr, t.ox * this.dpr, t.oy * this.dpr);
    // frame and surface
    g.fillStyle = th.frame; g.beginPath(); g.roundRect(0, 0, LW, LH, 26); g.fill();
    g.fillStyle = th.felt; g.fillRect(X0, FR, BAR - X0, LH - 2 * FR); g.fillRect(X1, FR, TRAY - X1, LH - 2 * FR);
    g.fillStyle = th.frame; g.fillRect(BAR, 0, X1 - BAR, LH);
    g.fillStyle = 'rgba(0,0,0,.22)'; g.fillRect(0, FR, X0, LH - 2 * FR); g.fillRect(TRAY, FR, LW - TRAY, LH - 2 * FR);
    // points
    for (let i = 1; i <= 24; i++) {
      const r = this.pointRect(i), v = this.rel(i), dark = v % 2 === 0;
      g.fillStyle = dark ? th.dark : th.light; g.beginPath();
      if (r.top) { g.moveTo(r.x + 4, r.y); g.lineTo(r.x + PW - 4, r.y); g.lineTo(r.x + PW / 2, r.y + TH); } else { g.moveTo(r.x + 4, r.y + TH); g.lineTo(r.x + PW - 4, r.y + TH); g.lineTo(r.x + PW / 2, r.y); }
      g.closePath(); g.fill();
      if (mk.targets?.includes(String(i))) { g.fillStyle = 'rgba(65,224,138,.38)'; g.fill(); g.strokeStyle = '#41e08a'; g.lineWidth = 5; g.stroke(); }
      if (mk.hint?.includes(String(i))) { g.strokeStyle = '#ffd23f'; g.lineWidth = 6; g.stroke(); }
      if (mk.cursor === String(i)) { g.strokeStyle = '#ffe066'; g.lineWidth = 5; g.stroke(); }
    }
    for (let v = 1; v <= 24; v++) { const x = this.px(v) + PW / 2; this.text(String(v), x, v >= 13 ? 11 : LH - 11, 16, 'rgba(255,240,210,.55)'); }
    // target markers on bar / off trays
    for (const p of [1, 2]) {
      const o = this.offRect(p);
      g.fillStyle = 'rgba(0,0,0,.28)'; g.beginPath(); g.roundRect(o.x, o.y, o.w, o.h, 8); g.fill();
      if (mk.targets?.includes(`off${p}`)) { g.strokeStyle = '#41e08a'; g.lineWidth = 6; g.beginPath(); g.roundRect(o.x, o.y, o.w, o.h, 8); g.stroke(); }
      if (mk.cursor === `off${p}`) { g.strokeStyle = '#ffe066'; g.lineWidth = 5; g.beginPath(); g.roundRect(o.x, o.y, o.w, o.h, 8); g.stroke(); }
      const n = m.off[p] - (this.hold?.off === p ? 1 : 0);
      for (let k = 0; k < n; k++) {
        const y = p === this.viewer ? o.y + o.h - 14 - k * 28 : o.y + 14 + k * 28;
        g.fillStyle = this.set.discs[p - 1]; g.strokeStyle = 'rgba(0,0,0,.45)'; g.lineWidth = 2; g.beginPath(); g.roundRect(o.x + 6, y - 11, o.w - 12, 22, 5); g.fill(); g.stroke();
      }
    }
    // checkers
    for (let i = 1; i <= 24; i++) {
      const c = m.b[i]; if (!c) continue;
      const p = c > 0 ? 1 : 2; let n = Math.abs(c);
      if (this.hold && this.hold.i === i) n = Math.min(n, this.hold.n);
      for (let k = 0; k < n; k++) { const [x, y] = this.slotPos(i, k, Math.abs(c) > 5 ? Math.abs(c) : Math.max(n, 1)); const sel = mk.sel === String(i) && k === n - 1; this.checker(x, y, p, 1, sel ? '#3fc8ff' : k === n - 1 && mk.from?.includes(String(i)) ? 'rgba(65,224,138,.95)' : null); }
      if (Math.abs(c) > 5) { const [x, y] = this.slotPos(i, n - 1, Math.abs(c)); this.text(String(Math.abs(c)), x, y, 40, '#fff'); }
    }
    for (const p of [1, 2]) {
      for (let k = 0; k < m.bar[p]; k++) { const [x, y] = this.barPos(p, k); this.checker(x, y, p, 1, mk.sel === `bar${p}` && k === m.bar[p] - 1 ? '#3fc8ff' : k === m.bar[p] - 1 && mk.from?.includes(`bar${p}`) ? 'rgba(65,224,138,.95)' : null); }
      if (mk.cursor === `bar${p}`) { g.strokeStyle = '#ffe066'; g.lineWidth = 5; const own = p === this.viewer; g.strokeRect(BAR + 4, own ? 500 : FR, X1 - BAR - 8, own ? 480 : 480); }
    }
    if (this.fly) { const f = this.fly, k = f.k; this.checker(f.a[0] + (f.b[0] - f.a[0]) * k, f.a[1] + (f.b[1] - f.a[1]) * k - Math.sin(k * Math.PI) * 60, f.p, 1); }
    // dice
    const dc = this.diceCenter(), isMine = m.turn === this.viewer;
    void isMine;
    let dice = m.dice, left = m.left.slice();
    if (!dice && m.passed) { dice = m.passed.dice; left = []; }
    if (this.faces) { dice = this.faces; left = this.faces.slice(); }
    if (dice) {
      const dbl = dice[0] === dice[1] && !this.faces, list = dbl ? [dice[0], dice[0], dice[0], dice[0]] : dice, size = dbl ? 66 : 92, gap = size * 1.25;
      list.forEach((v, k) => {
        const used = !this.faces && !m.passed?.dice && (() => { const c = left.slice(); for (let j = 0; j <= k; j++) { const idx = c.indexOf(list[j]); if (j === k) return idx < 0; c.splice(idx, 1); } return false; })();
        const jx = this.shake ? Math.sin(this.t * 40 + k * 2) * 10 : 0, jy = this.shake ? Math.cos(this.t * 33 + k) * 10 : 0;
        this.die(dc[0] + (k - (list.length - 1) / 2) * gap + jx, dc[1] + jy, size, v, used || (!m.dice && !this.faces), false);
      });
    } else if (mk.rollHint) { this.die(dc[0] - 60, dc[1] - 12, 80, 5, true, true); this.die(dc[0] + 60, dc[1] - 12, 80, 3, true, true); this.text('Tira i dadi', dc[0], dc[1] + 66, 30, '#ffe066'); }
    // doubling cube
    if (m.cubeOn) {
      const cp = this.cubePos(), val = m.owner === 0 && m.cube === 1 ? 64 : m.cube;
      g.save(); g.fillStyle = '#f4efe0'; g.strokeStyle = m.offer ? '#ffd23f' : '#3b2a1a'; g.lineWidth = m.offer ? 7 : 4; g.beginPath(); g.roundRect(cp[0] - 38, cp[1] - 38, 76, 76, 12); g.fill(); g.stroke(); g.restore();
      this.text(String(val), cp[0], cp[1] + 2, val >= 64 ? 38 : 44, '#231a10');
      if (mk.cubeHot) { g.strokeStyle = '#ffe066'; g.lineWidth = 6; g.beginPath(); g.roundRect(cp[0] - 46, cp[1] - 46, 92, 92, 16); g.stroke(); }
      if (m.offer) this.text('?', cp[0] + 52, cp[1] - 42, 36, '#ffd23f');
    }
    if (mk.cursor === 'dice' || mk.cursor === 'cube') { const dd = mk.cursor === 'dice' ? this.diceCenter() : this.cubePos(); g.strokeStyle = '#ffe066'; g.lineWidth = 5; g.strokeRect(dd[0] - 120, dd[1] - 70, 240, 140); }
  }
  dispose() { cancelAnimationFrame(this.raf); }
}
