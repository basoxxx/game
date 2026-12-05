// Baso Hub net layer headless tests (node): rooms and turns over a fake in-memory transport pair
// (join, seats, ready, start, turn sync, rev-gap resync, reconnect keeps the seat, illegal moves rejected,
// host leaving, full room), the Tavolo online rules, WebRTC chunking and the real-time helpers.
//   node tools/net-test.mjs
import { Room } from '../src/net/room.js';
import { createTurns } from '../src/net/turns.js';
import { InputRing, InputAccept, SnapshotBuffer, ClockSync, lerp } from '../src/net/realtime.js';
import { connSend, unchunk, CHUNK } from '../src/net/transport.js';
import { tavoloTurns, newOnlineState, RULES } from '../src/tavolo/online.js';

let fails = 0, passes = 0;
const ok = (c, msg) => { if (c) passes++; else { fails++; console.log('  FAIL', msg); } };
const eq = (a, b, msg) => ok(JSON.stringify(a) === JSON.stringify(b), `${msg}: atteso ${JSON.stringify(b)}, ottenuto ${JSON.stringify(a)}`);
const section = (n) => console.log(`\n▸ ${n}`);
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));

// ───────── fake transport: same callbacks / methods as src/net/transport.js, async in-memory delivery
function fakeNet() {
  const hosts = new Map();
  const net = { drop: null, log: [] };
  const later = (f) => setTimeout(f, 0);
  net.createHost = (o) => {
    const H = { o, viewers: new Map(), code: o.code, remote: { state: 'off' }, closed: false };
    hosts.set(o.code, H);
    const pub = () => [...H.viewers.values()].map(({ peer, ...v }) => v);
    H.deliver = (v, msg) => { if (net.drop?.('down', msg, v)) return; later(() => { if (!H.closed && H.viewers.get(v.id) === v) v.peer.deliver(msg); }); };
    H.handle = (msg, v) => {
      if (H.closed) return;
      if (msg.t === 'hello') {
        let cur = H.viewers.get(v.id); const isNew = !cur; if (isNew) { H.viewers.set(v.id, v); cur = v; }
        for (const k in msg) if (!['t', 'need', 'name'].includes(k)) cur[k] = msg[k];
        if (isNew || msg.need) for (const x of o.getHello?.(cur) || []) H.deliver(cur, x);
        if (isNew) o.onViewers?.(pub());
        return;
      }
      if (msg.t === 'bye') { H.drop(v.id); return; }
      o.onMessage?.(msg, v);
    };
    H.drop = (id) => { if (H.viewers.delete(id)) o.onViewers?.(pub()); };
    return {
      startRemote() { H.remote = { state: 'ready' }; o.onRemote?.(H.remote); }, stopRemote() {},
      send(id, msg) { const v = H.viewers.get(id); if (v) H.deliver(v, msg); },
      sendFast(id, msg) { this.send(id, msg); },
      broadcast(msg) { for (const v of H.viewers.values()) H.deliver(v, msg); },
      kick(id) { H.drop(id); },
      close() { H.closed = true; hosts.delete(o.code); for (const v of H.viewers.values()) v.peer.hostGone(); },
      get viewers() { return pub(); },
    };
  };
  let vn = 0;
  net.createViewer = (code, o) => {
    const id = `v${++vn}`;
    let status = 'searching', cut = false, closed = false;
    const v = { id, name: o.name };
    const setStatus = (s) => { if (s !== status) { status = s; o.onStatus?.({ state: s, error: null }); } };
    v.peer = {
      deliver(m) { if (cut || closed) return; setStatus('live'); o.onMessage?.(m); },
      hostGone() { setStatus('searching'); },
    };
    const extra = () => (typeof o.hello === 'function' ? o.hello() : o.hello) || {};
    const up = (m) => { if (cut || closed) return; if (net.drop?.('up', m, v)) return; const H = hosts.get(code); if (H) later(() => H.handle(m, v)); };
    const hello = () => up({ t: 'hello', need: 1, name: o.name, ...extra() });
    later(hello);
    const T = {
      id, get status() { return { state: status }; },
      sendRaw: up, sendFast: up, retry: hello,
      close() { up({ t: 'bye' }); closed = true; },
      // test controls: a network cut (host drops the viewer) and the way back
      cut() { cut = true; setStatus('lost'); hosts.get(code)?.drop(id); },
      restore() { cut = false; hello(); },
    };
    net.log.push(T);
    return T;
  };
  return net;
}

