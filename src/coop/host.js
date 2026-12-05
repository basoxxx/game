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
import { flat, diff, apply, keyOf, clash } from './sync.js';
import { myPid, myName, ssGet, ssSet, HOST_KEY, MANAGE, KEYED, phaseOf } from './common.js';
import '../styles/coop.css';

const CODE_KEY = 'apex_pitwall_code';
const CMD_KEYED = new Set(['pit', 'pitsel', 'mode', 'ers', 'eng', 'auto', 'rs-lift', 'rs-accept', 'ss-go', 'ss-callin', 'ss-abort']);

const C = {
  on: false, me: null, seats: {}, shared: false, guests: new Map(), // pid -> { pid, name, vid, online, via }
  rev: 0, sid: null, ref: null, map: new Map(), hist: [], want: {}, pausedBy: null, ready: {},
  timer: 0, off: null, sig: '', phase: '', lastMeta: 0, refreshT: 0, obs: null, queued: false,
};
export const coopHost = C;
export function coopOn() { return C.on; }
window.__apexCoop = { ...(window.__apexCoop || {}), host: C, publish: (...a) => publish(...a), ownMap: () => ownMap() };

// ---------- seats ----------
function seatCount() { const st = S(); return Math.max(1, CATEGORIES[st?.category]?.cars || 2); }
function nameOf(pid) { return pid === C.me ? (myName() || 'Host') : C.guests.get(pid)?.name || 'Ospite'; }
const online = (pid) => pid === C.me || !!C.guests.get(pid)?.online;
function ownMap() {
  const st = S(); if (!st) return {};
  const o = {};
  for (const [pid, i] of Object.entries(C.seats)) if (i != null && i >= 0 && online(pid)) o[`${st.playerTeam}#${i}`] = pid;
  return o;
}
// the human who drives this car: null = free / ours / shared
function ownerOf(key) { if (C.shared || !key) return null; return ownMap()[key] || null; }
function seatGuest(pid) {
  if (C.seats[pid] != null) return;
  const used = new Set(Object.values(C.seats));
  for (let i = 0; i < seatCount(); i++) if (!used.has(i)) { C.seats[pid] = i; return; }
  C.seats[pid] = -1; // spectator
}
export function setSeat(pid, i) {
  i = +i;
  const other = Object.keys(C.seats).find((p) => p !== pid && C.seats[p] === i);
  if (other) C.seats[other] = C.seats[pid] ?? -1;
  C.seats[pid] = i; persist(); publish('host', true); paintBar();
}
export function swapSeats() {
  const ps = Object.keys(C.seats).filter((p) => p === C.me || C.guests.has(p));
  if (ps.length < 2) return;
  const [a, b] = ps; const t = C.seats[a]; C.seats[a] = C.seats[b]; C.seats[b] = t; persist(); publish('host', true); paintBar();
}
export function setShared(v) { C.shared = !!v; persist(); publish('host', true); paintBar(); }
export function players() {
  const out = [{ pid: C.me, name: nameOf(C.me), host: true, online: true, seat: C.seats[C.me] ?? -1 }];
  for (const g of C.guests.values()) out.push({ pid: g.pid, name: g.name, host: false, online: g.online, via: g.via, seat: C.seats[g.pid] ?? -1 });
  return out;
}
function persist() { if (C.on) ssSet(HOST_KEY, { seats: C.seats, shared: C.shared, code: pitwallHost()?.code || null }); }

