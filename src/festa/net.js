// Festa Baso — phones as controllers. The TV / computer hosts a room (src/net/room.js, game 'festa', up to 4
// phones); every phone opens ?join=CODE&g=festa and gets a controller page (stick + A / B, its colour and name,
// vibration, a hint for the current minigame). The phone is only an input device: it never runs the party.
//
//   HOST (TV)    const net = FestaNet.ensure(); net.on('pads' | 'join' | 'input', fn); net.close()
//     net.pads[k]   phone slot k (0-3) = party device 'net<k>': { k, pid, name, seat, connected, inp }
//     net.ui(k, o)  the controller screen for slot k (sent when it changes); net.vib(k, pattern)
//   PHONE        new PadClient(code, { local, name }).mount(el) … .destroy()
//
//   Wire (room app messages; the room keeps names / reconnects, the slot is kept by the phone's pid):
//     phone → host  'hi' { pid, name }        on every (re)connect: the host answers 'slot' { k } and the ui
//                   'in' { x, y, a, b, n, s } fast channel, ~30 Hz while touched (5 Hz idle); n counts every
//                                           press of A or B (a mash between two packets is never lost), s = seq
//                   'cmd' { c: 'pause' | 'resume' | 'char', d }
//     host → phone  'slot' { k } · 'ui' { … } (see FestaSession.padUi) · 'vib' { p } · 'full'
import { Room, shareUrl, netName } from '../net/room.js';
import { CHARS, charById } from './roster.js';
import { SLOT_COLORS } from './mini/base.js';
import { feLoad, feSave } from './store.js';

const NPADS = 4;
const zero = () => ({ x: 0, y: 0, a: false, b: false, n: 0 });
class Emitter {
  constructor() { this.ls = {}; }
  on(ev, fn) { (this.ls[ev] ||= new Set()).add(fn); return () => this.ls[ev]?.delete(fn); }
  emit(ev, ...a) { for (const f of [...(this.ls[ev] || [])]) { try { f(...a); } catch (e) { console.error('[festa-net]', ev, e); } } }
}

