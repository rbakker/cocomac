// A connectome between two lists of regions (sources and targets), each a cortical and a subcortical atlas.
// The same evidence rules as Axonal projections (connectivity.js: usable, counts) and the same strength
// measures (connectivity.js: strength); the region a data site belongs to is found as on the Coverage page:
// upward through QRT (the site is, or lies inside, a site of the atlas map), the most specific hit, then up the
// atlas's hierarchy to a chosen region. Pure functions: no DOM, no fetching.
//
// An atlas selection: {key, sites} for an atlas without levels (PHT00, PHT00-5 with groupOf, M132, FV91, RM),
// or {key: 'CHARM'|'SARM'|'PHT00ctx', hierarchy: {levels, parent, level}, regions} for a parcellation by level: the regions of one
// level, then ops in order: 'split:<site>' (the site becomes its children) and 'merge:<site>' (the site's
// descendants in the selection become the site).

import { usable, counts, canonical, strength, atlasRegion } from './connectivity.js';

const SUBCORTICAL = new Set(['Nucl_SubCtx']);

/** The regions of a CHARM / SARM selection, in the order of the key table. */
export function levelRegions(hier, level, ops = []) {
  const children = new Map();
  for (const [s, p] of Object.entries(hier.parent)) { if (!children.has(p)) children.set(p, []); children.get(p).push(s); }
  const under = (a, s) => { for (let x = hier.parent[s]; x; x = hier.parent[x]) if (x === a) return true; return false; };
  let sel = [...(hier.levels[String(level)] || [])];
  for (const op of ops) {
    const [kind, site] = [op.slice(0, op.indexOf(':')), op.slice(op.indexOf(':') + 1)];
    if (kind === 'split' && sel.includes(site) && (children.get(site) || []).length) {
      const i = sel.indexOf(site);
      sel.splice(i, 1, ...children.get(site));
    } else if (kind === 'merge') {
      const i = sel.findIndex((s) => s === site || under(site, s));
      if (i < 0) continue;
      sel = sel.filter((s) => s !== site && !under(site, s));
      sel.splice(Math.min(i, sel.length), 0, site);
    }
  }
  return sel;
}
/** The order of all CHARM / SARM sites (a depth-first walk in key-table order), for sorting a mixed selection. */
export function hierarchyOrder(hier) {
  const order = new Map(); let i = 0;
  for (const n of ['1', '2', '3', '4', '5', '6']) for (const s of hier.levels[n] || []) if (!order.has(s)) order.set(s, i++);
  const path = (s) => { const p = []; for (let x = s; x; x = hier.parent[x]) p.unshift(order.get(x) ?? 0); return p; };
  return (a, b) => { const pa = path(a), pb = path(b); for (let k = 0; k < Math.min(pa.length, pb.length); k++) if (pa[k] !== pb[k]) return pa[k] - pb[k]; return pa.length - pb.length; };
}

/**
 * place(site) -> {region, atlas, code, steps, paths, via} | {tie: [...], atlas} | null, for one list of regions
 * (sel: {cortical, subcortical}, either may be absent). A subcortical site is placed in the subcortical atlas
 * first, any other site in the cortical one first.
 */
