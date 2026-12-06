// Carte Baso · online (src/net/*): one match over a Room, host-authoritative, for ANY plug-in with 2+ seats.
// The host owns the real match (core/match.js) and plays the CPU seats; every guest is a thin client that
// gets a SCREEN per change (src/net/turns.js, view(state, seat)) and answers with the index of a legal move.
// A guest never receives the game state: only what its seat may see.
//
//   SCREEN (host -> one guest)
//   { v, mid, me, n, round, names, kinds, teams, totals, target, variant, over, winner, turn, roundOver, result,
//     ready, status, view, alias, legal, anim: { n, steps: [{ view, alias }], by } }
//   view   = game.view(state, me) with every FACE-DOWN card id replaced by a positional key '?<pile>.<i>'
//            (so neither opponents' hands nor the deck order ever travel); hl / move.show keep visible ids only
//   alias  = { newKey: oldKey }: elements of the guest's table to re-key before rendering, so a card that is
//            revealed (or covered) still flies from where it was (CardTable.rekey)
//   legal  = the guest's legal moves with the same masking (a draw from the stock points at the stock's key)
//   MOVES (guest -> host, through turns.move): { i, v } (index in `legal` of screen v) · { next: true } (ready
//   for the next round) · host only: { m } (its own or a CPU move), { cpu: p } (a player left: the CPU sits in)
// Seats: M.cfg.seats[p] = { kind: 'human', name, net: roomSeat } for the people (kind stays 'human' so the
// plug-ins treat them as such) or { kind: 'cpu', name, level } (played by the host). Player p = room seat p.
import { createTurns } from '../../net/turns.js';
import { newMatch, legalFor, play, endRound, nextRound, findLegal, moveKey, playersRange, variantOf } from './match.js';
import { clone } from './cards.js';

// can this plug-in be played online? (2+ seats; a plug-in may opt out with `online: false`)
export function canOnline(game, variant) {
  if (!game || game.online === false) return false;
  return playersRange(game, variant)[1] >= 2 && (game.variants || [{}]).some((v) => (v.players || game.players || [1, 1])[1] >= 2);
}

// ── masking: one memory per guest seat { prev: Map(realId -> { pile, up }), counts: { pile: hidden cards } }
export const newMemory = () => ({ prev: new Map(), counts: {}, v: -1 });
const rkey = (pile, i) => `?${pile}.${i}`;
export function maskView(mem, view, rnd = Math.random) {
  const cur = new Map(), counts = {}, alias = {};
  const piles = (view.piles || []).map((pile) => {
    let h = 0;
    const cards = (pile.cards || []).map((c) => {
      const it = typeof c === 'string' ? { id: c } : c, up = it.up ?? pile.up ?? true;
      if (up) { cur.set(it.id, { pile: pile.id, up: true, key: it.id }); return c; }
      const key = rkey(pile.id, h);
      const o = { ...it, id: key };
      if (o.rot != null) o.rot = ((h * 37) % 30) - 15; // a plug-in may derive the rotation from the id
      h++;
      cur.set(it.id, { pile: pile.id, up: false, key });
      return o;
    });
    counts[pile.id] = h;
    return { ...pile, cards };
  });
  // revealed: the element that was on top of the hidden pile becomes the card; covered: the card's element
  // takes one of the last keys of its new pile (in random order, so nothing about the position leaks)
  const taken = {}, entered = {};
  for (const [id, c] of cur) {
    const p = mem.prev.get(id); if (!p) continue;
    if (c.up && !p.up) { const n = (taken[p.pile] = (taken[p.pile] || 0) + 1); const k = (mem.counts[p.pile] || 0) - n; if (k >= 0) alias[id] = rkey(p.pile, k); }
    else if (!c.up && p.up) (entered[c.pile] ||= []).push(id);
  }
  for (const [pid, ids] of Object.entries(entered)) {
    const n = counts[pid], pos = ids.map((_, j) => n - 1 - j);
    for (let i = pos.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [pos[i], pos[j]] = [pos[j], pos[i]]; }
    ids.forEach((id, j) => { alias[rkey(pid, pos[j])] = id; });
  }
  mem.prev = new Map([...cur].map(([id, c]) => [id, { pile: c.pile, up: c.up }]));
  mem.counts = counts;
  const vis = (id) => cur.get(id)?.up === true;
  const out = { ...view, piles, hl: (view.hl || []).filter(vis) };
  return { view: out, alias, keyOf: (id) => cur.get(id)?.key ?? null, vis };
}
// a legal move as the guest sees it (its `card` may be a hidden one: the top of the stock)
export function maskMove(m, keyOf, vis) {
  const o = {};
  for (const [k, v] of Object.entries(m)) {
    if (k === 'card') o.card = vis(v) ? v : keyOf(v) || '?';
    else if (k === 'show') o.show = (v || []).filter(vis);
    else o[k] = v; // other fields describe the mover's own cards (meld keys, a sort mode…)
  }
  return o;
}

export const readyPlayers = (S) => Object.keys(S.ready || {}).map((x) => playerOf(S.M, +x)).filter((p) => p >= 0);
const playerOf = (M, seat) => M.cfg.seats.findIndex((s) => s.kind === 'human' && s.net === seat);
const partnerFn = (M) => (p) => { const t = M.teams.find((x) => x.includes(p)); return t?.find((q) => q !== p) ?? -1; };
export function roundIsOver(game, M) { return !!M.roundDone || game.isOver(M.state); }

