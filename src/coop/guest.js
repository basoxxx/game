// Apex co-op · guest side. Nothing is simulated here: the guest's window mirrors the host's career (setState of
// the host's state, kept in sync with deltas) and
//   - in live sessions shows the pit wall on the co-op link, with the commands of its own car only
//   - on the management screens runs the real screens on the mirror; every action's effect on the state is
//     sent to the host as a patch (diff against what the host last sent) and the host's answer is final
//   - never writes a save slot (G.remote), steps that move the game on (continue, to the race…) become "Pronto"
import { App } from '../app.js';
import { S, setState, setRemote, saveGame, listSaves, SLOTS } from '../engine/state.js';
import { createTransportViewer, normCode } from '../net/transport.js';
import { PITWALL_NET } from '../pitwall/link.js';
import { esc } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { flat, diff, apply, applyMap, keyOf, clash, syncInto } from './sync.js';
import { setWakeHold } from '../platform/wakelock.js';
import { myPid, myName, ssGet, ssSet, JOIN_KEY, MANAGE, SKIP, KEYED, DEC, phaseOf, waitLabel, hostLedScreen } from './common.js';
import '../styles/coop.css';

const HOST_LED = new Set(['continue', 'to-race', 'to-quali', 'ss-next', 'finish-race', 'sim-end', 'ss-simulate', 'ss-simq', 'exit']);
const DROP_MS = 7000; // the host is gone when the link stays down this long

const GS = {
  on: false, link: null, code: null, local: false, pid: null, name: '', status: { state: 'off' },
  rev: 0, sid: null, map: new Map(), n: 0, pending: new Map(), meta: null, phase: null, lastMsg: 0,
  pw: { meta: null, state: null, evt: [] }, nav: false, flushT: 0, dogT: 0, downSince: 0, dropOpen: false, dropSnooze: 0,
  needFull: false, hadState: false, refreshT: 0, refreshPend: false, ended: false, acted: false,
};
export const coopGuest = GS;
export const guestOn = () => GS.on;
export function releaseHeld() { GS.hold = false; const q = GS.held || []; GS.held = []; for (const m of q) onMessage(m); }
window.__apexCoop = { ...(window.__apexCoop || {}), guest: GS, releaseHeld, flush: () => flush() };

export function joinCoop(code, name) {
  if (GS.on) leaveCoop(false);
  const local = !code || /^local$/i.test(code);
  GS.code = local ? null : normCode(code); GS.local = local;
  GS.pid = myPid(); GS.name = (name || myName() || 'Ospite').slice(0, 24);
  if (name && !local) myName(name); // same computer: the name box is shared with the host's window
  GS.on = true; GS.ended = false; GS.rev = 0; GS.sid = null; GS.map = new Map(); GS.pending.clear(); GS.meta = null; GS.phase = null; GS.hadState = false;
  GS.lastMsg = 0; GS.downSince = Date.now(); GS.dropOpen = false;
  window.__apexCoopGuest = true;
  setRemote(true); setState(null);
  ssSet(JOIN_KEY, { code: GS.code || 'local', name: GS.name });
  try { const u = new URL(location.href); u.searchParams.delete('pitwall'); u.searchParams.delete('game'); u.searchParams.set('coop', GS.code || 'local'); history.replaceState(null, '', u.href); } catch { /* */ }
  GS.link = createTransportViewer(GS.code, {
    ...PITWALL_NET, local, name: GS.name,
    hello: () => ({ coop: { pid: GS.pid, name: GS.name } }),
    onMessage, onStatus,
  });
  GS.status = GS.link.status;
  App.guard = guard; App.goGuard = goGuard; App.coopDecNote = decNote;
  // only the edits that follow a real action of the player can be "not applied" (a toast): the rest are silent
  App.afterEvent = () => { GS.acted = true; queueFlush(); };
  document.removeEventListener('focusout', onFocusOut); document.addEventListener('focusout', onFocusOut);
  setWakeHold('coop-guest', true); // a phone that sleeps drops the link
  clearInterval(GS.flushT); GS.flushT = setInterval(flush, 1000);
  clearInterval(GS.dogT); GS.dogT = setInterval(watchdog, 1000);
  paintBar();
  goSafe('coop');
}
export function leaveCoop(toLauncher = true) {
  if (!GS.on) return;
  GS.on = false;
  try { GS.link?.close(); } catch { /* */ }
  unhook();
  setRemote(false); setState(null);
  ssSet(JOIN_KEY, null);
  try { const u = new URL(location.href); u.searchParams.delete('coop'); history.replaceState(null, '', u.href); } catch { /* */ }
  document.getElementById('coop-bar')?.remove();
  App.closeModal(true);
  if (toLauncher) App.go('launcher');
}
function unhook() {
  GS.link = null; clearInterval(GS.flushT); clearInterval(GS.dogT); clearTimeout(GS.refreshT); GS.refreshPend = false;
  App.guard = null; App.goGuard = null; App.afterEvent = null; App.coopDecNote = null;
  window.__apexCoopGuest = false;
  document.removeEventListener('focusout', onFocusOut);
  setWakeHold('coop-guest', false);
}
function goSafe(id, params = {}) { GS.nav = true; try { App.go(id, params); } finally { GS.nav = false; } }

