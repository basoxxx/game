// Apex co-op · host side. The host's game is authoritative: it runs every simulation, owns the save and
// publishes its career state to the guest (src/coop/sync.js); the guest's management edits come back as
// revision-checked patches. Live sessions go through the Muretto box stream; here only the co-op rules:
//   - seats: each human drives one of the team's cars (`${teamId}#${carIdx}`); commands on the partner's car are
//     refused on both sides (unless "Comandi condivisi"), and so are the partner's decision calls
//   - time: anyone pauses ("Pausa: {nome}"), anyone resumes; the speed is the lowest one the players asked for
//   - phases (continue, to the race, next session…) are the host's; the guest says "Pronto"
import { App } from '../app.js';
import { S } from '../engine/state.js';
import { CATEGORIES } from '../data/categories.js';
import { startHost, pitwallHost, setCoopHooks, isLive, onPitwall, actor, hostState } from '../pitwall/host.js';
import { decHooks } from '../screens/decisions.js';
import { rid } from '../net/transport.js';
import { esc } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { setWakeHold } from '../platform/wakelock.js';
import { flat, diff, apply, keyOf, clash } from './sync.js';
import { myPid, myName, ssGet, ssSet, HOST_KEY, MANAGE, KEYED, stepOf, apexScreen, ORDERS, DEC } from './common.js';
import '../styles/coop.css';

const CODE_KEY = 'apex_pitwall_code';
const CMD_KEYED = new Set(['pit', 'pitsel', 'mode', 'ers', 'eng', 'auto', 'rs-lift', 'rs-accept', 'ss-go', 'ss-callin', 'ss-abort']);
const TIME_CMDS = new Set(['speed', 'ss-speed', 'pause', 'ss-pause']);
// steps that move the game on: the host is asked first when the partner has not said "Pronto"
const HOST_LED = new Set(['continue', 'to-race', 'to-quali', 'ss-next', 'ss-simulate', 'ss-simq']);
const FORGET_MS = 3 * 60 * 1000; // an offline guest leaves the list (and its car) after this long

const C = {
  on: false, me: null, seats: {}, shared: false, guests: new Map(), // pid -> { pid, name, vid, online, via, offSince }
  rev: 0, sid: null, ref: null, map: new Map(), hist: [], want: {}, pausedBy: null, ready: {},
  timer: 0, off: null, sig: '', phase: '', lastMeta: 0, lastPub: 0, refreshT: 0, refreshPend: false, obs: null, queued: false,
  liveRef: null, bootAt: 0, wasApex: true, bypass: null, autoShared: false,
};
export const coopHost = C;
export function coopOn() { return C.on; }
window.__apexCoop = { ...(window.__apexCoop || {}), host: C, publish: (...a) => publish(...a), ownMap: () => ownMap() };

