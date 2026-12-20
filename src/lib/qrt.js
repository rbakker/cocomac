// QRT, the quick version of ORT, computed on the fly: which brain sites stand for which, following
// chains of the relations stated between brain maps. Successor of QRT_MappingPaths of the 2014
// database. Input: build/connectivity/relations.json and the brain site list of the published
// cocomac-data. Pure code: no DOM, no fetching; runs in the browser and in node.
//
// Rules (options in brackets):
//  - the curators' Corrected_RelationCode replaces RelationCode; "-" drops the relation
//  - only I (identical), S (A inside B) and L (A contains B) are followed: never O (overlap) or E/C (laminae)
//  - relations found by SORT (PDC_Relation S) are left out [sort: true includes them]
//  - relations measured from atlas volumes (PDC_Relation V) are followed [volume: false leaves them out]
//  - a chain has at most maxSteps relations [default 4]; codes combine as I+x = x, S+S = S, L+L = L,
//    and S with L ends the chain (nothing follows about the two sites)
//  - between two sites the shortest chain counts; chains of that length keep what they agree on:
//    I and S both say "A lies within B" (S), I and L "A contains B" (L); S against L is a conflict
//  - pruning [prune: false switches it off]:
//      one identity per map: a site is identical to at most one site of any brain map; the identity
//      reached in the fewest steps is kept, a tie keeps none;
//      an identity is also dropped when a shorter chain relates the site to another site of that map
//      that the identity's site is not related to;
//      within its own map a site is identical to another only by a relation stated directly (synonyms),
//      and lies inside or contains another only through the map's own hierarchy
//  - a site's region in an atlas (a list of sites of one brain map, such as CHARM level 5) is found by an
//      upward search: chains of I and S only (to the same or a larger area), so that a shorter chain that
//      contains the region cannot hide one that lies inside it (as in the coverage work of cocomac-data);
//      from the sites of that map the site is identical to or lies inside, the most specific ones (no other such
//      site lies inside them), then those reached in the fewest steps; each is lifted to the atlas site
//      that it is or lies inside, through the map's own hierarchy (a step that does not count towards
//      the chain length, as the coverage work lifts a CHARM level-6 hit to its level-5 region). Hits
//      above the atlas level (a CHARM level-3 region for level 5) give nothing. Regions tied on all of
//      that are returned as a tie, unless they are synonyms (identical to each other)

export const INVERSE = { I: 'I', S: 'L', L: 'S' };
const FOLLOW = new Set(['I', 'S', 'L']);
const combine = (a, b) => (a === 'I' ? b : b === 'I' || a === b ? a : null);

/**
 * @param relations [[A, RelationCode, Corrected_RelationCode|null, B, paper, PDC_Relation], ...]
 * @param mapOf     site -> its brain map
 */