// ---------- start / stop ----------
export function startCoop() {
  if (C.on) return pitwallHost();
  const saved = ssGet(HOST_KEY) || {};
  C.on = true; C.me = myPid(); C.seats = { ...(saved.seats || {}) }; C.shared = !!saved.shared;
  if (C.seats[C.me] == null) C.seats[C.me] = 0;
  const H = startHost();
  let code = saved.code || null; try { code ||= localStorage.getItem(CODE_KEY); } catch { /* */ }
  if (!/^[A-Z0-9]{6}$/.test(code || '')) code = null;
  if (H.remote.state === 'off') H.startRemote(code || undefined);
  setCoopHooks({ onMsg, filterCommand, extendSnap });
  App.guard = guard;
  App.afterEvent = () => { if (C.queued) return; C.queued = true; queueMicrotask(() => { C.queued = false; publish('host'); }); };
  decHooks.owner = (it) => { const o = ownerOf(it?.focus); return o && o !== C.me ? nameOf(o) : null; };
  decHooks.remote = () => !!actor.v;
  decHooks.refused = (n) => App.toast(`Decide ${esc(n)}`, 'È una chiamata per l’auto del tuo compagno: risponde dal suo schermo.', '');
  C.off?.(); C.off = onPitwall(({ viewers, remote }) => { syncGuests(viewers); if (remote?.code) persist(); paintBar(); });
  clearInterval(C.timer); C.timer = setInterval(tick, 300);
  C.ref = null; publish('host');
  watchCars();
  persist(); paintBar();
  return H;
}
export function stopCoop() {
  if (!C.on) return;
  for (const g of C.guests.values()) if (g.vid) pitwallHost()?.send(g.vid, { t: 'cx' });
  C.on = false; clearInterval(C.timer); C.off?.(); C.off = null;
  setCoopHooks({}); App.guard = null; App.afterEvent = null; decHooks.owner = null; decHooks.remote = null; decHooks.refused = null;
  C.obs?.disconnect(); C.obs = null;
  C.guests.clear(); C.want = {}; C.pausedBy = null; C.ready = {};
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
    Object.assign(g, { name: String(c.name || 'Ospite').slice(0, 24), vid: v.id, online: true, via: v.via });
    if (fresh) {
      seatGuest(c.pid); persist();
      App.toast(`${esc(g.name)} è in co-op`, C.seats[c.pid] >= 0 ? `Guida l’${seatLabelOf(C.seats[c.pid])}.` : 'Le auto sono già assegnate: guarda da spettatore.', 'good');
      sendFull(g); publish('host', true);
    }
  }
  for (const g of C.guests.values()) if (g.online && !seen.has(g.pid)) {
    g.online = false; delete C.want[g.pid];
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
    shared: C.shared, want: { ...C.want }, pausedBy: C.pausedBy, ready: { ...C.ready }, host: C.me, seats: { ...C.seats } };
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
    C.ready = {};
    for (const g of guestsOnline()) sendFull(g);
    C.sig = metaSig(); C.lastMeta = Date.now();
    return;
  }
  const d = st ? diff(C.map, st) : { set: [], del: [] };
  const sig = metaSig();
  if (sig !== C.sig) { const ph = phaseOf(meta(), st); if (ph !== C.phase) { C.phase = ph; C.ready = {}; } }
  if (d.set.length || d.del.length) {
    C.rev++; C.map = d.map;
    C.hist.push({ rev: C.rev, by, keys: [...d.set.map((x) => keyOf(x[0])), ...d.del.map(keyOf)] });
    if (C.hist.length > 60) C.hist.splice(0, C.hist.length - 60);
    toGuests({ t: 'cs', rev: C.rev, sid: C.sid, set: d.set, del: d.del, ...meta() });
  } else if (force || sig !== C.sig || Date.now() - C.lastMeta > 2000) {
    toGuests({ t: 'cs', rev: C.rev, sid: C.sid, ...meta() });
  } else return;
  C.sig = metaSig(); C.lastMeta = Date.now();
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
    C.ready[G2.pid] = !C.ready[G2.pid];
    if (C.ready[G2.pid]) App.toast('Compagno pronto', `${esc(G2.name)} è pronto: quando vuoi, vai avanti.`, 'good');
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
// redraw the host's screen after a guest edit, without breaking what the host is doing
function refreshSoon(tries = 0) {
  clearTimeout(C.refreshT);
  const st = S(); const w = st?.weekend;
  const can = MANAGE.has(App.cur) || (App.cur === 'weekend' && w?.phase === 'quali' && w.quali && !isLive());
  if (!can) return;
  const busy = document.querySelector('.modal-wrap, .tour-mask, .load-screen') || document.activeElement?.matches?.('input, textarea, select');
  if (busy) { if (tries < 40) C.refreshT = setTimeout(() => refreshSoon(tries + 1), 500); return; }
  try { App.refresh(); } catch (e) { console.warn(e); }
}

// ---------- live sessions ----------
function liveObj() {
  const R = window.__race, P = window.__sess, X = window.__rx;
  if (App.cur === 'weekend' && R?.sim && R.raf) return R;
  if (App.cur === 'weekend' && P?.sim && P.raf) return P;
  if (App.cur === 'rally' && X?.ev && X.raf) return X;
  return null;
}
function minWant() { let m = Infinity; for (const [p, v] of Object.entries(C.want)) if (online(p) && v > 0) m = Math.min(m, v); return m; }
function filterCommand(a, d, v) {
  if (!C.on || !v?.coop?.pid) return null; // a plain pit wall screen: unchanged
  const pid = v.coop.pid;
  if (C.shared) return null;
  if ((C.seats[pid] ?? -1) < 0 && (CMD_KEYED.has(a) || a === 'dec')) return { ok: false, msg: 'Sei spettatore: l’host non ti ha assegnato un’auto' };
  if (CMD_KEYED.has(a)) { const o = ownerOf(d.key); if (o && o !== pid) return { ok: false, msg: `È l’auto di ${nameOf(o)}` }; }
  if (a === 'dec') {
    const h = liveObj()?.hub; const it = h?.items?.find((x) => String(x.id) === String(d.id));
    const o = ownerOf(it?.focus); if (o && o !== pid) return { ok: false, msg: `Questa decisione spetta a ${nameOf(o)}` };
  }
  return null;
}
function extendSnap(s) { s.coop = info(); }

