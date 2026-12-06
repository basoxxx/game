// Festa Baso — rules of the party board ("Tabellone") and of the quick tournament ("Torneo"). Pure logic:
// the screen animates it, tools/festa-test.mjs plays whole games headless.
//
// Board: a loop of spaces; on your turn you roll the die (1-10) and hop; passing the star you buy it for
// 20 coins; you land on blue (+3), red (-3) or an event. After everyone moved: a minigame, coins by place.
// After the last round: three bonus stars (awards), then the podium; the winner is the «Re della festa».
import { rng, shuffle, placesOf } from './util.js';

const T = 'blu', R = 'rosso', E = 'evento', S = 'bonus', N = 'negozio';
// the boards: a loop of spaces (x, z in board units) and a theme for the 3D view (src/festa/views/board.js)
//   isola: a rounded loop around Bastione's castle · vulcano: a figure of eight round a volcano and a lava lake
const ISOLA = [T, T, E, T, R, N, T, S, T, E, T, R, T, T, E, T, N, R, T, S, T, E, T, R, N, T, E, R];
const VULCANO = [T, E, T, R, T, N, T, S, R, T, E, T, R, T, T, E, T, R, N, T, S, T, E, R, T, T, R, E, T, N, S, R];
export const BOARDS = {
  isola: {
    id: 'isola', name: 'Isola del castello', desc: 'Un anello di caselle attorno al castello di Bastione, con i kart parcheggiati sulla spiaggia.',
    spaces: ISOLA.map((type, i) => {
      const u = i / ISOLA.length * Math.PI * 2;
      const r = 13 + Math.sin(u * 3) * 2.2;
      return { i, type, x: Math.cos(u) * r * 1.35, z: Math.sin(u) * r * 0.95 };
    }),
  },
  vulcano: {
    id: 'vulcano', name: 'Vulcano Baso', desc: 'Un otto di roccia nera tra un vulcano fumante e un lago di lava, al tramonto.',
    // a lemniscate, spaces evenly spread by arc length and half a step off the crossing (so the two
    // branches never share a spot)
    spaces: evenly(VULCANO, (u) => { const d = 1 + Math.sin(u) ** 2; return [26 * Math.cos(u) / d, 34 * Math.sin(u) * Math.cos(u) / d]; }),
  },
};
function evenly(types, f) {
  const K = 2400, pts = [], acc = [0];
  for (let k = 0; k <= K; k++) { pts.push(f((k / K) * Math.PI * 2)); if (k) acc.push(acc[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1])); }
  const L = acc[K]; let k = 0;
  return types.map((type, i) => { const want = ((i + 0.5) / types.length) * L; while (acc[k + 1] < want) k++; const [x, z] = pts[k]; return { i, type, x, z }; });
}
export const BOARD = BOARDS.isola.spaces;
export const BOARD_IDS = Object.keys(BOARDS);
export const spacesOf = (B) => (BOARDS[B?.map] || BOARDS.isola).spaces;
export const STAR_COST = 20;
export const MINI_COINS = [10, 6, 3, 1];
export const SPACE_INFO = {
  blu: 'Casella blu: +3 monete', rosso: 'Casella rossa: −3 monete', evento: 'Evento a sorpresa', bonus: 'Casella bonus: +6 monete', negozio: 'Negozio: compra un oggetto',
};
// items, bought at the shop spaces (up to 3 each) and used before rolling (one per turn)
export const MAX_ITEMS = 3;
export const ITEMS = {
  dado2: { id: 'dado2', name: 'Dado doppio', cost: 6, desc: 'Tiri due dadi e li sommi.' },
  ladro: { id: 'ladro', name: 'Guanto del ladro', cost: 8, desc: 'Rubi fino a 8 monete al più ricco.' },
  stella: { id: 'stella', name: 'Teletrasporto', cost: 15, desc: 'Vai dritto davanti alla stella.' },
  blocco: { id: 'blocco', name: 'Barriera', cost: 5, desc: 'Sulla tua casella: chi ci passa si ferma e ti paga 5 monete.' },
};
export const ITEM_IDS = Object.keys(ITEMS);

