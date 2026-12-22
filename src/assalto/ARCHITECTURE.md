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
| `vehicles/` | Vehicle framework: entities, seats, wheeled physics, mounted weapons, launcher and mines, bot driver, terrain nav, view/HUD helpers. See [Vehicles](#vehicles). |
| `view.js` | three.js view. It only reads the sim. Its plugins are `view.plugins` ← `def.view()`. |
| `dress.js` | `dressMap(view)`: view-only dressing of the box maps (container frames, house fronts, skyline), merged into two meshes, and the baked ground shade on the tiers without shadow maps. It adds no colliders: whatever must stop a bullet belongs in `maps.js`. |
| `render/pipeline.js` | The "DLSS-like" pipeline, reusable on any scene/camera (details below). |
| `game.js` | A live match. Runs the sim accumulator, view, HUD, input, sound, pause and the end of the match. |
| `hud.js` | DOM HUD. Mode hooks fill its panel, prompt, tags, radar and banners. |
| `input.js` | Keyboard/mouse, gamepad and touch → input record. |
| `online.js` | Host-authoritative online play (`AsHost` / `AsGuest`) over `src/net/room.js`. |
| `sound.js` | Turns sim events into sounds. |
| `store.js` | Persistent progress and options. |
| `models.js` | Procedural models. |
| `assets/` | Lazy CC0 asset layer (GLB soldiers, guns, island dressing, optional packs). See [CC0 assets](#cc0-assets-srcassaltoassets). |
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

Hooks added by the battle royale (`modes/royale.js`, code in `royale/`; all optional): `rules.locomotion(S, p, inp, jump) → true` moves a player itself for the tick (the plane, free fall and parachute; it runs in the guest's prediction too, phase changes only on the host), `rules.hidden(S, p)` hides a figure, `hud.radarZoom(S, p)` sets the minimap scale, `hud.color(S, i)` the player colours (duo teams). `def.net.send(H)` replaces the host's snapshot broadcast and `def.net.events(H, list)` the event broadcast: the royale sends each guest its own snapshot through `room.sendFastTo`, with far players (`INTEREST` = 300 m) left out and a bitmask of taken loot. Mode options travel in `o.ext` (`S.ext`: `duo`, `brSpeed`). `game.modal = true` keeps an overlay (the big map) from pausing when the pointer is released. A mode with its own menu panel, match config, online config, results and record adds an entry to `menu-ext.js` (see `royale/menu.js`) instead of editing `src/screens/assalto.js`.

Templates: `zombi.js` and `alieni.js` (co-op PvE with its own entities, view plugin and net hooks), `bomba.js` (rounds and economy), `dm.js` (the smallest).

### Add a mode pack

For a family of modes with its own card (Ninja, Samurai...), skip steps 3 above and register a pack instead:

1. Spread the sim modes into `MODE_DEFS` in `modes/index.js` (e.g. `...NINJA_MODES`).
2. Write `<pack>/menu.js`. It must stay light (no sim, no three.js) and call `registerPack({ id, icon, name, sub, info, modes, panel, run, net, results, record, achievements, hub })`. The shape is documented in `modes/menu.js`.
3. Import it in `src/assalto/packs.js`.

The menu splices one card per pack before "Allenamento". `panel(p, H)` builds the options with `H.pkSeg(title, key, list, cur)`, and the choices are saved in `p.pk['<pack>.<key>']`. `run` returns the match config. Modes with `net: true` join the online mode list, and `net()` returns the online config (`teams` gives a team per seat). `?mode=<sim mode id>` opens the pack with that mode chosen. The Baso Hub card lists `hub` entries and achievements.

### Weapon change (deathmatch modes)

`rules.canSwap(S)` + `rules.buy(S, p, id)` let a player change the main weapon with `inp.buy` (key B, or the button on the
exit screen). `modes/dm.js` applies it at once during warm-up and spawn protection, otherwise it stores it in `p.want`
and gives it on the next return. The daily challenge keeps its fixed weapon.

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
Current limits of large terrain:
- The box nav graph is too heavy on big terrain. Use `rules.nav = terrainNav` from `vehicles/terrainnav.js` (see Vehicles).
- View culling and shadows are tuned for arenas of about 100 m.

## Vehicles

Vehicles live in `vehicles/`, along with any other sim entity a player can ride or shoot (drones, turrets, mechs). Like the zombie horde, they are pure deterministic sim objects:
- the mode steps them;
- shots and blasts reach them through `S.hittables`;
- they travel online inside the mode's `net.snap` / `net.apply`;
- a view plugin draws them.

| File | Role |
|---|---|
| `vehicles/base.js` | `Entity` and `Vehicle` (seats, mounted guns, damage states, camera). `Entities`, the manager: step, riders, pads, rockets, mines, pickups, locks, hittable, pack/unpack and guest prediction. `VEHICLE_TYPES` / `registerVehicle`. |
| `vehicles/wheeled.js` | `Wheeled extends Vehicle`: wheeled physics on terrain. The base class for cars, trucks and armoured cars. |
| `vehicles/weapons.js` | `VWEAPONS` / `registerVWeapon`: mounted weapons (`mitragliera`) and slot-2 gear (the `razzo` launcher with lock-on, the `tagliola` anti-vehicle mine). |
| `vehicles/driver.js` | `BotDriver`: turns a goal into a driver's input record. |
| `vehicles/terrainnav.js` | `terrainNav(map, world)`: a coarse walk/drive grid for big terrain maps, where the box nav is far too heavy. |
| `vehicles/client.js` | The local player's side, called by game.js: camera-mode toggle, chase-camera recentre, aim convergence, engine sound and the seat camera. |
| `vehicles/view.js` | three.js plugin: `VEHICLE_MODELS` / `registerVehicleModel`. Draws poses, wheels, turrets, smoke/fire/wrecks, rockets, mines, pickups and pads. |
| `vehicles/hud.js` | Pure HUD helpers: `vehPrompt`, `vehPanel`, `vehTags`, `vehRadar`, `seatLabel`. |
| `vehicles/jeep.js`, `vehicles/blindo.js` | The Grillo (open four-seat jeep: three passengers shoot) and the Tasso (armoured car: hidden crew, a manned turret). |
| `vehicles/models.js` | Their three.js models (`MODELS`, seeding `VEHICLE_MODELS`) and the first-person models of the launcher and the mine. |

### Add a vehicle type

```js
import { Wheeled } from './wheeled.js';
import { registerVehicle } from './base.js';
export class Furgone extends Wheeled {
  static kind = 'furgone'; static NAME = 'Furgone';
  static size = [1.1, 2.2, 2.6];               // half x, height, half z (vehicle frame: x right, y up, z back)
  static hp = 600; static RESIST = { bullet: 0.3, blast: 1 };
  static MASS = 1.6;
  static WHEELS = { base: 3.2, track: 1.8, r: 0.45 };
  static ENGINE = { ...Wheeled.ENGINE, acc: 7, vmax: 18 };
  static CAM = { dist: 8, up: 2.6, near: 2 };
  static SEATS = [
    { dx: -0.45, dy: 1.2, dz: -0.9, role: 'drive', camera: 'third' },
    { dx: 0.45, dy: 1.2, dz: -0.9, role: 'passenger', shoot: true },
    { dx: 0, dy: 2.3, dz: 0.8, role: 'gun', weapon: 'mitragliera', mount: [0, 2.3, 0.8], arc: Math.PI },
  ];
}
registerVehicle(Furgone);
```

Then register a model for the view. Without one, the view draws a plain box on four wheels.

```js
import { registerVehicleModel } from './view.js';
registerVehicleModel('furgone', ({ THREE, cls, color, tier, rbox }) => ({ root, wheels: [FL, FR, RL, RR], turrets: { 2: { yaw, pitch } }, body: [materials], paint(hex) {} }));
```

A vehicle that is not wheeled (tracks, rotors, a hull on water, legs) extends `Vehicle` directly and implements the physics hook below. Keep the class (sim) and its model (view) in separate modules, because the sim must not import three.js. `jeep.js` / `blindo.js` (classes) and `models.js` (their models) are the worked examples.

**Class fields.**

| Field | Meaning |
|---|---|
| `kind`, `NAME` | Registry id and display name. |
| `size` | `[halfX, height, halfZ]`: the oriented hit box (`hitRay`). Also used for blast distance and collision. |
| `hp`, `RESIST` | Health, and the damage multipliers `{ bullet, blast }`. The blast weapons are the `BLAST` set: `frag`, `razzo`, `tagliola`, `veicolo`, `bomba`, `esplosivo`, `urto`. |
| `SEATS` | The seats (see below). |
| `NET` | Numeric fields carried online, in order. Extend it with `[...Vehicle.NET, 'myField']`. |
| `CAM` | Chase camera `{ dist, up, near }`. |
| `SMOKE`, `BURN`, `WRECK`, `CREW_DMG` | Damage-state thresholds and timings (see below). |
| `MASS`, `VMAX` | `MASS` sets how hard vehicles push each other. `VMAX` is the top speed used by the HUD, bots and sound. |

### Seats

`SEATS[k] = { dx, dy, dz, role, camera, shoot, hidden, weapon, mount, arc, name }`.

| Seat field | Meaning |
|---|---|
| `role` | `'drive'` (one per vehicle; its input moves the vehicle), `'gun'` (works the `weapon` mounted on the seat) or `'passenger'`. |
| `shoot: true` | A passenger may use its own weapons, but not grenades. Other seats cannot fire, aim down sights or reload personal weapons. |
| `hidden: true` | The rider is inside the hull: the sim's hitscan and `explode` skip it, and the view hides its figure. Only the vehicle's destruction (`CREW_DMG`) hurts it. |
| `camera` | The seat's default camera: `'third'` (chase) or `'first'`. |
| `weapon` / `mount` / `arc` | A `VWEAPONS` id, its pivot in the vehicle frame, and the max yaw off the hull (omit `arc` for 360°). |

How riding works:
- **Ride state.** A seated player has `p.ride = { ent, k, hidden }`. It is `p.ride`, not `p.seat`.
- **Movement.** The sim calls `S.ents.ride(p, inp)` instead of `move()`. The rider stays crouched on its seat, and keys 1-4 (slot) change seat. The returned input is filtered for the rider's own weapon.
- **Enter / leave.** `Entities.use(p)` runs on E, pad Y or the touch button "Sali/Scendi". It leaves the vehicle, or enters the closest vehicle within reach of its hull. `bestSeat` prefers drive, then gun, then passenger.
- **Teams.** A crew of another team keeps you out. A free vehicle takes the team of whoever gets in.
- **Leaving.** `leave` finds a free spot beside the hull.

### Mounted weapons

Register one with `registerVWeapon({ id, name, dmg, fall, head, ap, range, rate, spread, heat, cool, turn, pitch: [min, max], len, launch? })`.

`stepGuns` handles each mounted gun:
- **Aim.** It slews the gun towards the seat's aim at `turn` rad/s, within `arc` and `pitch`.
- **Fire.** It fires hitscan through `S.hitscan` from the muzzle (`mount` + `len`). Shot events carry `veh: id`, so the guest does not drop them as its own predicted shots.
- **Heat.** It builds heat with each shot. At 1 the gun overheats until it cools back to 0.
- **Projectiles.** With `launch(S, p, e, ox, oy, oz, g)` the gun fires a projectile instead. For homing rockets, call `S.ents.launch(owner, x, y, z, dx, dy, dz, { lock, w })`.

Weapon slot 2 holds gear, declared as `weapon: { slot: 2, mag, reserve, reload, launch(S, p) }`. Gear is also registered in `WEAPONS`, so the sim's weapon code reloads it, and `w.launch` replaces the hitscan in `AssaltoSim.fire`. Put gear on the map with `S.ents.addPickup({ kind, x, z, every })`.

- **Martello (`razzo`).** To lock a vehicle, aim down sights on an enemy vehicle for `lock.time` seconds, within `lock.cone` and `lock.range`. Locks are stored in `S.ents.locks`. `lockOf(p)` reads a lock, and `lockedBy(e)` drives the "Agganciato" warning. The rocket homes on the locked vehicle; without a lock it flies straight.
- **Tagliola (`tagliola`).** Placed at the feet and armed after 1.5 s. People walk over it safely; an enemy hull sets it off.

### Physics step hook

`step(dt)` is the only physics hook. It runs once per tick in `rules.post`, after the players have moved, so it uses the driver's input from the same tick. Before it, `mapInput(k, inp)` turns each seat's input record into controls:
- **Drive seat (default).** `throttle = mz`, `steer = -mx`, `brake = jump`, `boost = sprint`.
- **Gun seats.** Aim and fire.

Rules:
- **Determinism.** Randomness comes only from `S.rng`. Nothing reads the clock.
- **No tunneling.** Never move more than ~0.2 m per sub-step against the world. `Wheeled.step` splits the step to stay under that.
- **World queries.** Use `S.world.boxTop(x, z, top, r, mask)`, `ground`, `overlaps` and `raycast` for terrain and boxes.
- **Blasts.** Blasts call `impulse(dx, dz, power, spin)`.

`Wheeled` does the following per sub-step:
1. Four wheel rays go down to the heightfield and the walkable box tops (`STEPV`). They give the ground plane. The body eases to its pitch and roll ("suspension-ish").
2. Gravity pulls the body down, and the ground pushes it up; it is never below the ground. Hard landings hurt.
3. The engine force fades towards top speed, in the body frame. Brakes, reverse, rolling resistance, drag and the slope's pull also apply.
4. Steering uses a bicycle model with a speed-sensitive lock. Grip limits the yaw rate and the lateral speed, so the handbrake drifts.
5. Hull circles collide with the boxes. The vehicle slides along walls and takes crash damage above 9 m/s.
6. Flip-back: a vehicle on its side or roof rights itself after `FLIP_T` s, or after 1.2 s with the handbrake held.

### Camera modes

`camera(k, aimYaw, aimPitch, mode, out)` returns `{ x, y, z, yaw, pitch, fp, aim, first, px, py, pz }`. It reads the display state (`dx/dy/dz/dyaw + err`), never the raw sim state.

| `mode` | Camera |
|---|---|
| `'third'` | Orbits a pivot above the hull (a gunner orbits its turret). Free look with the mouse or stick. |
| `'first'` | At the seat, or at the weapon mount. |

`vehicles/client.js` adds the local player's behaviour:
- C (crouch, pad B) toggles the mode.
- The driver's chase camera swings back behind the vehicle after 0.8 s without looking around.
- The camera is pulled in front of walls and kept above the terrain.
- A gunner's aim converges on whatever the crosshair covers.

Override `camera` for cockpits, periscopes or a bomb sight.

### Damage, explosion, respawn pads

- **Smoke and fire.** Below `SMOKE` (0.5) of its health a vehicle smokes. Below `BURN` (0.25) it burns and loses 4.5% per second until it blows up. The last attacker gets the kill.
- **Destruction.** The crew leaves, and everyone still aboard takes `CREW_DMG`. An explosion (`S.explode`) hurts what is around. The killer scores the crew kills and a vehicle kill (`p.vkills`). The wreck stays for `WRECK` s, then is gone.
- **Other damage.** Running over enemies above 4 m/s hurts them (`'veicolo'`). Crashes hurt the vehicle (`'urto'`). Water drowns the engine.
- **No gore.** Damage shows only as smoke, fire, a charred hull and debris.
- **Pads.** `S.ents.addPad({ kind, team, x, z, yaw, delay = 25 })` spawns the vehicle now, and a fresh one `delay` s after it is destroyed. A vehicle abandoned more than 30 m from its pad for 60 s goes back to it.

Events:
- `{ k: 'ent', what, id, ... }`, where `what` is one of `'enter'`, `'leave'`, `'seat'`, `'destroyed'`, `'gone'`, `'respawn'`, `'crash'`, `'flip'`, `'launch'`, `'mine'`, `'lock'`, `'overheat'` or `'pickup'`.
- `hit` events with `v: -1, veh: id`, for the hit marker.

### Bots

- **Mode hooks.** `rules.vehicleGoal(S, p, e, brain) → { x, z, r, hold } | null` says where a bot driver goes. `rules.passengerOut(S, p, e, brain) → bool` says when a passenger gets out. To get a bot in, `bots.goal` returns a goal with `use: true` at the vehicle, as for any `use`. `rules.botTweak(S, brain, inp)` has the last word on the input, for example to switch to the launcher against vehicles.
- **Riding.** `Entities.botRide` runs first in `Bot.think` for a seated bot:
  - A driver gets `BotDriver.drive(e, goal, inp, p)`, which fills the input record.
  - Gunners and shooting passengers fall through to the usual brain, which aims and shoots.
  - Other passengers move to a free gun or to an empty driver seat.
  - Everyone bails out of a burning or overturned vehicle.
- **Driver interface.** `BotDriver(S).drive(vehicle, goal, inp, player)` fills `mz/mx/jump/sprint`. It plans on the `'drive'` layer of `S.nav` when there is one, then smooths the path. It slows into bends, feels ahead with whisker rays, reverses out when stuck and brakes on arrival. A flying or floating vehicle supplies its own driver with the same signature.
- **Nav on terrain.** `rules.nav = (S) => terrainNav(S.map, S.world)` replaces the box nav with a 3–6 m grid that has `walk` and `drive` layers. It has the interface `Bot.follow` uses (`n`, `x/y/z`, `nearest`, `path`), plus `clearLine` and `free`.

### Wire vehicles into a mode

| Hook | What to call |
|---|---|
| `rules.init` | `new Entities(S)`. This sets `S.ents` and registers the hittable. Then call `addPad(...)`, `add(new Kind(S, {...}))` and `addPickup(...)`. |
| `rules.post` | `S.ents.step(dt)`. |
| `rules.use` | `if (pressed) S.ents.use(p)`. |
| `rules.nav` | `terrainNav`, on big terrain maps. |
| `net` | `snap: (S) => ({ ..., e: S.ents.pack() })` and `apply: (S, d) => S.ents.unpack(d.e)`. |
| `hud` | `vehPanel`, `vehPrompt`, `vehTags` and `vehRadar` from `vehicles/hud.js`. |
| `view` | A plugin that calls `attach(view, S)` from `vehicles/view.js` and forwards `update` / `onEvent` / `dispose`. |

### Net snapshot fields and guest prediction

`S.ents.pack()` returns `{ V, R, M, P, L, D }`:

| Field | Contents |
|---|---|
| `V[i]` | `[id, kind, flags (alive \| gone<<1), team, ...NET, seats, guns]`. `Vehicle.NET` is x, y, z, yaw, pitch, roll, vx, vy, vz, hp, throttle, steer, flipT, burnT. `seats` holds a player index or -1 per seat. `guns` holds `[yaw, pitch, heat, overheated]` per seat (0 = no gun). |
| `R` | Rockets: `[id, x, y, z, vx, vy, vz, lock, owner]`. |
| `M` | Mines: `[id, team, x, y, z, armed, owner]`. |
| `P` | Pickup timers. |
| `L` | Locks: `[player, vehicle, t]`. |
| `D` | Pad timers. |

`unpack` creates missing vehicles from `VEHICLE_TYPES` and rebuilds every `p.ride` from the seats, so the host decides who sits where.

**Guest prediction and reconciliation.**
1. In `AsGuest.predict`, a seated guest goes through `S.ents.predictRide(p, inp)`. The seat logic runs locally. For the drive seat, the vehicle itself is stepped with the same `mapInput` + `step` the host runs.
2. On each snapshot, `preSnap` remembers the predicted pose, and the snapshot overwrites the vehicle.
3. The pending inputs are replayed, which steps the vehicle again.
4. `postSnap` turns the difference between the old and new pose into `e.err`.
5. `frame(dt, me)` eases that error away in about 100 ms, so small corrections are invisible. A jump of more than 4 m snaps.

Vehicles the guest does not drive are extrapolated from their last snapshot velocity (up to 0.3 s) and eased, and their riders sit on the displayed pose. A mounted gun is predicted only for the guest's own gun seat; all shots come from the host.

### Shared hooks added for vehicles

| File | Hook |
|---|---|
| `sim.js` | `rules.nav`. `stepPlayer` calls `S.ents.ride` for riders. `w.launch` in `fire`. Hitscan and explode skip `ride.hidden`. |
| `bots.js` | `S.ents.botRide` at the start of `think`, `rules.botTweak` at the end. |
| `online.js` | `predictRide`, `preSnap` / `postSnap`. Shot events with `veh` are not filtered as the guest's own. |
| `game.js` | `rideInput`, `S.ents.frame`, `rideCamera`, `rideStop`. |
| `hud.js` | `def.hud.top`, `def.hud.radarZoom`. |
| `input.js` | Digit5 → slot 2. |
| `models.js` | `WEAPON_MODELS[id]`, for first-person models of new weapons. |
| `view.js` | No figure for hidden riders. |

### Conquista and its map data

`modes/conquista.js` is the reference mode that uses vehicles. It knows nothing about the map. Everything it needs is in the map's `conquista` block, so another terrain map (for example a future "Isola") can host it by adding that block and a `MODE_MAPS` entry in `meta.js` with `mode: 'conquista'` (or `modes: ['conquista', ...]`). `modes/valle.js` is the example.

```js
conquista: {
  flags: [{ id: 'A', name: 'Mulino', x, z, r }],            // 3–5 flags; r = capture radius (contested within 1.6 r)
  bases: [{ team: 0, x, z, r, yaw,                           // spawn area of each team
            spawns: [[x, z], ...],                           // optional explicit spawn points
            pads: [{ kind: 'jeep', x, z, yaw, delay }],      // vehicle pads (respawn here after a wreck)
            pickups: [{ kind: 'razzo', x, z }] }],           // launcher / mine crates
  pickups: [{ kind: 'razzo', x, z }],                        // neutral crates
},
roads: [[[x, z], ...]],                                      // optional: drawn by conquista-view.js, used by bots for mines
```

Tickets: `CQ.tickets(n)` per team. Each death costs 1, and holding more flags drains the other team (`CQ.bleed`). The match ends when a team reaches 0 or at `CQ.timeLimit`. A dead player cycles the spawn point (base or an owned, uncontested flag) with E. The bot hooks are `botGoal` (board a vehicle, take a crate, push a flag), `vehicleGoal` (drive to the flag), `passengerOut` and `botTweak` (launcher lock and fire, mines on roads). Tests: `tools/assalto-conquista-test.mjs` (Node) and `tools/assalto-conquista-e2e.mjs` (desktop, phone landscape and online).

**Tests.** `tools/assalto-veicoli-test.mjs` defines its own test vehicle, map and mode. It covers physics invariants, seats, damage states, weapons, the bot driver and online guest driving. Copy it as the template for a new vehicle type.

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

## CC0 assets (src/assalto/assets/)

Real models and textures (all CC0: Quaternius, Kenney, KayKit, Poly Haven) live in `public/assets/assalto/` (credits in its `CREDITS.md`, about 12 MB core + 11 MB optional packs; meshopt-compressed GLB, webp). They are **view only**: the sim never loads or reads a GLB, colliders stay boxes / capsules in the map data. `game.js` imports `assets/index.js` lazily after the view exists (`game.assetsReady`, `game.assets`); the procedural look stays until the models arrive and whenever they cannot be used: tier `low`, `?assets=0`, `localStorage.baso_assalto_assets = '0'`, Node, or a failed load (it logs a warning and falls back).

| File | Role |
|---|---|
| `assets/loader.js` | `assetsOn(tier)`, `loadGLB(path)` (GLTFLoader + `MeshoptDecoder`, cached), `modelLib(path)` (one entry per scene of a merged kit file), `loadTex`, `bakeParts(root, fit)` (a model as `{ geometry, material }` parts for instancing; converts quantized attributes to float first). |
| `assets/characters.js` | `Figures`: Toon Shooter soldiers (`chars/soldier|enemy|hazmat.glb`) for the nearest players (budget: high 18, medium 10, touch 7–10; within 60–95 m), one `SkinnedMesh` + `AnimationMixer` each, shared clips, far ones at 20 Hz. States: `Idle`, `Idle_Shoot`, `Walk(_Shoot)`, `Run_Gun`, `Run_Shoot`, `Duck` (crouch / riding / downed), `Jump`, `Jump_Idle`, `Death` (then the base view's beam of light). Team colour recolours `Character_Main` / `Pants`; the hand weapon follows `GUN_MAP`. Others keep the instanced procedural figure. |
| `assets/viewmodel.js` | First-person guns from Ultimate Guns (`VM_MAP`), fitted to the procedural gun's box; gloves, sleeves and muzzle from `models.js`. |
| `assets/isola.js` | Terrain maps with `biomeAt` (Isola): splat material on `view.ground` (sand, wet sand, grass, cliff, forest floor + the biome vertex colour as a "paved" layer; weights per vertex from `splatWeights(map)`), instanced MegaKit / palm vegetation near the camera with the old low-poly props as far LOD, kit models on existing collider boxes (`cont1/2/3`, `cassa`, `cisterna`) and on `map.poi`, a shader ocean (Gerstner swell, depth colour from the heightfield, shore foam). |
| `assets/packs.js` | Optional packs registry (below). |
| `maps/isola-poi.js` | Pure data: Isola POIs (military compound at the hill bunker, harbour stacks, airfield, piazza lamps) as collider boxes (`poi_*` materials, drawn as boxes without assets) + model placements (`map.poi`). |

View hooks used (small, in `view.js`): `view.assetLayer` (update / onEvent / dispose like a plugin, but not in `view.plugins`, whose count the mode tests check), `view.figs` (`begin(cs)` / `draw(p, i, a, dt, sxz, sy)` → true when drawn / `end(dt)`), `view.vmModel(id, skin, teamColor)` (a first-person model or null), `view.ground` and `mesh.userData.m` on the merged box meshes (so a plugin can hide a material it re-draws).

### Asset packs (optional, lazy per mode)

`assets/packs.js` exposes `ASSET_PACKS`, `registerAssetPack(id, def)`, `loadPackModel(pack, name)` and `spawnPackFigure(pack, name, { height, tier })` → `{ root, mixer, play(clip, { fade, loop, speed }), update(dt), tint(materialName, color), clips, dispose() }` or `null` (then draw your procedural figure). Feet at y = 0, facing +z (add π to a sim yaw). Nothing is loaded until asked; call it from a mode's view plugin.

| Pack | Models | Clips |
|---|---|---|
| `zombie` | `Zombie_Basic`, `Zombie_Chubby`, `Zombie_Arm`, `Zombie_Ribcage`, survivors `Characters_Lis/Matt/Sam/Shaun`, `Characters_GermanShepherd` | zombies: `Idle`, `Walk`, `Run`, `Run_Arms`, `Run_Attack`, `Idle_Attack`, `Punch`, `Crawl`, `HitReact`, `Death`, `Jump*`; survivors: Toon Shooter set + `Idle_Gun`, `Walk_Gun`, `Run_Gun`, `Slash`, `Stab`; dog: `Idle`, `Walk`, `Run`, `Attack`, `Eating`, `Death` |
| `monsters` | `Alien`, `Demon`, `Dino`, `Ninja`, `Orc`, `Yeti`, `Dragon` | `Idle`, `Walk`, `Run`, `Punch`, `Weapon`, `Duck`, `Jump*`, `HitReact`, `Death`, `Wave`; Dragon: `Flying_Idle`, `Fast_Flying`, `Headbutt`, `Punch`, `Death` |
| `animals` | `Horse`, `Horse_White`, `Wolf` | `Idle`, `Walk`, `Gallop`, `Gallop_Jump`, `Attack_Kick`/`Attack`, `Eating`, `Death`, `Idle_HitReact1/2` |
| `pirates` | `Characters_Anne`, `_Captain_Barbarossa`, `_Henry`, `_Mako`, `_Sharky`, `_Skeleton`, `_Skeleton_Headless`, `Characters_Shark`, `Characters_Tentacle`, `Enemy_Tentacle` | humans: `Idle`, `Walk`, `Run`, `Sword`, `Punch`, `Duck`, `Jump*`, `HitReact`, `Death`; shark: `Swim`, `Swim_Fast`, `Swim_Bite`; tentacle: `Tentacle_Idle/Attack/Attack2/Poke` |
| `heroes` | vikings, knights, cowboys, pirates, ninjas, kimono, soldiers, zombies, worker, suit (24, see `ASSET_PACKS.heroes.models`) | shared from `_clips.glb`: `Idle`, `Walk`, `Run`, `Jump`, `Roll`, `Punch`, `SwordSlash`, `Shoot_OneHanded`, `RecieveHit`, `Death`, `Defeat`, `Victory`, `PickUp`, `SitDown`, `StandUp`, `Walk_Carry`, `Run_Carry` |
| `mech` | `CombatMech`, `Robot_One`, `Robot_Two`, `Ninja` (KayKit) | none (rigged; pose bones in code) |

Keep it non-gory: use `Death` / `Defeat` and then fade or vanish, as the base figures do. Tests: `tools/assalto-assets-test.mjs` (node: POI colliders, splat weights, registry files, fallbacks) and `tools/assalto-assets-e2e.mjs` (browser: models load, fallbacks, phone landscape).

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
| `tools/assalto-veicoli-test.mjs` | Vehicle framework: physics invariants, seats, damage states, weapons, bot driver, guest driving online. Template for a new vehicle type. | `node tools/assalto-veicoli-test.mjs` (`ONLY=fisica` for one section) |
| `tools/assalto-conquista-test.mjs` | Conquista: map data, flag capture, tickets, spawn choice, a bots-only match that ends (deterministic), online snapshot and guest driving. | `node tools/assalto-conquista-test.mjs` |
| `tools/assalto-conquista-e2e.mjs` | Conquista in the browser: driving, passenger and turret shooting, launcher lock, flag capture, results; phone landscape; online with a guest driving. | `node tools/assalto-conquista-e2e.mjs <url> <outDir>` (`ONLY=desktop\|phone-landscape\|online`) |
| `tools/assalto-zombi-e2e.mjs` | Template for a mode with a view plugin and online co-op. | `node tools/assalto-zombi-e2e.mjs <url> <outDir>` |
| `tools/assalto-royale-test.mjs` | Isola, terrain nav, battle royale zone/loot/flight, bots-only matches end with one winner, interest management. | `node tools/assalto-royale-test.mjs` |
| `tools/assalto-royale-e2e.mjs` | Battle royale: menu, accelerated match, big map, results; two-page online check. | `node tools/assalto-royale-e2e.mjs <url> <outDir>` |
| `tools/assalto-melee-test.mjs` | The melee core: rules of a blow, swept hits, stances, throwables, bots-only duels, online. | `node tools/assalto-melee-test.mjs` |
| `tools/assalto-ninja-test.mjs` | The Ninja pack: maps (free spawns, nav paths to every scroll and patrol leg), stealth rules, grapple / wall-run / double jump, Infiltrazione (scrolls, the guard's call and the gong, lives, escape), Ombre, lessons, bots-only matches, menu and online configs. | `node tools/assalto-ninja-test.mjs` |
| `tools/assalto-ninja-e2e.mjs` | Ninja in the browser (desktop and phone landscape): card, panel, Infiltrazione, Ombre, dojo, lessons, plus Infiltrazione online on two pages. | `node tools/assalto-ninja-e2e.mjs <url> <outDir>` |
| `tools/assalto-samurai-test.mjs` | The Samurai pack: maps and nav (closed gates block paths), stance/counter rules in the honour duel, duel scoring, siege objectives (gate damage, phases, keep capture, time), Ronin waves, bots-only matches, menu configs, an Assedio host + guest. | `node tools/assalto-samurai-test.mjs` |
| `tools/assalto-samurai-e2e.mjs` | Samurai in the browser: card, siege, duel stance panel, Ronin, Samurai contro ninja, plus Ronin online on two pages. | `node tools/assalto-samurai-e2e.mjs <url> <outDir>` |
| `tools/assalto-shot.mjs` | Screenshots. | |

The e2e tests read the dev hook `window.__assalto` (`sim`, `game`, `step`, `render`, `hold`).