export function createQrt(relations, mapOf, { maxSteps = 4, sort = false, prune = true, volume = true } = {}) {
  const rels = [], adj = new Map();
  relations.forEach(([a, code, corrected, b, paper, pdc]) => {
    const c = corrected || code;
    if (!FOLLOW.has(c) || (pdc === 'S' && !sort) || (pdc === 'V' && !volume) || !a || !b || a === b) return;
    const k = rels.push([a, c, b, paper, pdc]) - 1;
    if (!adj.has(a)) adj.set(a, []);
    if (!adj.has(b)) adj.set(b, []);
    adj.get(a).push([b, c, k]);
    adj.get(b).push([a, INVERSE[c], -1 - k]);
  });
  const rawCache = new Map(), prunedCache = new Map(), upRawCache = new Map(), upCache = new Map();
  // site -> [{other, kind: 'contradiction'|'pruned', steps, chains: [chain, ...], codes?, reason?, against?}]
  const conflicts = new Map();

  /** Shortest chains from s, one result per other site: [[other, code, steps, chain], ...]; upward: I and S steps only */
  function raw(s, upward = false) {
    const cache = upward ? upRawCache : rawCache;
    if (cache.has(s)) return cache.get(s);
    const best = new Map(), seen = new Set([`${s}\u0000I`]), q = [[s, 'I', []]], out = [], conf = [];
    for (let qi = 0; qi < q.length; qi++) {
      const [site, code, chain] = q[qi];
      if (chain.length === maxSteps) continue;
      for (const [other, c, k] of adj.get(site) || []) {
        if (upward && c === 'L') continue;
        const nc = combine(code, c), key = `${other}\u0000${nc}`;
        if (nc === null || other === s || seen.has(key)) continue;
        seen.add(key);
        const nchain = [...chain, k];
        if (!best.has(other)) best.set(other, { steps: nchain.length, codes: new Map() });
        const b = best.get(other);
        if (nchain.length === b.steps && !b.codes.has(nc)) b.codes.set(nc, nchain);
        q.push([other, nc, nchain]);
      }
    }
    for (const [other, { steps, codes }] of best) {
      const found = [...codes.keys()].sort().join('');
      const code = codes.size === 1 ? found : found === 'IS' ? 'S' : found === 'IL' ? 'L' : null;
      if (code) out.push([other, code, steps, codes.get(code)]);
      // a real conflict: chains of the same (shortest) length that disagree, = with <, = with >, or < with >;
      // used: what is kept (= and < gives <, = and > gives >), null when nothing is (< and >)
      if (codes.size > 1) conf.push({ other, kind: 'contradiction', steps, codes: [...codes.keys()].sort(), chains: [...codes.keys()].sort().map((c) => codes.get(c)), used: code });
    }
    cache.set(s, out);
    if (conf.length) {                       // the upward search (I and S only) can meet the same conflicts: merge
      const all = conflicts.get(s) || [];
      for (const c of conf) if (!all.some((d) => d.other === c.other)) all.push(c);
      conflicts.set(s, all);
    }
    return out;
  }

  const related = (a, b) => raw(a).some(([o]) => o === b);
  const endpoints = (k) => { const r = rels[k >= 0 ? k : -1 - k]; return [r[0], r[2]]; };

  /** The chains from s after pruning: [[other, code, steps, chain], ...]; upward: I and S steps only */
  function chains(s, upward = false) {
    const cache = upward ? upCache : prunedCache;
    if (cache.has(s)) return cache.get(s);
    const out = raw(s, upward);
    if (!prune) { cache.set(s, out); return out; }
    const byMap = new Map(), drop = new Set(), why = new Map(), own = mapOf.get(s);
    for (const e of out) { const m = mapOf.get(e[0]); if (!byMap.has(m)) byMap.set(m, []); byMap.get(m).push(e); }
    for (const [m, es] of byMap) {
      if (m === own) {                 // its own map: stated synonyms, and the map's own hierarchy
        for (const e of es) if ((e[1] === 'I' && e[2] > 1) || e[3].some((k) => endpoints(k).some((x) => mapOf.get(x) !== m))) drop.add(e[0]);
        continue;
      }
      const ident = es.filter((e) => e[1] === 'I');
      if (!ident.length) continue;
      const fewest = Math.min(...ident.map((e) => e[2])), keep = ident.filter((e) => e[2] === fewest);
      for (const e of ident) {
        if (e[2] > fewest) { drop.add(e[0]); why.set(e[0], { reason: 'closer', against: keep.map((k) => k[0]), againstCode: 'I', againstChain: keep[0][3] }); }
        else if (keep.length > 1) { const o = keep.filter((k) => k !== e);
          drop.add(e[0]); why.set(e[0], { reason: 'tie', against: o.map((k) => k[0]), againstCode: 'I', againstChain: o[0][3] }); }
      }
      if (keep.length === 1) {
        const e = keep[0], f = es.find((f) => f[2] < e[2] && f[0] !== e[0] && !related(e[0], f[0]));
        if (f) { drop.add(e[0]); why.set(e[0], { reason: 'unrelated', against: [f[0]], againstCode: f[1], againstChain: f[3] }); }
      }
    }
    // dropped identities (why) are not listed as conflicts: a shorter or equally short identity in the same map won
    const kept = out.filter((e) => !drop.has(e[0]));
    cache.set(s, kept);
    return kept;
  }

  /** The atlas sites (of the members) that a site of the same map is or lies inside, through that map's hierarchy. */
  function liftTo(hit, memberSet) {
    if (memberSet.has(hit)) return [hit];
    const m = mapOf.get(hit);
    return chains(hit).filter(([o, code]) => code === 'S' && memberSet.has(o) && mapOf.get(o) === m).map(([o]) => o);
  }

  /** The region of a site in an atlas (a list of sites of one map): {region, code, steps} or {tie: [...], code, steps} or null */
  function regionIn(site, members, memberSet = new Set(members)) {
    if (memberSet.has(site)) return { region: site, code: 'I', steps: 0, paths: { [site]: { chain: [], via: site } } };
    const atlasMap = mapOf.get(members[0]);
    // the sites of the atlas map that this site is or lies inside
    let hits = chains(site, true).filter(([o, code]) => (code === 'I' || code === 'S') && mapOf.get(o) === atlasMap).map(([o, code, n, chain]) => [o, code, n, chain]);
    if (mapOf.get(site) === atlasMap) hits.push([site, 'I', 0, []]);
    if (!hits.length) return null;
    // the most specific: drop a hit that another hit lies inside
    const inside = (a, b) => chains(a).some(([o, code]) => o === b && code === 'S');
    const specific = hits.filter((h) => !hits.some((h2) => h2[0] !== h[0] && inside(h2[0], h[0])));
    if (specific.length) hits = specific;
    const fewest = Math.min(...hits.map((h) => h[2]));
    hits = hits.filter((h) => h[2] === fewest);
    // lift each to its atlas site; hits above the atlas level give none
    const found = [];
    for (const [o, code, n, chain] of hits) for (const r of liftTo(o, memberSet)) found.push([r, r === o ? code : 'S', n, chain, o]);
    if (!found.length) return null;
    let names = [...new Set(found.map((c) => c[0]))];
    // synonyms (sites identical to each other, such as PHT00-36 and PHT00-TL) are one region: the first name
    names = names.filter((n, i) => !names.slice(0, i).some((p) => chains(p).some(([o, code]) => o === n && code === 'I')));
    // how each region was reached: the chain to the hit, and the hit (the region itself, or a site inside it in the atlas map)
    const paths = Object.fromEntries(names.map((n) => { const f = found.find((c) => c[0] === n); return [n, { chain: f[3], via: f[4] }]; }));
    return names.length === 1 ? { region: names[0], code: found.find((c) => c[0] === names[0])[1], steps: fewest, paths }
                              : { tie: names.sort(), code: found[0][1], steps: fewest, paths };
  }

  return { rels, raw, chains, regionIn, conflicts, related };
}

const WORDS = { I: 'is identical to', S: 'lies inside', L: 'contains', O: 'overlaps' };
/** A chain as readable lines, one relation each: "A lies inside B (stated in paper)". */
export function chainLines(rels, chain) {
  return chain.map((k) => {
    const r = rels[k >= 0 ? k : -1 - k]; if (!r) return '?';
    const [a, c, b, paper] = r, [x, code, y] = k >= 0 ? [a, c, b] : [b, INVERSE[c], a];
    return `${x} ${WORDS[code] || code} ${y}  (${paper})`;
  });
}

/** A chain as text: "A I B (paper) → B S C (paper)". */
export function chainText(rels, chain) {
  return chain.map((k) => {
    const r = rels[k >= 0 ? k : -1 - k]; if (!r) return '?';
    const [a, c, b, paper] = r;
    return k >= 0 ? `${a} ${c} ${b} (${paper})` : `${b} ${INVERSE[c]} ${a} (${paper})`;
  }).join('  →  ');
}
