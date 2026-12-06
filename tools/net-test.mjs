// Baso Hub net layer headless tests (node): rooms and turns over a fake in-memory transport pair
// (join, seats, ready, start, turn sync, rev-gap resync, reconnect keeps the seat, illegal moves rejected,
// host leaving, full room), the Tavolo online rules, WebRTC chunking and the real-time helpers.
//   node tools/net-test.mjs
import { Room } from '../src/net/room.js';
import { createTurns } from '../src/net/turns.js';
import { InputRing, InputAccept, SnapshotBuffer, ClockSync, lerp } from '../src/net/realtime.js';
import { connSend, unchunk, CHUNK } from '../src/net/transport.js';
import { tavoloTurns, newOnlineState, RULES } from '../src/tavolo/online.js';
import { legalFor as legalForCarte } from '../src/carte/core/match.js';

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

section('Tavolo online: Reversi e Mulino (turno dalle regole, mosse convalidate)');
{
  eq(RULES.reversi.check([], 19), true, 'reversi: d3 legale'); eq(RULES.reversi.check([], 0), 'Mossa non valida', 'reversi: a1 illegale'); eq(RULES.reversi.check([], 99), 'Mossa non valida', 'reversi: fuori scacchiera');
  eq(RULES.reversi.check([19], 19), 'Mossa non valida', 'reversi: casa occupata'); eq(RULES.reversi.check([19, 'x'], 20), 'Partita non valida', 'reversi: lista corrotta');
  eq(RULES.reversi.turn([]), 0, 'reversi: inizia il colore 0'); eq(RULES.reversi.turn([19]), 1, 'reversi: poi il colore 1');
  // a forced pass keeps the same colour on the move (the list is not alternating)
  const R = await import('../src/tavolo/reversi/core.js');
  const x = R.newReversi(); let hist = [], seenPass = false;
  for (let i = 0; i < 70 && !R.status(x).over; i++) { const l = R.legalMoves(x), who = x.turn; const m = l[(i * 7 + 3) % l.length]; const r = R.play(x, m); hist.push(m); if (r.pass) { seenPass = true; eq(RULES.reversi.turn(hist), who - 1, 'reversi: dopo un passo muove ancora lo stesso colore'); break; } }
  ok(seenPass || R.status(x).over, 'una partita casuale arriva a un passo o alla fine');
  eq(RULES.mulino.check([], 'p0'), true, 'mulino: posa'); eq(RULES.mulino.check([], 'p30'), 'Mossa non valida', 'mulino: punto inesistente'); eq(RULES.mulino.check(['p0'], 'p0'), 'Mossa non valida', 'mulino: punto occupato');
  eq(RULES.mulino.check(['p0', 'p8', 'p1', 'p9'], 'p2'), 'Mossa non valida', 'mulino: il mulino senza presa è illegale');
  eq(RULES.mulino.check(['p0', 'p8', 'p1', 'p9'], 'p2x8'), true, 'mulino: mulino con presa'); eq(RULES.mulino.check(['p0', 'p8', 'p1', 'p9'], 'p2x5'), 'Mossa non valida', 'mulino: presa di un punto vuoto');
  eq(RULES.mulino.turn(['p0']), 1, 'mulino: alterna i colori');

  const net = fakeNet();
  const host = Room.host({ game: 'tavolo', max: 2, transport: net });
  const guest = Room.join(host.code, { game: 'tavolo', transport: net, cid: 'tv2' });
  await tick(20);
  const cfg = { game: 'mulino', hostC: 0 };
  const seen = { g: null }, rej = [];
  const H = tavoloTurns(host, cfg, { onState: () => {} });
  const G = tavoloTurns(guest, cfg, { onState: (s) => { seen.g = s; }, onReject: (m) => rej.push(m) });
  host.start(cfg); H.reset(newOnlineState()); await tick(20);
  for (const [who, k] of [[H, 'p0'], [G, 'p8'], [H, 'p1'], [G, 'p9'], [H, 'p2x9']]) { who.move({ m: k }); await tick(15); }
  eq(seen.g.moves, ['p0', 'p8', 'p1', 'p9', 'p2x9'], 'mulino: mosse uguali sui due lati, presa compresa');
  G.move({ m: 'p4' }); await tick(15);
  eq(H.state.moves.length, 6, 'mulino: la mossa dell’ospite è stata accettata');
  H.move({ m: 'p5x4' }); await tick(15); eq(H.state.moves.length, 6, 'mulino: presa senza mulino respinta');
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

section('Carte online: partite intere host + ospite + CPU, nessuna carta nascosta all’ospite');
{
  const { carteTurns, newOnlineState: carteState, maskView, newMemory } = await import('../src/carte/core/online.js');
  const { rng: crng } = await import('../src/carte/core/cards.js');
  const load = async (id) => (await import(`../src/carte/games/${id}.js`)).default;
  // hidden ids of a view: what this seat must never receive
  const hiddenIds = (view) => { const out = new Set(); for (const p of view.piles || []) for (const c of p.cards || []) { const it = typeof c === 'string' ? { id: c } : c; if (!(it.up ?? p.up ?? true)) out.add(it.id); } return out; };
  const visibleIds = (view) => { const out = new Set(); for (const p of view.piles || []) for (const c of p.cards || []) { const it = typeof c === 'string' ? { id: c } : c; if (it.up ?? p.up ?? true) out.add(it.id); } return out; };
  // masking unit: revealed and covered cards keep their element through aliases
  {
    const mem = newMemory();
    const a = maskView(mem, { piles: [{ id: 'h1', up: false, cards: ['1d', '2d', '3d'] }, { id: 't', cards: [] }] });
    eq(a.view.piles[0].cards.map((c) => c.id), ['?h1.0', '?h1.1', '?h1.2'], 'carte coperte con chiavi di posizione');
    const b = maskView(mem, { piles: [{ id: 'h1', up: false, cards: ['1d', '3d'] }, { id: 't', cards: ['2d'] }] });
    eq(b.alias, { '2d': '?h1.2' }, 'la carta scoperta viene dall’ultima coperta');
    const c = maskView(mem, { piles: [{ id: 'h1', up: false, cards: ['1d', '3d'] }, { id: 't', cards: [] }, { id: 'w', up: false, cards: ['2d'] }] });
    eq(c.alias, { '?w.0': '2d' }, 'la carta coperta di nuovo tiene il suo elemento');
  }
  const cases = [
    ['briscola', { variant: 'due', n: 2, target: 1 }, 1],
    ['briscola', { variant: 'coppie', n: 4, target: 1 }, 2],
    ['scopa', { variant: 'classica', n: 3, target: 11 }, 2],
    ['scopa', { variant: 'scopone', n: 4, target: 11 }, 2],
    ['scala40', { variant: undefined, n: 2, target: 101 }, 1],
    ['burraco', { variant: 'due', n: 2, target: 1 }, 1],
    ['poker', { variant: 'cash', n: 3, target: 4 }, 2],
    ['briscola', { variant: 'tre', n: 3, target: 1 }, 1],
    ['tressette', { variant: 'due', n: 2, target: 21 }, 1],
    ['tressette', { variant: 'coppie', n: 4, target: 21 }, 2],
    ['rubamazzo', { variant: undefined, n: 3, target: 1 }, 1],
    ['settemezzo', { variant: undefined, n: 3, target: 3 }, 2],
  ];
  for (const [id, base, humans] of cases) {
    const game = await load(id);
    const net = fakeNet();
    const host = Room.host({ game: 'carte', max: base.n, name: 'Host', transport: net });
    const guests = [];
    for (let i = 1; i < humans + 1 && i < base.n; i++) guests.push(Room.join(host.code, { game: 'carte', name: `G${i}`, transport: net, cid: `c-${id}-${i}` }));
    await tick(30);
    const seats = Array.from({ length: base.n }, (_, p) => (p <= guests.length ? { kind: 'human', name: p ? `G${p}` : 'Host', net: p } : { kind: 'cpu', name: `CPU${p}`, level: 'facile' }));
    const cfg = { gameId: id, ...base, seats, level: 'facile', options: Object.fromEntries((game.options || []).map((o) => [o.id, o.default])), seed: 4242 + base.n };
    const r = crng(7 + base.n);
    const H = carteTurns(host, game, { onState() {} });
    const leaks = [];
    // check every screen as it leaves the host: no id of a card hidden from that seat (in the real state,
    // or in the animation steps sent with it) may appear in it
    const send0 = host.sendTo.bind(host);
    host.sendTo = (seat, k, d) => {
      if (k === 'state' && H.state?.M) {
        const S = H.state, M = S.M, sc = d.state, ctx = { seats: M.cfg.seats, n: M.cfg.n, partnerOf: () => -1 };
        const views = [game.view(M.state, sc.me, ctx), ...(sc.anim.steps.length ? (S.last?.steps || []).map((st) => game.view(st, sc.me, ctx)) : [])];
        const vis = new Set(views.flatMap((v) => [...visibleIds(v)])), txt = JSON.stringify([sc.view, sc.anim.steps.map((x) => x.view), sc.legal.map((m) => [m.card, m.show])]);
        for (const c of hiddenIds(views[0])) if (!vis.has(c) && txt.includes(`"${c}"`)) { leaks.push(`${id}: ${c}`); if (process.env.LEAKDBG && leaks.length < 2) console.log(txt.slice(Math.max(0, txt.indexOf(`"${c}"`) - 300), txt.indexOf(`"${c}"`) + 60)); break; }
      }
      return send0(seat, k, d);
    };
    const G = guests.map((room) => {
      const g = { room, scr: null, n: 0 };
      g.T = carteTurns(room, game, { onState: (sc) => { g.scr = sc; g.n++; } });
      return g;
    });
    host.start(cfg); H.reset(carteState(game, cfg)); await tick(30);
    let steps = 0, rounds = 0;
    while (steps++ < 4000) {
      const M = H.state.M;
      if (M.over) break;
      if (M.roundDone) {
        if (++rounds > 3) break;
        H.move({ next: true }); for (const g of G) g.T.move({ next: true }); await tick(15); continue;
      }
      const p = M.state.turn, s = M.cfg.seats[p];
      if (s.kind === 'human' && s.net) {
        const g = G[s.net - 1]; await tick(2);
        if (!g.scr?.legal.length) { await tick(20); if (!g.scr?.legal.length) { ok(false, `${id}: l’ospite non ha mosse`); break; } }
        g.T.move({ i: Math.floor(r() * g.scr.legal.length), v: g.scr.v });
        await tick(8);
      } else {
        const legal = legalForCarte(game, M); H.move({ m: legal[Math.floor(r() * legal.length)] }); await tick(1);
      }
    }
    await tick(30);
    const M = H.state.M;
    ok(rounds >= 1 || M.over, `${id} ${base.variant ?? ''}: almeno una smazzata finita (${M.rounds.length})`);
    for (const g of G) eq(g.scr?.totals, M.totals, `${id} ${base.variant ?? ''}: totali uguali sull’ospite ${g.room.mySeat}`);
    ok(!leaks.length, `${id} ${base.variant ?? ''}: nessuna carta nascosta ricevuta dall’ospite ${leaks.slice(0, 3)}`);
    // a stale index is refused (and the guest resyncs)
    host.close(); await tick(20);
  }
}

console.log(`\n${passes} ok, ${fails} falliti`);
process.exit(fails ? 1 : 0);
