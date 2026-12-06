// Baso Hub entry for Cometa (third-person arcade space dogfight). Light: metadata, a store read, lazy screen.
import { cmLoad } from '../../cometa/store.js';
import { dailySpec, MISSION_HEAD as MISSIONS, HULL_NAMES, SKY_NAMES, totalStars, missionOpen } from '../../cometa/meta-lite.js';

const fmt = (n) => Math.round(n || 0).toLocaleString('it-IT');
const go = (App, extra = {}) => App.go('cometa', { from: 'launcher', ...extra });
const next = (p) => MISSIONS.find((m, i) => missionOpen(p, i) && !p.stars[m.id]) || MISSIONS[MISSIONS.length - 1];

export default {
  id: 'cometa', order: 47, category: 'Azione', section: 'Cometa', title: 'Cometa', genre: 'Azione · duelli spaziali', accent: '#36c8ff',
  desc: 'Duelli spaziali in terza persona: caccia agili tra gli asteroidi, missili a ricerca, convogli da scortare e navi capitali da smontare pezzo per pezzo.',
  stat: () => { const p = cmLoad(); return p.games ? `${totalStars(p)}/36 stelle · ${fmt(p.kills)} Corsari abbattuti · ${p.sk.wins} schermaglie vinte` : '12 missioni, schermaglia, sopravvivenza, 2 giocatori'; },
  cover: 'covers/cometa.webp',
  art: () => `<svg viewBox="0 0 320 180" aria-hidden="true"><defs><radialGradient id="cmg" cx=".7" cy=".3" r=".9"><stop offset="0" stop-color="#1d3f7a"/><stop offset=".6" stop-color="#0a0d1c"/><stop offset="1" stop-color="#05060d"/></radialGradient></defs><rect width="320" height="180" fill="url(#cmg)"/>${Array.from({ length: 40 }, (_, i) => `<circle cx="${(i * 73) % 320}" cy="${(i * 41) % 180}" r="${i % 7 ? 0.8 : 1.6}" fill="#fff" opacity=".7"/>`).join('')}<circle cx="262" cy="40" r="26" fill="#41c6ff" opacity=".25"/><path d="M40 150 L70 132 L96 146 L80 168 L48 170 Z" fill="#5a6070"/><path d="M226 120 L246 110 L262 126 L248 140 Z" fill="#5a6070"/><g stroke="#7fe8ff" stroke-width="3" stroke-linecap="round" opacity=".9"><line x1="150" y1="98" x2="210" y2="70"/><line x1="166" y1="104" x2="226" y2="76"/></g><g transform="translate(236 64) rotate(25)"><path d="M0 -10 L22 0 L0 10 L5 0 Z" fill="#ff5a4a"/></g><circle cx="236" cy="64" r="18" fill="none" stroke="#ff4f5e" stroke-width="2" stroke-dasharray="6 5"/><g transform="translate(120 112)"><path d="M0 -26 L6 -6 L40 14 L42 22 L8 20 L6 30 L-6 30 L-8 20 L-42 22 L-40 14 L-6 -6 Z" fill="#e9eef7"/><path d="M0 -16 L3 -2 L-3 -2 Z" fill="#7fe8ff"/><ellipse cx="0" cy="36" rx="7" ry="9" fill="#36c8ff" opacity=".8"/></g></svg>`,
  tags: ['azione', 'spazio', 'volo', 'sparatutto', 'schermo diviso'], players: { local: [1, 2] },
  daily: () => { const d = dailySpec(), p = cmLoad(); return { name: 'Sfida del giorno', done: p.daily?.key === d.key && !!p.daily.done, go: (App) => go(App, { mode: 'daily' }) }; },
  achievements: [
    { id: 'p10', name: 'Pilota della Cometa', desc: 'Apri Cometa 10 volte', plays: 10 },
    { id: 'w10', name: 'Asso della Squadriglia', desc: 'Vinci 10 missioni o schermaglie', wins: 10 },
    { id: 'fregata', name: 'Cacciatore di fregate', desc: 'Distruggi la Fregata Grifone' },
    { id: 'leviatano', name: 'Ammazzagiganti', desc: 'Distruggi la corazzata Leviatano' },
  ],
  play: (App) => go(App),
  modes: [
    { id: 'quick', icon: 'play', name: 'Continua la campagna', desc: () => { const m = next(cmLoad()); return `Missione ${m.id} · ${m.name} · ${SKY_NAMES[m.sky]}`; }, go: (App) => go(App, { quick: 1 }), tag: 'Via!' },
    { id: 'campagna', icon: 'flag', name: 'Campagna', desc: '12 sortite: scorte, intercettazioni, assalti e due navi capitali.', go: (App) => go(App, { mode: 'campagna' }) },
    { id: 'schermaglia', icon: 'burst', name: 'Schermaglia', desc: 'Contro i piloti robot: tutti contro tutti o a squadre.', go: (App) => go(App, { mode: 'schermaglia' }) },
    { id: 'sopravvivenza', icon: 'shield', name: 'Sopravvivenza', desc: () => { const b = cmLoad().best; return b.waves ? `Ondate infinite · record ${b.waves} ondate` : 'Ondate infinite di Corsari'; }, go: (App) => go(App, { mode: 'sopravvivenza' }) },
    { id: 'daily', icon: 'calendar', name: 'Sfida del giorno', desc: () => { const d = dailySpec(); return `${SKY_NAMES[d.sky]} · ${HULL_NAMES[d.hull]} · ${d.twist.name}`; }, get tag() { const p = cmLoad(); return p.daily?.key === dailySpec().key && p.daily.done ? '' : 'Nuova'; }, go: (App) => go(App, { mode: 'daily' }) },
    { id: 'duo', icon: 'users', name: '2 giocatori', desc: 'Schermo diviso: insieme contro i Corsari o in duello.', go: (App) => go(App, { mode: 'duo' }), tag: 'Locale' },
  ],
  screens: { cometa: () => import('../../screens/cometa.js') },
  ownGL: ['cometa'],
  moods: { cometa: 'voragine' },
  deepLink: 'cometa',
};
