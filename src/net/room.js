// Baso Hub · net rooms: seats, names, ready, start, messages, reconnect. Built on src/net/transport.js.
//
// ── API ────────────────────────────────────────────────────────────────────────────────────────────────
//   import { Room } from '../net/room.js';
//   const room = Room.host({ game: 'tavolo', max: 2, name: 'Baso', meta: { sub: 'four' }, online: true });
//   const room = Room.join('ABC123', { game: 'tavolo', name: 'Ospite', local: false });
//     game    hub game id: picks the BroadcastChannel 'baso-net-<game>' and the peer prefix 'basohub-<game>-'
//     max     seats including the host (seat 0 is always the host)
//     meta    any JSON the guests get on join (room.meta): sub-game, options shown in the lobby…
//     online  host only: also register on the broker for other devices (BroadcastChannel is always on)
//     local   guest only: join a room on this same browser (another window/tab) through BroadcastChannel
//     fast    open the extra unreliable data channel (real-time games: sendFast)
//     cid     override the stable clientId (tests); code    host only: reuse a code; transport: { createHost, createViewer } to inject a fake (tests)
//
//   room.code, room.isHost, room.mySeat (-1 until seated), room.seats, room.meta, room.started, room.cfg,
//   room.status ({ state, error } — host: broker state; guest: 'connecting'|'live'|'lost'|'error'|'closed'),
//   room.closed
//   room.on(event, fn) -> off()   events:
//     'seats'   (seats)             seat list changed: [{ seat, name, ready, connected, host }]
//     'start'   (cfg)               the host started (or restarted) the game with cfg
//     'msg'     (k, d, fromSeat)    an app message (host gets guests' messages; guests get the host's)
//     'status'  (status)            connection status changed
//     'welcome' (seat)              guest: seated (first join and every reconnect)
//     'left'    (seat, { quit })    host: a seat's player dropped (quit: true when they left on purpose)
//     'back'    (seat)              host: a dropped player came back (same clientId) — resend your state
//     'closed'  (reason)            room is over: 'host-left' | 'lost' | 'full' | 'started' | 'closed'
//   room.setName(name), room.setReady(bool)
//   room.start(cfg)                 host: starts the game for everyone (cfg is JSON); call again to restart
//   room.send(k, d)                 guest → host, host → every guest
//   room.sendTo(seat, k, d)         host → one seat (seat 0 = the host itself, delivered locally, async)
//   room.sendFast(k, d)             like send, over the unreliable channel when there is one (snapshots, inputs)
//   room.sendFastTo(seat, k, d)
//   room.ping() -> Promise<ms>      guest: round trip to the host; host: room.rtt[seat] refreshed every 2 s
//   room.close()                    host: closes the room for everyone; guest: leaves (frees the seat)
//
// Identity: a guest has a stable clientId in sessionStorage (one per tab, survives reloads); joining again
// with the same clientId gets the same seat back (also after the game started). The host keeps a dropped
// seat reserved once the game started; before the start the seat is freed.
// Host leaves (room.close, tab closed, or 30 s without contact) -> guests get 'closed'.
//
// Wire: transport messages { t: 'm', k, d } for app traffic and { t: 'm', k: '$…' } for the room itself
// ($welcome, $seats, $start, $ready, $name, $leave, $closed, $ping, $pong). Keys starting with '$' are
// reserved. See src/net/turns.js for turn-based games and src/net/realtime.js for real-time ones.
import { createTransportHost, createTransportViewer, newCode, normCode, rid } from './transport.js';
import { getProfile } from '../platform/profile.js';

export const HOST_TIMEOUT = 30000;
const CID_KEY = 'baso_net_cid';
export function clientId() {
  try { let c = sessionStorage.getItem(CID_KEY); if (!c) { c = rid(12); sessionStorage.setItem(CID_KEY, c); } return c; } catch { return (clientId.mem ||= rid(12)); }
}
// the Baso Hub profile name is the default player name until one is typed in a lobby
const profileName = () => { try { const p = getProfile(); return p.named ? p.name : ''; } catch { return ''; } };
export function netName(v) {
  try { if (v != null) { localStorage.setItem('baso_net_name', String(v).slice(0, 24)); return v; } return localStorage.getItem('baso_net_name') || profileName(); } catch { return v || ''; }
}
export const netConf = (game) => ({ channel: `baso-net-${game}`, prefix: `basohub-${game}-`, brokerParam: 'netbroker', brokerKey: 'baso_net_broker' });

