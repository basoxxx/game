// Quiz e Parole — the rules of the phone quiz (Sfida e Quiz party with phones as answer pads), kept free of DOM and
// Vite-only imports so the node tests can drive a whole game. The TV view (views/telefoni.js) renders it and src/quiz/net.js
// carries the phones' messages; this file only knows players, questions, times and points.
//
//   const g = new NetQuiz({ cfg, bank, pick, deal });   cfg = { mode: 'party'|'sfida', questions, rounds, perRound, time, cats, diff }
//   g.addPlayer(k, name) …  g.start() → g.nextQuestion()  g.answer(k, i, tRecvMs) → { ok, ms } | null   g.reveal() → results
//   g.advance() → 'ask' | 'between' | 'end'
//
// Scoring ("first correct answer" is decided by the HOST receive time, never by the phone clock):
//   right = 100 + speed bonus (0-100, linear in the time left) + 50 for the first right answer of the question; wrong = 0.
//   The last round of a party counts double. Nobody loses points, so a fast guess is never punished.
export const MAX_PADS = 8;
export const BASE = 100, SPEED = 100, FIRST = 50;
// answer colours / shapes, the same on the TV tiles and the phone buttons
export const OPT_COLORS = ['#e8404f', '#2f7bff', '#f0a91a', '#2fb36b'];
export const OPT_SHAPES = ['▲', '◆', '●', '■'];
export const PLAYER_COLORS = ['#ff4d6d', '#2f8cff', '#2fd36b', '#ffc21a', '#a66bff', '#ff8a1f', '#14c8c8', '#ff5fa2'];

export function scoreAnswer({ ok, ms, totalMs, first = false, mult = 1 }) {
  if (!ok) return { pts: 0, speed: 0, first: 0 };
  const speed = Math.round(SPEED * Math.max(0, Math.min(1, 1 - ms / totalMs)));
  const f = first ? FIRST : 0;
  return { pts: (BASE + speed + f) * mult, speed, first: f };
}
// rounds of a party: a category each (never the same twice in a row while there are enough), the last one a mix at ×2
export function planRounds({ cats, rounds, perRound, rng = Math.random }) {
  const pool = cats.slice().sort(() => rng() - 0.5), out = [];
  for (let r = 0; r < rounds; r++) {
    const last = r === rounds - 1 && rounds > 1;
    out.push({ n: r + 1, cat: last ? null : pool[r % pool.length], mult: last ? 2 : 1, label: last ? 'Round finale · punti doppi' : `Round ${r + 1}`, q: perRound });
  }
  return out;
}
const levelFor = (i, total) => (i < total / 3 ? 1 : i < (2 * total) / 3 ? 2 : 3);

