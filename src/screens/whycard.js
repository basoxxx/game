// "Perché sei arrivato qui": the post-race recap shown at the flag, before the results.
// Pure presentation over data the engine already collects (time ledger, decision log, stops log, position story).
import '../styles/whycard.css';
import { esc } from '../ui/dom.js';
import { tyreBadge } from './common.js';
import { stintsOf } from './broadcast.js';

const LEDGER = { pit: 'Soste ai box', deg: 'Degrado gomme', dirty: 'Aria sporca', traffic: 'Doppiaggi e traffico', temp: 'Gomme fuori finestra', tyre: 'Graining / spiattellate', damage: 'Danni e guasti', err: 'Errori del pilota', pen: 'Penalità', lift: 'Lift & coast', mode: 'Ritmo (attacco/gestione)', ers: 'Uso batteria', eng: 'Mappa motore', drs: 'DRS' };
const sgn = (v, unit = '') => `<b class="${v > 0 ? 'good' : v < 0 ? 'bad' : 'muted'}">${v > 0 ? '+' : v < 0 ? '−' : '±'}${Math.abs(v)}${unit}</b>`;
const med = (a) => { if (!a.length) return null; const s = a.slice().sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };

// the items that moved the clock most: positive = seconds lost, negative = seconds gained
// measured against the median of the rest of the field, so a normal pit stop does not drown the real differences
export function topTimeItems(c, n = 3, field = []) {
  const L = c.ledger || {};
  const base = (k) => med(field.filter((x) => x !== c && x.status !== 'dnf' && x.ledger).map((x) => x.ledger[k] || 0)) ?? 0;
  return Object.keys(LEDGER).map((k) => ({ k, label: LEDGER[k], v: (L[k] || 0) - base(k), stops: k === 'pit' ? L.stops : 0 })).filter((x) => Math.abs(x.v) >= 0.3).sort((a, b) => Math.abs(b.v) - Math.abs(a.v)).slice(0, n);
}

function timeBlock(sim, c) {
  const items = topTimeItems(c, 3, sim.cars);
  if (!items.length) return '<div class="why-empty">Gara pulita: nessuna voce ha pesato più di 0,3 s.</div>';
  const max = Math.max(5, ...items.map((x) => Math.abs(x.v)));
  return items.map((x) => `<div class="why-row"><span>${esc(x.label)}${x.stops ? ` <small>(${x.stops})</small>` : ''}</span><div class="why-bar"><i class="${x.v < 0 ? 'gain' : ''}" style="width:${(Math.abs(x.v) / max * 100).toFixed(1)}%"></i></div><b class="${x.v < 0 ? 'good' : 'bad'}">${x.v > 0 ? '+' : '−'}${Math.abs(x.v).toFixed(1)}s</b></div>`).join('');
}

function callsBlock(sim, c) {
  const ps = sim.positionStory?.(c);
  const dec = (ps?.dec || []).slice(0, 3);
  if (!dec.length) return '<div class="why-empty">Nessuna chiamata ha cambiato la tua posizione in modo misurabile.</div>';
  return dec.map((d) => `<div class="why-call"><span class="why-lap">G${d.lap}</span><span>${esc(d.title.replace(/^[^\wÀ-ÿ]+/, ''))} <small>«${esc(d.choice)}»${d.by !== 'player' ? ' · ingegnere' : ''}</small></span>${sgn(d.delta, ' pos')}</div>`).join('');
}

