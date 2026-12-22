// Circuit race simulation (Formula & Endurance) driven by the physics lap model
import { CATEGORIES, COMPOUNDS } from '../data/categories.js';
import { pointsFor } from './season.js';
import { physicsLap, trackGeometry, referenceProfile, drsZones } from './trackphys.js';
import { CircuitRecorder } from './highlights.js';
import { tyreModel, degPenalty, tempPenalty, weatherFactor, strategyOptions } from './tyres.js';
import { optimise, planCost, normalizePlan, FUEL_SAVE } from './strategy.js';
import { rand, randInt, chance, clamp, gauss, pick, mulberry32, rnd, withRng } from './rng.js';
import { compEnabled, compLapFactor, compFailMult, failureComponent, prepareComponents, applyGridPenalties } from './components.js';
import { substituteBanned } from './stewards.js';
import { hasPerk } from './progress.js';
import { getSettings, setSettings } from './state.js';
import { ensureRivalries, duelModifiers, radioAfterPass, radioContact, radioOrders, radioFury, radioReply, commentaryFury, commentaryPass, commentaryBattle, commentaryGeneric } from './rivalry.js';

function fmtLapShort(t) { const m = Math.floor(t / 60); const r = t - m * 60; return `${m}:${r.toFixed(3).padStart(6, '0')}`; }

export const RACE_LENGTHS = { short: 0.25, normal: 0.4, long: 0.66, full: 1 };

export function realLaps(state, track) {
  if (track.laps) return track.laps;
  // endurance: laps in the real race
  return Math.round((track.hours * 3600) / (track.lap * 1.07));
}

export function raceLaps(state, track) {
  if (state.category === 'endurance') {
    const base = { short: 26, normal: 40, long: 64, full: 90 }[state.raceLength] || 40;
    return track.double ? Math.round(base * 1.6) : track.hours >= 8 ? Math.round(base * 1.2) : base;
  }
  const f = RACE_LENGTHS[state.raceLength] ?? 0.4;
  return Math.max(8, Math.round(track.laps * f));
}

export function makeWeatherPlan(track, laps, forcedRain) {
  const plan = new Array(laps + 2).fill(0);
  const mixed = forcedRain === 'mixed';
  const isRain = mixed ? true : forcedRain ?? chance(track.rain);
  let summary = 'Sereno';
  if (isRain) {
    const type = mixed ? pick(['shower', 'shower', 'late', 'start']) : forcedRain === true ? pick(['start', 'full', 'full', 'shower']) : pick(['shower', 'start', 'late', 'full']);
    let s, e, peak;
    if (type === 'shower') { s = randInt(2, Math.floor(laps * 0.6)); e = s + randInt(3, Math.max(4, Math.floor(laps * 0.35))); peak = rand(0.35, 0.8); }
    else if (type === 'start') { s = 0; e = randInt(Math.floor(laps * 0.25), Math.floor(laps * 0.6)); peak = rand(0.5, 0.95); }
    else if (type === 'late') { s = randInt(Math.floor(laps * 0.5), Math.floor(laps * 0.8)); e = laps + 1; peak = rand(0.4, 0.9); }
    else { s = 0; e = laps + 1; peak = rand(0.4, 0.75); }
    for (let i = 0; i <= laps + 1; i++) {
      if (i >= s && i <= e) {
        const ramp = Math.min(1, (i - s + 1) / 2.5, (e - i + 1) / 2.5);
        plan[i] = clamp(peak * ramp + rand(-0.07, 0.07), 0, 1);
      }
    }
    summary = type === 'full' ? 'Pioggia per tutta la gara' : type === 'start' ? 'Pioggia iniziale, poi in asciugatura' : type === 'late' ? 'Pioggia attesa nel finale' : 'Possibili rovesci a metà gara';
  }
  const trackTemp = Math.round(isRain ? rand(16, 24) : rand(24, 48) + (track.night ? -8 : 0));
  return { plan, isRain, summary, trackTemp };
}

// Weather forecast for a weekend: an imperfect view of the real weather plan.
// Accuracy depends on the race engineer and the 'meteo' perk. Deterministic per weekend.
export function weatherForecast(state, w, track) {
  const plan = (w.weather?.plan || []).slice(0, w.laps);
  const team = state.teams[state.playerTeam];
  const eng = state.staff?.[team?.staff?.engineer]?.rating || 65;
  const perfect = hasPerk(state, 'meteo');
  const acc = perfect ? 1 : clamp(0.42 + (eng - 50) / 100 * 0.7, 0.3, 0.85);
  const key = `${state.season}|${state.round}|${track.id}|${acc.toFixed(2)}`;
  if (w._fcE?.k === key) return w._fcE;
  let h = 11; for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const r = mulberry32(h);
  let fc = plan.slice();
  if (!perfect) {
    const n = plan.length;
    const shift = Math.round((r() - 0.5) * n * 0.5 * (1 - acc));
    fc = plan.map((_, i) => clamp((plan[clamp(i + shift, 0, n - 1)] || 0) * (0.55 + r() * 0.8), 0, 1));
    if (!w.weather.isRain && r() < (track.rain || 0) * 1.6 * (1 - acc)) {
      // false alarm: the models see a shower that never comes
      const c0 = Math.floor(r() * n), wd = Math.max(2, Math.round(n * (0.12 + r() * 0.2))), pk = 0.2 + r() * 0.35;
      fc = fc.map((v, i) => Math.max(v, Math.abs(i - c0) < wd ? pk * (1 - Math.abs(i - c0) / wd) : 0));
    } else if (w.weather.isRain && r() < 0.4 * (1 - acc)) fc = fc.map((v) => v * (0.25 + r() * 0.2)); // underestimated front
  }
  const peak = Math.max(0, ...fc);
  const wetLaps = fc.filter((v) => v > 0.2).length;
  const prob = perfect ? (w.weather.isRain ? 95 : 3) : Math.round(clamp(peak > 0.2 ? 30 + peak * 55 + wetLaps / Math.max(1, fc.length) * 15 : (track.rain || 0) * 45 + r() * 8, 2, 95));
  const first = fc.findIndex((v) => v > 0.2), last = fc.length - 1 - fc.slice().reverse().findIndex((v) => v > 0.2);
  let summary = 'Sereno';
  if (first >= 0) {
    const n = fc.length;
    summary = first <= 1 && last >= n - 2 ? 'Pioggia per tutta la gara' : first <= 1 ? 'Pioggia iniziale, poi in asciugatura' : last >= n - 2 ? 'Pioggia attesa nel finale' : 'Possibili rovesci a metà gara';
  } else if (peak > 0.08) summary = 'Nuvoloso, rischio di qualche goccia';
  w._fcE = { k: key, laps: fc, prob, summary, acc: Math.round(acc * 100), perfect };
  return w._fcE;
}

export function buildEntries(state) {
  const C = CATEGORIES[state.category];
  const entries = [];
  for (const team of Object.values(state.teams)) {
    for (let k = 0; k < C.cars; k++) {
      let driverIds = team.drivers.slice(k * C.driversPerCar, (k + 1) * C.driversPerCar);
      if (!driverIds.length) continue;
      if (!state.quick) driverIds = substituteBanned(state, team, driverIds);
      entries.push({ key: `${team.id}#${k}`, teamId: team.id, carIdx: k, driverIds, isPlayer: !!team.isPlayer });
    }
  }
  return entries;
}

export function aiSetupQuality(state, team) {
  const eng = state.staff[team.staff.engineer]?.rating || 65;
  return clamp(0.42 + eng / 100 * 0.38 + (team.facilities.simulator - 3) * 0.03 + rand(-0.12, 0.12), 0.2, 0.97);
}

// Setup orientation (parc fermé compromise): the setup used in qualifying is the one raced on Sunday.
// q: qualifying lap factor · r: race pace factor · wear: tyre wear multiplier in the race
export const SETUP_BIAS = {
  quali: { name: 'Qualifica', q: -0.0012, r: 0.0005, wear: 1.07, desc: 'Giro secco più veloce (~0,1s), ma gomme più stressate in gara' },
  balanced: { name: 'Bilanciato', q: 0, r: 0, wear: 1, desc: 'Compromesso neutro' },
  race: { name: 'Gara', q: 0.0012, r: -0.0004, wear: 0.93, desc: 'Più lenti in qualifica, ma passo gara e degrado migliori' },
};
export function setupBias(state, key, track) {
  const teamId = key.split('#')[0];
  const team = state.teams[teamId];
  if (state.weekend && team?.isPlayer) return SETUP_BIAS[state.weekend.bias?.[key]] ? state.weekend.bias[key] : 'balanced';
  let h = 7; for (const ch of `${key}|${track.id}|${state.season}|${state.round}`) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const r = (h % 1000) / 1000;
  const ovt = track.ovt ?? 0.4, wear = track.wear ?? 1;
  const pQ = clamp(0.6 - ovt * 0.75, 0.06, 0.6), pR = clamp((wear - 0.85) * 0.7 + ovt * 0.25, 0.05, 0.55);
  return r < pQ ? 'quali' : r > 1 - pR ? 'race' : 'balanced';
}

// Weekend tyre allocation (new sets). Practice and qualifying eat into it: cars that reach Q3
// start the race on a scrubbed soft and have fewer new sets left for the race.
export const TYRE_ALLOC = { formula: { soft: 8, medium: 3, hard: 2 }, junior: { soft: 4, medium: 3, hard: 2 } };
function practiceUse(state, key) {
  const use = state.category === 'formula' ? { soft: 2, medium: 1, hard: 0 } : { soft: 1, medium: 1, hard: 0 };
  const w = state.weekend;
  if (w?.longRuns && state.teams[key.split('#')[0]]?.isPlayer) for (const c of Object.keys(use)) if (w.longRuns[c]) use[c]++;
  return use;
}
export function weekendSets(state) {
  const s = state._sets;
  return s && s.season === state.season && s.round === state.round && !state.quick ? s.sets : null;
}

const aiSmart = (state) => ({ easy: 0.55, normal: 0.8, hard: 0.97 }[state.difficulty] ?? 0.8);

// Base dry lap (s) for a team car on a track: physics from parts, calibrated to real laps
export function teamBaseLap(state, team, track) {
  // track affinity: small, consistent per team/track/season (car "likes" some circuits)
  let h = 0; for (const ch of team.id + track.id + state.season) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const aff = ((h % 1000) / 1000 - 0.5) * 0.006;
  return physicsLap(state.category, track, team.car.parts) * (1 + aff);
}

// weekend form: each driver/car has a small random form for the event (same in quali and race)
export function weekendForm(state, d) {
  const key = `${state.season}-${state.round}`;
  if (!d._form || d._form.k !== key) d._form = { k: key, v: gauss(0, 0.0026) };
  return d._form.v;
}
export function driverFactor(d, rain, state) {
  const pace = d.attrs.pace * (1 - rain) + d.attrs.wet * rain;
  return 1 - (pace - 80) * 0.00048 - (d.morale - 70) * 0.00005 + (state ? weekendForm(state, d) : 0);
}

// ------------------ QUALIFYING ------------------
// Common tail of every qualifying (instant or live): tyre sets left for the race, grid penalties.
// `liveSets` (weekend.sets from the live sessions: key -> [{c, used}]) replaces the estimated usage.
export function finalizeQualifying(state, entries, q, compNotes = [], rainLevel = 0, liveSets = null) {
  const byKey = Object.fromEntries(entries.map((e) => [e.key, e]));
  const alloc = TYRE_ALLOC[state.category];
  if (alloc && !state.quick) {
    const sets = {};
    for (const e of entries) {
      const ls = liveSets?.[e.key];
      if (ls) { sets[e.key] = { soft: 0, medium: 0, hard: 0 }; for (const x of ls) if (!x.used && sets[e.key][x.c] != null) sets[e.key][x.c]++; continue; }
      const pu = practiceUse(state, e.key);
      const runs = rainLevel > 0.2 ? 0 : q.sessions.filter((ss) => ss.results.some((r) => r.key === e.key)).length * 2;
      sets[e.key] = { soft: Math.max(0, alloc.soft - pu.soft - runs), medium: Math.max(0, alloc.medium - pu.medium), hard: Math.max(0, alloc.hard - pu.hard) };
    }
    state._sets = { season: state.season, round: state.round, sets };
    q.sets = sets;
  }
  const { grid, pens } = applyGridPenalties(state, q.grid, byKey);
  q.qualiOrder = q.grid; q.grid = grid; q.gridPens = pens; q.compNotes = compNotes.map((n) => ({ driverId: n.d?.id ?? n.driverId, type: n.type, pen: n.pen, forced: n.forced }));
  return q;
}
export function runQualifying(state, track, setups, rainLevel = 0, playerRisk = {}) {
  const entries = buildEntries(state);
  const C = CATEGORIES[state.category];
  const cat = state.category;
  const compNotes = prepareComponents(state, track, entries);
  const finish = (q) => finalizeQualifying(state, entries, q, compNotes, rainLevel);
  const soft = tyreModel(cat, rainLevel > 0.55 ? 'wet' : rainLevel > 0.2 && C.compounds.includes('inter') ? 'inter' : 'soft');
  const laps = entries.map((e) => {
    const team = state.teams[e.teamId];
    const d = state.drivers[e.driverIds[0]];
    const sq = setups[e.key] ?? aiSetupQuality(state, team);
    const risk = playerRisk[e.key] || 'normal';
    const bias = SETUP_BIAS[setupBias(state, e.key, track)];
    const base = teamBaseLap(state, team, track) * compLapFactor(state, d) * (1 + bias.q) * driverFactor(d, rainLevel, state) * (1 - sq * 0.005) * (soft.wet ? weatherFactor(rainLevel > 0.55 ? 'wet' : 'inter', rainLevel) : weatherFactor('soft', rainLevel)) + soft.pace * track.lap / 90;
    const lap = () => {
      let t = base * (1 + gauss(0, 0.0022 * (1.45 - d.attrs.cons / 100)));
      if (risk === 'push') t -= 0.14 * track.lap / 90;
      if (risk === 'safe') t += 0.12 * track.lap / 90;
      const errP = (risk === 'push' ? 0.12 : risk === 'safe' ? 0.02 : 0.05) * (1.3 - d.attrs.cons / 100) * (1 + rainLevel);
      if (chance(errP)) t += rand(0.4, 2.5) * track.lap / 90;
      return t;
    };
    return { ...e, sq, lap };
  });
  const sessions = [];
  if (state.category === 'formula' && entries.length > 14) {
    let pool = laps.slice();
    const n = pool.length;
    const cut1 = n - Math.round(n * 0.27), cut2 = 10;
    const run = (list, name) => {
      const res = list.map((c) => ({ key: c.key, time: Math.min(c.lap(), c.lap()) })).sort((a, b) => a.time - b.time);
      sessions.push({ name, results: res });
      return res;
    };
    const r1 = run(pool, 'Q1');
    pool = pool.filter((c) => r1.slice(0, cut1).some((x) => x.key === c.key));
    const r2 = run(pool, 'Q2');
    pool = pool.filter((c) => r2.slice(0, cut2).some((x) => x.key === c.key));
    const r3 = run(pool, 'Q3');
    const fullGrid = [...r3, ...r2.slice(cut2), ...r1.slice(cut1)];
    return finish({ sessions, grid: fullGrid.map((x) => x.key), times: Object.fromEntries(fullGrid.map((x) => [x.key, x.time])) });
  }
  const res = laps.map((c) => ({ key: c.key, time: Math.min(c.lap(), c.lap(), c.lap()) })).sort((a, b) => a.time - b.time);
  sessions.push({ name: C.id === 'endurance' ? 'Hyperpole' : 'Qualifica', results: res });
  return finish({ sessions, grid: res.map((x) => x.key), times: Object.fromEntries(res.map((x) => [x.key, x.time])) });
}

// Mechanical issues the pit wall can manage during a race (player cars).
// Each option: pace (s/lap penalty, at a 90s lap), laps it lasts, risk per lap, fail type, pit (forces a stop), fix (chance a reset works)
export const ISSUES = {
  brakes: {
    title: 'Freni in surriscaldamento', radio: 'I freni anteriori sono rossi, il pedale si allunga!',
    text: 'La telemetria segna i dischi anteriori a 1150°C. Se continua così rischiamo un bloccaggio, o peggio.',
    options: [
      { label: 'Gestisci: alza il piede prima delle staccate', tv: 'Gestisce i freni', desc: '+0,25s/giro per 3 giri, nessun rischio', pace: 0.25, laps: 3, radio: 'Lift prima delle staccate, raffredda i freni.' },
      { label: 'Continua a spingere', tv: 'Continua a spingere', desc: 'Nessuna perdita, rischio bloccaggio o ritiro', risk: 0.14, laps: 4, fail: 'mixed', radio: 'Stringi i denti, continua a spingere.' },
    ],
  },
  gearbox: {
    title: 'Cambio in difficoltà', radio: 'Il cambio è lento a salire di marcia, sento dei colpi!',
    text: 'La pressione idraulica del cambio cala. Con la mappa di sicurezza le cambiate sono più dolci (e lente); ignorarlo può costare la gara.',
    options: [
      { label: 'Mappa di sicurezza', tv: 'Mappa di sicurezza', desc: '+0,18s/giro fino alla fine, rischio minimo', pace: 0.18, risk: 0.006, fail: 'retire', radio: 'Passa alla mappa cambio 4, cambiate morbide.' },
      { label: 'Ignora e spingi', tv: 'Ignora l’allarme', desc: 'Nessuna perdita, ~5% di ritiro a ogni giro', risk: 0.05, fail: 'retire', radio: 'Ignora l’allarme, guida normale.' },
    ],
  },
  overheat: {
    title: 'Power unit surriscaldata', radio: 'Temperature acqua e olio alle stelle in scia!',
    text: 'Stare in scia toglie aria ai radiatori. Uscire dalla scia per qualche giro raffredda il motore, ma regala secondi a chi ti sta davanti.',
    options: [
      { label: 'Esci dalla scia e raffredda', tv: 'Esce dalla scia', desc: '+0,35s/giro per 2 giri', pace: 0.35, laps: 2, radio: 'Allarga la traiettoria, aria pulita ai radiatori.' },
      { label: 'Resta attaccato', tv: 'Resta in scia', desc: 'Rischio perdita di potenza o rottura per 3 giri', risk: 0.12, laps: 3, fail: 'mixed', radio: 'Resta in scia, teniamo d’occhio i valori.' },
    ],
  },
  debris: {
    title: 'Detriti nell’ala anteriore', radio: 'Ho preso un detrito, l’anteriore non gira più!',
    text: 'Un pezzo di carbonio è incastrato nell’ala anteriore: perdiamo carico, circa 0,45s al giro. Ai box si cambia il muso in un attimo, ma è una sosta in più.',
    options: [
      { label: 'Box: muso nuovo e gomme', tv: 'Box per il muso nuovo', desc: 'Sosta extra (+3s), poi auto perfetta', pit: 3, radio: 'Box, box: muso nuovo pronto.' },
      { label: 'Resta fuori fino alla sosta', tv: 'Resta fuori', desc: '+0,45s/giro fino al prossimo pit stop', pace: 0.45, untilPit: true, radio: 'Resta fuori, lo cambiamo alla sosta.' },
    ],
  },
  slow: {
    title: 'Foratura lenta', radio: 'La posteriore destra perde pressione, scivola tutto!',
    text: 'La gomma posteriore destra perde pressione lentamente. Rientrare subito costa una sosta, restare fuori può finire con la gomma che si stacca dal cerchio.',
    options: [
      { label: 'Box subito', tv: 'Box subito', desc: 'Sosta immediata, nessun rischio', pit: 0.5, radio: 'Box subito, box subito!' },
      { label: 'Prova ad arrivare alla sosta', tv: 'Prova ad arrivare alla sosta', desc: '+0,3s/giro, ~18% a giro che la gomma ceda', pace: 0.3, risk: 0.18, fail: 'tyre', untilPit: true, radio: 'Resta fuori, prova a gestirla fino alla sosta.' },
    ],
  },
  hybrid: {
    title: 'Sistema ibrido in errore', radio: 'Ho perso la spinta elettrica, il cruscotto è pieno di errori!',
    text: 'Il sistema ibrido è andato in protezione. Un reset in pista funziona spesso (ma costa qualche secondo se fallisce); in alternativa si cambia la centralina ai box.',
    options: [
      { label: 'Reset in pista (procedura 7)', tv: 'Reset in pista', desc: '60% risolve, altrimenti -8s e box obbligato', fix: 0.6, failLoss: 8, radio: 'Procedura sette: spegni e riaccendi l’ibrido.' },
      { label: 'Box: cambio centralina', tv: 'Cambio centralina', desc: 'Sosta più lunga (+20s), problema risolto', pit: 20, radio: 'Rientra, cambiamo la centralina.' },
      { label: 'Continua senza ibrido', tv: 'Continua senza ibrido', desc: '+0,6s/giro fino alla sosta', pace: 0.6, untilPit: true, radio: 'Continua così, lo sistemiamo alla sosta.' },
    ],
  },
};

// ------------------ RACE ------------------
const MIN_GAP = 0.0028;
// ---- continuous race dynamics ----
// Positions are never edited: every lost second is a "time debt" the car bleeds off by driving slower
// (it brakes, runs wide, spins and stops, then gets going again), and an overtake is the attacker
// closing in the slipstream, pulling alongside and out-braking the defender in the sim's own distance space.
const OVL = 0.0011; // alongside: closer than ~a car length and a half (laps of time)
const D_IN = 0.8, D_OUT = 0.45; // default ramp of a time debt: how fast the car slows / gets back up to speed (share of pace per s)
const V_DEC = 0.8, V_ACC = 0.6; // speed-share change limits per second (hard braking / traction out of a slow corner)
const BOOST_MAX = 0.085; // the most an attacker can gain on the defender in the slipstream (share of pace)
// shape of a time debt: ramp to `k` in tIn, hold, ramp out in tOut (seconds) — what the incident poses follow
export function lossProfile(loss, rate = 0.5, dIn = D_IN, dOut = D_OUT) {
  let k = Math.max(0.02, Math.min(1, rate));
  let tIn = k / dIn, tOut = k / dOut;
  const ramps = k * (tIn + tOut) / 2;
  let hold = (loss - ramps) / k;
  if (hold < 0) { k = Math.sqrt(2 * Math.max(0, loss) / (1 / dIn + 1 / dOut)); tIn = k / dIn; tOut = k / dOut; hold = 0; }
  return { k, tIn, hold, tOut };
}
const crossed = (p0, p1, f) => Math.floor(p1 - f) > Math.floor(p0 - f);
const frac = (u) => u - Math.floor(u);
export const TACTICAL = new Set(['attack', 'defend', 'undercut', 'mates']);
// Decision priority: 3 = major (safety car, weather, mechanical), 2 = strategy, 1 = minor (battles, radio chatter)
export const MOMENT_PRIO = { wing: 2, sc: 3, red: 3, rain: 3, dry: 3, front: 3, issue: 3, restart: 3, night: 3, garage: 3, undercut: 2, fatigue: 2, drive: 2, mates: 2, nurse: 2, attack: 1, defend: 1, radio: 1 };
// race seconds a call stays open before the engineer decides (the pit wall UI stretches it at high speed)
const MOMENT_TTL = { wing: 40, sc: 55, red: 90, rain: 45, dry: 55, front: 70, issue: 40, restart: 30, night: 90, garage: 60, undercut: 30, fatigue: 80, drive: 80, mates: 35, nurse: 45, attack: 22, defend: 18, radio: 35 };
export const PIT_ENTRY = 0.93; // lap fraction of the pit-lane entry: later calls slip to the next lap
export const ENGINE_MAPS = { low: { name: 'Risparmio', pace: 0.22, fuel: 0.955, fail: 0.65 }, std: { name: 'Standard', pace: 0, fuel: 1, fail: 1 }, high: { name: 'Spinta', pace: -0.2, fuel: 1.05, fail: 1.75 } };
export const defaultOrders = () => ({ battle: 'ask', sc: 'ask', issue: 'ask', radio: 'ask', pushTrig: false, saveTrig: false });

export class CircuitSim {
  constructor(state, track, opts) {
    // opts.seed: every random draw of the race (constructor and steps) comes from one seeded stream
    this._rng = opts.seed != null ? mulberry32(opts.seed) : null;
    withRng(this._rng, () => this._init(state, track, opts));
  }
  _init(state, track, { grid, setups, weather, laps }) {
    this.state = state; this.track = track;
    this.C = CATEGORIES[state.category];
    this.cat = state.category;
    this.endurance = this.C.refuel;
    this.laps = laps; this.weather = weather;
    this.trackTemp = weather.trackTemp ?? 32;
    this.realLaps = realLaps(state, track);
    this.scale = this.realLaps / laps; // real laps per sim lap
    this.ls = track.lap / 90;
    this.pitLoss = track.pit || this.C.pitLoss;
    const gs = (() => { try { return getSettings(); } catch { return {}; } })();
    this.realism = { failures: gs.failures ?? 1, damage: gs.damage ?? 1, aiAggr: gs.aiAggr ?? 1 };
    this.time = 0; this.finished = false; this.leaderFinished = false;
    this.events = []; this.sc = null; this.vsc = null; this.scCount = 0;
    this.fastest = { time: 999, key: null };
    this.history = {}; // key -> [{lap, time, pos, tyre, wear}]
    const entries = buildEntries(state);
    const byKey = Object.fromEntries(entries.map((e) => [e.key, e]));
    // endurance stint length: ~45 minutes of real running
    const stintReal = 2700 / track.lap;
    this.stintLaps = this.endurance ? Math.max(3, stintReal / this.scale) : 0;
    const smart = aiSmart(state);
    this.planCache = {};
    this.teamOrders = {}; this.radioQ = []; this.radioId = 0;
    this.moments = []; this.momentCD = {}; this.momentsOn = true; this.decisions = []; this.decMode = 'ask'; this.minorAuto = false; this.uiSpeed = 1; this.minReal = 0;
    this.penalties = []; this.investigations = []; this.compFails = {}; this.compDamage = {};
    this.tv = []; this.tvId = 0; this.stopsLog = [];
    this.rivalEvents = []; this.commT = -99; this.lastComm = null; this.battles = {}; this.leaderKey = null; this.commFlags = {};
    try { ensureRivalries(state); } catch { /* quick race worlds */ }
    this.cars = grid.map((key, i) => {
      const e = byKey[key];
      const team = state.teams[e.teamId];
      const effEff = this.endurance ? 0.86 + (team.car.parts.efficiency || 70) / 100 * 0.28 : 1;
      const bias = setupBias(state, key, track);
      const car = {
        ...e, team, grid: i + 1, pos: i + 1,
        dist: -i * 0.0045 - 0.002, lap: 0, lapStart: 0, lastLap: null, bestLap: null,
        tyre: 'medium', age: 0, temp: 80, wear: 0, compoundsUsed: new Set(),
        fuelMax: this.endurance ? this.stintLaps * effEff : 1, fuel: this.endurance ? this.stintLaps * effEff : 1,
        baseLap: teamBaseLap(state, team, track) * compLapFactor(state, state.drivers[e.driverIds[0]]) * (1 + SETUP_BIAS[bias].r), bias, tl: 0, setupQ: setups[key] ?? aiSetupQuality(state, team),
        mode: 'normal', status: 'running', reason: null, inPit: 0, pitReq: null, pitStops: 0,
        driverIdx: 0, stintCount: 0, battleT: 0, damage: 0, penalty: 0, lapTarget: track.lap, finishTime: null,
        auto: !e.isPlayer, smart: e.isPlayer ? 0.9 : clamp(smart + rand(-0.12, 0.08), 0.3, 1), aiRainReact: rand(0, 0.15), gapAhead: 9, drs: false, dirty: false,
        stintLap: 0, plan: null, planIdx: 0, ers: 100, ersMode: 'balanced',
        fuelSave: false, crew: 'normal', planAuto: true, endPlan: null, tankMax: this.endurance ? this.stintLaps * effEff : 1,
        eng: 'std', grain: 0, flat: 0, hot: 0, dmgFloor: 0, launch: 'normal', so: defaultOrders(), driveLaps: {}, conf: 0, press: 0, pstat: { start: 0, made: 0, lost: 0, pit: 0, inc: 0, sc: 0 },
        ledger: { pit: 0, deg: 0, dirty: 0, drs: 0, damage: 0, temp: 0, lift: 0, tyre: 0, mode: 0, ers: 0, eng: 0, err: 0, traffic: 0, pen: 0, stops: 0 },
      };
      if (!this.endurance) car.fuel = car.fuelMax = e.isPlayer ? 1.01 : 1.004 + rand(0, 0.012);
      return car;
    });
    { const ws = weekendSets(state); this.sets = ws ? JSON.parse(JSON.stringify(ws)) : null; }
    for (const c of this.cars) {
      c.plan = this.makePlan(c);
      c.tyre = c.plan ? c.plan[0].c : this.pickStartCompound();
      this.fitTyre(c, c.tyre, true);
      c.compoundsUsed.add(c.tyre);
      c.temp = this.endurance ? 85 : 82;
      c.lapTarget = this.computeLap(c);
      this.history[c.key] = [];
    }
    // Endurance: slower LMGT3 class traffic to lap
    this.traffic = [];
    if (this.endurance) {
      const GT = [['#0b6e4f', '#f2c14e'], ['#1d3557', '#e63946'], ['#ffffff', '#ff5400'], ['#2b2d42', '#8d99ae'], ['#ffb703', '#023047'], ['#6a040f', '#ffba08'], ['#3a86ff', '#ffbe0b'], ['#14213d', '#fca311'], ['#e9ecef', '#212529'], ['#7209b7', '#f72585'], ['#008000', '#ffffff'], ['#d00000', '#000000']];
      GT.forEach((col, i) => this.traffic.push({ key: `gt#${i}`, dist: -0.15 - i * 0.012, lt: track.lap * (1.115 + rnd() * 0.03), colors: col, num: 20 + i * 7 }));
    }
    this.log(`Partenza! ${this.laps} giri a ${track.circuit}. Temperatura asfalto ${this.trackTemp}°C.`, 'start', null, true);
    // incidents (where on the lap, which way the car goes) and the highlights recorder
    this.incidents = []; this._corners = this.cornerList(); this._zones = this.passZones();
    try { this.hl = new CircuitRecorder(this); } catch { this.hl = null; }
  }

