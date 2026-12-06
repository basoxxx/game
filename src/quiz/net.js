// Quiz e Parole — phones as answer pads. The TV / computer hosts a room (src/net/room.js, game 'quiz', up to 8
// phones); every phone opens ?join=CODE&g=quiz and gets a pad page: four big answer buttons in the right colours,
// its name, its score, the verdict (right / wrong, vibration). The phone never runs the game: the host owns the
// timer, the question and the scores, and decides who was first by the time it RECEIVED each answer.
//
//   HOST (TV)    const net = QuizNet.ensure(); net.on('pads' | 'join' | 'back' | 'left' | 'ans', fn); net.close()
//     net.pads[k]    phone slot k (0-7): { k, pid, name, seat, connected }
//     net.ui(k, o)   the pad screen of slot k (sent when it changes); net.vib(k, pattern)
//   PHONE        new QuizPad(code, { local, name, onExit }).mount(el) … .destroy()
//
//   Wire (room app messages; the room keeps names / reconnects, the slot is kept by the phone's pid):
//     phone → host  'hi' { pid, name }       on every (re)connect: the host answers 'slot' { k } and the pad screen
//                   'ans' { s, i }           answer i (0-3) to question number s (the host ignores stale ones)
//     host → phone  'slot' { k } · 'ui' { ph, … } (see padUi in views/telefoni.js) · 'vib' { p } · 'full'
import { Room, shareUrl, netName } from '../net/room.js';
import { MAX_PADS, OPT_COLORS, OPT_SHAPES, PLAYER_COLORS } from './netgame.js';

const now = () => performance.now();
class Emitter {
  constructor() { this.ls = {}; }
  on(ev, fn) { (this.ls[ev] ||= new Set()).add(fn); return () => this.ls[ev]?.delete(fn); }
  emit(ev, ...a) { for (const f of [...(this.ls[ev] || [])]) { try { f(...a); } catch (e) { console.error('[quiz-net]', ev, e); } } }
}

// ───────────────────────────── host
export class QuizNet extends Emitter {
  static current = null;
  static ensure(o = {}) { return QuizNet.current && !QuizNet.current.closed ? QuizNet.current : (QuizNet.current = new QuizNet(o)); }
  static close() { QuizNet.current?.close(); QuizNet.current = null; }
  constructor(o = {}) {
    super();
    this.pads = []; this.closed = false; this.cache = []; this.locked = false; this.session = null;
    this.room = Room.host({ game: 'quiz', max: MAX_PADS + 1, name: 'TV', online: o.online !== false, transport: o.transport });
    this.code = this.room.code; this.url = shareUrl(this.code, 'quiz');
    this.offs = [
      this.room.on('msg', (k, d, seat) => this._msg(k, d, seat, now())),
      this.room.on('left', (seat) => { const p = this.pads.find((x) => x?.seat === seat && x.connected); if (p) this._lost(p); }),
      this.room.on('status', () => this.emit('pads', this.pads)),
    ];
    // resend the pad screens now and then: a lost packet must not leave a phone on an old screen
    this.watch = setInterval(() => { const t = now(); for (const p of this.pads) if (p?.connected && t - (p.sentAt || 0) > 4000 && this.cache[p.k] && this.cache[p.k].o.ph !== 'ask') this._send(p.k); }, 1000);
  }
  get status() { return this.room.status; }
  connected() { return this.pads.filter((p) => p?.connected).length; }
  isUp(k) { return !!this.pads[k]?.connected; }
  nameOf(k) { return this.pads[k]?.name || ''; }
  _msg(key, d, seat, t) {
    if (key === 'hi') {
      const pid = String(d?.pid || '').slice(0, 40), name = String(d?.name || 'Telefono').replace(/\s+/g, ' ').trim().slice(0, 16) || 'Telefono';
      if (!pid) return;
      let p = this.pads.find((x) => x?.pid === pid), fresh = false;
      if (!p) {
        let k = -1;
        for (let i = 0; i < MAX_PADS && k < 0; i++) if (!this.pads[i]) k = i;
        // all slots taken: before the game starts a new phone takes the place of one that left; during the game the seats are kept
        if (k < 0 && !this.locked) { const off = this.pads.filter((x) => x && !x.connected).sort((a, b) => a.lostAt - b.lostAt)[0]; k = off ? off.k : -1; if (off) this.emit('replaced', k); }
        if (k < 0) { this.room.sendTo(seat, 'full', {}); return; }
        p = this.pads[k] = { k, pid, name, seat, connected: true, lostAt: 0 };
        fresh = true;
      }
      const back = !p.connected;
      Object.assign(p, { seat, name, connected: true });
      this.room.sendTo(seat, 'slot', { k: p.k });
      this.cache[p.k] = null; // send the screen again
      if (fresh) this.emit('join', p.k); else if (back) this.emit('back', p.k);
      this.emit('pads', this.pads);
      this.sync(p.k);
      return;
    }
    const p = this.pads.find((x) => x?.seat === seat && x.connected); if (!p) return;
    if (key === 'ans') this.emit('ans', p.k, d, t);
  }
  _lost(p) { p.connected = false; p.lostAt = now(); this.emit('pads', this.pads); this.emit('left', p.k); }
  _send(k) { const p = this.pads[k]; if (!p?.connected || !this.cache[k]) return; p.sentAt = now(); this.room.sendTo(p.seat, 'ui', this.cache[k].o); }
  // the pad screen of slot k: sent only when it changes
  ui(k, o) { const key = JSON.stringify(o, (n, v) => (n === 'left' ? undefined : v)); if (this.cache[k]?.key === key) return; this.cache[k] = { key, o }; this._send(k); }
  vib(k, p) { const x = this.pads[k]; if (x?.connected) this.room.sendTo(x.seat, 'vib', { p }); }
  // refresh phone screens: from the running game when there is one, the waiting room otherwise
  sync(only) {
    for (const p of this.pads) {
      if (!p || (only != null && p.k !== only)) continue;
      this.ui(p.k, this.session?.padUi?.(p.k) || { ph: 'lobby', k: p.k, tag: `P${p.k + 1}`, name: p.name, color: PLAYER_COLORS[p.k], score: 0, title: 'Sei collegato!', hint: 'Aspetta che la partita cominci sulla TV.' });
    }
  }
  close() {
    if (this.closed) return;
    this.closed = true; clearInterval(this.watch);
    for (const f of this.offs) f();
    this.room.close(); this.emit('closed'); this.ls = {};
    if (QuizNet.current === this) QuizNet.current = null;
  }
}