export class NetQuiz {
  constructor({ cfg, bank, pick, deal, rng = Math.random }) {
    this.cfg = cfg; this.bank = bank; this.pick = pick; this.deal = deal; this.rng = rng;
    this.cats = (cfg.cats && cfg.cats.length ? cfg.cats : Object.keys(bank)).slice().sort(() => rng() - 0.5);
    this.rounds = cfg.mode === 'party'
      ? planRounds({ cats: this.cats, rounds: cfg.rounds || 5, perRound: cfg.perRound || 3, rng })
      : [{ n: 1, cat: null, mult: 1, label: 'Sfida', q: cfg.questions || 10 }];
    this.total = this.rounds.reduce((n, r) => n + r.q, 0);
    this.players = new Map(); this.used = new Set(); this.n = -1; this.round = 0; this.inRound = -1;
    this.ph = 'idle'; this.q = null; this.seq = 0; this.t0 = 0; this.totalMs = (cfg.time || 15) * 1000; this.log = [];
  }
  addPlayer(k, name) {
    let p = this.players.get(k);
    if (!p) { p = { k, name, score: 0, right: 0, wrong: 0, firsts: 0, ans: null, last: null, prev: 0, rank: 0 }; this.players.set(k, p); }
    else p.name = name;
    return p;
  }
  get roundInfo() { return this.rounds[this.round]; }
  get list() { return [...this.players.values()]; }
  ranking() { return this.list.slice().sort((a, b) => b.score - a.score || b.right - a.right || a.k - b.k); }
  // ranks with ties sharing a place
  rankMap() { const m = new Map(); let r = 0, prev = null, i = 0; for (const p of this.ranking()) { i++; if (p.score !== prev) { r = i; prev = p.score; } m.set(p.k, r); } return m; }
  start() { this.n = -1; this.round = 0; this.inRound = -1; this.used.clear(); for (const p of this.list) Object.assign(p, { score: 0, right: 0, wrong: 0, firsts: 0, ans: null, last: null, prev: 0 }); this.log = []; return this.nextQuestion(); }
  nextQuestion(now = performance.now()) {
    this.n++; this.inRound++;
    const r = this.roundInfo, cat = r.cat || this.cats[this.n % this.cats.length];
    const q = this.pick(this.bank, cat, this.cfg.diff || levelFor(this.n, this.total), this.used);
    this.used.add(q.id);
    this.q = this.deal(q); this.seq++; this.t0 = now; this.ph = 'ask'; this.answers = []; this.firstK = null;
    for (const p of this.list) { p.ans = null; p.last = null; p.prev = p.score; }
    return this.q;
  }
  // an answer arrives; `t` is the host's receive time (performance.now at the message event). → null when it does not count
  answer(k, i, t = performance.now(), seq = this.seq) {
    const p = this.players.get(k);
    if (this.ph !== 'ask' || !p || p.ans || seq !== this.seq || !(i >= 0 && i < 4)) return null;
    const ms = Math.max(0, t - this.t0);
    if (ms > this.totalMs + 400) return null; // a packet from after the buzzer (a little grace for the network)
    p.ans = { i, ms, t, ok: i === this.q.c };
    this.answers.push(k);
    if (p.ans.ok && this.firstK == null) this.firstK = k; // answers are processed in arrival order: the first right one in the list
    return p.ans;
  }
  answered() { return this.list.filter((p) => p.ans).length; }
  allIn(connected) { const ks = this.list.filter((p) => connected(p.k)); return ks.length > 0 && ks.every((p) => p.ans); }
  // close the question and score it
  reveal() {
    if (this.ph !== 'ask') return null;
    this.ph = 'reveal';
    const r = this.roundInfo, counts = [0, 0, 0, 0];
    for (const p of this.list) {
      if (!p.ans) { p.last = { i: -1, ok: false, pts: 0, speed: 0, first: 0 }; continue; }
      const first = p.k === this.firstK;
      const s = scoreAnswer({ ok: p.ans.ok, ms: p.ans.ms, totalMs: this.totalMs, first, mult: r.mult });
      p.score += s.pts; counts[p.ans.i]++;
      if (p.ans.ok) { p.right++; if (first) p.firsts++; } else p.wrong++;
      p.last = { i: p.ans.i, ok: p.ans.ok, ms: p.ans.ms, pts: s.pts, speed: s.speed, first: !!s.first };
    }
    const rm = this.rankMap(); for (const p of this.list) p.rank = rm.get(p.k);
    const res = { n: this.n, q: this.q, counts, firstK: this.firstK, mult: r.mult };
    this.log.push({ n: this.n, id: this.q.id, firstK: this.firstK });
    return res;
  }
  // after the reveal: the next question, a round break (party) or the end
  advance(now) {
    if (this.n + 1 >= this.total) { this.ph = 'end'; return 'end'; }
    if (this.inRound + 1 >= this.roundInfo.q) {
      if (this.ph !== 'between') { this.ph = 'between'; return 'between'; }
      this.round++; this.inRound = -1;
    }
    this.nextQuestion(now); return 'ask';
  }
}