  // ---------- INCIDENTS: where they happen and what the cameras see ----------
  // braking zones of the circuit (time fraction of the lap) with the direction of the corner
  cornerList() {
    try {
      const g = trackGeometry(this.track.cid); const T = referenceProfile(this.cat, this.track.cid, this.track.lap).t; const TN = T[T.length - 1];
      return g.corners.map((k) => ({ f: T[Math.max(0, k.i - 5)] / TN, dir: k.dir || 1, w: 0.35 + Math.min(2.2, 110 / k.r) }));
    } catch { return []; }
  }
  // overtaking zones: the braking point at the end of every real straight (DRS zones count double),
  // plus the heaviest stops (rare dive-bombs). fD = where the attack starts (straight entry), fB = braking
  // point, fA = apex (lap time fractions); w = how good the place is; dir = side of the corner (inside).
  passZones() {
    try {
      const g = trackGeometry(this.track.cid), pr = referenceProfile(this.cat, this.track.cid, this.track.lap);
      const N = g.N, T = pr.t, TN = T[N], v = pr.v, sc = this.track.lap / pr.lap;
      const W = (i) => ((i % N) + N) % N;
      const drs = this.C.id === 'formula' || this.C.id === 'junior' ? drsZones(this.cat, this.track, 3) : [];
      const out = [];
      for (const cn of g.corners) {
        if (cn.r > 240) continue;
        let b = cn.i, n = 0; while (n++ < N / 3 && v[W(b - 1)] > v[W(b)] + 0.005) b--;
        let s = b; n = 0; while (n++ < N / 2 && v[W(s - 1)] < v[W(s)] + 0.02) s--;
        const dv = v[W(b)] - v[W(cn.i)];
        const tS = ((T[W(b)] - T[W(s)] + TN) % TN) * sc, fB = T[W(b)] / TN;
        const inDrs = drs.some(([a, z]) => { const x = W(b) / N; return (x >= a - 0.01 && x <= z + 0.03) || (z > 1 && x + 1 <= z + 0.03); });
        let w = clamp((tS - 3.5) / 9, 0, 1) * clamp(dv / 32, 0.2, 1);
        if (inDrs) w = Math.min(1, w * 1.3 + 0.15);
        if (dv > 38) w = Math.max(w, 0.07);
        if (w < 0.04 || out.some((z) => Math.abs(z.fB - fB) < 0.01)) continue;
        out.push({ fD: T[W(s)] / TN, fB, fA: T[W(cn.i)] / TN, dir: cn.dir || 1, w, drs: inDrs, tS, dv });
      }
      return out;
    } catch { return []; }
  }
  // a time loss the car bleeds off by driving slower (never a jump of position); returns its shape
  lose(c, secs, rate = 0.5, dIn = D_IN, dOut = D_OUT) {
    if (!c || !(secs > 0)) return null;
    c.debt = (c.debt || 0) + secs; c.debtR = clamp(Math.max(c.debtR || 0, rate), 0.03, 1); c.debtIn = Math.min(V_DEC - 0.05, Math.max(c.debtIn || 0, dIn));
    c.debtOut = Math.min(c.debtOut || D_OUT, dOut);
    return lossProfile(c.debt, c.debtR, c.debtIn, c.debtOut);
  }
  // can b drive past a without a duel? (a is slowed / off line, or lifting to let him by)
  canPass(b, a) { return (a.dk || 0) > 0.3 || (a.yieldUntil > this.time && (!a.yieldTo || a.yieldTo === b.key)); }
  // a corner ahead of lap fraction `from` (weighted towards the slow, heavy-braking ones)
  incidentSpot(from = 0) {
    const cs = this._corners || [];
    if (!cs.length) return { f: Math.min(0.97, from + rand(0.05, 0.9) * (1 - from)), dir: chance(0.5) ? 1 : -1, next: false };
    let pool = cs.filter((k) => k.f > from + 0.015); const next = !pool.length; if (next) pool = cs;
    let r = rnd() * pool.reduce((a, k) => a + k.w, 0);
    for (const k of pool) { r -= k.w; if (r <= 0) return { ...k, next }; }
    return { ...pool[pool.length - 1], next };
  }
  // the roll happens at the lap line, the incident itself later on the lap, in a corner
  scheduleIncident(c, kind, o = {}) {
    if (c._inc) return;
    const base = Math.floor(c.dist), cur = c.dist - base;
    const sp = this.incidentSpot(cur);
    c._inc = { kind, at: base + (sp.next ? 1 : 0) + sp.f, side: -sp.dir, ...o };
  }
  // what the replay views need: who, what, when, where (position unit = laps of time), which side
  noteIncident(c, kind, o = {}) {
    if (!c) return null;
    const inc = { key: c.key, kind, t0: this.time, u0: o.u0 ?? c.dist, v: (c.vf ?? 1) / (c.lapTarget || this.track.lap), side: o.side ?? (chance(0.5) ? 1 : -1), loss: o.loss || 0, pos: c.pos, lap: Math.max(1, c.lap + 1), others: o.others || [], cc: 1 };
    // continuous incidents: the recorded positions already hold the slow-down, the pose only adds the line / yaw
    if (o.pf) { inc.ph = 1; inc.ti = +o.pf.tIn.toFixed(2); inc.th = +o.pf.hold.toFixed(2); inc.to = +o.pf.tOut.toFixed(2); }
    this.incidents.push(inc); if (this.incidents.length > 80) this.incidents.shift();
    this.lastIncident = inc;
    return inc;
  }
  hlMark(m) { try { this.hl?.mark(m); } catch { /* highlights never break a race */ } }
  hlScore(base, ...cars) { let s = base; for (const c of cars) { if (!c) continue; if (c.isPlayer) s += 2; if (c.pos <= 3) s += 1.2; else if (c.pos <= 10) s += 0.4; } return s; }
  // a heavily damaged front wing: the AI pits for a new nose, the player is asked
  noseCheck(c) {
    if (c.status !== 'running' || c.damage < 0.55 || this.laps - c.dist < 3 || c.pitReq) return;
    if (c.isPlayer && !c.auto && this.momentsOn) {
      const d = this.driver(c);
      this.pushMoment({ type: 'wing', key: c.key, cd: 60, title: `Ala anteriore danneggiata · ${d.name}`, text: `Il muso perde ${c.damage.toFixed(1)}s al giro e l’auto sottosterza. Una sosta adesso costa circa ${Math.round(this.pitLoss + 3)}s ma ripara l’ala e monta gomme nuove; restando fuori si perde tempo giro dopo giro.`,
        options: [
          { label: 'Box: musetto nuovo', desc: 'Ripari l’ala e cambi gomme subito', act: 'pit', radio: 'Box, box: cambiamo il musetto.' },
          { label: 'Resta fuori', desc: `+${c.damage.toFixed(1)}s/giro fino alla prossima sosta`, act: 'none', radio: 'Resta fuori, l’ala la cambiamo alla sosta.' },
        ] });
    } else if (c.auto) c._nose = true;
  }
  runIncident(c, x) {
    const d = this.driver(c);
    if (x.kind === 'crash') { this.noteIncident(c, 'crash', { side: x.side }); this.retire(c, pick(['Incidente', 'Contatto alla staccata', 'Fuori pista contro le barriere', 'Testacoda e muro']), true); return; }
    if (x.kind === 'barrier') {
      const loss = rand(0.4, 1.3); this.noteIncident(c, 'contact', { side: x.side, loss, pf: this.lose(c, loss, 0.4, 1.1) });
      c.ledger.err += loss;
      this.log(`⚠ ${d.name} tocca le barriere: danno all’ala!`, 'warn', c.key, c.isPlayer); this.addDamage(c, rand(0.4, 1.4), 0.25); c.lapTarget = this.computeLap(c);
      this.hlMark({ type: 'damage', keys: [c.key], title: `${d.name} contro le barriere`, text: 'Ala anteriore danneggiata', score: this.hlScore(3.5, c), pre: 6, post: 6 });
      this.noseCheck(c); return;
    }
    if (x.kind === 'spin') {
      const loss = rand(4, 12); this.noteIncident(c, 'spin', { side: x.side, loss, pf: this.lose(c, loss, 0.98, 0.42, 0.2) });
      c.ledger.err += loss; this.shake(c, -0.35);
      this.log(`↺ Testacoda di ${d.name}! Perde ${loss.toFixed(0)} secondi.`, 'warn', c.key, c.isPlayer); if (chance(0.5)) this.flatSpot(c, rand(0.08, 0.2));
      this.pushTV({ kind: 'spin', key: c.key, pos: c.pos, loss });
      if (c.pos <= 10 || c.isPlayer) this.comment(`Testacoda per ${d.name}! L’auto si gira, riparte, ma ha perso ${Math.round(loss)} secondi.`, c.key, c.isPlayer);
      this.hlMark({ type: 'spin', keys: [c.key], title: `Testacoda di ${d.name}`, text: `Perde ${Math.round(loss)} secondi`, score: this.hlScore(5, c), pre: 6, post: Math.min(9, loss + 3) });
      // stopped in a dangerous place on a wet track: the race director neutralises it
      if (!this.sc && !this.vsc && this.rain > 0.35 && chance(0.12)) this.deployVSC();
      return;
    }
    if (x.kind === 't1') this.t1Incident(c, x);
  }

  // ---------- OVERTAKING: closing in the slipstream, alongside, out-braking (continuous) ----------
  // b decides at the start of a straight whether it goes for the braking point of zone z
  tryAttack(a, b, z, gap, i) {
    if ((b.attCD || 0) > this.time || a._defBy || a.att?.def === b.key || b._defBy) return;
    const lt = b.lapTarget; let left = z.fB - frac(b.dist); if (left < 0) left += 1;
    const tLeft = left * lt; if (tLeft < 1.2) return;
    const da = this.driver(a), db = this.driver(b), duel = duelModifiers(this.state, da.id, db.id), mates = a.teamId === b.teamId;
    if (mates && (this.teamOrders[a.teamId] || 'free') === 'hold') return;
    const q = (a.lapTarget - b.lapTarget) / this.ls; // seconds per (90 s) lap the attacker is quicker
    const drs = !!(b.drs && z.drs);
    const boostMax = clamp(0.02 + (drs ? (b.train ? 0.018 : 0.04) : 0) + (b.ersMode === 'deploy' ? 0.016 : 0) - (a.ersMode === 'deploy' ? 0.012 : 0) + clamp(q, 0, 1) * 0.014, 0.008, BOOST_MAX);
    const need = (gap - OVL * 0.6) * lt / tLeft - (a.lapTarget / b.lapTarget - 1);
    // can it get alongside before the braking point? (or a late lunge into one of the big stops)
    if (need > boostMax * 1.15 && !(z.dv > 38 && gap < MIN_GAP * 1.05)) return;
    let pA = (0.03 + clamp(q - 0.04, -0.3, 1.2) * 1.6 + (drs ? 0.22 : 0) + (b.ersMode === 'deploy' ? 0.1 : 0) + (b.mode === 'push' ? 0.08 : 0) + (b.attackUntil > this.time ? 0.3 : 0) + (!b.isPlayer ? (this.realism.aiAggr - 1) * 0.15 : 0) + (db.attrs.race - 75) / 250 + (b.conf || 0) * 0.04 + duel.heat / 400) * z.w * (0.02 + 1.2 * this.track.ovt ** 1.3);
    if (!chance(clamp(pA, 0, 0.9))) return;
    const pOk = clamp(duel.pBonus + 0.1 + this.track.ovt * 0.3 + q * 0.8 + (db.attrs.race - da.attrs.race) / 110 + (drs ? 0.1 : 0) + (b.mode === 'push' ? 0.05 : 0) - (a.mode === 'push' ? 0.04 : 0) + (b.ersMode === 'deploy' ? 0.08 : 0) - (a.ersMode === 'deploy' ? 0.06 : 0) + (!b.isPlayer ? (this.realism.aiAggr - 1) * 0.1 : 0) + (b.attackUntil > this.time ? 0.1 : 0) - (a.defendUntil > this.time ? 0.18 : 0) + (b.conf || 0) * 0.04 - (a.conf || 0) * 0.03 - (z.w < 0.15 ? 0.15 : 0), 0.04, 0.92) * (0.15 + 0.85 * Math.min(1, this.track.ovt / 0.55)); // tight tracks: even a much quicker car rarely makes it stick
    b.att = { def: a.key, ph: 'close', z, t0: this.time, gap0: Math.max(gap, OVL), boostMax, pOk, pos: i, drs, blow: drs && q > 0.3 && chance(0.4), cover: chance(0.5 + (a.defendUntil > this.time ? 0.4 : 0)) };
    a._defBy = b.key;
    // covering the inside costs the defender a little on the straight
    if (b.att.cover) this.lose(a, rand(0.03, 0.1), 0.04, 0.5);
  }
  passStep(b, order) {
    const P = b.att, a = order.find((x) => x.key === P.def);
    if (!a || b.inPit > 0 || this.time - P.t0 > 18) { this.endPass(b, false, true); return; }
    const rel = b.dist - a.dist; // > 0: the attacker is ahead
    // somebody else got between them
    const ia = order.indexOf(a), ib = order.indexOf(b); if (Math.abs(ia - ib) > 1) { this.endPass(b, false, true); return; }
    const side = P.z.dir;
    if (P.ph === 'close') {
      let left = P.z.fB - frac(b.dist); if (left < -0.5) left += 1; if (left > 0.5) left -= 1;
      if (left <= 0) { this.sideBySideStart(a, b, P, rel); return; }
      // a DRS blow-by: cleared before the braking point
      if (rel > OVL * 1.05) { this.endPass(b, true); return; }
      // aim: nose alongside the defender's sidepod at the braking point (or clear ahead with a big tow)
      const tgt = P.blow ? OVL * 1.4 : -OVL * 0.35;
      const need = (tgt - rel) * b.lapTarget / Math.max(0.6, left * b.lapTarget) - (a.lapTarget / b.lapTarget - 1);
      b.boost = clamp(need, -0.03, P.boostMax);
      // without the tow to blow past, the attacker sits alongside until the braking point
      if (!P.blow) b.dist = Math.min(b.dist, a.dist + (b.dist - b._p0 > 0 ? -OVL * 0.15 : 0));
      // out of the slipstream towards the inside of the corner; the defender (maybe) covers it
      const k = clamp(1 - (-rel) / P.gap0, 0, 1);
      b.ovS = side * (0.2 + 0.6 * k); if (P.cover) a.ovS = side * 0.45 * k;
      return;
    }
    // alongside through the braking zone: the attacker on the inside, the defender squeezed to the outside
    b.boost = P.ok ? 0.01 : 0;
    b.ovS = side * 0.85; a.ovS = -side * 0.5;
    // the door is shut: the attacker cannot get his nose ahead, he has to back out
    if (!P.ok) b.dist = Math.min(b.dist, a.dist - OVL * 0.25);
    if (rel > OVL * 1.05) this.endPass(b, true);
    else if (-rel > OVL * 2 || this.time - P.tSide > 6) this.endPass(b, false);
  }
  sideBySideStart(a, b, P, rel) {
    // never got alongside: the attacker lifts and tucks back in
    if (rel < -OVL * 1.9) { this.lose(b, rand(0.03, 0.1), 0.06, 0.6); this.endPass(b, false, true); return; }
    P.ph = 'side'; P.tSide = this.time;
    P.ok = chance(P.pOk * (rel < -OVL ? 0.6 : 1));
    if (P.ok) this.lose(a, rand(0.1, 0.28) + Math.max(0, OVL * 1.3 - rel) * this.track.lap, 0.2, 0.9); // out-braked: tight line, slow exit
    else { this.lose(b, rand(0.1, 0.3) + Math.max(0, MIN_GAP + rel) * this.track.lap, 0.22, 0.9); this.lose(a, rand(0.03, 0.12), 0.08, 0.9); } // the door is shut: both lose a little
    const da = this.driver(a), db = this.driver(b), duel = duelModifiers(this.state, da.id, db.id), mates = a.teamId === b.teamId;
    if (chance(0.016 * (1.5 - db.attrs.race / 100) * duel.contactMult * (mates && b._mateRisk > this.time ? 4 : 1) * (this.rain > 0.3 ? 1.5 : 1) * this.realism.damage)) this.duelContact(a, b, P, duel, mates);
  }
  // wheel to wheel contact: both cars react
  duelContact(a, b, P, duel, mates) {
    const da = this.driver(a), db = this.driver(b);
    this.rivalHeat(a, b, 17, mates ? 'Contatto tra compagni di squadra' : 'Contatto in pista');
    const hh = duel.heat + 17;
    if (hh >= 30 || a.isPlayer || b.isPlayer) {
      this.rivalRadio(radioFury(da, db, hh), a.key, true, hh >= 40);
      this.queueRadio(5 + rnd() * 5, radioReply(db, da, hh), b.key, hh >= 60);
      this.comment(commentaryFury(da, db, hh), a.key, true);
    } else this.rivalRadio(radioContact(db, da, duel.heat), a.key, true);
    const side = P.z.dir;
    if (chance(0.3)) { this.noteIncident(a, 'crash', { others: [b.key], side: -side }); this.retire(a, 'Contatto in duello', true); }
    else { const l = rand(0.4, 1.2); this.noteIncident(a, 'contact', { loss: l, others: [b.key], side: -side, pf: this.lose(a, l, 0.35, 0.9) }); this.log(`⚠ Contatto tra ${db.name} e ${da.name}: ala danneggiata!`, 'warn', a.key, a.isPlayer || b.isPlayer); this.addDamage(a, rand(0.3, 0.9)); a.lapTarget = this.computeLap(a); this.noseCheck(a); }
    const lb = rand(0.15, 0.5); this.noteIncident(b, 'contact', { loss: lb, others: [a.key], side, pf: this.lose(b, lb, 0.2, 0.9) });
    if (chance(0.4)) { this.addDamage(b, rand(0.1, 0.4)); b.lapTarget = this.computeLap(b); }
    this.hlMark({ type: 'contact', keys: [a.key, b.key], title: `Contatto ${da.name.split(' ').pop()}–${db.name.split(' ').pop()}`, text: a.status === 'dnf' ? `${da.name} è fuori` : `Ala danneggiata per ${da.name}`, score: this.hlScore(a.status === 'dnf' ? 8 : 5.5, a, b), pre: 7, post: 6 });
    this.investigate(b, a, a.status === 'dnf');
  }
  endPass(b, ok, quiet = false) {
    const P = b.att; b.att = null; b.boost = 0; if (!P) return;
    const a = this.cars.find((x) => x.key === P.def); if (a && a._defBy === b.key) a._defBy = null;
    b.attCD = this.time + (ok ? 3 : quiet ? 2 : 6);
    if (!a) return;
    if (ok) { this.passDone(b, a, P); if (a.status === 'running') a.attCD = Math.max(a.attCD || 0, this.time + 4); return; }
    if (!quiet && P.ph === 'side' && (a.isPlayer || b.isPlayer) && chance(0.6)) this.log(`🛡 ${this.driver(b).name} si affianca a ${this.driver(a).name} in staccata, ma ${this.driver(a).name.split(' ').pop()} chiude la porta.`, 'overtake', b.key, false);
  }
  passDone(b, a, P) {
    const i = Math.max(1, P.pos || b.pos - 1);
    const da = this.driver(a), db = this.driver(b), duel = duelModifiers(this.state, da.id, db.id), mates = a.teamId === b.teamId;
    this.shake(b, 0.12); this.shake(a, -0.07); b.pstat.made++; a.pstat.lost++;
    if (a.isPlayer || b.isPlayer || i <= 3) this.log(`⇄ ${db.name} sorpassa ${da.name} per la P${i}!`, 'overtake', b.key, b.isPlayer || a.isPlayer);
    if (b.isPlayer && chance(0.35)) this.log(`📻 ${db.name.split(' ')[0]}: «${pick(['Sììì! Che sorpasso!', 'Fatto! Avanti il prossimo.', 'Era mio, era mio!', 'Ho più passo, continuo così.'])}»`, 'radio', b.key, true);
    else if (a.isPlayer && chance(0.3)) this.log(`📻 ${da.name.split(' ')[0]}: «${pick(['Non ho grip, le gomme sono andate!', 'Mi ha sorpreso alla staccata...', 'Non riesco a difendermi!'])}»`, 'radio', a.key, true);
    this.onOvertake?.(b, a);
    const visible = a.isPlayer || b.isPlayer || i <= 8;
    if (visible) this.pushTV({ kind: 'pass', key: b.key, other: a.key, pos: i, drs: !!P.drs, ers: b.ersMode === 'deploy' });
    this.rivalHeat(a, b, mates ? 4 : duel.heat > 25 ? 2.2 : 0.7, mates ? 'Sorpasso tra compagni' : 'Duelli in pista');
    if (visible) this.comment(commentaryPass({ ...db, teamName: b.team.name }, da, i, duel.heat, mates, P.drs), b.key, duel.heat >= 55 || mates);
    if ((duel.heat >= 45 || mates) && (visible || duel.heat >= 70) && chance(0.4 + duel.heat / 250)) this.rivalRadio(radioAfterPass(db, da, duel.heat, mates), chance(0.5) ? a.key : b.key);
  }
  // a mistake under pressure at a braking point: lock-up / runs wide, the car behind goes through
  pressureError(a, b, i, k) {
    const da = this.driver(a), db = this.driver(b);
    const errP = 0.0045 * 14 / Math.max(10, this._corners.length) * (1.35 - da.attrs.cons / 100) * (a.wear > 0.75 ? 2 : 1) * (this.rain > 0.3 ? 1.6 : 1) * (a.defendUntil > this.time ? 1.4 : 1) * (a.mode === 'push' ? 1.3 : 1) * this.nerves(a) * Math.min(1.6, k.w / 1.1) * (0.12 + 0.88 * Math.min(1, (this.track.ovt ?? 0.4) / 0.3)); // a mistake in a street-circuit queue rarely opens the door
    if (!chance(errP)) return false;
    const loss = rand(0.6, 2.2);
    const how = pick(['bloccaggio in staccata', 'va lungo in curva', 'sbaglia la cambiata in uscita', 'finisce sul cordolo e perde trazione']);
    this.noteIncident(a, how === 'bloccaggio in staccata' || how === 'va lungo in curva' ? 'wide' : 'contact', { loss, side: -k.dir, pf: this.lose(a, loss, 0.55, 0.9) });
    a.yieldTo = b.key; a.yieldUntil = this.time + 4;
    a.ledger.err += loss; if (how === 'bloccaggio in staccata') this.flatSpot(a);
    this.shake(a, -0.3); this.shake(b, 0.1); b.pstat.made++; a.pstat.lost++;
    if (a.isPlayer || b.isPlayer || i <= 8) { this.log(`⚠ ${da.name} sotto pressione: ${how}! ${db.name} passa per la P${i}.`, 'overtake', b.key, a.isPlayer || b.isPlayer); this.comment(`Errore di ${da.name}: ${how}, e ${db.name} non perdona!`, b.key, a.isPlayer || b.isPlayer); this.pushTV({ kind: 'pass', key: b.key, other: a.key, pos: i, err: true }); this.onOvertake?.(b, a); }
    if (a.isPlayer && chance(0.5)) this.log(`📻 ${da.name.split(' ')[0]}: «${pick(['Ho bloccato l’anteriore, scusate!', 'Non avevo più grip dietro...', 'Mi sono innervosito, errore mio.'])}»`, 'radio', a.key, true);
    return true;
  }
  // two cars on top of each other without a duel (a slow car being passed): split them across the track
  sideBySide(a, b) {
    const s = a.ovS ? -Math.sign(a.ovS) : (a._incSide ? -a._incSide : (b.grid % 2 ? 1 : -1));
    b.ovS = s * 0.8; if (!a.ovS) a.ovS = -s * 0.35;
  }

  wearMult(c, mode = c.mode) {
    const d = this.driver(c);
    const tp = c.team.car.parts.tyre ?? 75;
    let w = (1.18 - tp / 420 - d.attrs.tyre / 520) * { push: 1.32, normal: 1, save: 0.72 }[mode];
    w *= 1 + (this.trackTemp - 32) * 0.008;
    if (c.isPlayer && hasPerk(this.state, 'tyre_reader')) w *= 0.94;
    w *= SETUP_BIAS[c.bias]?.wear ?? 1;
    return w;
  }

  makePlan(c) {
    if (this.weather.plan[0] > 0.2) return null;
    if (this.endurance) return null;
    const key = c.teamId;
    if (!this.planCache[key]) this.planCache[key] = strategyOptions(this.cat, this.track, this.laps, this.scale, this.wearMult(c, 'normal'), this.pitLoss);
    const opts = this.planCache[key];
    // smarter AIs pick near-optimal strategies; weaker ones gamble
    const k = Math.min(opts.length - 1, Math.floor((1 - c.smart) * 6 * rnd()));
    const o = opts[k];
    return o.stints.map((s) => ({ c: s.c, laps: Math.max(1, Math.round(s.laps + gauss(0, 1 - c.smart))) }));
  }

  // fit a set of `comp`: a new one if any is left in the allocation, otherwise a used (scrubbed) set
  fitTyre(c, comp, start = false) {
    const s = this.sets?.[c.key];
    c.usedSet = false; c.age = 0;
    if (!s || s[comp] == null) return;
    if (s[comp] > 0) { s[comp]--; return; }
    c.age = start ? rand(1.5, 3) : rand(2.5, 5);
    c.usedSet = true;
    if (!start && c.isPlayer) this.log(`📻 Ingegnere a ${this.driver(c).name.split(' ')[0]}: «Niente set nuovi di ${COMPOUNDS[comp].name}: montiamo un treno usato.»`, 'radio', c.key, true);
  }
  // the player picked a different starting tyre in the strategy screen
  setStartTyre(c, comp) {
    const s = this.sets?.[c.key];
    if (s && s[c.tyre] != null && !c.usedSet) s[c.tyre]++;
    c.tyre = comp; this.fitTyre(c, comp, true);
  }
  setsLeft(c) { return this.sets?.[c.key] || null; }