class Emitter {
  constructor() { this.ls = {}; }
  on(ev, fn) { (this.ls[ev] ||= new Set()).add(fn); return () => this.ls[ev]?.delete(fn); }
  emit(ev, ...a) { for (const f of [...(this.ls[ev] || [])]) { try { f(...a); } catch (e) { console.error('[net]', ev, e); } } }
}
const seatPub = (s) => ({ seat: s.seat, name: s.name, ready: !!s.ready, connected: !!s.connected, host: s.seat === 0 });

// ================= HOST =================
class HostRoom extends Emitter {
  constructor(o) {
    super();
    this.o = o; this.isHost = true; this.mySeat = 0; this.game = o.game; this.max = Math.max(2, o.max || 2);
    this.meta = o.meta || {}; this.started = false; this.cfg = null; this.closed = false; this.rtt = {};
    this.code = o.code ? normCode(o.code) : newCode();
    this.st = [{ seat: 0, name: o.name || netName() || 'Host', cid: clientId(), ready: true, connected: true, vid: null }];
    this.status = { state: o.online ? 'connecting' : 'off', error: null };
    const T = o.transport?.createHost || createTransportHost;
    this.t = T({
      ...netConf(o.game), code: this.code, fast: !!o.fast, ttl: o.ttl || 9000,
      getHello: (v) => this._join(v),
      onMessage: (msg, v) => this._msg(msg, v),
      onViewers: (list) => this._viewers(list),
      onRemote: (r) => { this.status = { state: r.state, error: r.error }; this.emit('status', this.status); },
    });
    if (o.online) this.t.startRemote(this.code);
    this.pingT = setInterval(() => { if (this.closed) return; for (const s of this.st) if (s.vid && s.connected) this.t.send(s.vid, { t: 'm', k: '$ping', d: { at: now() } }); }, 2000);
    this.unload = () => this.close();
    try { window.addEventListener('pagehide', this.unload); } catch { /* node */ }
  }
  get seats() { return this.st.map(seatPub); }
  _bySeat(seat) { return this.st.find((s) => s.seat === seat); }
  _byVid(vid) { return this.st.find((s) => s.vid === vid); }
  _seatsChanged() { const seats = this.seats; this._bcast({ t: 'm', k: '$seats', d: { seats } }); this.emit('seats', seats); }
  _bcast(msg) { for (const s of this.st) if (s.seat && s.vid && s.connected) this.t.send(s.vid, msg); }
  _welcome(s) { return { t: 'm', k: '$welcome', d: { seat: s.seat, code: this.code, meta: this.meta, seats: this.seats, started: this.started, cfg: this.cfg, max: this.max } }; }
  // a viewer said hello (first time or after a reconnect): give it a seat, or its seat back
  _join(v) {
    if (this.closed || !v.cid) return [];
    let s = this.st.find((x) => x.seat && x.cid === v.cid);
    if (s) {
      const was = s.connected;
      s.vid = v.id; s.connected = true; if (v.nm) s.name = String(v.nm).slice(0, 24);
      if (!was) queueMicrotask(() => { this._seatsChanged(); if (this.started) this.emit('back', s.seat); });
      return [this._welcome(s)];
    }
    if (this.started) { setTimeout(() => this.t.kick?.(v.id), 400); return [{ t: 'm', k: '$closed', d: { reason: 'started' } }]; }
    let seat = 1; while (this._bySeat(seat)) seat++;
    if (seat >= this.max) { setTimeout(() => this.t.kick?.(v.id), 400); return [{ t: 'm', k: '$closed', d: { reason: 'full' } }]; }
    s = { seat, name: String(v.nm || `Giocatore ${seat + 1}`).slice(0, 24), cid: v.cid, ready: true, connected: true, vid: v.id };
    this.st.push(s); this.st.sort((a, b) => a.seat - b.seat);
    queueMicrotask(() => this._seatsChanged());
    return [this._welcome(s)];
  }
  _viewers(list) {
    const ids = new Set(list.map((v) => v.id));
    let ch = false;
    for (const s of [...this.st]) {
      if (!s.seat || !s.vid || ids.has(s.vid) || !s.connected) continue;
      ch = true; this._drop(s, false);
    }
    if (ch) this._seatsChanged();
  }
  _drop(s, quit) {
    s.connected = false; s.vid = null;
    if (!this.started) this.st = this.st.filter((x) => x !== s);
    this.emit('left', s.seat, { quit });
  }
  _msg(msg, v) {
    if (msg.t !== 'm' || typeof msg.k !== 'string') return;
    const s = this._byVid(v.id); if (!s) return;
    const { k, d } = msg;
    if (k[0] === '$') {
      if (k === '$ready') { s.ready = !!d?.ready; this._seatsChanged(); }
      else if (k === '$name') { s.name = String(d?.name || s.name).slice(0, 24); this._seatsChanged(); }
      else if (k === '$leave') { this._drop(s, true); this.t.kick?.(v.id); this._seatsChanged(); }
      else if (k === '$ping') this.t.send(v.id, { t: 'm', k: '$pong', d });
      else if (k === '$pong') { if (d?.at) this.rtt[s.seat] = now() - d.at; }
      return;
    }
    this.emit('msg', k, d, s.seat);
  }
  setName(n) { const s = this.st[0]; s.name = String(n || s.name).slice(0, 24); netName(s.name); this._seatsChanged(); }
  setReady() { /* the host is always ready */ }
  canStart(min = 2) { const on = this.st.filter((s) => s.connected); return on.length >= min && on.every((s) => s.ready); }
  start(cfg = {}) {
    if (this.closed) return;
    this.started = true; this.cfg = cfg;
    // seats of players gone before the (re)start are freed
    this.st = this.st.filter((s) => s.connected || !s.seat);
    this._bcast({ t: 'm', k: '$start', d: { cfg, seats: this.seats } });
    this.emit('seats', this.seats);
    this.emit('start', cfg);
  }
  send(k, d) { this._bcast({ t: 'm', k, d }); }
  sendTo(seat, k, d) {
    if (seat === 0) { queueMicrotask(() => { if (!this.closed) this.emit('msg', k, d, 0); }); return; }
    const s = this._bySeat(seat); if (s?.vid && s.connected) this.t.send(s.vid, { t: 'm', k, d });
  }
  sendFast(k, d) { for (const s of this.st) if (s.seat && s.vid && s.connected) this.t.sendFast(s.vid, { t: 'm', k, d }); }
  sendFastTo(seat, k, d) { const s = this._bySeat(seat); if (s?.vid && s.connected) this.t.sendFast(s.vid, { t: 'm', k, d }); }
  ping() { return Promise.resolve(0); }
  retry() { this.t.stopRemote?.(); if (this.o.online) this.t.startRemote(this.code); }
  goOnline() { if (this.o.online) return; this.o.online = true; this.t.startRemote(this.code); }
  close() {
    if (this.closed) return;
    this._bcast({ t: 'm', k: '$closed', d: { reason: 'host-left' } });
    this.closed = true; clearInterval(this.pingT);
    try { window.removeEventListener('pagehide', this.unload); } catch { /* */ }
    // let the goodbye leave before the channels close
    const t = this.t; setTimeout(() => t.close(), 120);
    this.status = { state: 'closed', error: null };
    this.emit('closed', 'closed');
    this.ls = {};
  }
}

