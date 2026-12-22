// Quiz e Parole data and logic tests (no browser): node tools/quiz-test.mjs
// Question bank schema, no duplicates, valid answer index, balanced categories and difficulties; word lists
// (lengths, characters, no offensive words, answers ⊂ valid guesses); daily determinism; Parolina scoring;
// Impiccato and Anagrammi data.
import { readFileSync, readdirSync } from 'node:fs';
import { dailyWord, dailyQuestions, dailyPick, dayNumber, dateKey, scoreGuess, fold, canBuild, hash, rng, shuffle } from '../src/quiz/daily.js';
import { HANGMAN } from '../src/quiz/data/hangman.js';
import { pickFrom } from '../src/quiz/picker.js';
import { VF } from '../src/quiz/data/vf.js';
import * as PL from '../src/quiz/paroliere.js';
import { QuizNet } from '../src/quiz/net.js';
import { NetQuiz, scoreAnswer, planRounds, MAX_PADS, BASE, SPEED, FIRST } from '../src/quiz/netgame.js';

let fails = 0, checks = 0;
const ok = (cond, msg) => { checks++; if (!cond) { fails++; console.error('✗ ' + msg); } };
const json = (p) => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url), 'utf8'));

// ── question bank
const CATS = ['motori', 'cultura', 'geografia', 'storia', 'scienza', 'sport', 'cinema', 'lingua', 'tecnologia'];
const files = readdirSync(new URL('../src/quiz/data/q/', import.meta.url)).filter((f) => f.endsWith('.json')).map((f) => f.replace('.json', '')).sort();
ok(JSON.stringify(files) === JSON.stringify([...CATS].sort()), `categorie: ${files}`);
const bank = {}; let total = 0;
const ids = new Set(), texts = new Map();
const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
for (const c of CATS) {
  const list = bank[c] = json(`src/quiz/data/q/${c}.json`);
  total += list.length;
  const diffs = [0, 0, 0, 0];
  for (const q of list) {
    const where = `${c}/${q.id}`;
    ok(typeof q.id === 'string' && q.id.startsWith(`${c}-`), `${where}: id`);
    ok(!ids.has(q.id), `${where}: id duplicato`); ids.add(q.id);
    ok([1, 2, 3].includes(q.d), `${where}: difficoltà ${q.d}`); diffs[q.d]++;
    ok(typeof q.q === 'string' && q.q.length >= 10 && q.q.length <= 200 && /[?…»:]$/.test(q.q.trim()), `${where}: testo domanda «${q.q}»`);
    ok(Array.isArray(q.a) && q.a.length === 4 && q.a.every((x) => typeof x === 'string' && x.trim().length > 0 && x.length <= 90), `${where}: 4 risposte`);
    ok(new Set(q.a.map((x) => x.trim().toLowerCase())).size === 4, `${where}: risposte ripetute ${q.a}`);
    ok(Number.isInteger(q.c) && q.c >= 0 && q.c < 4, `${where}: indice risposta ${q.c}`);
    ok(typeof q.e === 'string' && q.e.length >= 10 && q.e.length <= 260, `${where}: spiegazione`);
    ok(!/[|]/.test(q.q + q.a.join('') + q.e), `${where}: separatore nel testo`);
    const k = `${norm(q.q)}|${q.a.map(norm).sort().join('|')}`;
    ok(!texts.has(k), `${where}: domanda duplicata di ${texts.get(k)} «${q.q}»`); texts.set(k, where);
  }
  ok(list.length >= 110, `${c}: solo ${list.length} domande`);
  for (const d of [1, 2, 3]) ok(diffs[d] >= 25, `${c}: difficoltà ${d} con ${diffs[d]} domande`);
}
ok(total >= 1200, `domande totali ${total} < 1200`);
const sizes = CATS.map((c) => bank[c].length);
ok(Math.max(...sizes) <= 2 * Math.min(...sizes), `categorie sbilanciate ${sizes}`);
// the right answer is spread over the four positions (no "always A")
const pos = [0, 0, 0, 0]; for (const c of CATS) for (const q of bank[c]) pos[q.c]++;
ok(Math.min(...pos) > total * 0.15, `posizione risposta giusta sbilanciata ${pos}`);
// the picker never comes back empty: `avoid` covering a whole category falls back to the full bank
{
  const all = new Set(bank.motori.map((q) => q.id));
  const q1 = pickFrom(bank, 'motori', 0, all); ok(q1 && bank.motori.includes(q1), 'pickFrom: categoria intera esclusa');
  const q2 = pickFrom(bank, 'motori', 2, all); ok(q2 && q2.d === 2, `pickFrom: difficoltà 2 con categoria esclusa ${q2?.d}`);
  const left = new Set(bank.motori.slice(1).map((q) => q.id));
  const q3 = pickFrom(bank, 'motori', 0, left); ok(q3 && q3.id === bank.motori[0].id, 'pickFrom: deve preferire le domande non escluse');
}

