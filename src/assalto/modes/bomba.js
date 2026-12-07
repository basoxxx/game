// Assalto Baso — Bomba: rounds without respawn. Attackers carry the device to a site and plant it (3 s),
// defenders stop them or defuse it (6 s). Credits per round (win, loss streak, kills by weapon, plant,
// defuse), a buy phase with a short freeze, half time swaps the sides and resets the money.
import { WEAPONS, ARMOUR, ECON, SHOP } from '../meta.js';
import { gun } from '../sim.js';
import { finish } from './common.js';

const BUY_T = 12, FREEZE_T = 5, ROUND_T = 105, BOMB_T = 40, PLANT_T = 3, DEFUSE_T = 6, POST_T = 5;
export const BOMBA_RULES = {
  respawnDelay: 99999, spawnProtect: 0,
  init(S) {
    S.target = S.o.target || 5; S.half = S.target - 1; S.round = 0; S.finish = () => finish(S);
    S.atk = 0;                       // the squad attacking (team 0 = Volpi start in attack)
    S.bomb = { state: 'none', x: 0, y: 0, z: 0, t: 0, site: '', carrier: -1, prog: 0, by: -1 };
    S.lossStreak = [0, 0]; installBombHelpers(S);
    for (const p of S.players) p.credits = ECON.start;
    this.newRound(S);
  },
  newRound(S) {
    S.round++;
    if (S.round === S.half + 1 && S.round > 1) {
      // half time: swap roles and reset money
      S.atk = 1 - S.atk; S.lossStreak = [0, 0];
      for (const p of S.players) { p.credits = ECON.start; p.guns = [null, gun('vespa'), null]; p.armour = 0; p.frags = p.smokes = 0; p.keep = false; }
      S.ev.push({ k: 'half' });
    }
    S.state = 'buy'; S.stateT = BUY_T; S.roundT = ROUND_T;
    S.bomb = { state: 'carried', x: 0, y: 0, z: 0, t: 0, site: '', carrier: -1, prog: 0, by: -1 };
    S.nades.length = 0; S.smokes.length = 0;
    const atkers = [];
    for (const p of S.players) {
      const side = p.team === S.atk ? 0 : 1;
      const list = S.map.spawns[side];
      const s = list[(p.i >> 1) % list.length] || list[0];
      const keep = p.alive && p.keep;
      const guns = keep ? p.guns : [null, gun('vespa'), null];
      const arm = keep ? p.armour : 0, fr = keep ? p.frags : 0, sm = keep ? p.smokes : 0;
      S.spawnAt(p, s[0] + (S.rng() - 0.5) * 0.6, null, s[1] + (S.rng() - 0.5) * 0.6, s[2]);
      p.guns = guns; if (!p.guns[1]) p.guns[1] = gun('vespa');
      for (const g of p.guns) if (g) { g.mag = WEAPONS[g.id].mag; g.res = WEAPONS[g.id].reserve; }
      p.armour = arm; p.frags = fr; p.smokes = sm; p.cur = p.guns[0] ? 0 : 1; p.bomb = false; p.keep = true; p.inv = 0; p.useT = 0;
      p.roundKills = 0;
      if (side === 0) atkers.push(p);
    }
    const c = atkers.length ? atkers[Math.floor(S.rng() * atkers.length)] : null;
    if (c) { c.bomb = true; S.bomb.carrier = c.i; }
    S.ev.push({ k: 'round', n: S.round, atk: S.atk });
  },
  frozen(S) { return (S.state === 'buy' && S.stateT > BUY_T - FREEZE_T) || S.state === 'over'; },
  canBuy(S, p) { return S.state === 'buy' || (S.state === 'live' && ROUND_T - S.roundT < 15 && this.inSpawn(S, p)); },
  inSpawn(S, p) { const sp = S.map.spawns[p.team === S.atk ? 0 : 1]; return sp.some((s) => Math.hypot(s[0] - p.x, s[1] - p.z) < 9); },
  buy(S, p, id) {
    if (!p.alive || !this.canBuy(S, p)) return;
    const it = SHOP.find((x) => x.id === id); if (!it || p.credits < it.cost) return;
    if (id === 'armour') { if (p.armour >= ARMOUR.max) return; p.armour = ARMOUR.max; }
    else if (id === 'frag') { if (p.frags >= 1) return; p.frags = 1; }
    else if (id === 'smoke') { if (p.smokes >= 1) return; p.smokes = 1; }
    else if (WEAPONS[id]) { if (p.guns[0]?.id === id) return; p.guns[0] = gun(id); p.cur = 0; p.switchT = 0.4; }
    else return;
    p.credits -= it.cost;
    S.ev.push({ k: 'buy', p: p.i, item: id });
  },
  tick(S, dt) {
    const B = S.bomb;
    if (S.state === 'buy') { S.stateT -= dt; if (S.stateT <= 0) { S.state = 'live'; S.ev.push({ k: 'go' }); } return; }
    if (S.state === 'post') { S.stateT -= dt; if (S.stateT <= 0) { if (Math.max(...S.score) >= S.target) finish(S); else this.newRound(S); } return; }
    if (S.state === 'over') { S.stateT += dt; return; }
    // live / planted
    if (B.state === 'carried') { const c = S.players[B.carrier]; if (c?.alive) { B.x = c.x; B.y = c.y; B.z = c.z; } }
    if (S.state === 'live') { S.roundT -= dt; if (S.roundT <= 0) return this.endRound(S, 1 - S.atk, 'tempo'); }
    if (B.state === 'planted') { B.t -= dt; if (B.t <= 0) { B.state = 'boom'; S.explodeBomb(); return this.endRound(S, S.atk, 'bomba'); } }
    const atkA = S.players.filter((p) => p.alive && p.team === S.atk).length, defA = S.players.filter((p) => p.alive && p.team !== S.atk).length;
    if (defA === 0 && S.players.some((p) => p.team !== S.atk)) return this.endRound(S, S.atk, 'eliminati');
    if (atkA === 0 && B.state !== 'planted') return this.endRound(S, 1 - S.atk, 'eliminati');
  },
  siteAt(S, x, z, y) {
    for (const k in S.map.sites) { const s = S.map.sites[k]; if (x >= s.x0 && x <= s.x1 && z >= s.z0 && z <= s.z1 && Math.abs(y - s.y) < 1.6) return k; }
    return '';
  },
  use(S, p, held) {
    const B = S.bomb;
    if (S.state !== 'live' && !(S.state === 'live' || B.state === 'planted')) { p.useT = 0; return; }
    if (S.state === 'buy' || S.state === 'post' || S.state === 'over') { p.useT = 0; return; }
    // pick up a dropped bomb by walking over it
    if (B.state === 'dropped' && p.team === S.atk && Math.hypot(p.x - B.x, p.z - B.z) < 1.1 && Math.abs(p.y - B.y) < 1.5) { B.state = 'carried'; B.carrier = p.i; p.bomb = true; S.ev.push({ k: 'bombpick', p: p.i }); }
    const site = this.siteAt(S, p.x, p.z, p.y);
    if (p.team === S.atk && p.bomb && B.state === 'carried' && site && held && p.ground) {
      p.useT += 1 / 60; p.vx *= 0.2; p.vz *= 0.2; B.prog = p.useT / PLANT_T; B.by = p.i;
      if (p.useT >= PLANT_T) {
        B.state = 'planted'; B.t = BOMB_T; B.x = p.x; B.y = p.y; B.z = p.z; B.site = site; B.carrier = -1; p.bomb = false; p.useT = 0; B.prog = 0; p.plants++;
        p.credits = Math.min(ECON.max, p.credits + ECON.plant); S.state = 'planted';
        S.ev.push({ k: 'plant', p: p.i, site, x: B.x, y: B.y, z: B.z });
      }
      return;
    }
    if (p.team !== S.atk && B.state === 'planted' && held && Math.hypot(p.x - B.x, p.z - B.z) < 1.6 && Math.abs(p.y - B.y) < 1.5) {
      p.useT += 1 / 60; p.vx *= 0.2; p.vz *= 0.2; B.prog = p.useT / DEFUSE_T; B.by = p.i;
      if (p.useT >= DEFUSE_T) { B.state = 'defused'; p.useT = 0; p.defuses++; p.credits = Math.min(ECON.max, p.credits + ECON.defuse); S.ev.push({ k: 'defuse', p: p.i }); this.endRound(S, 1 - S.atk, 'disinnescata'); }
      return;
    }
    if (p.useT > 0 && B.by === p.i) B.prog = 0;
    p.useT = 0;
  },
  speedMul(S, p) { return p.useT > 0 ? 0 : 1; },
  dropBomb(S, v) { const B = S.bomb; if (B.state !== 'carried') return; B.state = 'dropped'; B.x = v.x; B.y = S.world.boxTop(v.x, v.z, v.y + 0.5); B.z = v.z; B.carrier = -1; v.bomb = false; S.ev.push({ k: 'bombdrop', x: B.x, y: B.y, z: B.z }); },
  endRound(S, win, why) {
    if (S.state === 'post' || S.state === 'over') return;
    S.score[win]++;
    const lose = 1 - win;
    S.lossStreak[win] = 0; S.lossStreak[lose] = Math.min(4, S.lossStreak[lose] + 1);
    for (const p of S.players) {
      let c = p.team === win ? ECON.win + (why === 'bomba' || why === 'disinnescata' ? ECON.bombWinBonus : 0) : Math.min(ECON.lossMax, ECON.loss + ECON.lossStep * (S.lossStreak[lose] - 1));
      p.credits = Math.min(ECON.max, p.credits + c);
      p.keep = p.alive;
      p.useT = 0;
    }
    S.state = 'post'; S.stateT = POST_T;
    S.ev.push({ k: 'roundEnd', win, why, n: S.round, score: S.score.slice() });
  },
  onKill(S, v, k, w) {
    if (k) { k.credits = Math.min(ECON.max, k.credits + (WEAPONS[w]?.kill ?? 300)); k.roundKills = (k.roundKills || 0) + 1; }
    v.keep = false; v.guns = [null, gun('vespa'), null]; v.armour = 0; v.frags = v.smokes = 0;
  },
  spawn() {}, respawn: () => false,
  result(S) {
    const w = S.score[0] === S.score[1] ? -1 : S.score[0] > S.score[1] ? 0 : 1;
    return { mode: 'bomba', winnerTeam: w, score: S.score.slice(), rounds: S.round };
  },
};
export function installBombHelpers(S) {
  S.explodeBomb = () => {
    const B = S.bomb;
    S.ev.push({ k: 'bombboom', x: B.x, y: B.y, z: B.z });
    for (const p of S.players) { if (!p.alive) continue; const d = Math.hypot(p.x - B.x, p.z - B.z); if (d < 16) S.damage(p, 250 * (1 - d / 16), null, 'bomba'); }
  };
}

