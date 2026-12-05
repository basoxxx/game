// Baso Hub · net transport: one host, many peers ("viewers"), two backends behind one API.
//   - BroadcastChannel: another window / tab of the same browser (or Electron window), no network at all
//   - WebRTC data channels through peerjs: another device. The broker (public PeerJS server by default) only
//     does the signalling; game data flows peer-to-peer. Override with ?<brokerParam>=http://host:port/ or
//     localStorage[<brokerKey>] for a LAN / local peer server (then ICE stays on the local network).
// Generalised from the Muretto box link (src/pitwall/link.js is now a thin shim over this file).
//
// Wire format: plain JSON objects { t, ... }. The transport itself handles t = 'hello' | 'bye' | 'cmd' | 'ack'
// | 'host' | 'host-bye' | 'chunk'; anything else reaches opts.onMessage(msg, viewer) on the host and
// opts.onMessage(msg) on the viewer. Generic app messages use { t: 'm', k, d } (see src/net/room.js).
//   - hello: viewer → host heartbeat every 2 s ({ need: 1 } asks the host to greet again). Extra keys given
//     in opts.hello (viewer) travel in every hello and are copied onto the host's viewer object (v.coop, v.cid…)
//   - messages longer than CHUNK chars are split transparently on WebRTC ({ t: 'chunk', id, i, n, s })
//   - opts.fast: a second, unordered / unreliable data channel for real-time traffic (sendFast). Falls back
//     to the reliable channel when it is not open (and on BroadcastChannel, which is always reliable).

const ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const rid = (n = 8) => Array.from({ length: n }, () => ALPHA[Math.floor(Math.random() * ALPHA.length)]).join('');
export const newCode = () => rid(6);
export const normCode = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/[O]/g, '0').replace(/[I]/g, '1').slice(0, 8);
export function hasBroadcast() { return typeof BroadcastChannel !== 'undefined'; }
export const CHUNK = 14000;

// Free public STUN servers, used with the public broker. The public PeerJS broker has no TURN relay of its
// own we can count on, so a few networks (some mobile carriers, strict corporate NAT) cannot connect.
export const PUBLIC_ICE = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302', 'stun:stun2.l.google.com:19302'] },
  { urls: 'stun:stun.cloudflare.com:3478' },
  { urls: 'stun:global.stun.twilio.com:3478' },
  // PeerJS' own community TURN (best effort, may be down or rate limited)
  { urls: ['turn:eu-0.turn.peerjs.com:3478', 'turn:us-0.turn.peerjs.com:3478'], username: 'peerjs', credential: 'peerjsp' },
];

const DEFAULTS = {
  channel: 'baso-net', prefix: 'basohub-', brokerParam: 'netbroker', brokerKey: 'baso_net_broker', ttl: 9000, maxPeers: 0, fast: false,
  labels: {
    local: 'Finestra su questo computer', remote: 'Dispositivo remoto', noBroadcast: 'Questo browser non supporta le finestre collegate',
    noHost: 'Nessuna risposta da questo codice: controlla il codice o chiedi di riaprire la stanza',
    lostRemote: 'Collegamento perso: riconnessione…', quiet: 'Nessun dato dall’host: riconnessione…',
  },
};
const conf = (o) => ({ ...DEFAULTS, ...o, labels: { ...DEFAULTS.labels, ...(o?.labels || {}) } });