// ── word lists
const answers = json('src/quiz/data/words/answers.json');
const valid = new Set([...json('src/quiz/data/words/valid.json'), ...answers]);
const { words: ana, seeds, more } = json('src/quiz/data/words/anagram.json');
ok(answers.length >= 1800 && answers.length <= 2200, `parole soluzione ${answers.length}`);
ok(answers.every((w) => /^[a-z]{5}$/.test(w)), 'soluzioni: 5 lettere a-z senza accenti');
ok(new Set(answers).size === answers.length, 'soluzioni duplicate');
ok(valid.size >= 5000, `tentativi validi ${valid.size}`);
ok([...valid].every((w) => /^[a-z]{5}$/.test(w)), 'tentativi: 5 lettere a-z');
const BAD = /^(cazz|fott|merd|stronz|troi|puttan|vaffa|minch|culo|negr|froc|porc[aoi]|zoccol|porno|sesso|droga|cacca|cretin)/;
ok(!answers.some((w) => BAD.test(w)), `soluzioni offensive: ${answers.filter((w) => BAD.test(w))}`);
ok(!ana.some((w) => BAD.test(w)), 'anagrammi: parole offensive');
for (const w of ['carta', 'porta', 'mondo', 'tempo', 'amico', 'acqua', 'pizza']) ok(valid.has(w), `manca la parola comune ${w}`);
ok(ana.every((w) => /^[a-z]{3,7}$/.test(w)), 'anagrammi: 3-7 lettere a-z');
// the everyday words that the first list lacked (its source keeps «casà» and drops «casa»), and the extra accepted ones
for (const w of 'casa mare cane cani oro amo ama via per con non sono dare dato vai rosa gatto uovo fame filo cuore numero libero ero nevi che tra due sei cibo campo amico amica'.split(' ')) ok(ana.includes(w) || more.split(' ').includes(w), `paroliere e anagrammi: manca «${w}»`);
{ const M = more.split(' '), A = new Set(ana); ok(new Set(ana).size === ana.length && new Set(M).size === M.length && !M.some((w) => A.has(w)), 'parole extra: nessun doppione'); ok(M.length > 10000 && M.every((w) => /^[a-z]{3,7}$/.test(w)) && !M.some((w) => BAD.test(w)), 'parole extra: 3-7 lettere, niente parole offensive'); }
ok(seeds.length >= 300 && seeds.every((s) => s.length === 7 && ana.includes(s)), `semi anagrammi ${seeds.length}`);
for (const s of seeds.slice(0, 60)) ok(ana.filter((w) => canBuild(w, s)).length >= 14, `seme ${s} con poche parole`);

// ── daily determinism
const d1 = dailyWord(answers, 100), d2 = dailyWord(answers.slice(), 100);
ok(d1 === d2, 'parola del giorno non deterministica');
const yearWords = Array.from({ length: 365 }, (_, i) => dailyWord(answers, i + 1));
ok(new Set(yearWords).size === 365, 'parola del giorno ripetuta entro un anno');
const q1 = dailyQuestions(bank, 42), q2 = dailyQuestions(JSON.parse(JSON.stringify(bank)), 42);
ok(JSON.stringify(q1) === JSON.stringify(q2), 'quiz del giorno non deterministico');
ok(q1.length === 10 && new Set(q1.map((x) => x.id)).size === 10, 'quiz del giorno: 10 domande diverse');
ok(JSON.stringify(dailyQuestions(bank, 43)) !== JSON.stringify(q1), 'quiz del giorno uguale tra due giorni');
const lv = q1.map((x) => bank[x.cat].find((q) => q.id === x.id).d);
ok(lv.join() === '1,1,1,2,2,2,2,3,3,3', `quiz del giorno: difficoltà ${lv}`);
ok(new Set(q1.map((x) => x.cat)).size >= 8, 'quiz del giorno: poche categorie');
ok(dailyPick(seeds, 7, 'anagrammi') === dailyPick(seeds.slice().reverse(), 7, 'anagrammi'), 'anagramma del giorno non deterministico');
ok(dayNumber(new Date(2026, 0, 1)) === 1 && dayNumber(new Date(2026, 0, 31, 23, 59)) === 31 && dayNumber(new Date(2027, 0, 1)) === 366, 'numerazione dei giorni');
ok(dateKey(new Date(2026, 2, 5)) === '2026-03-05', 'chiave data');
const r1 = rng(hash('x')), r2 = rng(hash('x')); ok(r1() === r2() && r1() === r2(), 'rng deterministico');
ok(shuffle([1, 2, 3, 4, 5], rng(1)).sort().join() === '1,2,3,4,5', 'shuffle');

