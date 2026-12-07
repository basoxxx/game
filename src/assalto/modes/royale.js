// Assalto Baso — Ultimo in Piedi (battle royale) on Isola: 16-24 players, solo or in pairs, no respawn.
// Everyone starts on a cargo plane crossing the island and jumps where they like (or marks a spot on the map and
// jumps there by themselves), glides down, loots the floor (guns with rarity, ammo, armour, medkits, grenades;
// three weapon slots), and fights while a zone shrinks in phases; outside it you lose health. The last player (or
// pair) standing wins; everyone gets a placement and XP. Eliminated players vanish in a flash of light, drop
// what they carried and watch the others.
// Options (S.o.ext): { duo: false, brSpeed: 1 }  brSpeed > 1 runs the flyover and the zone faster (tests, demos).
// Pieces: royale/flight.js (plane, fall, parachute), royale/zone.js, royale/loot.js, royale/bots.js,
// royale/net.js (snapshots with interest management), royale/view.js (plane, loot, zone wall, big map).
import { WEAPONS, FFA_COLORS } from '../meta.js';
import { finish } from './common.js';
import '../maps/isola.js';
import { DMG_EVERY, zoneInit, zoneStart, zoneTick, outside, ZONE_PHASES } from '../royale/zone.js';
import { Loot, AMMO, AMMO_OF, MED, blankAmmo, gunNear, takeGun, autoPick, dropAll, itemName, itemColor, RARITY } from '../royale/loot.js';
import { planeInit, planeAt, planeU, fly, drop } from '../royale/flight.js';
import { chooseDrop, botGoal, botEnemies, botArm, worstSlot } from '../royale/bots.js';
import { snap as netSnap, apply as netApply, send as netSend, events as netEvents } from '../royale/net.js';

