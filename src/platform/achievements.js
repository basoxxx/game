// Global (hub-wide) achievements. Each one has a pure test on the profile; per-game achievements declared
// in a registry entry (`achievements: [{id,name,desc,plays?,wins?,scores?}]`) are checked by progress.js.
import { dailyStreak } from './profile.js';

const played = (p) => Object.values(p.stats).filter((s) => s.plays > 0).length;
const sum = (p, k) => Object.values(p.stats).reduce((a, s) => a + (s[k] || 0), 0);

export const GLOBAL_ACHIEVEMENTS = [
  { id: 'g-first', name: 'Primo passo', desc: 'Apri il tuo primo gioco', xp: 20, test: (p) => sum(p, 'plays') >= 1 },
  { id: 'g-explorer3', name: 'Curioso', desc: 'Prova 3 giochi diversi', xp: 40, test: (p) => played(p) >= 3 },
  { id: 'g-explorer8', name: 'Esploratore', desc: 'Prova 8 giochi diversi', xp: 100, test: (p) => played(p) >= 8 },
  { id: 'g-explorer15', name: 'Giocatore da sala', desc: 'Prova 15 giochi diversi', xp: 200, test: (p) => played(p) >= 15 },
  { id: 'g-plays50', name: 'Habitué', desc: 'Apri i giochi 50 volte', xp: 100, test: (p) => sum(p, 'plays') >= 50 },
  { id: 'g-wins10', name: 'Vincente', desc: 'Vinci 10 partite', xp: 80, test: (p) => sum(p, 'wins') >= 10 },
  { id: 'g-fav3', name: 'Collezionista', desc: 'Metti 3 giochi tra i preferiti', xp: 30, test: (p) => p.favs.length >= 3 },
  { id: 'g-named', name: 'Presentazioni', desc: 'Scegli il tuo nome nel profilo', xp: 20, test: (p) => p.named },
  { id: 'g-daily1', name: 'Sfida accolta', desc: 'Completa una sfida del giorno', xp: 40, test: (p) => Object.values(p.dailies).some((a) => a.length) },
  { id: 'g-daily3', name: 'Tre su tre', desc: 'Completa 3 sfide del giorno in una sola giornata', xp: 80, test: (p) => Object.values(p.dailies).some((a) => a.length >= 3) },
  { id: 'g-streak3', name: 'Costanza', desc: 'Serie di 3 giorni di sfide', xp: 80, test: (p) => dailyStreak(p) >= 3 },
  { id: 'g-streak7', name: 'Una settimana perfetta', desc: 'Serie di 7 giorni di sfide', xp: 200, test: (p) => dailyStreak(p) >= 7 },
  { id: 'g-level5', name: 'Livello 5', desc: 'Raggiungi il livello 5', xp: 0, test: (p) => p.level >= 5 },
  { id: 'g-level10', name: 'Livello 10', desc: 'Raggiungi il livello 10', xp: 0, test: (p) => p.level >= 10 },
];
