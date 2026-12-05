// Muretto box: transport between the game (host) and the pit wall screens (viewers).
// A thin shim over the generic Baso Hub transport (src/net/transport.js), keeping the original API:
//   - BroadcastChannel: another window of the same browser / Electron app (second monitor), offline
//   - WebRTC data channel (peerjs): another device. The public peerjs broker only does the signalling
//     (who is where); race data flows peer-to-peer. The broker is configurable (?pwbroker=http://host:port/
//     or localStorage apex_pitwall_broker) so a LAN / local peer server can be used.
// Messages: { t: 'hello'|'bye'|'meta'|'state'|'evt'|'cmd'|'ack'|'tab', ... } plain JSON.
// Extras for other users of the link (e.g. Apex co-op):
//   host:   opts.onMessage(msg, viewer) gets every message type the link does not handle itself;
//           send(viewerId, msg) / broadcast(msg); viewer objects (and onViewers) carry the hello extras (v.coop)
//   viewer: createViewer(code, { coop: { pid, name } }) sends `coop` in every hello; sendRaw(msg)
//   messages over ~14000 chars are split and reassembled transparently on WebRTC.
import { createTransportHost, createTransportViewer, brokerOverride as bo, brokerConfig as bcfg, hasBroadcast as hb, newCode as nc, normCode as norm } from '../net/transport.js';

export const PITWALL_NET = {
  channel: 'apex-pitwall', prefix: 'apexdyn-pw-', brokerParam: 'pwbroker', brokerKey: 'apex_pitwall_broker', ttl: 9000,
  labels: {
    local: 'Finestra su questo computer', remote: 'Dispositivo remoto', noBroadcast: 'Questo browser non supporta le finestre collegate',
    noHost: 'Il gioco con questo codice non risponde: apri il muretto box sul computer',
    lostRemote: 'Collegamento perso: riconnessione…', quiet: 'Nessun dato dal gioco: riconnessione…',
  },
};
export const newCode = nc;
export const normCode = norm;
export function brokerOverride() { return bo(PITWALL_NET); }
export function brokerConfig() { return bcfg(PITWALL_NET); }
export function hasBroadcast() { return hb(); }

// ================= HOST =================
// opts: { onCommand(cmd, viewer) -> {ok, msg}|void, onMessage(msg, viewer), onViewers(list), onRemote(status), getMeta(), getHello() }
export function createHost(opts = {}) {
  return createTransportHost({ ...PITWALL_NET, ...opts, labels: PITWALL_NET.labels });
}

// ================= VIEWER =================
// code: null -> same device (BroadcastChannel); otherwise the room code of a host on another device.
// opts: { name, coop, hello, onMessage(msg), onStatus({ state: 'searching'|'connecting'|'live'|'lost'|'error', via, error }), live() }
export function createViewer(code, opts = {}) {
  const { coop, live, hello, ...rest } = opts;
  return createTransportViewer(code, {
    ...PITWALL_NET, ...rest, labels: PITWALL_NET.labels, local: false,
    hello: () => ({ ...((typeof hello === 'function' ? hello() : hello) || {}), ...(coop ? { coop } : {}) }),
    // a live race on another host wins over ours when ours is not live
    switchTo: (m) => m.t === 'state' && m.s?.live && !live?.(),
  });
}
