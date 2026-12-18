// QRT, the quick version of ORT, computed on the fly: which brain sites stand for which, following
// chains of the relations stated between brain maps. Successor of QRT_MappingPaths of the 2014
// database. Input: build/connectivity/relations.json and the brain site list of the published
// cocomac-data. Pure code: no DOM, no fetching; runs in the browser and in node.
//
// Rules (options in brackets):
//  - the curators' Corrected_RelationCode replaces RelationCode; "-" drops the relation
//  - only I (identical), S (A inside B) and L (A contains B) are followed: never O (overlap) or E/C (laminae)
//  - relations found by SORT (PDC_Relation S) are left out [sort: true includes them]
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
//  - a site's region in an atlas (a list of sites, such as CHARM level 5): the atlas site it is
//      identical to, else the most specific atlas site it lies inside (one that contains no other
//      candidate), else the one reached in the fewest steps; regions tied on all of that are returned
//      as a tie, unless they are synonyms (identical to each other)

export const INVERSE = { I: 'I', S: 'L', L: 'S' };
const FOLLOW = new Set(['I', 'S', 'L']);
const combine = (a, b) => (a === 'I' ? b : b === 'I' || a === b ? a : null);

/**
 * @param relations [[A, RelationCode, Corrected_RelationCode|null, B, paper, PDC_Relation], ...]
 * @param mapOf     site -> its brain map
 */
export function createQrt(relations, mapOf, { maxSteps = 4, sort = false, prune = true } = {}) {
  const rels = [], adj = new Map();
  relations.forEach(([a, code, corrected, b, paper, pdc]) => {
    const c = corrected || code;
    if (!FOLLOW.has(c) || (pdc === 'S' && !sort) || !a || !b || a === b) return;
    const k = rels.push([a, c, b, paper, pdc]) - 1;
    if (!adj.has(a)) adj.set(a, []);
    if (!adj.has(b)) adj.set(b, []);
    adj.get(a).push([b, c, k]);
    adj.get(b).push([a, INVERSE[c], -1 - k]);
  });
  const rawCache = new Map(), prunedCache = new Map();
  const conflicts = new Map();       // site -> [[other, codes, steps]]

  /** Shortest chains from s, one result per other site: [[other, code, steps, chain], ...] */
  function raw(s) {
    if (rawCache.has(s)) return rawCache.get(s);
    const best = new Map(), seen = new Set([`${s}\u0000I`]), q = [[s, 'I', []]], out = [], conf = [];
    for (let qi = 0; qi < q.length; qi++) {
      const [site, code, chain] = q[qi];
      if (chain.length === maxSteps) continue;
      for (const [other, c, k] of adj.get(site) || []) {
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
      else conf.push([other, found.split(''), steps]);
    }
    rawCache.set(s, out);
    if (conf.length) conflicts.set(s, conf);
    return out;
  }

  const related = (a, b) => raw(a).some(([o]) => o === b);
  const endpoints = (k) => { const r = rels[k >= 0 ? k : -1 - k]; return [r[0], r[2]]; };

  /** The chains from s after pruning: [[other, code, steps, chain], ...] */
  function chains(s) {
    if (prunedCache.has(s)) return prunedCache.get(s);
    const out = raw(s);
    if (!prune) { prunedCache.set(s, out); return out; }
    const byMap = new Map(), drop = new Set(), own = mapOf.get(s);
    for (const e of out) { const m = mapOf.get(e[0]); if (!byMap.has(m)) byMap.set(m, []); byMap.get(m).push(e); }
    for (const [m, es] of byMap) {
      if (m === own) {                 // its own map: stated synonyms, and the map's own hierarchy
        for (const e of es) if ((e[1] === 'I' && e[2] > 1) || e[3].some((k) => endpoints(k).some((x) => mapOf.get(x) !== m))) drop.add(e[0]);
        continue;
      }
      const ident = es.filter((e) => e[1] === 'I');
      if (!ident.length) continue;
      const fewest = Math.min(...ident.map((e) => e[2])), keep = ident.filter((e) => e[2] === fewest);
      for (const e of ident) if (e[2] > fewest || keep.length > 1) drop.add(e[0]);
      if (keep.length === 1) {
        const e = keep[0];
        if (es.some((f) => f[2] < e[2] && f[0] !== e[0] && !related(e[0], f[0]))) drop.add(e[0]);
      }
    }
    if (drop.size) {
      const conf = conflicts.get(s) || [];
      for (const e of out) if (drop.has(e[0])) conf.push([e[0], ['I', 'pruned'], e[2]]);
      conflicts.set(s, conf);
    }
    const kept = out.filter((e) => !drop.has(e[0]));
    prunedCache.set(s, kept);
    return kept;
  }

  /** The region of a site in an atlas (a list of sites): {region, code, steps} or {tie: [...], code, steps} or null */
  function regionIn(site, members, memberSet = new Set(members)) {
    if (memberSet.has(site)) return { region: site, code: 'I', steps: 0 };
    const m = new Map(chains(site).map(([o, c, n]) => [o, [c, n]]));
    const cands = members.filter((o) => m.has(o) && (m.get(o)[0] === 'I' || m.get(o)[0] === 'S')).map((o) => [o, ...m.get(o)]);
    const ident = cands.filter((c) => c[1] === 'I');
    let pick = ident.length ? ident : cands;
    if (!ident.length && pick.length > 1) {            // the most specific: drop a region that contains another candidate
      const specific = pick.filter((c) => !pick.some((c2) => c2[0] !== c[0] && chains(c2[0]).some(([o, code]) => o === c[0] && code === 'S')));
      if (specific.length) pick = specific;
    }
    if (!pick.length) return null;
    const fewest = Math.min(...pick.map((c) => c[2]));
    pick = pick.filter((c) => c[2] === fewest);
    let names = [...new Set(pick.map((c) => c[0]))];
    // synonyms (sites identical to each other, such as PHT00-36 and PHT00-TL) are one region: the first name
    names = names.filter((n, i) => !names.slice(0, i).some((p) => chains(p).some(([o, code]) => o === n && code === 'I')));
    return names.length === 1 ? { region: names[0], code: pick[0][1], steps: pick[0][2] } : { tie: names.sort(), code: pick[0][1], steps: fewest };
  }

  return { rels, raw, chains, regionIn, conflicts, related };
}

/** A chain as text: "A I B (paper) → B S C (paper)". */
export function chainText(rels, chain) {
  return chain.map((k) => {
    const r = rels[k >= 0 ? k : -1 - k]; if (!r) return '?';
    const [a, c, b, paper] = r;
    return k >= 0 ? `${a} ${c} ${b} (${paper})` : `${b} ${INVERSE[c]} ${a} (${paper})`;
  }).join('  →  ');
}
