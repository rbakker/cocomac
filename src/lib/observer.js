// A marker file for tractogram.observer (its graph format, a Data Package: docs/graph-format.md of tractogram.observer)
// with the connections of one brain site: a point per region (the site's own region and its partners' regions),
// placed in that region of a label volume of the observer package, and a link per partner.
//
// regionsData: public/observer/regions.json (scripts/observer-regions.py): per atlas key (CHARM-5, ...) the table
// (label volume) and, per CoCoMac region, the region acronyms of that table it covers; per table its rows.
// The file carries its own copy of the region rows it needs: a group row per CoCoMac region (no index), with the
// label values it covers below it. The observer places a group at the deepest point of the union of its labels.

// strongest label: dense 3, moderate 2, sparse 1, present with unspecified strength 0.5, absent only 0
const STRENGTH = { dense: 3, moderate: 2, sparse: 1, unspecified: 0.5 };
const strengthOf = (g) => {
  if (!g) return null;
  if (!g.injections) return 0;
  for (const k of ['dense', 'moderate', 'sparse', 'unspecified']) if (g.byDensity[k]) return STRENGTH[k];
  return 0.5;
};
// role sets colour and size of a point; the direction of a connection is carried by the link cones
const ROLES = [
  { value: 'source', label: 'injection site', color: [255, 210, 0], size: 1 },
  { value: 'linked', label: 'connected', color: [200, 200, 200], size: 0.667 },
  { value: 'absent', label: 'tested, absent', color: [110, 110, 110], size: 0.667 },
];
// the direction of each end of a link: outgoing (site -> region) red, incoming (region -> site) blue
const DIRECTIONS = [
  { value: 'efferent', label: 'outgoing (site → region)', color: [225, 50, 40] },
  { value: 'afferent', label: 'incoming (region → site)', color: [80, 80, 210] },
];

/**
 * x: the selected site; own: its region {region, atlas} (or null / a tie: then it is listed but not placed);
 * groups: {in: [...], out: [...]} from groupEvidence; regionName(region) for display; pageUrl(site) for links.
 * Returns {json, placed, unplaced} (unplaced: names of regions without a place in the package).
 */