// ---------- seats ----------
function seatCount() { const st = S(); return Math.max(1, CATEGORIES[st?.category]?.cars || 2); }
function nameOf(pid) { return pid === C.me ? (myName() || 'Host') : C.guests.get(pid)?.name || 'Ospite'; }
const online = (pid) => pid === C.me || !!C.guests.get(pid)?.online;
const spectator = (pid) => !C.shared && pid !== C.me && (C.seats[pid] ?? -1) < 0;
function ownMap() {
  const st = S(); if (!st) return {};
  const o = {};
  for (const [pid, i] of Object.entries(C.seats)) if (i != null && i >= 0 && online(pid)) o[`${st.playerTeam}#${i}`] = pid;
  return o;
}
// the human who drives this car: null = free / ours / shared
function ownerOf(key) { if (C.shared || !key) return null; return ownMap()[key] || null; }
// a car for a guest who (re)joins: only the cars of players who are here count as taken, and a car still held
// by someone who left (a closed tab, a new window = a new id) goes to the newcomer
function seatGuest(pid) {
  const n = seatCount();
  const takenBy = (i) => Object.keys(C.seats).find((p) => p !== pid && C.seats[p] === i && online(p));
  const mine = C.seats[pid];
  if (mine != null && mine < n && (mine < 0 || !takenBy(mine))) return; // own car back (or a spectator by choice)
  for (let i = 0; i < n; i++) {
    if (takenBy(i)) continue;
    for (const p of Object.keys(C.seats)) if (p !== pid && C.seats[p] === i) delete C.seats[p]; // left behind
    C.seats[pid] = i; return;
  }
  C.seats[pid] = -1; // spectator
}
// drop a guest who is not here any more: the list, its car, its wishes
function forget(pid) {
  if (pid === C.me) return;
  C.guests.delete(pid); delete C.seats[pid]; delete C.want[pid]; delete C.ready[pid];
  if (C.pausedBy === pid) C.pausedBy = null;
}
export function removeGuest(pid) {
  if (C.guests.get(pid)?.online) return false;
  forget(pid); persist(); publish('host', true); paintBar();
  return true;
}
// one-car categories: nobody would be left to drive, so both command the car
function autoShared() {
  const one = !!S() && seatCount() === 1;
  if (one && !C.shared && [...C.guests.values()].some((g) => g.online)) {
    C.shared = true; C.autoShared = true; persist();
    const t = 'In questa categoria la squadra ha una sola auto: la comandate tutti e due.';
    App.toast('Comandi condivisi', t, ''); note('Comandi condivisi', t);
  } else if (!one && C.autoShared && S()) { C.shared = false; C.autoShared = false; persist(); }
}
export function setSeat(pid, i) {
  i = +i;
  const other = Object.keys(C.seats).find((p) => p !== pid && C.seats[p] === i);
  if (other) C.seats[other] = C.seats[pid] ?? -1;
  C.seats[pid] = i; persist(); publish('host', true); paintBar();
}
// the host and the partner who is here swap cars (never a guest who left)
export function swapSeats() {
  const g = [...C.guests.values()].find((x) => x.online);
  if (!g) return false;
  const a = C.seats[C.me] ?? 0, b = C.seats[g.pid] ?? -1;
  C.seats[C.me] = b < 0 ? a : b; C.seats[g.pid] = b < 0 ? -1 : a;
  persist(); publish('host', true); paintBar();
  return true;
}
export function setShared(v) { C.shared = !!v; C.autoShared = false; persist(); publish('host', true); paintBar(); }
export function players() {
  const out = [{ pid: C.me, name: nameOf(C.me), host: true, online: true, seat: C.seats[C.me] ?? -1 }];
  for (const g of C.guests.values()) out.push({ pid: g.pid, name: g.name, host: false, online: g.online, via: g.via, seat: C.seats[g.pid] ?? -1 });
  return out;
}
function persist() { if (C.on) ssSet(HOST_KEY, { seats: C.seats, shared: C.shared, autoShared: C.autoShared, code: pitwallHost()?.code || null }); }
// a short note on the guests' screens (a toast there)
function note(title, text = '', kind = '') { toGuests({ t: 'cn', title, text, kind }); }