// ───────────────────────────── host
export class FestaNet extends Emitter {
  static current = null;
  static ensure(o = {}) { return FestaNet.current && !FestaNet.current.closed ? FestaNet.current : (FestaNet.current = new FestaNet(o)); }
  static close() { FestaNet.current?.close(); FestaNet.current = null; }
  constructor(o = {}) {
    super();
    this.pads = Array(NPADS).fill(null); this.closed = false; this.cache = []; this.session = null;
    this.room = Room.host({ game: 'festa', max: NPADS + 1, name: 'TV', online: o.online !== false, fast: true, transport: o.transport });
    this.code = this.room.code;
    this.url = shareUrl(this.code, 'festa');
    this.offs = [
      this.room.on('msg', (k, d, seat) => this._msg(k, d, seat)),
      this.room.on('left', (seat) => { const p = this.pads.find((x) => x?.seat === seat && x.connected); if (p) this._lost(p); }),
      this.room.on('status', () => this.emit('pads', this.pads)),
    ];
    // a phone that went quiet (lost packets, app in background) lets go of the stick and the buttons
    this.watch = setInterval(() => {
      const t = now();
      for (const p of this.pads) if (p && (p.inp.x || p.inp.y || p.inp.a || p.inp.b) && t - p.lastIn > 1000) { p.inp = { ...zero(), n: p.inp.n }; this.emit('input', p.k, p.inp); }
      for (const p of this.pads) if (p?.connected && t - (p.sentAt || 0) > 2500 && this.cache[p.k]) this._send(p.k); // resend now and then
    }, 250);
  }
  get status() { return this.room.status; }
  connected() { return this.pads.filter((p) => p?.connected).length; }
  nameOf(k) { return this.pads[k]?.name || ''; }
  _byseat(seat) { return this.pads.find((p) => p?.seat === seat && p.connected); }
  _msg(key, d, seat) {
    if (key === 'hi') {
      const pid = String(d?.pid || ''), name = String(d?.name || 'Telefono').slice(0, 16);
      if (!pid) return;
      let p = this.pads.find((x) => x?.pid === pid), fresh = false;
      if (!p) {
        let k = this.pads.findIndex((x) => !x);
        // all four slots taken but one phone is gone: the new phone takes its place (and its seat in the party)
        if (k < 0) { const off = this.pads.filter((x) => !x.connected).sort((a, b) => a.lostAt - b.lostAt)[0]; k = off ? off.k : -1; }
        if (k < 0) { this.room.sendTo(seat, 'full', {}); return; }
        p = this.pads[k] = { k, pid, name, seat, connected: true, inp: zero(), lastIn: now(), seq: -1 };
        fresh = true;
      }
      const back = !p.connected;
      Object.assign(p, { seat, name, connected: true, seq: -1 });
      this.room.sendTo(seat, 'slot', { k: p.k });
      this.cache[p.k] = null; // send the screen again
      if (fresh) this.emit('join', p.k);
      if (back) this.emit('back', p.k);
      this.emit('pads', this.pads);
      this.sync();
      return;
    }
    const p = this._byseat(seat); if (!p) return;
    if (key === 'in') {
      // the fast channel is unordered: drop anything older than what we have
      const s = +d?.s || 0; if (s <= p.seq && p.seq - s < 1e6) return; p.seq = s;
      const c = (v) => Math.max(-1, Math.min(1, +v || 0));
      p.inp = { x: c(d.x), y: c(d.y), a: !!d.a, b: !!d.b, n: Math.max(p.inp.n || 0, +d.n || 0) };
      p.lastIn = now();
      this.emit('input', p.k, p.inp);
    } else if (key === 'cmd') this.emit('cmd', p.k, d?.c, d?.d);
  }
  _lost(p) {
    p.connected = false; p.lostAt = now(); p.inp = { ...zero(), n: p.inp.n };
    this.emit('input', p.k, p.inp); this.emit('pads', this.pads); this.emit('left', p.k);
  }
  _send(k) { const p = this.pads[k]; if (!p?.connected || !this.cache[k]) return; p.sentAt = now(); this.room.sendTo(p.seat, 'ui', JSON.parse(this.cache[k])); }
  // the controller screen of slot k: sent only when it changes
  ui(k, o) {
    const s = JSON.stringify(o); if (this.cache[k] === s) return;
    this.cache[k] = s; this._send(k);
  }
  vib(k, p) { const x = this.pads[k]; if (x?.connected) this.room.sendTo(x.seat, 'vib', { p }); }
  // refresh every phone's screen: the session draws it while a party is on, the menu (lobby) otherwise
  sync() {
    for (const p of this.pads) {
      if (!p) continue;
      const o = this.session?.padUi?.(p.k) || lobbyUi(p.k, this.pads);
      this.ui(p.k, o);
    }
  }
  close() {
    if (this.closed) return;
    this.closed = true; clearInterval(this.watch);
    for (const f of this.offs) f();
    this.room.close(); this.emit('closed'); this.ls = {};
    if (FestaNet.current === this) FestaNet.current = null;
  }
}
const now = () => performance.now();