  pickStartCompound() {
    const r = this.weather.plan[0];
    if (r > 0.55) return 'wet';
    if (r > 0.2) return this.C.compounds.includes('inter') ? 'inter' : 'wet';
    return 'medium';
  }

  get rain() {
    const leader = this.cars.reduce((a, c) => (c.dist > a ? c.dist : a), 0);
    const l = clamp(Math.floor(leader), 0, this.weather.plan.length - 1);
    const f = leader - Math.floor(leader);
    const a = this.weather.plan[l] || 0, b = this.weather.plan[l + 1] ?? a;
    return a + (b - a) * f;
  }
  get night() {
    if (!this.track.night) return 0;
    if (!this.endurance) return 1;
    const p = this.progress;
    return p > 0.38 && p < 0.72 ? 1 : 0;
  }
  get progress() { const leader = Math.max(...this.cars.map((c) => c.dist)); return clamp(leader / this.laps, 0, 1); }

  driver(c) { return this.state.drivers[c.driverIds[c.driverIdx]] || this.state.drivers[c.driverIds[0]]; }
  life(c) { return tyreModel(this.cat, c.tyre).life / (this.track.wear * this.wearMult(c, 'normal')); }

  // breakdown used by telemetry
  lapBreakdown(c) {
    const d = this.driver(c);
    const rain = this.rain;
    const m = tyreModel(this.cat, c.tyre);
    const ls = this.ls;
    const base = c.baseLap * driverFactor(d, rain, this.state) * (1 - c.setupQ * 0.005);
    const out = { base };
    out.compound = m.pace * ls;
    out.deg = degPenalty(m, c.age, this.life(c)) * ls;
    out.temp = tempPenalty(m, c.temp) * ls;
    out.fuel = this.endurance ? (c.fuel / (c.tankMax || c.fuelMax)) * 1.6 * ls : Math.max(0, c.fuel) * 3.1 * ls;
    out.lift = c.fuelSave ? FUEL_SAVE.cost * ls : 0;
    out.evo = -Math.min(1, this.progress * 2.5) * 0.45 * ls;
    out.weather = base * (weatherFactor(c.tyre, rain) - 1) + (rain > 0.05 && !m.wet ? 0 : 0);
    out.mode = { push: -0.32, normal: 0, save: 0.45 }[c.mode] * ls;
    // a DRS train: when the car ahead has DRS too, the flap only cancels his
    out.air = (c.drs ? (c.train ? -0.12 : -0.38) : 0) * ls + (c.dirty ? 0.28 * (1 - this.track.ovt * 0.5) : 0) * ls;
    out.tyreState = ((c.grain || 0) * 0.38 + (c.flat || 0)) * ls;
    out.eng = (ENGINE_MAPS[c.eng]?.pace || 0) * ls;
    out.night = this.night && this.endurance ? (0.35 - d.attrs.exp / 400 + (c.nightCare ? 0.25 : 0)) * ls : 0;
    out.ers = { deploy: -0.4, balanced: 0, harvest: 0.15 }[c.ersMode || 'balanced'] * ls * (this.cat === 'rally' ? 0 : 1);
    out.damage = (c.damage + (c.dmgFloor || 0) + (c.issue?.pace || 0)) * ls;
    out.fatigue = this.endurance && c.stintCount >= 3 ? 0.3 * (c.stintCount - 2) * ls : 0;
    return out;
  }

  computeLap(c) {
    if (this.sc) return this.track.lap * 1.38;
    if (this.vsc) return this.track.lap * 1.32;
    const b = this.lapBreakdown(c);
    let t = 0;
    for (const v of Object.values(b)) t += v;
    const d = this.driver(c);
    t += gauss(0, 0.0022 * (1.45 - d.attrs.cons / 100) * this.track.lap);
    return t;
  }

  log(text, type = 'info', key = null, important = false) {
    const lap = Math.max(1, Math.min(this.laps, Math.floor(Math.max(...(this.cars?.map?.((c) => c.dist) || [0]))) + 1));
    this.events.push({ t: this.time, lap, text, type, key, important });
    if (this.events.length > 400) this.events.shift();
  }

  // live TV commentary (throttled) — shown as subtitles in the race view
  comment(text, key = null, force = false) {
    if (!text) return;
    if (!force && this.time - this.commT < 14) return;
    this.commT = this.time;
    this.lastComm = { t: this.time, text, key };
    this.log(text, 'comm', key, false);
  }
  // driver-to-pit radio outbursts about other drivers
  rivalRadio(text, key, force = false, angry = false) { if (!text) return; if (!force && this.time - (this.rrT ?? -99) < 30) return; this.rrT = this.time; { this.log(text, 'rradio', key, true); this.lastRadio = { t: this.time, text, key, angry }; } }
  queueRadio(delay, text, key, angry) { (this.radioLater ||= []).push({ at: this.time + delay, text, key, angry }); }
  rivalHeat(a, b, amt, why) { const da = this.driver(a), db = this.driver(b); if (da && db) this.rivalEvents.push({ a: da.id, b: db.id, amt, why }); }

  setMode(key, mode) { const c = this.cars.find((x) => x.key === key); if (c && c.status === 'running') { c.mode = mode; c.lapTarget = this.computeLap(c); } }
  setErs(key, m) { const c = this.cars.find((x) => x.key === key); if (c && c.status === 'running') { c.ersMode = m; c.lapTarget = this.computeLap(c); } }
  setOrders(teamId, o) { this.teamOrders[teamId] = o; if (o === 'swap') this.log('📻 Ordine di scuderia: scambio di posizioni.', 'radio', null, true); else if (o === 'hold') this.log('📻 Ordine di scuderia: mantenete le posizioni.', 'radio', null, true); }
  setEngine(key, m) { const c = this.cars.find((x) => x.key === key); if (c && c.status === 'running' && ENGINE_MAPS[m]) { c.eng = m; c._engAuto = false; c.lapTarget = this.computeLap(c); } }
  // where the car is relative to the pit entry: a call after the entry can only be served one lap later
  pitInfo(c) {
    const frac = c.dist - Math.floor(c.dist);
    const passed = c.dist > 0 && frac > PIT_ENTRY;
    return { passed, thisLap: Math.max(1, c.lap + 1 + (passed ? 1 : 0)), nextLap: Math.max(1, c.lap + 2 + (passed ? 1 : 0)), toEntry: passed ? 0 : Math.max(0, (PIT_ENTRY - Math.max(0, frac)) * c.lapTarget) };
  }
  // player pit call. when: 'this' (first possible lap) or 'next'. Returns the lap at whose end the car boxes.
  requestPit(key, req, when = 'this') {
    const c = this.cars.find((x) => x.key === key); if (!c || c.status !== 'running') return null;
    const pi = this.pitInfo(c);
    const skip = (pi.passed ? 1 : 0) + (when === 'next' ? 1 : 0);
    c.pitReq = { ...req, minLap: skip ? c.lap + 1 + skip : 0, late: pi.passed };
    const lap = c.lap + 1 + skip;
    if (pi.passed && c.isPlayer && !c.auto) this.log(`📻 Ingegnere a ${this.driver(c).name.split(' ')[0]}: «Ingresso box già superato: ti fermi alla fine del giro ${Math.min(this.laps, lap)}.»`, 'radio', c.key, true);
    return { lap, late: pi.passed };
  }
  // pit call coming from a decision (moment / radio / advice): same pit-entry rule
  callPit(c, req) { return this.requestPit(c.key, req, 'this'); }
  // damage from a contact: mostly the front wing (replaced at the next stop), sometimes the floor (stays until the flag)
  addDamage(c, amt, floorP = 0.3) {
    if (chance(floorP)) {
      const f = amt * 0.45; c.dmgFloor = (c.dmgFloor || 0) + f; c.damage += amt - f;
      if (c.isPlayer) this.log(`📻 Ingegnere a ${this.driver(c).name.split(' ')[0]}: «Abbiamo un danno al fondo: +${f.toFixed(2)}s al giro, non si ripara ai box. L’ala invece la cambiamo alla sosta.»`, 'radio', c.key, true);
    } else c.damage += amt;
  }
  flatSpot(c, amt = rand(0.1, 0.28)) {
    if (COMPOUNDS[c.tyre].wet) return;
    c.flat = Math.min(0.7, (c.flat || 0) + amt);
    if (c.isPlayer) this.log(`📻 ${this.driver(c).name.split(' ')[0]}: «Ho spiattellato l’anteriore, sento vibrazioni!» (+${c.flat.toFixed(2)}s/giro fino al cambio gomme)`, 'radio', c.key, true);
  }
  // what a stop right now would look like: rejoin position, traffic, undercut maths on the car ahead
  pitPreview(c, comp = null) {
    if (c.status !== 'running') return null;
    const run = this.cars.filter((x) => x.status === 'running' && x !== c);
    const stat = this.endurance ? 28 : 2.6;
    const loss = this.pitLoss * (this.sc ? 0.5 : this.vsc ? 0.65 : 1) + stat;
    const pi = this.pitInfo(c);
    const myD = c.dist - loss / this.track.lap;
    const aheadAll = run.filter((x) => x.dist > myD).sort((a, b) => a.dist - b.dist);
    const behindAll = run.filter((x) => x.dist <= myD).sort((a, b) => b.dist - a.dist);
    const ah = aheadAll[0], bh = behindAll[0];
    const out = { loss, pos: aheadAll.length + 1, lap: pi.thisLap, passed: pi.passed, toEntry: pi.toEntry, ahead: null, behind: null, traffic: false, undercut: null, stack: 0 };
    if (ah) { out.ahead = { key: ah.key, name: this.driver(ah).name, gap: (ah.dist - myD) * this.track.lap, lapped: ah.dist - c.dist < -0.5 }; out.traffic = out.ahead.gap < 2.2 && ah.inPit <= 0; }
    if (bh) out.behind = { key: bh.key, name: this.driver(bh).name, gap: (myD - bh.dist) * this.track.lap };
    // team-mate boxing on the same lap: the second car queues
    const mate = this.cars.find((x) => x.teamId === c.teamId && x !== c && x.status === 'running' && x.pitReq && !(x.pitReq.minLap > x.lap + 1));
    if (mate && !this.endurance) { const g = Math.abs(mate.dist - c.dist) * this.track.lap; if (g < stat + 1.5) out.stack = Math.max(0, stat + 1.5 - g); }
    // undercut on the car directly ahead on track
    const cls = this.cars.filter((x) => x.status === 'running').sort((a, b) => b.dist - a.dist);
    const r = cls[cls.indexOf(c) - 1];
    if (r && !this.endurance && !COMPOUNDS[c.tyre].wet && !COMPOUNDS[r.tyre].wet && !this.sc && !this.vsc) {
      const gap = (r.dist - c.dist) * this.track.lap;
      if (gap < 6) {
        const nc = comp || c.plan?.[c.planIdx + 1]?.c || this.dryChoice(c, this.laps - c.dist);
        const mR = tyreModel(this.cat, r.tyre), mN = tyreModel(this.cat, nc);
        const perLap = (mR.pace + degPenalty(mR, r.age, this.life(r)) - mN.pace) * this.ls;
        const gain = perLap * 2 - 0.7 * this.ls;
        out.undercut = { key: r.key, name: this.driver(r).name, gap, gain, need: gap + 0.6, ok: gain > gap + 0.6, comp: nc };
      }
    }
    return out;
  }
  // per-lap chance of a mechanical failure (the same number the race uses)
  failChance(c, mode = c.mode, eng = c.eng) {
    const rel = c.team.car.parts.reliability;
    let p = 0.0012 * ((100 - rel) / 18) ** 2 * { push: 1.25, normal: 1, save: 0.8 }[mode] * Math.max(0.4, this.scale * 0.6);
    if (this.endurance) p *= 0.55;
    p *= this.realism.failures * (ENGINE_MAPS[eng]?.fail || 1);
    if (c.isPlayer && hasPerk(this.state, 'reliable')) p *= 0.8;
    return p * compFailMult(this.state, this.driver(c));
  }
  // reliability to the flag: chance of a retirement from here, and what nursing the car would change
  reliability(c) {
    if (c.status !== 'running') return null;
    const left = Math.max(0, this.laps - c.dist);
    const toFlag = (p) => 1 - Math.pow(1 - p * 0.55, left);
    const now = toFlag(this.failChance(c)); const nurse = toFlag(this.failChance(c, 'save', 'low'));
    let wear = null; try { wear = compFailMult(this.state, this.driver(c)); } catch { /* quick worlds */ }
    return { risk: now, nurse, wear, stress: (this.compDamage[c.key] || 0) };
  }
  // tyre life forecast: laps until the set is worn out at the current pace, with an uncertainty band
  tyreForecast(c) {
    if (c.status !== 'running') return null;
    const m = tyreModel(this.cat, c.tyre);
    const k = (Math.abs(c.temp - m.win) > 12 ? 1.25 : 1) * (COMPOUNDS[c.tyre].wet && this.rain < 0.3 ? 2.2 : 1) * (c.dirty ? 1.05 : 1) * (this.sc || this.vsc ? 0.35 : 1);
    const per = this.scale * this.track.wear * this.wearMult(c) * k;
    const life = this.life(c);
    const laps = Math.max(0, (life - c.age) / Math.max(1e-6, per));
    // the band narrows as the stint teaches us the real degradation
    const u = clamp(0.24 - c.stintLap * 0.018, 0.08, 0.24) + (this.rain > 0.1 ? 0.08 : 0);
    const lapsLeft = Math.max(0, this.laps - c.dist);
    return { laps, lo: Math.max(0, Math.floor(laps * (1 - u))), hi: Math.ceil(laps * (1 + u * 0.7)), toFlag: laps >= lapsLeft, wear: c.wear, u };
  }
  // what the pit wall guesses about the rivals around a car: tyre age, likely stop lap, threat
  rivalGuess(c, n = 2) {
    const cls = this.classification().filter((x) => x.status === 'running');
    const i = cls.indexOf(c); if (i < 0) return [];
    const out = [];
    for (let j = Math.max(0, i - n); j <= Math.min(cls.length - 1, i + n); j++) {
      const x = cls[j]; if (x === c) continue;
      const fc = this.tyreForecast(x);
      const left = this.laps - x.dist;
      // what we can see from the pit wall: compound, stint length, pace; the plan itself is hidden (noisy guess)
      const planned = x.plan?.[x.planIdx] ? Math.max(0, x.plan[x.planIdx].laps - x.stintLap) : null;
      const guess = fc && fc.laps < left - 0.5 ? Math.round(((planned ?? fc.laps * 0.85) * 0.6 + fc.laps * 0.85 * 0.4) + ((x.key.length * 7 + x.lap) % 3) - 1) : null;
      const gap = (x.dist - c.dist) * this.track.lap;
      out.push({ key: x.key, name: this.driver(x).name, pos: j + 1, gap, tyre: x.tyre, age: x.stintLap, wear: x.wear, stops: x.pitStops,
        stopIn: guess == null ? null : Math.max(0, guess), stopLap: guess == null ? null : x.lap + 1 + Math.max(0, guess), pace: (x.lastLap && c.lastLap) ? x.lastLap - c.lastLap : null });
    }
    return out;
  }
  // overcut: what staying out N more laps on the current set does against a rival who just stopped
  overcut(c, r, n = 2) {
    const mC = tyreModel(this.cat, c.tyre), mR = tyreModel(this.cat, r.tyre);
    const cold = 0.9 * this.ls; // the rival's out-lap on cold tyres
    const perLap = (mR.pace - (mC.pace + degPenalty(mC, c.age, this.life(c)))) * this.ls;
    return { gain: perLap * n + cold, n };
  }
  cancelPit(key) { const c = this.cars.find((x) => x.key === key); if (c) c.pitReq = null; }
  setOrder(key, k, v) { const c = this.cars.find((x) => x.key === key); if (c) { c.so ||= defaultOrders(); c.so[k] = v; } }

  // ---------- FUEL ----------
  // laps of fuel in hand beyond what the remaining distance needs at the normal rate (negative = short)
  fuelMargin(c) {
    if (this.endurance) return null;
    const left = Math.max(0, this.laps - c.dist);
    return c.fuel * this.laps - left;
  }
  setFuelLoad(c, load) { if (this.endurance) return; c.fuel = c.fuelMax = clamp(load, 0.9, 1.08); c.lapTarget = this.computeLap(c); }
  setFuelSave(key, on) { const c = this.cars.find((x) => x.key === key); if (!c || c.status !== 'running') return; c.fuelSave = !!on; c._saveAuto = false; c._saveOff = !on && (this.fuelMargin(c) ?? 1) < 0; c.lapTarget = this.computeLap(c); }
  fuelManage(c) {
    if (this.endurance || c.status !== 'running') return;
    const left = this.laps - c.dist; if (left < 0.3) return;
    const m = this.fuelMargin(c);
    // the race need is computed at the normal rate; lift & coast saves (1 - cons) per lap
    if (m < (c.isPlayer ? -0.05 : 0.03) && !c.fuelSave && !c._saveOff) {
      c.fuelSave = true; c._saveAuto = true;
      if (c.isPlayer) this.log(`📻 Ingegnere a ${this.driver(c).name.split(' ')[0]}: «Siamo corti di ${(-m).toFixed(1)} giri di benzina: lift and coast, alza prima delle staccate.»`, 'radio', c.key, true);
    } else if (c.fuelSave && c._saveAuto && m > 0.3) {
      c.fuelSave = false; c._saveAuto = false;
      if (c.isPlayer) this.log(`📻 Ingegnere a ${this.driver(c).name.split(' ')[0]}: «Benzina a posto, puoi tornare a spingere normalmente.»`, 'radio', c.key, true);
    }
    if (c.isPlayer && c._saveOff && m < -0.6 && !c._fuelAlarm) { c._fuelAlarm = true; this.log(`📻 Ingegnere: «Senza lift and coast non arriviamo alla fine! Mancano ${(-m).toFixed(1)} giri di benzina.»`, 'radio', c.key, true); }
  }

  // ---------- PLAYER STRATEGY ----------
  stratCtx(c) { return { cat: this.cat, track: this.track, scale: this.scale, wm: this.wearMult(c, 'normal'), pitLoss: this.pitLoss + (this.endurance ? 25 : 2.4), comps: this.C.compounds }; }
  // the car reached the planned stop lap: box (dry plans only, unless the player disabled it)
  planPit(c) {
    if (this.endurance || !c.plan || c.planAuto === false || COMPOUNDS[c.tyre].wet) return;
    const st = c.plan[c.planIdx], nx = c.plan[c.planIdx + 1];
    if (!st || !nx) return;
    if (c.stintLap >= st.laps) {
      c.pitReq = { compound: nx.c, fuel: true, crew: c.crew, repair: c.repair !== false };
      this.log(`📻 Ingegnere a ${this.driver(c).name.split(' ')[0]}: «Box, box: sosta ${c.planIdx + 1} come da piano, gomme ${COMPOUNDS[nx.c].name}.»`, 'radio', c.key, true);
    }
  }
  // keep the plan in sync with the stop that actually happened
  planAfterStop(c, comp) {
    if (COMPOUNDS[comp].wet) { c.plan = null; c.planIdx = 0; return; }
    if (!c.plan) return;
    const done = c.stintLap;
    c.plan[c.planIdx].laps = Math.max(1, done);
    if (!c.plan[c.planIdx + 1]) c.plan.push({ c: comp, laps: 1 });
    c.planIdx++;
    c.plan[c.planIdx].c = comp;
    normalizePlan(c.plan, this.laps);
  }
  // endurance: pit request honouring the fuel / tyre / driver plan
  endPitReq(c) {
    const p = c.endPlan || { fuelFrac: 1, tyreEvery: 1, swapEvery: 1, comp: null };
    const n = (c.pitStops || 0) + 1;
    const wear = c.age / this.life(c);
    const left = this.laps - c.dist;
    const tyres = wear > 0.8 || n % (p.tyreEvery || 1) === 0;
    const comp = tyres ? (COMPOUNDS[c.tyre].wet ? c.tyre : (p.comp || this.dryChoice(c, left))) : null;
    const forced = c.forceSwap; c.forceSwap = false;
    // never take more fuel than the distance still needs
    const need = (left + 0.4) / (c.tankMax || 1);
    const frac = clamp(Math.min(p.fuelFrac ?? 1, need), 0.25, 1);
    return { compound: comp, fuel: true, fuelFrac: frac, swap: c.driverIds.length > 1 && (forced || (n % (p.swapEvery || 1) === 0 && !c.stayIn)), crew: c.crew };
  }
  setEndPlan(c, p) { c.endPlan = { ...p }; c.fuel = c.fuelMax = c.tankMax * clamp(p.fuelFrac ?? 1, 0.3, 1); c.lapTarget = this.computeLap(c); }

  // remaining race from the current lap: first stint continues on the current tyre
  replan(c, stops = null) {
    if (this.endurance || COMPOUNDS[c.tyre].wet) return null;
    const L = Math.max(1, this.laps - c.lap);
    const usedDry = [...c.compoundsUsed].filter((x) => !COMPOUNDS[x].wet);
    const opts = optimise(this.stratCtx(c), { L, first: { c: c.tyre, age: c.age }, stops, maxStops: 3, usedDry, mustTwo: !this.weather.isRain && (this.C.id === 'formula' || this.C.id === 'junior') });
    return opts[0] || null;
  }
  remainingPlan(c) {
    if (!c.plan) return [{ c: c.tyre, laps: Math.max(1, this.laps - c.lap) }];
    const rest = c.plan.slice(c.planIdx).map((s) => ({ ...s }));
    rest[0].laps = Math.max(1, rest[0].laps - c.stintLap);
    const total = rest.reduce((a, s) => a + s.laps, 0);
    rest[rest.length - 1].laps += Math.max(1, this.laps - c.lap) - total;
    if (rest[rest.length - 1].laps < 1) rest[rest.length - 1].laps = 1;
    return rest;
  }
  // write a remaining-race plan (first stint = current tyre) back into the car's full plan
  applyRemaining(c, stints) {
    const head = c.plan ? c.plan.slice(0, c.planIdx).map((s) => ({ ...s })) : [];
    const cur = { c: c.tyre, laps: c.stintLap + stints[0].laps };
    c.plan = [...head, cur, ...stints.slice(1).map((s) => ({ ...s }))];
    c.planIdx = head.length;
    normalizePlan(c.plan, this.laps);
    c.planAuto = true;
  }
  // live engineer recommendation for a player car (cached per lap / situation)
  advise(c) {
    if (c.status !== 'running') return null;
    const key = `${c.lap}|${c.tyre}|${!!this.sc}|${!!this.vsc}|${Math.round(this.rain * 10)}|${c.pitReq ? 1 : 0}|${c.planIdx}|${(c.plan || []).map((s) => s.c + s.laps).join(',')}|${c.fuelSave}`;
    if (c._adv && c._adv.k === key) return c._adv.v;
    let v = null;
    try { v = this.computeAdvice(c); } catch (e) { console.warn(e); }
    c._adv = { k: key, v };
    return v;
  }
  computeAdvice(c) {
    const left = this.laps - c.dist;
    const comp = COMPOUNDS[c.tyre];
    const rain = this.rain;
    const wetC = this.C.compounds.includes('inter') ? 'inter' : 'wet';
    const nextRain = Math.max(...this.weather.plan.slice(c.lap + 1, c.lap + 3), 0);
    if (c.pitReq) return null;
    if (!comp.wet && (rain > 0.3 || (nextRain > 0.4 && rain > 0.12)) && left > 1.5) { const w = rain > 0.7 ? 'wet' : wetC; return { id: 'wet', urgent: true, text: `Pioggia in aumento: box subito per le ${COMPOUNDS[w].name}.`, act: { pit: w } }; }
    if (comp.wet && rain < 0.1 && left > 2 && !this.endurance) {
      const dry = this.dryChoice(c, left);
      return { id: 'dry', urgent: true, text: `La pista è asciutta: rientra per le ${COMPOUNDS[dry].name} e arriva in fondo.`, act: { pit: dry } };
    }
    if (this.endurance) {
      const p = c.endPlan;
      if (c.stintCount >= 2 && c.driverIds.length > 1 && !(p && p.swapEvery === 1)) return { id: 'tired', text: `${this.driver(c).name} è al ${c.stintCount + 1}° stint di fila: alla prossima sosta cambia pilota.`, act: { endPlan: { ...(p || { fuelFrac: 1, tyreEvery: 1, comp: null }), swapEvery: 1 } } };
      if ((this.sc || this.vsc) && c.fuel < c.tankMax * 0.45 && left > 2) return { id: 'sc', urgent: true, text: `${this.sc ? 'Safety car' : 'Slow zone'}: rabbocca ora, la sosta costa molto meno.`, act: { pitEnd: true } };
      return null;
    }
    if (comp.wet) return null;
    if (this.fuelMargin(c) < -0.4 && !c.fuelSave) return { id: 'fuel', urgent: true, text: `Mancano ${(-this.fuelMargin(c)).toFixed(1)} giri di benzina: attiva il lift and coast.`, act: { fuelSave: true } };
    const ctx = this.stratCtx(c);
    const cur = this.remainingPlan(c);
    const curCost = planCost(ctx, cur, { age: c.age });
    const mustTwo = !this.weather.isRain && (this.C.id === 'formula' || this.C.id === 'junior');
    // safety car: a cheaper stop now?
    if ((this.sc || this.vsc) && left > 3 && c.wear > 0.28) {
      const disc = this.pitLoss * (this.sc ? 0.5 : 0.35);
      const alt = optimise(ctx, { L: Math.max(1, this.laps - c.lap - 1), maxStops: Math.max(0, cur.length - 2), usedDry: [...c.compoundsUsed].filter((x) => !COMPOUNDS[x].wet), mustTwo })[0];
      if (alt) {
        const stopNow = planCost(ctx, [{ c: c.tyre, laps: 1 }], { age: c.age }) + ctx.pitLoss - disc + alt.time;
        if (stopNow < curCost - 1) return { id: 'sc', urgent: true, text: `${this.sc ? 'Safety car' : 'VSC'}: fermati ora per le ${COMPOUNDS[alt.stints[0].c].name}${alt.stints.length > 1 ? ` (poi ${alt.stints.slice(1).map((s) => COMPOUNDS[s.c].short).join('-')})` : ' fino alla fine'}. Guadagno stimato ${(curCost - stopNow).toFixed(1)}s.`, act: { plan: [{ c: c.tyre, laps: 1 }, ...alt.stints] } };
      }
    }
    // wear above the plan: bring the stop forward
    if (cur.length > 1) {
      const dA = this.scale * this.track.wear * this.wearMult(c, 'normal');
      const life = this.life(c);
      const wearAtStop = (c.age + cur[0].laps * dA) / life;
      if (wearAtStop > 1.06 && cur[0].laps > 1) {
        const safe = Math.max(1, Math.floor((life * 0.98 - c.age) / dA));
        if (safe < cur[0].laps) {
          const np = cur.map((s) => ({ ...s })); const d = np[0].laps - safe; np[0].laps = safe; np[1].laps += d;
          return { id: 'early', urgent: safe <= 2, text: `Le gomme calano più del previsto (usura ${Math.round(wearAtStop * 100)}% alla sosta): anticipa il box di ${d} ${d === 1 ? 'giro' : 'giri'}, al giro ${c.lap + safe}.`, act: { plan: np } };
        }
      }
    }
    const best = this.replan(c);
    if (best && best.time < curCost - 1.5) {
      const ns = best.stints.length - 1;
      const txt = ns !== cur.length - 1 ? `Passa a ${ns === 0 ? 'nessuna sosta' : ns === 1 ? '1 sosta' : ns + ' soste'}` : 'Ritocca il piano';
      const pl = best.stints.length > 1 ? ` (box al giro ${c.lap + best.stints[0].laps}, ${best.stints.slice(1).map((s) => COMPOUNDS[s.c].short).join('-')})` : '';
      return { id: 'replan', urgent: best.stints[0].laps <= 1, text: `${txt}${pl}: guadagno stimato ${(curCost - best.time).toFixed(1)}s.`, act: { plan: best.stints } };
    }
    if (cur.length > 1 && cur[0].laps <= 3) return { id: 'info', text: `Piano: box tra ${cur[0].laps} ${cur[0].laps === 1 ? 'giro' : 'giri'} per le ${COMPOUNDS[cur[1].c].name}.` };
    return { id: 'ok', text: 'Il piano attuale è ancora il migliore. Avanti così.' };
  }
  acceptAdvice(key) {
    const c = this.cars.find((x) => x.key === key); if (!c) return null;
    const a = this.advise(c); if (!a?.act) return null;
    if (a.act.plan) this.applyRemaining(c, a.act.plan);
    if (a.act.fuelSave) this.setFuelSave(key, true);
    if (a.act.endPlan) c.endPlan = { ...a.act.endPlan };
    if (a.act.pitEnd) this.callPit(c, this.endPitReq(c));
    if (a.act.pit) this.callPit(c, { compound: a.act.pit, fuel: true, crew: c.crew, repair: c.repair !== false });
    else if (a.act.plan && a.act.plan[0].laps <= 1 && a.act.plan[1]) this.callPit(c, { compound: a.act.plan[1].c, fuel: true, crew: c.crew, repair: c.repair !== false });
    this.decisions.push({ id: ++this.radioId, t: this.time, lap: Math.min(this.laps, c.lap + 1), type: 'advice', prio: 2, title: `Consiglio dell’ingegnere · ${this.driver(c).name}`, asked: a.text, choice: 'Accettato', def: 'Accettato', by: 'player', why: null, keys: [c.key], pos0: c.pos, lap0: c.lap, wait: 0, out: null });
    c._adv = null;
    this.log(`📻 Muretto a ${this.driver(c).name.split(' ')[0]}: «${a.text.split(/[:.]/)[0]}. Confermato.»`, 'radio', c.key, true);
    return a;
  }