// ── Parolina scoring (classic rules with repeated letters)
const sg = (g, a) => scoreGuess(g, a).join('');
ok(sg('carta', 'carta') === '22222', 'tutte verdi');
ok(sg('aarco', 'carta') === '12210', `doppie: ${sg('aarco', 'carta')}`);
ok(sg('lalla', 'palla') === '02222', `doppie 2: ${sg('lalla', 'palla')}`);
ok(sg('aaaaa', 'carta') === '02002', `doppie 3: ${sg('aaaaa', 'carta')}`);
ok(sg('mondo', 'tempo') === '10002', `assenti: ${sg('mondo', 'tempo')}`);
ok(fold('perché') === 'perche' && fold('È') === 'e', 'lettere accentate');

// ── Impiccato
ok(HANGMAN.length >= 8, 'impiccato: categorie');
const hw = new Set();
for (const c of HANGMAN) {
  ok(c.words.length >= 20, `impiccato ${c.id}: ${c.words.length} parole`);
  for (const w of c.words) {
    ok(/^[A-Z][A-Z ]{1,20}[A-Z]$/.test(w.w), `impiccato: parola «${w.w}»`);
    ok(w.h && w.h.length >= 6 && !w.h.toUpperCase().includes(w.w), `impiccato: indizio di ${w.w}`);
    ok(!hw.has(`${c.id}:${w.w}`), `impiccato duplicato ${w.w}`); hw.add(`${c.id}:${w.w}`);
  }
}


// ── Vero o falso lampo: the statement set
ok(VF.length >= 150, `vero o falso: solo ${VF.length} frasi`);
{
  const seen = new Set(); let t = 0;
  for (const [text, truth, why] of VF) {
    ok(typeof text === 'string' && text.length >= 12 && text.length <= 130 && /[.»)]$/.test(text.trim()), `vero/falso: testo «${text}»`);
    ok(typeof truth === 'boolean', `vero/falso: valore di «${text}»`);
    ok(typeof why === 'string' && why.length >= 8 && why.length <= 200, `vero/falso: spiegazione di «${text}»`);
    const k = norm(text); ok(!seen.has(k), `vero/falso: duplicato «${text}»`); seen.add(k);
    ok(!/[|]/.test(text + why), 'vero/falso: separatore nel testo');
    if (truth) t++;
  }
  const share = t / VF.length;
  ok(share >= 0.4 && share <= 0.6, `vero/falso: equilibrio ${(share * 100).toFixed(0)}% di vere`);
}