// ---------- link ----------
function onStatus(s) {
  const was = GS.status.state; GS.status = s;
  if (s.state === 'live' && was !== 'live') { GS.link?.sendRaw({ t: 'cq' }); GS.needFull = true; }
  import('../screens/pitwall.js').then((m) => m.pitwallStatus(s)).catch(() => {});
  paintBar(); if (App.cur === 'coop') repaintCoop();
}
function onMessage(m) {
  if (GS.hold) { (GS.held ||= []).push(m); return; } // tests: hold the host's messages to stage a conflict
  GS.lastMsg = Date.now();
  if (!m || typeof m !== 'object') return;
  if (m.t === 'cs') { onState(m); return; }
  if (m.t === 'ca') {
    const p = GS.pending.get(m.n); GS.pending.delete(m.n);
    if (!m.ok && p?.user) App.toast('Azione non applicata, riprova', m.why === 'live' ? 'Durante una sessione dal vivo la gestione della squadra è ferma.' : m.why === 'conflict' ? 'L’host ha cambiato la stessa cosa nello stesso momento: ecco la versione aggiornata.' : 'La partita è cambiata nel frattempo.', 'bad');
    return;
  }
  if (m.t === 'cx') { GS.ended = true; endedModal(); return; }
  if (m.t === 'cn') { App.toast(esc(String(m.title || '').slice(0, 80)), esc(String(m.text || '').slice(0, 240)), m.kind === 'good' || m.kind === 'bad' ? m.kind : ''); return; }
  if (m.t === 'meta') GS.pw.meta = m;
  else if (m.t === 'state') GS.pw.state = m;
  else if (m.t === 'evt') { GS.pw.evt.push(...(m.list || [])); if (GS.pw.evt.length > 60) GS.pw.evt.splice(0, GS.pw.evt.length - 60); }
  if (['meta', 'state', 'evt', 'ack', 'tab'].includes(m.t) && App.cur === 'pitwall') import('../screens/pitwall.js').then((p) => p.pitwallFeed(m)).catch(() => {});
}
function onState(m) {
  let changed = false;
  if (m.full) {
    const st = m.st || null;
    if (!st) { setState(null); GS.sid = m.sid || null; }
    else if (!S() || m.sid !== GS.sid) { setState(st); GS.sid = m.sid; }
    else syncInto(S(), st);
    GS.rev = m.rev; GS.map = flat(S(), SKIP); GS.pending.clear(); GS.needFull = false; GS.hadState = !!st;
    changed = true;
  } else if ((m.set || m.del) && S()) {
    if (m.sid !== GS.sid || m.rev !== GS.rev + 1) { if (!GS.needFull) { GS.needFull = true; GS.link?.sendRaw({ t: 'cq' }); } }
    else {
      // our own edits still on the way keep their value until the host has answered them
      const mine = [...GS.pending.values()].flatMap((p) => p.keys);
      const keep = (p) => !mine.some((k) => clash(k, keyOf(p)));
      const set = (m.set || []).filter((x) => keep(x[0])); const del = (m.del || []).filter(keep);
      apply(S(), set, del);
      applyMap(GS.map, set.filter((x) => !SKIP.has(x[0][0])), del.filter((p) => !SKIP.has(p[0])));
      GS.rev = m.rev; changed = set.length + del.length > 0;
    }
  } else if (m.rev != null && m.sid === GS.sid && m.rev > GS.rev && !m.set && !m.del) { if (!GS.needFull) { GS.needFull = true; GS.link?.sendRaw({ t: 'cq' }); } }
  GS.meta = { cur: m.cur, params: m.params || {}, live: !!m.live, coop: m.coop || null };
  if (GS.readyWant && GS.meta.coop?.ready) { // our "Pronto" still on the way: keep showing it
    if (Date.now() - GS.readyWant.at < 3000 && !!GS.meta.coop.ready[GS.pid] !== GS.readyWant.v) GS.meta.coop.ready = { ...GS.meta.coop.ready, [GS.pid]: GS.readyWant.v };
    else GS.readyWant = null;
  }
  if (changed) decClosed();
  route(changed);
  paintBar();
}

