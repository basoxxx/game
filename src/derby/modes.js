// v5 event types for "Scontro Totale":
//   squadre      Derby a squadre: Rossi contro Blu in arena, l'ultima squadra con un'auto in moto vince
//   re           Re della collina: tieni da solo il cerchio al centro dell'arena; 45 s di corona vincono
//   ondate       Sopravvivenza: ondate sempre più grosse di demolitori arrabbiati, tutti contro di te
//   distruzione  Demolizione a tempo: pista vuota sbarrata da muri di casse; ogni oggetto distrutto toglie tempo
//   parco        Parco giochi: giro libero (nessuna fine, punti e nitro per salti, giri della morte, distruzione)
// game.js calls these hooks; everything mode-specific lives here.
import * as THREE from 'three';

export const ARENA_MODES = ['derby', 'squadre', 're', 'ondate', 'scuola'];
export const SCUOLA_STEPS = 5;
export const TEAM = [{ name: 'Rossi', color: '#d32626', css: '#ff4a4a' }, { name: 'Blu', color: '#1f5fd6', css: '#4f8dff' }];
const TEAM_SHADES = [['#c62828', '#e0512b', '#a51c30', '#ff6a3d'], ['#1e5fd1', '#2c84c9', '#283f9e', '#3a6fe0']];
export const KING_T = 45, KING_R = 9, WAVES = 6;

// per car (k = 0 is the player): team and colour
export function carSetup(game, k, nAI) {
  if (game.mode === 'squadre') { const team = k === 0 ? 0 : k <= Math.ceil(nAI / 2) ? 1 : 0; return { team, color: k === 0 ? null : TEAM_SHADES[team][k % 4] }; }
  return {};
}