// ---------- start / stop ----------
export function startCoop() {
  if (C.on) return pitwallHost();
  const saved = ssGet(HOST_KEY) || {};
  C.on = true; C.me = myPid(); C.seats = { ...(saved.seats || {}) }; C.shared = !!saved.shared; C.autoShared = !!saved.autoShared;
  C.bootAt = Date.now(); C.wasApex = true;
  if (C.seats[C.me] == null) C.seats[C.me] = 0;
  const H = startHost();
  let code = saved.code || null; try { code ||= localStorage.getItem(CODE_KEY); } catch { /* */ }
  if (!/^[A-Z0-9]{6}$/.test(code || '')) code = null;
  if (H.remote.state === 'off') H.startRemote(code || undefined);
  setCoopHooks({ onMsg, filterCommand, extendSnap });
  App.guard = guard;
  App.coopDecNote = decNote;
  App.afterEvent = () => { if (C.queued) return; C.queued = true; queueMicrotask(() => { C.queued = false; publish('host'); }); };
  decHooks.owner = (it) => { const o = ownerOf(it?.focus); return o && o !== C.me ? nameOf(o) : null; };
  decHooks.remote = () => !!actor.v;
  decHooks.refused = (n) => App.toast(`Decide ${esc(n)}`, 'È una chiamata per l’auto del tuo compagno: risponde dal suo schermo.', '');
  C.off?.(); C.off = onPitwall(({ viewers, remote }) => { syncGuests(viewers); if (remote?.code) persist(); paintBar(); });
  clearInterval(C.timer); C.timer = setInterval(tick, 300);
  document.removeEventListener('visibilitychange', onVis); document.addEventListener('visibilitychange', onVis);
  document.removeEventListener('focusout', onFocusOut); document.addEventListener('focusout', onFocusOut);
  C.ref = null; publish('host');
  watchCars();
  persist(); paintBar();
  return H;
}
export function stopCoop() {
  if (!C.on) return;
  for (const g of C.guests.values()) if (g.vid) pitwallHost()?.send(g.vid, { t: 'cx' });
  C.on = false; clearInterval(C.timer); C.off?.(); C.off = null;
  setCoopHooks({}); App.guard = null; App.afterEvent = null; App.coopDecNote = null; decHooks.owner = null; decHooks.remote = null; decHooks.refused = null;
  C.obs?.disconnect(); C.obs = null;
  document.removeEventListener('visibilitychange', onVis); document.removeEventListener('focusout', onFocusOut);
  C.guests.clear(); C.want = {}; C.pausedBy = null; C.ready = {}; C.liveRef = null; C.refreshPend = false; clearTimeout(C.refreshT);
  setWakeHold('coop-host', false);
  ssSet(HOST_KEY, null);
  document.getElementById('coop-bar')?.remove();
  document.querySelectorAll('.coop-mate').forEach((e) => { e.classList.remove('coop-mate'); delete e.dataset.mate; });
}

function syncGuests(viewers) {
  const seen = new Set();
  for (const v of viewers) {
    const c = v.coop; if (!c?.pid || c.pid === C.me) continue;
    seen.add(c.pid);
    let g = C.guests.get(c.pid);
    const fresh = !g || !g.online;
    if (!g) { g = { pid: c.pid }; C.guests.set(c.pid, g); }
    Object.assign(g, { name: String(c.name || 'Ospite').slice(0, 24), vid: v.id, online: true, via: v.via, offSince: 0 });
    if (fresh) {
      // the same person back from a new tab (a new id): it takes over its old self, car included
      const same = (x) => x.pid !== c.pid && !x.online && x.name.trim().toLowerCase() === g.name.trim().toLowerCase();
      for (const old of [...C.guests.values()].filter(same)) {
        if (C.seats[c.pid] == null && C.seats[old.pid] != null) C.seats[c.pid] = C.seats[old.pid];
        forget(old.pid);
      }
      seatGuest(c.pid); autoShared(); persist();
      App.toast(`${esc(g.name)} è in co-op`, C.shared ? 'Comandi condivisi: comandate insieme.' : C.seats[c.pid] >= 0 ? `Guida l’${seatLabelOf(C.seats[c.pid])}.` : 'Le auto sono già assegnate: guarda da spettatore.', 'good');
      sendFull(g); publish('host', true);
    }
  }
  for (const g of C.guests.values()) if (g.online && !seen.has(g.pid)) {
    g.online = false; g.offSince = Date.now(); delete C.want[g.pid]; delete C.ready[g.pid]; if (C.pausedBy === g.pid) C.pausedBy = null;
    App.toast(`${esc(g.name)} si è scollegato`, 'Le sue auto tornano a te finché non rientra.', '');
    publish('host', true);
  }
}
const seatLabelOf = (i) => { const st = S(); const d = st && seatDriver(st, i); return `Auto ${i + 1}${d ? ` (${d})` : ''}`; };
export function seatDriver(st, i) {
  const t = st?.teams?.[st.playerTeam]; const C2 = CATEGORIES[st?.category]; if (!t || !C2) return '';
  return t.drivers.slice(i * C2.driversPerCar, (i + 1) * C2.driversPerCar).map((id) => st.drivers[id]?.name?.split(' ').slice(-1)[0]).filter(Boolean).join(' / ');
}