// ---------- where the guest is ----------
function route(changed) {
  const st = S(); const ph = phaseOf(GS.meta, st);
  const moved = ph !== GS.phase;
  GS.phase = ph;
  if (moved) {
    if (ph === 'live') goPitwall();
    else if (ph === 'results') goSafe('results', { idx: GS.meta.params?.idx });
    else if (ph === 'plan') goSafe('weekend');
    else if (ph === 'manage') { if (!MANAGE.has(App.cur)) goSafe('hub'); else refreshSoon(); }
    else goSafe('coop');
    return;
  }
  if (ph === 'live' && App.cur !== 'pitwall') { goPitwall(); return; }
  if (ph === 'wait' && App.cur !== 'coop') { goSafe('coop'); return; }
  if (App.cur === 'coop') { repaintCoop(); return; }
  if (changed && (MANAGE.has(App.cur) || (App.cur === 'weekend' && ph === 'plan'))) refreshSoon();
}
function goPitwall() {
  goSafe('pitwall', {
    coop: 1, link: GS.link, pid: GS.pid, code: GS.code,
    api: {
      mounted() { import('../screens/pitwall.js').then((p) => { if (GS.pw.meta) p.pitwallFeed(GS.pw.meta); if (GS.pw.state) p.pitwallFeed(GS.pw.state); if (GS.pw.evt.length) p.pitwallFeed({ t: 'evt', list: GS.pw.evt.slice() }); p.pitwallStatus(GS.status); }); },
      ready: () => sendReady(),
      leave: () => askLeave(),
      panel: () => import('./panel.js').then((m) => m.openCoopPanel()),
    },
  });
}
// redraw after a host change, never under the player's hands: while a window is open or a field has the focus it
// waits (the flush timer and focusout try again, for as long as it takes)
const busyNow = () => !!(document.querySelector('.modal-wrap, .tour-mask, .load-screen') || document.activeElement?.matches?.('input, textarea, select'));
function refreshSoon() {
  clearTimeout(GS.refreshT); GS.refreshPend = false;
  if (App.cur === 'results' || App.cur === 'pitwall' || App.cur === 'coop') return;
  if (busyNow()) { GS.refreshPend = true; return; }
  try { App.refresh(); } catch (e) { console.warn(e); }
}
function onFocusOut() { if (GS.refreshPend) { clearTimeout(GS.refreshT); GS.refreshT = setTimeout(() => { if (GS.refreshPend) refreshSoon(); }, 60); } }
// a decision window (tech / paddock / dynasty) answered on the host's screen: close ours and say so
function decClosed() {
  const st = S(); if (!st) return;
  const c = GS.meta?.coop; const host = c?.names?.[c.host] || 'L’host';
  for (const [k, cls] of DEC) {
    const w = document.querySelector(`.modal-wrap .modal.${cls}`);
    if (!w || st[k]) continue;
    App.closeModal(true);
    App.toast(`${esc(host)} ha scelto`, esc(w.querySelector('h2')?.textContent || 'Decisione'), 'good');
  }
}
function decNote() {
  const c = GS.meta?.coop; const host = c?.names?.[c.host] || 'l’host';
  return `<div class="coop-decnote">${icon('users', 'ico')} La vede anche ${esc(host)}: vale la prima risposta.</div>`;
}
export function repaintCoop() {
  if (App.cur !== 'coop') return;
  if (document.activeElement?.matches?.('input, textarea, select') && document.querySelector('.coop-join')) return;
  try { App.refresh(); } catch (e) { console.warn(e); }
}