// the seat (0-3) a phone slot plays in the saved setup, or -1
export const seatOfPad = (d, k) => d.seats.findIndex((s, i) => i < Math.max(1, d.opts.n) && s.dev === `net${k}`);
function lobbyUi(k, pads) {
  const d = feLoad(), i = seatOfPad(d, k), name = pads[k]?.name || 'Telefono';
  if (i < 0) return { ph: 'lobby', tag: `T${k + 1}`, name, color: '#8892a6', title: 'Sei collegato!', hint: 'Non sei ancora in un posto: sulla TV, nella festa, scegli «Telefono ' + (k + 1) + '» per un giocatore.', stick: false, a: null, b: null };
  const ch = charById(d.seats[i].char);
  return { ph: 'lobby', tag: `G${i + 1}`, name, color: SLOT_COLORS[i], char: ch.name, charColor: ch.color, title: `Sei G${i + 1} · ${ch.name}`, hint: 'Aspetta che la festa cominci sulla TV. Intanto puoi cambiare personaggio.', chars: true, stick: false, a: null, b: null };
}
// a phone asks for the next / previous owned character for its seat (menu only)
export function cyclePadChar(k, dir) {
  const d = feLoad(), i = seatOfPad(d, k); if (i < 0) return false;
  const list = CHARS.filter((c) => d.owned.chars.includes(c.id)).map((c) => c.id);
  const j = list.indexOf(d.seats[i].char); d.seats[i].char = list[(j + (dir < 0 ? -1 : 1) + list.length) % list.length];
  feSave(d); return true;
}
// a new phone: put it in the first CPU seat (one more player if there is room)
export function autoSeat(k, maxN = 4) {
  const d = feLoad(); if (seatOfPad(d, k) >= 0) return false;
  let i = d.seats.findIndex((s, j) => j < d.opts.n && (!s.dev || s.dev === 'cpu'));
  if (i < 0 && d.opts.n < maxN) { i = d.opts.n; d.opts.n++; }
  if (i < 0) return false;
  // the same phone must not drive two seats
  d.seats.forEach((s) => { if (s.dev === `net${k}`) s.dev = 'cpu'; });
  d.seats[i].dev = `net${k}`; feSave(d); return true;
}

// ───────────────────────────── phone: the controller page
// (the browser refuses, and complains, before the first tap on the page)
const vibrate = (p) => { try { if (navigator.userActivation?.hasBeenActive !== false) navigator.vibrate?.(p); } catch { /* */ } };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const KEYS = { ArrowLeft: 'l', KeyA: 'l', ArrowRight: 'r', KeyD: 'r', ArrowUp: 'u', KeyW: 'u', ArrowDown: 'd', KeyS: 'd', Space: 'A', Enter: 'A', KeyJ: 'A', KeyK: 'B', KeyL: 'B' };

