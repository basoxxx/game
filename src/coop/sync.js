// Apex co-op · state sync between the host's career (authoritative) and the guest's mirror.
// The state is cut into paths: every top-level key, and for top-level objects (teams, drivers, staff, weekend…)
// every key one level down. A path's value is compared as JSON text, so a diff is cheap (the career is ~35 KB).
//   flat(state)                   -> Map(pathKey -> JSON text)   ("k" or "k\u0000sub"; an object at the top is
//                                    the marker OBJ plus its sub-paths, so it can appear / disappear as a whole)
//   diff(prevMap, state, skip)    -> { set: [[path, value]…], del: [path…], map }
//   apply(target, set, del)       -> writes in place (objects and arrays are synced key by key, never replaced:
//                                    screens and live sims hold references into the state)
//   clash(a, b)                   -> two path keys touch the same data
const SEP = '\u0000';
const OBJ = '\u0001obj';
export const plain = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
export const keyOf = (p) => p.join(SEP);
export const pathOf = (k) => k.split(SEP);
export const topOf = (k) => k.split(SEP)[0];

export function flat(st, skip = null) {
  const out = new Map();
  if (!st || typeof st !== 'object') return out;
  for (const k of Object.keys(st)) {
    if (skip?.has(k)) continue;
    const v = st[k];
    if (v === undefined || typeof v === 'function') continue;
    if (plain(v)) {
      out.set(k, OBJ);
      for (const sub of Object.keys(v)) {
        const x = v[sub]; if (x === undefined || typeof x === 'function') continue;
        let j; try { j = JSON.stringify(x); } catch { continue; }
        if (j !== undefined) out.set(k + SEP + sub, j);
      }
    } else {
      let j; try { j = JSON.stringify(v); } catch { continue; }
      if (j !== undefined) out.set(k, j);
    }
  }
  return out;
}

export function diff(prev, st, skip = null) {
  const map = flat(st, skip);
  const set = [], del = [];
  for (const [k, j] of map) if (prev.get(k) !== j) set.push([pathOf(k), j === OBJ ? {} : JSON.parse(j)]);
  for (const k of prev.keys()) if (!map.has(k)) del.push(pathOf(k));
  // an object that appears comes before its keys
  set.sort((a, b) => a[0].length - b[0].length);
  return { set, del, map };
}

// write a list of changes into a map of JSON texts (the "shadow" of what the other side has)
export function applyMap(map, set, del) {
  for (const p of del || []) { const k = keyOf(p); map.delete(k); if (p.length === 1) for (const x of [...map.keys()]) if (x.startsWith(k + SEP)) map.delete(x); }
  for (const [p, v] of set || []) map.set(keyOf(p), p.length === 1 && plain(v) ? OBJ : JSON.stringify(v));
}

function syncValue(old, val) {
  if (plain(old) && plain(val)) { syncInto(old, val); return old; }
  if (Array.isArray(old) && Array.isArray(val)) { old.length = val.length; for (let i = 0; i < val.length; i++) old[i] = syncValue(old[i], val[i]); return old; }
  return val;
}
// make target equal to src without replacing it (or any object inside it that still exists)
export function syncInto(target, src) {
  for (const k of Object.keys(target)) if (!(k in src)) delete target[k];
  for (const k of Object.keys(src)) target[k] = syncValue(target[k], src[k]);
  return target;
}

export function apply(target, set, del) {
  for (const p of del || []) {
    if (p.length === 1) delete target[p[0]];
    else if (plain(target[p[0]])) delete target[p[0]][p[1]];
  }
  for (const [p, val] of set || []) {
    if (p.length === 1) {
      if (plain(val)) { if (!plain(target[p[0]])) target[p[0]] = {}; } // the object's keys follow as sub-paths
      else target[p[0]] = syncValue(target[p[0]], val);
    } else {
      if (!plain(target[p[0]])) target[p[0]] = {};
      target[p[0]][p[1]] = syncValue(target[p[0]][p[1]], val);
    }
  }
}

export function clash(a, b) {
  if (a === b) return true;
  const ta = topOf(a), tb = topOf(b);
  return ta === tb && (ta === a || tb === b);
}
export const clone = (x) => (x == null ? x : JSON.parse(JSON.stringify(x)));