// ---------- edits on the mirror -> host ----------
function queueFlush() { if (GS.qf) return; GS.qf = true; queueMicrotask(() => { GS.qf = false; flush(); }); }
function flush() {
  if (GS.refreshPend && !busyNow()) refreshSoon();
  if (!GS.on || !S() || !GS.sid || GS.meta?.live || GS.needFull || GS.status.state !== 'live') return;
  const user = GS.acted; GS.acted = false;
  const d = diff(GS.map, S(), SKIP);
  if (!d.set.length && !d.del.length) return;
  const n = ++GS.n;
  GS.pending.set(n, { user, keys: [...d.set.map((x) => keyOf(x[0])), ...d.del.map(keyOf)] });
  GS.map = d.map;
  GS.link.sendRaw({ t: 'cp', n, base: GS.rev, sid: GS.sid, set: d.set, del: d.del });
}
// "Pronto": v true from every step that would move the game on (it never takes the flag away), no v = the
// Pronto button itself, which toggles
export const isReady = () => !!GS.meta?.coop?.ready?.[GS.pid];
export function sendReady(v) {
  const was = isReady();
  const on = typeof v === 'boolean' ? v : !was;
  GS.link?.sendRaw({ t: 'cr', k: 'ready', v: on });
  GS.readyWant = { v: on, at: Date.now() };
  if (GS.meta?.coop) GS.meta.coop.ready = { ...(GS.meta.coop.ready || {}), [GS.pid]: on };
  if (on && was) App.toast('Sei già pronto', 'È l’host a far partire la prossima fase.', '');
  else App.toast(on ? 'Sei pronto' : 'Non più pronto', on ? 'L’host vede «Compagno pronto»: è lui a far partire la prossima fase.' : '', on ? 'good' : '');
  paintBar();
  if (App.cur === 'coop') repaintCoop();
  return on;
}

// ---------- guards ----------
function guard(name, el, type) {
  if (!GS.on) return true;
  if (name === 'continue' && type === 'key') return false; // Enter on a management screen: not a "Pronto"

  // the strategy screen before the race: only my car's plan
  const key = el?.dataset?.key; const c = GS.meta?.coop;
  if (key && KEYED.has(name) && c && !c.shared && c.own?.[key] && c.own[key] !== GS.pid) {
    App.toast(`Auto di ${esc(c.names?.[c.own[key]] || 'host')}`, 'La gestisce il tuo compagno: tu pensi alla tua auto.', 'bad'); return false;
  }
  if (HOST_LED.has(name)) { sendReady(true); return false; }
  if (name === 'quick-save') { App.toast('Salva l’host', 'In co-op la partita è salvata sul computer dell’host.', ''); return false; }
  if (name === 'to-menu') { askLeave(); return false; }
  if (name === 'done' && App.cur === 'results') { if (S()?.quick || !GS.meta || phaseOf(GS.meta, S()) === 'results') sendReady(true); if (S()?.quick) return false; }
  return true;
}
function goGuard(id) {
  if (!GS.on || GS.nav) return true;
  const st = S(); const ph = phaseOf(GS.meta, st);
  if (id === 'coop' || id === 'howto' || id === 'settings') return true;
  if (MANAGE.has(id) && st && !st.quick && ph !== 'live') return true;
  if (id === 'pitwall' && ph === 'live') return true;
  if (id === 'launcher' || id === 'menu' || id === 'intro') { askLeave(); return false; }
  App.toast('Lo decide l’host', 'In co-op è l’host a far avanzare la partita: premi «Pronto» per dirgli che ci sei.', '');
  return false;
}
export function askLeave() {
  App.confirm('Uscire dalla co-op?', 'La partita continua sul computer dell’host. Puoi rientrare con lo stesso codice.', () => leaveCoop(true), 'Esci', true);
}