// the host's view of the match for one guest seat
export function screenFor(game, S, seat, mem, ctx = {}) {
  const M = S.M, me = playerOf(M, seat);
  const vctx = (state) => ({ partnerOf: partnerFn(M), seats: M.cfg.seats, n: M.cfg.n, portrait: !!ctx.portrait });
  const fresh = mem.v !== S.v;
  if (mem.mid !== M.seed || mem.round !== M.round) { mem.prev = new Map(); mem.counts = {}; mem.mid = M.seed; mem.round = M.round; }
  const steps = [];
  if (fresh && S.last?.steps?.length) for (const st of S.last.steps) { const r = maskView(mem, game.view(st, Math.max(0, me), vctx(st))); steps.push({ view: r.view, alias: r.alias, pause: st.pause || 0 }); }
  const r = maskView(mem, game.view(M.state, Math.max(0, me), vctx(M.state)));
  mem.v = S.v;
  const rOver = roundIsOver(game, M), turn = rOver || M.over ? -1 : M.state.turn;
  const legal = !rOver && !M.over && turn === me && me >= 0 ? legalFor(game, M, me).map((m) => maskMove(m, r.keyOf, r.vis)) : [];
  let status = ''; try { status = game.status?.(M.state, Math.max(0, me)) || ''; } catch { /* */ }
  const say = M.state.say || null;
  return {
    v: S.v, mid: M.seed, me, n: M.cfg.n, round: M.round, gameId: M.gameId,
    names: M.cfg.seats.map((s) => s.name), kinds: M.cfg.seats.map((s) => (s.kind === 'cpu' ? 'cpu' : s.net === seat ? 'me' : 'human')),
    teams: M.teams, totals: M.totals.slice(), target: M.cfg.target, variant: M.cfg.variant, over: !!M.over, winner: M.winner,
    turn, roundOver: rOver, result: M.roundDone ? M.rounds[M.rounds.length - 1] : null, ready: readyPlayers(S),
    status, view: r.view, alias: r.alias, legal,
    anim: { n: S.last?.n ?? 0, steps: fresh ? steps : [], by: S.last?.by ?? -1, deal: !!S.last?.deal, say: S.last?.move ? say : null },
  };
}

// host: the starting state for a room cfg { gameId, variant, n, seats, level, target, options, seed }
export function newOnlineState(game, cfg) {
  const M = newMatch(game, { variant: cfg.variant, n: cfg.n, seats: cfg.seats, level: cfg.level, target: cfg.target, options: cfg.options, seed: cfg.seed });
  return { M, v: 0, ready: {}, last: { n: 0, deal: true } };
}

// createTurns wiring. cb: { onState(state, info), onReject(msg), portrait() }
export function carteTurns(room, game, cb) {
  const mems = {};
  const T = createTurns(room, {
    turn(S) {
      const M = S?.M; if (!M || M.over || roundIsOver(game, M)) return null;
      const p = M.state.turn; if (p == null || p < 0) return null;
      const s = M.cfg.seats[p]; return s?.kind === 'human' && s.net != null ? s.net : 0;
    },
    anyTurn: (mv, seat) => !!mv?.next || (mv?.cpu != null && seat === 0),
    validate(S, mv, seat) {
      const M = S.M;
      if (mv?.next) return roundIsOver(game, M) && M.roundDone && !M.over ? true : 'Non ora';
      if (mv?.cpu != null) return seat === 0 && M.cfg.seats[mv.cpu]?.kind === 'human' && mv.cpu !== 0 ? true : 'Mossa non valida';
      const legal = legalFor(game, M);
      if (mv?.m) return seat === 0 && findLegal(legal, mv.m) ? true : 'Mossa non valida';
      if (mv?.v !== S.v) return 'La mano è cambiata';
      return Number.isInteger(mv?.i) && mv.i >= 0 && mv.i < legal.length ? true : 'Mossa non valida';
    },
    apply(S, mv, seat) {
      const M = S.M; S.v++;
      // next round once every connected player is ready
      const allReady = () => {
        const need = room.seats.filter((x) => x.connected && M.cfg.seats.some((s) => s.kind === 'human' && s.net === x.seat)).map((x) => x.seat);
        if (!M.roundDone || M.over || !Object.keys(S.ready).length || !need.every((x) => S.ready[x])) return false;
        nextRound(game, M); S.ready = {}; S.last = { n: S.v, deal: true }; return true;
      };
      if (mv.next) {
        S.ready[seat] = true;
        if (!allReady()) S.last = { n: S.v, ready: true };
        return S;
      }
      if (mv.cpu != null) {
        const s = M.cfg.seats[mv.cpu]; M.cfg.seats[mv.cpu] = { kind: 'cpu', name: s.name, level: M.cfg.level || 'normale', left: true };
        delete S.ready[s.net];
        if (!allReady()) S.last = { n: S.v, ctl: true };
        return S;
      }
      const p = M.state.turn, legal = legalFor(game, M);
      const m = mv.m ? findLegal(legal, mv.m) : legal[mv.i];
      let steps = []; try { steps = game.steps?.(clone(M.state), m) || []; } catch (e) { console.warn(e); }
      play(game, M, m);
      if (game.isOver(M.state)) endRound(game, M);
      S.last = { n: S.v, steps, by: p, move: true };
      return S;
    },
    view(S, seat) {
      if (seat === room.mySeat && room.isHost) return S;
      const mem = (mems[seat] ||= newMemory());
      if (mem.mid !== S.M.seed) { Object.assign(mem, newMemory()); }
      return screenFor(game, S, seat, mem, { portrait: cb.portrait?.(seat) });
    },
    onState: cb.onState, onReject: cb.onReject,
  });
  return T;
}
export { moveKey, variantOf };