// ---------- state publishing ----------
const safeParams = (p) => Object.fromEntries(Object.entries(p || {}).filter(([, v]) => v == null || ['string', 'number', 'boolean'].includes(typeof v)));
function info() {
  return { own: ownMap(), names: Object.fromEntries(players().map((p) => [p.pid, p.name])), online: Object.fromEntries(players().map((p) => [p.pid, p.online])),
    shared: C.shared, want: { ...C.want }, pausedBy: C.pausedBy, ready: { ...C.ready }, host: C.me, seats: { ...C.seats }, hidden: !!document.hidden, cars: S() ? seatCount() : 0 };
}
function meta() { return { cur: App.cur, params: safeParams(App.params), live: isLive(), coop: info() }; }
function guestsOnline() { return [...C.guests.values()].filter((g) => g.online && g.vid); }
function toGuests(msg) { const H = pitwallHost(); if (!H) return; for (const g of guestsOnline()) H.send(g.vid, msg); }
function sendFull(g) { const H = pitwallHost(); if (!H || !g?.vid) return; publish('host'); H.send(g.vid, { t: 'cs', full: 1, rev: C.rev, sid: C.sid, st: S() || null, ...meta() }); }

export function publish(by = 'host', force = false) {
  if (!C.on) return;
  const st = S();
  if (st !== C.ref) { // another career / quick race: everyone starts over from the full state
    C.ref = st; C.sid = st ? rid(8) : null; C.rev++; C.map = flat(st); C.hist = [{ rev: C.rev, all: true, by }];
    C.ready = {}; C.phase = stepOf(meta(), st);
    autoShared();
    for (const g of guestsOnline()) sendFull(g);
    C.sig = metaSig(); C.lastMeta = Date.now();
    return;
  }
  const d = st ? diff(C.map, st) : { set: [], del: [] };
  const sig = metaSig();
  if (sig !== C.sig) { const ph = stepOf(meta(), st); if (ph !== C.phase) { C.phase = ph; C.ready = {}; } }
  const changed = d.set.length || d.del.length;
  if (changed) {
    C.rev++; C.map = d.map;
    C.hist.push({ rev: C.rev, by, keys: [...d.set.map((x) => keyOf(x[0])), ...d.del.map(keyOf)] });
    if (C.hist.length > 60) C.hist.splice(0, C.hist.length - 60);
    toGuests({ t: 'cs', rev: C.rev, sid: C.sid, set: d.set, del: d.del, ...meta() });
  } else if (force || sig !== C.sig || Date.now() - C.lastMeta > 2000) {
    toGuests({ t: 'cs', rev: C.rev, sid: C.sid, ...meta() });
  } else return;
  C.sig = metaSig(); C.lastMeta = Date.now();
  if (changed && by !== 'host') decClosed(by);
}
function metaSig() { const m = meta(); return JSON.stringify([m.cur, m.params, m.live, m.coop]); }

