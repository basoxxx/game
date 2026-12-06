// Apex co-op · shared bits of host and guest: identity, screen classes, wording.
//   A co-op session is the Muretto box link (src/pitwall/link.js) with a co-op layer on top: the host's game is
//   the only one that runs; the guest mirrors the career state and drives one of the team's cars through the
//   pit wall during live sessions. Messages (besides the pit wall's own):
//     host → guest  { t: 'cs', rev, sid, full?, st?, set?, del?, cur, params, live, coop }   state + where the host is
//                   { t: 'ca', n, ok, rev, why? }                                         answer to a patch
//                   { t: 'cx' }                                                           the host ended the co-op
//                   { t: 'cn', title, text, kind }                                        a note for the guest (toast)
//     guest → host  { t: 'cq' }                                       please send the full state
//                   { t: 'cp', n, base, sid, set, del }               management edit made on the mirror
//                   { t: 'cr', k: 'ready', v }                        "I'm ready" (v true / false) for the next phase
import { NAV } from '../app.js';
import { gameOfScreen } from '../platform/progress.js';
import { rid } from '../net/transport.js';
import { netName } from '../net/room.js';

export const PID_KEY = 'apex_coop_pid';
export const HOST_KEY = 'apex_coop_host';   // sessionStorage: the host's co-op survives a reload
export const JOIN_KEY = 'apex_coop_join';   // sessionStorage: the guest's room survives a reload

// one id per window (sessionStorage: two windows of the same browser share localStorage but not this)
export function myPid() {
  try { let p = sessionStorage.getItem(PID_KEY); if (!p) { p = rid(8); sessionStorage.setItem(PID_KEY, p); } return p; } catch { return (myPid.mem ||= rid(8)); }
}
export function myName(v) { const n = netName(v); return (n || '').trim(); }
export const ssGet = (k) => { try { return JSON.parse(sessionStorage.getItem(k) || 'null'); } catch { return null; } };
export const ssSet = (k, v) => { try { if (v == null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, JSON.stringify(v)); } catch { /* */ } };

// management screens the guest can use on the mirrored career
export const MANAGE = new Set([...NAV.map((n) => n.id), 'howto', 'settings']);
// state keys that are per-window (toasts consumed by the renderer, the save slot) and never travel guest → host
export const SKIP = new Set(['_toast', '_levelUp', 'slot', 'savedAt', 'pressPending', '_chDone']);

// what the guest should be looking at, from where the host is
//   live: a live session (pit wall) · plan: weekend strategy after qualifying · results · manage · wait (host-led)
export function phaseOf(meta, st) {
  if (!meta) return 'wait';
  if (meta.live) return 'live';
  if (!st) return 'wait';
  if (meta.cur === 'results') return 'results';
  if (meta.cur === 'weekend' && st.weekend?.phase === 'quali' && st.weekend.quali && st.category !== 'rally') return 'plan';
  if (MANAGE.has(meta.cur) && !st.quick) return 'manage';
  // the host sets up the weekend (practice, the rally service park…): the guest keeps working on the team
  if (HOSTLED.has(meta.cur) && !st.quick && st.weekend) return 'manage';
  return 'wait';
}
// host screens where the next step is the host's (the guest's "Pronto" matters there)
export const HOSTLED = new Set(['weekend', 'rally']);
export const hostLedScreen = (meta) => !!meta && HOSTLED.has(meta.cur);
// what "Pronto" refers to: it is reset whenever this changes (a phase, or the weekend moving on)
export function stepOf(meta, st) {
  const ph = phaseOf(meta, st);
  return ph === 'manage' && hostLedScreen(meta) ? `wk:${meta.cur}:${st?.weekend?.phase || ''}` : ph;
}
const WAIT = {
  launcher: 'L’host è nel Baso Hub', menu: 'L’host è nel menu di Apex Dynasty', intro: 'L’host è nel menu di Apex Dynasty',
  quickrace: 'L’host sta scegliendo la gara rapida', newgame: 'L’host sta creando la carriera', challenges: 'L’host sta scegliendo una sfida',
  weekend: 'L’host prepara la prossima sessione', rally: 'L’host prepara la prossima prova', seasonend: 'Fine stagione: l’host chiude l’anno',
  results: 'Risultati della gara', settings: 'L’host è nelle impostazioni', howto: 'L’host sta leggendo la guida',
};
export function waitLabel(meta, st) {
  if (!meta) return 'Collegamento all’host…';
  if (!st && (meta.cur === 'menu' || meta.cur === 'launcher' || meta.cur === 'intro')) return 'L’host deve ancora scegliere la partita';
  if (MANAGE.has(meta.cur) && st?.quick) return 'L’host sta organizzando la gara';
  return WAIT[meta.cur] || 'L’host sta preparando la partita';
}
export const seatLabel = (i) => `Auto ${i + 1}`;
// actions that act on one car (data-key): refused on the partner's car, on both sides
export const KEYED = new Set(['pit', 'pitsel', 'mode', 'ers', 'eng', 'auto', 'rs-lift', 'rs-accept', 'rs-lap', 'rs-comp', 'rs-auto', 'rs-stops', 'rs-wx', 'rs-crew', 'rs-repair', 'rs-end', 'swap', 'so',
  'ss-go', 'ss-callin', 'ss-abort', 'ss-cancel', 'ss-extend', 'ss-spec', 'ss-preset', 'ss-slider', 'ss-autosetup', 'ss-copy', 'start-tyre', 'launch',
  'pl-stops', 'pl-opt', 'pl-best', 'pl-pick', 'pl-comp', 'pl-lap', 'pl-fuel', 'pl-wxpol', 'pl-end', 'bias']);
// screens of Apex Dynasty (the co-op bar shows only there): its own, the management ones, the co-op ones
export function apexScreen(id) {
  if (!id || id === 'launcher' || id === 'profile') return false;
  const g = gameOfScreen(id);
  return !g || g === 'apex';
}
export const ORDERS = { free: 'Libera lotta', hold: 'Mantenere le posizioni', swap: 'Scambio di posizioni' };
// decisions between races: state key -> class of their window (src/screens/hub.js)
export const DEC = [['pendingTech', 'dec-tech'], ['pendingEvent', 'dec-event'], ['pendingDyn', 'dec-dyn']];