export function setup(game) {
  const m = game.mode, T = game.terrain;
  if (m === 'squadre') { game.feed(`<i style="background:${TEAM[0].css}"></i><b>Rossi</b><u>⚔</u><i style="background:${TEAM[1].css}"></i><b>Blu</b>`); }
  if (m === 're') {
    // the crown: a glowing ring on the ground at the centre of the arena
    const ring = new THREE.Mesh(new THREE.RingGeometry(KING_R - 0.6, KING_R, 64).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffcf3a, transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
    const disc = new THREE.Mesh(new THREE.CircleGeometry(KING_R - 0.6, 64).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffcf3a, transparent: true, opacity: 0.12, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
    const y = T.heightAt(T.cx, T.cz) + 0.06; ring.position.set(T.cx, y, T.cz); disc.position.set(T.cx, y, T.cz); game.scene.add(ring); game.scene.add(disc);
    game.king = { ring, disc, holder: null, t: 0 };
    for (const c of game.cars) c.crown = 0;
  }
  if (m === 'ondate') {
    game.wave = { n: 0, next: 2.5, cleared: 0 };
    for (const c of game.cars) if (!c.isPlayer) bench(game, c);
  }
  if (m === 'distruzione') { game.smashBonus = 0; }
  if (m === 'scuola') schoolSetup(game);
}

// ---- Scuola guida (v8): a 60-second first-run lesson in the arena. Five steps, each ticked off in turn:
// throttle, steering, nitro, reposition, ramming the training dummy for score.
const SCHOOL = [
  { id: 'gas', t: 'GAS', kb: 'Tieni premuto W (o ↑) e raggiungi l’anello verde', pad: 'Grilletto destro (RT) e vai all’anello verde', touch: 'Tieni il pedale destro e vai all’anello verde' },
  { id: 'sterzo', t: 'STERZO', kb: 'Gira con A / D (o ← →) fino al secondo anello', pad: 'Stick sinistro: curva fino al secondo anello', touch: 'Tocca a sinistra o a destra per curvare fino al secondo anello' },
  { id: 'nitro', t: 'NITRO', kb: 'Premi Shift mentre acceleri: il nitro ti spara avanti', pad: 'Tieni A mentre acceleri: il nitro ti spara avanti', touch: 'Tieni il pulsante NITRO mentre acceleri' },
  { id: 'riposiziona', t: 'RIPOSIZIONA', kb: 'Premi R: l’auto torna in piedi in un punto libero', pad: 'Premi Y: l’auto torna in piedi in un punto libero', touch: 'Tocca il pulsante RIPOSIZIONA' },
  { id: 'sperona', t: 'SPERONA', kb: 'Lancia il muso contro il manichino arancione: ogni botto vale Punti Scontro', pad: 'Lancia il muso contro il manichino arancione: ogni botto vale Punti Scontro', touch: 'Lancia il muso contro il manichino arancione: ogni botto vale Punti Scontro' },
];
export const schoolSteps = (game) => SCHOOL.map((s) => ({ id: s.id, t: s.t, hint: game.touch ? s.touch : game.pad ? s.pad : s.kb }));
function schoolRing(game, x, z, color) {
  const T = game.terrain, y = T.heightAt(x, z) + 0.08;
  const ring = new THREE.Mesh(new THREE.RingGeometry(4.2, 5.2, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(4.6, 4.6, 30, 32, 1, true), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.14, depthWrite: false, side: THREE.DoubleSide }));
  ring.position.set(x, y, z); beam.position.set(x, y + 15, z); ring.visible = beam.visible = false; game.scene.add(ring); game.scene.add(beam);
  return { x, z, ring, beam };
}
function schoolSetup(game) {
  const T = game.terrain, P = game.player, p = P.body.translation(), q = P.body.rotation();
  const f = new THREE.Vector3(1, 0, 0).applyQuaternion(new THREE.Quaternion(q.x, q.y, q.z, q.w)); f.y = 0; f.normalize();
  const R = game.track.R, c = { x: T.cx, z: T.cz }, inside = (x, z) => Math.hypot(x - c.x, z - c.z) < R * 0.78;
  // ring 1 straight ahead (towards the middle of the arena), ring 2 off to the side, the dummy on the far side
  let ax = p.x + f.x * 34, az = p.z + f.z * 34; if (!inside(ax, az)) { ax = c.x + (ax - c.x) * 0.5; az = c.z + (az - c.z) * 0.5; }
  const sides = [[-f.z, f.x], [f.z, -f.x]].map(([sx, sz]) => [ax + sx * 30, az + sz * 30]).sort((a, b) => Math.hypot(a[0] - c.x, a[1] - c.z) - Math.hypot(b[0] - c.x, b[1] - c.z));
  const [bx, bz] = sides[0];
  const dx = c.x - (bx - c.x) * 0.45, dz = c.z - (bz - c.z) * 0.45;
  const dummy = game.cars.find((k) => !k.isPlayer);
  if (dummy) {
    dummy.dummy = true; dummy.name = 'Manichino'; dummy.hp = 100; dummy.ai = null;
    dummy.body.setTranslation({ x: dx, y: T.heightAt(dx, dz) + 0.8, z: dz }, true); dummy.body.setRotation(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI * 0.5), true);
  }
  game.school = { step: 0, t0: 0, rings: [schoolRing(game, ax, az, 0x3ddc84), schoolRing(game, bx, bz, 0x4fb3ff)], dummy, boostT: 0, resp0: 0, score0: 0, dmg0: 0, doneAt: null };
  game.school.rings[0].ring.visible = game.school.rings[0].beam.visible = true;
}
function schoolAdvance(game) {
  const S = game.school, P = game.player; S.step++; S.t0 = game.time; game.snd?.horn?.();
  for (const r of S.rings) r.ring.visible = r.beam.visible = false;
  if (S.step === 1) S.rings[1].ring.visible = S.rings[1].beam.visible = true;
  if (S.step === 2) { P.nitro = 100; S.boostT = 0; }
  if (S.step === 3) { S.resp0 = game.simStats.respawn; }
  if (S.step === 4) { S.score0 = P.score || 0; S.dmg0 = S.dummy ? 100 - S.dummy.hp : 0; if (S.dummy) S.dummy.hp = 100; }
  if (S.step >= SCUOLA_STEPS) { S.doneAt = game.time + 2.4; game.message('PATENTE CONSEGNATA!', 'big', 'sei pronto per la carriera'); game.callout('PATENTE!', 'gold'); }
  else { const n = schoolSteps(game)[S.step]; game.message(`PASSO ${S.step + 1}/${SCUOLA_STEPS} · ${n.t}`, 'bonus', n.hint); }
}
function schoolTick(game, dt) {
  const S = game.school, P = game.player; if (!S) return;
  if (P.hp < 55) P.hp = 100; P.out = false;
  if (!S.intro) { S.intro = 1; const n = schoolSteps(game)[0]; game.message(`PASSO 1/${SCUOLA_STEPS} · ${n.t}`, 'bonus', n.hint); }
  for (const r of S.rings) if (r.ring.visible) { const k = 1 + 0.05 * Math.sin(game.time * 5); r.ring.scale.set(k, k, k); }
  const p = P.body.translation(), sp = P.dyn?.speed || 0;
  const near = (r) => Math.hypot(p.x - r.x, p.z - r.z) < 5.4;
  if (S.step === 0 && near(S.rings[0])) schoolAdvance(game);
  else if (S.step === 1 && near(S.rings[1])) schoolAdvance(game);
  else if (S.step === 2) { if (P.boost && sp > 16) S.boostT += dt; else if (!P.boost) S.boostT = Math.max(0, S.boostT - dt * 0.5); P.nitro = Math.max(P.nitro, 40); if (S.boostT > 1.1) schoolAdvance(game); }
  else if (S.step === 3 && game.simStats.respawn > S.resp0) { P.hp = 100; schoolAdvance(game); }
  else if (S.step === 4 && S.dummy) { const hurt = 100 - S.dummy.hp - S.dmg0, gain = (P.score || 0) - S.score0; if (S.dummy.hp < 35 && !S.dummy.out) S.dummy.hp = 100; if (hurt >= 25 || gain >= 60) schoolAdvance(game); }
  if (S.doneAt != null && game.time >= S.doneAt) { game.finishOrder = game.standings(); game.finish(); }
  else if (game.time > 200) { game.message('Tempo scaduto: riprova quando vuoi', 'info'); game.finishOrder = game.standings(); game.finish(); }
}