const DT = 1 / 60;
const WARM = 4;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const mmss = (s) => { s = Math.max(0, Math.ceil(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const teamsAlive = (S) => { const t = new Set(); for (const q of S.players) if (q.alive) t.add(q.team); return t; };
const yawOf = (dx, dz) => Math.atan2(-dx, -dz);

function kit(p) {
  p.guns = [null, null, null]; p.cur = 3; p.frags = 0; p.smokes = 0; p.armour = 0; p.brA = blankAmmo(); p.brMed = 0;
  p.brPh = 0; p.brJ = 0; p.brPlace = 0; p.brMark = null; p.brT = null; p.brDropU = 2; p.brSafe = null; p.useT = 0;
}
// the nearest dry land to (x, z), walking towards the middle of the island
function safeLand(S, x, z) {
  const W = S.world, cx = S.map.W / 2, cz = S.map.D / 2;
  for (let k = 0; k <= 60; k++) { const f = k / 60, px = x + (cx - x) * f, pz = z + (cz - z) * f; if (W.ground(px, pz) > 0.4) return [px, W.boxTop(px, pz, 80, 0.3, 1), pz]; }
  return [cx, W.ground(cx, cz), cz];
}

const RULES = {
  respawnDelay: 1e9, spawnProtect: 0, needNav: true, specAny: true,
  init(S) {
    const o = S.o.ext || {}, M = S.map;
    const B = S.br = { k: clamp(+o.brSpeed || 1, 0.25, 40), duo: !!o.duo, loot: new Loot(M, S.seed), zone: zoneInit(S, M.W / 2, M.D / 2, Math.hypot(M.W, M.D) * 0.55), plane: null, win: -1, dmgT: 0, teams: 0 };
    S.ffa = !B.duo;
    for (const p of S.players) p.team = B.duo ? p.i >> 1 : p.i;
    B.teams = new Set(S.players.map((p) => p.team)).size;
    S.finish = () => finish(S);
    S.state = 'warm'; S.stateT = WARM;
    B.plane = planeInit(S); B.plane.t0 = S.t + WARM;
    const at = planeAt(S, 0), yaw = yawOf(B.plane.dx, B.plane.dz);
    for (const p of S.players) { S.spawnAt(p, at.x, at.y - 2.5, at.z, yaw); kit(p); }
    for (const p of S.players) if (p.bot) chooseDrop(S, p);
  },
  frozen: (S, p) => S.state !== 'live' || p.brPh < 3,
  hidden: (S, p) => p.brPh === 0,
  locomotion: (S, p, inp) => fly(S, p, inp),
  tick(S, dt) {
    const B = S.br;
    if (S.state === 'warm') { S.stateT -= dt; if (S.stateT <= 0) { S.state = 'live'; S.liveAt = S.t; S.ev.push({ k: 'go' }); } }
    else if (S.state === 'over') { S.stateT += dt; return; }
    // the guns' reserve mirrors the ammo pools (post() takes back what was loaded)
    for (const p of S.players) if (p.alive) for (const g of p.guns) if (g) { g.res = p.brA[AMMO_OF[g.id]] || 0; g._r0 = g.res; }
    if (S.state !== 'live') return;
    const u = planeU(S);
    // bots leave the plane over their spot; a bot paired with a human follows them out
    for (const p of S.players) {
      if (!p.alive || p.brPh !== 0 || !p.bot) continue;
      const mate = B.duo ? S.players.find((q) => q !== p && q.team === p.team) : null;
      if (mate && mate.human) { if (mate.brPh > 0 || !mate.alive || u >= 0.98) { drop(S, p); p.brT = mate.brMark ? [...mate.brMark] : null; p.brFollow = mate.i; } }
      else if (u >= p.brDropU) drop(S, p);
    }
    for (const p of S.players) if (p.brFollow != null && p.brPh > 0 && p.brPh < 3) { const m = S.players[p.brFollow]; if (m?.alive && m.brPh > 0) p.brT = m.brMark && m.brPh < 3 ? [m.brMark[0] + 6, m.brMark[1]] : [m.x + 5, m.z + 3]; }
    // the zone starts when the plane has crossed the island
    const Z = B.zone;
    if (Z.st === 'idle' && u >= 1) zoneStart(S, Z);
    zoneTick(S, Z, dt * B.k);
    if (++B.dmgT % DMG_EVERY === 0 && Z.st !== 'idle') {
      for (const p of S.players) if (p.alive && p.brPh >= 1 && outside(Z, p.x, p.z)) S.damage(p, Z.dps * DMG_EVERY * DT * B.k, null, 'zona', false, p.x, p.y + 1, p.z);
    }
  },
  post(S) {
    const B = S.br, L = B.loot, W = S.world;
    for (const p of S.players) {
      if (!p.alive) continue;
      // open sea: deep water slows you more and the current carries you back towards the island (no map edge to hit)
      if (p.brPh === 3) { const gd = W.ground(p.x, p.z); if (gd < -2.5) { const cx = S.map.W / 2 - p.x, cz = S.map.D / 2 - p.z, l = Math.hypot(cx, cz) || 1, k = Math.min(1, (-2.5 - gd) / 6) * 0.05; p.x += cx / l * k; p.z += cz / l * k; } }
      // ammo loaded into a gun leaves the pool
      for (const g of p.guns) if (g && g._r0 != null && g.res < g._r0) { const c = AMMO_OF[g.id]; p.brA[c] = Math.max(0, (p.brA[c] || 0) - (g._r0 - g.res)); g._r0 = g.res; }
      if (p.brPh !== 3) continue;
      if ((S.tick + p.i) % 6 === 0) autoPick(S, L, p);
      if ((S.tick + p.i) % 30 === 0 && p.ground && W.ground(p.x, p.z) > 0.3) p.brSafe = [p.x, p.y, p.z];
      if (p.bot && (S.tick + p.i) % 15 === 0) botArm(S, p);
    }
  },
  // E: take the gun at your feet; held: a medkit (3 s, +50)
  use(S, p, held, pressed) {
    if (p.brPh !== 3 || S.state !== 'live') { p.useT = 0; return; }
    const L = S.br.loot;
    if (p.bot) {   // a bot takes only the gun it walked to
      const w = p.brWant >= 0 ? L.it[p.brWant] : null;
      if (w && held && Math.hypot(w.x - p.x, w.z - p.z) < 2.1 && Math.abs(w.y - p.y) < 1.3) { if (!S.mirror) takeGun(S, L, p, w, worstSlot(p)); p.brWant = -1; p.useT = 0; return; }
    }
    const g = p.bot ? null : gunNear(L, p);
    if (!held) p.brU = 0;
    if (g && pressed) { if (!S.mirror) takeGun(S, L, p, g); p.useT = 0; p.brU = 1; return; }
    // holding E heals (unless this press took a gun)
    if (held && !p.brU && (p.brMed || 0) > 0 && p.hp < p.maxHp) {
      p.useT += DT / MED.time;
      if (p.useT >= 1) { p.useT = 0; if (!S.mirror) { p.hp = Math.min(p.maxHp, p.hp + MED.heal); p.brMed--; S.ev.push({ k: 'br', t: 'heal', p: p.i }); } }
    } else p.useT = 0;
  },
  // the map mark: 'm:x,z' (the input's buy field), 'm:' clears it
  buy(S, p, id) {
    if (typeof id !== 'string' || !id.startsWith('m:')) return;
    const m = /^m:(\d{1,4}),(\d{1,4})$/.exec(id);
    p.brMark = m ? [clamp(+m[1], 0, S.map.W), clamp(+m[2], 0, S.map.D)] : null;
  },
  speedMul(S, p) { const gd = S.world.ground(p.x, p.z); return (gd < -2.5 ? 0.45 : gd < -0.3 ? 0.62 : 1) * (p.useT > 0 ? 0.45 : 1); },
  // the deep sea: back to the last dry spot
  outOfWorld(S, p) {
    if (S.mirror) return true;
    const s = p.brSafe || safeLand(S, p.x, p.z);
    p.x = s[0]; p.y = s[1]; p.z = s[2]; p.vx = p.vy = p.vz = 0; p.ground = true;
    S.ev.push({ k: 'br', t: 'shore', p: p.i });
    return true;
  },
  spawn() {},
  respawn: () => false,
  onKill(S, v, k) {
    const B = S.br; if (S.state === 'over') return;
    dropAll(S, B.loot, v);
    const T = teamsAlive(S);
    if (!T.has(v.team)) for (const q of S.players) if (q.team === v.team && !q.brPlace) q.brPlace = T.size + 1;
    S.ev.push({ k: 'br', t: 'out', p: v.i, by: k ? k.i : -1, place: v.brPlace | 0, left: T.size });
    if (T.size <= 1) {
      B.win = T.size === 1 ? [...T][0] : v.team;
      for (const q of S.players) if (q.team === B.win) q.brPlace = 1;
      S.ev.push({ k: 'br', t: 'win', team: B.win });
      S.finish();
    }
  },
  result(S) {
    const P = S.players, B = S.br;
    const places = P.map((p) => p.brPlace || (p.alive ? 1 : P.length));
    const order = [...P].sort((a, b) => places[a.i] - places[b.i] || b.kills - a.kills || a.i - b.i).map((p) => p.i);
    const r = { mode: 'royale', order, places, duo: B.duo, teams: B.teams, done: S.state === 'over', left: teamsAlive(S).size, players: P.length };
    if (B.win >= 0) { if (B.duo) r.winnerTeam = B.win; else r.winnerP = P.find((p) => p.team === B.win)?.i ?? -1; }
    return r;
  },
};

// ───────── HUD
const phaseText = (S) => {
  const Z = S.br.zone, k = S.br.k;
  if (Z.st === 'idle') return ['—', 'zona in arrivo'];
  if (Z.st === 'wait') return [mmss(Z.t / k), Z.ph === 0 ? 'la zona si stringe tra' : `fase ${Z.ph + 1} tra`];
  if (Z.st === 'shrink') return [mmss(Z.t / k), 'la zona si stringe'];
  return ['0:00', 'zona chiusa'];
};
const hud = {
  intro: (S) => ['Ultimo in Piedi', S.br.duo ? 'In coppia: restate insieme, vince l’ultima coppia in piedi' : 'Salta dall’aereo, raccogli, resisti alla zona: vince l’ultimo in piedi'],
  top(S, p) {
    const n = S.players.filter((q) => q.alive).length;
    const [c, cs] = S.state === 'warm' ? [mmss(S.stateT), 'si decolla'] : phaseText(S);
    return [String(n), 'in gioco', String(p.kills), 'eliminazioni', c, cs];
  },
  flatBoard: true,
  color: (S, i) => (S.br?.duo ? FFA_COLORS[S.players[i].team % FFA_COLORS.length] : null),
  radarZoom: (S, p) => (p.brPh === 0 ? 0.32 : p.brPh < 3 ? 0.8 : 1.6),
  prompt(S, p, game) {
    if (!p.alive || S.state === 'over') return null;
    const touch = !!game?.o?.touchUI;
    if (p.brPh === 0) return S.state === 'live' ? { text: touch ? 'Tocca Salta per lanciarti · Mappa per segnare dove' : 'Spazio o E: salta · M: segna sulla mappa dove atterrare', touch: 'Salta' } : { text: 'Si decolla…', touch: '' };
    if (p.brPh === 1) return { text: touch ? 'Salto: apri il paracadute' : 'Spazio: apri il paracadute · guarda in basso e avanti per scendere in picchiata', touch: '' };
    if (p.brPh === 2) return { text: 'Plana verso il punto scelto', touch: '' };
    const g = gunNear(S.br.loot, p);
    if (g) {
      const full = p.guns.every(Boolean), held = p.cur <= 2 ? p.guns[p.cur] : p.guns[0];
      return { text: `E: prendi ${itemName(g)}${full && held ? ` (lasci ${WEAPONS[held.id].name})` : ''}`, touch: 'Prendi' };
    }
    if ((p.brMed || 0) > 0 && p.hp < p.maxHp) return p.useT > 0 ? { text: '', pct: p.useT, label: 'Ti curi…', touch: 'Cura' } : { text: `Tieni premuto E per curarti (${p.brMed} ${p.brMed === 1 ? 'kit' : 'kit'})`, touch: 'Cura' };
    return null;
  },
  panel(S, me) {
    const B = S.br; if (!B) return '';
    const p = S.players[me];
    let h = '';
    if (p.alive && p.brPh === 3) {
      const am = Object.keys(AMMO).filter((c) => p.brA[c] > 0 || p.guns.some((g) => g && AMMO_OF[g.id] === c)).map((c) => `<span style="--c:${AMMO[c].c}">${AMMO[c].short} <b>${p.brA[c]}</b></span>`).join('');
      const sl = [0, 1, 2].map((k) => { const g = p.guns[k]; return `<span class="br-slot ${p.cur === k ? 'on' : ''}" style="--c:${g ? RARITY[g.r || 0].c : 'transparent'}"><i>${k + 1}</i>${g ? WEAPONS[g.id].name : '—'}</span>`; }).join('');
      h += `<div class="br-inv"><div class="br-slots">${sl}</div><div class="br-am">${am}<span style="--c:#ff6b7d">Kit <b>${p.brMed}</b></span></div></div>`;
    }
    if (!p.alive && p.brPlace) {
      const mine = S.players.find((q) => q.team === p.team && q.alive);
      h += `<div class="br-out"><b>${p.brPlace}° posto</b><span>${mine ? 'Il tuo compagno è ancora in gioco' : `${S.players.filter((q) => q.alive).length} ancora in gioco`}</span>${S.state !== 'over' && B.local ? '<button class="btn" data-br="result">Vedi il risultato</button>' : ''}</div>`;
    }
    const Z = B.zone;
    if (p.alive && p.brPh === 3 && outside(Z, p.x, p.z)) h += `<div class="br-warn">Sei fuori dalla zona! −${Math.round(Z.dps * B.k)}/s</div>`;
    return h;
  },
  tags(S, p) {
    const B = S.br; if (!B || !p.alive) return null;
    const out = [];
    if (p.brPh === 3) {
      const L = B.loot, list = [];
      L.near(p.x, p.z, 9, (it, d2) => { if (Math.abs(it.y - p.y) < 2.5) list.push([d2, it]); return false; });
      list.sort((a, b) => a[0] - b[0]);
      for (const [, it] of list.slice(0, 7)) out.push({ x: it.x, y: it.y + 0.55, z: it.z, c: itemColor(it), label: itemName(it), cls: 'br-loot' });
    }
    if (p.brMark && p.brPh < 3) out.push({ x: p.brMark[0], y: S.world.ground(p.brMark[0], p.brMark[1]) + 2, z: p.brMark[1], c: '#ffd25a', label: 'Il tuo punto', cls: 'obj' });
    return out;
  },
  radarDraw(g, toR, zoom, S, p) {
    const Z = S.br?.zone; if (!Z || Z.st === 'idle') return;
    const [x, y] = toR(Z.x, Z.z);
    g.strokeStyle = 'rgba(90,170,255,0.95)'; g.lineWidth = 2.5; g.beginPath(); g.arc(x, y, Math.max(0.5, Z.r * zoom), 0, Math.PI * 2); g.stroke();
    if (Z.st === 'wait') { const [a, b] = toR(Z.nx, Z.nz); g.setLineDash([6, 5]); g.strokeStyle = 'rgba(255,255,255,0.9)'; g.lineWidth = 2; g.beginPath(); g.arc(a, b, Math.max(0.5, Z.nr * zoom), 0, Math.PI * 2); g.stroke(); g.setLineDash([]); }
    if (p.brMark) { const [a, b] = toR(p.brMark[0], p.brMark[1]); g.fillStyle = '#ffd25a'; g.beginPath(); g.arc(a, b, 4, 0, Math.PI * 2); g.fill(); }
    if (p.brPh === 0) { const P = S.br.plane, [a, b] = toR(P.ax, P.az), [c, d] = toR(P.bx, P.bz); g.strokeStyle = 'rgba(255,214,90,0.7)'; g.lineWidth = 2; g.setLineDash([4, 6]); g.beginPath(); g.moveTo(a, b); g.lineTo(c, d); g.stroke(); g.setLineDash([]); }
  },
  // third person on the plane and under the parachute
  camera(S, who, cs) {
    if (!(who.brPh < 3) || !who.alive) return;
    const W = S.world;
    let tx, ty, tz, d, pit = cs.pitch;
    if (who.brPh === 0) { const at = planeAt(S); tx = at.x; ty = at.y; tz = at.z; d = 30; pit = clamp(pit, -1.0, 0.25) - 0.25; }
    else { tx = who.x; ty = who.y + 1.3; tz = who.z; d = who.brPh === 1 ? 4.6 : 5.6; pit = clamp(pit, -1.2, 0.5) - 0.18; }
    const c = Math.cos(pit);
    cs.x = tx + Math.sin(cs.yaw) * c * d; cs.z = tz + Math.cos(cs.yaw) * c * d; cs.y = ty - Math.sin(pit) * d;
    cs.y = Math.max(cs.y, W.ground(cs.x, cs.z) + 0.6);
    cs.pitch = pit; cs.fp = false; cs.ads = 0; cs.scope = false; cs.weapon = null; cs.reload = 0;
  },
  event(S, e, me) {
    if (e.k === 'go') return { banner: ['Si vola!', 'Salta quando vuoi: Spazio o E · M per la mappa', 'good', 2.6] };
    if (e.k === 'over') { const B = S.br, p = S.players[me], won = B.win === p.team; const w = S.players.find((q) => q.team === B.win); return { banner: won ? ['Ultimo in piedi!', B.duo ? 'La vostra coppia ha vinto' : 'Hai vinto la partita', 'good', 3] : [`${p.brPlace || '?'}° posto`, w ? `Vince ${B.duo ? 'la coppia di ' : ''}${w.name}` : '', 'big', 3] }; }
    if (e.k !== 'br') return null;
    switch (e.t) {
      case 'zone': return { banner: [e.ph === 0 ? 'La zona è segnata' : `Fase ${e.ph + 1}`, 'Il nuovo cerchio è sulla mappa (M): entraci prima che si stringa', 'warn', 2.4] };
      case 'shrink': return { banner: ['La zona si stringe!', '', 'bad', 1.6] };
      case 'out': {
        if (e.p === me) return { banner: ['Sei uscito di scena', e.place ? `${e.place}° posto · guarda gli altri o vedi il risultato` : 'Il tuo compagno è ancora in gioco', 'bad', 3] };
        return e.by === me ? { banner: ['Eliminato!', `${S.players[e.p]?.name || ''} · ne restano ${e.left}`, 'good', 1.4] } : { banner: null };
      }
      case 'take': return e.p === me ? { banner: null } : { banner: null };
      case 'shore': return e.p === me ? { banner: ['Il mare è troppo profondo', 'Torni a riva', 'warn', 1.6] } : { banner: null };
      case 'heal': return e.p === me ? { banner: ['+50', '', 'good', 0.8] } : { banner: null };
    }
    return { banner: null };
  },
};

const net = {
  snap: netSnap, apply: netApply, send: netSend, events: netEvents,
};

export default {
  id: 'royale', name: 'Ultimo in Piedi', desc: 'Battaglia sull’Isola: salta dall’aereo, raccogli quello che trovi, resisti alla zona. Vince l’ultimo in piedi.',
  maps: ['isola'], players: [2, 24], music: 'orda',
  setup: (S) => RULES.init(S), rules: RULES, bots: { goal: botGoal, enemies: botEnemies }, hud, net,
  view: () => import('../royale/view.js'),
};
export { RULES as ROYALE_RULES, ZONE_PHASES };