// ───────── a tiny game for turns: take turns writing your seat in a free cell of 9
const TTT = (room, extra = {}) => createTurns(room, {
  init: () => ({ cells: Array(9).fill(-1), n: 0 }),
  turn: (s) => s.n % 2,
  validate: (s, m) => (Number.isInteger(m) && s.cells[m] === -1) || 'Casella occupata',
  apply: (s, m, seat) => { s.cells[m] = seat; s.n++; return s; },
  ...extra,
});

section('stanza: entrare, posti, pronto, avvio');
{
  const net = fakeNet();
  const host = Room.host({ game: 't', max: 2, name: 'Anna', transport: net, online: true });
  const seatsEv = []; host.on('seats', (s) => seatsEv.push(s.length));
  const guest = Room.join(host.code, { game: 't', name: 'Bruno', transport: net, cid: 'cid-bruno' });
  let welcome = -1; guest.on('welcome', (s) => { welcome = s; });
  await tick(20);
  eq(welcome, 1, 'l’ospite riceve il posto 1');
  eq(host.seats.map((s) => s.name), ['Anna', 'Bruno'], 'posti dell’host');
  eq(guest.seats.map((s) => s.name), ['Anna', 'Bruno'], 'posti visti dall’ospite');
  ok(host.canStart(2), 'si può iniziare (ospite pronto di default)');
  guest.setReady(false); await tick(20);
  ok(!host.canStart(2), 'ospite non pronto: non si inizia');
  guest.setReady(true); guest.setName('Bruno B'); await tick(20);
  ok(host.canStart(2), 'di nuovo pronto');
  eq(host.seats[1].name, 'Bruno B', 'nome cambiato');
  let gcfg = null; guest.on('start', (c) => { gcfg = c; });
  host.start({ game: 'x', hostC: 0 }); await tick(20);
  eq(gcfg, { game: 'x', hostC: 0 }, 'l’ospite riceve la configurazione di avvio');
  ok(guest.started && guest.status.state === 'live', 'ospite collegato e partita avviata');
  // messages both ways
  let gotH = null, gotG = null; host.on('msg', (k, d, s) => { gotH = [k, d, s]; }); guest.on('msg', (k, d) => { gotG = [k, d]; });
  guest.send('hi', { a: 1 }); host.send('yo', { b: 2 }); await tick(20);
  eq(gotH, ['hi', { a: 1 }, 1], 'messaggio ospite → host con il posto');
  eq(gotG, ['yo', { b: 2 }], 'messaggio host → ospite');
  let self = null; host.on('msg', (k, d, s) => { if (k === 'me') self = s; }); host.sendTo(0, 'me', 1); await tick(5);
  eq(self, 0, 'sendTo(0) arriva all’host stesso');
  // a third player: full room
  const third = Room.join(host.code, { game: 't', name: 'C', transport: net, cid: 'cid-c' });
  let why = null; third.on('closed', (r) => { why = r; }); await tick(30);
  ok(why === 'started' || why === 'full', `terzo giocatore respinto (${why})`);
  // host leaves
  let gone = null; guest.on('closed', (r) => { gone = r; });
  host.close(); await tick(200);
  eq(gone, 'host-left', 'l’host chiude: l’ospite riceve «host-left»');
  ok(guest.closed, 'stanza dell’ospite chiusa');
}

section('stanza piena prima dell’avvio');
{
  const net = fakeNet();
  const host = Room.host({ game: 't', max: 2, transport: net });
  Room.join(host.code, { game: 't', transport: net, cid: 'a' });
  await tick(20);
  const c = Room.join(host.code, { game: 't', transport: net, cid: 'b' });
  let why = null; c.on('closed', (r) => { why = r; }); await tick(30);
  eq(why, 'full', 'stanza piena');
  eq(host.seats.length, 2, 'l’host ha ancora due posti');
  host.close();
}