export function buildMarkers({ x, xName, own, groups, regionsData, regionName, summary, pageUrl, citation }) {
  const tables = new Map();                // table -> {rows: [[index, acr, parent]], used: Set of label acrs}
  const children = new Map();               // per table: acr -> child acrs (from the package's hierarchy)
  for (const [t, v] of Object.entries(regionsData.tables)) {
    const m = new Map();
    for (const [, acr, parent] of v.rows) if (parent) { if (!m.has(parent)) m.set(parent, []); m.get(parent).push(acr); }
    children.set(t, m);
  }
  const indexOf = (t) => new Map(regionsData.tables[t].rows.map(([i, a]) => [a, i]));
  const indexes = new Map(Object.keys(regionsData.tables).map((t) => [t, indexOf(t)]));
  const leaves = (t, acr, out = []) => {                     // the labels (rows with an index) at or below acr
    const i = indexes.get(t).get(acr);
    if (i !== null && i !== undefined) out.push([i, acr]);
    for (const c of children.get(t).get(acr) || []) leaves(t, c, out);
    return out;
  };
  // a group row per CoCoMac region; a label can belong to one group only (a value used twice is an error)
  function place(region, atlas) {
    const a = atlas && regionsData.atlases[atlas], acrs = a && a.regions[region];
    if (!acrs) return null;
    const t = a.table, id = `${atlas}:${regionName(region)}`;
    if (!tables.has(t)) tables.set(t, { groups: new Map(), owner: new Map() });
    const tab = tables.get(t);
    if (tab.groups.has(id)) return { table: t, id };
    const labs = [...new Map(acrs.flatMap((acr) => leaves(t, acr)).map(([i, acr]) => [acr, i])).entries()];
    if (!labs.length || labs.some(([acr]) => tab.owner.has(acr))) return null;
    for (const [acr] of labs) tab.owner.set(acr, id);
    tab.groups.set(id, labs);
    return { table: t, id };
  }

  // the regions: the selected site's, then the partners' (in and out merged)
  const rows = [], links = [], unplaced = [];
  const partners = new Map();
  for (const dir of ['in', 'out']) for (const g of groups[dir]) {
    if (g.region === null || g.tie) { unplaced.push(`${g.region === null ? 'unmapped' : regionName(g.region)} (${dir === 'in' ? 'afferent' : 'efferent'})`); continue; }
    const k = `${g.atlas}|${g.region}`;
    if (!partners.has(k)) partners.set(k, { region: g.region, atlas: g.atlas });
    partners.get(k)[dir] = g;
  }
  const tableCols = Object.keys(regionsData.tables);
  const row = (id, name, atlas, role, where, extra) => {
    const r = { id, name, atlas: atlas || null, role, ...extra };
    for (const t of tableCols) r[`region_${t}`] = where && where.table === t ? where.id : null;
    rows.push(r);
    return r;
  };
  // the selected site in its region of the chosen atlas; else, when it is itself a region of an atlas in the
  // package (FV91-V4 has no CHARM-5 region, but is an FV91 area), there
  // (a tie, e.g. area_7a / area_7b: the first of the tied regions that can be placed); without a position for the
  // selected site none of the links can be drawn
  // own: one candidate or a list of them (its region in the chosen atlas first, then in the package's other atlases)
  let ownWhere = null, ownAtlas = null;
  const cands = [].concat(own || []).filter(Boolean);
  const self = Object.entries(regionsData.atlases).find(([, v]) => v.regions[x]);   // the site is itself an area of the package
  if (self) cands.splice(cands.length && cands[0] === [].concat(own || [])[0] ? 1 : 0, 0, { region: x, atlas: self[0] });
  for (const o of cands) {
    for (const r of o.tie || [o.region]) if ((ownWhere = place(r, o.atlas))) break;
    if (ownWhere) { ownAtlas = o.atlas; break; }
  }
  if (!ownWhere) {
    const a = Object.entries(regionsData.atlases).find(([, v]) => v.regions[x]);
    if (a) { ownWhere = place(x, a[0]); ownAtlas = a[0]; }
  }
  row(x, xName ? `${x}: ${xName}` : x, ownAtlas, 'source', ownWhere,
    { afferent: null, efferent: null, afferent_injections: null, efferent_injections: null, papers: null,
      afferent_summary: null, efferent_summary: null, url: pageUrl(x) });
  if (!ownWhere) unplaced.unshift(`${x} (the selected site: not in the package's atlases)`);
  for (const p of partners.values()) {
    const where = place(p.region, p.atlas), name = regionName(p.region);
    const inS = strengthOf(p.in), outS = strengthOf(p.out);
    const role = inS > 0 || outS > 0 ? 'linked' : 'absent';           // absent: only absent connections
    const id = `${p.atlas}:${name}`;
    row(id, name, p.atlas, role, where, {
      afferent: inS, efferent: outS,
      afferent_injections: p.in ? p.in.injections : null, efferent_injections: p.out ? p.out.injections : null,
      papers: (p.in ? p.in.papers : 0) + (p.out ? p.out.papers : 0) || null,
      afferent_summary: p.in ? summary(p.in) : null, efferent_summary: p.out ? summary(p.out) : null,
      url: pageUrl(p.region) });
    if (!where) unplaced.push(`${name} (${p.atlas}: not in the package)`);
    links.push({ from: x, to: id, '>>strength': outS, '<<strength': inS,
      efferent_injections: p.out ? p.out.injections : null, afferent_injections: p.in ? p.in.injections : null });
  }

  const num = (name, description, extra = {}) => ({ name, type: 'number', description, ...extra });
  const regionTables = [...tables.entries()].flatMap(([t, tab]) => {
    const v = regionsData.tables[t];
    const data = [['index', 'acr', 'parent']];
    for (const [id, labs] of tab.groups) { data.push([null, id, null]); for (const [acr, i] of labs) data.push([i, acr, id]); }
    return [
      { name: v.volume.name, path: v.volume.path, mediatype: 'application/x-nifti', title: v.title },
      { name: `cocomac-${t}-regions`, type: 'table', title: `${v.title}: the regions used by the markers`, data,
        schema: { fields: [{ name: 'index', type: 'integer', description: 'value in the label volume' },
                           { name: 'acr', type: 'string', constraints: { required: true } },
                           { name: 'parent', type: 'string' }],
                  primaryKey: ['acr'], foreignKeys: [{ fields: ['parent'], reference: { fields: ['acr'] } }] },
        geometry: { region: { volume: v.volume.name, index: 'index' } } },
    ];
  });
  const used = tableCols.filter((t) => tables.has(t));
  const head = ['id', 'name', 'atlas', 'role', 'afferent', 'efferent', 'afferent_injections', 'efferent_injections', 'papers',
    'afferent_summary', 'efferent_summary', 'url', ...used.map((t) => `region_${t}`)];
  const pkg = {
    $schema: 'https://tractogram.observer/schema/graph-v1.json',
    name: `cocomac-${x.toLowerCase().replace(/[^a-z0-9._-]+/g, '-')}`,
    title: `CoCoMac: connections of ${x}`,
    description: `Afferent and efferent connections of ${x} in CoCoMac, one point per region (placed in the region, not at a measured position). ` +
      `Strength: the strongest label among the independent injections (3 dense, 2 moderate, 1 sparse, 0.5 present with unspecified strength, 0 absent only).`,
    space: regionsData.space,
    homepage: pageUrl(x),
    citation,
    sources: [{ title: 'CoCoMac (Bakker et al. 2012)', path: 'https://doi.org/10.3389/fninf.2012.00030' }],
    resources: [
      ...regionTables,
      { name: 'regions', type: 'table', title: `Regions connected with ${x}`,
        data: [head, ...rows.map((r) => head.map((c) => r[c] ?? null))],
        schema: {
          fields: [
            { name: 'id', type: 'string', constraints: { required: true, unique: true } },
            { name: 'name', type: 'string' },
            { name: 'atlas', type: 'string', description: 'the atlas the region belongs to' },
            { name: 'role', type: 'string', categories: ROLES },
            num('afferent', 'strongest label of the projections from this region to the selected site', { range: [0, 3], group: 'Afferent' }),
            num('efferent', 'strongest label of the projections from the selected site to this region', { range: [0, 3], group: 'Efferent' }),
            { name: 'afferent_injections', type: 'integer', description: 'independent injections showing the afferent connection', group: 'Afferent', title: 'injections' },
            { name: 'efferent_injections', type: 'integer', description: 'independent injections showing the efferent connection', group: 'Efferent', title: 'injections' },
            { name: 'papers', type: 'integer', description: 'papers reporting the connection (both directions)' },
            { name: 'afferent_summary', type: 'string', group: 'Afferent', title: 'summary' },
            { name: 'efferent_summary', type: 'string', group: 'Efferent', title: 'summary' },
            { name: 'url', type: 'string', description: 'this region in the Axonal projections service of cocomac.org' },
            ...used.map((t) => ({ name: `region_${t}`, type: 'string', description: `the region in ${regionsData.tables[t].title}` })),
          ],
          primaryKey: ['id'],
          foreignKeys: used.map((t) => ({ fields: [`region_${t}`], reference: { resource: `cocomac-${t}-regions`, fields: ['acr'] } })),
        },
        geometry: { region: used.map((t) => ({ fields: [`region_${t}`] })), default_hemisphere: 'L' },
        style: { color_by: 'role', size_by: 'role', size_mm: 1.5 } },
      { name: 'connections', type: 'table', title: `Connections of ${x}`,
        data: [['from', 'to', '>>strength', '<<strength', '>>direction', '<<direction', 'efferent_injections', 'afferent_injections'],
               ...links.map((l) => [l.from, l.to, l['>>strength'], l['<<strength'], 'efferent', 'afferent', l.efferent_injections, l.afferent_injections])],
        schema: {
          fields: [
            { name: 'from', type: 'string' }, { name: 'to', type: 'string' },
            num('>>strength', `from ${x} to the region: strongest label`, { direction: 'from-to', of: 'strength', range: [0, 3] }),
            num('<<strength', `from the region to ${x}: strongest label`, { direction: 'to-from', of: 'strength' }),
            { name: '>>direction', type: 'string', direction: 'from-to', of: 'direction', categories: DIRECTIONS },
            { name: '<<direction', type: 'string', direction: 'to-from', of: 'direction' },
            { name: 'efferent_injections', type: 'integer' }, { name: 'afferent_injections', type: 'integer' },
          ],
          foreignKeys: [{ fields: ['from'], reference: { resource: 'regions', fields: ['id'] } },
                        { fields: ['to'], reference: { resource: 'regions', fields: ['id'] } }],
        },
        style: { width_by: 'strength', width_mm: [0.1, 1.0], color_by: 'direction', two_way: 'cones' } },
    ],
  };
  const placed = rows.filter((r) => used.some((t) => r[`region_${t}`])).length;
  return { json: pkg, placed, total: rows.length, unplaced };
}
