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

Hooks added by the battle royale (`modes/royale.js`, code in `royale/`; all optional): `rules.locomotion(S, p, inp, jump) → true` moves a player itself for the tick (the plane, free fall and parachute; it runs in the guest's prediction too, phase changes only on the host), `rules.hidden(S, p)` hides a figure, `hud.radarZoom(S, p)` sets the minimap scale, `hud.color(S, i)` the player colours (duo teams). `def.net.send(H)` replaces the host's snapshot broadcast and `def.net.events(H, list)` the event broadcast: the royale sends each guest its own snapshot through `room.sendFastTo`, with far players (`INTEREST` = 300 m) left out and a bitmask of taken loot. Mode options travel in `o.ext` (`S.ext`: `duo`, `brSpeed`). `game.modal = true` keeps an overlay (the big map) from pausing when the pointer is released. A mode with its own menu panel, match config, online config, results and record adds an entry to `menu-ext.js` (see `royale/menu.js`) instead of editing `src/screens/assalto.js`.

Templates: `zombi.js` and `alieni.js` (co-op PvE with its own entities, view plugin and net hooks), `bomba.js` (rounds and economy), `dm.js` (the smallest).

## Add a map

1. Add a builder to `maps.js` that returns:

   ```js
   { id, W, D, boxes, spawns: [teamA[], teamB[]], ffa, sky, fog, sun, ground, sites?, night?, lights?, water?, terrain?, zombi? }
   ```

   - Boxes are `{ a:[x,y,z], b:[x,y,z], m: material, mask, see?, door? }`.
   - Then add it to `BUILD`, or call `registerMap(id, build)` from another package.
2. Add its name to `MAPS` (or `MODE_MAPS`) in `meta.js`.

**Large terrain.** Set `terrain: makeTerrain(w, d, res, (x, z) => h)`. The sim moves players and casts rays on it through `World.ground()`, and the view draws it as a single displaced mesh.

Large maps can also set:
- `navBuild: terrainNav(map)` (from `nav-terrain.js`): a coarse 4 m grid sampled from the heightfield plus fine 1 m cells in the `navFine` rectangles round buildings, same interface as `Nav`. `navFor` uses it.
- `mats` (extra box materials), `groundDef` (ground texture), `terrain.col` (per-sample ground colours), `far` (camera far plane), `paint(g, k)` (radar ground), `waterY`, and `view: () => import(...)`: a map view plugin, attached like a mode's (`attach(view, sim, game)`).

**Isola** (`maps/isola.js`, registered as `isola` when imported): the 1024 m island with beach, fields, town, hills and forest. Its `hooks` describe the airfield (runway), the harbour (pier, docks), the sea (shelf, deep water) and the reserved jungle / volcano area; `loot`, `places`, `props`, `rects` and `biomeAt(x, z)` are on the map data. `maps/isola-view.js` draws the props instanced with LOD (`propsLayer`) and the sea.

Bots on terrain maps want a goal-based mode; view shadows still follow the player within about 70 m.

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
| `tools/assalto-royale-test.mjs` | Isola, terrain nav, battle royale zone/loot/flight, bots-only matches end with one winner, interest management. | `node tools/assalto-royale-test.mjs` |
| `tools/assalto-royale-e2e.mjs` | Battle royale: menu, accelerated match, big map, results; two-page online check. | `node tools/assalto-royale-e2e.mjs <url> <outDir>` |
| `tools/assalto-shot.mjs` | Screenshots. | |

The e2e tests read the dev hook `window.__assalto` (`sim`, `game`, `step`, `render`, `hold`).
