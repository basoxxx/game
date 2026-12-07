// Assalto Baso — HUD pieces for any mode with vehicles (pure functions returning html / prompt / tags / radar
// dots; the mode's def.hud calls them and adds its own). No DOM access, no three.js (the sim imports the mode).
//   vehPrompt(S, p)  -> { text, touch } : enter / leave / seats / camera
//   vehPanel(S, me)  -> html            : the vehicle you ride (health, state, speed, seats, gun heat), the
//                                         launcher lock, "you are locked" warning
//   vehTags(S, p)    -> [{x,y,z,c,label,cls}] : locked target, gear pickups nearby, free friendly vehicles nearby
//   vehRadar(S, p)   -> [{x,z,c,r}]
import { TEAMS, WEAPONS } from '../meta.js';
import { VWEAPONS } from './weapons.js';

const ROLE = { drive: 'guida', gun: 'mitragliera', passenger: 'passeggero' };
const nameOf = (e) => e.constructor.NAME || e.kind;
const teamCol = (t) => (t === 0 || t === 1 ? TEAMS[t].color : '#c9c4b6');
export const seatLabel = (e, k) => { const s = e.seat(k); return s.name || (s.role === 'gun' ? (VWEAPONS[s.weapon]?.name || 'arma') : ROLE[s.role] || s.role) + (s.role === 'passenger' && s.shoot ? ' (spara)' : ''); };

export function vehPrompt(S, p) {
  const E = S.ents; if (!E || !p.alive) return null;
  if (p.ride) { const e = E.get(p.ride.ent); if (!e) return null; return { text: `E scendi · 1-4 cambia posto · C visuale${e.seat(p.ride.k).role === 'drive' ? ' · Spazio freno a mano' : ''}`, touch: 'Scendi' }; }
  const e = E.near(p);
  if (!e) return null;
  const k = e.bestSeat(p);
  return { text: `E: sali su ${nameOf(e)} (${seatLabel(e, k)})`, touch: 'Sali' };
}

export function vehPanel(S, me) {
  const E = S.ents, p = S.players[me]; if (!E || !p) return '';
  let h = '';
  const e = p.ride ? E.get(p.ride.ent) : null;
  if (e) {
    const pct = Math.max(0, Math.round((e.hp / e.maxHp) * 100)), st = e.burning ? 'in fiamme! scendi' : e.smoking ? 'fumo dal motore' : e.flipped ? 'ribaltato: tieni Spazio' : '';
    const seats = e.seats.map((pi, k) => `<span class="${pi === me ? 'me' : pi >= 0 ? 'on' : ''}" title="${seatLabel(e, k)}">${k + 1}</span>`).join('');
    const g = e.guns?.[p.ride.k];
    h += `<div class="as-veh${e.burning ? ' fire' : ''}"><b>${nameOf(e)}</b><em>${seatLabel(e, p.ride.k)}</em><i style="--v:${pct}%"></i><div class="as-vrow"><span class="as-vseats">${seats}</span><span>${Math.round(e.speed * 3.6)} km/h</span></div>${st ? `<div class="as-vwarn">${st}</div>` : ''}${g ? `<div class="as-vheat${g.over ? ' over' : ''}"><i style="--v:${Math.round(g.heat * 100)}%"></i><span>${g.over ? 'surriscaldata' : 'calore'}</span></div>` : ''}</div>`;
    if (E.lockedBy(e)) h += '<div class="as-vwarn lock">Agganciato! Un lanciarazzi ti punta</div>';
  }
  const gear = p.cur === 2 ? p.guns[2] : null;
  if (gear && VWEAPONS[gear.id]?.lock) {
    const L = E.lockOf(p, false), W = VWEAPONS[gear.id];
    if (L && L.t >= W.lock.time) h += `<div class="as-vlock on">Agganciato: ${nameOf(L.e)}</div>`;
    else if (L) h += `<div class="as-vlock"><i style="--v:${Math.round(L.full * 100)}%"></i><span>Aggancio…</span></div>`;
    else if (!p.ads) h += '<div class="as-vlock"><span>Mirino (destro) su un veicolo per agganciarlo</span></div>';
  }
  return h;
}

export function vehTags(S, p) {
  const E = S.ents; if (!E) return [];
  const out = [];
  const L = E.lockOf(p);
  if (L?.e) out.push({ x: L.e.dx, y: L.e.dy + L.e.h + 0.6, z: L.e.dz, c: '#ff4a4a', label: 'AGGANCIATO', cls: 'obj' });
  for (const P of E.pick) { if (P.t > 0) continue; const d = Math.hypot(P.x - p.x, P.z - p.z); if (d < 35) out.push({ x: P.x, y: P.y + 1.3, z: P.z, c: '#ffd25a', label: WEAPONS[P.kind]?.name || P.kind, cls: 'obj' }); }
  if (!p.ride) for (const e of E.list) {
    if (!e.alive || e.gone || !e.seats || e.bestSeat(p) < 0 || e.crew().length) continue;
    const d = Math.hypot(e.x - p.x, e.z - p.z); if (d > 45 || d < 4) continue;
    if (e.team >= 0 && e.team !== p.team && !S.ffa) continue;
    out.push({ x: e.dx, y: e.dy + e.h + 0.5, z: e.dz, c: teamCol(e.team), label: nameOf(e), cls: '' });
  }
  return out;
}

export function vehRadar(S, p) {
  const E = S.ents; if (!E) return [];
  const out = [];
  for (const e of E.list) {
    if (!e.alive || e.gone || !e.seats) continue;
    const friend = S.ffa ? false : e.team === p.team;
    if (!friend && !(e.spotted > 0) && e.team >= 0) continue;
    out.push({ x: e.x, z: e.z, c: friend ? teamCol(e.team) : e.team < 0 ? '#c9c4b6' : '#ff4a4a', r: 4.5 });
  }
  for (const r of E.rockets) out.push({ x: r.x, z: r.z, c: '#ffd25a', r: 2 });
  return out;
}