  // weather tyre call with hysteresis (no flip-flopping between compounds); react > 0 = slower to react
  wxCall(c, react = 0) {
    const rain = this.rain;
    const lapsLeft = this.laps - c.dist;
    const comp = COMPOUNDS[c.tyre];
    const wetC = this.C.compounds.includes('inter') ? 'inter' : 'wet';
    const hasInter = wetC === 'inter';
    let wantWet = null;
    if (!comp.wet) { if (rain > 0.25 + react) wantWet = rain > 0.72 ? 'wet' : wetC; }
    else if (c.tyre === 'inter') { if (rain > 0.78) wantWet = 'wet'; }
    else if (c.tyre === 'wet' && hasInter && rain < 0.42) wantWet = 'inter';
    const urgent = !comp.wet && rain > 0.4;
    if (wantWet && c.tyre !== wantWet && lapsLeft > 1.5 && (c.stintLap >= 2 || urgent)) return wantWet;
    if (comp.wet && rain < 0.1 - react * 0.3 && lapsLeft > 2 && c.stintLap >= 2) return this.dryChoice(c, lapsLeft);
    return null;
  }

  aiThink(c) {
    const rain = this.rain;
    const lapsLeft = this.laps - c.dist;
    const comp = COMPOUNDS[c.tyre];
    const react = c.aiRainReact * (1.2 - c.smart);
    { const w = this.wxCall(c, react); if (w) { if (!COMPOUNDS[w].wet) c.plan = null; return this.req(c, w); } }
    if (this.endurance) {
      if (c.fuel < 1.25 && lapsLeft > 0.9) {
        const wear = c.age / this.life(c);
        const tyre = wear > 0.55 ? (comp.wet && rain > 0.12 ? c.tyre : this.dryChoice(c, lapsLeft)) : null;
        return { compound: tyre, fuel: true, swap: c.stintCount >= 2 || !!c._aiSwap };
      }
      return null;
    }
    const wear = c.age / this.life(c);
    // follow the plan
    if (c.plan && !comp.wet) {
      const st = c.plan[c.planIdx];
      const isLast = c.planIdx >= c.plan.length - 1;
      if (!isLast && lapsLeft > 5 && !this.sc && !this.vsc) {
        // cover a rival's undercut attempt
        if (c._cover && c.stintLap >= st.laps * 0.55) { c._cover = false; c.planIdx++; if (c.pos <= 10) this.log(`🧠 ${this.driver(c).name} risponde subito alla sosta del rivale.`, 'pit', c.key, false); return this.req(c, c.plan[c.planIdx].c); }
        c._cover = false;
        // stuck behind a slower car: try the undercut
        c._stuck = c.gapAhead < 1.4 ? (c._stuck || 0) + 1 : 0;
        if (c._stuck >= 2 && c.stintLap >= st.laps * 0.7 && wear > 0.45 && chance(0.2 + c.smart * 0.35)) { c._stuck = 0; c.planIdx++; c._undercut = true; return this.req(c, c.plan[c.planIdx].c); }
      }
      // late safety car on the final stint: free stop for fresh tyres
      if ((this.sc || this.vsc) && isLast && wear > 0.42 && lapsLeft > 3 && lapsLeft < this.laps * 0.45 && chance(0.2 + c.smart * 0.45)) return this.req(c, this.dryChoice(c, lapsLeft));
      if (!isLast && (c.stintLap >= st.laps || wear > 0.98) && lapsLeft > 2) {
        c.planIdx++;
        return this.req(c, c.plan[c.planIdx].c);
      }
      // safety car opportunity
      if ((this.sc || this.vsc) && !isLast && c.stintLap >= st.laps * 0.65 && chance(0.4 + c.smart * 0.5)) { c.planIdx++; return this.req(c, c.plan[c.planIdx].c); }
      if (isLast && wear > 1.05 && lapsLeft > 4) return this.req(c, this.dryChoice(c, lapsLeft));
      return null;
    }
    if (!comp.wet && wear > 0.9 && lapsLeft > 2.5) return this.req(c, this.dryChoice(c, lapsLeft));
    if (comp.wet && wear > 0.95 && lapsLeft > 3) return this.req(c, c.tyre);
    if (!this.weather.isRain && c.compoundsUsed.size < 2 && lapsLeft < 4 && lapsLeft > 1.2 && !comp.wet) return this.req(c, c.tyre === 'medium' ? 'hard' : 'medium');
    return null;
  }
  req(c, compound) { return { compound, fuel: true, swap: this.endurance && (c.stintCount >= 2 || !!c._aiSwap) }; }
  // AI (and "engineer on auto") pace and engine-map management
  aiPace(c) {
    if (this.sc || this.vsc || c.issue) return;
    const wear = c.age / this.life(c); const left = this.laps - c.dist;
    const st = c.plan?.[c.planIdx]; const toStop = st && c.plan[c.planIdx + 1] ? st.laps - c.stintLap : left;
    let mode = 'normal', eng = 'std';
    if (c.smart > 0.6 && !COMPOUNDS[c.tyre].wet) {
      if (toStop <= 2 && toStop < left && wear < 0.9 && c.stintLap > 3) mode = 'push'; // in-laps: use up what is left of the set
      else if (left <= 3 && wear < 0.8 && c.gapAhead < 2.5) mode = 'push';
      else if (wear > 0.92 && toStop > 3) mode = 'save';
    }
    // pit-wall personality (stable per team): aggressive walls use the Spinta map earlier, conservative ones nurse fragile cars
    const style = c.aiStyle ||= (() => { const h = [...String(c.teamId)].reduce((a, ch) => a + ch.charCodeAt(0), 0) % 3; return ['aggr', 'balanced', 'cons'][h]; })();
    const winHigh = style === 'aggr' ? 0.3 : style === 'cons' ? 0.1 : 0.18;
    if (!this.endurance && c.smart > 0.7 && left < this.laps * winHigh && c.gapAhead < 1.5 && (c.team.car.parts.reliability ?? 75) > (style === 'aggr' ? 60 : 68)) eng = 'high';
    else if (c.smart > 0.75 && left < this.laps * 0.25 && c.gapAhead > 12 && c.pos > 1 && (this.fuelMargin(c) ?? 1) < 0.3) eng = 'low';
    else if (style !== 'aggr' && c.smart > 0.5 && left > 3 && c.lap % 3 === 0) { const r = this.reliability(c); if (r && r.risk > (style === 'cons' ? 0.1 : 0.16)) { eng = 'low'; if (c.eng !== 'low' && c.pos <= 10 && !c._nurseTV) { c._nurseTV = true; this.comment(`${this.driver(c).name} sembra aver abbassato il ritmo: al muretto ${c.team.short || c.team.name} temono per l’affidabilità.`, c.key); } } }
    if (c._nurseTV && eng !== 'low' && c.eng === 'low' && style !== 'aggr') eng = 'low';
    if (mode !== c.mode || eng !== c.eng) { c.mode = mode; c.eng = eng; }
  }
  // standing orders of a player car: automatic push / conserve triggers
  soPace(c) {
    const so = c.so || {}; if ((!so.pushTrig && !so.saveTrig) || c.issue || c.attackUntil > this.time || c.defendUntil > this.time || this.sc || this.vsc) return;
    const win = tyreModel(this.cat, c.tyre).win; const first = this.driver(c).name.split(' ')[0];
    const ahead = this.cars.find((x) => x.pos === c.pos - 1);
    let want = null;
    if (so.saveTrig && (c.wear > 0.75 || c.temp > win + 13 || (c.grain || 0) >= 0.5)) want = 'save';
    else if (so.pushTrig && c.gapAhead < 1.3 && c.wear < 0.6 && ahead && ahead.teamId !== c.teamId) want = 'push';
    else if (c._soMode) want = 'normal';
    if (want && want !== c.mode) {
      c.mode = want; c._soMode = want !== 'normal';
      if (want === 'push' && c.ers > 40) c.ersMode = 'deploy'; else if (c.ersMode === 'deploy' && want !== 'push') c.ersMode = 'balanced';
      this.log(`📻 Ordine permanente → ${first}: ${want === 'push' ? 'attacca, il rivale è a tiro' : want === 'save' ? 'gestisci le gomme' : 'torna al ritmo normale'}.`, 'radio', c.key, false);
    }
  }
  // endurance: maximum drive time per driver (in sim laps)
  maxDrive(c) { return Math.ceil(this.laps * (c.driverIds.length >= 3 ? 0.5 : 0.66)); }
  driveTime(c) {
    if (c.driverIds.length < 2) return;
    const i = c.driverIdx; const n = c.driveLaps[i] = (c.driveLaps[i] || 0) + 1; const max = this.maxDrive(c);
    const d = this.driver(c);
    if (n > max && !(c._drivePen ||= {})[i]) { c._drivePen[i] = true; c.forceSwap = true; c._aiSwap = true; this.penalize(c, 'drive', 30, 0, `30s: ${d.name} ha superato il tempo massimo di guida`); }
    else if (n >= Math.floor(max * 0.85) && !c._driveAsked && this.laps - c.dist > 2) {
      c._driveAsked = true;
      if (c.auto || !this.momentsOn) { c._aiSwap = true; c.forceSwap = true; return; }
      this.pushMoment({ type: 'drive', key: c.key, cd: 30, sc0: c.driverIdx, title: `Tempo di guida · ${d.name}`, text: `${d.name} ha guidato ${n} giri su un massimo di ${max} consentiti dal regolamento. Se supera il limite scatta una penalità di 30 secondi.`,
        options: [
          { label: 'Cambio pilota alla prossima sosta', desc: 'Nessun tempo perso se la sosta arriva entro il limite', act: 'swapnext', radio: 'Alla prossima sosta cambio pilota, sei al limite del tempo di guida.' },
          { label: 'Sosta subito per il cambio', desc: 'Sicuro, ma è una sosta anticipata', act: 'swapnow', radio: 'Box, box: cambio pilota.' },
        ] });
    }
  }
  // cars being lapped: blue flags cost a little to both, a lot if the backmarker ignores them
  lapTraffic(c) {
    const m = (c._lapd ||= {});
    for (const x of this.cars) {
      if (x === c || x.status !== 'running' || x.inPit > 0) continue;
      const n = Math.max(0, Math.floor(c.dist - x.dist + 1e-6)); const prev = m[x.key] || 0; m[x.key] = n;
      if (n < 1 || n <= prev) continue;
      const dx = this.driver(x), dc = this.driver(c);
      const ignore = !x.isPlayer && chance(0.03 * (1.4 - dx.attrs.cons / 100));
      const loss = rand(0.15, 0.6) * (1.35 - dc.attrs.race / 100) * (ignore ? 3.5 : 1) * (this.rain > 0.3 ? 1.4 : 1);
      const xl = rand(0.4, 1.1);
      this.lose(c, loss, 0.12); c.ledger.traffic += loss; this.lose(x, xl, 0.2); x.ledger.traffic += xl;
      if (ignore) { this.log(`🔵 ${dx.name} ignora le bandiere blu davanti a ${dc.name}!`, 'warn', c.key, c.isPlayer); if (chance(0.5)) this.penalize(x, 'blue', 5, 0, '5s per bandiere blu ignorate'); }
      else if (c.isPlayer && loss > 0.4) this.log(`🔵 Doppiaggio: ${dc.name} perde ${loss.toFixed(1)}s dietro ${dx.name}.`, 'info', c.key, false);
      else if (x.isPlayer) this.log(`🔵 Bandiere blu per ${dx.name}: lascia passare ${dc.name} (−${xl.toFixed(1)}s).`, 'info', x.key, false);
    }
  }
  // ---------- RED FLAG: race suspended, free tyre change, standing restart ----------
  redFlag(why = 'incidente') {
    this.vsc = null;
    this.sc = { laps: 2, startLap: Math.floor(this.progress * this.laps), red: true, warned: true };
    this.scCount++; this.redDone = true; this.redCount = (this.redCount || 0) + 1;
    this.log(`🟥 BANDIERA ROSSA (${why}): gara sospesa. Le auto rientrano in pit lane in fila: cambio gomme libero, riparazioni consentite, poi ripartenza da fermo.`, 'sc', null, true);
    this.pushTV({ kind: 'sc', title: 'Bandiera rossa', text: 'Gara sospesa · cambio gomme libero · ripartenza da fermo' });
    this.comment('Bandiera rossa! Gara sospesa: tutti in pit lane, si potrà cambiare gomme e riparare le auto.', null, true);
    for (const c of this.cars) c.lapTarget = this.computeLap(c);
    const mine = this.mine().filter((c) => this.laps - c.dist > 2);
    if (!mine.length) return;
    const wetNow = this.redWet();
    const fresh = wetNow || this.dryChoice(mine[0], this.laps - mine[0].dist);
    const opts = [{ label: `Gomme nuove: ${COMPOUNDS[fresh].name}`, desc: 'Cambio gratuito durante la sospensione: riparti con gomme fresche', act: 'redtyre', v: 'auto', radio: 'Bandiera rossa: montiamo gomme nuove per la ripartenza.' }];
    if (!wetNow && fresh !== 'soft' && this.C.compounds.includes('soft')) opts.push({ label: 'Soft per lo sprint finale', desc: 'Massimo grip alla ripartenza, ma potrebbero non arrivare in fondo', act: 'redtyre', v: 'soft', radio: 'Bandiera rossa: montiamo le soft, si attacca alla ripartenza.' });
    opts.push({ label: 'Tieni le gomme attuali', desc: 'Nessun cambio: ha senso solo se sono quasi nuove', act: 'redtyre', v: 'keep', radio: 'Teniamo queste gomme per la ripartenza.' });
    this.pushMoment({ type: 'red', key: 'all', keys: mine.map((c) => c.key), cd: 5, title: '🟥 Bandiera rossa: gara sospesa', text: `Cambio gomme libero e ala riparata senza perdere posizioni. ${mine.map((c) => `${this.driver(c).name}: P${c.pos}, ${COMPOUNDS[c.tyre].name} al ${Math.round(c.wear * 100)}%`).join(' · ')}. Restano ${Math.round(this.laps - mine[0].dist)} giri: si riparte da fermo, dalla griglia.`, options: opts });
  }
  redWet() { return this.rain > 0.55 ? 'wet' : this.rain > 0.2 ? (this.C.compounds.includes('inter') ? 'inter' : 'wet') : null; }
  redRestart() {
    const wetNow = this.redWet();
    for (const c of this.cars) {
      if (c.status !== 'running') continue;
      const left = this.laps - c.dist;
      let comp;
      if (c.isPlayer && !c.auto) { const v = c.redTyre ?? 'auto'; comp = v === 'keep' ? null : v === 'auto' ? (wetNow || this.dryChoice(c, left)) : v; c.redTyre = null; }
      else comp = wetNow && !COMPOUNDS[c.tyre].wet ? wetNow : (c.wear > 0.12 || (COMPOUNDS[c.tyre].wet && !wetNow) ? (wetNow || this.dryChoice(c, left)) : null);
      // a box call still pending: the free change during the suspension serves it, and the engineer says so
      if (c.pitReq && comp && c.isPlayer && !c.auto) this.log(`📻 Ingegnere a ${this.driver(c).name.split(' ')[0]}: «Gomme cambiate durante la bandiera rossa: la sosta prevista è annullata.»`, 'pit', c.key, true);
      c.damage = 0; c.inPit = 0; if (comp) c.pitReq = null;
      if (comp) {
        const from = c.tyre, fromAge = c.stintLap;
        if (c.isPlayer && !c.auto) this.planAfterStop(c, comp); else c.plan = null;
        c.tyre = comp; this.fitTyre(c, comp); c.compoundsUsed.add(comp); c.stintLap = 0; c.flat = 0; c.grain = 0; c.hot = 0;
        this.stopsLog.push({ key: c.key, lap: c.lap, from, to: comp, stat: 0, laps: fromAge, sc: true, red: true });
      }
      c.temp = this.endurance ? 80 : 78;
    }
    this.log('🟢 Semafori spenti: ripartenza da fermo dopo la bandiera rossa!', 'sc', null, true);
    this.pushTV({ kind: 'restart', title: 'Ripartenza da fermo', text: 'Si riparte dalla griglia dopo la bandiera rossa' });
    this.restartScramble(true);
  }

  dryChoice(c, lapsLeft) {
    const realLeft = lapsLeft * this.scale * this.track.wear * this.wearMult(c, 'normal');
    if (this.endurance) return lapsLeft < this.stintLaps * 1.2 ? 'soft' : 'medium';
    let comp = realLeft < 16 ? 'soft' : realLeft < 27 ? 'medium' : 'hard';
    const dryUsed = [...c.compoundsUsed].filter((x) => !COMPOUNDS[x].wet);
    if (!this.weather.isRain && dryUsed.length === 1 && dryUsed[0] === comp) comp = comp === 'medium' ? (realLeft < 20 ? 'soft' : 'hard') : 'medium';
    return comp;
  }