// the board's random stream keeps its state in B.rs (same sequence as util.rng), so a saved board resumes exactly
function attachRng(B) {
  Object.defineProperty(B, 'r', { value: () => { const a = (B.rs = (B.rs + 0x6d2b79f5) >>> 0); let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }, enumerable: false, configurable: true });
  return B;
}
export function newBoard({ n, rounds = 8, seed = Date.now() & 0xffffff, names = [], minis, map = 'isola' }) {
  const B = {
    n, rounds, map: BOARDS[map] ? map : 'isola', blocks: [], used: false, double: false, round: 1, turn: 0, phase: 'roll', seed, rs: (seed >>> 0) || 1, dice: 0, steps: 0, log: [], mini: null, last: null,
    minis: minis?.length ? minis.slice() : null, queue: [], star: 0,
    players: Array.from({ length: n }, (_, i) => ({ i, name: names[i] || `Giocatore ${i + 1}`, coins: 10, stars: 0, pos: 0, miniWins: 0, coinsWon: 0, red: 0, events: 0, steps: 0, bought: 0, items: [], shop: 0 })),
  };
  attachRng(B);
  B.star = Math.floor(spacesOf(B).length * 0.3) + Math.floor(B.r() * 12);
  return B;
}
// save / resume between turns: a plain JSON copy, and back (null if the data does not look like a board)
export const boardSnapshot = (B) => JSON.parse(JSON.stringify(B));
export function boardRestore(o) {
  if (!o || !Array.isArray(o.players) || !o.players.length || o.players.length !== o.n || !['roll', 'mini', 'final'].includes(o.phase) || !Number.isFinite(o.rs)) return null;
  const B = boardSnapshot(o); B.queue ||= []; B.log ||= []; B.blocks ||= []; B.map = BOARDS[B.map] ? B.map : 'isola';
  for (const p of B.players) p.items ||= [];
  return attachRng(B);
}
const say = (B, text, kind = '') => { B.log.push({ text, kind, round: B.round }); if (B.log.length > 40) B.log.shift(); B.last = { text, kind }; };
function moveStar(B) { const r = B.r, L = spacesOf(B).length; let s; do { s = Math.floor(r() * L); } while (s === B.star || B.players.some((p) => p.pos === s)); B.star = s; }
export function nextMini(B) {
  const pool = B.minis || [];
  if (!B.queue.length) B.queue = shuffle(B.r, pool);
  return B.queue.shift();
}

