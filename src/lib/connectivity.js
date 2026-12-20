// All connectivity of one brain site. Successor of getAxonalProjections in the old lib/cocomac_qrt.php,
// for one site. Uses qrt.js (chains between brain sites, computed on the fly) and the injections and
// labelled sites of cocomac-data (build/connectivity/). Pure functions: no DOM, no fetching.
//
// A data site D (an injection site or a labelled site, in the map of its own paper) stands for the
// query site X when QRT relates them: D is X (I), D lies inside X (S) or D contains X (L). What that
// means for the evidence follows ecDowngrade of the old QRT, without overlaps (O):
//
//   X is the injection side:   D is X: as entered; D inside X: counts (extent becomes partial);
//                              D contains X: only an injection that fills D (EC C), which then also
//                              fills X's neighbours: a large injection (counted only when they are included)
//   X is the labelled side:    D is X: as entered, label present or absent;
//                              D inside X: a present label counts (partial), an absent one says nothing about X;
//                              D contains X: a label that fills D (EC C) counts, an absent label counts
//                              (nothing in D, so nothing in X), a partial or unclear label says nothing
//
// Large injections are those that spread into neighbouring sites (AffectedSites, AffectedNeighbours > 0);
// without opts.large they are left out, as the old includeLargeInjections = 0 did in effect.
// Labels in the contralateral hemisphere count only with opts.contra (the old fiberCourse 'I?').

import { INVERSE } from './qrt.js';
export { INVERSE };

export const isLarge = (inj) => (inj.Affected && inj.Affected.length > 0) || Number(inj.AffectedNeighbours) > 0;
export const isAbsent = (density, ec) => String(density) === '0' || ec === 'N';
// the injection an injection report stands for: its first report when it has a SameAs
export const canonical = (iid, inj) => (inj && inj.SameAs) || iid;

/**
 * The evidence rules (see the top of this file), shared by Axonal projections and Connectome construction.
 * role: 'injection' | 'label'; code: the data site relative to the region (I, S inside, L contains);
 * returns false when the piece of evidence says nothing about the region, else {large}: whether it counts
 * as a large injection.
 */
export function counts(role, code, { absent, ec, injEC, large, opts }) {
  if (role === 'injection') {
    if (code === 'L') return injEC === 'C' && opts.large ? { large: true } : false;
    return { large };
  }
  if (code === 'I' || (code === 'S' && !absent) || (code === 'L' && (absent || ec === 'C'))) return { large };
  return false;
}
/** The labels that may be used at all: anterograde (T) or retrograde (S), the hemisphere, large injections, absences. */
export function usable(label, inj, opts) {
  const [, ts, hemi, , density, ec] = label;
  if (!inj || (ts !== 'T' && ts !== 'S')) return null;
  if (hemi === 'C' && !opts.contra) return null;
  const large = isLarge(inj);
  if (large && !opts.large) return null;
  const absent = isAbsent(density, ec);
  if (absent && opts.absent === false) return null;
  return { large, absent, ec };
}

/** D -> {code: D relative to X, steps, chain}, for every site that QRT relates to X (and X itself). */
export function sitesForX(x, q) {
  const m = new Map([[x, { code: 'I', steps: 0, chain: [] }]]);
  for (const [d, code, steps, chain] of q.chains(x)) m.set(d, { code: INVERSE[code], steps, chain });
  return m;
}

const SUBCORTICAL = new Set(['Nucl_SubCtx']);
/**
 * Grouping: the chosen atlases, {cortical: {key, sites}, subcortical: {key, sites}} (either may be absent),
 * and the site list (for each site's class). A subcortical site is placed in the subcortical atlas first,
 * any other site in the cortical one first; the other atlas is the fallback.
 */
