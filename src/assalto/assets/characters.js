// Assalto Baso — animated soldier figures from the Quaternius Toon Shooter Game Kit (CC0), view only.
// One SkinnedMesh clone per drawn player (SkeletonUtils.clone), one AnimationMixer each, shared clips.
// The base view (view.js) calls figs.begin() / figs.draw(p, i, a, dt, sxz, sy) / figs.end(); draw() returns
// false when the player should keep the procedural instanced figure: beyond the skinned budget (nearest N
// within a distance, by tier / touch), before the models have loaded, or if loading failed.
// State machine: Idle / Idle_Shoot / Walk / Walk_Shoot / Run_Gun / Run_Shoot / Run / Duck / Jump / Jump_Idle
// / Death (non-gory: the figure then fades into the base view's beam of light). Team colour recolours the
// kit's Character_Main + Pants materials; the gun in hand is one of the kit's 14 hand weapons (others hidden).
import * as THREE from 'three';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { loadGLB, floatGeo } from './loader.js';

export const CHAR_FILES = ['chars/soldier.glb', 'chars/enemy.glb', 'chars/hazmat.glb'];
const HAND_WEAPONS = ['AK', 'SMG', 'Pistol', 'Revolver', 'Revolver_Small', 'Shotgun', 'Sniper', 'Sniper_2', 'RocketLauncher', 'GrenadeLauncher', 'ShortCannon', 'Knife_1', 'Knife_2', 'Shovel'];
// game weapon id -> kit hand weapon ('' = empty hands)
export const GUN_MAP = { vespa: 'Pistol', zanzara: 'SMG', grifone: 'AK', tuono: 'Shotgun', airone: 'Sniper', lama: 'Knife_1', nade: '', plasma: 'ShortCannon', raggio: 'Sniper_2', razzo: 'RocketLauncher', tagliola: '' };
const HEIGHT = 1.78;

// one draw per model part: the kit splits every part by material (body 5, head 3, guns 3-4 primitives), so the
// primitives of a node are merged into one mesh with the material colours as vertex colours. aTeam marks the
// recoloured materials (1 Character_Main, 2 Pants) and the metal ones (3); one material per figure (figMaterial)
const TEAM_MAT = { Character_Main: 1, Pants: 2, Grey: 3, DarkGrey: 3 };
function mergeNode(obj) {
  const meshes = obj.isMesh ? [obj] : obj.children.filter((c) => c.isMesh);
  if (!meshes.length || meshes.length !== (obj.isMesh ? 1 : obj.children.length)) return;
  const geos = meshes.map((m) => {
    const g = floatGeo(m.geometry), n = g.attributes.position.count, c = new Float32Array(n * 3), t = new Float32Array(n);
    const mc = m.material.color || new THREE.Color(1, 1, 1), vc = g.attributes.color, tm = TEAM_MAT[m.material.name] || 0;
    for (let i = 0; i < n; i++) {
      c[i * 3] = mc.r * (vc ? vc.getX(i) : 1); c[i * 3 + 1] = mc.g * (vc ? vc.getY(i) : 1); c[i * 3 + 2] = mc.b * (vc ? vc.getZ(i) : 1); t[i] = tm;
    }
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'skinIndex', 'skinWeight'].includes(k)) g.deleteAttribute(k);
    g.setAttribute('color', new THREE.BufferAttribute(c, 3)); g.setAttribute('aTeam', new THREE.BufferAttribute(t, 1));
    if (!g.index) g.setIndex([...Array(n).keys()]);
    g.clearGroups(); return g;
  });
  const geo = mergeGeometries(geos, false);
  if (!geo) return;
  const m0 = meshes[0], mat = new THREE.MeshStandardMaterial({ vertexColors: true });
  let out;
  if (m0.isSkinnedMesh) { out = new THREE.SkinnedMesh(geo, mat); out.bind(m0.skeleton, m0.bindMatrix); }
  else out = new THREE.Mesh(geo, mat);
  out.name = obj.name; out.userData.fig = true;
  if (obj.isMesh) {
    out.position.copy(obj.position); out.quaternion.copy(obj.quaternion); out.scale.copy(obj.scale);
    const par = obj.parent, k = par.children.indexOf(obj); par.children[k] = out; out.parent = par; obj.parent = null;
  } else { for (const m of meshes) obj.remove(m); obj.add(out); out.name = obj.name + '_m'; }
}
function figMaterial(team) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0, emissive: 0x000000 });
  const uTeam = { value: team.clone() };
  m.userData.uTeam = uTeam;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTeam = uTeam;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aTeam;\nvarying float vTeam;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTeam = aTeam;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uTeam;\nvarying float vTeam;')
      .replace('#include <color_fragment>', '#include <color_fragment>\nif (vTeam > 0.5 && vTeam < 2.5) diffuseColor.rgb = uTeam * (vTeam > 1.5 ? 0.38 : 0.9);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += uTeam * (0.05 + 0.55 * pow(1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0), 2.2));')   // a rim in the team colour: figures stand out from the background
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nif (vTeam > 2.5) metalnessFactor = 0.35;');
  };
  m.customProgramCacheKey = () => 'assalto-fig';
  return m;
}