export function boardRoll(B, value) {
  if (B.phase !== 'roll') return 0;
  B.dice = value || 1 + Math.floor(B.r() * 10); B.dice2 = 0;
  if (B.double) { B.dice2 = 1 + Math.floor(B.r() * 10); B.double = false; }
  B.steps = B.dice + B.dice2; B.phase = 'move';
  say(B, B.dice2 ? `${B.players[B.turn].name} tira due dadi: ${B.dice} + ${B.dice2} = ${B.steps}!` : `${B.players[B.turn].name} tira il dado: ${B.dice}!`);
  return B.steps;
}
// one hop; returns { pos, star?, landed? } so the view can animate it
export function boardMove(B) {
  if (B.phase !== 'move') return null;
  const p = B.players[B.turn]; const out = {};
  p.pos = (p.pos + 1) % spacesOf(B).length; p.steps++; B.steps--; out.pos = p.pos;
  if (p.pos === B.star) {
    if (p.coins >= STAR_COST) { p.coins -= STAR_COST; p.stars++; p.bought++; out.star = true; say(B, `${p.name} compra una stella! (−${STAR_COST} monete)`, 'star'); moveStar(B); }
    else { out.noStar = true; say(B, `${p.name} passa dalla stella ma non ha ${STAR_COST} monete.`, 'bad'); }
  }
  // somebody else's barrier: stop here and pay
  const bk = B.blocks.findIndex((b) => b.pos === p.pos && b.owner !== p.i);
  if (bk >= 0 && B.steps > 0) {
    const b = B.blocks[bk], q = B.players[b.owner], c = Math.min(5, p.coins);
    p.coins -= c; q.coins += c; B.blocks.splice(bk, 1); B.steps = 0; out.block = b.owner;
    say(B, `${p.name} sbatte contro la barriera di ${q.name}: si ferma e paga ${c} monete!`, 'bad');
  }
  if (B.steps <= 0) { out.landed = land(B, p); if (B.phase !== 'shop') endTurn(B); }
  return out;
}
function land(B, p) {
  const sp = spacesOf(B)[p.pos], r = B.r, L = spacesOf(B).length;
  if (sp.type === N) { B.phase = 'shop'; p.shop++; say(B, `${p.name} entra nel negozio.`); return { type: N, coins: 0 }; }
  if (sp.type === T) { p.coins += 3; say(B, `${p.name}: casella blu, +3 monete.`, 'good'); return { type: T, coins: 3 }; }
  if (sp.type === S) { p.coins += 6; say(B, `${p.name}: casella bonus, +6 monete!`, 'good'); return { type: S, coins: 6 }; }
  if (sp.type === R) { const c = Math.min(3, p.coins); p.coins -= c; p.red++; say(B, `${p.name}: casella rossa, −${c} monete.`, 'bad'); return { type: R, coins: -c }; }
  p.events++;
  const k = Math.floor(r() * 5), others = B.players.filter((q) => q !== p);
  if (k === 0) { p.coins += 10; say(B, `Evento: pioggia di monete! ${p.name} +10.`, 'good'); return { type: E, ev: 'pioggia' }; }
  if (k === 1) { const q = others.reduce((a, b) => (b.coins > a.coins ? b : a)); const c = Math.min(5, q.coins); q.coins -= c; p.coins += c; say(B, `Evento: ${p.name} ruba ${c} monete a ${q.name}!`, 'good'); return { type: E, ev: 'furto' }; }
  if (k === 2) { const q = others[Math.floor(r() * others.length)]; const t = p.pos; p.pos = q.pos; q.pos = t; say(B, `Evento: ${p.name} e ${q.name} si scambiano di posto!`); return { type: E, ev: 'scambio' }; }
  if (k === 3) { p.pos = (B.star - 1 + L) % L; say(B, `Evento: il vento porta ${p.name} davanti alla stella!`, 'good'); return { type: E, ev: 'vento' }; }
  moveStar(B); say(B, 'Evento: la stella cambia posto!'); return { type: E, ev: 'stella' };
}
function endTurn(B) {
  B.turn++; B.used = false; B.double = false;
  if (B.turn >= B.n) { B.turn = 0; B.mini = nextMini(B); B.phase = 'mini'; } else B.phase = 'roll';
}
// the shop: buy one item (or nothing, id = null), then the turn ends. Returns true if bought.
export const canBuy = (B, id) => { const p = B.players[B.turn], it = ITEMS[id]; return !!it && p.coins >= it.cost && p.items.length < MAX_ITEMS; };
export function boardShop(B, id) {
  if (B.phase !== 'shop') return false;
  const p = B.players[B.turn], it = ITEMS[id], ok = canBuy(B, id);
  if (ok) { p.coins -= it.cost; p.items.push(id); say(B, `${p.name} compra: ${it.name} (−${it.cost} monete).`, 'good'); }
  else say(B, `${p.name} esce dal negozio a mani vuote.`);
  endTurn(B);
  return ok;
}
export const canUse = (B, id) => B.phase === 'roll' && !B.used && B.players[B.turn].items.includes(id) && !(id === 'blocco' && B.blocks.some((b) => b.pos === B.players[B.turn].pos));
// use an item before rolling (one per turn); returns { id, text, … } or null
export function boardUseItem(B, id) {
  if (!canUse(B, id)) return null;
  const p = B.players[B.turn], L = spacesOf(B).length; let out;
  p.items.splice(p.items.indexOf(id), 1); B.used = true;
  if (id === 'dado2') { B.double = true; out = { id, text: `${p.name} usa il dado doppio!` }; }
  else if (id === 'ladro') {
    const q = B.players.filter((x) => x !== p).reduce((a, b) => (b.coins > a.coins ? b : a)), c = Math.min(8, q.coins);
    q.coins -= c; p.coins += c; out = { id, victim: q.i, coins: c, text: `${p.name} usa il guanto del ladro: ${c} monete da ${q.name}!` };
  } else if (id === 'stella') { p.pos = (B.star - 1 + L) % L; out = { id, text: `${p.name} si teletrasporta davanti alla stella!` }; }
  else { B.blocks.push({ pos: p.pos, owner: p.i }); out = { id, text: `${p.name} piazza una barriera.` }; }
  say(B, out.text, 'good');
  return out;
}
// the CPU's choices (no random draws, so a saved board replays the same)
const distTo = (B, from, to) => (to - from + spacesOf(B).length) % spacesOf(B).length;
export function cpuShopPick(B) {
  const p = B.players[B.turn]; if (p.items.length >= MAX_ITEMS) return null;
  const want = p.coins >= ITEMS.stella.cost + STAR_COST && !p.items.includes('stella') ? 'stella'
    : B.players.some((q) => q !== p && q.coins >= 10) && p.coins >= 14 && !p.items.includes('ladro') ? 'ladro'
      : p.coins >= 12 && !p.items.includes('dado2') ? 'dado2' : p.coins >= 9 && !p.items.includes('blocco') ? 'blocco' : null;
  return want && canBuy(B, want) ? want : null;
}
export function cpuItemPick(B) {
  const p = B.players[B.turn], d = distTo(B, p.pos, B.star);
  if (canUse(B, 'stella') && p.coins >= STAR_COST && d > 6) return 'stella';
  if (canUse(B, 'ladro') && B.players.some((q) => q !== p && q.coins >= 6)) return 'ladro';
  if (canUse(B, 'dado2') && p.coins >= STAR_COST && d > 9 && d <= 20) return 'dado2';
  if (canUse(B, 'blocco') && (B.round > 1 || p.items.length >= MAX_ITEMS)) return 'blocco';
  return null;
}