export function createGrouping(q, chosen, siteInfo) {
  const atl = ['cortical', 'subcortical'].filter((g) => chosen[g]).map((g) => ({ g, key: chosen[g].key, sites: chosen[g].sites, set: new Set(chosen[g].sites), groupOf: chosen[g].groupOf || chosen[g].group_of }));
  const cache = new Map();
  return function regionOf(site) {
    if (!atl.length) return { region: site, atlas: null };
    if (cache.has(site)) return cache.get(site);
    const info = siteInfo.get(site), sub = info && SUBCORTICAL.has(info.SiteClass);
    const order = sub ? [...atl].reverse() : atl;
    let r = null;
    for (const a of order) { const x = atlasRegion(q, site, a); if (x) { r = { ...x, atlas: a.key }; break; } }
    cache.set(site, r);
    return r;
  };
}
/** A site's region in one atlas {sites, set?, groupOf?}; with groupOf the region is the site's group (PHT00-5). */
export function atlasRegion(q, site, atlas) {
  const r = q.regionIn(site, atlas.sites, atlas.set || (atlas.set = new Set(atlas.sites)));
  const groupOf = atlas.groupOf || atlas.group_of;         // group_of in atlases.json
  if (!r || !groupOf) return r;
  const names = [...new Set((r.tie || [r.region]).map((x) => groupOf[x] || x))].sort();
  const paths = {};                                          // the paths, keyed by group
  for (const [n, pth] of Object.entries(r.paths || {})) { const gname = groupOf[n] || n; if (!paths[gname]) paths[gname] = { ...pth, member: n }; }
  return names.length === 1 ? { ...r, region: names[0], tie: undefined, paths } : { ...r, tie: names, paths };
}

/**
 * Coverage of an atlas by injections: per region, the injections placed there, by tracer direction.
 * directionOf: tracer -> anterograde | retrograde | bidirectional; injections with another tracer are left out.
 * An injection reported again (SameAs) counts once. opts: ties ('each': in each tied region, 'none': unplaced),
 * large (include injections that spread into neighbouring sites; default true).
 */
export function coverage(q, conn, directionOf, atlas, opts = {}) {
  const ties = opts.ties || 'each', regions = new Map(), unplaced = [];
  let total = 0, placed = 0;
  for (const [iid, inj] of Object.entries(conn.injections)) {
    if (inj.SameAs && conn.injections[inj.SameAs]) continue;       // counted with its first report
    const dir = directionOf[inj.Tracer];
    if (!['anterograde', 'retrograde', 'bidirectional'].includes(dir)) continue;
    if (opts.large === false && isLarge(inj)) continue;
    total++;
    const r = atlasRegion(q, inj.BrainSite, atlas);
    const names = !r ? [] : r.tie ? (ties === 'each' ? r.tie : []) : [r.region];
    if (!names.length) { unplaced.push({ iid, inj, dir, tie: r && r.tie }); continue; }
    placed++;
    for (const n of names) {
      if (!regions.has(n)) regions.set(n, { region: n, antero: [], retro: [] });
      const g = regions.get(n), e = { iid, inj, dir, code: r.code, steps: r.steps, tie: r.tie || null };
      if (dir !== 'retrograde') g.antero.push(e);
      if (dir !== 'anterograde') g.retro.push(e);
    }
  }
  return { total, placed, regions, unplaced };
}
export const groupName = (r) => (!r ? null : r.tie ? r.tie.join(' / ') : r.region);

/**
 * Every piece of evidence for a connection of x.
 * @returns {{dir: 'in'|'out', partner, absent, iid, inj, label, xSite, xRole: 'injection'|'label', xCode, xSteps, xChain, large}[]}
 */