section('turni: sincronia, mossa illegale, fuori turno');
{
  const net = fakeNet();
  const host = Room.host({ game: 't', max: 2, transport: net });
  const guest = Room.join(host.code, { game: 't', transport: net, cid: 'g1' });
  await tick(20);
  const rej = { h: [], g: [] };
  const H = TTT(host, { onReject: (m) => rej.h.push(m) }), G = TTT(guest, { onReject: (m) => rej.g.push(m) });
  let gStates = 0; const G2 = createTurns(guest, { apply: () => {}, onState: () => gStates++ }); G2.dispose();
  host.start({}); await tick(20);
  eq(G.state, H.state, 'stato iniziale uguale');
  eq(G.rev, 0, 'rev iniziale 0');
  ok(H.myTurn && !G.myTurn, 'tocca all’host');
  G.move(4); await tick(20);
  eq(rej.g, ['Non è il tuo turno'], 'ospite fuori turno respinto');
  eq(H.state.n, 0, 'stato invariato dopo il rifiuto');
  H.move(4); await tick(20);
  eq(G.state, H.state, 'mossa dell’host arrivata');
  G.move(4); await tick(20);
  eq(rej.g[1], 'Casella occupata', 'mossa illegale respinta con il motivo');
  G.move(0); await tick(20);
  eq(H.state.cells[0], 1, 'mossa legale dell’ospite applicata dall’host');
  eq(G.state, H.state, 'stati uguali');
  H.move(0); await tick(20);
  eq(rej.h, ['Casella occupata'], 'anche l’host è validato');
  eq(H.rev, 2, 'rev host');
  ok(gStates === 0, 'turni dismessi non ricevono più');

  section('turni: buco di rev → risincronizzazione');
  let dropped = 0;
  net.drop = (dir, m) => { if (dir === 'down' && m.k === 'mv' && !dropped) { dropped++; return true; } return false; };
  H.move(8); await tick(20);
  ok(G.rev === 2 && H.rev === 3, `mossa persa: ospite indietro (${G.rev}/${H.rev})`);
  net.drop = null;
  G.move(1); await tick(10); // out of date: guest thinks it is still host's turn? it is the guest's turn on the host
  await tick(40);
  H.move(2); await tick(40);
  eq(G.rev, H.rev, 'dopo il buco l’ospite si è risincronizzato');
  eq(G.state, H.state, 'stato identico dopo la risincronizzazione');

  section('riconnessione: stesso posto, stato completo');
  const lefts = [], backs = []; host.on('left', (s, i) => lefts.push([s, i.quit])); host.on('back', (s) => backs.push(s));
  const vt = net.log[net.log.length - 1];
  vt.cut(); await tick(20);
  eq(lefts, [[1, false]], 'host vede l’ospite uscire (non volontario)');
  ok(!host.seats[1].connected && host.seats.length === 2, 'posto tenuto dopo l’avvio');
  G.move(5); await tick(20); // while away (lost)
  vt.restore(); await tick(40);
  eq(backs, [1], 'ospite tornato: evento back');
  eq(G.state, H.state, 'stato riallineato dopo la riconnessione');
  // a reload: brand new room object, same clientId
  guest.close(); await tick(20);
  eq(lefts[1], [1, true], 'uscita volontaria segnalata');
  const again = Room.join(host.code, { game: 't', transport: net, cid: 'g1' });
  const G3 = TTT(again);
  let seat = -1, st = null; again.on('welcome', (s) => { seat = s; }); again.on('start', () => { st = true; });
  await tick(50);
  eq(seat, 1, 'ricaricando la pagina riprende il posto 1');
  ok(st, 'la stanza già avviata manda subito «start»');
  eq(G3.state, H.state, 'stato completo dopo il ricaricamento');
  const n0 = H.state.n; (H.myTurn ? H : G3).move(H.state.cells.indexOf(-1)); await tick(20);
  eq(G3.state.n, n0 + 1, 'si continua a giocare');
  host.close();
}

