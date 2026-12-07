// Assalto Baso — menu pieces of the drone package: the "Guerra di droni" and "Pilota di droni" panels (course picker with
// medals and records) and the gadget toggle. Plain HTML strings; the screen wires the actions. Light: no three.js.
import { icon } from '../../ui/icons.js';
import { esc } from '../../ui/dom.js';
import { COURSES, courseById, fmtTime, MEDAL_NAMES } from './courses.js';
import './drones.css';

const seg = (title, act, list, cur) => `<h3>${title}</h3><div class="as-seg">${list.map(([id, nm]) => `<button class="${String(cur) === String(id) ? 'on' : ''}" data-a="${act}" data-id="${id}">${esc(nm)}</button>`).join('')}</div>`;
const medalDot = (m) => `<i class="as-medal m${m || 0}"></i>`;
export const droneOf = (p) => ({ best: {}, medals: {}, course: COURSES[0].id, ...(p.drone || {}) });

export function gadgetSeg(p) {
  return seg('Gadget droni (F usa, T cambia)', 'as-gadgets', [[1, 'Sì'], [0, 'No']], p.opt.gadgets === false ? 0 : 1);
}

export function droniPanel(p, mapPick, diffSeg) {
  const size = [[4, '2 contro 2'], [6, '3 contro 3'], [8, '4 contro 4']];
  const team = seg('La tua squadra', 'as-team', [[0, 'Volpi'], [1, 'Corvi']], p.team);
  return `<section class="as-panel"><div class="as-pl">${mapPick(p)}${seg('Giocatori', 'as-bots', size, size.some((x) => x[0] === p.bots + 1) ? p.bots + 1 : 6)}${diffSeg(p)}${team}</div>
    <div class="as-pr"><div class="as-detail"><div class="as-k">${icon('radio')} Guerra di droni</div><h2>Tre ripetitori da difendere</h2>
    <p>Il tuo corpo resta alla base, fermo e vulnerabile: comandi una flotta di quattro droni (ricognitore, armato e due FPV esplosivi). Distruggi i tre ripetitori nemici prima che facciano lo stesso con i tuoi.</p>
    <p><b>1-4</b> o <b>T</b> / rotella: cambia drone · <b>E</b>: torna al corpo · <b>F</b>: impulso EMP sul drone che pilota · <b>Spazio/Ctrl</b>: su e giù.</p></div>
    <div class="as-go"><button class="btn primary big" data-a="as-play">${icon('play')} Via!</button></div></div></section>`;
}

export function pilotaPanel(p) {
  const d = droneOf(p), cur = courseById(d.course);
  const cards = COURSES.map((c) => {
    const b = d.best[c.id], m = d.medals[c.id] || 0;
    return `<button class="${c.id === cur.id ? 'on' : ''}" data-a="as-course" data-id="${c.id}"><b>${esc(c.name)}</b><span>${esc(c.map === 'porto' ? 'Porto Vecchio' : c.map === 'borgo' ? 'Borgo Sabbia' : 'Uffici Bassi')} · ${c.rings.length} anelli</span><em>${medalDot(m)}${b ? esc(fmtTime(b)) : 'Nessun record'}</em></button>`;
  }).join('');
  const mm = cur.medals;
  return `<section class="as-panel"><div class="as-pl"><h3>Percorso</h3><div class="as-course">${cards}</div></div>
    <div class="as-pr"><div class="as-detail"><div class="as-k">${icon('chequered')} Pilota di droni</div><h2>${esc(cur.name)}</h2><p>${esc(cur.sub)}</p>
    <div class="as-meta"><span>${medalDot(1)}${MEDAL_NAMES[1]} <b>${fmtTime(mm[0])}</b></span><span>${medalDot(2)}${MEDAL_NAMES[2]} <b>${fmtTime(mm[1])}</b></span><span>${medalDot(3)}${MEDAL_NAMES[3]} <b>${fmtTime(mm[2])}</b></span></div>
    <p>Passa negli anelli nell’ordine, nel minor tempo. Ogni urto contro un muro costa 3 secondi e ti riporta all’ultimo anello. Controller: levette in modalità 2. Touch: due levette.</p></div>
    <div class="as-go"><button class="btn primary big" data-a="as-play">${icon('play')} Al via</button></div></div></section>`;
}

// the personal records after a run (the screen's record())
export function recordCourse(st, r) {
  const d = st.drone = droneOf(st);
  if (!r.done) { r.newBest = false; return; }
  const prev = d.best[r.course];
  r.newBest = !prev || r.time < prev; r.best = r.newBest ? r.time : prev;
  if (r.newBest) d.best[r.course] = r.time;
  if (r.medal && (!d.medals[r.course] || r.medal < d.medals[r.course])) d.medals[r.course] = r.medal;
}
export function pilotaResult(r) {
  return { title: r.done ? fmtTime(r.time) : 'Tempo scaduto', sub: r.done ? `${MEDAL_NAMES[r.medal] || 'Nessuna medaglia'} · ${r.crashes} errori (+${r.penalty} s)${r.newBest ? ' · nuovo record!' : ''}` : `${r.rings} anelli su ${r.total}` };
}