function pitBlock(sim, c) {
  const all = sim.stopsLog.filter((s) => !s.red && s.stat > 0);
  const mine = all.filter((s) => s.key === c.key);
  if (!mine.length) return '<div class="why-empty">Nessuna sosta.</div>';
  const others = all.filter((s) => s.key !== c.key && !s.sc).map((s) => s.stat);
  const m = med(others), best = others.length ? Math.min(...others) : null;
  return mine.map((s) => {
    const d = m != null ? s.stat - m : null;
    return `<div class="why-call"><span class="why-lap">G${s.lap}</span><span>${tyreBadge(s.from)} › ${s.to ? tyreBadge(s.to) : '—'} <small>${s.sc ? 'con safety car' : ''}</small></span><b class="${d == null ? '' : d <= -0.1 ? 'good' : d >= 0.4 ? 'bad' : ''}">${s.stat.toFixed(1)}s${d != null && !s.sc ? ` <small>${d >= 0 ? '+' : '−'}${Math.abs(d).toFixed(1)} vs mediana</small>` : ''}</b></div>`;
  }).join('') + (best != null ? `<div class="why-note">Miglior sosta del resto del gruppo: ${best.toFixed(1)}s · mediana ${m.toFixed(1)}s</div>` : '');
}

function stratLine(sim, c) {
  const st = stintsOf(sim, c);
  return st.map((t) => `<span class="why-stint">${tyreBadge(t.c)}<i>${Math.max(1, Math.round(t.b - t.a))}</i></span>`).join('<em>›</em>') + (c.status === 'dnf' ? '<span class="bad"> ✕</span>' : '');
}
function stratBlock(sim, c, winner) {
  const lines = [`<div class="why-strat"><b>${esc(sim.driver(c).name.split(' ').pop())}</b>${stratLine(sim, c)}</div>`];
  if (winner && winner !== c) {
    lines.push(`<div class="why-strat"><b>${esc(sim.driver(winner).name.split(' ').pop())} <small>vincitore</small></b>${stratLine(sim, winner)}</div>`);
    const a = c.pitStops || 0, b = winner.pitStops || 0;
    lines.push(`<div class="why-note">${a === b ? `Stesso numero di soste (${a}).` : `${a} soste contro ${b} del vincitore.`}</div>`);
  } else if (winner === c) lines.push('<div class="why-note">Hai vinto: la tua è la strategia di riferimento.</div>');
  return lines.join('');
}

function carCard(sim, c, winner) {
  const d = sim.driver(c); const ps = sim.positionStory?.(c);
  const startv = ps ? ps.start : 0;
  const head = c.status === 'dnf' ? `<span class="bad">RIT</span> ${esc(c.reason || '')}` : `P${c.grid} › <b>P${c.pos}</b>`;
  return `<div class="why-car" style="--tc:${c.team.car.livery.primary}">
    <div class="why-head"><b>${esc(d.name)}</b><span>${head}</span></div>
    <div class="why-grid">
      <section><h4 data-tip="Secondi persi (rosso) o guadagnati (verde) rispetto al gruppo, per voce">Dove sono andati i secondi</h4>${timeBlock(sim, c)}</section>
      <section><h4>Le chiamate che hanno pesato</h4>${callsBlock(sim, c)}</section>
      <section><h4>Partenza</h4><div class="why-call"><span class="why-lap">G1</span><span>Da P${c.grid} a fine primo giro</span>${sgn(startv, ' pos')}</div>
        <h4 class="mt8">Pit stop</h4>${pitBlock(sim, c)}</section>
      <section><h4>Strategia gomme</h4>${stratBlock(sim, c, winner)}</section>
    </div></div>`;
}

export function whyHTML(sim) {
  const mine = sim.cars.filter((c) => c.isPlayer).sort((a, b) => a.pos - b.pos);
  const winner = sim.cars.find((c) => c.status !== 'dnf' && c.pos === 1) || null;
  if (!mine.length) return '';
  return `<div class="why-wrap"><div class="finish-card fin-card why-card">
    <div class="fin-eyebrow">Analisi veloce</div><div class="fc-t why-t">Perché sei arrivato qui</div>
    ${mine.map((c) => carCard(sim, c, winner)).join('')}
    <div class="row mt16 wrap fin-btns"><button class="btn lg" data-a="why-close">Indietro</button><button class="btn primary xl" data-a="finish-race">Vai ai risultati</button></div></div></div>`;
}