// prepare one body template: merge the parts, scale to HEIGHT, list its weapon nodes
function template(gltf) {
  const root = gltf.scene;
  const nodes = new Set();
  root.traverse((o) => { if (!o.isMesh) return; const p = o.parent; nodes.add(p && !p.isBone && p !== root && p.children.every((c) => c.isMesh) ? p : o); });
  for (const n of nodes) mergeNode(n);
  root.updateMatrixWorld(true);
  const weapons = {};
  root.traverse((o) => { if (HAND_WEAPONS.includes(o.name)) { weapons[o.name] = o; o.visible = false; } });
  let head = null; root.traverse((o) => { if (o.isBone && o.name === 'Head') head = o; });
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root, true);
  const top = box.max.y - box.min.y;
  const h = head ? head.getWorldPosition(new THREE.Vector3()).y - box.min.y : top * 0.88;
  const scale = (HEIGHT * 0.88) / Math.max(1e-3, h);
  for (const w in weapons) weapons[w].visible = true;
  return { root, scale, y0: -box.min.y * scale };
}

export class Figures {
  constructor(view, S, bodies, o = {}) {
    this.view = view; this.S = S; this.bodies = bodies; this.clips = {};
    for (const c of bodies[0].gltf.animations) this.clips[c.name] = c;
    const touch = !!o.touch, tier = view.tier;
    this.budget = o.budget ?? (tier === 'high' ? (touch ? 10 : 18) : touch ? 7 : 10);
    this.maxD = o.maxD ?? (tier === 'high' ? 95 : 60);
    this.group = new THREE.Group(); view.scene.add(this.group);
    this.slots = []; this.allow = new Set(); this.drawn = new Set();
    this.shootT = new Float32Array(S.players.length);
    this.shadow = tier === 'high';
  }
  slot(i) {
    let s = this.slots[i];
    if (s) return s;
    const S = this.S, p = S.players[i], v = this.view;
    const bi = S.ffa ? i % this.bodies.length : (p.team & 1);
    const T = this.bodies[bi].tpl, root = SkeletonUtils.clone(T.root);
    const holder = new THREE.Group(); holder.add(root); root.scale.setScalar(T.scale); root.position.y = T.y0;
    const col = v.colors[i] || new THREE.Color('#ff7a2f'), mats = [], weapons = {};
    const fm = figMaterial(col); mats.push(fm);
    root.traverse((o) => {
      if (HAND_WEAPONS.includes(o.name)) weapons[o.name] = o;
      if (!o.isMesh) return;
      o.castShadow = this.shadow; o.frustumCulled = false;
      if (o.userData.fig) o.material = fm;
      else { const m = o.material.clone(); m.emissive = new THREE.Color(0, 0, 0); o.material = m; mats.push(m); }
    });
    let torso = null, neck = null; root.traverse((o) => { if (o.isBone && o.name === 'Torso') torso = o; if (o.isBone && o.name === 'Neck') neck = o; });
    const mixer = new THREE.AnimationMixer(root), actions = {};
    const clips = this.clipsFor(bi, root);
    for (const k in clips) actions[k] = mixer.clipAction(clips[k]);
    for (const k of ['Death', 'Duck', 'Jump', 'Jump_Land']) { const a = actions[k]; if (a) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; } }
    s = this.slots[i] = { holder, root, mixer, actions, cur: null, mats, weapons, gun: null, torso, neck, flash: 0, acc: 0, dead: false };
    holder.visible = false; this.group.add(holder);
    return s;
  }
  // the clips come from the first body; GLTFLoader de-duplicates node names per file ("Body" bone vs "Body" mesh
  // become "Body" / "Body_1" in file order), so re-point tracks whose node is missing in this body
  clipsFor(bi, root) {
    this._clips ||= [];
    if (this._clips[bi]) return this._clips[bi];
    const names = new Set(); root.traverse((o) => names.add(o.name));
    const bone = (n) => { const base = n.replace(/_\d+$/, ''); let hit = null; root.traverse((o) => { if (!hit && o.isBone && o.name.replace(/_\d+$/, '') === base) hit = o.name; }); return hit; };
    const out = {};
    for (const k in this.clips) {
      const c = this.clips[k];
      if (c.tracks.every((t) => names.has(t.name.split('.')[0]))) { out[k] = c; continue; }
      const cc = c.clone();
      cc.tracks = cc.tracks.filter((t) => { const [n, prop] = [t.name.slice(0, t.name.lastIndexOf('.')), t.name.slice(t.name.lastIndexOf('.'))]; if (names.has(n) && (n === bone(n))) return true; const b = bone(n); if (!b) return false; t.name = b + prop; return true; });
      out[k] = cc;
    }
    return (this._clips[bi] = out);
  }
  onEvent(e) {
    if (e.k === 'shot' && e.p >= 0 && e.p < this.shootT.length) this.shootT[e.p] = 0.45;
    if (e.k === 'hit' && e.v >= 0 && this.slots[e.v]) this.slots[e.v].flash = 0.14;
  }
  begin(cs) {
    // the skinned budget: the nearest players within maxD
    const S = this.S, list = [];
    for (const p of S.players) { if (!p.alive && !p.down && !(this.view.anim[p.i]?.dieT >= 0)) continue; const d = Math.hypot(p.x - cs.x, p.z - cs.z); if (d < this.maxD) list.push([d, p.i]); }
    list.sort((a, b) => a[0] - b[0]);
    this.allow.clear(); for (let k = 0; k < Math.min(this.budget, list.length); k++) this.allow.add(list[k][1]);
    this.drawn.clear();
  }
  draw(p, i, a, dt, sxz, sy) {
    if (!this.allow.has(i)) return false;
    const s = this.slot(i);
    this.drawn.add(i);
    const h = s.holder; h.visible = true;
    h.position.set(p.x, p.y, p.z); h.rotation.set(0, p.yaw + Math.PI, 0);
    h.scale.set(sxz, sy > 1 ? 1 : sy, sxz);
    // weapon in hand
    const wid = p.cur <= 2 ? p.guns[p.cur]?.id : p.cur === 3 ? 'lama' : 'nade';
    const gun = GUN_MAP[wid] ?? 'AK';
    if (gun !== s.gun) { for (const k in s.weapons) s.weapons[k].visible = k === gun; s.gun = gun; }
    // state
    const sp = Math.hypot(p.vx, p.vz), shoot = this.shootT[i] > 0, armed = gun && gun !== 'Knife_1';
    let st, ts = 1;
    if (!p.alive && !p.down) st = 'Death';
    else if (p.down) st = 'Duck';
    else if (!p.ground && !p.ride) st = p.vy > 1.5 ? 'Jump' : 'Jump_Idle';
    else if (p.cr > 0.5 || p.ride) st = sp > 0.6 && !p.ride ? 'Walk' : 'Duck', ts = st === 'Walk' ? 0.7 : 1;
    else if (sp < 0.45) st = shoot ? 'Idle_Shoot' : 'Idle';
    else if (sp < 4.4 && !p.sprint) { st = shoot ? 'Walk_Shoot' : 'Walk'; ts = Math.max(0.6, Math.min(1.6, sp / 2.6)); }
    else { st = shoot ? 'Run_Shoot' : armed ? 'Run_Gun' : 'Run'; ts = Math.max(0.8, Math.min(1.4, sp / 5.5)); }
    if (st === 'Death') ts = 1.35;
    const act = s.actions[st] || s.actions.Idle;
    if (s.cur !== act) {
      act.reset(); act.enabled = true; act.setEffectiveWeight(1);
      if (s.cur) { // keep locomotion phase when switching between walk and run cycles
        const loco = /^(Walk|Run)/;
        if (loco.test(s.cur.getClip().name) && loco.test(act.getClip().name)) act.time = (s.cur.time / s.cur.getClip().duration) * act.getClip().duration;
        act.crossFadeFrom(s.cur, st === 'Death' ? 0.08 : 0.16, false);
      }
      act.play(); s.cur = act;
    }
    act.timeScale = ts;
    // far figures animate at a lower rate
    s.acc += dt;
    const d = Math.hypot(p.x - this.view.camState.x, p.z - this.view.camState.z), step = d > 35 ? 1 / 20 : 0;
    if (s.acc >= step) {
      s.mixer.update(s.acc); s.acc = 0;
      // aim pitch on the upper body (on top of the clip pose)
      if (p.alive && s.torso) { s.torso.rotation.x += -p.pitch * 0.45; if (s.neck) s.neck.rotation.x += -p.pitch * 0.35; }
    }
    // hit flash and the tag-out glow
    s.flash = Math.max(0, s.flash - dt);
    const glow = !p.alive ? Math.min(1, Math.max(0, a.dieT) / 0.6) * 2.5 : s.flash > 0 ? 0.9 : 0;
    if (glow !== s.glow) { s.glow = glow; for (const m of s.mats) m.emissive.setScalar(glow * 0.6); }
    return true;
  }
  end(dt) {
    for (let i = 0; i < this.slots.length; i++) { const s = this.slots[i]; if (s && !this.drawn.has(i)) { s.holder.visible = false; s.cur?.stop(); s.cur = null; } }
    for (let i = 0; i < this.shootT.length; i++) this.shootT[i] = Math.max(0, this.shootT[i] - dt);
  }
  stats() { return { drawn: this.drawn.size, budget: this.budget, slots: this.slots.filter(Boolean).length }; }
  dispose() { this.view.scene.remove(this.group); for (const s of this.slots) s?.mixer.stopAllAction(); }
}

export async function loadFigures(view, S, o = {}) {
  const files = S.ffa ? CHAR_FILES : CHAR_FILES.slice(0, 2);
  const gl = await Promise.all(files.map(loadGLB));
  if (gl.some((g) => !g) || !gl[0].animations?.length) return null;
  const bodies = gl.map((g) => ({ gltf: g, tpl: template(g) }));
  return new Figures(view, S, bodies, o);
}