// ---------- guest messages ----------
function onMsg(m, v) {
  if (!C.on || !v?.coop?.pid) return;
  const g = C.guests.get(v.coop.pid);
  if (!g) { syncGuests(hostState().viewers || []); }
  const G2 = C.guests.get(v.coop.pid); if (!G2) return;
  if (m.t === 'cq') { G2.vid = v.id; sendFull(G2); return; }
  if (m.t === 'cp') { patch(m, G2); return; }
  if (m.t === 'cr' && m.k === 'ready') {
    // v: what the guest means (true from every "go on" step; the Pronto button sends its new value)
    const was = !!C.ready[G2.pid];
    C.ready[G2.pid] = typeof m.v === 'boolean' ? m.v : !was;
    if (C.ready[G2.pid] && !was) App.toast('Compagno pronto', `${esc(G2.name)} è pronto: quando vuoi, vai avanti.`, 'good');
    publish('host', true); paintBar();
  }
}
function patch(m, g) {
  const H = pitwallHost(); const st = S();
  const no = (why) => { H?.send(g.vid, { t: 'ca', n: m.n, ok: false, why }); sendFull(g); };
  if (!st || m.sid !== C.sid) return no('stale');
  if (isLive()) return no('live');
  publish('host'); // whatever the host changed first gets its own revision
  const keys = [...(m.set || []).map((x) => keyOf(x[0])), ...(m.del || []).map(keyOf)];
  if (!keys.length) { H?.send(g.vid, { t: 'ca', n: m.n, ok: true, rev: C.rev }); return; }
  const oldest = C.hist[0]?.rev ?? C.rev;
  const conflict = m.base < oldest - 1 || C.hist.some((h) => h.rev > m.base && h.by !== g.pid && (h.all || h.keys.some((k) => keys.some((x) => clash(k, x)))));
  if (conflict) return no('conflict');
  try { apply(st, m.set, m.del); } catch (e) { console.warn('coop patch', e); return no('error'); }
  publish(g.pid);
  H?.send(g.vid, { t: 'ca', n: m.n, ok: true, rev: C.rev });
  refreshSoon();
}
// redraw the host's screen after a guest edit, without breaking what the host is doing: while a window is
// open or a field has the focus the redraw waits (tick and focusout try again, for as long as it takes)
const canRefresh = () => { const w = S()?.weekend; return MANAGE.has(App.cur) || (App.cur === 'weekend' && w?.phase === 'quali' && w.quali && !isLive()); };
const busyNow = () => !!(document.querySelector('.modal-wrap, .tour-mask, .load-screen') || document.activeElement?.matches?.('input, textarea, select'));
function refreshSoon() {
  clearTimeout(C.refreshT); C.refreshPend = false;
  if (!canRefresh()) return;
  if (busyNow()) { C.refreshPend = true; return; }
  try { App.refresh(); } catch (e) { console.warn(e); }
}
function onFocusOut() { if (C.refreshPend) { clearTimeout(C.refreshT); C.refreshT = setTimeout(() => { if (C.refreshPend) refreshSoon(); }, 60); } }
function onVis() { if (C.on) publish('host', true); }

// ---------- decisions between races (tech / paddock / dynasty) ----------
// the same decision window can be open on both screens: whoever answers first decides, the other one is told
function decClosed(by) {
  const st = S(); if (!st) return;
  for (const [k, cls] of DEC) {
    const w = document.querySelector(`.modal-wrap .modal.${cls}`);
    if (!w || st[k]) continue;
    App.closeModal(true);
    App.toast(`${esc(nameOf(by))} ha scelto`, esc(w.querySelector('h2')?.textContent || 'Decisione'), 'good');
    refreshSoon();
  }
}
function decNote() {
  const g = [...C.guests.values()].find((x) => x.online);
  return g ? `<div class="coop-decnote">${icon('users', 'ico')} La vede anche ${esc(g.name)}: vale la prima risposta.</div>` : '';
}