export function evidenceFor(x, q, conn, opts = {}) {
  const forX = sitesForX(x, q), out = [];
  for (const label of conn.labels) {
    const [iid, ts, , lsite] = label;
    const inj = conn.injections[iid], u = usable(label, inj, opts);
    if (!u) continue;
    const ctx = { ...u, injEC: inj.EC, opts };
    // X on the injection side
    const mi = forX.get(inj.BrainSite), ci = mi && counts('injection', mi.code, ctx);
    if (ci) out.push({ dir: ts === 'T' ? 'out' : 'in', partner: lsite, absent: u.absent, iid, inj, label, xSite: inj.BrainSite, xRole: 'injection',
                       xCode: mi.code, xSteps: mi.steps, xChain: mi.chain, large: ci.large });
    // X on the labelled side
    const ml = forX.get(lsite), cl = ml && counts('label', ml.code, ctx);
    if (cl) out.push({ dir: ts === 'T' ? 'in' : 'out', partner: inj.BrainSite, absent: u.absent, iid, inj, label, xSite: lsite, xRole: 'label',
                       xCode: ml.code, xSteps: ml.steps, xChain: ml.chain, large: cl.large });
  }
  return out;
}

const DENS = { '1': 1, '2': 2, '3': 3, X: 0.5 };
/** A laminar pattern such as "333X22" says something when it has a layer other than ? (unknown). */
export const hasLaminae = (p) => !!p && /[^?,\s]/.test(p);

/**
 * The strength of one connection from its pieces of evidence, per independent injection (SameAs counted once):
 * each injection's strongest label, 3 dense, 2 moderate, X present (strength not given), 1 sparse, 0 absent
 * (only absent labels). Measures:
 *   max:      the strongest over the injections;
 *   best:     a robust maximum: the values from high to low, each injection weighing 1 except X, which counts as
 *             a 2 with weight 1/4; the highest value whose share from the top exceeds 1/4 of the total weight.
 *             3,2 -> 3; 3,2,2 -> 3; 3,2,2,2 -> 2; X,X,1 -> X; 3,0,0 -> 3; 3,0,0,0 -> 0 (absences count fully);
 *   extended: the counts, '3×4, 2×1, X×3, 0×2'.
 */
export const RANK = { '3': 4, '2': 3, X: 2, '1': 1, '0': 0 };
const code = (label) => (isAbsent(label[4], label[5]) ? '0' : RANK[String(label[4])] !== undefined ? String(label[4]) : 'X');
export function strength(evidence) {
  const per = new Map(), papers = new Set(), laminar = new Set();
  for (const e of evidence) {
    const k = canonical(e.iid, e.inj), c = code(e.label);
    if (!per.has(k) || RANK[c] > RANK[per.get(k)]) per.set(k, c);
    if (c !== '0') { papers.add(e.inj.Paper); if (hasLaminae(e.label[6])) laminar.add(k); }
  }
  const counts = { '3': 0, '2': 0, X: 0, '1': 0, '0': 0 };
  for (const c of per.values()) counts[c]++;
  const order = ['3', '2', 'X', '1', '0'];
  const max = order.find((c) => counts[c]) ?? null;
  // best estimate: X is a 2 that weighs 1/4
  const w = { '3': counts['3'], '2': counts['2'] + counts.X / 4, '1': counts['1'], '0': counts['0'] };
  const total = w['3'] + w['2'] + w['1'] + w['0'];
  let best = null, cum = 0;
  for (const v of ['3', '2', '1', '0']) { cum += w[v]; if (w[v] && cum > total / 4) { best = v === '2' && !counts['2'] ? 'X' : v; break; } }
  const extended = order.filter((c) => counts[c]).map((c) => `${c}×${counts[c]}`).join(', ');
  return { injections: per.size, present: per.size - counts['0'], absent: counts['0'], papers: papers.size, laminar: laminar.size, counts, max, best, extended };
}