// ── Paroliere: adjacency, solver, path finder, seeded grids
ok(PL.NEIGHBOURS[0].length === 3 && PL.NEIGHBOURS[5].length === 8 && PL.NEIGHBOURS[1].length === 5, 'paroliere: vicini di angolo, centro, bordo');
ok(PL.adjacent(0, 5) && PL.adjacent(5, 0) && !PL.adjacent(0, 2) && !PL.adjacent(3, 4) && !PL.adjacent(7, 7), 'paroliere: adiacenza (diagonali sì, bordo che «va a capo» no)');
{
  const set = new Set(ana), pre = PL.buildPrefixes(ana);
  const grid = 'caoprmeitnsdlvuo'.split('');
  const sol = PL.solve(grid, set, pre);
  for (const [w, path] of sol) {
    ok(path.map((i) => grid[i]).join('') === w && new Set(path).size === path.length && path.every((c, k) => !k || PL.adjacent(path[k - 1], c)), `paroliere: percorso valido per ${w}`);
    ok(set.has(w) && w.length >= 3 && w.length <= 7, `paroliere: ${w} è una parola valida`);
  }
  // brute-force cross-check on one grid: every dictionary word is traceable iff the solver lists it
  let miss = 0; for (const w of ana) { const p = PL.findPath(grid, w); if (!!p !== sol.has(w)) miss++; }
  ok(miss === 0, `paroliere: solutore e ricerca del percorso concordano (${miss} differenze)`);
  ok(PL.findPath(grid, 'zzz') === null && PL.findPath(grid, '').length === 0, 'paroliere: percorso assente / vuoto');
  let n = 0, hasLong = 0, minAll = 99;
  for (let sd = 1; sd <= 40; sd++) {
    const a = PL.makeGrid(`t${sd}`, set, pre), b = PL.makeGrid(`t${sd}`, set, pre);
    ok(a.grid.join('') === b.grid.join(''), `paroliere: griglia deterministica (${sd})`);
    ok(a.grid.length === 16 && a.grid.every((c) => /^[a-z]$/.test(c)), 'paroliere: 16 lettere');
    const vow = a.grid.filter((c) => 'aeiou'.includes(c)).length; ok(vow >= 5 && vow <= 8, `paroliere: vocali ${vow}`);
    minAll = Math.min(minAll, a.solution.size); if ([...a.solution.keys()].some((w) => w.length >= 6)) hasLong++; n++;
  }
  ok(minAll >= 40 && hasLong === n, `paroliere: griglie con almeno 40 parole (min ${minAll}) e una da sei lettere o più`);
  ok(PL.makeGrid('d1', set, pre).grid.join('') !== PL.makeGrid('d2', set, pre).grid.join(''), 'paroliere: semi diversi, griglie diverse');
  ok(PL.wordPts('cane') === 20 && PL.wordPts('sole') === 20 && PL.wordPts('casa') === 20 && PL.wordPts('pasta') === 35 && PL.wordPts('amore') === 35 && PL.wordPts('abc') === 10, 'paroliere: punteggi');
}