  // ---------- KEY MOMENTS: the race pauses and the player must decide ----------
  pushMoment(m) {
    if (!this.momentsOn) return;
    const k = m.type + ':' + (m.key || '');
    if (this.momentCD[k] && this.time - this.momentCD[k] < (m.cd || 120)) return;
    if (this.moments.some((x) => x.type === m.type && x.key === m.key)) return;
    // tactical calls (battles, undercuts, team-mates) are spaced out: at most one every ~3 laps
    const tactical = TACTICAL.has(m.type);
    if (tactical && this.time - (this._tacT ?? -1e9) < this.track.lap * 3) return;
    if (tactical) this._tacT = this.time;
    this.momentCD[k] = this.time;
    const mm = { id: ++this.radioId, prio: MOMENT_PRIO[m.type] || 2, t0: this.time, ...m };
    mm.ttl = m.ttl || MOMENT_TTL[m.type] || 40;
    mm.until = this.time + Math.max(mm.ttl, (this.minReal || 0) * (this.uiSpeed || 1));
    try { mm.def = clamp(this.engineerChoice(mm) | 0, 0, mm.options.length - 1); } catch { mm.def = 0; }
    this.learnedDefault(mm);
    this.moments.push(mm);
    // standing orders, "the engineer decides" and auto-handled minor calls never reach the pit wall
    const pol = this.policyChoice(mm);
    if (pol) this.resolveMoment(mm.id, pol.i, pol.by);
  }
  // the engineer learns the player's habits: after a few answers to the same kind of call, a clear preference
  // becomes the default of tactical calls (major calls keep the engineer's reasoning, with a reminder)
  prefKey(m) { return m.type + (m.sub ? ':' + m.sub : ''); }
  prefs() { if (!this._prefs) { try { this._prefs = { ...(getSettings().engPrefs || {}) }; } catch { this._prefs = {}; } } return this._prefs; }
  learnedDefault(mm) {
    const p = this.prefs()[this.prefKey(mm)]; if (!p || p.n < 2.5 || !Array.isArray(p.c)) return;
    const j = p.c.indexOf(Math.max(...p.c)); const share = p.c[j] / p.n;
    const opt = mm.options[j]; if (!opt || share < 0.7 || p.c.length !== mm.options.length) return;
    if (j === mm.def) { mm.text = `${mm.text} Siamo d’accordo: è anche la tua scelta abituale.`; return; }
    if (mm.prio <= 2) { mm.engDef = mm.def; mm.def = j; mm.learned = true; mm.text = `${mm.text} Io direi «${mm.options[mm.engDef].label}», ma di solito scegli «${opt.label}» (${Math.round(share * 100)}% delle volte): la imposto come predefinita.`; }
    else mm.text = `${mm.text} Di solito scegli «${opt.label}», ma qui consiglio «${mm.options[mm.def].label}».`;
  }
  notePref(m, i) {
    const k = this.prefKey(m); const P = this.prefs(); const p = P[k] && P[k].c?.length === m.options.length ? P[k] : { n: 0, c: m.options.map(() => 0) };
    // recent answers count more: old habits fade
    p.n = 0; p.c = p.c.map((x, j) => +(x * 0.9 + (j === i ? 1 : 0)).toFixed(2)); p.n = +p.c.reduce((a, b) => a + b, 0).toFixed(2);
    P[k] = p; try { setSettings({ engPrefs: P }); } catch { /* headless */ }
  }
  momentCars(m) { return (m.keys || [m.key]).map((k) => this.cars.find((x) => x.key === k)).filter(Boolean); }
  // the pit wall UI shows the call: the window is (re)computed for the speed the game now runs at
  presentMoment(id, speed = 1, minReal = this.minReal || 0) { const m = this.moments.find((x) => x.id === id); if (m && !m.shown) { m.shown = true; m.until = this.time + Math.max(m.ttl, minReal * speed); } return m; }
  // what the race engineer would answer (also the default when the countdown runs out)
  engineerChoice(m) {
    const cs = this.momentCars(m); const c = cs[0];
    const lap = Math.floor(this.progress * this.laps);
    const nxt = Math.max(0, ...this.weather.plan.slice(lap, lap + 4));
    switch (m.type) {
      case 'sc': return cs.some((x) => x.pitReq || (x.wear > 0.33 && this.laps - x.dist > 4)) ? 0 : 1;
      case 'rain': return Math.max(nxt, this.rain) > 0.34 ? 0 : 1;
      case 'dry': return nxt < 0.12 ? 0 : 1;
      case 'front': return 0;
      case 'restart': return 1;
      case 'red': return 0;
      case 'night': return 0;
      case 'fatigue': case 'drive': return 0;
      case 'garage': return c && this.laps - c.dist > 8 ? 0 : 1;
      case 'wing': return c && c.damage > 0.75 && this.laps - c.dist > 5 ? 0 : 1;
      case 'issue': return c ? this.aiIssueChoice(c, m.options[0].issue) : 0;
      case 'attack': { const a = c && this.cars.find((x) => x.pos === c.pos - 1); return c && a && c.ers > 30 && c.wear < 0.8 && c.wear < a.wear + 0.15 ? 0 : 1; }
      case 'defend': { const b = c && this.cars.find((x) => x.pos === c.pos + 1); return c && b && b.lapTarget > c.lapTarget - 0.5 * this.ls && c.wear < 0.85 ? 0 : 1; }
      case 'undercut': return c && c.wear > 0.5 ? 0 : 1;
      case 'mates': return m.options.length > 2 ? 2 : 1;
      case 'nurse': { const r = c && this.reliability(c); return r && r.risk > 0.16 ? 0 : 1; }
      case 'radio': {
        if (!c) return 1;
        if (m.sub === 'pit' || m.sub === 'ers') return 0;
        if (m.sub === 'push') return c.wear < 0.4 ? 0 : 1;
        if (m.sub === 'rain') return nxt > 0.42 ? 0 : 1;
        if (m.sub === 'pass') { const mt = this.cars.find((x) => x.key === m.mate); return mt && c.lapTarget < mt.lapTarget - 0.25 * this.ls ? 0 : 1; }
        return 1;
      }
    }
    return 0;
  }
  policyChoice(m) {
    if (this.decMode === 'engineer') return { i: m.def, by: 'engineer' };
    const cs = this.momentCars(m); const so = (c) => c.so || {};
    if (!cs.length) return null;
    if ((m.type === 'attack' || m.type === 'defend') && so(cs[0]).battle && so(cs[0]).battle !== 'ask') return { i: so(cs[0]).battle === 'attack' ? 0 : 1, by: 'policy' };
    if (m.type === 'sc' && cs.every((c) => so(c).sc === 'auto')) return { i: m.def, by: 'policy' };
    if (m.type === 'issue' && so(cs[0]).issue && so(cs[0]).issue !== 'ask') {
      const I = ISSUES[m.options[0].issue]?.options || [];
      let i = 0;
      if (so(cs[0]).issue === 'risk') { const k = I.findIndex((o) => !o.pit && !o.pace && (o.risk || o.fix)); i = k >= 0 ? k : Math.min(1, I.length - 1); }
      else { const k = I.findIndex((o) => !(o.risk > 0.02) && !o.fix); i = k >= 0 ? k : 0; }
      return { i, by: 'policy' };
    }
    if (m.type === 'radio' && so(cs[0]).radio === 'auto') return { i: m.def, by: 'policy' };
    if (this.minorAuto && m.prio === 1) return { i: m.def, by: 'engineer' };
    return null;
  }
  // a call that no longer makes sense is withdrawn (never applied late): returns the reason, or null if still valid
  momentInvalid(m) {
    const live = this.momentCars(m).filter((c) => c.status === 'running');
    if (!live.length) return 'auto non più in gara';
    const c = live[0];
    switch (m.type) {
      case 'sc': if (!this.sc) return 'la safety car è rientrata'; break;
      case 'restart': if (!this.sc) return 'la gara è già ripartita'; break;
      case 'red': if (!this.sc?.red) return 'la gara è già ripartita'; break;
      case 'rain': if (!live.some((x) => !COMPOUNDS[x.tyre].wet && !x.pitReq)) return 'gomme da bagnato già chiamate'; if (this.rain < 0.08) return 'ha già smesso di piovere'; break;
      case 'dry': if (!live.some((x) => COMPOUNDS[x.tyre].wet && !x.pitReq)) return 'slick già chiamate'; if (this.rain > 0.3) return 'è tornata la pioggia'; break;
      case 'front': if (this.rain > 0.2) return 'la pioggia è già arrivata'; if (!live.some((x) => !COMPOUNDS[x.tyre].wet)) return 'gomme da bagnato già montate'; break;
      case 'attack': if (c.inPit > 0 || c.pitReq) return 'auto ai box'; if (c.gapAhead > 1.8) return 'il rivale si è allontanato'; if (this.sc || this.vsc) return 'gara neutralizzata'; break;
      case 'defend': { if (c.inPit > 0 || c.pitReq) return 'auto ai box'; if (this.sc || this.vsc) return 'gara neutralizzata'; const b = this.cars.find((x) => x.pos === c.pos + 1 && x.status === 'running'); if (!b || b.gapAhead > 1.6) return 'il pericolo è passato'; break; }
      case 'undercut': if (c.inPit > 0 || c.pitReq) return 'sosta già chiamata'; if (this.time - m.t0 > c.lapTarget * 1.7) return 'la finestra è passata'; break;
      case 'fatigue': case 'drive': if (m.sc0 != null && c.driverIdx !== m.sc0) return 'pilota già cambiato'; break;
      case 'garage': if (c.damage < 0.5) return 'auto già riparata'; break;
      case 'wing': if (c.damage < 0.3) return 'ala già sostituita'; if (c.pitReq || c.inPit > 0) return 'sosta già chiamata'; break;
      case 'mates': { if (live.length < 2) return 'un’auto non è più in gara'; if (Math.abs(live[0].dist - live[1].dist) * this.track.lap > 2.5) return 'i due si sono allontanati'; if (live.some((x) => x.inPit > 0)) return 'auto ai box'; break; }
      case 'radio':
        if (c.inPit > 0) return 'auto ai box';
        if ((m.sub === 'pit' || m.sub === 'rain') && c.pitReq) return 'sosta già chiamata';
        if (m.sub === 'rain' && COMPOUNDS[c.tyre].wet) return 'gomme da bagnato già montate';
        if (m.sub === 'pass') { const mt = this.cars.find((x) => x.key === m.mate); if (!mt || mt.status !== 'running' || mt.pos !== c.pos - 1 || c.gapAhead > 2.5) return 'la situazione è cambiata'; }
        if (m.sub === 'push' && c.gapAhead > 4) return 'il rivale è lontano';
        if (this.laps - c.dist < 1) return 'gara quasi finita';
        break;
    }
    return null;
  }
  logDecision(m, opt, by, why = null) {
    const cs = this.momentCars(m); const c = cs[0];
    this.decisions.push({ id: m.id, t: this.time, lap: Math.min(this.laps, Math.max(1, Math.floor(c ? c.dist : this.progress * this.laps) + 1)), type: m.type, sub: m.sub || null, prio: m.prio, title: m.title, asked: m.text, choice: opt ? opt.label : null, def: m.options[m.def]?.label || null, by, why, keys: cs.map((x) => x.key), pos0: c ? c.pos : null, lap0: c ? c.lap : 0, wait: this.time - m.t0, out: null });
    if (this.decisions.length > 120) this.decisions.shift();
  }
  // a few laps later: what happened to the car after each call (for the post-race decision log)
  noteOutcomes(final = false) {
    for (const d of this.decisions) {
      if (d.out) continue;
      const c = this.cars.find((x) => x.key === d.keys[0]); if (!c) { d.out = { end: 'na' }; continue; }
      if (c.status === 'dnf') d.out = { end: 'dnf', reason: c.reason };
      else if (c.status === 'finished' || final) d.out = { pos: c.pos, end: 'flag' };
      else if (c.lap >= d.lap0 + 3) d.out = { pos: c.pos };
    }
  }
  expireMoments() {
    for (const m of this.moments.slice()) {
      if (!this.moments.includes(m)) continue;
      if (this.momentInvalid(m) || this.time > m.until) this.resolveMoment(m.id, m.def, 'engineer');
    }
  }
  mine() { return this.cars.filter((c) => c.isPlayer && c.status === 'running' && !c.auto); }
  resolveMoment(id, choice, by = 'player') {
    const m = this.moments.find((x) => x.id === id); if (!m) return { ok: false, gone: true };
    this.moments = this.moments.filter((x) => x !== m);
    const lk = m.key && m.key !== 'all' ? m.key : (m.keys?.[0] || null);
    const why = this.momentInvalid(m);
    if (why) {
      this.logDecision(m, null, 'expired', why);
      this.log(`📻 ${m.title}: chiamata ritirata (${why}).`, 'radio', lk, true);
      return { ok: false, expired: why };
    }
    const opt = m.options[choice] || m.options[m.def]; if (!opt) return { ok: false };
    this.logDecision(m, opt, by);
    if (by === 'player' && m.options.includes(opt)) this.notePref(m, m.options.indexOf(opt));
    if (by !== 'player') this.log(`📻 ${m.title}: ${by === 'policy' ? 'ordine permanente' : 'decide l’ingegnere'} → «${opt.label}».`, 'radio', lk, true);
    if (opt.act === 'radio') { for (const c of this.momentCars(m)) if (c.status === 'running') this.applyRadio(c, m, !!opt.yes); return { ok: true, opt }; }
    if (opt.act === 'orders') {
      const cs = (m.keys || []).map((k) => this.cars.find((x) => x.key === k)).filter(Boolean);
      if (cs[0]) {
        if (opt.v === 'free') { this.teamOrders[cs[0].teamId] = 'free'; for (const c of cs) { const d = this.driver(c); d.morale = clamp(d.morale + 2, 10, 100); c._mateRisk = this.time + cs[0].lapTarget * 3; } }
        else this.setOrders(cs[0].teamId, opt.v);
        this.log(`📻 Muretto: «${opt.radio}»`, 'radio', cs[0].key, true);
      }
      return { ok: true, opt };
    }
    for (const key of m.keys || [m.key]) {
      const c = this.cars.find((x) => x.key === key); if (!c || c.status !== 'running') continue;
      const d = this.driver(c);
      switch (opt.act) {
        case 'pit': if (this.endurance) this.callPit(c, { ...this.endPitReq(c), compound: opt.compound || this.redWet() || (COMPOUNDS[c.tyre].wet ? this.dryChoice(c, this.laps - c.dist) : c.wear > 0.4 ? this.dryChoice(c, this.laps - c.dist) : null) }); else this.callPit(c, { compound: opt.compound || this.redWet() || c.plan?.[c.planIdx + 1]?.c || this.dryChoice(c, this.laps - c.dist), fuel: true, crew: c.crew, repair: c.repair !== false }); break;
        case 'stay': c.pitReq = null; break;
        case 'attack': c.mode = 'push'; c.ersMode = c.ers > 15 ? 'deploy' : 'balanced'; c.attackUntil = this.time + c.lapTarget * 2; break;
        case 'hold': c.mode = 'save'; c.ersMode = 'harvest'; break;
        case 'defend': c.mode = 'push'; c.ersMode = c.ers > 15 ? 'deploy' : 'balanced'; c.defendUntil = this.time + c.lapTarget * 2; break;
        case 'yield': c.mode = 'save'; c.ersMode = 'harvest'; c.yieldUntil = this.time + c.lapTarget; break;
        case 'cover': this.callPit(c, { compound: this.redWet() || c.plan?.[c.planIdx + 1]?.c || this.dryChoice(c, this.laps - c.dist), fuel: true, crew: c.crew, repair: c.repair !== false }); break;
        case 'redtyre': c.redTyre = opt.v; break;
        case 'garage': this.callPit(c, { ...this.endPitReq(c), extra: 70, repair: true, garage: true }); break;
        case 'swapnow': c.forceSwap = true; c.stayIn = false; this.callPit(c, this.endPitReq(c)); break;
        case 'issue': this.applyIssue(c, opt.issue, opt.opt); break;
        case 'restart': c.restart = opt.v; break;
        case 'rainready': c.rainReady = true; break;
        case 'nightcare': c.nightCare = true; break;
        case 'nightswap': c.nightSwap = true; c.forceSwap = true; break;
        case 'nightpush': c.mode = 'push'; c.nightCare = false; break;
        case 'swapnext': c.forceSwap = true; c.stayIn = false; break;
        case 'nurse': c.eng = 'low'; c._engAuto = false; c._nursing = true; break;
        case 'stayin': c.stayIn = true; { const dd = this.driver(c); dd.morale = clamp(dd.morale + 2, 10, 100); } break;
      }
      c.lapTarget = this.computeLap(c);
      this.log(`📻 Muretto a ${d.name.split(' ')[0]}: «${opt.radio || opt.label}»`, 'radio', c.key, true);
    }
    return { ok: true, opt };
  }
  checkMoments() {
    const mine = this.mine(); if (!mine.length) return;
    this.matesMoment();
    const lapsLeft = (c) => this.laps - c.dist;
    // attack / defend battles
    for (const c of mine) {
      if (c.inPit > 0 || lapsLeft(c) < 1) continue;
      const cls = this.classification(); const i = cls.indexOf(c);
      const ahead = cls[i - 1], behind = cls[i + 1];
      if (ahead && ahead.status === 'running' && ahead.inPit <= 0 && !ahead.isPlayer && c.gapAhead < 0.9) {
        c._attackT = (c._attackT || 0) + 1;
        if (c._attackT > 3 && !(c.attackUntil > this.time)) {
          const pd = this.driver(ahead), md = this.driver(c);
          const wearDiff = Math.round((ahead.wear - c.wear) * 100);
          this.pushMoment({ type: 'attack', key: c.key, cd: 150, title: `Battaglia per la P${i}`, text: `${md.name} è a ${c.gapAhead.toFixed(1)}s da ${pd.name}. Gomme: ${wearDiff > 0 ? `le sue sono più usurate del ${wearDiff}%` : `le tue sono più usurate del ${-wearDiff}%`}. Batteria: ${Math.round(c.ers)}%.`,
            options: [
              { label: 'Attacca: Override + ritmo d’attacco', desc: 'Più probabilità di sorpasso, consuma gomme e batteria', act: 'attack', radio: 'Override, vai a prenderlo!' },
              { label: 'Aspetta: ricarica e gestisci', desc: 'Prepari un attacco più tardi o salvi le gomme', act: 'hold', radio: 'Ricarica la batteria, aspetta il momento giusto.' },
              { label: 'Undercut: box adesso', desc: 'Gomme nuove per scavalcarlo con la sosta', act: 'cover', radio: 'Box, box! Proviamo l’undercut.' },
            ] });
          c._attackT = 0;
        }
      } else c._attackT = 0;
      if (behind && behind.status === 'running' && behind.inPit <= 0 && !behind.isPlayer && behind.gapAhead < 0.6) {
        c._defT = (c._defT || 0) + 1;
        if (c._defT > 3 && !(c.defendUntil > this.time)) {
          this.pushMoment({ type: 'defend', key: c.key, cd: 150, title: `Sotto attacco per la P${i + 1}`, text: `${this.driver(behind).name} è a ${behind.gapAhead.toFixed(1)}s ed è ${behind.lapTarget < c.lapTarget ? `più veloce di ${(c.lapTarget - behind.lapTarget).toFixed(2)}s al giro` : 'più lento'}. Batteria: ${Math.round(c.ers)}%.`,
            options: [
              { label: 'Difendi: Override in uscita di curva', desc: 'Tieni la posizione, ma gomme e batteria soffrono', act: 'defend', radio: 'Difendi la posizione, usa l’Override!' },
              { label: 'Lascialo passare', desc: 'Salvi le gomme per il finale', act: 'yield', radio: 'Non opporti, pensiamo alla gara lunga.' },
            ] });
          c._defT = 0;
        }
      } else c._defT = 0;
    }
  }

  maybeRadio(c) {
    if (this.moments.some((r) => r.type === 'radio' && r.key === c.key) || this.sc || c.lap < 2 || this.laps - c.dist < 2) return;
    if (this._lastRadio && this.time - this._lastRadio < 90) return;
    const d = this.driver(c); const first = d.name.split(' ')[0];
    const mate = this.cars.find((x) => x.teamId === c.teamId && x !== c && x.status === 'running');
    const opts = [];
    if (c.wear > 0.78 && !c.pitReq) opts.push({ type: 'pit', w: 3, text: `${first}: «Le gomme sono finite, mi fermo questo giro?»` });
    if (mate && mate.pos === c.pos - 1 && c.gapAhead < 1.3 && c.lapTarget < mate.lapTarget - 0.12) opts.push({ type: 'pass', w: 3, text: `${first}: «Sono più veloce di ${this.driver(mate).name.split(' ')[0]}, fatemi passare!»`, mate: mate.key });
    if (c.wear < 0.5 && c.mode !== 'push' && c.gapAhead < 2.5) opts.push({ type: 'push', w: 1, text: `${first}: «Ho gomme buone, posso attaccare?»` });
    const nextRain = (this.weather.plan[Math.min(this.weather.plan.length - 1, c.lap + 2)] || 0);
    if (!COMPOUNDS[c.tyre].wet && nextRain > 0.3 && this.rain < 0.2) opts.push({ type: 'rain', w: 3, text: `${first}: «Vedo nuvole nere, inizia a piovigginare in curva 1. Che facciamo?»` });
    if (c.ers < 15) opts.push({ type: 'ers', w: 1, text: `${first}: «Batteria a terra, la ricarico?»` });
    if (!opts.length || !chance(0.45)) return;
    const o = opts[Math.floor(rnd() * opts.length)];
    this._lastRadio = this.time;
    this.log(`📻 ${o.text}`, 'radio', c.key, true);
    const L = { pit: ['Box, box!', 'Resta fuori'], pass: ['Ok, scambio di posizioni', 'Negativo, mantenete'], push: ['Vai, attacca!', 'Gestisci'], rain: ['Box per le gomme da bagnato', 'Resta fuori'], ers: ['Sì, ricarica', 'No, continua così'] }[o.type];
    const D = { pit: ['Sosta alla fine del giro, morale +', 'Il pilota non gradisce'], pass: ['Il più veloce davanti; il compagno perde morale', 'Posizioni congelate; chi chiede perde morale'], push: ['Ritmo d’attacco e Override', 'Resta sul ritmo attuale'], rain: ['Sosta subito', 'Si aspetta: rischio se la pioggia aumenta'], ers: ['Modalità ricarica', 'Batteria scarica in difesa'] }[o.type];
    this.pushMoment({ type: 'radio', sub: o.type, mate: o.mate || null, key: c.key, cd: 60, prio: o.type === 'pit' || o.type === 'rain' ? 2 : 1, title: `Radio · ${d.name}`, text: o.text.replace(/^[^:]+: /, ''),
      options: [{ label: L[0], desc: D[0], act: 'radio', yes: true }, { label: L[1], desc: D[1], act: 'radio', yes: false }] });
  }

  answerRadio(id, yes) { return this.resolveMoment(id, yes ? 0 : 1); }
  applyRadio(c, m, yes) {
    const r = { type: m.sub, mate: m.mate };
    const d = this.driver(c);
    const mood = (v) => { d.morale = clamp(d.morale + v, 10, 100); };
    if (r.type === 'pit') { if (yes) { this.callPit(c, this.endurance ? this.endPitReq(c) : { compound: this.redWet() || c.plan?.[c.planIdx + 1]?.c || this.dryChoice(c, this.laps - c.dist), fuel: true, crew: c.crew, repair: c.repair !== false }); mood(2); } else { mood(-2); this.log(`📻 Muretto: «Resta fuori, ${d.name.split(' ')[0]}, ancora qualche giro.»`, 'radio', c.key, true); } }
    if (r.type === 'pass') { if (yes) { this.setOrders(c.teamId, 'swap'); mood(3); const m = this.cars.find((x) => x.key === r.mate); if (m) { const dm = this.driver(m); dm.morale = clamp(dm.morale - 4, 10, 100); } } else { mood(-4); this.log('📻 Muretto: «Negativo, mantenete le posizioni.»', 'radio', c.key, true); this.setOrders(c.teamId, 'hold'); } }
    if (r.type === 'push') { if (yes) { c.mode = 'push'; c.ersMode = 'deploy'; mood(2); } else mood(-1); }
    if (r.type === 'rain') { if (yes) { this.callPit(c, { compound: this.C.compounds.includes('inter') ? 'inter' : 'wet', fuel: true, crew: c.crew, repair: c.repair !== false }); } else this.log(`📻 Muretto: «Resta fuori, è solo una pioggerella.»`, 'radio', c.key, true); }
    if (r.type === 'ers') { if (yes) c.ersMode = 'harvest'; }
    c.lapTarget = this.computeLap(c);
  }

  enterPit(c) {
    const req = c.pitReq || {};
    const mech = this.state.staff[c.team.staff.mechanic]?.rating || 65;
    const crew = c.team.facilities.pitcrew;
    let stat = this.endurance ? 26 + rand(0, 6) - mech / 30 - crew * 0.6 : 2.15 + rand(0, 0.5) + (100 - mech) / 95 - crew * 0.08;
    let slow = '';
    const fast = req.crew === 'fast';
    if (fast) stat -= this.endurance ? 2 : 0.35;
    if (chance(0.06 * (1.25 - mech / 100) * (1.2 - crew * 0.08) * (fast ? 2.2 : 1))) { const x = rand(2.5, 8); stat += x; slow = ` (pit stop lento +${x.toFixed(1)}s!)`; }
    if (this.endurance && req.fuelFrac != null && req.fuel !== false) stat -= 14 * (1 - req.fuelFrac);
    if (req.swap && this.endurance) stat += 4;
    if (c.isPlayer && hasPerk(this.state, 'fast_crew')) stat -= 0.3;
    if (!req.compound && this.endurance) stat -= 9;
    const loss = this.pitLoss * (this.sc ? 0.5 : this.vsc ? 0.65 : 1);
    // pit lane infringements
    const infr = this.endurance ? 0.2 : 1;
    if (chance(infr * 0.008 * (1.3 - mech / 100) * (1.2 - crew * 0.08) * (this.sc || this.vsc ? 2.4 : 1) * (fast ? 2.5 : 1))) this.penalize(c, 'unsafe', 5, 0, '5s per rilascio non sicuro dalla piazzola', 0.05 * (this.C.budgetScale || 1));
    else if (chance(infr * 0.0035)) this.penalize(c, 'speed', 5, 0, '5s per eccesso di velocità in pit lane', 0.02 * (this.C.budgetScale || 1));
    // rivals react: the car just ahead covers the undercut, a car on good tyres goes long (overcut)
    if (!this.sc && !this.vsc && !this.endurance) {
      for (const x of this.cars) {
        if (x === c || x.status !== 'running' || x.inPit > 0 || !x.auto || x.teamId === c.teamId || !x.plan) continue;
        const gap = (x.dist - c.dist) * this.track.lap;
        if (gap > 0 && gap < 2.8 && chance(x.smart * 0.75)) x._cover = true;
        else if (gap < 0 && gap > -2.5 && x.wear < 0.55 && x.plan[x.planIdx] && x.planIdx < x.plan.length - 1 && chance(0.35)) x.plan[x.planIdx].laps += 2;
      }
    }
    if (c.damage > 0 && req.repair !== false) { stat += c.damage * 12; c.damage = 0; }
    if (req.extra) stat += req.extra;
    if (c.issue && (c.issue.untilPit || req.extra)) c.issue = null;
    const fromTyre = c.tyre, fromAge = c.stintLap;
    // double stack: the second car of the team waits behind the first
    { const pb = (this._pitBox ||= {}); const prev = pb[c.teamId];
      if (!this.endurance && prev && prev.key !== c.key && this.time - prev.t < prev.dur) {
        const wait = prev.dur - (this.time - prev.t); stat += wait; slow += ` (doppia sosta: +${wait.toFixed(1)}s in coda)`;
        if (c.isPlayer || c.pos <= 6) this.log(`⏱ Doppia sosta ${c.team.short || c.team.name}: ${this.driver(c).name} aspetta ${wait.toFixed(1)}s dietro il compagno.`, 'pit', c.key, c.isPlayer);
      }
      pb[c.teamId] = { key: c.key, t: this.time, dur: stat + 1.2 }; }
    if (req.garage) this.log(`🔧 ${this.driver(c).name} entra in garage: riparazione completa.`, 'pit', c.key, c.isPlayer);
    c.inPit = loss + stat;
    c.pitStops++;
    c._pitPos0 = c.pos; c._pitLap = c.lap;
    if (c.ledger) { c.ledger.pit += loss + stat; c.ledger.stops++; }
    if (req.compound) { c.flat = 0; c.grain = 0; c.hot = 0; c._grainTold = false; }
    // a stop answers any pending 'box?' radio call from this driver
    if (c.isPlayer && !c.auto && req.compound) this.planAfterStop(c, req.compound);
    if (req.compound) { c.tyre = req.compound; this.fitTyre(c, req.compound); c.temp = (this.endurance ? 72 : 70) + (c.isPlayer && hasPerk(this.state, 'outlap') ? 18 : 0); c.compoundsUsed.add(req.compound); c.stintLap = 0; }
    if (this.endurance) { c.fuel = req.fuelFrac != null ? Math.max(c.fuel, c.tankMax * req.fuelFrac) : c.tankMax; c.fuelMax = c.fuel; c.stintCount++; }
    if (req.swap && c.driverIds.length > 1) {
      if (c.nightSwap) { let bi = -1, be = -1; c.driverIds.forEach((id, i) => { const e = this.state.drivers[id]?.attrs.exp || 0; if (i !== c.driverIdx && e > be) { be = e; bi = i; } }); c.driverIdx = bi >= 0 ? bi : (c.driverIdx + 1) % c.driverIds.length; c.nightSwap = false; }
      else {
        let nx = (c.driverIdx + 1) % c.driverIds.length;
        const max = this.maxDrive(c);
        if ((c.driveLaps[nx] || 0) >= max * 0.8) { let bi = nx, bv = 1e9; c.driverIds.forEach((_, i) => { if (i !== c.driverIdx && (c.driveLaps[i] || 0) < bv) { bv = c.driveLaps[i] || 0; bi = i; } }); nx = bi; }
        c.driverIdx = nx;
      }
      c.stintCount = 0; c.stayIn = false; c._fatigueAsked = false; c._aiSwap = false; c._driveAsked = false;
    }
    if (this.endurance && c.nightSwap && c.driverIds.length > 1 && !req.swap) c.forceSwap = true;
    const d = this.driver(c);
    const tyreTxt = req.compound ? `gomme ${COMPOUNDS[req.compound].name}` : 'solo carburante';
    if (c.pos <= 5 || c.isPlayer) this.comment(commentaryGeneric('pit', d, ` dalla P${c.pos}`), c.key);
    if (c.isPlayer) this.log(`📻 Ingegnere a ${d.name.split(' ')[0]}: «${pick(['Box, box! Box questo giro.', 'Rientra, gomme pronte.', 'Box box, confermato.', 'Pit stop ora, ci siamo.'])}»`, 'radio', c.key, true);
    this.log(`BOX: ${d.name} si ferma – ${tyreTxt}${req.swap ? ', cambio pilota' : ''}. Sosta ${stat.toFixed(1)}s${slow}`, 'pit', c.key, c.isPlayer);
    c.pitReq = null;
    c.lastStop = stat;
    this.stopsLog.push({ key: c.key, lap: c.lap, from: fromTyre, to: req.compound || null, stat, laps: fromAge, sc: !!(this.sc || this.vsc) });
    // weather calls: who blinks first between slicks and rain tyres makes the TV graphics
    if (req.compound && !!COMPOUNDS[req.compound].wet !== !!COMPOUNDS[fromTyre].wet) {
      const toWet = !!COMPOUNDS[req.compound].wet;
      const k = `${toWet ? 'w' : 'd'}${this._wxPhase || 0}`;
      this._wxFirst ||= {};
      const first = !this._wxFirst[k]; this._wxFirst[k] = true;
      if (first || c.pos <= 3 || c.isPlayer) this.pushTV({ kind: 'wxcall', key: c.key, from: fromTyre, to: req.compound, pos: c.pos, first, toWet });
      if (first && !c.isPlayer) this.comment(toWet ? `${this.driver(c).name} è il primo a rientrare per le ${COMPOUNDS[req.compound].name}: il muretto ha visto qualcosa sul radar?` : `${this.driver(c).name} rompe gli indugi: primo a montare le slick! Se la pista regge, è un colpo da maestro.`, c.key, true);
    }
    if (c.pos <= 8 || c.isPlayer) this.pushTV({ kind: 'pit', key: c.key, stat, from: fromTyre, to: req.compound || null, pos: c.pos, slow: !!slow });
    this.onPit?.(c, stat);
    if (!c.isPlayer && !this.sc && !this.vsc) {
      for (const m of this.mine()) {
        const gap = Math.abs(c.dist - m.dist) * this.track.lap;
        if (gap < 2.5 && this.laps - m.dist > 5 && m.wear > 0.3 && !m.pitReq) {
          const ahead = c.dist > m.dist;
          this.pushMoment({ type: 'undercut', key: m.key, cd: 90, title: ahead ? '⚠ Il rivale davanti si ferma' : '⚠ Tentativo di undercut', text: `${this.driver(c).name} (${ahead ? 'davanti' : 'dietro'} di ${gap.toFixed(1)}s) è appena rientrato ai box per gomme ${COMPOUNDS[c.tyre].name}. ${this.driver(m).name} ha gomme al ${Math.round(m.wear * 100)}% (${m.stintLap} giri).`,
            options: [
              { label: 'Copri: box al prossimo giro', desc: 'Neutralizzi l’undercut', act: 'cover', radio: 'Box, box! Copriamo la sosta.' },
              { label: 'Overcut: resta fuori e spingi', desc: 'Giri veloci in aria pulita, ti fermi dopo', act: 'attack', radio: 'Resta fuori e dacci dentro, aria pulita!' },
            ] });
        }
      }
    }
  }

