// Baso Hub entry for Cingoli (top-down tank arena). Light: metadata, a store read, lazy screen.
import { cgLoad, totalStars, roomsDone } from '../../cingoli/store.js';
import { dailySpec } from '../../cingoli/meta-lite.js';

const go = (App, extra = {}) => App.go('cingoli', { from: 'launcher', ...extra });
const ROOMS = 40;

export default {
  id: 'cingoli', order: 44, category: 'Azione', section: 'Cingoli', title: 'Cingoli', genre: 'Azione · carri armati', accent: '#ff7a1a',
  desc: 'Battaglie di carri armati dall’alto: i colpi rimbalzano sui muri, le casse esplodono, le mine aspettano. 40 stanze contro sei tipi di nemici, battaglie fino a 4 e squadre 2 contro 2, sullo stesso schermo o online.',
  stat: () => { const p = cgLoad(); return p.games ? `${roomsDone(p)}/${ROOMS} stanze · ${totalStars(p)}/${ROOMS * 3} stelle · ${p.wins} vittorie` : '40 stanze, battaglie 2-4 in locale e online, squadre'; },
  cover: 'covers/cingoli.webp',
  art: () => `<svg viewBox="0 0 320 180" aria-hidden="true"><rect width="320" height="180" fill="#9bd45a"/><rect x="160" width="160" height="180" fill="#8bc94e" opacity=".5"/><rect x="0" y="0" width="320" height="14" fill="#6d7a8c"/><rect x="0" y="166" width="320" height="14" fill="#6d7a8c"/><rect x="206" y="60" width="26" height="60" fill="#6d7a8c"/><rect x="70" y="100" width="34" height="34" fill="#d9a35a"/><g transform="translate(110 76) rotate(-18)"><rect x="-26" y="-18" width="52" height="36" rx="6" fill="#3d8bff"/><rect x="-30" y="-24" width="60" height="9" fill="#2b2c33"/><rect x="-30" y="15" width="60" height="9" fill="#2b2c33"/><circle r="13" fill="#7fb4ff"/><rect x="6" y="-4" width="44" height="8" rx="3" fill="#1c4fb3"/></g><g transform="translate(250 134) rotate(200)"><rect x="-26" y="-18" width="52" height="36" rx="6" fill="#ff4d5a"/><rect x="-30" y="-24" width="60" height="9" fill="#2b2c33"/><rect x="-30" y="15" width="60" height="9" fill="#2b2c33"/><circle r="13" fill="#ff8a93"/><rect x="6" y="-4" width="44" height="8" rx="3" fill="#a8202e"/></g><path d="M150 70 L214 70 L178 120" stroke="#fff" stroke-width="3" stroke-dasharray="6 6" fill="none" opacity=".85"/><circle cx="150" cy="70" r="5" fill="#fff"/></svg>`,
  tags: ['azione','carri armati','battaglia','squadre','online'], players: { local: [1, 4], online: [2, 4] }, online: true,
  daily: () => { const d = dailySpec(), p = cgLoad(); return { name: 'Sfida del giorno', done: p.daily?.key === d.key && !!p.daily.done, go: (App) => go(App, { mode: 'sfida' }) }; },
  achievements: [{ id: 'p10', name: 'Carrista', desc: 'Apri Cingoli 10 volte', plays: 10 }, { id: 'w10', name: 'Corazzata', desc: 'Vinci 10 stanze', wins: 10 }],
  play: (App) => go(App),
  modes: [
    { id: 'poligono', icon: 'target', name: 'Poligono', desc: () => { const p = cgLoad(); return p.games ? `Stanza ${Math.min(ROOMS, p.room)} di ${ROOMS} · ${totalStars(p)} stelle` : '40 stanze contro sei tipi di carri, tre stelle ciascuna.'; }, go: (App) => go(App, { mode: 'campagna', quick: 1 }), tag: 'Via!' },
    { id: 'battaglia', icon: 'burst', name: 'Battaglia', desc: 'Da 2 a 4 carri sullo stesso schermo; i posti vuoti li riempie la CPU.', go: (App) => go(App, { mode: 'battaglia' }), tag: 'Locale' },
    { id: 'squadre', icon: 'users', name: 'Squadre 2 contro 2', desc: 'Blu contro Rossi: fai squadra con un amico o con la CPU.', go: (App) => go(App, { mode: 'squadre' }) },
    { id: 'online', icon: 'globe', name: 'Online', desc: 'Battaglia o Squadre da 2 a 4, ognuno sul suo dispositivo: crea una stanza o entra con un codice.', go: (App) => go(App, { mode: 'online' }) },
    { id: 'daily', icon: 'calendar', name: 'Sfida del giorno', desc: () => { const d = dailySpec(), p = cgLoad(); return `${d.twist.name}${p.daily?.key === d.key && p.daily.done ? ' · fatta' : ''}`; }, get tag() { const p = cgLoad(); return p.daily?.key === dailySpec().key && p.daily.done ? '' : 'Nuova'; }, go: (App) => go(App, { mode: 'sfida' }) },
  ],
  screens: { cingoli: () => import('../../screens/cingoli.js') },
  ownGL: ['cingoli'],
  moods: { cingoli: 'orda' },
  deepLink: 'cingoli',
};