// ---------- host gone ----------
function watchdog() {
  if (!GS.on || GS.ended) return;
  const up = GS.status.state === 'live' && Date.now() - GS.lastMsg < 15000;
  if (up) { GS.downSince = 0; if (GS.dropOpen) { GS.dropOpen = false; if (document.querySelector('.coop-drop')) App.closeModal(); App.toast('Host di nuovo collegato', 'Si riprende da dove eravate.', 'good'); } return; }
  if (!GS.downSince) GS.downSince = Date.now();
  if (!GS.hadState && !GS.lastMsg) return; // never connected: the join screen shows the status
  if (!GS.dropOpen && Date.now() - GS.downSince > DROP_MS && Date.now() > GS.dropSnooze) dropModal();
}
function copyAllowed() { const st = S(); return !!st && !st.quick && !st.challenge && !st.ironman; }
function dropModal() {
  GS.dropOpen = true;
  const st = S();
  const why = !st ? 'Non c’è ancora una partita da salvare.' : st.quick ? 'Una gara rapida non si salva.' : st.ironman ? 'Carriera Ironman: un solo salvataggio, quello dell’host.' : '';
  App.modal(`<div class="coop-drop"><div class="coop-ic bad">${icon('alert')}</div>
    <div class="tiny upper muted" style="letter-spacing:.28em">Co-op</div><h2>Host disconnesso</h2>
    <p class="muted">Il computer dell’host non risponde. Può essere una pausa della rete o la finestra chiusa: se torna, riprendete da dove eravate.</p>
    <div class="coop-drop-acts">
      <button class="btn primary" data-a="cd-wait">${icon('hourglass')} Aspetta l’host</button>
      <button class="btn" data-a="cd-copy" ${copyAllowed() ? '' : 'disabled'}>${icon('save')} Salva una copia e continua da solo</button>
      <button class="btn ghost" data-a="cd-leave">${icon('logout')} Esci</button>
    </div>${why ? `<p class="tiny muted mt8">${esc(why)}</p>` : ''}</div>`, {
    'cd-wait'() { GS.dropOpen = false; GS.dropSnooze = Date.now() + 30000; App.closeModal(); App.toast('In attesa dell’host', 'Ti avviso se non torna.', ''); },
    'cd-copy'() { if (copyAllowed()) slotPicker(); },
    'cd-leave'() { GS.dropOpen = false; leaveCoop(true); },
  }, 'coop-modal locked');
}
function slotPicker() {
  const saves = listSaves();
  App.modal(`<div class="coop-drop"><div class="tiny upper muted" style="letter-spacing:.28em">Copia della carriera</div><h2>Dove la salvo?</h2>
    <p class="muted small">La copia diventa una tua carriera in solitario su questo dispositivo. La carriera dell’host resta sul suo computer.</p>
    <div class="coop-slots">${SLOTS.map((k) => { const s = saves.find((x) => x.slot === k); return `<button class="btn ${s?.empty ? '' : 'ghost'}" data-a="cd-slot" data-slot="${k}">${icon('save')} Slot ${k} · ${s?.empty ? 'vuoto' : `${esc(s.team || '')} (sovrascrivi)`}</button>`; }).join('')}</div>
    <div class="row mt16" style="justify-content:flex-end"><button class="btn ghost" data-a="cd-back">Indietro</button></div></div>`, {
    'cd-slot'(el) {
      const k = +el.dataset.slot; const s = saves.find((x) => x.slot === k);
      if (!s || s.empty) { saveCopy(k); return; }
      App.modal(`<div class="coop-drop"><h2>Sovrascrivere lo slot ${k}?</h2><p class="muted">Contiene la carriera di ${esc(s.team || 'un’altra squadra')}: la perdi e al suo posto c’è la copia della co-op.</p>
        <div class="row mt16" style="justify-content:flex-end;gap:8px"><button class="btn ghost" data-a="cd-pick">Indietro</button><button class="btn danger" data-a="cd-ovr">Sovrascrivi</button></div></div>`,
      { 'cd-pick'() { slotPicker(); }, 'cd-ovr'() { saveCopy(k); } }, 'coop-modal locked');
    },
    'cd-back'() { GS.dropOpen = false; dropModal(); },
  }, 'coop-modal locked');
}
export function saveCopy(slot) {
  const st = S(); if (!st || !copyAllowed()) return false;
  GS.on = false;
  try { GS.link?.close(); } catch { /* */ }
  unhook();
  setRemote(false); ssSet(JOIN_KEY, null);
  try { const u = new URL(location.href); u.searchParams.delete('coop'); history.replaceState(null, '', u.href); } catch { /* */ }
  document.getElementById('coop-bar')?.remove();
  delete st.weekend?.live;
  const ok = saveGame(slot);
  App.closeModal(true);
  App.toast(ok ? 'Copia salvata' : 'Salvataggio non riuscito', ok ? `Slot ${slot}: continui da solo.` : '', ok ? 'good' : 'bad');
  App.go('hub');
  return ok;
}
function endedModal() {
  App.modal(`<div class="coop-drop"><div class="coop-ic">${icon('users')}</div><h2>Co-op terminata</h2><p class="muted">L’host ha chiuso la sessione co-op.</p>
    <div class="row mt16" style="justify-content:flex-end"><button class="btn primary" data-a="cd-leave">Torna al Baso Hub</button></div></div>`, { 'cd-leave'() { leaveCoop(true); } }, 'coop-modal locked');
}