// bots: attackers pick a site per round and escort the carrier; the carrier plants when nobody is in sight;
// defenders split between the sites and hold; once the device is down everybody converges on it.
function siteCenter(S, k) { const s = S.map.sites[k]; return { x: (s.x0 + s.x1) / 2, y: s.y, z: (s.z0 + s.z1) / 2 }; }
function botGoal(S, p, brain) {
  const B = S.bomb, atk = p.team === S.atk;
  if (S.state === 'buy') return { buyWait: true };
  if (S.state !== 'live' && S.state !== 'planted') return null;
  if (S.botSiteRound !== S.round) { S.botSiteRound = S.round; S.botSite = S.rng() < 0.5 ? 'A' : 'B'; }
  if (atk) {
    if (B.state === 'dropped') return { x: B.x, y: B.y, z: B.z, r: 0.5 };
    if (B.state === 'planted') { const c = { x: B.x, y: B.y, z: B.z }; return { ...c, r: 5, look: brain.lookOut ?? null }; }
    const site = S.map.sites[S.botSite], c = siteCenter(S, S.botSite);
    if (p.bomb) {
      const inside = BOMBA_RULES.siteAt(S, p.x, p.z, p.y) === S.botSite;
      if (inside) return { x: p.x, y: p.y, z: p.z, r: 5, use: true };
      return { ...c, r: 1.2 };
    }
    // escorts: spread around the site
    const o = ((p.i * 2.39) % 6.28);
    return { x: c.x + Math.cos(o) * Math.min(3, (site.x1 - site.x0) / 3), y: c.y, z: c.z + Math.sin(o) * Math.min(3, (site.z1 - site.z0) / 3), r: 1.5 };
  }
  if (B.state === 'planted') {
    const near = Math.hypot(p.x - B.x, p.z - B.z) < 1.3;
    return near ? { x: p.x, y: p.y, z: p.z, r: 5, use: true } : { x: B.x, y: B.y, z: B.z, r: 1.0 };
  }
  const defs = S.players.filter((q) => q.team === p.team), k = defs.indexOf(p);
  const sk = k % 2 === 0 ? 'A' : 'B', c = siteCenter(S, sk), atkSp = S.map.spawns[0][0];
  const o = (k * 1.7) % 6.28;
  return { x: c.x + Math.cos(o) * 2, y: c.y, z: c.z + Math.sin(o) * 2, r: 1.5, look: Math.atan2(-(atkSp[0] - c.x), -(atkSp[1] - c.z)) };
}