// ---- broker (signalling) config
const DEFAULT_BROKER = { host: '0.peerjs.com', port: 443, path: '/', secure: true };
export function brokerOverride(o = {}) {
  const c = conf(o);
  let raw = null;
  try { raw = new URLSearchParams(location.search).get(c.brokerParam); } catch { /* */ }
  if (!raw) { try { raw = localStorage.getItem(c.brokerKey); } catch { /* */ } }
  return raw || null;
}
export function brokerConfig(o = {}) {
  const raw = brokerOverride(o);
  if (!raw) return { ...DEFAULT_BROKER, public: true };
  try {
    const u = new URL(/^[a-z]+:\/\//i.test(raw) ? raw : `http://${raw}`);
    const secure = u.protocol === 'https:';
    return { host: u.hostname, port: +(u.port || (secure ? 443 : 80)), path: u.pathname || '/', secure, public: false, raw };
  } catch { return { ...DEFAULT_BROKER, public: true }; }
}
let peerMod = null;
const loadPeer = () => (peerMod ||= import('peerjs').then((m) => m.Peer || m.default?.Peer || m.default));
function peerOpts(o) {
  const b = brokerConfig(o);
  const p = { host: b.host, port: b.port, path: b.path, secure: b.secure, debug: 0 };
  // a local / LAN broker: no internet, keep ICE to the local network
  p.config = b.public ? { iceServers: PUBLIC_ICE, sdpSemantics: 'unified-plan' } : { iceServers: [] };
  return p;
}

// ---- chunking on WebRTC
let chunkN = 0;
export function connSend(conn, msg) {
  if (!conn?.open) return false;
  const s = JSON.stringify(msg);
  if (s.length <= CHUNK) { conn.send(msg); return true; }
  const id = `${Date.now().toString(36)}${(++chunkN).toString(36)}`, n = Math.ceil(s.length / CHUNK);
  for (let i = 0; i < n; i++) conn.send({ t: 'chunk', id, i, n, s: s.slice(i * CHUNK, (i + 1) * CHUNK) });
  return true;
}
// returns the full message, null while a chunked one is incomplete. rx: per-connection buffer object
export function unchunk(rx, d) {
  if (!d || d.t !== 'chunk') return d;
  let b = rx[d.id]; if (!b) { b = rx[d.id] = { parts: new Array(d.n), got: 0, at: Date.now() }; for (const k in rx) if (Date.now() - rx[k].at > 60000) delete rx[k]; }
  if (b.parts[d.i] == null) { b.parts[d.i] = d.s; b.got++; }
  if (b.got < d.n) return null;
  delete rx[d.id];
  try { return JSON.parse(b.parts.join('')); } catch { return null; }
}
const HELLO_RESERVED = new Set(['t', 'need', 'name', 'from', 'to', 'role', 'code']);
const pub = (v) => { const { conn, fast, rx, ...o } = v; return o; };

// ================= HOST =================
// opts: { channel, prefix, brokerParam, brokerKey, ttl, labels, maxPeers, fast, code,
//   onCommand(cmd, viewer) -> {ok, msg}|void, onMessage(msg, viewer), onViewers(list), onRemote(status),
//   getMeta(viewer), getHello(viewer) -> [msg…], accept(viewer) -> bool }
export function createTransportHost(o = {}) {
  const opts = conf(o), L = opts.labels;
  const hostId = rid(10);
  const viewers = new Map(); // id -> { id, via: 'local'|'webrtc', name, seen, conn, fast, ...hello extras }
  let bc = null, peer = null, remote = { state: 'off', code: null, error: null }, closed = false, retryT = 0, tries = 0;
  const myCode = () => opts.code || remote.code || null;
  const changed = () => { try { opts.onViewers?.([...viewers.values()].map(pub)); } catch (e) { console.warn(e); } };
  const setRemote = (r) => { remote = { ...remote, ...r }; try { opts.onRemote?.(remote); } catch (e) { console.warn(e); } };
  const sendTo = (v, msg, fast = false) => {
    try {
      if (v.via === 'local') { const c = myCode(); bc?.postMessage({ ...msg, to: v.id, from: hostId, ...(c ? { code: c } : {}) }); }
      else if (fast && v.fast?.open && JSON.stringify(msg).length <= CHUNK) v.fast.send(msg);
      else connSend(v.conn, msg);
    } catch (e) { console.warn('net send', e); }
  };
  const greet = (v) => { const m = opts.getMeta?.(v); if (m) sendTo(v, { t: 'meta', meta: m }); const h = opts.getHello?.(v); for (const x of h || []) sendTo(v, x); };
  function handle(msg, v) {
    if (!msg || typeof msg !== 'object') return;
    v.seen = Date.now();
    if (msg.t === 'hello') {
      const isNew = !v.known; v.known = true;
      if (msg.name) v.name = String(msg.name).slice(0, 40);
      for (const k in msg) if (!HELLO_RESERVED.has(k)) v[k] = msg[k];
      if (isNew && opts.accept && opts.accept(pub(v)) === false) { drop(v.id); return; }
      if (isNew || msg.need) greet(v);
      if (isNew) changed();
      return;
    }
    if (msg.t === 'bye') { drop(v.id); return; }
    if (msg.t === 'cmd') {
      let res = null;
      try { res = opts.onCommand?.(msg.c, v); } catch (e) { console.warn('net cmd', e); res = { ok: false, msg: 'Comando non riuscito' }; }
      sendTo(v, { t: 'ack', n: msg.n, ok: res?.ok !== false, msg: res?.msg || null });
      return;
    }
    try { opts.onMessage?.(msg, v); } catch (e) { console.warn('net msg', e); }
  }
  function drop(id, conn) {
    const v = viewers.get(id); if (!v) return;
    if (conn && v.conn !== conn) return; // an old connection of a viewer that already came back
    viewers.delete(id); try { v.conn?.close(); } catch { /* */ } try { v.fast?.close(); } catch { /* */ } changed();
  }
  const full = () => opts.maxPeers > 0 && viewers.size >= opts.maxPeers;
  // ---- same device
  if (hasBroadcast()) {
    bc = new BroadcastChannel(opts.channel);
    bc.onmessage = (e) => {
      const m = e.data; if (!m || !m.from || m.role !== 'viewer') return;
      if (m.to && m.to !== hostId) return;
      if (m.code && m.code !== myCode()) return; // a viewer looking for another room on this channel
      let v = viewers.get(m.from);
      if (!v) { if (m.t === 'bye' || full()) return; v = { id: m.from, via: 'local', name: m.name || L.local, seen: Date.now() }; viewers.set(m.from, v); }
      handle(m, v);
    };
    // announce: viewers already open find this host at once
    bc.postMessage({ t: 'host', from: hostId, ...(myCode() ? { code: myCode() } : {}) });
  }
  const sweep = setInterval(() => { const now = Date.now(); for (const v of [...viewers.values()]) if (now - v.seen > opts.ttl) drop(v.id); }, 3000);

  // ---- other devices (WebRTC through peerjs)
  async function startRemote(code) {
    if (closed) return;
    if (peer && !peer.destroyed) { if (remote.state === 'ready' || remote.state === 'connecting') return; }
    clearTimeout(retryT);
    code = code || remote.code || opts.code || newCode();
    setRemote({ state: 'connecting', code, error: null });
    let Peer;
    try { Peer = await loadPeer(); } catch (e) { setRemote({ state: 'error', error: 'Modulo WebRTC non disponibile' }); return; }
    if (closed) return;
    try { peer?.destroy(); } catch { /* */ }
    let p;
    try { p = new Peer(opts.prefix + code, peerOpts(opts)); } catch (e) { setRemote({ state: 'error', error: 'WebRTC non supportato da questo browser' }); return; }
    peer = p;
    p.on('open', () => { if (peer !== p) return; tries = 0; setRemote({ state: 'ready', error: null }); });
    p.on('connection', (conn) => {
      conn.on('open', () => {
        const md = conn.metadata || {};
        const id = 'rtc-' + (md.vid || conn.connectionId);
        if (md.fast) { // the unreliable side channel of a viewer
          const v = viewers.get(id);
          if (v) { try { v.fast?.close(); } catch { /* */ } v.fast = conn; conn.on('data', (d) => { if (viewers.get(id) === v) handle(d, v); }); }
          else conn.close();
          return;
        }
        const old = viewers.get(id);
        if (!old && full()) { try { conn.send({ t: 'full' }); } catch { /* */ } setTimeout(() => conn.close(), 300); return; }
        const v = { id, via: 'webrtc', name: md.name || L.remote, seen: Date.now(), conn, rx: {} };
        if (old) { try { old.conn?.close(); } catch { /* */ } v.fast = old.fast; }
        viewers.set(id, v);
        conn.on('data', (d) => { const m = unchunk(v.rx, d); if (m) handle(m, v); });
        conn.on('close', () => drop(id, conn));
        conn.on('error', () => drop(id, conn));
      });
    });
    p.on('disconnected', () => { if (peer !== p || closed) return; // lost the broker: live connections keep working, re-register for new ones
      setRemote({ state: 'connecting', error: 'Riconnessione al server di abbinamento…' });
      retryT = setTimeout(() => { try { if (!p.destroyed) p.reconnect(); } catch { /* */ } }, 1500);
    });
    p.on('error', (err) => {
      if (peer !== p) return;
      const type = err?.type || '';
      if (type === 'unavailable-id') { // the broker still holds our old registration (page reloaded): wait, then try a new code
        tries++;
        if (tries > 3 && !opts.code) { setRemote({ code: newCode() }); tries = 0; }
        retryT = setTimeout(() => startRemote(remote.code), 2500); try { p.destroy(); } catch { /* */ } return;
      }
      if (type === 'peer-unavailable') return; // a viewer that went away
      if (['network', 'server-error', 'socket-error', 'socket-closed', 'browser-incompatible', 'ssl-unavailable'].includes(type) || p.destroyed) {
        tries++;
        setRemote({ state: 'error', error: type === 'browser-incompatible' ? 'Questo browser non supporta WebRTC' : 'Server di abbinamento non raggiungibile' });
        if (type !== 'browser-incompatible') retryT = setTimeout(() => { if (!closed && remote.state === 'error') startRemote(remote.code); }, Math.min(30000, 3000 * tries));
      }
    });
  }
  function stopRemote() { clearTimeout(retryT); try { peer?.destroy(); } catch { /* */ } peer = null; for (const v of [...viewers.values()]) if (v.via === 'webrtc') drop(v.id); setRemote({ state: 'off', error: null }); }

  return {
    hostId,
    get viewers() { return [...viewers.values()]; },
    get count() { return viewers.size; },
    get remote() { return remote; },
    get code() { return myCode(); },
    startRemote, stopRemote,
    broadcast(msg) { for (const v of viewers.values()) sendTo(v, msg); },
    send(id, msg) { const v = viewers.get(id); if (v) sendTo(v, msg); },
    sendFast(id, msg) { const v = viewers.get(id); if (v) sendTo(v, msg, true); },
    broadcastFast(msg) { for (const v of viewers.values()) sendTo(v, msg, true); },
    kick(id) { drop(id); },
    close() {
      closed = true; clearInterval(sweep); clearTimeout(retryT);
      try { bc?.postMessage({ t: 'host-bye', from: hostId, ...(myCode() ? { code: myCode() } : {}) }); bc?.close(); } catch { /* */ }
      for (const v of [...viewers.values()]) { try { v.conn?.close(); } catch { /* */ } try { v.fast?.close(); } catch { /* */ } }
      viewers.clear(); try { peer?.destroy(); } catch { /* */ }
    },
  };
}

// ================= VIEWER =================
// code: room code. opts.local true (or code null) -> same device (BroadcastChannel; with a code only the host
// of that code answers), otherwise WebRTC to the host registered as prefix+code.
// opts: { channel, prefix, …, name, hello: { extra keys sent in every hello }, local, fast,
//   onMessage(msg), onStatus({ state: 'searching'|'connecting'|'live'|'lost'|'error', via, error }),
//   switchTo(msg) -> bool (BroadcastChannel without code: leave the current host for the sender of msg) }
export function createTransportViewer(code, o = {}) {
  const opts = conf(o), L = opts.labels;
  const local = !code || !!opts.local;
  const myId = rid(10);
  const name = opts.name || deviceName();
  const extra = () => (typeof opts.hello === 'function' ? opts.hello() : opts.hello) || {};
  let status = { state: 'searching', via: local ? 'local' : 'webrtc', error: null };
  let closed = false, hostId = null, lastMsg = 0, n = 0, bc = null, peer = null, conn = null, fastConn = null, retryT = 0, ping = 0, tries = 0, rx = {};
  const setStatus = (s) => { const prev = status.state; status = { ...status, ...s }; if (prev !== status.state || s.error !== undefined) { try { opts.onStatus?.(status); } catch (e) { console.warn(e); } } };
  const deliver = (m) => {
    lastMsg = Date.now();
    if (m?.t === 'full') { setStatus({ state: 'error', error: 'Stanza piena' }); return; }
    if (status.state !== 'live') setStatus({ state: 'live', error: null });
    try { opts.onMessage?.(m); } catch (e) { console.warn('net', e); }
  };
  const post = (m, fast = false) => {
    try {
      if (local) bc?.postMessage({ ...m, from: myId, to: hostId, role: 'viewer', name, ...(code ? { code } : {}) });
      else if (fast && fastConn?.open && JSON.stringify(m).length <= CHUNK) fastConn.send(m);
      else connSend(conn, m);
    } catch (e) { console.warn('net post', e); }
  };
  const hello = (need) => post({ t: 'hello', need: need ? 1 : 0, ...(local ? {} : { name }), ...extra() });
  if (local) {
    if (!hasBroadcast()) setStatus({ state: 'error', error: L.noBroadcast });
    else {
      bc = new BroadcastChannel(opts.channel);
      bc.onmessage = (e) => {
        const m = e.data; if (!m || !m.from || m.role === 'viewer') return;
        if (code && m.code !== code) return;
        if (m.t === 'host') { if (!hostId || Date.now() - lastMsg > 4000) { hostId = null; hello(true); } return; }
        if (m.t === 'host-bye') { if (m.from === hostId) { hostId = null; setStatus({ state: 'searching' }); } return; }
        if (m.to && m.to !== myId) return;
        // lock onto the first host that answers; switch when it goes quiet (or opts.switchTo says so)
        if (!hostId) hostId = m.from;
        else if (m.from !== hostId) {
          const quiet = Date.now() - lastMsg > 4000;
          if (!(quiet || opts.switchTo?.(m))) return;
          hostId = m.from; hello(true);
        }
        deliver(m);
      };
      hello(true);
    }
  } else connectRemote();

  async function connectRemote() {
    if (closed) return;
    setStatus({ state: 'connecting', error: null });
    let Peer;
    try { Peer = await loadPeer(); } catch { setStatus({ state: 'error', error: 'Modulo WebRTC non disponibile' }); return; }
    if (closed) return;
    if (!peer || peer.destroyed) {
      try { peer = new Peer(undefined, peerOpts(opts)); } catch { setStatus({ state: 'error', error: 'WebRTC non supportato da questo browser' }); return; }
      const p = peer;
      p.on('open', () => { if (peer === p) dial(); });
      p.on('disconnected', () => { if (peer === p && !closed) setTimeout(() => { try { if (!p.destroyed) p.reconnect(); } catch { /* */ } }, 1500); });
      p.on('error', (err) => {
        if (peer !== p) return;
        const type = err?.type || '';
        if (type === 'peer-unavailable') { setStatus({ state: 'searching', error: L.noHost }); again(3000); return; }
        if (type === 'browser-incompatible') { setStatus({ state: 'error', error: 'Questo browser non supporta WebRTC' }); return; }
        tries++;
        setStatus({ state: 'error', error: 'Server di abbinamento non raggiungibile' });
        try { p.destroy(); } catch { /* */ } peer = null; again(Math.min(20000, 2500 * tries));
      });
    } else if (peer.open) dial();
  }
  function again(ms) { clearTimeout(retryT); retryT = setTimeout(() => { if (!closed) connectRemote(); }, ms); }
  function dial() {
    if (closed || !peer || peer.destroyed) return;
    try { conn?.close(); } catch { /* */ }
    try { fastConn?.close(); } catch { /* */ } fastConn = null;
    const c = peer.connect(opts.prefix + code, { serialization: 'json', reliable: true, metadata: { name, vid: myId } });
    conn = c; rx = {};
    const t = setTimeout(() => { if (conn === c && !c.open) { try { c.close(); } catch { /* */ } again(1500); } }, 12000);
    c.on('open', () => {
      clearTimeout(t); tries = 0; hello(true); setStatus({ state: 'connecting' });
      if (opts.fast) {
        const f = peer.connect(opts.prefix + code, { serialization: 'json', reliable: false, metadata: { name, vid: myId, fast: 1 } });
        fastConn = f;
        f.on('data', (m) => { if (fastConn === f && conn === c) deliver(m); });
        f.on('close', () => { if (fastConn === f) fastConn = null; });
        f.on('error', () => { /* the reliable channel keeps working */ });
      }
    });
    c.on('data', (d) => { if (conn !== c) return; const m = unchunk(rx, d); if (m) deliver(m); });
    c.on('close', () => { clearTimeout(t); if (conn === c && !closed) { setStatus({ state: 'lost', error: L.lostRemote }); again(1500); } });
    c.on('error', () => { clearTimeout(t); if (conn === c && !closed) again(2000); });
  }
  // heartbeat: the host drops silent viewers; a silent host shows as lost
  ping = setInterval(() => {
    if (closed) return;
    hello(status.state !== 'live');
    if (status.state === 'live' && Date.now() - lastMsg > 10000) setStatus({ state: local ? 'searching' : 'lost', error: local ? null : L.quiet });
    if (local && status.state !== 'live' && Date.now() - lastMsg > 6000) hostId = null;
  }, 2000);

  return {
    get status() { return status; },
    get id() { return myId; },
    get lastMsg() { return lastMsg; },
    send(c) { const id = ++n; post({ t: 'cmd', n: id, c }); return id; },
    sendRaw(m) { post(m); },
    sendFast(m) { post(m, true); },
    retry() { if (!local) { tries = 0; try { peer?.destroy(); } catch { /* */ } peer = null; connectRemote(); } else hello(true); },
    close() {
      closed = true; clearInterval(ping); clearTimeout(retryT);
      post({ t: 'bye' });
      try { bc?.close(); } catch { /* */ }
      try { conn?.close(); } catch { /* */ }
      try { fastConn?.close(); } catch { /* */ }
      try { peer?.destroy(); } catch { /* */ }
    },
  };
}

export function deviceName() {
  const ua = (typeof navigator !== 'undefined' && navigator.userAgent) || '';
  if (/iPad|Tablet|(Android(?!.*Mobile))/i.test(ua) || (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 1 && /Macintosh/.test(ua))) return 'Tablet';
  if (/Mobi|iPhone|Android/i.test(ua)) return 'Telefono';
  return 'Computer';
}
