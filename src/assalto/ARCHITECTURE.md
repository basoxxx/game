# Assalto Baso — architecture

An original first-person tactical shooter, Volpi vs Corvi, non-gory. It is vanilla JS + three.js and is loaded lazily by `src/screens/assalto.js`.

## Files

| File | Role |
|---|---|
| `sim.js` | Deterministic 60 Hz simulation. No DOM, no three.js. Covers players, weapons, grenades, smoke, hits and lag compensation. Also `snapshot()` / `applySnapshot()`. |
| `world.js` | Static collision and rays. Holds the boxes in an xz grid, the optional terrain heightfield, water level, doors and active boxes. |
| `maps.js` | Maps as data, plus `makeTerrain()` and `registerMap()`. |
| `nav.js` | Nav graph built from the boxes, with A* and flow fields. Used by bots and zombies. |
| `bots.js` | Bots fill the same input record a human does. |
| `meta.js` | Shared data: weapons, the `MODES` menu entries, map names, XP, daily spec, PRNG. |
| `modes/` | Mode registry (`index.js`) plus one module per mode. A mode may have a `*-view.js` plugin. |
| `vehicles/base.js` | Entity / vehicle interface: `Entity`, `Vehicle`, `Entities`, `registerVehicle`. A stub; no vehicle ships yet. |
| `view.js` | three.js view. It only reads the sim. Its plugins are `view.plugins` ← `def.view()`. |
| `render/pipeline.js` | The "DLSS-like" pipeline, reusable on any scene/camera (details below). |
| `game.js` | A live match. Runs the sim accumulator, view, HUD, input, sound, pause and the end of the match. |
| `hud.js` | DOM HUD. Mode hooks fill its panel, prompt, tags, radar and banners. |
| `input.js` | Keyboard/mouse, gamepad and touch → input record. |
| `online.js` | Host-authoritative online play (`AsHost` / `AsGuest`) over `src/net/room.js`. |
| `sound.js` | Turns sim events into sounds. |
| `store.js` | Persistent progress and options. |
| `models.js` | Procedural models. |
| `melee/` | Shared melee core (blades, guard, parry, stamina, throwables, lock-on, bots, camera, view). See **Melee** below. |
| `modes/menu.js`, `packs.js` | Menu packs: a group of modes behind one menu card (see **Add a mode pack**). `packs.js` imports each pack's menu module. |
| `ninja/` | The Ninja pack: `maps.js` (Dojo del Pino, Villaggio dei Tetti), `stealth.js` (light, shadow, sight cones, hearing, memory), `modes.js` (Ombre, Infiltrazione, Duello al dojo, lessons), `menu.js` (the card). |
| `samurai/` | The Samurai pack. `maps.js` holds Tempio della Gru, Foresta di Bambù and Castello dell'Airone (gates are door boxes; `map.siege`, `map.ronin`). `modes.js` holds Duello d'onore, Assedio al castello, Ronin and Samurai contro ninja. `menu.js` builds the card. There is no horseback: the mount module (`creatures/`) was not on the base branch. |

**Render pipeline tiers.** Choose a tier with `new Pipeline(renderer, { tier, sr })`, then call `setScene` / `addOverlay` / `resize` / `render(dt)`.

| Tier | What it does |
|---|---|
| High | Internal resolution 0.5–0.77 (dynamic), TAA with jitter, GTAO, bloom, ACES, then a CAS-like sharpen and upsample, grade and grain. |
| Medium | FXAA, sharpen and grade. |
| Low | Direct render with ACES. |

## Sim / view split

- **Sim (authoritative).** `S.step(DT, inputs)` advances one tick. The view, HUD and sound only read `S` and drain `S.ev`, the event list (`{k:'shot'|'hit'|'kill'|...}`).
- **Determinism.** Randomness comes only from `S.rng`. Nothing reads the wall clock. `S.hash()` checks determinism in tests.
- **Bots.** Bots run inside the sim, so an online host runs them unchanged.

## Add a mode