function bench(game, c) { c.out = true; c.removed = true; c.benched = true; c.mesh.visible = false; c.body.setEnabled?.(false); }
function unbench(game, c, wave) {
  const T = game.terrain, tr = game.track, a = Math.random() * Math.PI * 2, r = tr.R * 0.82;
  c.benched = false; c.removed = false; c.out = false; c.hp = Math.min(100, 40 + wave * 10); // early waves are already battered: they fall quickly, later ones are fresh
  c.zoneDmg = null; c.heat = 0; c.hotT = 0; c.fireT = 0; c.burnT = 0; c.outT = 0;
  for (const w of c.mesh.userData.wheels) { w.userData.bent = 0; w.userData.toe = 0; w.rotation.x = 0; }
  game.repairWheels(c); c.body.setEnabled?.(true); c.mesh.visible = true;
  c.body.setTranslation({ x: T.cx + Math.cos(a) * r, y: T.heightAt(T.cx + Math.cos(a) * r, T.cz + Math.sin(a) * r) + 0.8, z: T.cz + Math.sin(a) * r }, true);
  c.body.setRotation(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -(a + Math.PI)), true); c.body.setLinvel({ x: 0, y: 0, z: 0 }, true); c.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
  c.nitro = 40 + wave * 8; c.paceMul = 1 + wave * 0.01;
  if (c.ai) { c.ai.pers = 'aggressivo'; c.ai.grudge = game.player; c.ai.grudgeT = 1e9; c.ai.mode = 'hunt'; c.ai.target = game.player; c.ai.P = { ...c.ai.P, ram: 1, aggr: 0.9 + wave * 0.05 }; }
  game.setGhost(c, 1.5);
}