// ---------- the guest's bar ----------
export function paintBar() {
  if (!GS.on) return;
  let el = document.getElementById('coop-bar');
  if (!el) { el = document.createElement('div'); el.id = 'coop-bar'; el.className = 'coop-bar guest'; el.setAttribute('role', 'status'); document.body.appendChild(el); el.addEventListener('click', (e) => { if (e.target.closest('[data-cb="open"]')) import('./panel.js').then((m) => m.openCoopPanel()); else if (e.target.closest('[data-cb="ready"]')) sendReady(); }); }
  const c = GS.meta?.coop; const st = S();
  const up = GS.status.state === 'live';
  const host = c?.names?.[c.host] || 'Host';
  const car = c ? Object.entries(c.own || {}).find(([, p]) => p === GS.pid)?.[0] : null;
  const seat = c?.seats?.[GS.pid];
  const ready = !!c?.ready?.[GS.pid];
  const html = `<button class="cb-open" data-cb="open" aria-label="Pannello co-op">${icon('users', 'ico')}<span>Co-op</span></button>
    <span class="cb-p ${up ? '' : 'off'}"><i class="cb-dot"></i><b>${esc(host)}</b><em>host</em></span>
    <span class="cb-p me"><i class="cb-dot"></i><b>Tu</b>${st && seat != null ? `<em>${c?.shared ? 'comandi condivisi' : seat >= 0 ? `Auto ${seat + 1}` : 'spettatore'}</em>` : ''}</span>
    ${!up ? `<span class="cb-wait">${esc(GS.status.state === 'error' ? 'Non collegato' : 'Collegamento…')}</span>` : c?.hidden ? '<span class="cb-wait">Host in secondo piano</span>' : ''}
    ${GS.meta && !GS.meta.live && (phaseOf(GS.meta, st) !== 'manage' || hostLedScreen(GS.meta)) ? `<button class="cb-readyb ${ready ? 'on' : ''}" data-cb="ready">${icon('check', 'ico')} ${ready ? 'Pronto!' : 'Pronto'}</button>` : ''}`;
  if (el.dataset.sig !== html) { el.dataset.sig = html; el.innerHTML = html; }
  el.classList.toggle('live', !!GS.meta?.live); el.dataset.car = car || '';
  // the pit wall has its own co-op header and the wait screen says it all: no floating bar there
  el.hidden = App.cur === 'pitwall' || App.cur === 'coop';
}
export function guestInfo() { return { ...GS, waitLabel: waitLabel(GS.meta, S()) }; }

// boot: ?coop=CODE|local (a link, a QR, or a reload of the guest's window)
export function resumeFromUrl() {
  const q = new URLSearchParams(location.search).get('coop');
  if (q == null) return false;
  const saved = ssGet(JOIN_KEY);
  const name = saved?.name || (q && !/^local$/i.test(q) ? myName() : '');
  if (!name) return false; // the join screen asks for a name first (a window on the host's computer would get the host's)
  joinCoop(q || 'local', name);
  return true;
}
