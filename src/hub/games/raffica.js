// Baso Hub entry for Raffica (top-down twin-stick arena shooter). Light: metadata, a store read, lazy screen.
import { rfLoad } from '../../raffica/store.js';
import { dailySpec, MISSION_HEAD as MISSIONS, ARENA_INFO, WEAPON_NAMES, totalStars, missionOpen } from '../../raffica/meta-lite.js';

const fmt = (n) => Math.round(n || 0).toLocaleString('it-IT');
const go = (App, extra = {}) => App.go('raffica', { from: 'launcher', ...extra });
const next = (p) => MISSIONS.find((m, i) => missionOpen(p, i) && !p.stars[m.id]) || MISSIONS[MISSIONS.length - 1];

export default {
  id: 'raffica', order: 45, category: 'Azione', section: 'Raffica', title: 'Raffica', genre: 'Azione · sparatutto a due levette', accent: '#ff5b2e',
  desc: 'Un robottino della manutenzione contro le macchine impazzite di una serra spaziale: ondate di Guasti, carte potenziamento, boss enormi e co-op fino a 4.',
  stat: () => { const p = rfLoad(); return p.games ? `${totalStars(p)}/54 stelle · ${fmt(p.kills)} Guasti · ${fmt(p.gettoni)} gettoni` : '18 missioni, 3 boss, sopravvivenza, co-op locale e online'; },
  cover: 'covers/raffica.webp',
  art: () => `<svg viewBox="0 0 320 180" aria-hidden="true"><defs><radialGradient id="rfg" cx=".5" cy=".55" r=".6"><stop offset="0" stop-color="#2a1420"/><stop offset="1" stop-color="#0a0b10"/></radialGradient></defs><rect width="320" height="180" fill="url(#rfg)"/><g stroke="#ff5b2e" stroke-opacity=".18">${Array.from({ length: 12 }, (_, i) => `<line x1="${i * 28}" y1="0" x2="${i * 28}" y2="180"/>`).join('')}${Array.from({ length: 7 }, (_, i) => `<line x1="0" y1="${i * 28}" x2="320" y2="${i * 28}"/>`).join('')}</g><g fill="#ff4f8b"><circle cx="250" cy="50" r="12"/><circle cx="276" cy="112" r="10"/><rect x="214" y="122" width="20" height="20" rx="4" fill="#a6ff4d"/></g><g stroke="#ffd23f" stroke-width="4" stroke-linecap="round"><line x1="150" y1="88" x2="186" y2="74"/><line x1="196" y1="70" x2="222" y2="60"/><line x1="152" y1="96" x2="196" y2="102"/></g><circle cx="128" cy="94" r="24" fill="#ff7a2f"/><rect x="112" y="86" width="32" height="10" rx="5" fill="#36e0ff"/><rect x="138" y="88" width="22" height="9" rx="3" fill="#3a3f4c"/></svg>`,
  tags: ['azione','sparatutto','cooperativa','boss'], players: { local: [1, 4], online: [2, 4] }, online: true,
  daily: () => { const d = dailySpec(), p = rfLoad(); return { name: 'Sfida del giorno', done: p.daily?.key === d.key && !!p.daily.done, go: (App) => go(App, { mode: 'daily' }) }; },
  achievements: [{ id: 'p10', name: 'Manutentore', desc: 'Apri Raffica 10 volte', plays: 10 }, { id: 'w10', name: 'Sterminatore di Guasti', desc: 'Vinci 10 missioni', wins: 10 }],
  play: (App) => go(App),
  modes: [
    { id: 'quick', icon: 'play', name: 'Continua la campagna', desc: () => { const m = next(rfLoad()); return `Missione ${m.id} · ${m.name} · ${ARENA_INFO[m.arena].name}`; }, go: (App) => go(App, { quick: 1 }), tag: 'Via!' },
    { id: 'campagna', icon: 'flag', name: 'Campagna', desc: '18 missioni in 6 arene, 3 boss, 3 stelle per missione.', go: (App) => go(App, { mode: 'campagna' }) },
    { id: 'sopravvivenza', icon: 'shield', name: 'Sopravvivenza', desc: () => { const p = rfLoad(), b = Math.max(0, ...Object.values(p.best).map((x) => x.waves || 0)); return b ? `Ondate infinite · record ${b} ondate` : 'Ondate infinite: quanto resisti?'; }, go: (App) => go(App, { mode: 'sopravvivenza' }) },
    { id: 'daily', icon: 'calendar', name: 'Sfida del giorno', desc: () => { const d = dailySpec(); return `${ARENA_INFO[d.arena].name} · ${WEAPON_NAMES[d.weapon]} · ${d.twist.name}`; }, get tag() { const p = rfLoad(); return p.daily?.key === dailySpec().key && p.daily.done ? '' : 'Nuova'; }, go: (App) => go(App, { mode: 'daily' }) },
    { id: 'coop', icon: 'users', name: 'Co-op locale', desc: 'Da 2 a 4 sullo stesso schermo: tastiera, mouse, controller o robot alleati.', go: (App) => go(App, { mode: 'coop' }) },
    { id: 'online', icon: 'globe', name: 'Co-op online', desc: 'Da 2 a 4, ognuno sul suo dispositivo: crea una stanza o entra con un codice.', go: (App) => go(App, { mode: 'online' }) },
    { id: 'officina', icon: 'wrench', name: 'Officina e aspetto', desc: () => `${fmt(rfLoad().gettoni)} gettoni da spendere in potenziamenti e scocche`, go: (App) => go(App, { tab: 'officina' }) },
  ],
  screens: { raffica: () => import('../../screens/raffica.js') },
  ownGL: ['raffica'],
  moods: { raffica: 'orda' },
  deepLink: 'raffica',
};