// ================= GUEST =================
class GuestRoom extends Emitter {
  constructor(code, o) {
    super();
    this.o = o; this.isHost = false; this.mySeat = -1; this.game = o.game; this.code = normCode(code);
    this.meta = null; this.started = false; this.cfg = null; this.closed = false; this.st = []; this.max = 0; this.everLive = false;
    this.name = o.name || netName() || 'Ospite'; this.cid = o.cid || clientId();
    this.status = { state: 'connecting', error: null, via: o.local ? 'local' : 'webrtc' };
    this.pings = new Map(); this.pn = 0; this.lastSeen = now();
    const V = o.transport?.createViewer || createTransportViewer;
    this.t = V(this.code, {
      ...netConf(o.game), local: !!o.local, fast: !!o.fast, name: this.name,
      hello: () => ({ cid: this.cid, nm: this.name }),
      onMessage: (m) => this._msg(m),
      onStatus: (s) => this._status(s),
    });
    this.watch = setInterval(() => {
      if (this.closed) return;
      if (this.status.state === 'live') this.lastSeen = now();
      else if (now() - this.lastSeen > (o.hostTimeout || HOST_TIMEOUT)) this._end(this.everLive ? 'lost' : 'notfound');
    }, 1000);
  }
  get seats() { return this.st; }
  _status(s) {
    if (this.closed) return;
    // 'live' only once seated: the transport is live as soon as anything arrives
    const state = s.state === 'live' ? (this.mySeat >= 0 ? 'live' : 'connecting') : s.state === 'searching' ? (this.everLive ? 'lost' : 'connecting') : s.state;
    if (s.state !== 'live' && this.mySeat >= 0) this.mySeatLost = true;
    this.status = { state, error: s.error || (state === 'lost' ? 'Collegamento perso: riconnessione…' : null), via: s.via };
    this.emit('status', this.status);
  }
  _msg(m) {
    if (this.closed || !m || m.t !== 'm') return;
    this.lastSeen = now();
    const { k, d } = m;
    if (k === '$welcome') {
      this.mySeat = d.seat; this.meta = d.meta; this.st = d.seats; this.max = d.max; this.everLive = true;
      const restarted = !this.started && d.started;
      this.started = d.started; this.cfg = d.cfg;
      this.status = { ...this.status, state: 'live', error: null }; this.emit('status', this.status);
      this.emit('welcome', this.mySeat); this.emit('seats', this.st);
      if (restarted) this.emit('start', this.cfg);
      return;
    }
    if (k === '$seats') { this.st = d.seats; this.emit('seats', this.st); return; }
    if (k === '$start') { this.started = true; this.cfg = d.cfg; if (d.seats) this.st = d.seats; this.emit('seats', this.st); this.emit('start', d.cfg); return; }
    if (k === '$closed') { this._end(d?.reason || 'host-left'); return; }
    if (k === '$ping') { this.t.sendRaw({ t: 'm', k: '$pong', d }); return; }
    if (k === '$pong') { const r = this.pings.get(d?.n); if (r) { this.pings.delete(d.n); r(now() - d.at); } return; }
    if (k[0] === '$') return;
    this.emit('msg', k, d, 0);
  }
  _end(reason) {
    if (this.closed) return;
    this.closed = true; clearInterval(this.watch);
    try { this.t.close(); } catch { /* */ }
    this.status = { state: 'closed', error: null }; this.emit('status', this.status);
    this.emit('closed', reason);
    this.ls = {};
  }
  setName(n) { this.name = String(n || this.name).slice(0, 24); netName(this.name); this.t.sendRaw({ t: 'm', k: '$name', d: { name: this.name } }); }
  setReady(r) { this.t.sendRaw({ t: 'm', k: '$ready', d: { ready: !!r } }); }
  start() { /* only the host starts */ }
  send(k, d) { this.t.sendRaw({ t: 'm', k, d }); }
  sendTo(seat, k, d) { if (seat === 0) this.send(k, d); }
  sendFast(k, d) { this.t.sendFast({ t: 'm', k, d }); }
  sendFastTo(seat, k, d) { if (seat === 0) this.sendFast(k, d); }
  ping() { const n = ++this.pn; return new Promise((res) => { this.pings.set(n, res); this.t.sendRaw({ t: 'm', k: '$ping', d: { n, at: now() } }); setTimeout(() => { if (this.pings.delete(n)) res(-1); }, 5000); }); }
  retry() { this.t.retry?.(); }
  close() {
    if (this.closed) return;
    try { this.t.sendRaw({ t: 'm', k: '$leave' }); } catch { /* */ }
    const t = this.t; this.t = { close() {}, sendRaw() {}, sendFast() {} };
    setTimeout(() => t.close(), 120);
    this._end('closed');
  }
}
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export const Room = {
  host(o = {}) { return new HostRoom(o); },
  join(code, o = {}) { return new GuestRoom(code, o); },
};
// share link: <this page>?join=CODE&g=<game>  (web) or the public site (desktop app)
export function shareUrl(code, game, { local = false } = {}) {
  const web = typeof location !== 'undefined' && /^https?:$/.test(location.protocol);
  const u = new URL(web ? `${location.origin}${location.pathname}` : 'https://basoxxx.github.io/game/play/');
  u.searchParams.set('join', code); u.searchParams.set('g', game);
  if (local) u.searchParams.set('local', '1');
  let b = null; try { b = new URLSearchParams(location.search).get('netbroker') || localStorage.getItem('baso_net_broker'); } catch { /* */ }
  if (b) u.searchParams.set('netbroker', b);
  return u.href;
}