/** Evidence grouped by direction and by the partner's region in the chosen atlases. */
export function groupEvidence(evidence, regionOf) {
  const result = { in: [], out: [] };
  for (const dir of ['in', 'out']) {
    const groups = new Map();
    for (const e of evidence.filter((e) => e.dir === dir)) {
      const r = regionOf(e.partner), key = groupName(r);
      if (!groups.has(key)) groups.set(key, { region: key, tie: !!(r && r.tie), atlas: r && r.atlas, partners: new Map(), evidence: [] });
      const g = groups.get(key);
      g.evidence.push(e);
      if (!g.partners.has(e.partner)) g.partners.set(e.partner, r);
    }
    for (const g of groups.values()) {
      const present = g.evidence.filter((e) => !e.absent);
      g.injections = new Set(present.map((e) => canonical(e.iid, e.inj))).size;   // independent injections, SameAs counted once
      g.papers = new Set(present.map((e) => e.inj.Paper)).size;
      g.absentInjections = new Set(g.evidence.filter((e) => e.absent).map((e) => canonical(e.iid, e.inj))).size;
      g.maxDensity = present.reduce((m, e) => Math.max(m, DENS[String(e.label[4])] || 0), 0);
      // per independent injection: its strongest label, and whether any of its labels has laminar data
      const best = new Map(), laminar = new Set();
      for (const e of present) {
        const k = canonical(e.iid, e.inj);
        best.set(k, Math.max(best.get(k) || 0, DENS[String(e.label[4])] || 0));
        if (hasLaminae(e.label[6])) laminar.add(k);
      }
      g.byDensity = { dense: 0, moderate: 0, sparse: 0, unspecified: 0 };
      for (const d of best.values()) g.byDensity[d === 3 ? 'dense' : d === 2 ? 'moderate' : d === 1 ? 'sparse' : 'unspecified']++;
      g.laminar = laminar.size;
    }
    result[dir] = [...groups.values()].sort((a, b) =>
      (a.region === null) - (b.region === null) || b.injections - a.injections || b.maxDensity - a.maxDensity ||
      b.absentInjections - a.absentInjections || String(a.region).localeCompare(String(b.region)));
  }
  return result;
}

/** How x itself is used: the data sites that stand for it, as injection and as labelled site. */
export function usage(evidence) {
  const inj = evidence.filter((e) => e.xRole === 'injection'), lab = evidence.filter((e) => e.xRole === 'label');
  const sites = new Map();
  for (const e of evidence) if (!sites.has(e.xSite)) sites.set(e.xSite, { site: e.xSite, code: e.xCode, steps: e.xSteps, chain: e.xChain });
  return {
    injections: new Set(inj.map((e) => canonical(e.iid, e.inj))).size,
    injectionPapers: new Set(inj.map((e) => e.inj.Paper)).size,
    labelledSites: new Set(lab.map((e) => e.label)).size,
    labelPapers: new Set(lab.map((e) => e.inj.Paper)).size,
    dataSites: [...sites.values()].sort((a, b) => a.steps - b.steps || a.site.localeCompare(b.site)),
  };
}

/** Flat rows for download. */
export function evidenceRows(x, evidence, regionOf) {
  return evidence.map((e) => {
    const r = regionOf(e.partner);
    return {
      site: x, direction: e.dir === 'in' ? 'incoming' : 'outgoing', partner: e.partner, partner_region: groupName(r) || '',
      label: e.absent ? 'absent' : 'present', density: e.label[4] ?? '', label_extent: e.label[5] ?? '', laminae: e.label[6] ?? '',
      tracing: e.label[1] === 'T' ? 'anterograde' : 'retrograde', label_hemisphere: e.label[2] ?? '',
      injection: e.iid, same_as: e.inj.SameAs || '', paper: e.inj.Paper, year: e.inj.Year ?? '', tracer: e.inj.Tracer ?? '',
      injection_site: e.inj.BrainSite, labelled_site: e.label[3], injection_extent: e.inj.EC ?? '', large_injection: e.large ? 1 : 0,
      matched_as: e.xRole === 'injection' ? 'injection site' : 'labelled site', matched_site: e.xSite,
      matched_code: e.xCode, matched_steps: e.xSteps,
    };
  });
}
