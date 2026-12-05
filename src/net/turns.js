// Baso Hub · host-authoritative turns over a Room (src/net/room.js).
// The host holds the true state; everybody (host included) proposes moves with turns.move(move). The host
// checks whose turn it is, validates, applies, bumps `rev` and tells every seat. Guests keep a copy:
//   - deltas (default when there is no per-seat view): { k: 'mv', d: { rev, seat, move } } applied locally
//     with the same apply(); a gap in rev (lost / reordered message, reconnect) -> { k: 'sync' } -> full state
//   - full state ({ k: 'state', d: { rev, state, turn, last } }) on start, resync, reconnect ('back') and,
//     with view(state, seat) (hidden information: cards, fleets), on every change, redacted per seat.
// A refused move comes back as { k: 'rej', d: { n, msg } } (then the guest resyncs).
//
//   const T = createTurns(room, {
//     init(cfg) -> state                       host: the starting state (room 'start' calls it, or T.reset)
//     turn(state) -> seat | null               whose move it is (null: nobody, e.g. game over)
//     anyTurn(move, seat) -> bool              optional: moves allowed out of turn (resign, draw offer…)
//     validate(state, move, seat) -> true | 'message'   host only
//     apply(state, move, seat) -> state        pure or mutating (return the state); must be deterministic
//     view(state, seat) -> state               optional: what a seat may see (switches to full-state updates)
//     onState(state, info)                     every side: info { rev, last: { seat, move } | null, full, turn }
//     onReject(msg, move)                      local move refused
//     clone(state) -> state                    optional (default JSON round trip) for the host's sent copy
//   });
//   T.move(move) -> n   T.state   T.rev   T.myTurn   T.reset(state)   T.sync()   T.dispose()
const jclone = (x) => (x == null ? x : JSON.parse(JSON.stringify(x)));

export function createTurns(room, o) {
  const deltas = o.deltas ?? !o.view;
  const clone = o.clone || jclone;
  const T = { state: null, rev: -1, n: 0, pending: new Map() };
  const offs = [];
  const turnOf = (s) => (s == null ? null : o.turn ? o.turn(s) : null);
  const viewFor = (seat) => (o.view ? o.view(T.state, seat) : T.state);
  const emit = (info) => { try { o.onState?.(T.isHost ? viewFor(room.mySeat) : T.state, { rev: T.rev, turn: turnOf(T.state), ...info }); } catch (e) { console.error('[turns]', e); } };
  T.isHost = room.isHost;

  // ── host
  function fullTo(seat, last = null) {
    if (seat === 0) return;
    room.sendTo(seat, 'state', { rev: T.rev, state: clone(viewFor(seat)), turn: turnOf(T.state), last });
  }
  function fullAll(last = null) { for (const s of room.seats) if (s.seat) fullTo(s.seat, last); }
  function hostMove(move, seat, n) {
    if (T.state == null) return reject(seat, n, 'La partita non è iniziata', move);
    const t = o.turn ? turnOf(T.state) : seat;
    if (t !== seat && !o.anyTurn?.(move, seat)) return reject(seat, n, t == null ? 'La partita è finita' : 'Non è il tuo turno', move);
    let ok;
    try { ok = o.validate ? o.validate(T.state, move, seat) : true; } catch (e) { ok = 'Mossa non valida'; console.warn('[turns] validate', e); }
    if (ok !== true) return reject(seat, n, typeof ok === 'string' ? ok : 'Mossa non valida', move);
    const r = o.apply(T.state, move, seat); if (r !== undefined) T.state = r;
    T.rev++;
    const last = { seat, move };
    if (deltas) for (const s of room.seats) { if (s.seat) room.sendTo(s.seat, 'mv', { rev: T.rev, seat, move }); }
    else fullAll(last);
    emit({ last, full: false });
    return true;
  }
  function reject(seat, n, msg, move) {
    if (seat === 0) { try { o.onReject?.(msg, move); } catch (e) { console.error(e); } }
    else room.sendTo(seat, 'rej', { n, msg });
    return false;
  }

  // ── guest
  function guestApply(d) {
    if (T.state == null || d.rev <= T.rev) { if (T.state == null) T.sync(); return; }
    if (d.rev !== T.rev + 1) { T.sync(); return; } // gap: ask for the whole thing
    const r = o.apply(T.state, d.move, d.seat); if (r !== undefined) T.state = r;
    T.rev = d.rev;
    T.pending.clear();
    emit({ last: { seat: d.seat, move: d.move }, full: false });
  }

  offs.push(room.on('msg', (k, d, seat) => {
    if (T.isHost) {
      if (k === 'move') hostMove(d?.move, seat, d?.n);
      else if (k === 'sync') fullTo(seat);
      return;
    }
    if (k === 'mv') guestApply(d);
    else if (k === 'state') { if (d.rev < T.rev) return; T.state = d.state; T.rev = d.rev; T.pending.clear(); emit({ last: d.last || null, full: true }); }
    else if (k === 'rej') { const mv = T.pending.get(d.n); T.pending.delete(d.n); try { o.onReject?.(d.msg, mv); } catch (e) { console.error(e); } T.sync(); }
  }));
  if (T.isHost) {
    offs.push(room.on('back', (seat) => fullTo(seat)));
    offs.push(room.on('start', (cfg) => { if (o.init) T.reset(o.init(cfg)); }));
  } else {
    offs.push(room.on('welcome', () => { if (room.started) T.sync(); }));
  }

  T.move = (move) => {
    const n = ++T.n;
    if (T.isHost) { hostMove(move, room.mySeat, n); return n; }
    T.pending.set(n, move);
    room.send('move', { n, move });
    return n;
  };
  T.reset = (state) => { if (!T.isHost) return; T.state = state; T.rev = 0; fullAll(); emit({ last: null, full: true }); };
  T.sync = () => { if (!T.isHost) room.send('sync', {}); };
  Object.defineProperty(T, 'myTurn', { get: () => T.state != null && turnOf(T.state) === room.mySeat });
  T.dispose = () => { for (const f of offs) f(); offs.length = 0; };
  return T;
}
