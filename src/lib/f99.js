// Client-side port of the F99 services of the old CoCoMac site
// (services/f99_region_overlap.php, services/f99_sulcal_depth.php).
// Pure functions: no DOM, no fetching; usable from the browser and from node tests.

/**
 * Builds the atlas choice list, like f99_mapInfoFromHeaders():
 * abbreviation -> column descriptor, sorted by abbreviation (byte order, as PHP ksort).
 * A later file overrides an earlier one with the same abbreviation.
 */
export function atlasChoices(files) {
  const byAbbr = new Map();
  files.forEach((f, fi) => f.columns.forEach((c) => byAbbr.set(c.abbr, { ...c, fileIndex: fi, file: f.file })));
  return [...byAbbr.values()].sort((a, b) => (a.abbr < b.abbr ? -1 : a.abbr > b.abbr ? 1 : 0));
}

// Percent with one decimal. Pre-rounds to 15 significant digits like PHP's round(),
// so values such as 50.75 that are stored as 50.7499999... still round up.
const round1pct = (x) => Math.round(Number((x * 1000).toPrecision(15))) / 10;

/**
 * Vertex overlap between two parcellations on the same mesh.
 * @param {ArrayLike<number>} labels1  area index per vertex, atlas 1
 * @param {ArrayLike<number>} labels2  area index per vertex, atlas 2
 * @param {'raw'|'avg'|'row'|'col'} normalize
 * @returns {{rows: Map<number,number>, cols: Map<number,number>, table: Map<number, Map<number,number>>}}
 *   Maps keep first-appearance order, like the PHP arrays did.
 */
export function regionOverlap(labels1, labels2, normalize = 'avg') {
  const R = new Map(), C = new Map(), T = new Map();
  for (let n = 0; n < labels1.length; n++) {
    const a1 = labels1[n], a2 = labels2[n];
    R.set(a1, (R.get(a1) ?? 0) + 1);
    C.set(a2, (C.get(a2) ?? 0) + 1);
    let Tr = T.get(a1);
    if (!Tr) { Tr = new Map(); T.set(a1, Tr); }
    Tr.set(a2, (Tr.get(a2) ?? 0) + 1);
  }
  if (normalize !== 'raw') {
    for (const [a1, Tr] of T) {
      for (const [a2, n] of Tr) {
        let v = n;
        if (normalize === 'avg') v = n / (0.5 * R.get(a1) + 0.5 * C.get(a2));
        else if (normalize === 'row') v = n / R.get(a1);
        else if (normalize === 'col') v = n / C.get(a2);
        Tr.set(a2, round1pct(v));
      }
    }
  }
  return { rows: R, cols: C, table: T };
}

/** Sparse nested object {areaName1: {areaName2: value}}, as the old 'json' output. */
export function overlapToJson(result, names1, names2) {
  const J = {};
  for (const [a1, Tr] of result.table) {
    const k1 = names1[a1] ?? '';
    J[k1] ??= {};
    for (const [a2, v] of Tr) J[k1][names2[a2] ?? ''] = v;
  }
  return J;
}

/** Full tab-separated matrix, as the old 'tsv' output (zeros filled in). */
export function overlapToTsv(result, names1, names2) {
  const colKeys = [...result.cols.keys()];
  let s = colKeys.map((a2) => '\t' + (names2[a2] ?? '')).join('');
  for (const a1 of result.rows.keys()) {
    const Tr = result.table.get(a1);
    s += '\n' + (names1[a1] ?? '');
    for (const a2 of colKeys) s += '\t' + (Tr.get(a2) ?? 0);
  }
  return s;
}

const reducers = {
  avg: (v) => v.reduce((s, x) => s + x, 0) / v.length,
  median: (v) => {
    const s = [...v].sort((a, b) => a - b);
    const m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  },
  maxabs: (v) => v.reduce((mx, x) => (Math.abs(x) > Math.abs(mx) ? x : mx), 0),
};

/**
 * Per-region summary of a surface shape property (e.g. sulcal depth).
 * @param {ArrayLike<number>} labels  area index per vertex
 * @param {ArrayLike<number>} shape   shape value per vertex
 * @param {'avg'|'median'|'maxabs'} mode
 * @returns {Map<number, number>} area index -> value, in first-appearance order
 */
export function regionShape(labels, shape, mode = 'avg') {
  const M = new Map();
  for (let n = 0; n < labels.length; n++) {
    const a = labels[n];
    let v = M.get(a);
    if (!v) { v = []; M.set(a, v); }
    v.push(shape[n]);
  }
  const f = reducers[mode];
  if (!f) throw new Error(`Unknown mode ${mode}`);
  const out = new Map();
  for (const [a, v] of M) out.set(a, f(v));
  return out;
}

export function shapeToJson(result, names) {
  const J = {};
  for (const [a, v] of result) J[names[a] ?? ''] = v;
  return J;
}

export function shapeToTsv(result, names, shapeAbbr) {
  let s = 'Area\t' + shapeAbbr + '\n';
  for (const [a, v] of result) s += (names[a] ?? '') + '\t' + v + '\n';
  return s;
}
