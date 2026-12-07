// Assalto Baso — Ultimo in Piedi: its part of the menu screen (src/screens/assalto.js reads it through
// src/assalto/menu-ext.js). No three.js here: the menu stays light. UI = { seg, esc, icon, diffSeg } from the screen.
import { BOT_NAMES, mapInfo } from '../meta.js';

const SIZES = [16, 20, 24];
export const opts = (p) => ({ n: SIZES.includes(p.br?.n) ? p.br.n : 16, duo: !!p.br?.duo, best: p.br?.best || 0, wins: p.br?.wins || 0, games: p.br?.games || 0 });
// bot names: the two crews' names, then numbered when more are needed
export const botName = (k) => { const all = [...BOT_NAMES[0], ...BOT_NAMES[1]]; return all[k % all.length] + (k >= all.length ? ` ${Math.floor(k / all.length) + 1}` : ''); };
const placeTxt = (n) => (n ? `${n}° posto` : '—');

export default {
  id: 'royale', icon: 'compass', net: true, netMax: 8, map: 'isola',
  info(p) { const o = opts(p); return o.wins ? `${o.wins} vittorie` : o.best ? `Miglior piazzamento: ${placeTxt(o.best)}` : 'Nessuna partita'; },
  panel(p, UI) {
    const o = opts(p), { seg, icon } = UI;
    return `<section class="as-panel"><div class="as-pl">
      ${seg('Partecipanti', 'br-n', SIZES.map((n) => [n, `${n}`]), o.n)}
      ${seg('Formula', 'br-duo', [[0, 'Da soli'], [1, 'In coppia']], o.duo ? 1 : 0)}
      ${UI.diffSeg(p)}
    </div><div class="as-pr"><div class="as-detail"><div class="as-k">${icon('compass')} ${mapInfo('isola').name}</div><h2>Vince l’ultimo in piedi</h2>
      <p>Un aereo da carico sorvola l’Isola: salta quando vuoi (spazio) o segna sulla mappa (M) dove atterrare. Il paracadute si apre da solo. A terra si parte a mani nude: armi, munizioni, corazze, kit medici e granate sono sparsi per l’isola, i colori dicono quanto sono rari. Hai tre posti per le armi (1, 2, 3).</p>
      <p>La zona si stringe a ogni fase: il cerchio bianco sulla mappa è la prossima. Fuori dalla zona si perde salute, sempre più in fretta. Chi esce di scena guarda la partita dagli altri.</p>
      <div class="as-meta"><span>Partite <b>${o.games}</b></span><span>Vittorie <b>${o.wins}</b></span><span>Meglio <b>${placeTxt(o.best)}</b></span></div></div>
      <div class="as-go"><button class="btn primary big" data-a="as-play">${icon('play')} Salta a bordo</button></div></div></section>`;
  },
  runCfg(p, me, touch) {
    const o = opts(p), players = [{ ...me }];
    for (let i = 1; i < o.n; i++) players.push({ bot: true, name: botName(i - 1) });
    return { mode: 'royale', map: 'isola', mapName: mapInfo('isola').name, diff: p.diff, players, ext: { duo: o.duo, brSpeed: 1 }, touch };
  },
  // online: the humans (2-8) and bots up to 16 when the room fills with bots
  onlineCfg(p, order, names) {
    const O = p.online;
    order.length = Math.min(order.length, 8); names.length = order.length;
    const total = O.bots ? 16 : order.length;
    let k = 0;
    while (order.length < total) { order.push(-1); names.push(botName(k++)); }
    return { map: 'isola', ext: { duo: !!p.br?.duo, brSpeed: 1 } };
  },
  onlineHint(p) { return `Ultimo in Piedi sull’Isola, da 2 a 8 giocatori${p.online.bots ? ' più i bot fino a 16' : ''}, ${p.br?.duo ? 'in coppia' : 'da soli'} (la formula si sceglie nella carta della modalità).`; },
  maxPlayers: 24,
  results(r, UI) {
    const { esc } = UI, n = r.teams || r.players || 16, pl = r.places?.[r.me] || n;
    const title = r.won ? (r.duo ? 'La vostra coppia è l’ultima in piedi!' : 'Ultimo in piedi!') : `${pl}° posto`;
    const sub = `${r.duo ? 'In coppia' : 'Da soli'} · ${n} ${r.duo ? 'coppie' : 'in gara'}${r.done === false ? ` · la partita continuava (${r.left} ancora in gioco)` : ''}${r.newBest ? ' · miglior piazzamento!' : ''}`;
    const stats = `<div class="as-res-stats"><div><b>${pl}°</b><span>posto</span></div><div><b>${r.kills}</b><span>eliminazioni</span></div><div><b>${r.shots ? Math.round((r.hits / r.shots) * 100) : 0}%</b><span>precisione</span></div><div><b>${r.heads}</b><span>alla testa</span></div></div>`;
    const rows = `<table class="as-res-t"><tr><th>Posto</th><th>Giocatore</th><th>E</th></tr>${(r.order || []).slice(0, 10).map((i) => { const t = r.table[i] || {}; return `<tr class="${i === r.me || (r.duo && t.team === r.team) ? 'me' : ''}"><td>${r.done === false && r.places[i] === 1 ? 'in gioco' : `${r.places[i]}°`}</td><td>${esc(r.names?.[i] || t.name || '?')}${t.bot ? ' <small>bot</small>' : ''}</td><td>${t.kills || 0}</td></tr>`; }).join('')}</table>`;
    return { title, sub, stats, rows };
  },
  record(r, st, ach) {
    const b = st.br = { best: 0, wins: 0, games: 0, kills: 0, n: 16, duo: false, ...(st.br || {}) }, pl = r.places?.[r.me] || 0;
    b.games++; b.kills += r.kills;
    if (pl && (!b.best || pl < b.best)) { r.newBest = !!b.best || pl <= 3; b.best = pl; }
    st.kills += r.kills; st.deaths += r.deaths; st.heads += r.heads; st.shots += r.shots; st.hits += r.hits;
    if (r.won) { b.wins++; st.wins++; ach(st, 'brwin', 'Ultimo in piedi'); }
    if (pl && pl <= 5) ach(st, 'brtop5', 'Tra i migliori cinque');
    if (r.kills > 0) ach(st, 'first', 'Fuori uno');
    return { report: r.won ? { type: 'win' } : null };
  },
  actions(asLoad, asSave, refresh) {
    const set = (k, v) => { const p = asLoad(); p.br = { ...(p.br || {}), [k]: v }; asSave(p); refresh(); };
    return {
      'br-n'(el) { set('n', +el.dataset.id); },
      'br-duo'(el) { set('duo', el.dataset.id === '1'); },
    };
  },
};