export class PadClient {
  constructor(code, { local = false, name = '', onExit } = {}) {
    this.code = code; this.local = local; this.name = name || netName() || ''; this.onExit = onExit;
    this.st = { x: 0, y: 0, a: false, b: false, n: 0 }; this.seq = 0; this.k = -1; this.ui = null;
    // this tab already joined this room (a reload, the link again): straight back in; otherwise ask the name
    let again = false; try { again = sessionStorage.getItem('baso_festa_pad') === code; } catch { /* */ }
    this.stage = again && this.name ? 'join' : 'name'; this.why = null; this.keys = new Set(); this.ptr = new Map(); this.lastSend = 0; this.active = 0;
    if (this.stage === 'join') this.connect();
  }
  connect() {
    this.room?.close();
    this.stage = 'join'; this.why = null; this.k = -1; this.ui = null;
    const room = this.room = Room.join(this.code, { game: 'festa', name: this.name, local: this.local, fast: true });
    room.on('welcome', () => { room.send('hi', { pid: room.cid, name: this.name }); this.draw(); });
    room.on('status', () => this.drawStatus());
    room.on('closed', (why) => { if (this.room !== room) return; this.room = null; this.why = why; this.stage = 'closed'; this.release(); this.draw(); });
    room.on('msg', (k, d) => {
      if (k === 'slot') { this.k = d.k; this.stage = 'pad'; vibrate(40); this.draw(); }
      else if (k === 'ui') { const prev = this.ui; this.ui = d; if (!prev || prev.ph !== d.ph || prev.tag !== d.tag || prev.chars !== d.chars || prev.char !== d.char || !!prev.stick !== !!d.stick || prev.color !== d.color) this.draw(); else this.drawInfo(); }
      else if (k === 'vib') vibrate(d?.p || 40);
      else if (k === 'full') { this.why = 'full'; this.stage = 'closed'; this.room?.close(); this.room = null; this.draw(); }
    });
    this.timer ||= setInterval(() => this.tick(), 33);
  }
  mount(el) {
    if (this.bound) this.unbind();
    this.el = el; this.draw();
    this.bound = true;
    this.onKd = (e) => {
      if (e.target?.closest?.('input')) { if (e.key === 'Enter') { e.preventDefault(); this.go(); } return; }
      const k = KEYS[e.code]; if (!k || this.stage !== 'pad') return;
      e.preventDefault(); e.stopPropagation(); if (e.repeat) return;
      if (k === 'A' || k === 'B') this.press(k, true); else { this.keys.add(k); this.fromKeys(); }
    };
    this.onKu = (e) => { const k = KEYS[e.code]; if (!k || this.stage !== 'pad') return; e.preventDefault(); if (k === 'A' || k === 'B') this.press(k, false); else { this.keys.delete(k); this.fromKeys(); } };
    this.onClick = (e) => {
      const b = e.target.closest('[data-fp]'); if (!b) return;
      e.preventDefault();
      const a = b.dataset.fp;
      if (a === 'go') this.go();
      else if (a === 'retry') this.connect();
      else if (a === 'exit') { try { sessionStorage.removeItem('baso_festa_pad'); } catch { /* */ } this.destroy(); this.onExit?.(); }
      else if (a === 'pause') { vibrate(15); this.room?.send('cmd', { c: this.ui?.paused ? 'resume' : 'pause' }); }
      else if (a === 'char') { vibrate(10); this.room?.send('cmd', { c: 'char', d: +b.dataset.d }); }
    };
    this.onDown = (e) => {
      const z = e.target.closest('[data-fz-in]'); if (!z || this.stage !== 'pad') return;
      e.preventDefault();
      const kind = z.dataset.fzIn;
      try { z.setPointerCapture(e.pointerId); } catch { /* */ }
      if (kind === 'A' || kind === 'B') { this.ptr.set(e.pointerId, { kind }); this.press(kind, true); return; }
      const r = z.getBoundingClientRect();
      this.ptr.set(e.pointerId, { kind: 'stick', ox: e.clientX, oy: e.clientY, R: Math.max(36, Math.min(r.width, r.height) * 0.16) });
      const base = this.el.querySelector('.fp-base'); if (base) { base.style.left = `${e.clientX - r.left}px`; base.style.top = `${e.clientY - r.top}px`; base.classList.add('on'); }
      this.stickMove(e);
    };
    this.onMove = (e) => { if (this.ptr.get(e.pointerId)?.kind === 'stick') { e.preventDefault(); this.stickMove(e); } };
    this.onUp = (e) => {
      const p = this.ptr.get(e.pointerId); if (!p) return; this.ptr.delete(e.pointerId);
      if (p.kind === 'stick') { this.st.x = this.st.y = 0; this.el.querySelector('.fp-base')?.classList.remove('on'); this.knob(); this.send(true); }
      else if (![...this.ptr.values()].some((q) => q.kind === p.kind)) this.press(p.kind, false);
    };
    window.addEventListener('keydown', this.onKd, true); window.addEventListener('keyup', this.onKu, true);
    el.addEventListener('click', this.onClick);
    el.addEventListener('pointerdown', this.onDown); el.addEventListener('pointermove', this.onMove);
    el.addEventListener('pointerup', this.onUp); el.addEventListener('pointercancel', this.onUp);
    this.onBlur = () => this.release(); window.addEventListener('blur', this.onBlur);
    this.onVis = () => { if (document.hidden) this.release(); else this.wake(); }; document.addEventListener('visibilitychange', this.onVis);
  }
  go() {
    const v = this.el?.querySelector('#fp-name')?.value?.trim();
    this.name = (v || this.name || 'Telefono').slice(0, 16); netName(this.name);
    // on a real phone: full screen and no screen lock while playing (both best effort)
    try { if (matchMedia('(pointer: coarse)').matches) document.documentElement.requestFullscreen?.()?.catch?.(() => {}); } catch { /* */ }
    this.wake();
    try { sessionStorage.setItem('baso_festa_pad', this.code); } catch { /* */ }
    this.connect(); this.draw();
  }
  wake() { try { if (navigator.wakeLock && !this.lock) navigator.wakeLock.request('screen').then((l) => { this.lock = l; l.addEventListener?.('release', () => { this.lock = null; }); }, () => {}); } catch { /* */ } }
  fromKeys() { const K = this.keys; this.st.x = (K.has('r') ? 1 : 0) - (K.has('l') ? 1 : 0); this.st.y = (K.has('d') ? 1 : 0) - (K.has('u') ? 1 : 0); this.knob(); this.send(true); }
  stickMove(e) {
    const p = this.ptr.get(e.pointerId); if (!p) return;
    let dx = (e.clientX - p.ox) / p.R, dy = (e.clientY - p.oy) / p.R; const m = Math.hypot(dx, dy);
    if (m > 1) { dx /= m; dy /= m; }
    if (m < 0.12) dx = dy = 0;
    this.st.x = +dx.toFixed(3); this.st.y = +dy.toFixed(3); this.knob(); this.send();
  }
  knob() { const k = this.el?.querySelector('.fp-base i'); if (k) k.style.transform = `translate(${this.st.x * 34}px, ${this.st.y * 34}px)`; }
  press(kind, on) {
    const f = kind === 'A' ? 'a' : 'b';
    if (on) { if (!this.st[f]) { this.st.n++; vibrate(12); } this.st[f] = true; } else this.st[f] = false;
    this.el?.querySelector(`[data-fz-in="${kind}"]`)?.classList.toggle('on', on);
    this.send(true);
  }
  release() { this.ptr.clear(); this.keys.clear(); Object.assign(this.st, { x: 0, y: 0, a: false, b: false }); this.knob(); this.el?.querySelectorAll('.fp-btn.on').forEach((b) => b.classList.remove('on')); this.send(true); }
  send(force = false) {
    if (!this.room || this.k < 0) return;
    const t = performance.now();
    const busy = this.st.x || this.st.y || this.st.a || this.st.b;
    if (busy || force) this.active = t;
    if (!force && t - this.lastSend < 30) return;
    this.lastSend = t;
    this.room.sendFast('in', { ...this.st, s: ++this.seq });
  }
  // ~30 Hz while touched (and a moment after), 5 Hz when idle
  tick() { const t = performance.now(); if (t - this.active < 500 ? t - this.lastSend >= 32 : t - this.lastSend >= 200) this.send(); }