  retire(c, reason, crash) {
    if (!this.incidents?.some((i) => i.key === c.key && this.time - i.t0 < 4 && (i.kind === 'crash' || i.kind === 'park'))) this.noteIncident(c, crash ? 'crash' : 'park');
    c.status = 'dnf'; c.reason = reason; c._inc = null;
    if (crash && compEnabled(this.state) && !this.compFails[c.key] && chance(0.3)) this.compFails[c.key] = 'gb';
    const d = this.driver(c);
    this.log(`${crash ? '💥' : '🔧'} RITIRO: ${d.name} (${c.team.name}) – ${reason}`, crash ? 'crash' : 'fail', c.key, true);
    if (c.pos <= 10 || c.isPlayer) this.comment(commentaryGeneric('retire', d, crash ? ' dopo il contatto' : ''), c.key, true);
    if (c.pos <= 12 || c.isPlayer) this.pushTV({ kind: 'retire', key: c.key, title: crash ? 'Incidente' : 'Ritiro', text: `${d.name} · ${reason}` });
    if (!this.sc && !this.vsc && c.dist < this.laps - 1.5) {
      if (crash && !this.redDone && !this.endurance && this.laps - c.dist > 5 && c.lap >= 1 && chance(0.16)) this.redFlag('pista ostruita dopo l’incidente');
      else if (crash && chance(0.6)) this.deploySC();
      else if (chance(crash ? 0.5 : 0.35)) this.deployVSC();
      // nothing neutralised: local yellow flags while the marshals clear the car and the debris
      else if (crash) { this.log(`🟨 Bandiera gialla: detriti in pista dopo l’incidente di ${d.name}, commissari al lavoro.`, 'sc', c.key, false); this.pushTV({ kind: 'yellow', key: c.key, title: 'Bandiera gialla', text: 'Detriti in pista: vietato sorpassare nel settore' }); }
    }
    const big = crash ? 8 : c.isPlayer || c.pos <= 6 ? 3.5 : 0;
    if (big) this.hlMark({ type: crash ? 'crash' : 'issue', keys: [c.key], title: crash ? `${d.name} a muro` : `Ritiro per ${d.name}`, text: `${reason}${c.pos ? ` · era P${c.pos}` : ''}`, score: this.hlScore(big, c), pre: 7, post: crash ? 7 : 5 });
  }
  // ---------- STEWARDS ----------
  penalize(c, type, secs, pts, text, fine = 0) {
    const d = this.driver(c);
    c.penalty += secs; if (c.ledger) c.ledger.pen += secs;
    if (c.status === 'finished') c.finishTime += secs;
    this.penalties.push({ key: c.key, teamId: c.teamId, driverId: d.id, type, secs, pts, text, fine: c.isPlayer ? fine : 0, lap: c.lap });
    this.log(`⚖ Commissari: ${d.name} – ${text}${pts ? ` (+${pts} pt superlicenza)` : ''}`, 'warn', c.key, true);
    if (c.isPlayer && c.status === 'running' && this.laps - c.dist > 1) this.log(`📻 Ingegnere a ${d.name.split(' ')[0]}: «${pick(['Abbiamo una penalità di ' + secs + ' secondi, spingi per recuperarli.', 'Penalità di ' + secs + 's. Dobbiamo costruire un margine.', 'I commissari ci hanno dato ' + secs + ' secondi. Testa bassa e spingi.'])}»`, 'radio', c.key, true);
  }
  stewardsLap(c, d) {
    if (this.sc || this.vsc || c.status !== 'running') return;
    if (c.lap === 1 && chance(0.003 * (1.4 - d.attrs.cons / 100))) this.penalize(c, 'jump', 5, 0, '5s per partenza anticipata');
    const street = this.track.street || 0;
    const busy = c.attackUntil > this.time || c.defendUntil > this.time ? 1.4 : 1;
    let lam = 0.032 * this.scale * { push: 1.8, normal: 1, save: 0.45 }[c.mode] * (1.35 - d.attrs.cons / 100) * (1 - street * 0.65) * busy * (this.rain > 0.3 ? 0.6 : 1) * (this.endurance ? 0.18 : 1);
    let n = 0; while (lam > 0) { if (chance(Math.min(1, lam))) n++; lam -= 1; }
    for (let i = 0; i < n; i++) {
      c.tl++;
      if (c.tl === 3) { this.log(`🏁 Bandiera bianconera a ${d.name}: tre infrazioni dei limiti della pista.`, 'warn', c.key, c.isPlayer); if (c.isPlayer) this.log(`📻 Ingegnere a ${d.name.split(' ')[0]}: «Attento ai limiti della pista, alla prossima è penalità!»`, 'radio', c.key, true); }
      else if (c.tl === 4 || (c.tl > 4 && (c.tl - 4) % 2 === 0)) this.penalize(c, 'tl', 5, 0, `5s per track limits (${c.tl} infrazioni)`);
    }
  }
  investigate(att, vic, severe) {
    const da = this.driver(att), dv = this.driver(vic);
    if (!da || !dv) return;
    this.log(`🔎 I commissari indagano sul contatto tra ${da.name} e ${dv.name}.`, 'warn', att.key, att.isPlayer || vic.isPlayer);
    this.investigations.push({ at: this.time + rand(25, 70), att: att.key, vic: vic.key, severe, da: da.id, dv: dv.id });
  }
  resolveInvestigations() {
    const due = this.investigations.filter((x) => x.at <= this.time);
    if (!due.length) return;
    this.investigations = this.investigations.filter((x) => x.at > this.time);
    for (const inv of due) {
      const att = this.cars.find((x) => x.key === inv.att), vic = this.cars.find((x) => x.key === inv.vic);
      if (!att || !vic) continue;
      const da = this.state.drivers[inv.da], dv = this.state.drivers[inv.dv];
      const pAtt = clamp(0.5 + (75 - da.attrs.race) / 120 + (inv.severe ? 0.08 : 0), 0.3, 0.75);
      const r = rnd();
      let guilty = null, type = 'col';
      if (r < pAtt) guilty = att; else if (r < pAtt + 0.1) { guilty = vic; type = 'defend'; }
      if (!guilty) { this.log(`⚖ Commissari: contatto ${da.name}–${dv.name} classificato come incidente di gara. Nessuna azione.`, 'info', att.key, att.isPlayer || vic.isPlayer); continue; }
      const secs = type === 'col' && inv.severe ? 10 : 5;
      const pts = type === 'col' ? (inv.severe ? 2 : 1) + (chance(0.2) ? 1 : 0) : 1;
      const text = type === 'col' ? `${secs}s per aver causato una collisione con ${this.driver(vic).name}` : `${secs}s per cambio di traiettoria in frenata su ${this.driver(att).name}`;
      if (guilty.status === 'dnf') {
        const gd = this.driver(guilty);
        this.penalties.push({ key: guilty.key, teamId: guilty.teamId, driverId: gd.id, type, secs: 0, pts, grid: 3, text: `3 posizioni di penalità in griglia al prossimo evento (${type === 'col' ? 'collisione causata' : 'manovra in frenata'})`, lap: guilty.lap });
        this.log(`⚖ Commissari: ${gd.name} retrocesso di 3 posizioni nella prossima griglia (+${pts} pt superlicenza).`, 'warn', guilty.key, true);
      } else this.penalize(guilty, type, secs, pts, text);
    }
  }

  deploySC() {
    if (this.leaderFinished) return; // after the chequered flag nobody neutralises the race
    this.sc = { laps: randInt(2, 4), startLap: Math.floor(this.progress * this.laps) };
    this.scCount++;
    this.log('🚨 SAFETY CAR in pista!', 'sc', null, true);
    this.pushTV({ kind: 'sc', title: 'Safety car', text: 'Gruppo neutralizzato, pit stop a metà prezzo' });
    for (const c of this.cars) c.lapTarget = this.computeLap(c);
    const mine = this.mine().filter((c) => this.laps - c.dist > 3);
    if (mine.length) this.pushMoment({ type: 'sc', keys: mine.map((c) => c.key), key: 'all', cd: 30, title: '🚨 Safety Car!', text: `Pit stop a metà prezzo (${(this.pitLoss * 0.5).toFixed(0)}s invece di ${this.pitLoss}s). ${mine.map((c) => `${this.driver(c).name}: P${c.pos}, gomme al ${Math.round(c.wear * 100)}%${c.pitReq ? ' (box già chiamato)' : ''}`).join(' · ')}. Chi resta fuori guadagna posizioni, ma con gomme vecchie alla ripartenza.`,
      options: [
        { label: 'Box per tutti', desc: 'Gomme nuove per l’attacco finale', act: 'pit', radio: 'Box, box! Approfittiamo della safety car.' },
        { label: 'Restiamo fuori', desc: `Guadagni posizione in pista, rischi in ripartenza${mine.some((c) => c.pitReq) ? ' · annulla il box già chiamato' : ''}`, act: 'stay', radio: 'Resta fuori, teniamo la posizione.' },
      ] });
  }
  // Scripted race events (tests, challenges, scenario modes). Additive API, safe to call at any time:
  //   'sc' | 'vsc' | 'red' → neutralisation now · 'rain' {level=0.7, laps=4} → rain from the next lap
  //   'dry' → the plan dries from the next lap · 'issue' {key, issue} → a mechanical issue on that car
  //   'puncture' {key} → puncture on that car (pit request + damage). Returns true when something happened.
  forceEvent(type, o = {}) {
    const lap = Math.max(0, Math.floor(this.progress * this.laps));
    const plan = this.weather.plan;
    switch (type) {
      case 'sc': if (this.sc || this.leaderFinished) return false; this.deploySC(); return true;
      case 'vsc': if (this.sc || this.vsc || this.leaderFinished) return false; this.deployVSC(); return true;
      case 'red': if (this.sc?.red) return false; this.redFlag(o.why || 'incidente'); return true;
      case 'rain': { const lv = o.level ?? 0.7; for (let l = lap + 1; l < Math.min(plan.length, lap + 1 + (o.laps ?? 4)); l++) plan[l] = lv; this.weather.isRain = true; return true; }
      case 'dry': { for (let l = lap + 1; l < plan.length; l++) plan[l] = 0; return true; }
      case 'issue': {
        const c = this.cars.find((x) => x.key === o.key && x.status === 'running'); if (!c || c.issue) return false;
        const type2 = ISSUES[o.issue] ? o.issue : 'brakes'; const I = ISSUES[type2]; const d = this.driver(c);
        c._issueDone = true;
        if (c.isPlayer && !c.auto && this.momentsOn) { this.pushMoment({ type: 'issue', key: c.key, cd: 1, title: `${I.title} · ${d.name}`, text: I.text, options: I.options.map((x, i) => ({ label: x.label, desc: x.desc, act: 'issue', issue: type2, opt: i, radio: x.radio })) }); return true; }
        this.applyIssue(c, type2, this.aiIssueChoice(c, type2)); return true;
      }
      case 'puncture': {
        const c = this.cars.find((x) => x.key === o.key && x.status === 'running'); if (!c) return false;
        c.damage += 0.6; c._flat = true; c.pitReq = c.pitReq || { compound: this.dryChoice(c, this.laps - c.dist), fuel: true }; { const pl = 0.15 * this.track.lap; this.noteIncident(c, 'limp', { loss: pl, pf: this.lose(c, pl, 0.55, 0.6) }); }
        this.log(`💥 Foratura per ${this.driver(c).name}!`, 'warn', c.key, true); return true;
      }
    }
    return false;
  }
  deployVSC() {
    if (this.leaderFinished) return;
    this.vsc = { until: this.time + rand(50, 110) };
    this.log(this.endurance ? '🟡 FULL COURSE YELLOW: 80 km/h su tutto il tracciato, pit lane aperta' : '🟡 VIRTUAL SAFETY CAR', 'sc', null, true);
    this.pushTV({ kind: 'vsc', title: this.endurance ? 'Full course yellow' : 'Virtual safety car', text: 'Velocità limitata in tutto il circuito' });
    for (const c of this.cars) c.lapTarget = this.computeLap(c);
  }

  // ---------- BROADCAST FEED: graphics the race view turns into TV lower-thirds ----------
  pushTV(g) { this.tv.push({ id: ++this.tvId, t: this.time, lap: Math.max(1, Math.floor(this.progress * this.laps) + 1), ...g }); if (this.tv.length > 240) this.tv.shift(); if (this.hl) this.hlTV(g); }
  // broadcast graphics that are also key moments for the highlights
  hlTV(g) {
    const car = (k) => k && this.cars.find((x) => x.key === k);
    const nm = (k) => { const c = car(k); return c ? this.driver(c).name : ''; };
    switch (g.kind) {
      case 'pass': { const a = car(g.key), b = car(g.other); const s = (g.pos === 1 ? 6.5 : g.pos <= 3 ? 4.5 : 2.6) + (g.err ? 0.6 : 0) + ((a?.isPlayer || b?.isPlayer) ? 2 : 0); this.hlMark({ type: 'pass', keys: [g.key, g.other], title: `${nm(g.key)} su ${nm(g.other)}`, text: `Sorpasso per la P${g.pos}${g.drs ? ' con il DRS' : g.err ? ' dopo un errore' : ''}`, score: s, pre: 7, post: 4 }); break; }
      case 'lead': this.hlMark({ type: 'lead', keys: [g.key], title: `${nm(g.key)} in testa`, text: 'Cambio al vertice', score: 3.2, pre: 7, post: 4 }); break;
      case 'pit': { const c = car(g.key); if (g.slow || c?.isPlayer || g.pos <= 3) this.hlMark({ type: 'pit', keys: [g.key], title: `${g.slow ? 'Sosta lenta' : 'Pit stop'} · ${nm(g.key)}`, text: `${g.stat.toFixed(1)}s da fermo${g.slow ? ': problemi al cambio gomme' : ''}`, score: (g.slow ? 3.4 : 1.6) + (c?.isPlayer ? 1.2 : 0), pre: 3, post: 9 }); break; }
      case 'fastest': if (this.hl) this.hl.done = this.hl.done.filter((x) => x.type !== 'fastest'); this.hlMark({ type: 'fastest', keys: [g.key], title: `Giro più veloce · ${nm(g.key)}`, text: `${fmtLapShort(g.time)}`, score: 2.4, pre: 6, post: 3 }); break;
      case 'sc': { const red = /rossa/i.test(g.title || ''); this.hlMark({ type: red ? 'red' : 'sc', keys: [], title: g.title, text: g.text, score: red ? 6 : 3, pre: 3, post: 6, quiet: !red }); break; }
      case 'vsc': this.hlMark({ type: 'sc', keys: [], title: g.title, text: g.text, score: 2.5, quiet: true }); break;
      case 'wxcall': if (g.first) this.hlMark({ type: 'pit', keys: [g.key], title: `${nm(g.key)} ${g.toWet ? 'primo sul bagnato' : 'primo sulle slick'}`, text: 'La scommessa meteo', score: 3, pre: 3, post: 8 }); break;
    }
  }

  // ---------- MECHANICAL ISSUES the player can manage ----------
  maybeIssue(c) {
    if (c._issueDone || c.issue || this.sc || this.vsc || c.lap < 3 || this.laps - c.dist < 3 || c.inPit > 0) return;
    const rel = c.team.car.parts.reliability ?? 75;
    // rival cars suffer them too (less often, so the field is not a scrapyard)
    const p = (0.6 / this.laps) * clamp(1.75 - rel / 100, 0.6, 1.4) * (this.endurance ? 0.8 : 1) * this.realism.failures * (c.isPlayer ? 1 : 0.3);
    if (!chance(p)) return;
    c._issueDone = true;
    const d = this.driver(c); const first = d.name.split(' ')[0];
    const types = ['brakes', 'gearbox', 'overheat', 'debris', 'slow'];
    if (this.endurance) types.push('hybrid');
    const type = pick(types);
    const I = ISSUES[type];
    const opts = I.options.map((o, i) => ({ label: o.label, desc: o.desc, act: 'issue', issue: type, opt: i, radio: o.radio }));
    if (c.isPlayer) this.log(`📻 ${first}: «${I.radio}»`, 'radio', c.key, true);
    if (c.isPlayer && !c.auto && this.momentsOn) {
      this.pushTV({ kind: 'issue', key: c.key, title: I.title, text: d.name });
      this.pushMoment({ type: 'issue', key: c.key, cd: 1, title: `${I.title} · ${d.name}`, text: I.text, options: opts });
      return;
    }
    // the rival pit wall (or our engineer on auto) decides on its own
    const i = this.aiIssueChoice(c, type);
    const o = I.options[i];
    const visible = c.isPlayer || c.pos <= 10 || this.mine().some((m) => Math.abs(m.pos - c.pos) <= 2);
    if (visible) {
      this.pushTV({ kind: 'issue', key: c.key, title: I.title, text: d.name, choice: o.tv || o.label, pos: c.pos });
      this.log(`🔧 ${d.name} (${c.team.short || c.team.name}): ${I.title.toLowerCase()}. Scelta del muretto: ${(o.tv || o.label).toLowerCase()}.`, 'warn', c.key, c.isPlayer);
      if (!c.isPlayer && c.pos <= 8) this.rivalRadio(`📻 ${d.name}: «${I.radio}»`, c.key);
    }
    this.applyIssue(c, type, i);
  }
  // how a pit wall reacts to an issue: cautious teams manage it, desperate or aggressive ones gamble
  aiIssueChoice(c, type) {
    const left = this.laps - c.dist;
    const d = this.driver(c);
    const brave = (d.attrs.race - 70) / 100 + (1 - c.smart) * 0.4 + (c.pos <= 3 ? 0.1 : 0);
    const nextStop = c.plan && c.plan[c.planIdx + 1] ? c.plan[c.planIdx].laps - c.stintLap : 99;
    switch (type) {
      case 'brakes': return chance(clamp(0.25 + brave, 0.05, 0.6)) ? 1 : 0;
      case 'gearbox': return left < 5 || chance(clamp(0.1 + brave * 0.5, 0, 0.35)) ? 1 : 0;
      case 'overheat': return c.gapAhead < 1.2 && chance(clamp(0.35 + brave, 0.1, 0.7)) ? 1 : 0;
      case 'debris': return nextStop <= 6 || left < 6 ? 1 : 0;
      case 'slow': return left < 3.5 || (nextStop <= 2 && chance(0.5)) ? 1 : 0;
      case 'hybrid': return chance(0.75) ? 0 : nextStop <= 4 ? 2 : 1;
    }
    return 0;
  }
  applyIssue(c, type, i) {
    const o = ISSUES[type].options[i]; if (!o) return;
    c.issue = { type, name: ISSUES[type].title, pace: o.pace || 0, risk: o.risk || 0, laps: o.laps ?? 99, fail: o.fail, untilPit: !!o.untilPit, mode: i };
    if (o.pit) c.pitReq = { compound: COMPOUNDS[c.tyre].wet ? c.tyre : (c.plan?.[c.planIdx + 1]?.c || this.dryChoice(c, this.laps - c.dist)), fuel: true, crew: c.crew, repair: true, extra: o.pit, ...(this.endurance ? { fuelFrac: 1, swap: false } : {}) };
    // a rival brought into the pits early by the problem: the planned stop is simply brought forward
    if (o.pit && c.auto && c.plan?.[c.planIdx + 1] && c.stintLap >= c.plan[c.planIdx].laps * 0.5) c.planIdx++;
    if (o.mode) c.mode = o.mode;
    if (o.fix) {
      if (chance(o.fix)) { c.issue = null; this.log(`🔧 ${this.driver(c).name}: reset riuscito, il problema è risolto!`, 'radio', c.key, true); }
      else { this.lose(c, o.failLoss || 8, 0.5); c.issue = { type, name: ISSUES[type].title, pace: 0.35, risk: 0, laps: 99, untilPit: true }; this.log(`🔧 ${this.driver(c).name}: il reset non funziona, perso tempo. Servirà il box.`, 'warn', c.key, true); }
    }
    c.lapTarget = this.computeLap(c);
  }
  issueLap(c) {
    const is = c.issue; if (!is) return;
    is.laps--;
    if (is.risk && chance(is.risk)) {
      const d = this.driver(c);
      if (is.fail === 'retire' || (is.fail === 'mixed' && chance(0.35))) { c.issue = null; this.retire(c, is.name, false); return; }
      if (is.fail === 'tyre') { const lt = rand(12, 20); this.noteIncident(c, 'limp', { loss: lt, pf: this.lose(c, lt, 0.6, 0.6) }); c.damage += 0.3; c.issue = null; c._flat = true; c.pitReq = c.pitReq || { compound: this.dryChoice(c, this.laps - c.dist), fuel: true }; this.log(`💥 La gomma di ${d.name} cede del tutto! Rientro lentissimo ai box.`, 'warn', c.key, true); this.pushTV({ kind: 'retire', key: c.key, title: 'Foratura', text: d.name }); return; }
      const loss = rand(3, 7); this.noteIncident(c, is.type === 'brakes' ? 'off' : 'limp', { loss, pf: is.type === 'brakes' ? this.lose(c, loss, 0.85, 0.7, 0.3) : this.lose(c, loss, 0.45, 0.6) }); c.ledger.err += loss; c.damage += rand(0.2, 0.45); is.risk *= 0.5; if (is.type === 'brakes') this.flatSpot(c);
      this.log(`⚠ ${d.name}: ${is.type === 'brakes' ? 'bloccaggio in staccata e lungo nella via di fuga' : 'perdita di potenza'}! Perde ${loss.toFixed(0)}s.`, 'warn', c.key, true);
    }
    if (c.issue && c.issue.laps <= 0 && !c.issue.untilPit) { this.log(`📻 Ingegnere a ${this.driver(c).name.split(' ')[0]}: «${c.issue.name}: valori tornati nella norma.»`, 'radio', c.key, true); c.issue = null; if (c.mode === 'save' && !c.auto) c.mode = 'normal'; }
  }

  // ---------- SAFETY CAR RESTART: positions shuffle when the pack is released ----------
  restartScramble(start = false) {
    const order = this.cars.filter((c) => c.status === 'running' && c.inPit <= 0).sort((a, b) => b.dist - a.dist);
    const moved = new Set(); const gains = [];
    if (start) for (const c of order) {
      const d = this.driver(c);
      let q = gauss(0, 0.55) * (1.5 - d.attrs.cons / 100) + (d.attrs.race - 78) / 45;
      const L = c.isPlayer && !c.auto ? (c.launch || 'normal') : (c._aiLaunch ||= chance(0.22) ? 'aggr' : chance(0.2) ? 'safe' : 'normal');
      if (L === 'aggr') {
        q += 0.5;
        if (chance(0.14 * (1.45 - d.attrs.cons / 100) * (this.rain > 0.2 ? 1.6 : 1))) { q -= 2.4; if (c.isPlayer || c.grid <= 6) this.log(`⚠ Pattinamento al via per ${d.name}: troppa coppia sulla frizione!`, 'warn', c.key, c.isPlayer); }
        else if (chance(0.02)) this.penalize(c, 'jump', 5, 0, '5s per partenza anticipata');
      } else if (L === 'safe') q = q * 0.45 - 0.3;
      c.launchQ = q;
      if (c.isPlayer && q > 1.0) this.log(`🚦 Scatto perfetto di ${d.name}!`, 'info', c.key, true);
    }
    for (let i = 1; i < order.length; i++) {
      const a = order[i - 1], b = order[i];
      if (moved.has(a) || moved.has(b) || (a.dist - b.dist) * this.track.lap > 1.6) continue;
      const da = this.driver(a), db = this.driver(b);
      let p = (start ? ((b.launchQ || 0) - (a.launchQ || 0)) * 0.085 : 0) + 0.09 + (db.attrs.race - da.attrs.race) / 220 + (a.wear - b.wear) * 0.35 + (b.restart === 'attack' ? 0.2 : 0) - (a.restart === 'defend' ? 0.13 : 0) + (b.restart === 'defend' ? -0.05 : 0) + (!b.isPlayer ? (this.realism.aiAggr - 1) * 0.1 : 0);
      if (this.teamOrders[a.teamId] === 'hold' && a.teamId === b.teamId) p = 0;
      if (!chance(clamp(p, 0.01, 0.6))) continue;
      // the passing car keeps its own pace: the passed car drops back instead (no teleport forward)
      a.yieldTo = b.key; a.yieldUntil = this.time + 9; this.lose(a, Math.max(0.15, (a.dist - b.dist + OVL * 1.4) * this.track.lap + 0.08), 0.24, 1.1); moved.add(a); moved.add(b);
      [order[i - 1], order[i]] = [b, a];
      gains.push([b, a, i]); if (!start) { b.pstat.sc++; a.pstat.sc--; }
      if (b.restart === 'attack' && chance(0.06)) { this.noteIncident(a, 'contact', { loss: 0.5 }); a.damage += rand(0.2, 0.6); this.log(`⚠ Contatto alla ripartenza tra ${db.name} e ${da.name}!`, 'warn', b.key, a.isPlayer || b.isPlayer); this.investigate(b, a, false); }
    }
    for (const [b, a, i] of gains) if (i <= 8 || a.isPlayer || b.isPlayer) { this.log(`⇄ ${start ? 'Partenza' : 'Ripartenza'}: ${this.driver(b).name} ${start ? 'scatta meglio di' : 'infila'} ${this.driver(a).name} per la P${i}!`, 'overtake', b.key, a.isPlayer || b.isPlayer); this.onOvertake?.(b, a); }
    if (start) this.firstLapChaos(order);
    if (start) this.hlMark({ type: this.redDone ? 'restart' : 'start', keys: [order[0]?.key, ...this.cars.filter((c) => c.isPlayer).map((c) => c.key)], title: this.redDone ? 'Ripartenza da fermo' : 'Semafori spenti!', text: gains.length ? gains.length === 1 ? 'Una posizione cambiata al via' : `${gains.length} posizioni cambiate al via` : 'Partenza pulita', score: this.redDone ? 6 : 7, pre: 3, post: 13 });
    else if (gains.length) this.hlMark({ type: 'restart', keys: [gains[0][0].key], title: 'Ripartenza', text: `${gains.length} ${gains.length === 1 ? 'sorpasso' : 'sorpassi'} al via lanciato`, score: 3.5 + Math.min(2, gains.length * 0.5), pre: 3, post: 8 });
    // the banner first tells what happened to the player's cars; the count of the whole field read as "you gained 6 places"
    const mine = gains.flatMap(([b, a]) => [[b, 'guadagna'], [a, 'perde']]).filter(([c]) => c.isPlayer).map(([c, v]) => `${this.driver(c).name.split(' ').pop()} ${v} una posizione`);
    if (gains.length) this.pushTV({ kind: 'restart', title: start ? 'Partenza' : 'Ripartenza', text: mine.length ? mine.join(' · ') : `${gains.length} ${gains.length === 1 ? 'sorpasso' : 'sorpassi'} ${start ? 'allo spegnimento dei semafori' : 'al via lanciato'}` });
    for (const c of this.cars) { c.restart = null; c.lapTarget = this.computeLap(c); }
  }
  // turn 1 on the opening lap: the bunched-up midfield, aggressive launches and rain make contact likely
  firstLapChaos(order) {
    if (this._chaosDone) return; this._chaosDone = true;
    const n = order.length; if (n < 6) return;
    const aggr = order.filter((c) => (c.isPlayer && !c.auto ? c.launch : c._aiLaunch) === 'aggr').length;
    const p = clamp(0.22 + n * 0.006 + this.rain * 0.3 + aggr * 0.02, 0.15, 0.6) * this.realism.damage;
    if (!chance(p)) return;
    // the midfield is where it happens: P4 to P16
    const i = randInt(Math.min(3, n - 2), Math.min(n - 2, 15));
    const a = order[i], b = order[i + 1]; if (!a || !b) return;
    // it happens at the first braking zone: a third car can be collected (pile-up)
    const c3 = n >= 10 && chance(0.3) ? order[i + 2] : null;
    const k1 = (this._corners || []).find((k) => k.f > 0.02) || { f: 0.1, dir: 1 };
    a._inc = { kind: 't1', at: k1.f, side: -k1.dir, b: b.key, c3: c3?.key || null, r: rnd() };
  }
  t1Incident(a, x) {
    const b = this.cars.find((y) => y.key === x.b && y.status === 'running'); if (!b) return;
    const c3 = x.c3 && this.cars.find((y) => y.key === x.c3 && y.status === 'running');
    const i = Math.max(1, a.pos - 1);
    const da = this.driver(a), db = this.driver(b);
    const r = x.r;
    const mine = a.isPlayer || b.isPlayer || !!c3?.isPlayer;
    if (c3) {
      // pile-up: a is tagged into a spin, the car behind has nowhere to go
      const d3 = this.driver(c3); const loss = rand(5, 10);
      this.noteIncident(a, 'spin', { side: x.side, loss, others: [b.key, c3.key], pf: this.lose(a, loss, 0.98, 0.45, 0.2) }); a.ledger.err += loss;
      this.noteIncident(b, 'contact', { side: -x.side, loss: 0.8, pf: this.lose(b, 0.8, 0.35, 1.2) }); this.addDamage(b, rand(0.2, 0.6), 0.1);
      if (chance(0.35)) { this.noteIncident(c3, 'crash', { side: x.side }); this.retire(c3, 'Carambola al primo giro', true); }
      else { const l3 = rand(1, 3); this.noteIncident(c3, 'contact', { side: x.side, loss: l3, pf: this.lose(c3, l3, 0.5, 1.0) }); this.addDamage(c3, rand(0.5, 1.2), 0.2); this.noseCheck(c3); }
      this.log(`💥 Carambola in curva 1! ${db.name} tocca ${da.name}, che si gira: ${d3.name} non può evitarlo${c3.status === 'dnf' ? ' ed è fuori' : ''}.`, 'crash', a.key, mine);
      this.pushTV({ kind: 'issue', key: a.key, title: 'Carambola in curva 1', text: da.name, pos: i + 1 });
      this.comment(`Carambola in curva 1! ${da.name}, ${db.name} e ${d3.name} coinvolti: che caos alla prima staccata!`, a.key, true);
      this.hlMark({ type: 'multi', keys: [a.key, b.key, c3.key], title: 'Carambola in curva 1', text: `${da.name}, ${db.name} e ${d3.name} coinvolti`, score: this.hlScore(9, a, b, c3), pre: 8, post: 8 });
      if (chance(0.5)) this.investigate(b, a, c3.status === 'dnf');
      if (c3.status === 'dnf' && !this.sc) this.deploySC();
      return;
    }
    if (r < 0.55) {
      const amt = rand(0.3, 0.9); this.noteIncident(a, 'contact', { side: x.side, loss: 0.6, others: [b.key], pf: this.lose(a, 0.6, 0.3, 1.1) }); this.noteIncident(b, 'contact', { side: -x.side, loss: 0.25, others: [a.key], pf: this.lose(b, 0.25, 0.18, 1.1) }); this.addDamage(a, amt, 0.15);
      this.log(`💥 Curva 1: contatto tra ${db.name} e ${da.name}, ala danneggiata per ${da.name} (+${amt.toFixed(1)}s/giro).`, 'warn', a.key, mine);
      if (chance(0.5)) this.investigate(b, a, false);
      this.noseCheck(a);
      this.hlMark({ type: 'contact', keys: [a.key, b.key], title: 'Contatto in curva 1', text: `${db.name} tocca ${da.name}: ala danneggiata`, score: this.hlScore(5, a, b), pre: 8, post: 6 });
    } else if (r < 0.9) {
      const loss = rand(4, 9); this.noteIncident(a, 'spin', { side: x.side, loss, others: [b.key], pf: this.lose(a, loss, 0.98, 0.45, 0.2) }); this.noteIncident(b, 'contact', { side: -x.side, loss: 0.3, others: [a.key], pf: this.lose(b, 0.3, 0.2, 1.1) }); a.ledger.err += loss;
      this.log(`↺ Curva 1: ${da.name} va in testacoda dopo un tocco di ${db.name}, perde ${loss.toFixed(0)}s.`, 'warn', a.key, mine);
      this.hlMark({ type: 'spin', keys: [a.key, b.key], title: 'Testacoda in curva 1', text: `${da.name} si gira dopo il tocco di ${db.name}`, score: this.hlScore(6.5, a, b), pre: 8, post: 8 });
    } else {
      this.noteIncident(a, 'crash', { side: x.side, others: [b.key] });
      this.retire(a, 'Incidente al primo giro', true);
      if (!this.sc) this.deploySC();
    }
    this.pushTV({ kind: 'issue', key: a.key, title: 'Caos in curva 1', text: da.name, pos: i + 1 });
    this.comment(`Contatto in curva 1! ${da.name} e ${db.name} si toccano nel gruppo.`, a.key, true);
  }
  restartMoment() {
    const mine = this.mine().filter((c) => this.laps - c.dist > 1.5 && !c.auto);
    if (!mine.length || !this.momentsOn) return;
    const cls = this.classification();
    const desc = mine.map((c) => { const i = cls.indexOf(c); const a = cls[i - 1], b = cls[i + 1]; return `${this.driver(c).name} P${i + 1}${a ? `, dietro ${this.driver(a).name.split(' ').pop()} (gomme ${Math.round(a.wear * 100)}%)` : ' in testa'}${b ? `, davanti a ${this.driver(b).name.split(' ').pop()}` : ''}`; }).join(' · ');
    this.pushMoment({ type: 'restart', key: 'all', keys: mine.map((c) => c.key), cd: 5, title: 'Safety car in: ripartenza a fine giro', text: `${desc}. Gomme fredde, gruppo compatto: alla ripartenza si può guadagnare (o perdere) molto.`,
      options: [
        { label: 'Scatto aggressivo', desc: 'Più probabilità di sorpasso al via lanciato, rischio contatto', act: 'restart', v: 'attack', radio: 'Ripartenza: tutto in curva 1, attacca!' },
        { label: 'Ripartenza pulita', desc: 'Nessun rischio, ritmo normale', act: 'restart', v: 'clean', radio: 'Ripartenza pulita, niente rischi inutili.' },
        { label: 'Difendi la posizione', desc: 'Copri l’interno: più difficile superarti, ma attacchi meno', act: 'restart', v: 'defend', radio: 'Copri l’interno alla ripartenza!' },
      ] });
  }
  // radar: a rain front two laps away
  frontMoment() {
    if (this._frontT && this.time - this._frontT < 400) return;
    const lap = Math.floor(this.progress * this.laps);
    const ahead = Math.max(0, ...this.weather.plan.slice(lap + 1, lap + 3));
    if (this.rain > 0.1 || ahead < 0.32) return;
    const mine = this.mine().filter((c) => !COMPOUNDS[c.tyre].wet && this.laps - c.dist > 3 && !c.auto && !c.wxAuto);
    this._frontT = this.time;
    for (const c of this.mine()) if (c.wxAuto && !COMPOUNDS[c.tyre].wet) this.log(`📻 Ingegnere a ${this.driver(c).name.split(' ')[0]}: «Il radar vede pioggia in arrivo: crossover automatico pronto, ti chiamiamo noi.»`, 'radio', c.key, true);
    this.pushTV({ kind: 'weather', title: 'Radar meteo', text: `Fronte di pioggia ${ahead > 0.6 ? 'intenso' : 'moderato'} in arrivo` });
    if (!mine.length || !this.momentsOn) return;
    const wc = this.C.compounds.includes('inter') ? 'inter' : 'wet';
    this.pushMoment({ type: 'front', key: 'all', keys: mine.map((c) => c.key), cd: 300, title: 'Radar: fronte di pioggia in arrivo', text: `Il radar vede un fronte ${ahead > 0.6 ? 'intenso' : 'moderato'} a circa due giri dalla pista. Chi azzecca il giro della sosta guadagna una gara intera; chi monta le ${COMPOUNDS[wc].name} troppo presto le distrugge sull’asciutto.`,
      options: [
        { label: 'Prepara le gomme: box alle prime gocce', desc: 'Rientri appena la pista si bagna, senza perdere un giro', act: 'rainready', radio: 'Teniamo pronte le intermedie, rientra alle prime gocce.' },
        { label: 'Anticipa tutti: box adesso', desc: 'Scommessa: perdi tempo ora, guadagni tanto se il fronte è forte', act: 'pit', compound: wc, radio: 'Box adesso, anticipiamo la pioggia!' },
        { label: 'Aspetta e valuta in pista', desc: 'Deciderai quando arriva', act: 'none', radio: 'Restiamo fuori, ti diciamo noi.' },
      ] });
  }
  // endurance: nightfall and dawn
  nightCheck() {
    const n = this.night;
    if (this._night == null) { this._night = n; return; }
    if (n === this._night) return;
    this._night = n;
    if (n) {
      this.log('🌙 Cala la notte: fari accesi, visibilità ridotta e traffico più insidioso.', 'weather', null, true);
      this.pushTV({ kind: 'night', title: 'Cala la notte', text: 'Fari accesi: la fase più insidiosa della gara' });
      this.comment('Cala la notte sul circuito: da adesso conta l’esperienza, ogni doppiaggio è una scommessa.', null, true);
      const mine = this.mine().filter((c) => !c.auto);
      if (!mine.length || !this.momentsOn) { for (const c of this.mine()) c.nightCare = true; return; }
      const who = mine.map((c) => { const best = c.driverIds.map((id) => this.state.drivers[id]).filter(Boolean).sort((a, b) => b.attrs.exp - a.attrs.exp)[0]; return `${this.driver(c).name} al volante (esperienza ${this.driver(c).attrs.exp}); il più esperto dell’equipaggio è ${best.name} (${best.attrs.exp})`; }).join(' · ');
      this.pushMoment({ type: 'night', key: 'all', keys: mine.map((c) => c.key), cd: 9999, title: 'Cala la notte', text: `${who}. Di notte si perde tempo e gli errori costano doppio, soprattutto nei doppiaggi.`,
        options: [
          { label: 'Ritmo prudente nelle ore buie', desc: '+0,25s/giro, rischio di incidente molto più basso', act: 'nightcare', radio: 'Notte: niente rischi, porta a casa la macchina.' },
          { label: 'Il più esperto al volante', desc: 'Cambio pilota alla prossima sosta', act: 'nightswap', radio: 'Alla prossima sosta sale il pilota più esperto.' },
          { label: 'Attacca: la notte è il momento giusto', desc: 'Più veloce, ma il rischio di errore cresce', act: 'nightpush', radio: 'La notte è nostra: spingi!' },
        ] });
    } else {
      this.log('🌅 Alba: la pista torna visibile, si torna a spingere.', 'weather', null, true);
      this.pushTV({ kind: 'night', title: 'Alba', text: 'Torna la luce: ultime ore di gara' });
      for (const c of this.cars) if (c.nightCare) { c.nightCare = false; c.lapTarget = this.computeLap(c); }
    }
  }
  // endurance: a driver on a long run asks to stay in or get out
  fatigueMoment(c) {
    if (!this.endurance || c._fatigueAsked || c.stintCount < 2 || c.driverIds.length < 2 || c.auto || !this.momentsOn || this.laps - c.dist < 3) return;
    c._fatigueAsked = true;
    const d = this.driver(c); const nx = this.state.drivers[c.driverIds[(c.driverIdx + 1) % c.driverIds.length]];
    this.pushMoment({ type: 'fatigue', key: c.key, cd: 60, sc0: c.driverIdx, title: `${d.name} chiede il cambio?`, text: `È al ${c.stintCount + 1}° stint di fila: i tempi calano (+${(0.3 * Math.max(1, c.stintCount - 1)).toFixed(1)}s al giro e oltre) e la stanchezza aumenta il rischio di errore. ${nx ? nx.name + ' è pronto a salire.' : ''}`,
      options: [
        { label: `Cambio pilota alla prossima sosta`, desc: 'Pilota fresco, ritmo e concentrazione tornano al top', act: 'swapnext', radio: `Alla prossima sosta scendi, sale ${nx ? nx.name.split(' ').pop() : 'il compagno'}.` },
        { label: 'Triplo stint: resta in macchina', desc: 'Niente cambio (sosta più rapida), ma la fatica cresce', act: 'stayin', radio: 'Stai andando forte, resta in macchina ancora uno stint.' },
      ] });
  }