// ---------- live sessions ----------
function liveObj() {
  const R = window.__race, P = window.__sess, X = window.__rx;
  if (App.cur === 'weekend' && R?.sim && R.raf) return R;
  if (App.cur === 'weekend' && P?.sim && P.raf) return P;
  if (App.cur === 'rally' && X?.ev && X.raf) return X;
  return null;
}
function minWant() { let m = Infinity; for (const [p, v] of Object.entries(C.want)) if (online(p) && !spectator(p) && v > 0) m = Math.min(m, v); return m; }
function radioKey(id) { const L = liveObj(); return (L?.sim?.radioQ || []).find((r) => String(r.id) === String(id))?.key || null; }
function filterCommand(a, d, v) {
  if (!C.on || !v?.coop?.pid) return null; // a plain pit wall screen: unchanged
  const pid = v.coop.pid;
  if (spectator(pid) && (CMD_KEYED.has(a) || TIME_CMDS.has(a) || a === 'dec' || a === 'radio' || a === 'orders')) return { ok: false, msg: 'Sei spettatore: l’host non ti ha assegnato un’auto' };
  if (C.shared) return null;
  if (CMD_KEYED.has(a)) { const o = ownerOf(d.key); if (o && o !== pid) return { ok: false, msg: `È l’auto di ${nameOf(o)}` }; }
  if (a === 'radio') { const o = ownerOf(radioKey(d.id)); if (o && o !== pid) return { ok: false, msg: `È la radio dell’auto di ${nameOf(o)}` }; }
  if (a === 'dec') {
    const h = liveObj()?.hub; const it = h?.items?.find((x) => String(x.id) === String(d.id));
    const o = ownerOf(it?.focus); if (o && o !== pid) return { ok: false, msg: `Questa decisione spetta a ${nameOf(o)}` };
  }
  return null;
}
function extendSnap(s) { s.coop = info(); }
// run an action the host confirmed (after "not ready yet") through the normal click path
function replay(name, el) {
  setTimeout(() => {
    C.bypass = name;
    try {
      if (el?.isConnected) { el.click(); return; }
      const b = document.createElement('button'); b.hidden = true; b.setAttribute('data-a', name);
      for (const [k, x] of Object.entries(el?.dataset || {})) if (k !== 'a') b.dataset[k] = x;
      document.body.appendChild(b); try { b.click(); } finally { b.remove(); }
    } finally { C.bypass = null; }
  }, 0);
}