// called every frame while racing; returns true when it handled the end condition itself
export function tick(game, dt) {
  const m = game.mode; if (game.state !== 'race') return false;
  if (m === 'squadre') {
    const alive = [0, 1].map((t) => game.cars.filter((c) => c.team === t && !c.out).length);
    if (!alive[0] || !alive[1] || game.time > 240) { game.winTeam = alive[0] === alive[1] ? (teamHp(game, 0) >= teamHp(game, 1) ? 0 : 1) : alive[0] > alive[1] ? 0 : 1; game.finishOrder = game.standings(); game.finish(); }
    else if (game.player.out && !game.spectate) { game._specAt ??= game.time + 1.8; if (game.time >= game._specAt) game.startSpectate(game.arenaFocus(), 'DISTRUTTO'); }
    return true;
  }
  if (m === 're') {
    const K = game.king, T = game.terrain;
    const inside = game.cars.filter((c) => !c.out && Math.hypot(c.body.translation().x - T.cx, c.body.translation().z - T.cz) < KING_R);
    const holder = inside.length === 1 ? inside[0] : null;
    if (holder !== K.holder) { K.holder = holder; if (holder?.isPlayer) game.message('LA CORONA È TUA!', 'bonus', 'resta nel cerchio'); else if (holder && game.time > 2) game.feed(`<i style="background:${holder.color}"></i>${holder.isPlayer ? '<b>' : ''}${String(holder.name).replace(/[<>&]/g, '')}${holder.isPlayer ? '</b>' : ''}<u>♛</u><em>ha la corona</em>`); }
    if (holder) { holder.crown += dt; if (holder.isPlayer) { holder.score += dt * 20; holder.nitro = Math.min(100, holder.nitro + dt * 3); } }
    K.ring.material.color.set(holder ? holder.color : inside.length > 1 ? '#ff3b3b' : '#ffcf3a'); K.disc.material.opacity = 0.1 + (holder ? 0.12 + 0.06 * Math.sin(game.time * 6) : 0);
    const top = game.cars.reduce((a, b) => ((b.crown || 0) > (a.crown || 0) ? b : a));
    const alive = game.cars.filter((c) => !c.out);
    if ((top.crown || 0) >= KING_T || game.time > 180 || alive.length <= 1 || (game.player.out && game.time - (game.player.outT || 0) > 6)) { game.finishOrder = game.standings(); game.finish(); }
    return true;
  }
  if (m === 'ondate') {
    const W = game.wave, foes = game.cars.filter((c) => !c.isPlayer && !c.benched);
    if (game.player.out) { if (!W.over) { W.over = true; W.overT = game.time + 2.2; game.message(`Resistito a ${W.cleared} ondat${W.cleared === 1 ? 'a' : 'e'}`, 'wreck'); } else if (game.time >= W.overT) { game.finishOrder = game.standings(); game.finish(); } return true; } // game time, not a wall-clock timer: pausing no longer ends the run
    if (W.n > 0 && W.next == null && foes.every((c) => c.out)) {
      W.cleared = W.n; game.player.hp = Math.min(100, game.player.hp + 25); game.player.nitro = Math.min(100, game.player.nitro + 40); game.player.score += 400 * W.n;
      if (W.n >= WAVES) { game.message('TUTTE LE ONDATE RESPINTE!', 'big'); game.callout('IMBATTIBILE!', 'gold'); game.finishOrder = game.standings(); game.finish(); return true; }
      game.message(`ONDATA ${W.n} RESPINTA!`, 'big', '+25% telaio · +40 nitro'); game.callout(`ONDATA ${W.n} OK`, 'gold'); W.next = 3.5;
      for (const c of foes) { bench(game, c); }
    }
    if (W.next != null) { W.next -= dt; if (W.next <= 0) { W.next = null; W.n++; const n = Math.min(game.cars.length - 1, 1 + W.n); const pool = game.cars.filter((c) => !c.isPlayer).slice(0, n); for (const c of pool) unbench(game, c, W.n); game.message(`ONDATA ${W.n}`, 'big', `${n} demolitori in arrivo`); game.snd?.horn(); } }
    if (game.time > 360) { game.finishOrder = game.standings(); game.finish(); }
    return true;
  }
  if (m === 'scuola') { schoolTick(game, dt); return true; }
  if (m === 'parco') return true; // no end: the pause menu ends the session
  return false;
}
function teamHp(game, t) { return game.cars.filter((c) => c.team === t && !c.out).reduce((s, c) => s + c.hp, 0); }

export function standings(game) {
  const m = game.mode, cars = game.cars.filter((c) => !c.benched || c.isPlayer);
  if (m === 'squadre') { const wt = game.winTeam ?? (teamHp(game, 0) >= teamHp(game, 1) ? 0 : 1); return cars.slice().sort((a, b) => ((a.team === wt ? 0 : 1) - (b.team === wt ? 0 : 1)) || (a.out - b.out) || ((b.kills || 0) - (a.kills || 0)) || b.hp - a.hp); }
  if (m === 're') return cars.slice().sort((a, b) => (b.crown || 0) - (a.crown || 0) || (a.out - b.out) || b.hp - a.hp);
  if (m === 'ondate' || m === 'parco' || m === 'distruzione' || m === 'scuola') return [game.player, ...cars.filter((c) => !c.isPlayer).sort((a, b) => (a.out - b.out) || b.hp - a.hp)];
  return null;
}

export function result(game, r) {
  const m = game.mode, P = game.player;
  if (m === 'squadre') { r.teamWon = P.team === game.winTeam; r.alive = !P.out; r.winTeam = TEAM[game.winTeam ?? 0].name; r.pos = r.teamWon ? 1 : 2; }
  if (m === 're') { r.crown = Math.round((P.crown || 0) * 10) / 10; }
  if (m === 'ondate') { r.waves = game.wave.cleared; r.pos = 1; }
  if (m === 'distruzione') { r.rawTime = r.time; r.smash = game.smashBonus || 0; if (r.time) r.time = Math.max(1, Math.round((r.time - r.smash) * 100) / 100); r.pos = 1; }
  if (m === 'parco') { r.pos = 1; }
  if (m === 'scuola') { r.pos = 1; r.steps = game.school?.step || 0; }
}