  // team-mates fighting on track
  // where the positions were won and lost (post-race report): start, on-track passes, pit cycles, restarts, the rest
  positionStory(c) {
    const P = c.pstat || {}; const end = c.status === 'dnf' ? null : c.pos;
    const known = (P.start || 0) + (P.made || 0) - (P.lost || 0) + (P.pit || 0) + (P.sc || 0);
    const total = end == null ? null : c.grid - end;
    const dec = this.decisions.filter((d) => d.keys?.includes(c.key) && d.out && d.out.pos != null && d.pos0 != null && d.choice).map((d) => ({ lap: d.lap, title: d.title, choice: d.choice, by: d.by, delta: d.pos0 - d.out.pos })).filter((d) => d.delta !== 0).sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta)).slice(0, 3);
    return { grid: c.grid, end, total, start: P.start || 0, made: P.made || 0, lost: P.lost || 0, pit: P.pit || 0, sc: P.sc || 0, other: total == null ? null : total - known, dec };
  }
  // driver state: confidence (-1..1) after passes and mistakes, pressure (laps with a car within 1s behind), fatigue (endurance stints)
  shake(c, v) { if (c) c.conf = clamp((c.conf || 0) + v, -1, 1); }
  nerves(c) {
    const d = this.driver(c);
    const tired = this.endurance ? Math.max(0, (c.stintCount || 0) - 1) * 0.12 : 0;
    return clamp((1 - (c.conf || 0) * 0.35) * (1 + Math.min(6, c.press || 0) * 0.05 * (1.3 - d.attrs.cons / 100)) * (1 + tired), 0.6, 1.8);
  }
  mood(c) {
    const n = this.nerves(c);
    return { conf: c.conf || 0, press: c.press || 0, nerves: n, label: (c.conf || 0) > 0.3 ? 'In fiducia' : (c.conf || 0) < -0.3 ? 'Nervoso' : (c.press || 0) >= 3 ? 'Sotto pressione' : null };
  }
  // reliability: the telemetry shows a car at risk, the engineer asks whether to nurse it home
  nurseMoment(c) {
    if (c._nurseAsked || c.eng === 'low' || this.sc || this.vsc || this.laps - c.dist < 4 || c.lap < 2) return;
    const r = this.reliability(c); if (!r || r.risk < 0.1 || r.risk - r.nurse < 0.03) return;
    c._nurseAsked = true;
    const d = this.driver(c); const cost = (ENGINE_MAPS.low.pace - (ENGINE_MAPS[c.eng]?.pace || 0)) * this.ls;
    this.pushMoment({ type: 'nurse', key: c.key, cd: 300, title: `Affidabilità · ${d.name}`,
      text: `La telemetria è preoccupante${r.wear > 1.2 ? ' (power unit e cambio molto usurati)' : c.eng === 'high' ? ' (mappa Spinta)' : ''}: rischio di ritiro da qui al traguardo ${Math.round(r.risk * 100)}%. Con la mappa Risparmio scende al ${Math.round(r.nurse * 100)}%, ma costa circa ${cost.toFixed(2)}s al giro.`,
      options: [
        { label: 'Gestisci l’auto: mappa Risparmio', desc: `Rischio ${Math.round(r.nurse * 100)}% · +${cost.toFixed(2)}s/giro · consumo −4,5%`, act: 'nurse', radio: 'Passa alla mappa Risparmio, portiamola a casa.' },
        { label: 'Continua così', desc: `Rischio ${Math.round(r.risk * 100)}%: ogni posizione conta`, act: 'none', radio: 'Teniamo questo ritmo, tieni d’occhio le temperature.' },
      ] });
  }
  // the race engineer's proactive radio: short, with numbers and the reason (every few laps, or when something changes)
  engineerBrief(c) {
    const cls = this.classification(); const i = cls.indexOf(c); if (i < 0) return;
    const ah = cls[i - 1], bh = cls[i + 1];
    const live = (x) => x && x.status === 'running';
    const gA = live(ah) ? (ah.dist - c.dist) * this.track.lap : null, gB = live(bh) ? (c.dist - bh.dist) * this.track.lap : null;
    const H = (c._gh ||= []); H.push({ lap: c.lap, ak: ah?.key, a: gA, bk: bh?.key, b: gB }); if (H.length > 6) H.shift();
    if (this.sc || this.vsc || c.lap < 2 || this.laps - c.dist < 1.2 || c.inPit > 0) return;
    const trend = (k, f) => { const pts = H.filter((h) => h[k + 'k'] === H[H.length - 1][k + 'k'] && h[f] != null); if (pts.length < 3) return null; const p0 = pts[0], p1 = pts[pts.length - 1]; return (p1[f] - p0[f]) / Math.max(1, p1.lap - p0.lap); };
    const tA = trend('a', 'a'), tB = trend('b', 'b');
    const every = Math.max(3, Math.round(this.laps / 6));
    const threat = tB != null && gB != null && tB < -0.15 && gB / -tB < Math.min(5, this.laps - c.dist);
    const due = c.lap - (c._briefLap ?? 0) >= every;
    if (!due && !(threat && !c._threatTold)) return;
    if (this.time - (this._briefT ?? -1e9) < 25) return; // one briefing at a time on the radio
    c._briefLap = c.lap; this._briefT = this.time; if (threat) c._threatTold = true; else if (tB == null || tB > 0) c._threatTold = false;
    const nm = (x) => this.driver(x).name.split(' ').pop();
    const bits = [];
    if (gA != null && gA < 0.35) bits.push(`in scia a ${nm(ah)}`);
    else if (gA != null && gA < 30) bits.push(tA != null && Math.abs(tA) >= 0.08 ? `${gA.toFixed(1)}s da ${nm(ah)}, ${tA < 0 ? `recuperi ${(-tA).toFixed(1)}s al giro${gA / -tA < this.laps - c.dist ? `: a tiro in ~${Math.max(1, Math.round((gA - 0.8) / -tA))} giri` : ', non basta per prenderlo'}` : `perdi ${tA.toFixed(1)}s al giro`}` : `${gA.toFixed(1)}s da ${nm(ah)}`);
    else if (!ah) bits.push(gB != null ? `In testa con ${gB.toFixed(1)}s` : 'In testa');
    if (gB != null && gB < 30 && (threat || gB < 1.5)) bits.push(`${nm(bh)} ${gB < 0.35 ? 'attaccato al cambio' : `dietro a ${gB.toFixed(1)}s`}${tB != null && tB < -0.08 ? `, ti mangia ${(-tB).toFixed(1)}s al giro` : ''}`);
    const fc = this.tyreForecast(c);
    if (fc && !COMPOUNDS[c.tyre].wet) {
      const plan = this.remainingPlan(c); const stopIn = plan.length > 1 ? plan[0].laps : null;
      let t = `gomme ${COMPOUNDS[c.tyre].short}: ~${Math.round(fc.laps)} giri utili (${fc.lo}-${fc.hi})`;
      if (stopIn != null && fc.lo < stopIn - 1) t += `, meno dei ${stopIn} del piano: valuta di anticipare`;
      else if (stopIn == null && !fc.toFlag && !this.endurance) t += ', non arrivano in fondo';
      bits.push(t);
    }
    if (!this.endurance) { const fm = this.fuelMargin(c); if (fm != null && fm < 0.3) bits.push(`benzina ${fm >= 0 ? '+' : ''}${fm.toFixed(1)} giri`); }
    else bits.push(`benzina per ${c.fuel.toFixed(1)} giri`);
    const rl = this.reliability(c); if (rl && rl.risk > 0.08) bits.push(`rischio guasto ${Math.round(rl.risk * 100)}%`);
    if (!bits.length) return;
    const txt = bits.slice(0, 4).join(' · ');
    this.log(`📻 Ingegnere a ${this.driver(c).name.split(' ')[0]}: «P${i + 1}. ${txt.charAt(0).toUpperCase() + txt.slice(1)}.»`, 'radio', c.key, threat);
  }
  matesMoment() {
    const mine = this.mine(); if (mine.length < 2 || (this.teamOrders[mine[0].teamId] || 'free') !== 'free') return;
    const [a, b] = mine.slice().sort((x, y) => x.pos - y.pos);
    if (b.pos !== a.pos + 1 || b.gapAhead > 0.8 || a.inPit > 0 || b.inPit > 0) { this._mateT = 0; return; }
    this._mateT = (this._mateT || 0) + 1;
    if (this._mateT < 4) return;
    this._mateT = 0;
    const da = this.driver(a), db = this.driver(b);
    const faster = b.lapTarget < a.lapTarget - 0.05;
    this.pushMoment({ type: 'mates', key: 'all', keys: [a.key, b.key], cd: 400, title: `Duello in casa per la P${a.pos}`, text: `${db.name} è a ${b.gapAhead.toFixed(1)}s da ${da.name}${faster ? ` ed è più veloce di ${(a.lapTarget - b.lapTarget).toFixed(2)}s al giro` : ', ma non ha più passo'}. Lasciarli lottare dà spettacolo e morale, ma un contatto tra compagni costa caro.`,
      options: [
        { label: 'Lasciali correre', desc: 'Lotta libera: morale alto, rischio contatto', act: 'orders', v: 'free', radio: 'Siete liberi di lottare. Puliti, per favore.' },
        { label: 'Mantenete le posizioni', desc: 'Nessun rischio, ma chi insegue non la prende bene', act: 'orders', v: 'hold', radio: 'Mantenete le posizioni, portiamo a casa i punti.' },
        ...(faster ? [{ label: `Scambio: passa ${db.name.split(' ').pop()}`, desc: 'Il più veloce davanti, l’altro perde morale', act: 'orders', v: 'swap', radio: 'Scambio di posizioni a fine rettilineo.' }] : []),
      ] });
  }

  onLapComplete(c, crossT = this.time) {
    const lapTime = crossT - c.lapStart;
    c.lapStart = crossT;
    c.lap++;
    c.stintLap++;
    if (c.lap > 0 && lapTime > 20) {
      c.lastLap = lapTime;
      if (!c.bestLap || lapTime < c.bestLap) c.bestLap = lapTime;
      if (lapTime < this.fastest.time && !this.sc && !this.vsc && c.lap > 1) { this.fastest = { time: lapTime, key: c.key }; if (c.lap > 3) { this.comment(commentaryGeneric('fastest', this.driver(c), fmtLapShort(lapTime)), c.key); this.pushTV({ kind: 'fastest', key: c.key, time: lapTime }); } }
      this.history[c.key].push({ lap: c.lap, time: lapTime, tyre: c.tyre, wear: c.age / this.life(c), temp: c.temp, pos: c.pos, sc: !!(this.sc || this.vsc) });
    }
    if (this.endurance) {
      c.fuel -= (ENGINE_MAPS[c.eng]?.fuel || 1) * (this.sc || this.vsc ? 0.6 : 1);
      if (c.fuel <= 0) { this.retire(c, 'Senza carburante', false); return; }
      this.driveTime(c);
    }
    // time ledger: where the seconds went (post-race analysis)
    if (lapTime > 20 && !this.sc && !this.vsc && c.ledger) { const b = this.lapBreakdown(c), L = c.ledger; L.deg += b.deg; L.temp += b.temp; L.damage += b.damage; L.lift += b.lift; L.tyre += b.tyreState; L.mode += b.mode; L.ers += b.ers; L.eng += b.eng; if (b.air > 0) L.dirty += b.air; else L.drs += b.air; }
    // finish
    if (this.leaderFinished || c.lap >= this.laps) {
      if (!this.leaderFinished) {
        this.leaderFinished = true; this.log(`🏁 ${this.driver(c).name} taglia per primo il traguardo!`, 'finish', c.key, true);
        const p2 = this.cars.filter((x) => x !== c && x.status === 'running').sort((a, b) => b.dist - a.dist)[0];
        const gap = p2 ? (c.dist - p2.dist) * this.track.lap : 99;
        this.hlMark({ type: 'finish', keys: [c.key, ...(gap < 3 && p2 ? [p2.key] : [])], title: `${this.driver(c).name} vince`, text: gap < 1 ? `Al fotofinish: ${gap.toFixed(3)}s su ${this.driver(p2).name}` : p2 && gap < 30 ? `${gap.toFixed(1)}s su ${this.driver(p2).name}` : 'Bandiera a scacchi', score: 10, pre: 7, post: 7, t: crossT });
      }
      c.crossT = crossT;
      if ((this.C.id === 'formula' || this.C.id === 'junior') && !this.weather.isRain && [...c.compoundsUsed].filter((x) => !COMPOUNDS[x].wet).length < 2) {
        this.penalize(c, 'tyre', 10, 0, '+10s: una sola mescola utilizzata');
      }
      c.status = 'finished'; c.finishTime = crossT + c.penalty; c.finishLap = c.lap;
      return;
    }
    // tyre temperature: approaches an equilibrium set by pace, track temp and compound
    const m = tyreModel(this.cat, c.tyre);
    const rain = this.rain;
    const teq = 92 + { push: 14, normal: 4, save: -8 }[c.mode] + (this.trackTemp - 32) * 0.55 - rain * 35 + (this.sc || this.vsc ? -18 : 0) + (c.dirty ? 7 : 0);
    c.temp += (teq - c.temp) * 0.45;
    if (!COMPOUNDS[c.tyre].wet && !this.sc && !this.vsc) {
      const first = this.driver(c).name.split(' ')[0];
      // graining: leaning on cold, fresh rubber tears the surface; a few gentle laps clean it up
      if (c.stintLap <= 3 && c.temp < m.win - 8 && c.mode === 'push') {
        c.grain = Math.min(1, (c.grain || 0) + 0.5);
        if (c.grain >= 0.5 && !c._grainTold) { c._grainTold = true; if (c.isPlayer) this.log(`📻 ${first}: «Graining sull’anteriore, le gomme si sbriciolano!» Spingere a gomme fredde le rovina: 2-3 giri in Gestione le ripuliscono.`, 'radio', c.key, true); }
      } else if (c.grain > 0) {
        c.grain = Math.max(0, c.grain - (c.mode === 'save' ? 0.34 : 0.17));
        if (c.grain === 0 && c._grainTold) { c._grainTold = false; if (c.isPlayer) this.log(`📻 Ingegnere a ${first}: «Graining ripulito, le gomme sono tornate a posto.»`, 'radio', c.key, true); }
      }
      // blistering: three laps well above the window cook the tread for good
      if (c.temp > m.win + 12) {
        c.hot = (c.hot || 0) + 1;
        if (c.hot >= 3) { c.hot = 0; c.age += this.life(c) * 0.035; c.blisters = (c.blisters || 0) + 1; if (c.isPlayer) this.log(`📻 Ingegnere a ${first}: «Blistering: le gomme sono surriscaldate${c.dirty ? ' in aria sporca' : ''}, stiamo bruciando vita utile. Gestisci o esci dalla scia.»`, 'radio', c.key, true); }
      } else c.hot = 0;
    }
    // opening lap: the start (launch, turn 1, lap-one passes) is judged as grid -> position at the end of lap 1
    if (c.lap === 1 && c.pstat) { c.pstat.start = c.grid - c.pos; c.pstat.made = 0; c.pstat.lost = 0; }
    if (c._pitPos0 != null && c.lap >= c._pitLap + 2) { c.pstat.pit += c._pitPos0 - c.pos; c._pitPos0 = null; }
    // confidence drifts back to neutral, faster when the driver can breathe (Gestione); pressure builds with a car on the gearbox
    { const bh = this.cars.find((x) => x.status === 'running' && x.pos === c.pos + 1);
      const under = bh && bh.gapAhead < 1 && !this.sc && !this.vsc;
      c.press = under ? Math.min(6, (c.press || 0) + 1) : Math.max(0, (c.press || 0) - 2);
      c.conf = (c.conf || 0) * (c.mode === 'save' ? 0.75 : 0.88);
      if (c.isPlayer && !c.auto && c.conf < -0.3 && !c._nervTold) { c._nervTold = true; this.log(`📻 Ingegnere a ${this.driver(c).name.split(' ')[0]}: «Respira. Un paio di giri tranquilli e ritroviamo il ritmo.» (pilota nervoso: più errori sotto pressione; in Gestione si calma prima)`, 'radio', c.key, true); }
      if (c.conf > -0.15) c._nervTold = false; }
    // incidents
    const d = this.driver(c);
    const comp = COMPOUNDS[c.tyre];
    const wear = c.age / this.life(c);
    let crashP = 0.0011 * { push: 1.9, normal: 1, save: 0.6 }[c.mode] * (1.35 - d.attrs.cons / 100) * Math.max(0.4, this.scale * 0.6);
    if (!comp.wet && rain > 0.25) crashP *= 1 + rain * 14;
    if (rain > 0) crashP *= 1 + rain * 1.5;
    if (this.night && this.endurance) crashP *= c.nightCare ? 0.8 : c.mode === 'push' ? 1.7 : 1.4;
    if (wear > 1.05) crashP *= 4;
    if (Math.abs(c.temp - m.win) > 25) crashP *= 1.8;
    if (this.sc || this.vsc) crashP *= 0.1;
    const failP = this.failChance(c);
    if (c.eng === 'high' && compEnabled(this.state)) this.compDamage[c.key] = (this.compDamage[c.key] || 0) + 0.004;
    crashP *= this.realism.damage;
    if (chance(crashP)) {
      // the roll is made at the line; the incident itself happens later on this lap, in a corner
      const r = rnd();
      this.scheduleIncident(c, r < 0.42 ? 'crash' : r < 0.72 ? 'barrier' : 'spin');
    }
    if (chance(failP)) {
      const r = rnd();
      if (r < 0.55) {
        if (compEnabled(this.state) && chance(0.65)) {
          const part = failureComponent(this.state, d);
          this.compFails[c.key] = part;
          this.retire(c, part === 'ice' ? pick(['Power unit', 'Perdita olio', 'Turbo', 'MGU-K']) : 'Cambio', false);
          if (c.isPlayer) this.log(`📻 Ingegnere: «${part === 'ice' ? 'La power unit è andata: dovremo montarne una nuova.' : 'Cambio rotto: servirà un’unità nuova.'}»`, 'radio', c.key, true);
        } else this.retire(c, pick(['Idraulica', 'Freni', 'Elettronica', 'Sospensione', 'Pompa benzina']), false);
        return;
      }
      c.damage += rand(0.2, 0.7); this.log(`🔧 Problema tecnico per ${d.name}: perde potenza.`, 'warn', c.key, c.isPlayer);
      if (compEnabled(this.state)) this.compDamage[c.key] = (this.compDamage[c.key] || 0) + 0.18;
    }
    if (wear > 1.12 && !comp.wet && chance(0.25)) { this.noteIncident(c, 'limp', { loss: 0.15 * this.track.lap, pf: this.lose(c, 0.15 * this.track.lap, 0.55, 0.6) }); this.hlMark({ type: 'puncture', keys: [c.key], title: `Foratura per ${d.name}`, text: 'Gomme oltre il limite', score: this.hlScore(3.5, c), pre: 3, post: 8 }); c.damage += 0.6; c._flat = true; c.pitReq = c.pitReq || { compound: this.dryChoice(c, this.laps - c.dist), fuel: true }; this.log(`💥 Foratura per ${d.name}! Gomme oltre il limite.`, 'warn', c.key, true); }
    this.stewardsLap(c, d);
    if (!this.sc && !this.vsc) this.lapTraffic(c);
    if (c.issue) { this.issueLap(c); if (c.status !== 'running') return; }
    if (this.endurance && c.isPlayer && !c.auto && this.momentsOn && c.damage > 1.0 && !c._garageAsked && this.laps - c.dist > 4) {
      c._garageAsked = true;
      this.pushMoment({ type: 'garage', key: c.key, cd: 120, title: `Danni seri · ${d.name}`, text: `L’auto perde ${c.damage.toFixed(1)}s al giro. In garage i meccanici la rimettono a nuovo, ma la sosta è lunga; in piazzola si può solo sostituire il muso.`,
        options: [
          { label: 'Garage: riparazione completa', desc: 'Circa 70s in più della sosta normale, poi auto perfetta', act: 'garage', radio: 'Box, box: entra in garage, ripariamo tutto.' },
          { label: 'Continua: riparazione in piazzola alla prossima sosta', desc: `+${c.damage.toFixed(1)}s/giro fino alla sosta, che durerà di più`, act: 'none', radio: 'Resta fuori, la sistemiamo alla prossima sosta.' },
        ] });
    }
    this.maybeIssue(c);
    if (c.auto && c._nose && !c.pitReq) {
      c._nose = false;
      if (c.damage >= 0.5 && this.laps - c.dist > 2.5) {
        const fwd = c.plan?.[c.planIdx + 1] && c.stintLap >= c.plan[c.planIdx].laps * 0.4 && !COMPOUNDS[c.tyre].wet;
        if (fwd) c.planIdx++;
        c.pitReq = { ...this.req(c, fwd ? c.plan[c.planIdx].c : c.tyre), repair: true };
        if (c.pos <= 12 || c.isPlayer) this.log(`🔧 ${d.name} rientra ai box per sostituire il musetto danneggiato.`, 'pit', c.key, c.isPlayer);
      }
    }
    if (c.auto) { this.aiPace(c); const req = this.aiThink(c); if (req) c.pitReq = req; }
    else if (c.isPlayer) this.soPace(c);
    else if ((c.wxAuto || !this.momentsOn) && !c.pitReq && !this.endurance) {
      const w = this.wxCall(c, 0);
      if (w) { c.pitReq = { compound: w, fuel: true, crew: c.crew, repair: c.repair !== false }; this.log(`📻 Ingegnere a ${d.name.split(' ')[0]}: «Crossover: box, box per le ${COMPOUNDS[w].name}!»`, 'radio', c.key, true); }
    }
    // a box call deferred to a later lap must never run the tank dry: the engineer brings it forward
    if (this.endurance && c.pitReq?.minLap > c.lap && c.fuel < 1.05) { c.pitReq.minLap = 0; if (c.isPlayer) this.log(`⛽ Ingegnere a ${d.name.split(' ')[0]}: «Non arriviamo a fine giro prossimo con questa benzina: box adesso, anticipiamo la sosta.»`, 'pit', c.key, true); }
    // ...nor leave the car on tyres past the cliff (or a puncture) waiting for the promised lap
    else if (c.pitReq?.minLap > c.lap && (c._flat || (wear > 1.12 && !comp.wet)) && this.laps - c.dist > 1) { c.pitReq.minLap = 0; if (c.isPlayer) this.log(`📻 Ingegnere a ${d.name.split(' ')[0]}: «${c._flat ? 'Foratura' : 'Le gomme sono finite'}: box adesso, anticipiamo la sosta.»`, 'pit', c.key, true); }
    c._flat = false;
    if (c.isPlayer && !c.auto && this.endurance && c.fuel < 1.05 && !c.pitReq) { c.pitReq = this.endPitReq(c); this.log(`⛽ Ingegnere: ${d.name} chiamato ai box per carburante${c.pitReq.compound ? ' e gomme ' + COMPOUNDS[c.pitReq.compound].name : ''} (come da piano).`, 'pit', c.key, true); }
    if (c.isPlayer && !c.auto && wear > 1.1 && !c.pitReq && this.laps - c.dist > 2) this.log(`📻 Ingegnere a ${d.name.split(' ')[0]}: «Le gomme sono finite, dobbiamo fermarci!»`, 'radio', c.key, true);
    if (c.isPlayer && !c.auto) { this.maybeRadio(c); this.checkMoments(); this.fatigueMoment(c); this.nurseMoment(c); this.engineerBrief(c); }
    this.fuelManage(c);
    if (c.isPlayer && !c.auto && !c.pitReq && this.laps - c.dist > 1) this.planPit(c);
    if (c.pitReq && c.lap < this.laps && !(c.pitReq.minLap > c.lap)) this.enterPit(c);
    c.lapTarget = this.computeLap(c);
  }

  step(dt) { return withRng(this._rng, () => this._step(dt)); }
  _step(dt) {
    if (this.finished) return;
    this.time += dt;
    const running = this.cars.filter((c) => c.status === 'running');
    const rain = this.rain;
    if (this._lastRain == null) this._lastRain = 0;
    if (rain > 0.2 && this._lastRain <= 0.2) {
      this._wxPhase = (this._wxPhase || 0) + 1;
      this.log('🌧 Inizia a piovere!', 'weather', null, true);
      this.pushTV({ kind: 'weather', title: 'Inizia a piovere', text: 'Slick o gomme da bagnato? Il momento delle scelte' });
      for (const c of this.mine()) if ((c.rainReady || c.wxAuto || !this.momentsOn) && !COMPOUNDS[c.tyre].wet && this.laps - c.dist > 2 && !c.pitReq) { c.rainReady = false; c.pitReq = { compound: this.C.compounds.includes('inter') ? 'inter' : 'wet', fuel: true, crew: c.crew, repair: true }; this.log(`📻 Ingegnere a ${this.driver(c).name.split(' ')[0]}: «Eccola! Box, box, gomme da bagnato pronte.»`, 'radio', c.key, true); }
      const mine = this.mine().filter((c) => !COMPOUNDS[c.tyre].wet && this.laps - c.dist > 2 && !c.pitReq);
      const nxt = this.weather.plan.slice(Math.floor(this.progress * this.laps), Math.floor(this.progress * this.laps) + 4);
      const peak = Math.max(...nxt, rain);
      if (mine.length) this.pushMoment({ type: 'rain', key: 'all', keys: mine.map((c) => c.key), cd: 60, title: '🌧 Inizia a piovere', text: `Il radar indica intensità ${peak > 0.6 ? 'forte' : peak > 0.35 ? 'moderata' : 'leggera'} nei prossimi giri. Con le slick sul bagnato si perdono secondi e si rischia l’incidente; montare le intermedie troppo presto costa tempo se smette.`,
        options: [
          { label: 'Box subito per le intermedie', desc: 'Sicuro se la pioggia aumenta', act: 'pit', compound: this.C.compounds.includes('inter') ? 'inter' : 'wet', radio: 'Box, intermedie pronte!' },
          { label: 'Resta fuori con le slick', desc: 'Scommessa: guadagni tanto se smette', act: 'stay', radio: 'Resta fuori, potrebbe smettere.' },
        ] });
    }
    if (rain < 0.1 && this._lastRain >= 0.1) {
      this._wxPhase = (this._wxPhase || 0) + 1;
      this.log('☀ La pioggia smette, pista in asciugatura.', 'weather', null, true);
      this.pushTV({ kind: 'weather', title: 'Pista in asciugatura', text: 'Smette di piovere: chi monta per primo le slick?' });
      for (const c of this.mine()) if ((c.wxAuto || !this.momentsOn) && COMPOUNDS[c.tyre].wet && this.laps - c.dist > 3 && !c.pitReq && c.stintLap >= 1) { const dry = this.dryChoice(c, this.laps - c.dist); c.pitReq = { compound: dry, fuel: true, crew: c.crew, repair: true }; this.log(`📻 Ingegnere a ${this.driver(c).name.split(' ')[0]}: «La pista si asciuga: box, box, slick ${COMPOUNDS[dry].name} pronte!»`, 'radio', c.key, true); }
      const wetMine = this.mine().filter((c) => COMPOUNDS[c.tyre].wet && this.laps - c.dist > 3 && !c.pitReq);
      if (wetMine.length) {
        const dry = this.dryChoice(wetMine[0], this.laps - wetMine[0].dist);
        this.pushMoment({ type: 'dry', key: 'all', keys: wetMine.map((c) => c.key), cd: 120, title: 'Smette di piovere', text: `La traiettoria si asciuga giro dopo giro. Le gomme da bagnato si surriscaldano e si consumano sull’asciutto, ma con le slick troppo presto si scivola. ${wetMine.map((c) => `${this.driver(c).name}: P${c.pos}, ${COMPOUNDS[c.tyre].name}`).join(' · ')}.`,
          options: [
            { label: `Box ora per le ${COMPOUNDS[dry].name}`, desc: 'Primi sulle slick: grande guadagno se la pista è pronta', act: 'pit', compound: dry, radio: `Box, box! Slick ${COMPOUNDS[dry].name} pronte.` },
            { label: 'Ancora un giro sulle intermedie', desc: 'Più sicuro: aspetti che la traiettoria sia asciutta', act: 'none', radio: 'Resta fuori ancora un giro, dicci tu come va.' },
          ] });
      }
    }
    { const lapNow = Math.floor(this.progress * this.laps); if (lapNow !== this._wxLap) { this._wxLap = lapNow; this.noteOutcomes(); if (!this.redDone && !this.sc && !this.endurance && rain > 0.9 && this.laps - lapNow > 5 && lapNow >= 2 && chance(0.3)) this.redFlag('pioggia torrenziale'); if (this.weather.isRain) this.frontMoment(); if (this.endurance && this.track.night) this.nightCheck(); } }
    this._lastRain = rain;
    if (!this._started && this.time > 2.5) { this._started = true; this.restartScramble(true); }
    if (this.investigations.length) this.resolveInvestigations();
    if (this.moments.length) this.expireMoments();
    if (this.vsc && this.time > this.vsc.until) { this.vsc = null; this.log('🟢 Fine Virtual Safety Car', 'sc', null, true); for (const c of this.cars) c.lapTarget = this.computeLap(c); }
    for (const c of running) {
      if (c.inPit > 0) { c.inPit -= dt; if (c.inPit <= 0) c.inPit = 0; c.vf = 1; c.us = null; c.boost = 0; c._p0 = null; continue; }
      const prev = c.dist;
      const lt = c.lapTarget;
      // time debt: the car runs a share `dk` slower, ramping in and out, until the lost seconds are paid
      let k = c.dk || 0;
      const dOut = c.debtOut || D_OUT;
      if (c.debt > 0) { if (c.debt <= k * k / (2 * dOut) + 1e-4) k = Math.max(0, k - dOut * dt); else k = Math.min(c.debtR || 0.5, k + (c.debtIn || D_IN) * dt); }
      else { k = Math.max(0, k - dOut * dt); c.debtR = 0; c.debtIn = 0; if (!k) c.debtOut = 0; }
      const take = Math.min(dt, k * dt); c.debt = Math.max(0, (c.debt || 0) - take); c.dk = k;
      c._p0 = prev; c._adv = dt / lt;
      c.dist += (dt - take + (c.boost || 0) * dt) / lt;
      c.age += (dt / lt) * this.scale * this.track.wear * this.wearMult(c) * (this.sc || this.vsc ? 0.35 : 1) * (Math.abs(c.temp - tyreModel(this.cat, c.tyre).win) > 12 ? 1.25 : 1) * (COMPOUNDS[c.tyre].wet && rain < 0.3 ? 2.2 : 1) * (c.dirty ? 1.05 : 1);
      c.wear = c.age / this.life(c);
      const lapFrac = dt / lt;
      if (!this.endurance) {
        c.fuel -= (lapFrac / this.laps) * { push: 1.05, normal: 1, save: 0.95 }[c.mode] * (c.fuelSave ? FUEL_SAVE.cons : 1) * (this.sc || this.vsc ? 0.45 : 1) * (c.ersMode === 'deploy' ? 1.015 : 1) * (1 - rain * 0.12) * (ENGINE_MAPS[c.eng]?.fuel || 1);
        // dry tank: on the last few hundred metres the car coasts home, otherwise it stops
        if (c.fuel <= 0) { c.fuel = 0; if (this.laps - c.dist > 0.3 && !this.leaderFinished) { this.retire(c, 'Senza carburante', false); continue; } }
      }
      const rate = { deploy: -32, balanced: 3, harvest: 26 }[c.ersMode] * (this.sc || this.vsc ? 0 : 1) + (this.sc || this.vsc ? 30 : 0);
      const before = c.ersMode;
      c.ers = clamp(c.ers + rate * lapFrac, 0, 100);
      if (c.ers <= 0 && c.ersMode === 'deploy') c.ersMode = 'balanced';
      if (c.ers >= 100 && c.ersMode === 'harvest' && c.auto) c.ersMode = 'balanced';
      if (c.ersMode !== before) c.lapTarget = this.computeLap(c);
      if (c.isPlayer && ((c.attackUntil && this.time > c.attackUntil) || (c.defendUntil && this.time > c.defendUntil) || (c.yieldUntil && this.time > c.yieldUntil))) { c.attackUntil = c.defendUntil = c.yieldUntil = 0; if (c.mode !== 'normal' || c.ersMode === 'deploy') { c.mode = 'normal'; c.ersMode = 'balanced'; c.lapTarget = this.computeLap(c); } }
      if (c._inc && c.dist >= c._inc.at) { const x = c._inc; c._inc = null; if (!this.sc && !this.vsc && c.status === 'running') { this.runIncident(c, x); if (c.status !== 'running') continue; } }
      if (Math.floor(c.dist) > c.lap && Math.floor(c.dist) >= 1) this.onLapComplete(c, this.time - (c.dist - Math.floor(c.dist)) * lt);
      // the flag: the cool-down lap starts from where and how fast the car was SHOWN (the limited motion), not from the raw step
      if (c.status === 'finished' && !c.finU) c.finU = { t: this.time - dt, u: prev, v: c.us ?? 1 / lt };
    }
    // GT traffic
    if (this.traffic.length) {
      const slow = this.sc ? 1.38 : this.vsc ? 1.32 : 1;
      for (const g of this.traffic) g.dist += dt / (g.lt * (slow > 1 ? slow / 1.12 : 1));
      if (!this.sc && !this.vsc) for (const c of running) {
        if (c.inPit > 0) continue;
        const cf = ((c.dist % 1) + 1) % 1;
        for (const g of this.traffic) {
          const gf = ((g.dist % 1) + 1) % 1;
          let d = gf - cf; if (d < -0.5) d += 1;
          if (d > 0 && d < 0.0022) {
            const tag = g.key + ':' + Math.floor(c.dist);
            if (c._tr === tag) continue;
            c._tr = tag;
            const dr = this.driver(c);
            const loss = (0.15 + rnd() * 0.9) * (1.35 - dr.attrs.race / 100) * (this.night ? 1.4 : 1) * (this.rain > 0.3 ? 1.5 : 1);
            this.lose(c, loss, 0.16); c.ledger.traffic += loss;
            if (c.isPlayer && loss > 0.7 && chance(0.35)) this.log(`🚦 Traffico GT: ${dr.name} perde ${loss.toFixed(1)}s nel doppiaggio.`, 'warn', c.key, true);
            if (chance(0.0025 * (1.4 - dr.attrs.cons / 100))) { this.noteIncident(c, 'contact', { loss: 0.6 }); c.damage += rand(0.3, 0.8); this.log(`⚠ Contatto con una GT per ${dr.name}: danni!`, 'warn', c.key, true); }
          }
        }
      }
    }
    // interactions
    const order = this.cars.filter((c) => c.status === 'running' && c.inPit <= 0).sort((a, b) => b.dist - a.dist);
    const green = !this.sc && !this.vsc;
    for (const c of order) { c.ovS = 0; c.boost = 0; }
    // overtakes in progress (attacker -> defender) run first, whatever the order of the two cars right now
    for (const b of order) if (b.att) { if (green) this.passStep(b, order); else this.endPass(b, false, true); }
    if (order[0]) { order[0].gapAhead = 9; order[0].drs = false; order[0].dirty = false; }
    for (let i = 1; i < order.length; i++) {
      const a = order[i - 1], b = order[i];
      const gap = a.dist - b.dist;
      const gapS = gap * this.track.lap;
      b.gapAhead = gapS;
      const wasDrs = b.drs, wasDirty = b.dirty;
      b.drs = (this.C.id === 'formula' || this.C.id === 'junior') && gapS < 1 && b.lap >= 2 && rain < 0.2 && green;
      b.dirty = gapS < 1.6 && green;
      const wasTrain = b.train; b.train = b.drs && !!a.drs; if (b.train !== wasTrain) b.lapTarget = this.computeLap(b);
      if (b.auto && !b.noErs && green) {
        const want = (gapS < 0.7 && b.ers > 35) ? 'deploy' : b.ers < 20 ? 'harvest' : (gapS > 4 && b.ers < 45) ? 'harvest' : 'balanced';
        if (want !== b.ersMode) { b.ersMode = want; b.lapTarget = this.computeLap(b); }
      }
      if (a.auto && !a.noErs && gapS < 0.4 && a.ers > 45 && a.ersMode !== 'deploy' && green) { a.ersMode = 'deploy'; a.lapTarget = this.computeLap(a); }
      // team orders
      if (a.teamId === b.teamId && gapS < 1.6 && green) {
        const ord = this.teamOrders[a.teamId] || 'free';
        if (ord === 'swap' && a.status === 'running' && b.status === 'running') {
          // the car ahead lifts on the straight and lets the team-mate by
          a.yieldTo = b.key; a.yieldUntil = this.time + 10; this.lose(a, Math.max(0.3, (gap + OVL * 1.5) * this.track.lap + 0.25), 0.22, 0.8);
          this.log(`🔁 ${this.driver(a).name} lascia passare il compagno ${this.driver(b).name}.`, 'radio', b.key, a.isPlayer);
          this.rivalHeat(a, b, 11, 'Ordini di scuderia contestati');
          if (a.isPlayer || chance(0.3)) this.rivalRadio(radioOrders(this.driver(a), this.driver(b)), a.key);
          this.teamOrders[a.teamId] = 'free';
          if (a.isPlayer) { const da = this.driver(a); da.morale = clamp(da.morale - 3, 10, 100); }
          continue;
        }
        // declared number one: the other driver must let him by
        const n1 = a.team.number1;
        if (ord === 'free' && n1 && this.driver(b).id === n1 && this.driver(a).id !== n1 && gapS < 0.8 && a.status === 'running' && b.status === 'running' && !(a.yieldUntil > this.time)) {
          a.yieldUntil = this.time + 6; a.yieldTo = b.key; this.lose(a, 0.3, 0.14, 0.8); this.rivalHeat(a, b, 3, 'Gerarchia di squadra');
          if (a.isPlayer && chance(0.5)) this.rivalRadio(radioOrders(this.driver(a), this.driver(b)), a.key);
        }
        if (ord === 'hold' && gap < MIN_GAP * 1.5) { b.dist = Math.min(b.dist, a.dist - MIN_GAP * 1.5); b.battleT = 0; continue; }
      }
      if (b.drs !== wasDrs || b.dirty !== wasDirty) b.lapTarget = this.computeLap(b);
      // side by side in a duel: the duel owns both cars
      if (b.att?.def === a.key || a.att?.def === b.key) continue;
      if (gap > 0.4) continue;
      // neutralised: no overtaking, the pack keeps its distances
      if (!green) { const g0 = MIN_GAP * (this.sc ? 3 : 1); if (gap < g0) b.dist = Math.min(b.dist, a.dist - g0); continue; }
      const free = this.canPass(b, a);
      if (b.dist < 0.3) { if (!free && gap < MIN_GAP * 1.2) b.dist = Math.min(b.dist, a.dist - MIN_GAP * 1.2); else if (free && gap < OVL * 3) this.sideBySide(a, b); continue; }
      if (gap < MIN_GAP * 1.3) {
        b.battleT += dt;
        const bk = a.key + '>' + b.key; const bt = (this.battles[bk] = (this.battles[bk] || 0) + dt / this.track.lap);
        if (bt > 2.5 && !this.commFlags[bk + Math.floor(bt / 3)] && (a.isPlayer || b.isPlayer || i <= 6)) { this.commFlags[bk + Math.floor(bt / 3)] = 1; const h = duelModifiers(this.state, this.driver(a).id, this.driver(b).id).heat; this.comment(commentaryBattle(this.driver(a), this.driver(b), i, Math.round(bt), h), b.key, h >= 55); this.rivalHeat(a, b, 1.5, 'Lunga battaglia ruota a ruota'); }
      } else b.battleT = Math.max(0, b.battleT - dt * 0.3);
      // the defender under pressure can crack at a braking point (lock-up, running wide): the car behind is through
      if (!free && gap < MIN_GAP * 1.5 && a.teamId !== b.teamId && !a._defBy) for (const k of this._corners) if (crossed(a._p0 ?? a.dist, a.dist, k.f)) { this.pressureError(a, b, i, k); break; }
      // the attack: on the way onto a straight the car behind decides to go for the next braking point
      if (!free && !b.att && gapS < 1.05) for (const z of this._zones) if (crossed(b._p0 ?? b.dist, b.dist, z.fD)) { this.tryAttack(a, b, z, gap, i); break; }
      if (b.att) continue;
      if (this.canPass(b, a)) { if (gap < OVL * 3) this.sideBySide(a, b); continue; }
      // stuck behind: the follower runs at the pace of the car ahead
      if (gap < MIN_GAP) b.dist = Math.min(b.dist, a.dist - MIN_GAP);
    }
    // lapped cars: blue flags, the backmarker moves off line while the leader comes through
    if (green) for (const c of order) for (const x of order) {
      if (x === c || c.dist - x.dist < 0.6) continue;
      let d = frac(x.dist) - frac(c.dist); if (d < 0) d += 1;
      if (d < 0.007) x.blueT = this.time + 1.2;
    }
    if (this.sc) {
      const leaderLap = Math.floor(Math.max(...running.map((c) => c.dist)));
      if (leaderLap - this.sc.startLap >= this.sc.laps) { const red = this.sc.red; this.sc = null; if (red) this.redRestart(); else { this.log('🟢 Safety car rientra: si riparte!', 'sc', null, true); this.restartScramble(); } }
      else {
        const lf = Math.max(...running.map((c) => c.dist)) - leaderLap;
        if (!this.sc.warned && leaderLap - this.sc.startLap >= this.sc.laps - 1 && lf > 0.45) { this.sc.warned = true; this.restartMoment(); }
        const scStep = dt / (this.track.lap * 1.38);
        for (let i = 1; i < order.length; i++) {
          const a = order[i - 1], b = order[i];
          const g = a.dist - b.dist;
          if (g > MIN_GAP * 3.5 && g < 0.5) b.dist += Math.min(g - MIN_GAP * 3, scStep * 0.4);
        }
      }
    }
    // what a car can physically do between two ticks: brake at ~6 g at most, accelerate at ~4.5 g at most.
    // Everything above (following, duels, neutralisations) only asks for a position; this makes it a motion.
    for (const c of this.cars) {
      if (c._p0 == null) continue;
      if (c.status === 'running' && c.inPit <= 0 && c._adv > 0) {
        // in absolute terms (laps per second), so a change of pace target (safety car in / out) is driven too
        const nat = c._adv / dt, pu = c.us ?? nat;
        let us = (c.dist - c._p0) / dt;
        us = Math.max(Math.min(us, pu + V_ACC * nat * dt), pu - V_DEC * nat * dt, 0);
        c.dist = c._p0 + us * dt; c.us = us; c.vf = us / nat;
      }
      c._p0 = null;
    }
    const all = this.classification();
    all.forEach((c, i) => (c.pos = i + 1));
    if (this.radioLater?.length) { const due = this.radioLater.filter((r) => r.at <= this.time); this.radioLater = this.radioLater.filter((r) => r.at > this.time); for (const r of due) this.rivalRadio(r.text, r.key, true, r.angry); }
    // race-narrative commentary
    const ld = all[0];
    if (ld && !this.leaderFinished) {
      const lapN = Math.floor(Math.max(0, ld.dist));
      if (this.time > 2 && !this.commFlags.start) { this.commFlags.start = 1; this.comment(commentaryGeneric('start'), null, true); }
      if (this.leaderKey && ld.key !== this.leaderKey && this.time > 20) { this.comment(commentaryGeneric('lead', this.driver(ld), ` – cambio al vertice al giro ${lapN + 1}`), ld.key, true); this.pushTV({ kind: 'lead', key: ld.key }); }
      this.leaderKey = ld.key;
      if (lapN === Math.floor(this.laps / 2) && !this.commFlags.half) { this.commFlags.half = 1; this.comment(commentaryGeneric('halfway'), null, true); }
      if (lapN === this.laps - 1 && !this.commFlags.last) { this.commFlags.last = 1; this.comment(commentaryGeneric('lastlap'), null, true); }
    }
    if (this.leaderFinished && this.cars.every((c) => c.status !== 'running') && this.investigations.length) { for (const x of this.investigations) x.at = 0; this.resolveInvestigations(); }
    if (this.leaderFinished && this.cars.every((c) => c.status !== 'running')) { this.finished = true; this.moments = []; this.noteOutcomes(true); this.log('Bandiera a scacchi. Gara conclusa.', 'finish', null, true); }
    if (!this.cars.some((c) => c.status === 'running')) this.finished = true;
    if (this.hl) try { this.hl.sample(this.finished); } catch (e) { console.warn('highlights', e); this.hl = null; }
  }

  classification() {
    return this.cars.slice().sort((a, b) => {
      const sa = a.status === 'dnf' ? 1 : 0, sb = b.status === 'dnf' ? 1 : 0;
      if (sa !== sb) return sa - sb;
      if (sa && sb) return b.dist - a.dist;
      if (a.status === 'finished' && b.status === 'finished') return (b.finishLap - a.finishLap) || (a.finishTime - b.finishTime);
      if (a.status === 'finished') return b.dist >= a.finishLap ? 1 : -1;
      if (b.status === 'finished') return a.dist >= b.finishLap ? -1 : 1;
      return b.dist - a.dist;
    });
  }

  gapToLeader(c, leader) {
    if (c === leader) return 0;
    if (c.status === 'finished' && leader.status === 'finished') {
      if (c.finishLap < leader.finishLap) return { laps: leader.finishLap - c.finishLap };
      return c.finishTime - leader.finishTime;
    }
    const d = leader.dist - c.dist;
    if (d >= 1) return { laps: Math.floor(d) };
    return d * this.track.lap;
  }

  runToEnd(maxSteps = 400000) {
    let n = 0;
    while (!this.finished && n++ < maxSteps) this.step(0.5);
  }

  results() {
    const cls = this.classification();
    const leader = cls[0];
    const double = !!this.track.double;
    const out = cls.map((c, i) => {
      const pos = i + 1;
      const pts = c.status === 'dnf' ? 0 : pointsFor(pos, double);
      const gap = this.gapToLeader(c, leader);
      return { key: c.key, teamId: c.teamId, driverIds: c.driverIds, pos, status: c.status === 'dnf' ? 'dnf' : 'fin', reason: c.reason, pts, gap, bestLap: c.bestLap, pitStops: c.pitStops, grid: c.grid, laps: c.status === 'finished' ? c.finishLap : Math.floor(Math.max(0, c.dist)), tyres: [...c.compoundsUsed] };
    });
    return { classification: out, fastest: this.fastest, scCount: this.scCount, penalties: this.penalties.slice(), compFails: { ...this.compFails }, compDamage: { ...this.compDamage }, story: Object.fromEntries(this.cars.filter((c) => c.isPlayer).map((c) => [c.key, this.positionStory(c)])) };
  }
}