// App.guard on the host: the partner's car, speed wishes, who paused, team orders, "not ready yet"
function guard(name, el) {
  if (!C.on) return true;
  if (C.bypass === name) { C.bypass = null; return true; }
  const who = actor.v?.coop?.pid || C.me;
  if ((name === 'speed' || name === 'ss-speed') && el?.dataset?.v) {
    const v = +el.dataset.v; if (!spectator(who)) C.want[who] = v;
    const m = minWant();
    if (m < v) {
      el.dataset.v = String(m); queueMicrotask(() => { el.dataset.v = String(v); }); // the handler reads it now; the button keeps its own speed
      if (!actor.v) { const p = Object.keys(C.want).find((x) => x !== C.me && C.want[x] === m); App.toast(`Velocità ${m}x`, `${esc(nameOf(p))} preferisce ${m}x: in co-op vale la velocità più bassa. Per toglierle il limite tocca «Limite ${m}x» nella barra co-op.`, ''); }
    }
    C.pausedBy = null; publish('host', true); return true;
  }
  if (name === 'pause' || name === 'ss-pause') {
    const L = liveObj();
    if (L && !L.paused) { C.pausedBy = who; if (actor.v) App.toast(`Pausa: ${esc(nameOf(who))}`, 'Il tuo compagno ha fermato il gioco.', ''); }
    else { if (actor.v && C.pausedBy) App.toast(`${esc(nameOf(who))} riprende`, '', ''); C.pausedBy = null; }
    publish('host', true); return true;
  }
  // team orders: one setting for both cars, so the other player is told who changed it
  if (name === 'orders' && el?.dataset?.o) {
    const lbl = ORDERS[el.dataset.o] || el.dataset.o;
    if (actor.v) App.toast('Ordini di scuderia', `${esc(nameOf(who))}: «${esc(lbl)}».`, '');
    else note('Ordini di scuderia', `${nameOf(C.me)}: «${lbl}».`);
    return true;
  }
  // the next phase while the partner has not said "Pronto"
  if (!actor.v && HOST_LED.has(name) && !(name === 'continue' && S()?.weekend)) { // "Torna al weekend" moves nothing on
    const g = [...C.guests.values()].find((x) => x.online && !C.ready[x.pid] && !spectator(x.pid));
    if (g) {
      App.confirm(`${esc(g.name)} non è ancora pronto/a`, 'Partire comunque? Il tuo compagno ti segue subito.', () => replay(name, el), 'Parti comunque');
      return false;
    }
  }
  if (actor.v || C.shared) return true;
  const key = name === 'radio' ? radioKey(el?.dataset?.id) : el?.dataset?.key;
  if (key && (KEYED.has(name) || name === 'radio')) {
    const o = ownerOf(key);
    if (o && o !== C.me) { App.toast(`Auto di ${esc(nameOf(o))}`, 'La comanda il tuo compagno dal suo schermo. Per dare ordini a tutte e due le auto attiva «Comandi condivisi» nel pannello co-op.', 'bad'); return false; }
  }
  return true;
}
// the host lifts the partner's speed limit
export function clearWants() {
  const who = Object.keys(C.want).filter((p) => p !== C.me);
  if (!who.length) return;
  for (const p of who) delete C.want[p];
  note('Limite di velocità tolto', `${nameOf(C.me)} ha tolto il limite di velocità: scegline uno nuovo quando vuoi.`);
  publish('host', true); paintBar();
}
function tick() {
  if (!C.on) return;
  const now = Date.now();
  const live = isLive();
  const anyOn = [...C.guests.values()].some((g) => g.online);
  const inApex = apexScreen(App.cur);
  // a new live session: the speed wishes and the pause of the last one are gone
  const L = liveObj();
  const lref = L ? (L.sim || L.ev || L) : null;
  if (lref !== C.liveRef) { C.liveRef = lref; if (lref && (Object.keys(C.want).length || C.pausedBy)) { C.want = {}; C.pausedBy = null; publish('host', true); } }
  // the career state is diffed (a JSON pass) once a second, every 2.5 s while live; not at all while the host
  // is in another game with nobody connected
  if ((inApex || anyOn) && now - C.lastPub > (live ? 2500 : 1000)) { C.lastPub = now; publish('host'); }
  if (L) { const m = minWant(); if (m < Infinity && L.speed > m && !L.paused) L.speed = m; if (L.paused === false && C.pausedBy) { C.pausedBy = null; publish('host', true); } }
  if (C.refreshPend && !busyNow()) refreshSoon();
  // offline guests leave the list after a while; seats restored after a reload that nobody claims, too
  for (const g of [...C.guests.values()]) if (!g.online && g.offSince && now - g.offSince > FORGET_MS) { forget(g.pid); persist(); publish('host', true); }
  if (now - C.bootAt > 60000) for (const p of Object.keys(C.seats)) if (p !== C.me && !C.guests.has(p)) { delete C.seats[p]; persist(); }
  // the screen stays on while the partner plays along (the link drops when a phone sleeps)
  setWakeHold('coop-host', anyOn);
  // back to the Baso Hub with the co-op on: offer to end it
  if (C.wasApex && !inApex && App.cur === 'launcher') {
    setTimeout(() => {
      if (!C.on || App.cur !== 'launcher' || document.querySelector('.modal-wrap')) return;
      App.confirm('Co-op ancora attiva', `${anyOn ? 'Il tuo compagno resta collegato e ti aspetta' : 'Il codice resta valido'} finché torni in Apex Dynasty. Vuoi terminarla?`, () => { stopCoop(); App.toast('Co-op terminata', '', ''); }, 'Termina co-op', true);
    }, 400);
  }
  C.wasApex = inApex;
  paintBar();
}