// ── quiz con i telefoni (netgame.js): scoring, rounds, who is first, stale / late / double answers, 8 phones
{
  ok(scoreAnswer({ ok: false, ms: 100, totalMs: 15000, first: true }).pts === 0, 'telefoni: sbagliare non dà né toglie punti');
  const fast = scoreAnswer({ ok: true, ms: 0, totalMs: 15000, first: false }), slow = scoreAnswer({ ok: true, ms: 15000, totalMs: 15000 }), mid = scoreAnswer({ ok: true, ms: 7500, totalMs: 15000 });
  ok(fast.pts === BASE + SPEED && slow.pts === BASE && mid.speed === SPEED / 2, `telefoni: bonus velocità lineare (${fast.pts} / ${mid.pts} / ${slow.pts})`);
  ok(scoreAnswer({ ok: true, ms: 0, totalMs: 15000, first: true }).pts === BASE + SPEED + FIRST && scoreAnswer({ ok: true, ms: 0, totalMs: 15000, first: true, mult: 2 }).pts === 2 * (BASE + SPEED + FIRST), 'telefoni: bonus primo e round doppio');
  ok(MAX_PADS === 8, 'telefoni: fino a 8');
  const catList = ['a', 'b', 'c', 'd'];
  for (const rounds of [3, 5, 7]) {
    const pl = planRounds({ cats: catList, rounds, perRound: 3 });
    ok(pl.length === rounds && pl.at(-1).mult === 2 && pl.at(-1).cat === null && pl.slice(0, -1).every((r) => r.mult === 1 && catList.includes(r.cat) && r.q === 3), `telefoni: ${rounds} round, l'ultimo a tutte le categorie ×2`);
    ok(pl.slice(1).every((r, i) => r.cat !== pl[i].cat || !r.cat), 'telefoni: due round di fila non hanno la stessa categoria');
  }
  // a fake bank: 4 categories x 3 levels x 12 questions
  const bank = {}; for (const c of catList) bank[c] = Array.from({ length: 36 }, (_, i) => ({ id: `${c}${i}`, cat: c, d: (i % 3) + 1, q: `Domanda ${c}${i}?`, a: ['0', '1', '2', '3'], c: i % 4, e: 'spiegazione' }));
  const pick = (b, cat, diff, avoid) => { const l = b[cat].filter((q) => (!diff || q.d === diff) && !avoid.has(q.id)); return l[Math.floor(Math.random() * l.length)] || b[cat][0]; };
  const deal = (q) => ({ ...q });
  const mk = (cfg) => new NetQuiz({ cfg, bank, pick, deal });
  const party = mk({ mode: 'party', rounds: 3, perRound: 3, time: 10, cats: catList });
  for (let k = 0; k < 8; k++) party.addPlayer(k, `P${k + 1}`);
  ok(party.total === 9 && party.players.size === 8, 'telefoni: partita a 8 giocatori, 9 domande');
  let t = 1000; party.start(); party.t0 = t;
  const seqs = new Set(), seen = new Set(), phases = [];
  for (let n = 0; n < 9; n++) {
    ok(party.ph === 'ask' && !seen.has(party.q.id), 'telefoni: domanda nuova, mai ripetuta'); seen.add(party.q.id); seqs.add(party.seq);
    const c = party.q.c; party.t0 = t;
    // player 3 answers first, wrongly; player 5 is the first right one; player 1 is right later; the others stay silent; a stale seq / double / out-of-range answer is ignored
    ok(party.answer(3, (c + 1) % 4, t + 100) && !party.answer(3, c, t + 150), 'telefoni: una sola risposta a testa');
    ok(party.answer(99, 0, t + 100) === null, 'telefoni: giocatore sconosciuto ignorato');
    ok(party.answer(6, 7, t + 100) === null && party.answer(6, -1, t + 100) === null, 'telefoni: risposta fuori scala ignorata');
    ok(party.answer(6, c, t + 100, party.seq - 1) === null, 'telefoni: risposta alla domanda vecchia ignorata');
    ok(party.answer(5, c, t + 400), 'telefoni: risposta giusta registrata');
    ok(party.answer(1, c, t + 900), 'telefoni: seconda risposta giusta');
    ok(party.answer(7, c, t + 10000 + 401) === null, 'telefoni: risposta dopo il tempo (oltre la tolleranza) scartata');
    ok(party.answered() === 3 && !party.allIn(() => true) && party.allIn((k) => [1, 3, 5].includes(k)), 'telefoni: tutti i collegati hanno risposto');
    const before = Object.fromEntries(party.list.map((p) => [p.k, p.score])), mult = party.roundInfo.mult;
    const res = party.reveal();
    ok(res.firstK === 5 && party.reveal() === null, 'telefoni: il primo giusto è chi è arrivato prima alla TV (non il primo a rispondere)');
    const g5 = party.players.get(5).score - before[5], g1 = party.players.get(1).score - before[1];
    ok(g5 === scoreAnswer({ ok: true, ms: 400, totalMs: 10000, first: true, mult }).pts && g1 === scoreAnswer({ ok: true, ms: 900, totalMs: 10000, mult }).pts && g5 > g1, `telefoni: punti primo ${g5} > secondo ${g1}`);
    ok(party.players.get(3).score === before[3] && party.players.get(0).last.i === -1 && party.players.get(3).last.ok === false, 'telefoni: errore e silenzio non tolgono punti');
    ok(res.counts.reduce((a, b) => a + b, 0) === 3, 'telefoni: conteggio delle scelte');
    const adv = party.advance(); phases.push(adv); t += 20000;
    if (adv === 'between') { ok(party.roundInfo.q === 3, 'telefoni: pausa tra i round'); phases.push(party.advance()); }
  }
  ok(party.ph === 'end' && seqs.size === 9, `telefoni: la partita finisce dopo 9 domande (${phases.join('>')})`);
  ok(phases.filter((x) => x === 'between').length === 2 && phases.at(-1) === 'end', 'telefoni: 2 pause tra i round e il finale senza pausa');
  const rk = party.ranking(), rm = party.rankMap();
  ok(rk[0].k === 5 && rm.get(5) === 1 && rm.get(0) === rm.get(2) && rm.get(0) > rm.get(1), `telefoni: classifica (primo ${rk[0].name}), pari merito a pari posto`);
  ok(party.players.get(5).firsts === 9 && party.players.get(5).right === 9, 'telefoni: 9 volte primo, 9 giuste');
  // restart: same players, scores to zero
  party.start(); ok(party.n === 0 && party.list.every((p) => p.score === 0 && p.right === 0) && party.players.size === 8, 'telefoni: rivincita azzera i punti e tiene i giocatori');
  // sfida: one long round, no pauses, no doubling
  const sfida = mk({ mode: 'sfida', questions: 10, time: 15, cats: catList });
  sfida.addPlayer(0, 'A'); sfida.start();
  let br = 0, end = false; for (let n = 0; n < 10; n++) { sfida.answer(0, sfida.q.c, performance.now() + 50); sfida.reveal(); const r = sfida.advance(); if (r === 'between') br++; if (r === 'end') end = true; }
  ok(sfida.total === 10 && br === 0 && end && sfida.roundInfo.mult === 1, 'telefoni: Sfida a 10 domande senza pause');
  // a late phone joins in the middle: starts from zero and plays the next question
  const late = mk({ mode: 'party', rounds: 3, perRound: 3, cats: catList }); late.addPlayer(0, 'A'); late.start(); late.addPlayer(1, 'B');
  ok(late.answer(1, late.q.c, performance.now()) && late.players.get(1).score === 0, 'telefoni: un telefono che entra in ritardo può rispondere');
  // difficulty ramps up through the game when the setting is "misto"
  const ramp = mk({ mode: 'sfida', questions: 9, cats: catList }); ramp.addPlayer(0, 'A'); const ds = [ramp.start().d]; for (let n = 1; n < 9; n++) { ramp.reveal(); ramp.advance(); ds.push(ramp.q.d); }
  ok(ds[0] === 1 && ds[4] === 2 && ds[8] === 3, `telefoni: difficoltà crescente (${ds.join('')})`);
}