export function panel(game) {
  const m = game.mode, P = game.player;
  const f = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
  if (m === 'squadre') { const a = [0, 1].map((t) => game.cars.filter((c) => c.team === t && !c.out).length), n = [0, 1].map((t) => game.cars.filter((c) => c.team === t).length); return `<div class="dzx-mh">Derby a squadre · sei dei <b style="color:${TEAM[P.team ?? 0].css}">${TEAM[P.team ?? 0].name}</b></div><div class="dzx-teams"><span style="--tc:${TEAM[0].css}">ROSSI ${a[0]}/${n[0]}</span><span style="--tc:${TEAM[1].css}">BLU ${a[1]}/${n[1]}</span></div>`; }
  if (m === 're') { const K = game.king, top = game.standings().slice(0, 3); return `<div class="dzx-mh">Re della collina · ${K.holder ? `corona a <b>${K.holder.isPlayer ? 'TE' : K.holder.name}</b>` : 'cerchio libero'} · servono ${KING_T} s</div><div class="dzx-crown">${top.map((c) => `<span class="${c.isPlayer ? 'me' : ''}"><i style="background:${c.color}"></i>${c.isPlayer ? 'Tu' : c.name.split(' ')[0]} <b>${(c.crown || 0).toFixed(1).replace('.', ',')}</b></span>`).join('')}</div><div class="dzx-hunt"><i style="width:${Math.min(100, (P.crown || 0) / KING_T * 100)}%"></i></div>`; }
  if (m === 'ondate') { const W = game.wave, left = game.cars.filter((c) => !c.isPlayer && !c.benched && !c.out).length; return `<div class="dzx-mh">Sopravvivenza · ondata <b>${Math.max(1, W.n)}/${WAVES}</b> · ${W.next != null ? `prossima tra ${Math.max(0, W.next).toFixed(0)} s` : `${left} demolitori rimasti`}</div><div class="dzx-tg">${[2, 4, 6].map((k, i) => `<span class="m${i + 1} ${W.cleared >= k ? 'got' : ''}"><i></i>${k} ondate</span>`).join('')}</div>`; }
  if (m === 'distruzione') { const cur = game.state === 'countdown' ? 0 : game.time; const adj = Math.max(0, cur - (game.smashBonus || 0)); return `<div class="dzx-mh">Demolizione a tempo · tempo netto <b>${f(adj)}</b> · bonus distruzione −${(game.smashBonus || 0).toFixed(1).replace('.', ',')} s</div><div class="dzx-tg">${[2, 1, 0].map((k, i) => `<span class="m${3 - i} ${adj > game.targets[k] ? 'gone' : ''}"><i></i>${f(game.targets[k])}</span>`).join('')}</div>`; }
  if (m === 'scuola' && game.school) { const S = game.school, st = schoolSteps(game), cur = st[Math.min(S.step, st.length - 1)]; return `<div class="dzx-mh">Scuola guida · passo <b>${Math.min(S.step + 1, SCUOLA_STEPS)}/${SCUOLA_STEPS}</b></div><div class="dzx-sch">${st.map((x, i) => `<span class="${i < S.step ? 'ok' : i === S.step ? 'cur' : ''}"><i>${i < S.step ? '✓' : i + 1}</i>${x.t}</span>`).join('')}</div>${S.step < SCUOLA_STEPS ? `<div class="dzx-schhint"><b>${cur.t}</b> ${cur.hint}</div>` : ''}`; }
  if (m === 'parco') return `<div class="dzx-mh">Parco giochi · giro libero · migliore salto <b>${Math.round(game.maxJump || 0)} m</b> · giri della morte <b>${game.loops || 0}</b></div>`;
  return '';
}

// AI hooks (derby arena): whom may this car attack, and where should it be?
export function canTarget(game, car, o) { return !(game.mode === 'squadre' && car.team === o.team) && !o.benched; }
export function arenaGoal(game, car) {
  if (game.mode === 're') {
    const K = game.king, T = game.terrain;
    if (K.holder && K.holder !== car) return { target: K.holder, attack: true };
    if (K.holder === car) return { x: T.cx, z: T.cz, orbit: 4, slow: true };
    return { x: T.cx, z: T.cz };
  }
  if (game.mode === 'ondate' && !game.player.out && !car.isPlayer) return { target: game.player, attack: true };
  return null;
}