// ---------- host indicators ----------
// the partner's car on the host's race / session screen: a tag and the controls dimmed
function watchCars() {
  C.obs?.disconnect();
  let pend = false;
  const run = () => { pend = false; tagCars(); };
  C.obs = new MutationObserver(() => { if (!pend) { pend = true; requestAnimationFrame(run); } });
  C.obs.observe(document.getElementById('app') || document.body, { childList: true, subtree: true });
}
function tagCars() {
  if (!C.on || App.cur !== 'weekend') return;
  const own = ownMap();
  for (const [k, pid] of Object.entries(own)) {
    const mate = pid !== C.me && !C.shared;
    const label = `Auto di ${nameOf(pid)}`;
    for (const card of document.querySelectorAll('#side .ctrl-card, .ss-car, .ctrl-card')) {
      const has = card.matches(`[data-key="${CSS.escape(k)}"]`) || card.querySelector(`[data-key="${CSS.escape(k)}"]`);
      if (!has) continue;
      if (mate) { if (!card.classList.contains('coop-mate')) card.classList.add('coop-mate'); if (card.dataset.mate !== label) card.dataset.mate = label; }
      else if (card.classList.contains('coop-mate')) { card.classList.remove('coop-mate'); delete card.dataset.mate; }
    }
  }
}
export function paintBar() {
  if (!C.on) return;
  let el = document.getElementById('coop-bar');
  if (!el) { el = document.createElement('div'); el.id = 'coop-bar'; el.className = 'coop-bar host'; el.setAttribute('role', 'status'); el.addEventListener('click', (e) => { if (e.target.closest('[data-cb="open"]')) import('./panel.js').then((m) => m.openCoopPanel()); else if (e.target.closest('[data-cb="unlimit"]')) clearWants(); }); }
  const live = !!liveObj();
  // live screens: docked in the corner of the track view (the top bar is full of controls)
  const dock = (live && document.getElementById('race-view')) || document.body;
  if (el.parentNode !== dock) dock.appendChild(el);
  el.classList.toggle('docked', dock !== document.body);
  el.hidden = !apexScreen(App.cur); // only on Apex screens: never over another game of the hub
  if (el.hidden) return;
  const ps = players();
  const st = S();
  const chips = ps.map((p) => { const seat = st && p.online && p.seat >= 0 ? (C.shared ? 'condivise' : seatLabelOf(p.seat)) : ''; return `<span class="cb-p ${p.online ? '' : 'off'} ${p.host ? 'me' : ''}" title="${esc(p.host ? 'Tu' : p.name)}${seat ? ` · ${esc(seat)}` : ''}"><i class="cb-dot"></i><b>${esc(p.host ? 'Tu' : p.name)}</b>${seat ? `<em>${esc(seat)}</em>` : ''}${!p.host && C.ready[p.pid] ? `<span class="cb-ready">${icon('check', 'ico')} <span class="cb-rl">Compagno pronto</span></span>` : ''}</span>`; }).join('');
  const pause = live && liveObj()?.paused && C.pausedBy ? `<span class="cb-pause">${icon('pause', 'ico')} Pausa: ${esc(nameOf(C.pausedBy))}</span>` : '';
  // the partner's speed wish caps the game: always on show, and the host can lift it
  const m = minWant(); const lim = m < Infinity ? Object.keys(C.want).find((p) => p !== C.me && C.want[p] === m && online(p)) : null;
  const want = live && lim ? `<button class="cb-want" data-cb="unlimit" title="In co-op il gioco va alla velocità più bassa: tocca per togliere il limite">Limite ${m}x: ${esc(nameOf(lim))} <span aria-hidden="true">×</span></button>` : '';
  const html = `<button class="cb-open" data-cb="open" aria-label="Pannello co-op">${icon('users', 'ico')}<span>Co-op</span></button>${chips}${pause}${want}${!C.guests.size ? '<span class="cb-wait">In attesa del compagno…</span>' : ''}`;
  if (el.dataset.sig !== html) { el.dataset.sig = html; el.innerHTML = html; }
  el.classList.toggle('live', live);
}

// boot: a host window reloaded with the co-op on (sessionStorage) arms it again
export function rearmCoop() { if (ssGet(HOST_KEY)) startCoop(); }