// ── the host side of the phones (QuizNet._msg with a stubbed room): 8 slots, the 9th is refused, reconnect keeps the seat
{
  const sent = [], ev = [];
  const net = { pads: [], cache: [], locked: false, room: { sendTo: (seat, k, d) => sent.push([seat, k, d]) }, emit: (e, ...a) => ev.push([e, ...a]), sync() {} };
  const hi = (pid, seat, name = pid) => QuizNet.prototype._msg.call(net, 'hi', { pid, name }, seat, 0);
  for (let i = 0; i < 8; i++) hi(`pid${i}`, i + 1, `Nome ${i}`);
  ok(net.pads.length === 8 && net.pads.every((p, k) => p.k === k && p.connected) && sent.filter((x) => x[1] === 'slot').map((x) => x[2].k).join('') === '01234567', 'telefoni: 8 posti assegnati in ordine');
  hi('pid8', 9); ok(sent.at(-1)[1] === 'full' && net.pads.length === 8, 'telefoni: il nono telefono è respinto');
  QuizNet.prototype._lost.call(net, net.pads[2]);
  ok(!net.pads[2].connected && ev.some((e) => e[0] === 'left' && e[1] === 2), 'telefoni: telefono uscito segnato scollegato');
  net.locked = true; hi('pid8', 9); ok(sent.at(-1)[1] === 'full' && net.pads[2].pid === 'pid2', 'telefoni: in partita il posto di chi è uscito resta riservato');
  hi('pid2', 20, 'Nuovo nome'); ok(net.pads[2].connected && net.pads[2].seat === 20 && net.pads[2].k === 2 && sent.at(-1)[1] === 'slot' && sent.at(-1)[2].k === 2 && ev.some((e) => e[0] === 'back' && e[1] === 2), 'telefoni: chi rientra con lo stesso pid riprende lo stesso posto');
  net.locked = false; QuizNet.prototype._lost.call(net, net.pads[5]); hi('pid9', 11);
  ok(net.pads[5].pid === 'pid9' && net.pads.length === 8, 'telefoni: nella sala d’attesa un nuovo telefono prende il posto di uno uscito');
  const ans = []; net.emit = (e, ...a) => ans.push([e, ...a]);
  QuizNet.prototype._msg.call(net, 'ans', { s: 3, i: 2 }, 20, 123.5); QuizNet.prototype._msg.call(net, 'ans', { s: 3, i: 1 }, 999, 124);
  ok(ans.length === 1 && ans[0][0] === 'ans' && ans[0][1] === 2 && ans[0][3] === 123.5, 'telefoni: la risposta porta il tempo di ricezione dell’host e solo chi è collegato conta');
  hi('x', 12, '   '); ok(net.pads.every((p) => p.name.length > 0), 'telefoni: nome vuoto sostituito');
}

console.log(`${checks} controlli · ${total} domande (${CATS.map((c, i) => `${c} ${sizes[i]}`).join(', ')}) · ${answers.length} soluzioni · ${valid.size} tentativi validi · ${ana.length} parole anagrammi`);
if (fails) { console.error(`${fails} controlli falliti`); process.exit(1); }
console.log('Quiz e Parole: tutti i test superati');