// HUD: plant / defuse prompts and progress, the device marker
const hud = {
  prompt(S, p) {
    const B = S.bomb; if (!p.alive || !B) return null;
    if (S.state === 'buy') return { text: 'B: acquisti', touch: '' };
    const site = BOMBA_RULES.siteAt(S, p.x, p.z, p.y);
    if (p.team === S.atk && p.bomb && B.state === 'carried') {
      if (p.useT > 0) return { text: '', pct: B.prog, label: 'Piazzo l’ordigno…', touch: 'Piazza' };
      return site ? { text: `Tieni premuto E per piazzare nel sito ${site}`, touch: 'Piazza' } : { text: '', touch: '' };
    }
    if (p.team !== S.atk && B.state === 'planted' && Math.hypot(p.x - B.x, p.z - B.z) < 1.6) {
      if (p.useT > 0) return { text: '', pct: B.prog, label: 'Disinnesco…', touch: 'Disinnesca' };
      return { text: 'Tieni premuto E per disinnescare', touch: 'Disinnesca' };
    }
    return null;
  },
  tags(S, p) {
    const B = S.bomb; if (!B) return null;
    if (B.state === 'planted') return [{ x: B.x, y: B.y + 0.6, z: B.z, c: '#ff4040', label: `Ordigno ${Math.ceil(B.t)}`, cls: 'obj' }];
    if (B.state === 'dropped' && p.team === S.atk) return [{ x: B.x, y: B.y + 0.6, z: B.z, c: '#ffd25a', label: 'Ordigno', cls: 'obj' }];
    return null;
  },
};

export default { id: 'bomba', name: 'Bomba', desc: 'Piazza o disinnesca l’ordigno, round con economia.', setup: (S) => BOMBA_RULES.init(S), rules: BOMBA_RULES, bots: { goal: botGoal }, hud };
