// Rompicapo — the light part of meta.js (the seven games and their daily challenges) so the Baso Hub entry does not pull the
// cosmetic themes. meta.js re-exports everything from here: results are identical.
import { hashStr, dayKey, dayNumber } from './util.js';
export const GAMES = [
  { id: 'sudoku', name: 'Sudoku', icon: 'board', color: '#3aa0ff', tag: 'Logica', pitch: 'Nove righe, nove colonne, nove riquadri: ogni cifra una volta sola.' },
  { id: 'unisci', name: 'Unisci', icon: 'plus', color: '#ffb02e', tag: 'Numeri', pitch: 'Fai scorrere le tessere, unisci le uguali e raddoppia fino al 2048.' },
  { id: 'mattoncini', name: 'Mattoncini', icon: 'chart', color: '#ff4d6d', tag: 'Riflessi', pitch: 'Pezzi che cadono, linee da completare, velocità che cresce.' },
  { id: 'mahjong', name: 'Mahjong', icon: 'target', color: '#2fd3a0', tag: 'Abbinamenti', pitch: 'Coppie di tessere libere a strati: sgombra il tavolo.' },
  { id: 'campo', name: 'Campo minato', icon: 'flag', color: '#ff7a3d', tag: 'Deduzione', pitch: 'Scopri le caselle sicure e segna le mine: niente tiri a indovinare, si risolve sempre con la logica.' },
  { id: 'nonogrammi', name: 'Nonogrammi', icon: 'palette', color: '#b35cff', tag: 'Disegno logico', pitch: 'Riempi la griglia seguendo i numeri e fai comparire un disegno a pixel.' },
  { id: 'ponti', name: 'Ponti', icon: 'link', color: '#ff5fa8', tag: 'Collegamenti', pitch: 'Unisci le isole con uno o due ponti, senza incroci: ogni numero dice quanti ne partono. La soluzione è sempre una sola.' },
];
export const GAME = Object.fromEntries(GAMES.map((g) => [g.id, g]));
// ------------------------------------------------------------------ daily challenges (same for everyone)
const SD_WEEK = ['esperto', 'facile', 'medio', 'medio', 'difficile', 'difficile', 'esperto']; // Sun … Sat
const MJ_ROT = ['quadrato', 'piramide', 'fortezza', 'farfalla', 'ponte', 'croce', 'scacchi']; // 7 distinct (tartaruga is the big one, not in the rotation)
const MS_WEEK = ['grande', 'piccolo', 'medio', 'piccolo', 'medio', 'medio', 'grande']; // Sun … Sat
const NG_WEEK = ['s15', 's5', 's10', 's5', 's10', 's10', 's15'];
const PT_WEEK = ['difficile', 'facile', 'medio', 'facile', 'medio', 'medio', 'difficile']; // Sun … Sat
export function dailyInfo(d = new Date()) {
  const key = dayKey(d), num = dayNumber(d), wd = d.getDay(), weekend = wd === 0 || wd === 6;
  const seed = (g) => hashStr(`rompicapo:${g}:${key}`);
  return {
    key, num, featured: GAMES[((num % GAMES.length) + GAMES.length) % GAMES.length].id,
    sudoku: { seed: seed('sudoku') % 1e9, diff: SD_WEEK[wd] },
    unisci: { seed: seed('unisci'), size: 4, goal: weekend ? 512 : 256 },
    mattoncini: { seed: seed('mattoncini'), mode: 'ultra' },
    mahjong: { seed: seed('mahjong') % 1e9, layout: MJ_ROT[wd] },
    campo: { seed: seed('campo') % 1e9, size: MS_WEEK[wd] },
    nonogrammi: { seed: seed('nonogrammi') % 1e9, size: NG_WEEK[wd] },
    ponti: { seed: seed('ponti') % 1e9, size: PT_WEEK[wd] },
  };
}
export const dailyDesc = (g, info) => ({
  sudoku: () => `Sudoku ${info.sudoku.diff} · uguale per tutti`,
  unisci: () => `Arriva al ${info.unisci.goal} con meno mosse possibile`,
  mattoncini: () => 'Ultra 2 minuti con la stessa sequenza di pezzi per tutti',
  mahjong: () => `Mahjong «${info.mahjong.layout[0].toUpperCase() + info.mahjong.layout.slice(1)}» · stessa smazzata per tutti`,
  campo: () => `Campo minato ${info.campo.size} · stesso campo per tutti, apertura già scoperta`,
  nonogrammi: () => `Nonogramma ${{ s5: '5×5', s10: '10×10', s15: '15×15' }[info.nonogrammi.size]} · lo stesso disegno per tutti`,
  ponti: () => `Ponti ${{ facile: 'facile 7×7', medio: 'medio 10×10', difficile: 'difficile 13×13' }[info.ponti.size]} · la stessa mappa per tutti`,
}[g]());
export const DAILY_REWARD = 30, DAILY_ALL_BONUS = 120; // seven dailies now: the "all done" bonus grew with them
