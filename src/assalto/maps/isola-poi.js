// Assalto Baso — Isola points of interest as pure data (no three.js): a military compound by the hill bunker,
// stacks and lamps on the harbour quay, the airfield apron, the piazza lamps. Each item is a collider box for
// the sim (material 'poi_*', drawn as a plain box by the procedural view) plus a model placement for the
// CC0 asset layer (src/assalto/assets/isola.js), which hides the poi_* boxes when the models are drawn.
// Deterministic: positions come from the map's own heights, so a host and its guests agree.
//   poiLayout({ ground, regions, harbourZ }) -> { boxes: [box], items: [{ lib, name, x, y, z, ry, s, hide }] }
export const POI_MATS = {
  poi_sacchi: ['#b9a57a', 'gravel_floor', 0.95, 0, 0.6], poi_metallo: ['#7d8a6e', 'metal_plate', 0.6, 0.5, 0.5], poi_cassa: ['#b98a52', null, 0.8, 0, 1],
  poi_torre: ['#8d949a', 'metal_plate', 0.6, 0.6, 0.5], poi_carro: ['#6b7a4f', 'metal_plate', 0.6, 0.5, 0.5], poi_barile: ['#c0453a', 'metal_plate', 0.5, 0.5, 0.6],
  poi_lampione: ['#3c4148', 'metal_plate', 0.5, 0.7, 0.6], poi_barriera: ['#c9c4b8', 'concrete_floor_worn_001', 0.9, 0, 0.3], poi_cisterna: ['#d8d4c8', 'metal_plate', 0.5, 0.5, 0.5],
};
// model sizes (metres, scale 1, x = long side): from the kits
const KIT = {
  SackTrench: ['props/toon.glb', 3.35, 1.25, 0.93, 'poi_sacchi'], WaterTower: ['props/zk.glb', 2.64, 9.35, 2.7, 'poi_torre'],
  Container_Long: ['props/toon.glb', 4.36, 2.13, 2.1, 'poi_metallo'], Barrier_Large: ['props/toon.glb', 3.81, 3.18, 0.67, 'poi_barriera'],
  Tank: ['props/toon.glb', 2.38, 2.14, 2.5, 'poi_carro'], ExplodingBarrel: ['props/toon.glb', 0.78, 1.02, 0.78, 'poi_barile'],
  Crate: ['props/toon.glb', 0.78, 0.79, 0.78, 'poi_cassa'], Prop_Barrel: ['props/island.glb', 0.72, 0.66, 0.72, 'poi_barile'],
  StreetLight: ['props/toon.glb', 0.42, 5.64, 0.42, 'poi_lampione'], WaterTank_Floor: ['props/toon.glb', 1.76, 1.88, 4.56, 'poi_cisterna'],
  Pallet: ['props/toon.glb', 1.7, 0.2, 1.46, 'poi_cassa'], CardboardBoxes_3: ['props/toon.glb', 1.25, 2.25, 1.22, 'poi_cassa'],
};

export function poiLayout({ ground, regions, harbourZ }) {
  const boxes = [], items = [];
  // place(name, x, z, ry (0 or PI/2 only for the collider), s, y)
  const place = (name, x, z, ry = 0, s = 1, y = null) => {
    const [lib, lx, ly, lz, m] = KIT[name], turned = Math.abs(Math.sin(ry)) > 0.5;
    const hx = (turned ? lz : lx) * s / 2, hz = (turned ? lx : lz) * s / 2;
    const gy = y ?? Math.min(ground(x - hx, z - hz), ground(x + hx, z - hz), ground(x - hx, z + hz), ground(x + hx, z + hz)) - 0.05;
    // tall thin models (lamps, the tower) collide on their post / legs only
    const cx = name === 'StreetLight' ? 0.14 : name === 'WaterTower' ? hx * 0.8 : hx, cz = name === 'StreetLight' ? 0.14 : name === 'WaterTower' ? hz * 0.8 : hz;
    boxes.push({ a: [x - cx, gy, z - cz], b: [x + cx, gy + ly * s, z + cz], m, mask: 3 });
    items.push({ lib, name, x, y: gy, z, ry, s, hide: m });
  };
  // the military compound round the hill bunker
  const H = regions.hills, bx = H.x, bz = H.z + 12;
  place('SackTrench', bx - 5, bz - 10); place('SackTrench', bx + 4, bz - 10); place('SackTrench', bx - 13, bz, Math.PI / 2); place('SackTrench', bx + 13, bz + 1, Math.PI / 2);
  place('WaterTower', bx + 15, bz - 13); place('Container_Long', bx - 15, bz + 11); place('Barrier_Large', bx + 9, bz + 11);
  place('Tank', bx - 13, bz - 12, Math.PI / 2); place('ExplodingBarrel', bx - 10.5, bz + 13.5); place('ExplodingBarrel', bx - 9.6, bz + 14.4); place('Crate', bx + 13, bz + 8);
  // the harbour quay: barrels, crates, a water tank and lamps
  const hx = regions.harbour.x, hz = harbourZ, hy = regions.harbour.y;
  place('Prop_Barrel', hx - 21, hz - 8, 0, 1.2, hy); place('Prop_Barrel', hx - 20, hz - 7, 0, 1.2, hy); place('Prop_Barrel', hx - 21.2, hz - 6.5, 0, 1.2, hy);
  place('Crate', hx - 14, hz - 10, 0, 1.5, hy); place('Crate', hx - 12.6, hz - 10, 0, 1.5, hy); place('Pallet', hx - 26, hz - 12, 0, 1, hy);
  place('WaterTank_Floor', hx + 32, hz - 10, 0, 1, hy);
  place('StreetLight', hx - 10, hz - 4, 0, 1, hy); place('StreetLight', hx + 10, hz - 4, 0, 1, hy);
  // the airfield apron
  const A = regions.airfield;
  place('StreetLight', 286, 746, 0, 1, A.y); place('StreetLight', 344, 746, 0, 1, A.y);
  place('Pallet', 322, 740, 0, 1, A.y); place('CardboardBoxes_3', 322, 740, 0, 1, A.y + 0.2); place('ExplodingBarrel', 236, 744, 0, 1, A.y); place('ExplodingBarrel', 237, 745, 0, 1, A.y);
  // the piazza lamps
  const T = regions.town;
  for (const [dx, dz] of [[-14, -14], [14, -14], [-14, 14], [14, 14]]) place('StreetLight', T.x + dx, T.z + dz, 0, 1, T.y);
  return { boxes, items };
}