  drawStatus() {
    const el = this.el?.querySelector('.fp-dot'); const s = this.room?.status?.state;
    if (el) { el.className = `fp-dot ${s === 'live' ? 'ok' : s === 'error' ? 'bad' : 'wait'}`; el.title = s === 'live' ? 'Collegato' : 'Collegamento…'; }
    const w = this.el?.querySelector('.fp-warn'); if (w) w.hidden = !s || s === 'live';
    if (this.stage !== 'pad' && this.stage !== 'closed') this.draw();
  }
  drawInfo() {
    const u = this.ui || {}, el = this.el; if (!el) return;
    const set = (sel, v) => { const x = el.querySelector(sel); if (x && x._v !== v) { x._v = v; x.textContent = v; } };
    set('.fp-info h2', u.title || ''); set('.fp-hint', u.hint || ''); set('.fp-score', u.score || ''); set('.fp-sub', u.sub || '');
    const a = el.querySelector('[data-fz-in="A"] span'); if (a) a.textContent = u.a || 'A';
    const b = el.querySelector('[data-fz-in="B"] span'); if (b) b.textContent = u.b || 'B';
    el.querySelector('.fp')?.classList.toggle('turn', !!u.turn);
    el.querySelector('.fp')?.classList.toggle('mash', !!u.mash);
    const pb = el.querySelector('[data-fp="pause"]'); if (pb) pb.textContent = u.paused ? 'Riprendi' : 'Pausa';
  }
  draw() {
    const el = this.el; if (!el) return;
    if (this.stage === 'name') {
      el.innerHTML = `<div class="fp fp-center"><div class="fp-card"><div class="fp-k">Festa Baso · telefono controller</div><h2>Entra nella festa</h2><p>Stanza <b>${esc(this.code)}</b>. Il tuo telefono diventa un controller: levetta e tasti A / B.</p>
        <label class="fp-namebox"><span>Il tuo nome</span><input id="fp-name" maxlength="16" value="${esc(this.name)}" placeholder="Nome" autocomplete="off"></label>
        <div class="fp-row"><button class="btn primary big" data-fp="go">Entra</button><button class="btn" data-fp="exit">Annulla</button></div></div></div>`;
      return;
    }
    if (this.stage === 'closed') {
      const WHY = { 'host-left': 'La TV ha chiuso la festa.', lost: 'Collegamento con la TV perso.', notfound: 'Nessuna festa risponde a questo codice. Controlla che la stanza sia aperta sulla TV e di essere sulla stessa rete Wi-Fi.', full: 'Ci sono già 4 telefoni collegati.', closed: 'Sei uscito dalla festa.' };
      el.innerHTML = `<div class="fp fp-center"><div class="fp-card"><div class="fp-k">Festa Baso</div><h2>Scollegato</h2><p>${esc(WHY[this.why] || 'Collegamento chiuso.')}</p><div class="fp-row"><button class="btn primary big" data-fp="retry">Ricollegati</button><button class="btn" data-fp="exit">Esci</button></div></div></div>`;
      return;
    }
    if (this.stage === 'join' || !this.ui) {
      const s = this.room?.status || {};
      el.innerHTML = `<div class="fp fp-center"><div class="fp-card"><div class="fp-k">Festa Baso · stanza ${esc(this.code)}</div><h2>${s.state === 'live' ? 'Collegato…' : 'Mi collego alla TV…'}</h2><p>${esc(s.error || 'Tieni aperta la festa sulla TV.')}</p><div class="fp-row"><button class="btn" data-fp="exit">Annulla</button></div></div></div>`;
      return;
    }
    const u = this.ui;
    el.innerHTML = `<div class="fp ${u.turn ? 'turn' : ''} ${u.mash ? 'mash' : ''} ph-${esc(u.ph)}" style="--c:${esc(u.color || '#ff4d6d')}">
      <header class="fp-top"><b class="fp-tag">${esc(u.tag || '')}</b><span class="fp-name">${esc(u.name || this.name)}</span><i class="fp-dot ok"></i><span class="fp-warn" hidden>riconnessione…</span>
        ${['lobby', 'spect', 'end'].includes(u.ph) ? '' : `<button class="fp-small" data-fp="pause">${u.paused ? 'Riprendi' : 'Pausa'}</button>`}<button class="fp-small" data-fp="exit" aria-label="Esci">Esci</button></header>
      <section class="fp-info"><h2>${esc(u.title || '')}</h2><p class="fp-hint">${esc(u.hint || '')}</p><p class="fp-sub">${esc(u.sub || '')}</p><b class="fp-score">${esc(u.score || '')}</b>
        ${u.chars ? `<div class="fp-chars"><button class="btn" data-fp="char" data-d="-1" aria-label="Personaggio precedente">‹</button><span style="color:${esc(u.charColor || '#fff')}">${esc(u.char || '')}</span><button class="btn" data-fp="char" data-d="1" aria-label="Personaggio successivo">›</button></div>` : ''}</section>
      <section class="fp-ctl">
        <div class="fp-stick ${u.stick ? '' : 'dim'}" data-fz-in="stick"><div class="fp-base"><i></i></div><small>${u.stick ? 'levetta: trascina' : ''}</small></div>
        <div class="fp-btns"><button class="fp-btn b" data-fz-in="B"><span>${esc(u.b || 'B')}</span></button><button class="fp-btn a" data-fz-in="A"><span>${esc(u.a || 'A')}</span></button></div>
      </section></div>`;
    this.knob(); this.drawStatus();
  }
  destroy() {
    clearInterval(this.timer); this.timer = 0;
    try { this.lock?.release?.(); } catch { /* */ }
    this.room?.close(); this.room = null;
    if (this.bound) this.unbind();
  }
  unbind() {
    window.removeEventListener('keydown', this.onKd, true); window.removeEventListener('keyup', this.onKu, true);
    window.removeEventListener('blur', this.onBlur); document.removeEventListener('visibilitychange', this.onVis);
    this.el?.removeEventListener('click', this.onClick); this.el?.removeEventListener('pointerdown', this.onDown);
    this.el?.removeEventListener('pointermove', this.onMove); this.el?.removeEventListener('pointerup', this.onUp); this.el?.removeEventListener('pointercancel', this.onUp);
    this.bound = false;
  }
}