// coins by place (ties share the better place); co-op: everyone paid if the team won
export function boardAfterMini(B, res) {
  if (B.phase !== 'mini') return;
  res.places.forEach((pl, i) => {
    const p = B.players[i]; let c = MINI_COINS[pl - 1] ?? 0;
    if (res.coop) c = (res.teamWin ? 6 : 1) + (pl === 1 ? 4 : 0);
    p.coins += c; p.coinsWon += c; if (pl === 1) p.miniWins++;
  });
  B.lastMini = { id: B.mini, places: res.places.slice() };
  B.round++;
  B.phase = B.round > B.rounds ? 'final' : 'roll';
}
export function boardFinal(B) {
  if (B.phase !== 'final') return;
  const award = (title, desc, key) => {
    const best = Math.max(...B.players.map((p) => p[key]));
    if (best <= 0) return;
    const who = B.players.filter((p) => p[key] === best);
    for (const p of who) p.stars++;
    B.awards.push({ title, desc, who: who.map((p) => p.i) });
  };
  B.awards = [];
  award('Re dei minigiochi', 'più minigiochi vinti', 'miniWins');
  award('Re delle monete', 'più monete vinte nei minigiochi', 'coinsWon');
  award('Re della sfortuna', 'più caselle rosse', 'red');
  const sc = B.players.map((p) => p.stars * 1000 + p.coins);
  const pl = placesOf(sc);
  B.podium = B.players.map((p, i) => ({ ...p, place: pl[i] })).sort((a, b) => a.place - b.place || a.i - b.i);
  B.king = B.podium[0].i;
  B.phase = 'end';
}

// ───────────────────────────── Torneo: a run of minigames, first to N wins
export function newTourney({ n, target = 3, seed = Date.now() & 0xffffff, minis }) {
  const T = { n, target, seed, minis: minis.slice(), queue: [], wins: new Array(n).fill(0), played: [], champion: null, next: null };
  Object.defineProperty(T, 'r', { value: rng(seed), enumerable: false });
  T.next = tNext(T);
  return T;
}
function tNext(T) { if (!T.queue.length) T.queue = shuffle(T.r, T.minis); return T.queue.shift(); }
export function tourneyAfter(T, res) {
  res.places.forEach((pl, i) => { if (pl === 1) T.wins[i]++; });
  T.played.push({ id: T.next, places: res.places.slice() });
  const max = Math.max(...T.wins), top = T.wins.filter((w) => w === max).length;
  if (max >= T.target && top === 1) T.champion = T.wins.indexOf(max);
  else T.next = tNext(T);
}