section('Tavolo online: regole convalidate dall’host');
{
  eq(RULES.four.check([], 3), true, 'quattro: colonna libera');
  eq(RULES.four.check([0, 0, 0, 0, 0, 0], 0), 'Colonna piena', 'quattro: colonna piena');
  eq(RULES.four.check([0, 1, 0, 1, 0, 1, 0], 2), 'La partita è finita', 'quattro: dopo la vittoria');
  eq(RULES.chess.check([], 'e2e4'), true, 'scacchi: e2e4');
  eq(RULES.chess.check([], 'e2e5'), 'Mossa non valida', 'scacchi: e2e5 illegale');
  eq(RULES.chess.check(['f2f3', 'e7e5', 'g2g4'], 'd8h4'), true, 'scacchi: matto dell’imbecille');
  eq(RULES.chess.check(['f2f3', 'e7e5', 'g2g4', 'd8h4'], 'a2a3'), 'La partita è finita', 'scacchi: dopo il matto');
  ok(RULES.dama.check([], '0-0:') !== true, 'dama: mossa inventata respinta');

  const net = fakeNet();
  const host = Room.host({ game: 'tavolo', max: 2, transport: net });
  const guest = Room.join(host.code, { game: 'tavolo', transport: net, cid: 'tv' });
  await tick(20);
  const cfg = { game: 'four', hostC: 1 }; // host plays the second colour: the guest drops first
  const seen = { h: null, g: null }, rej = [];
  const H = tavoloTurns(host, cfg, { onState: (s) => { seen.h = s; } });
  const G = tavoloTurns(guest, cfg, { onState: (s) => { seen.g = s; }, onReject: (m) => rej.push(m) });
  host.start(cfg); H.reset(newOnlineState()); await tick(20);
  ok(G.myTurn && !H.myTurn, 'colore 0 (ospite) inizia');
  for (const [who, c] of [[G, 3], [H, 3], [G, 4], [H, 4], [G, 5]]) { who.move({ m: c }); await tick(15); }
  eq(seen.g.moves, [3, 3, 4, 4, 5], 'mosse uguali sui due lati');
  G.move({ m: 9 }); await tick(15);
  eq(rej, ['Non è il tuo turno'], 'quattro: fuori turno');
  H.move({ m: 9 }); await tick(15);
  eq(H.state.moves.length, 5, 'quattro: colonna inesistente respinta');
  G.move({ resign: 0 }); await tick(15);
  eq(seen.h.end, { resign: 0 }, 'abbandono fuori turno accettato');
  H.move({ m: 0 }); await tick(15);
  eq(H.state.moves.length, 5, 'nessuna mossa dopo la fine');
  host.close();
}

section('WebRTC: messaggi grandi spezzati e ricomposti');
{
  const sent = []; const conn = { open: true, send: (m) => sent.push(JSON.parse(JSON.stringify(m))) };
  const big = { t: 'state', s: { blob: 'x'.repeat(CHUNK * 2.5), n: [1, 2, 3] } };
  connSend(conn, big);
  ok(sent.length === 3 && sent.every((m) => m.t === 'chunk'), `tre pezzi (${sent.length})`);
  const rx = {}; let out = null;
  for (const m of [sent[2], sent[0], sent[1]]) { const r = unchunk(rx, m); if (r) out = r; }
  eq(out, big, 'ricomposto anche fuori ordine');
  sent.length = 0; connSend(conn, { t: 'a' }); eq(sent, [{ t: 'a' }], 'messaggi piccoli intatti');
}

section('tempo reale: input, istantanee, orologio');
{
  const ring = new InputRing(8), acc = new InputAccept();
  for (let i = 1; i <= 5; i++) ring.push({ i });
  eq(acc.take(1, ring.packet()).map((x) => x.i), [1, 2, 3, 4, 5], 'host riceve gli input in ordine');
  ring.push({ i: 6 });
  eq(acc.take(1, ring.packet()).map((x) => x.i), [6], 'pacchetto ripetuto: solo i nuovi');
  ring.ack(acc.ack(1));
  eq(ring.pending(), [], 'input confermati tolti');
  ring.push({ i: 7 }); ring.push({ i: 8 });
  eq(ring.pending().map((x) => x.i), [7, 8], 'input da riapplicare');
  const buf = new SnapshotBuffer(4);
  buf.push(100, { x: 0 }); buf.push(200, { x: 10 }); buf.push(150, { x: 99 }); buf.push(300, { x: 30 });
  eq(buf.sample(150, (a, b, f) => ({ x: lerp(a.x, b.x, f) })), { x: 5 }, 'interpolazione a metà');
  eq(buf.sample(50), { x: 0 }, 'prima della prima istantanea');
  eq(buf.sample(999), { x: 30 }, 'dopo l’ultima: nessuna estrapolazione');
  let t = 1000; const clk = new ClockSync(() => t);
  clk.sample(1000, 5050, 1100); clk.sample(1000, 5040, 1080);
  ok(Math.abs(clk.offset - 4000) < 1, `offset dell’orologio (${clk.offset})`);
  t = 2000; ok(Math.abs(clk.now() - 6000) < 1, 'ora dell’host stimata');
}

console.log(`\n${passes} ok, ${fails} falliti`);
process.exit(fails ? 1 : 0);