// ───────────────────────────── phone: the answer pad page
// (the browser refuses, and complains, before the first tap on the page)
const vibrate = (p) => { try { if (navigator.userActivation?.hasBeenActive !== false) navigator.vibrate?.(p); } catch { /* */ } };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ord = (n) => `${n}°`;
const SESSION_KEY = 'baso_quiz_pad';

export class QuizPad {
  constructor(code, { local = false, name = '', onExit } = {}) {
    this.code = code; this.local = local; this.name = name || netName() || ''; this.onExit = onExit;
    this.k = -1; this.ui = null; this.recvAt = 0; this.mine = -1; this.sent = new Set();
    // this tab already joined this room (a reload, the link again): straight back in; otherwise ask the name
    let again = false; try { again = sessionStorage.getItem(SESSION_KEY) === code; } catch { /* */ }
    this.stage = again && this.name ? 'join' : 'name'; this.why = null;
    if (this.stage === 'join') this.connect();
  }
  connect() {
    this.room?.close();
    this.stage = 'join'; this.why = null; this.k = -1; this.ui = null;
    const room = this.room = Room.join(this.code, { game: 'quiz', name: this.name, local: this.local });
    room.on('welcome', () => { room.send('hi', { pid: room.cid, name: this.name }); this.draw(); });
    room.on('status', () => this.drawStatus());
    room.on('closed', (why) => { if (this.room !== room) return; this.room = null; this.why = why; this.stage = 'closed'; this.draw(); });
    room.on('msg', (k, d) => {
      if (k === 'slot') { this.k = d.k; this.stage = 'pad'; vibrate(40); this.draw(); }
      else if (k === 'ui') this.onUi(d);
      else if (k === 'vib') vibrate(d?.p || 40);
      else if (k === 'full') { this.why = 'full'; this.stage = 'closed'; this.room?.close(); this.room = null; this.draw(); }
    });
    this.timer ||= setInterval(() => this.tick(), 100);
  }
  onUi(d) {
    const prev = this.ui; this.ui = d; this.recvAt = performance.now();
    const newQ = d.ph === 'ask' && (!prev || prev.ph !== 'ask' || prev.q?.seq !== d.q?.seq);
    if (newQ) { this.mine = -1; }
    if (d.ph === 'ask' && d.q) { if (d.q.mine >= 0) this.mine = d.q.mine; }
    this.draw();
  }
  mount(el) {
    if (this.bound) this.unbind();
    this.el = el; this.draw(); this.bound = true;
    this.onClick = (e) => {
      const b = e.target.closest('[data-qp]'); if (!b) return;
      e.preventDefault();
      const a = b.dataset.qp;
      if (a === 'go') this.go();
      else if (a === 'retry') this.connect();
      else if (a === 'exit') { try { sessionStorage.removeItem(SESSION_KEY); } catch { /* */ } this.destroy(); this.onExit?.(); }
    };
    // answers react on the finger touching the screen, not on the lift: every millisecond counts
    this.onDown = (e) => {
      const b = e.target.closest('[data-qa]'); if (!b) return;
      e.preventDefault(); this.answer(+b.dataset.qa);
    };
    this.onKd = (e) => {
      if (e.target?.closest?.('input')) { if (e.key === 'Enter') { e.preventDefault(); this.go(); } return; }
      const n = { Digit1: 0, Digit2: 1, Digit3: 2, Digit4: 3, KeyA: 0, KeyB: 1, KeyC: 2, KeyD: 3 }[e.code];
      if (n != null && this.stage === 'pad') { e.preventDefault(); this.answer(n); }
    };
    el.addEventListener('click', this.onClick); el.addEventListener('pointerdown', this.onDown);
    window.addEventListener('keydown', this.onKd, true);
    this.onVis = () => { if (!document.hidden) this.wake(); }; document.addEventListener('visibilitychange', this.onVis);
  }
  go() {
    const v = this.el?.querySelector('#qp-name')?.value?.trim();
    this.name = (v || this.name || 'Telefono').slice(0, 16); netName(this.name);
    // on a real phone: full screen and no screen lock while playing (both best effort)
    try { if (matchMedia('(pointer: coarse)').matches) document.documentElement.requestFullscreen?.()?.catch?.(() => {}); } catch { /* */ }
    this.wake();
    try { sessionStorage.setItem(SESSION_KEY, this.code); } catch { /* */ }
    this.connect(); this.draw();
  }
  wake() { try { if (navigator.wakeLock && !this.lock) navigator.wakeLock.request('screen').then((l) => { this.lock = l; l.addEventListener?.('release', () => { this.lock = null; }); }, () => {}); } catch { /* */ } }
  answer(i) {
    const u = this.ui;
    if (this.stage !== 'pad' || !u || u.ph !== 'ask' || !u.q || this.mine >= 0 || !this.room) return;
    if (this.left() <= 0) return;
    this.mine = i; vibrate(18);
    this.room.send('ans', { s: u.q.seq, i });
    this.draw();
  }
  left() { const q = this.ui?.q; return q ? Math.max(0, q.left - (performance.now() - this.recvAt)) : 0; }
  tick() {
    const u = this.ui; if (!u || u.ph !== 'ask' || !this.el) return;
    const l = this.left(), bar = this.el.querySelector('.qp-timer i'), n = this.el.querySelector('.qp-timer b');
    if (bar) bar.style.transform = `scaleX(${Math.max(0, l / (u.q.ms || 1))})`;
    if (n) n.textContent = Math.ceil(l / 1000);
    this.el.querySelector('.qp-timer')?.classList.toggle('low', l < 4000);
  }
  drawStatus() {
    const el = this.el?.querySelector('.qp-dot'); const s = this.room?.status?.state;
    if (el) { el.className = `qp-dot ${s === 'live' ? 'ok' : s === 'error' ? 'bad' : 'wait'}`; el.title = s === 'live' ? 'Collegato' : 'Collegamento…'; }
    const w = this.el?.querySelector('.qp-warn'); if (w) w.hidden = !s || s === 'live';
    if (this.stage !== 'pad' && this.stage !== 'closed') this.draw();
  }
  draw() {
    const el = this.el; if (!el) return;
    if (this.stage === 'name') {
      el.innerHTML = `<div class="qp qp-center"><div class="qp-card"><div class="qp-k">Quiz e Parole · telefono</div><h2>Entra nel quiz</h2><p>Stanza <b>${esc(this.code)}</b>. Il telefono diventa il tuo tastierino: quattro pulsanti colorati per rispondere.</p>
        <label class="qp-namebox"><span>Il tuo nome</span><input id="qp-name" maxlength="16" value="${esc(this.name)}" placeholder="Nome" autocomplete="off"></label>
        <div class="qp-row"><button class="btn primary big" data-qp="go">Entra</button><button class="btn" data-qp="exit">Annulla</button></div></div></div>`;
      return;
    }
    if (this.stage === 'closed') {
      const WHY = { 'host-left': 'La TV ha chiuso la partita.', lost: 'Collegamento con la TV perso.', notfound: 'Nessuna partita risponde a questo codice. Controlla che la stanza sia aperta sulla TV e di essere sulla stessa rete Wi-Fi.', full: 'Ci sono già 8 telefoni collegati, o la partita è cominciata e i posti sono presi.', closed: 'Sei uscito dalla partita.' };
      el.innerHTML = `<div class="qp qp-center"><div class="qp-card"><div class="qp-k">Quiz e Parole</div><h2>Scollegato</h2><p>${esc(WHY[this.why] || 'Collegamento chiuso.')}</p><div class="qp-row"><button class="btn primary big" data-qp="retry">Ricollegati</button><button class="btn" data-qp="exit">Esci</button></div></div></div>`;
      return;
    }
    if (this.stage === 'join' || !this.ui) {
      const s = this.room?.status || {};
      el.innerHTML = `<div class="qp qp-center"><div class="qp-card"><div class="qp-k">Quiz e Parole · stanza ${esc(this.code)}</div><h2>${s.state === 'live' ? 'Collegato…' : 'Mi collego alla TV…'}</h2><p>${esc(s.error || 'Tieni aperta la partita sulla TV.')}</p><div class="qp-row"><button class="btn" data-qp="exit">Annulla</button></div></div></div>`;
      return;
    }
    const u = this.ui, q = u.q, r = u.r;
    let body = '';
    if (u.ph === 'ask' && q) {
      const locked = this.mine >= 0;
      body = `<section class="qp-info"><div class="qp-qn">${esc(q.label || '')} · ${q.n}/${q.total}${q.mult > 1 ? ' · ×2' : ''}</div>
        <div class="qp-timer ${locked ? 'stop' : ''}"><i style="transform:scaleX(${Math.max(0, this.left() / (q.ms || 1))})"></i><b>${Math.ceil(this.left() / 1000)}</b></div>
        <p class="qp-hint">${locked ? 'Risposta inviata! Aspetta gli altri…' : 'Guarda la TV e tocca la risposta giusta'}</p></section>
        <section class="qp-opts ${locked ? 'locked' : ''}">${q.opts.map((t, i) => `<button class="qp-opt ${this.mine === i ? 'mine' : ''} ${locked && this.mine !== i ? 'dim' : ''}" data-qa="${i}" aria-label="Risposta ${'ABCD'[i]}" style="--oc:${OPT_COLORS[i]}"><i class="qp-sh">${OPT_SHAPES[i]}</i><b>${'ABCD'[i]}</b><span>${esc(t)}</span></button>`).join('')}</section>`;
    } else if (u.ph === 'res' && r) {
      const ok = r.ok;
      body = `<section class="qp-info qp-verdict ${r.none ? 'none' : ok ? 'ok' : 'bad'}"><h2>${r.none ? 'Tempo scaduto' : ok ? 'Giusto!' : 'Sbagliato'}</h2>
        ${ok ? `<div class="qp-pts">+${r.pts}</div><p class="qp-hint">${r.first ? 'Sei stato il più veloce! ' : ''}${r.speed ? `Bonus velocità +${r.speed}` : ''}</p>` : `<p class="qp-hint">La risposta giusta era <b style="color:${OPT_COLORS[r.correct]}">${OPT_SHAPES[r.correct]} ${'ABCD'[r.correct]}</b>${r.correctText ? `: ${esc(r.correctText)}` : ''}</p>`}
        <p class="qp-sub">${u.rank ? `Sei ${ord(u.rank)} su ${u.of}` : ''} · ${u.score} punti</p></section>`;
    } else if (u.ph === 'between') {
      body = `<section class="qp-info"><h2>${esc(u.title || 'Classifica')}</h2><p class="qp-hint">${esc(u.hint || '')}</p><div class="qp-big">${u.rank ? ord(u.rank) : ''}</div><p class="qp-sub">${u.score} punti</p></section>`;
    } else if (u.ph === 'end') {
      body = `<section class="qp-info qp-final"><h2>${esc(u.title || 'Fine!')}</h2><div class="qp-big">${u.rank ? ord(u.rank) : ''}</div><p class="qp-hint">${esc(u.hint || '')}</p><p class="qp-sub">${u.score} punti</p></section>`;
    } else {
      body = `<section class="qp-info"><h2>${esc(u.title || '')}</h2><p class="qp-hint">${esc(u.hint || '')}</p>${u.score ? `<p class="qp-sub">${u.score} punti</p>` : ''}</section>`;
    }
    el.innerHTML = `<div class="qp ph-${esc(u.ph)}" style="--c:${esc(u.color || '#ff4d6d')}">
      <header class="qp-top"><b class="qp-tag">${esc(u.tag || '')}</b><span class="qp-name">${esc(u.name || this.name)}</span><span class="qp-sc"><b>${u.score ?? 0}</b> pt</span><i class="qp-dot ok"></i><span class="qp-warn" hidden>riconnessione…</span><button class="qp-small" data-qp="exit" aria-label="Esci">Esci</button></header>
      ${body}</div>`;
    this.drawStatus();
  }
  destroy() {
    clearInterval(this.timer); this.timer = 0;
    try { this.lock?.release?.(); } catch { /* */ }
    this.room?.close(); this.room = null;
    if (this.bound) this.unbind();
  }
  unbind() {
    window.removeEventListener('keydown', this.onKd, true); document.removeEventListener('visibilitychange', this.onVis);
    this.el?.removeEventListener('click', this.onClick); this.el?.removeEventListener('pointerdown', this.onDown);
    this.bound = false;
  }
}