export function createPlacer(q, sel, siteInfo) {
  const atl = ['cortical', 'subcortical'].filter((g) => sel[g]).map((g) => {
    const a = sel[g];
    if (!a.hierarchy) return { g, key: a.key, place: (s) => atlasRegion(q, s, a) };
    // by level (CHARM, SARM, PHT00ctx): the most specific site of the parcellation's map(s), then up its parents to a
    // chosen region. PHT00ctx has two maps (level 5: PHT00ctx, level 6: PHT00 sites): the finest level's map first.
    const chosen = new Set(a.regions), byMap = new Map();
    for (const [x, n] of Object.entries(a.hierarchy.level)) {
      const m = (siteInfo.get(x) || {}).map || x.slice(0, x.indexOf('-'));
      if (!byMap.has(m)) byMap.set(m, { sites: [], level: 0 });
      const e = byMap.get(m); e.sites.push(x); e.level = Math.max(e.level, n);
    }
    const maps = [...byMap.values()].sort((x, y) => y.level - x.level).map((e) => ({ sites: e.sites, set: new Set(e.sites) }));
    return { g, key: a.label || a.key, place: (s) => {
      for (const m of maps) { const r = placeIn(s, m); if (r) return r; }
      return null;
    } };
    function placeIn(s, m) {
      const r = q.regionIn(s, m.sites, m.set);
      if (!r) return null;
      const lift = (x) => { for (let y = x; y; y = a.hierarchy.parent[y]) if (chosen.has(y)) return y; return null; };
      const found = new Map();
      for (const n of r.tie || [r.region]) { const up = lift(n); if (up && !found.has(up)) found.set(up, n); }
      if (!found.size) return null;                      // the site is larger than a chosen region (or outside them)
      const paths = {};
      for (const [up, n] of found) paths[up] = { ...((r.paths || {})[n] || { chain: [], via: n }), member: n };
      const names = [...found.keys()].sort();
      const code = names.length === 1 && found.get(names[0]) === names[0] ? r.code : 'S';
      return names.length === 1 ? { region: names[0], code, steps: r.steps, paths } : { tie: names, code: 'S', steps: r.steps, paths };
    }
  });
  const cache = new Map();
  return (site) => {
    if (cache.has(site)) return cache.get(site);
    const info = siteInfo.get(site), sub = info && SUBCORTICAL.has(info.SiteClass);
    let r = null;
    for (const a of sub ? [...atl].reverse() : atl) { const x = a.place(site); if (x) { r = { ...x, atlas: a.key }; break; } }
    cache.set(site, r);
    return r;
  };
}

/**
 * The connectome: every piece of evidence placed as source -> target.
 * Anterograde (T): the injection site is the source, the labelled site the target; retrograde (S): the reverse.
 * opts: large, contra, absent, diagonal (keep source = target), onProgress(fraction).
 * Returns {cells: Map('src\u0000tgt' -> evidence[]), dropped: {tie, unplaced, diagonal}, testedOut: Map(src -> Set),
 * testedIn: Map(tgt -> Set)}: the independent injections that test a region's efferents (anterograde, in it) and
 * afferents (retrograde, in it).
 */
export async function buildConnectome(conn, placeSrc, placeTgt, opts = {}) {
  const cells = new Map(), testedOut = new Map(), testedIn = new Map();
  const dropped = { tie: 0, unplaced: 0, diagonal: 0 };
  const add = (m, k, v) => { if (!m.has(k)) m.set(k, new Set()); m.get(k).add(v); };
  const labels = conn.labels, n = labels.length;
  for (let i = 0; i < n; i++) {
    if (opts.onProgress && i % 2000 === 0) { opts.onProgress(i / n); await new Promise((r) => setTimeout(r, 0)); }
    const label = labels[i], [iid, ts, , lsite] = label, inj = conn.injections[iid], u = usable(label, inj, opts);
    if (!u) continue;
    const antero = ts === 'T';
    const pInj = (antero ? placeSrc : placeTgt)(inj.BrainSite), pLab = (antero ? placeTgt : placeSrc)(lsite);
    if (pInj && !pInj.tie) add(antero ? testedOut : testedIn, pInj.region, canonical(iid, inj));
    if (!pInj || !pLab) { dropped.unplaced++; continue; }
    if (pInj.tie || pLab.tie) { dropped.tie++; continue; }
    const ctx = { ...u, injEC: inj.EC, opts };
    const ci = counts('injection', pInj.code, ctx), cl = counts('label', pLab.code, ctx);
    if (!ci || !cl) continue;
    const src = antero ? pInj : pLab, tgt = antero ? pLab : pInj;
    if (src.region === tgt.region && !opts.diagonal) { dropped.diagonal++; continue; }
    const k = `${src.region}\u0000${tgt.region}`;
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push({ iid, inj, label, absent: u.absent, large: ci.large || cl.large, src, tgt, srcSite: antero ? inj.BrainSite : lsite, tgtSite: antero ? lsite : inj.BrainSite });
  }
  if (opts.onProgress) opts.onProgress(1);
  return { cells, dropped, testedOut, testedIn };
}

/** The strength of every cell (connectivity.js: strength). */
export function cellStrengths(cells) {
  const out = new Map();
  for (const [k, ev] of cells) out.set(k, strength(ev));
  return out;
}