// App.guard on the host: the partner's car, speed wishes, who paused
function guard(name, el) {
  if (!C.on) return true;
  const who = actor.v?.coop?.pid || C.me;
  if ((name === 'speed' || name === 'ss-speed') && el?.dataset?.v) {
    const v = +el.dataset.v; C.want[who] = v;
    const m = minWant();
    if (m < v) {
      el.dataset.v = String(m); queueMicrotask(() => { el.dataset.v = String(v); }); // the handler reads it now; the button keeps its own speed
      if (!actor.v) { const p = Object.keys(C.want).find((x) => x !== C.me && C.want[x] === m); App.toast(`Velocità ${m}x`, `${esc(nameOf(p))} preferisce ${m}x: in co-op vale la velocità più bassa.`, ''); }
    }
    C.pausedBy = null; publish('host', true); return true;
  }
  if (name === 'pause' || name === 'ss-pause') {
    const L = liveObj();
    if (L && !L.paused) { C.pausedBy = who; if (actor.v) App.toast(`Pausa: ${esc(nameOf(who))}`, 'Il tuo compagno ha fermato il gioco.', ''); }
    else { if (actor.v && C.pausedBy) App.toast(`${esc(nameOf(who))} riprende`, '', ''); C.pausedBy = null; }
    publish('host', true); return true;
  }
  if (actor.v || C.shared) return true;
  const key = el?.dataset?.key;
  if (key && KEYED.has(name)) {
    const o = ownerOf(key);
    if (o && o !== C.me) { App.toast(`Auto di ${esc(nameOf(o))}`, 'La comanda il tuo compagno dal suo schermo. Per dare ordini a tutte e due le auto attiva «Comandi condivisi» nel pannello co-op.', 'bad'); return false; }
  }
  return true;
}
function tick() {
  if (!C.on) return;
  const live = isLive();
  // while live the career state barely moves: publish less often
  if (!live || Date.now() - C.lastMeta > 2500) publish('host');
  const L = liveObj();
  if (L) { const m = minWant(); if (m < Infinity && L.speed > m && !L.paused) L.speed = m; if (L.paused === false && C.pausedBy) { C.pausedBy = null; publish('host', true); } }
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
  if (!el) { el = document.createElement('div'); el.id = 'coop-bar'; el.className = 'coop-bar host'; el.setAttribute('role', 'status'); el.addEventListener('click', (e) => { if (e.target.closest('[data-cb="open"]')) import('./panel.js').then((m) => m.openCoopPanel()); }); }
  const live = !!liveObj();
  // live screens: docked in the corner of the track view (the top bar is full of controls)
  const dock = (live && document.getElementById('race-view')) || document.body;
  if (el.parentNode !== dock) dock.appendChild(el);
  el.classList.toggle('docked', dock !== document.body);
  const ps = players();
  const st = S();
  const chips = ps.map((p) => `<span class="cb-p ${p.online ? '' : 'off'} ${p.host ? 'me' : ''}"><i class="cb-dot"></i><b>${esc(p.host ? 'Tu' : p.name)}</b>${st && p.seat >= 0 ? `<em>${C.shared ? 'condivise' : esc(seatLabelOf(p.seat))}</em>` : ''}${!p.host && C.ready[p.pid] ? `<span class="cb-ready">${icon('check', 'ico')} Compagno pronto</span>` : ''}</span>`).join('');
  const pause = live && liveObj()?.paused && C.pausedBy ? `<span class="cb-pause">${icon('pause', 'ico')} Pausa: ${esc(nameOf(C.pausedBy))}</span>` : '';
  const g = [...C.guests.values()].find((x) => x.online);
  const want = live && g && C.want[g.pid] ? `<span class="cb-want" title="In co-op il gioco va alla velocità più bassa">${esc(g.name)}: ${C.want[g.pid]}x</span>` : '';
  const html = `<button class="cb-open" data-cb="open" aria-label="Pannello co-op">${icon('users', 'ico')}<span>Co-op</span></button>${chips}${pause}${want}${!C.guests.size ? '<span class="cb-wait">In attesa del compagno…</span>' : ''}`;
  if (el.dataset.sig !== html) { el.dataset.sig = html; el.innerHTML = html; }
  el.classList.toggle('live', live);
}

// boot: a host window reloaded with the co-op on (sessionStorage) arms it again
export function rearmCoop() { if (ssGet(HOST_KEY)) startCoop(); }
