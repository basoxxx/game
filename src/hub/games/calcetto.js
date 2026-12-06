// Baso Hub entry for Calcetto Baso (src/calcetto, src/screens/calcetto.js). Light: metadata, a direct
// read of the saved progress for the stat line, lazy screen import.
import { cbLoad } from '../../calcetto/store.js';

const go = (page, extra = {}) => (App) => App.go('calcetto', { from: 'launcher', page, ...extra });
const dayKey = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

export default {
  id: 'calcetto', order: 46, category: 'Sport', section: 'Calcetto', title: 'Calcetto Baso', genre: 'Sport · calcio arcade', accent: '#2fd36b',
  desc: 'Calcio arcade 3 contro 3 in un campo chiuso: un pulsante per passare e tirare, uno per scattare. 12 squadre, Coppa, Campionato a girone, hockey da tavolo e rigori, fino a 4 giocatori sullo stesso schermo o online.',
  stat: () => { const p = cbLoad(); return p.games || p.hockey.games ? `${p.wins} vittorie · ${p.goalsFor} gol · ${p.cups} ${p.cups === 1 ? 'coppa' : 'coppe'}${p.titles ? ` · ${p.titles} ${p.titles === 1 ? 'scudetto' : 'scudetti'}` : ''}` : '12 squadre, Coppa, Campionato, Dischetto e rigori'; },
  cover: 'covers/calcetto.webp',
  art: () => '<svg viewBox="0 0 320 180" aria-hidden="true"><rect width="320" height="180" fill="#2f9e44"/><g fill="#37b24d">' + Array.from({ length: 8 }, (_, i) => `<rect x="${i * 40}" width="20" height="180"/>`).join('') + '</g><g stroke="#fff" stroke-width="3" fill="none" opacity=".9"><rect x="14" y="14" width="292" height="152" rx="16"/><path d="M160 14v152"/><circle cx="160" cy="90" r="26"/></g><circle cx="190" cy="96" r="11" fill="#fff"/><circle cx="110" cy="84" r="14" fill="#2563eb"/><circle cx="224" cy="70" r="14" fill="#e11d48"/></svg>',
  tags: ['sport','calcio','hockey','rigori','online'], players: { local: [1, 4], online: [2, 4] }, online: true,
  daily: () => { const p = cbLoad(); return { name: 'Sfida dei rigori', done: p.daily?.key === dayKey() && !!p.daily.done, go: go('rigori') }; },
  achievements: [{ id: 'p10', name: 'Mister', desc: 'Apri Calcetto Baso 10 volte', plays: 10 }, { id: 'w10', name: 'Capocannoniere', desc: 'Vinci 10 partite', wins: 10 }],
  play: (App) => App.go('calcetto', { from: 'launcher' }),
  modes: [
    { id: 'quick', icon: 'play', name: 'Gioca subito', desc: 'Amichevole veloce: 3 minuti, un giocatore.', go: (App) => go('home', { quick: 1 })(App), tag: 'Via!' },
    { id: 'coppa', icon: 'trophy', name: 'Coppa Baso', desc: () => { const p = cbLoad(); return p.cup && p.cup.round < 3 && !p.cup.out ? 'Coppa in corso: continua il tabellone.' : 'Otto squadre, tre turni a eliminazione diretta.'; }, go: go('coppa') },
    { id: 'campionato', icon: 'chart', name: 'Campionato', desc: () => { const p = cbLoad(); return p.league && !p.league.done ? `Giornata ${p.league.day + 1} di ${p.league.days.length}: continua la stagione.` : 'Girone all’italiana con classifica, giornate e trofeo.'; }, go: go('campionato') },
    { id: 'amichevole', icon: 'users', name: 'Amichevole', desc: 'Da 1 a 4 giocatori sullo stesso schermo.', go: go('amichevole'), tag: 'Locale' },
    { id: 'online', icon: 'globe', name: 'Online', desc: 'Amichevole 1 contro 1 o 2 contro 2, ognuno sul suo dispositivo: crea una stanza o entra con un codice.', go: go('online') },
    { id: 'dischetto', icon: 'target', name: 'Dischetto', desc: 'Hockey da tavolo 1 contro 1 o 2 contro 2.', go: go('dischetto') },
    { id: 'rigori', icon: 'calendar', name: 'Sfida dei rigori', desc: 'Cinque rigori al giorno contro un portiere diverso.', go: go('rigori'), get tag() { const p = cbLoad(); return p.daily?.key === dayKey() && p.daily.done ? '' : 'Nuova'; } },
  ],
  screens: { calcetto: () => import('../../screens/calcetto.js') },
  ownGL: ['calcetto'],
  moods: { calcetto: 'derby' },
  deepLink: 'calcetto',
};