1. **Create `modes/<id>.js`.** It exports `{ id, name, desc, setup(S), rules, bots?, hud?, net?, view? }`:
   - `rules` holds the sim hooks. The required ones are `init`, `tick`, `spawn`, `respawn`, `onKill` and `result`. All optional hooks are listed in the header of `modes/index.js`.
   - `bots` is `{ goal, enemies }`.
   - `hud` is `{ intro, prompt, panel, tags, radar, event }`.
   - `net` is `{ snap(S), apply(S, d) }`, for extra state in the snapshots.
   - `view` is `() => import('./<id>-view.js')`. That module exports `attach(view, S) → { update, onEvent, dispose }`.
   - Extra targets go in `S.hittables.push({ ray, damage, blast })`. See `horde()` in `zombi.js`.
2. **Register it.** Import it in `modes/index.js`, or call `registerMode(def)`.
3. **Add it to the menu.** Add a `MODES[id]` entry in `meta.js`. Add it to `MENU` / `NET_MODES` in `src/screens/assalto.js` if it is playable from the menu or online.

Hooks added by the alien modes (all optional): `rules.fragBoom(S, nade, owner) → true` replaces a frag's blast (the gravity grenade), `rules.thrust(S, p, inp, dt)` runs in `sim.move` before gravity (the jetpack; it runs on guests too, so prediction matches), `rules.noFigure(S, p)` makes the base view skip a player's figure so a plugin can draw it. A mode can set `def.coop` (HUD shows points, not frags) and `def.teamNames`; `def.hud.top` replaces the top bar. `S.grav` can be scaled in `init` (low gravity). Mode events relayed online must be in `NET_EV` (`online.js`): the alien modes use `{ k: 'al', t: ... }`.

Templates: `zombi.js` and `alieni.js` (co-op PvE with its own entities, view plugin and net hooks), `bomba.js` (rounds and economy), `dm.js` (the smallest).

### Add a mode pack

For a family of modes with its own card (Ninja, Samurai...), skip steps 3 above and register a pack instead:

1. Spread the sim modes into `MODE_DEFS` in `modes/index.js` (e.g. `...NINJA_MODES`).
2. Write `<pack>/menu.js`. It must stay light (no sim, no three.js) and call `registerPack({ id, icon, name, sub, info, modes, panel, run, net, results, record, achievements, hub })`. The shape is documented in `modes/menu.js`.
3. Import it in `src/assalto/packs.js`.

The menu splices one card per pack before "Allenamento". `panel(p, H)` builds the options with `H.pkSeg(title, key, list, cur)`, and the choices are saved in `p.pk['<pack>.<key>']`. `run` returns the match config. Modes with `net: true` join the online mode list, and `net()` returns the online config (`teams` gives a team per seat). `?mode=<sim mode id>` opens the pack with that mode chosen. The Baso Hub card lists `hub` entries and achievements.

## Add a map

1. Add a builder to `maps.js` that returns:

   ```js
   { id, W, D, boxes, spawns: [teamA[], teamB[]], ffa, sky, fog, sun, ground, sites?, night?, lights?, water?, terrain?, zombi? }
   ```

   - Boxes are `{ a:[x,y,z], b:[x,y,z], m: material, mask, see?, door? }`.
   - Then add it to `BUILD`, or call `registerMap(id, build)` from another package.
2. Add its name to `MAPS` (or `MODE_MAPS`) in `meta.js`.

**Large terrain.** Set `terrain: makeTerrain(w, d, res, (x, z) => h)`. The sim moves players and casts rays on it through `World.ground()`, and the view draws it as a single displaced mesh.

Current limits of large terrain:
- The nav graph stays box/flat based, so bots on rough terrain need a goal-based mode.
- View culling and shadows are tuned for arenas of about 100 m.

## Add an entity / vehicle

Subclass `Vehicle` from `vehicles/base.js`:
- `static kind`, `size`, `hp`, `armour`;
- `SEATS` (`[{ dx, dy, dz, role: 'drive'|'gun'|'passenger', camera: 'first'|'third' }]`);
- `NET`, the extra snapshot fields;
- `step(dt)`, `mapInput(seat, input)` and `camera(seat, yaw, pitch)`.

Then call `registerVehicle(Class)`.

Wire it into a mode:

| Mode hook | What to call |
|---|---|
| `init` | `S.ents = new Entities(S)`. This registers the hittable for shots and blasts. Then add the vehicles. |
| `tick` | `S.ents.step(dt)`. Each seat's last input is `p.inp`. |
| `use` | `S.ents.use(p)` to enter or leave. A seated player has `p.ride = { ent, k }`. |
| `speedMul` | Return 0 while `p.ride` is set. |
| `net` | `{ snap: (S) => S.ents.pack(), apply: (S, d) => S.ents.unpack(d) }`. |

Draw entities with a `def.view` plugin. While the local player rides, its camera comes from `ent.camera(...)`.

Entity events are `{ k: 'ent', what: 'enter'|'leave'|'destroyed', ... }`. They are already forwarded online.

## Melee

`melee/` is a shared hand-to-hand core. The ninja and samurai modes use it, and so can any later melee pack (vikings, knights, gladiators). It is deterministic sim code plus a client camera, a view plugin and a bot brain. It plugs in through the hooks below; nothing in `sim.js` knows about blades.

| File | Role |
|---|---|
| `melee/core.js` | The sim side: kits, weapons, projectiles, attacks, guard, parry, stamina, stagger, dodge, lock-on, takedowns, ninja movement, net snapshot. |
| `melee/modes.js` | Mode building blocks: `meleeDef(d)` (a full mode def), `teamRules(o)`, `duelRules(o)` (best of N), `mspawn`, HUD helpers (`teamTop`, `duelTop`, `duelEvent`, `meleePrompt`). |
| `melee/bot.js` | `meleeThink(S, p, brain, inp)`: the fighting brain on top of the base `Bot` (which still perceives, paths and follows the mode's goal). Difficulty table `MB`. |
| `melee/camera.js` | `meleeCamera`: over-the-shoulder third person (T toggles, remembered in `baso_assalto_cam3`) and lock-on easing of the local view. |
| `melee/view.js` | three.js plugin: fighters by style, weapons posed from `bladeAt`, trails, sparks, parries, projectiles, rope, lock marker, defeats (smoke for ninja, kneel + petals for the others), first-person blade, map `deco`, mode `markers`, the DOM overlay (stamina, weapons, guard/stance, incoming-blow arrows, counter cue). Sounds: `msfx` in `src/ui/audio.js`. |
| `melee/build.js` | Map helpers for box maps: walls with gaps, stairs, walkable tiered roofs, houses, sheds, lanterns, bamboo, trees, `MMATS` / `GROUNDS` materials, a seeded `mrng`. |

**Hooks it uses (small, additive).**

- `rules.weapon(S, p, inp, fireP, reloadP, nadeP, frozen)` → `true` skips the gun code; `rules.move(S, p, mx, mz, inp, jump)` → `true` means the hook moved the player.
- `def.bots.think(S, p, brain, inp)` runs after the base bot.
- `def.camera(S, who, cs, game, dt)` may move the camera and turn `game.yaw/pitch`.
- `def.figures === false` stops `view.js` drawing the default soldiers; `def.melee` turns on the melee input bits; `def.hud.wname(id)` and `def.hud.top(S, p)` name kill-feed weapons and fill the top bar.
- Maps may carry `mats`, `groundMat`, `hdri`, `deco` and `duel`.

**Input.** The record gains `x` (packed online as `a[8]`): `1` heavy (F, pad RB, touch ✦), `2` dodge (X, or jump while guarding), `4` lock-on (Z, middle click, R3). Light = fire, guard = aim (held), quick throw = grenade, ability = reload (ninja grapple; stance kits: next weapon), next = next weapon (stance kits: next stance), slots 1-4 pick weapons, use = takedown.

**Rules of a blow.** `resolve(blow, defender, o)` is pure and returns `miss | parry | block | break | hit`:

- Dodge frames → `miss`. From behind, or staggered → `hit`. A counter (`kind 'k'`) is unblockable.
- Free-line kits guard a line (left / top / right, chosen with A/D while guarding). Lights are blocked on any line unless `cfg.strict`. Heavies need the right line.
- A guard raised at most `MCFG.parry` (0.2 s) before the impact is a perfect parry: the attacker staggers and the defender gets `MCFG.kiaiWin` to counter (the next attack is a fast unblockable "kiai").
- Stance kits (`kit.stances`) guard with their stance (alto / medio / basso) without holding anything; switching into the line at the last moment parries. The stance that beats the defender's (`BEATS`) hits harder. `CROSS` maps lines between free-line and stance kits.
- Stamina pays for attacks, blocks, dodges and sprinting; at zero the fighter is exhausted (`ex`) and guards break.

**Hits.** The blade is the segment hilt → tip from `bladeAt(p, u)`, swept through the active phase in 3 sub-steps per tick. Each sub-step is tested against the target capsules (lag-rewound with `p.hist` like hitscan) and against `S.hittables` by a ray. A wall right in front at the start of the swing clangs. Projectiles (`S.mel.proj`) are stepped in `rules.post`.

**Make a melee mode.**

```js
import { meleeDef, teamRules, teamTop } from '../melee/modes.js';
export default meleeDef({
  id: 'vichinghi', name: 'Vichinghi', desc: '...',
  rules: teamRules({ target: 20, kitFor: (S, p) => 'vichingo' }),   // or duelRules({ rounds: 3 }) or your own
  hud: { top: teamTop(['Lupi', 'Orsi']) },                          // + intro, panel, event...
  markers: (S, me) => [{ kind: 'zone', x, y, z, r, c, p }],         // drawn by melee/view.js
});
```

New gear goes in through `registerKit({ id, style, weapons, ammo, guard, stances?, jumps?, wallRun?, grapple?, speed, hp, kiai })`, `registerMeleeWeapon({ id, type: 'blade'|'bow'|'throw', reach, arc, thrust?, shield?, light, heavy, block })` and `registerProjectile`. A shield (`shield: true` on the guard weapon) widens the guard arc and enables the bash (heavy while guarding). A new look needs a style in `STYLE` / `drawFighter` in `melee/view.js`.

**Net.** `meleeNet` (the default `def.net`) sends each player's melee fields (`MF` in `core.js`: phase, timers, stamina, guard, stance, lock, hook...) plus ammo and the projectiles. Guests never run `meleeTick`: their actions come from the host. Guests do run the movement hook (dodges, wall-run, double jump, grapple pull), so their prediction matches. Melee events are `{ k: 'mel', t }` and are relayed (`'mel'` is in `NET_EV`).

**Tests.** `node tools/assalto-melee-test.mjs` covers the rules, the swept hits, parries, stances, throwables, takedowns, double jump, snapshots, determinism, bots-only duels and team matches, and a guest's blow over an in-memory room.

**Patterns in the packs.** Ninja and Samurai use these patterns. Copy them for new melee packs.

- **Breakable gates.** Gates are door boxes (`box(..., { door: id })`). A hittable (`S.hittables`) takes the blades and arrows. `world.setDoor(id, true)` opens a gate when it breaks. `S.doorClosed(id)` keeps bot paths off closed gates. The mode's `net.apply` re-opens gates on guests. See `samurai/modes.js` `gateHittable`.
- **Waves from a fixed pool of bot seats.** The enemies are bot players created up front, dead until the mode spawns them. `respawn` returns false, and the mode spawns them itself in `tick`. See Ronin, and the Infiltrazione guards.
- **Zones** (keep, exit) are `markers` of kind `zone` or `exit`. Their progress is state in `def.net`.
- **HUD hooks.** `hud.top` returns `[a, aSub, b, bSub, clock, clockSub]`. `hud.panel` adds a line under the bar on phones (`melee.css`).

## Drones (src/assalto/drones/)

A flying `Entity` with no seat is a remotely piloted drone: the owner's body stays where it is (`p.pilot` = entity id, so `S.frozen(p)` is true and the body is vulnerable) and the owner's input record steers the drone (`DroneSys.input`). `S.drones` (a `DroneSys`) exists when the match has `gadgets: true` or the mode def has `drones: true`.

| File | Role |
| --- | --- |
| `config.js` | `DCFG` per drone kind (recon, fpv, striker, racer, uav, jammer, relay), gadgets, UAV reward, fleet of Guerra di droni. |
| `entities.js` | `Drone` base (`step`, `control`, battery, link, collisions, `detonate`) and the subclasses, registered as `dr_<id>`; `DroneSet` (an `Entities`). |
| `system.js` | `DroneSys`: gadgets (F uses/recalls, T cycles), spotting marks per side, jamming, UAV reward, camera, HUD data, snapshot `D`, guest prediction (`predict` / `own` / `settle`). |
| `bot.js` | Bot flying (`fly`, `botDrone`): recon scouting, FPV strikes, EMP use. |
| `view.js`, `hud.js`, `sound.js`, `drones.css`, `menu.js` | Three.js plugin, DOM overlay, sound mapping, styles, menu pieces. |
| `courses.js` | Pilota di droni courses (rings, medals, `prepare`). |

Mode hooks used by drone modes (`modes/droni.js`, `modes/pilota.js`): `rules.droneInput(S, p, inp, g1, g2)`, `droneStep`, `droneEnd(S, e, by)`, `dronePack` / `droneUnpack` (mode state riding in the snapshot `D.m`), `droneBot(S, p, inp)`, `noGadgets`, and the HUD hook `top`. Online, the host simulates every drone; the guest predicts only its own (`AsGuest.predict` and the `own`/`settle` pair around `applySnapshot`) and eases the correction in the camera.
Tests: `tools/assalto-droni-test.mjs` (node) and `tools/assalto-droni-e2e.mjs` (Playwright, 2-page online).

## Net snapshot fields

`S.snapshot()` is sent at 20 Hz and is about 1 kB.

| Field | Contents |
|---|---|
| `n` | tick |
| `t` | time |
| `st` / `sT` | state and its timer |
| `sc` | score |
| `P[i]` | `[PF values, flags, guns [[id, mag, res, r]×3], perks]` |
| `G` | mode globals listed in `GF`: round, roundT, atk, liveAt, bomb, lossStreak, target, timeLimit, half |
| `N` | grenades |
| `K` | smoke |
| `M` | `def.net.snap(S)` |

- **PF (player fields).** Position, velocity, aim, crouch, hp/armour, score counters, timers, credits/pts, downT and zk.
- **Flags.** alive, down, bomb, ground, ads, sprint, firing, smoke and bot.
- **Guest prediction.** The guest predicts its own `PKEEP` fields: yaw, pitch, reloadT, switchT, recoil and cur.
- **Events.** Events in `NET_EV` (`online.js`) are relayed to guests. Add a new event kind there.

## Tests to copy

| Test | What it covers | How to run |
|---|---|---|
| `tools/assalto-test.mjs` | Node unit/sim tests: movement, weapons, modes, bots finishing matches, determinism, online over an in-memory room, zombie mode, extensions. Copy a `section(...)` block. | `node tools/assalto-test.mjs` |
| `tools/assalto-e2e.mjs` | Playwright on a built preview: every menu mode on desktop and phone landscape. | `node tools/assalto-e2e.mjs <url> <outDir>` |
| `tools/assalto-net-e2e.mjs` | Two browser pages playing online. | `node tools/assalto-net-e2e.mjs <url>` |
| `tools/assalto-zombi-e2e.mjs` | Template for a mode with a view plugin and online co-op. | `node tools/assalto-zombi-e2e.mjs <url> <outDir>` |
| `tools/assalto-melee-test.mjs` | The melee core: rules of a blow, swept hits, stances, throwables, bots-only duels, online. | `node tools/assalto-melee-test.mjs` |
| `tools/assalto-ninja-test.mjs` | The Ninja pack: maps (free spawns, nav paths to every scroll and patrol leg), stealth rules, grapple / wall-run / double jump, Infiltrazione (scrolls, the guard's call and the gong, lives, escape), Ombre, lessons, bots-only matches, menu and online configs. | `node tools/assalto-ninja-test.mjs` |
| `tools/assalto-ninja-e2e.mjs` | Ninja in the browser (desktop and phone landscape): card, panel, Infiltrazione, Ombre, dojo, lessons, plus Infiltrazione online on two pages. | `node tools/assalto-ninja-e2e.mjs <url> <outDir>` |
| `tools/assalto-samurai-test.mjs` | The Samurai pack: maps and nav (closed gates block paths), stance/counter rules in the honour duel, duel scoring, siege objectives (gate damage, phases, keep capture, time), Ronin waves, bots-only matches, menu configs, an Assedio host + guest. | `node tools/assalto-samurai-test.mjs` |
| `tools/assalto-samurai-e2e.mjs` | Samurai in the browser: card, siege, duel stance panel, Ronin, Samurai contro ninja, plus Ronin online on two pages. | `node tools/assalto-samurai-e2e.mjs <url> <outDir>` |
| `tools/assalto-shot.mjs` | Screenshots. | |

The e2e tests read the dev hook `window.__assalto` (`sim`, `game`, `step`, `render`, `hold`).
