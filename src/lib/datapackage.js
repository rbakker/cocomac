// A data package for tractogram.observer (its zip-package and graph formats) with a whole connectome:
// cocomac_matrix_<EXTRA>.dp.zip. Pure: builds the manifest (datapackage.json), the CSV texts and the list of files to
// fetch from the data site; the page fetches them and zips everything.
//
// Inside:
//   the NMT v2 sym template (webm + sidecar) and the label volumes the regions are in (left hemisphere);
//   per volume a region table describing the chosen cut: a group per connectome region over the level-6 labels it
//     covers (any CHARM / SARM level, splits, PHT00ctx groups), so one finest-level volume serves every selection;
//   'regions': a point per connectome region, placed in it, with the injections that test it;
//   'connections': a link per pair of regions, A -> B in the >> columns and B -> A in the << columns
//     (best estimate as the width, maximum, injections, all injections; red outgoing, blue incoming cones);
//   matrix.csv (source, target, max, best, extended, injections, papers), evidence.csv, references.bib;
//   provenance: the data commit, the settings, when and where it was made.

// where the files are: 'site:' on cocomac.org (public/observer/: the NMT template and the CHARM/SARM volume, which come
// from the NMT v2 distribution), else on the data site (cocomac-data: the fits of PHT00, M132 and FV91); a list is
// tried in turn. The package keeps each file's own name. Meshes (.glb) are optional: without them the observer builds
// region surfaces from the label volume.
export const FILES = {
  template: { webm: ['site:observer/NMT_v2.0_sym_SS.webm'], sidecar: ['site:observer/NMT_v2.0_sym_SS.webm.json'],
              title: 'NMT v2.0 sym, skull-stripped (Jung et al. 2021)' },
  'charm-sarm': ['site:observer/CHARM_SARM_in_NMTv2sym_left.nii.gz'],
  pht00: ['atlases/CBCetal15/PHT00_labels_in_NMTv2sym_left.nii.gz'],
  m132: ['atlases/M132/M132_labels_in_NMTv2sym_left.nii.gz'],
  fv91: ['atlases/FV91/FV91_labels_in_NMTv2sym_left.nii.gz'],
};
export const MESHES = {
  'charm-sarm': ['site:observer/CHARM_SARM_in_NMTv2sym_left.glb'],
  pht00: ['atlases/CBCetal15/PHT00_labels_in_NMTv2sym_left.glb'],
  m132: ['atlases/M132/M132_labels_in_NMTv2sym_left.glb'],
  fv91: ['atlases/FV91/FV91_labels_in_NMTv2sym_left.glb'],
};
const base = (list) => list[0].split('/').pop();
// the papers behind each label volume (their reference and DOI from bibliography.json of the data site)
const ATLAS_PAPERS = { 'charm-sarm': ['JTSetal21', 'HGJetal21'], pht00: ['PHT00', 'CBCetal15'], m132: ['MERetal14'], fv91: ['FV91'] };
const sourcesOf = (t, biblio) => (ATLAS_PAPERS[t] || []).map((p) => {
  const b = (biblio || {})[p] || {}, first = (b.authors || [p])[0].split(',')[0];
  const who = (b.authors || []).length > 2 ? `${first} et al.` : (b.authors || []).map((a) => a.split(',')[0]).join(' and ') || p;
  return { title: `${who} ${b.year || ''}${b.title ? ': ' + b.title : ''}`.trim(), ...(b.doi ? { path: `https://doi.org/${b.doi}` } : {}) };
});
const NUM = { '3': 3, '2': 2, X: 2, '1': 1, '0': 0 };          // best estimate as a width: X counts as a 2
const CODES = [{ value: '3', label: 'dense' }, { value: '2', label: 'moderate' }, { value: 'X', label: 'present, strength not given' },
  { value: '1', label: 'sparse' }, { value: '0', label: 'absent' }];
const DIRECTIONS = [
  { value: 'efferent', label: 'from the row region (A) to B', color: [225, 50, 40] },
  { value: 'afferent', label: 'from B to the row region (A)', color: [80, 80, 210] },
];

/** CHARM5, CHARM5-SARM5, CHARM5s (with splits), CHARM5_to_SARM5 (other targets): the name's short form. */
export function extraName(srcSel, tgtSel, same) {
  const side = (sel) => ['cortical', 'subcortical'].map((g) => sel[g]).filter(Boolean)
    .map((a) => a.key.replace(/\*$/, '').replace(/-(\d)$/, '$1') + (a.key.endsWith('*') ? 's' : '')).join('-') || 'none';
  return same ? side(srcSel) : `${side(srcSel)}_to_${side(tgtSel)}`;
}

const csvCell = (v) => { const s = v === null || v === undefined ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const csv = (head, rows) => [head.join(','), ...rows.map((r) => r.map(csvCell).join(','))].join('\n') + '\n';

/**
 * last: the page's result {srcs, tgts, res: {cells, testedOut, testedIn, dropped}, strengths, srcSel, tgtSel};
 * regionsData: public/observer/regions.json; siteInfo: Map site -> brainsites row; regionName(site);
 * source: provenance(...) of ui.js; settings: the page's settings; same: targets = sources.
 * Returns {extra, filename, manifest, texts: {path: text}, fetch: [{from, as}], unplaced}.
 */
export function buildDataPackage({ last, regionsData, siteInfo, regionName, source, settings, same, bibText, rules, biblio }) {
  const { srcs, tgts, res, strengths } = last;
  const extra = extraName(last.srcSel, last.tgtSel, same);
  const tables = regionsData.tables;

  // a CoCoMac region -> {table, acrs}: the mapping of regions.json, else (CHARM / SARM, any level) by name
  const where = new Map();
  for (const a of Object.values(regionsData.atlases)) for (const [r, acrs] of Object.entries(a.regions)) if (!where.has(r)) where.set(r, { table: a.table, acrs });
  const cs = tables['charm-sarm'], csAcrs = new Set(cs ? cs.rows.map((x) => x[1]) : []);
  const locate = (r) => {
    if (where.has(r)) return where.get(r);
    const suf = r.slice(r.indexOf('-') + 1);
    if (r.startsWith('JTSetal21-') && csAcrs.has(suf)) return { table: 'charm-sarm', acrs: [suf] };
    if (r.startsWith('HGJetal21-') && csAcrs.has('SARM:' + suf)) return { table: 'charm-sarm', acrs: ['SARM:' + suf] };
    return null;
  };
  // per table: children, and each label's row
  const info = new Map();
  for (const [t, v] of Object.entries(tables)) {
    const kids = new Map(), row = new Map();
    for (const x of v.rows) { row.set(x[1], x); if (x[2]) { if (!kids.has(x[2])) kids.set(x[2], []); kids.get(x[2]).push(x[1]); } }
    info.set(t, { kids, row });
  }
  const leaves = (t, acr, out = []) => {
    const I = info.get(t), x = I.row.get(acr);
    if (x && x[0] !== null && x[0] !== undefined) out.push(x);
    for (const c of I.kids.get(acr) || []) leaves(t, c, out);
    return out;
  };

  // the region tables: a group per connectome region over its labels; a region that is one label is that label's row
  const regionTables = new Map();        // table -> {rows: [[index, acr, parent, name, color]], owner: Map label -> region, ids: Set}
  const placeOf = new Map(), unplaced = [];
  const all = [...new Set([...srcs, ...tgts])];
  // the finest regions claim their labels first: where an atlas lists an area and its parts (FV91 CIT, CITd, CITv),
  // the parts are placed and the area only if labels are left for it
  const cand = all.map((r) => {
    const w = locate(r);
    return { r, w, labs: w ? [...new Map(w.acrs.flatMap((a) => leaves(w.table, a)).map((x) => [x[1], x])).values()] : [] };
  }).sort((x, y) => x.labs.length - y.labs.length);
  for (const { r, w, labs } of cand) {
    if (!w) { unplaced.push(r); continue; }
    if (!regionTables.has(w.table)) regionTables.set(w.table, { rows: [], owner: new Map(), ids: new Set() });
    const T = regionTables.get(w.table);
    if (!labs.length || labs.some((x) => T.owner.has(x[1]))) { unplaced.push(r); continue; }   // a label in two regions
    const info0 = siteInfo.get(r), color = labs[0][4] || null;
    if (labs.length === 1) {
      T.rows.push([labs[0][0], labs[0][1], null, (info0 && info0.FullName) || labs[0][3], labs[0][4]]);
      T.owner.set(labs[0][1], r); T.ids.add(labs[0][1]); placeOf.set(r, { table: w.table, id: labs[0][1] });
      continue;
    }
    let id = regionName(r);
    while (T.ids.has(id) || info.get(w.table).row.has(id) && !w.acrs.includes(id)) id += "'";
    if (labs.some((x) => x[1] === id)) id = `${id} (group)`;
    T.ids.add(id);
    T.rows.push([null, id, null, (info0 && info0.FullName) || regionName(r), color]);
    for (const x of labs) { T.rows.push([x[0], x[1], id, x[3], x[4]]); T.owner.set(x[1], r); T.ids.add(x[1]); }
    placeOf.set(r, { table: w.table, id });
  }
  const used = [...regionTables.keys()];
  const fileOf = (t) => base(FILES[t]);

  // points
  const nOut = (r) => (res.testedOut.get(r) || new Set()).size, nIn = (r) => (res.testedIn.get(r) || new Set()).size;
  const srcSet = new Set(srcs), tgtSet = new Set(tgts);
  const pointHead = ['id', 'name', 'full_name', 'role', 'efferents_tested', 'afferents_tested', 'color', ...used.map((t) => `region_${t}`)];
  const pointRows = all.map((r) => {
    const p = placeOf.get(r), lab = p && regionTables.get(p.table).rows.find((x) => x[1] === p.id);
    return [r, regionName(r), (siteInfo.get(r) || {}).FullName || null, srcSet.has(r) && tgtSet.has(r) ? 'both' : srcSet.has(r) ? 'source' : 'target',
      srcSet.has(r) ? nOut(r) : null, tgtSet.has(r) ? nIn(r) : null, (lab && lab[4]) || null, ...used.map((t) => (p && p.table === t ? p.id : null))];
  });

  // links: a row per pair; A -> B in >>, B -> A in <<
  const pairs = new Map();
  for (const k of strengths.keys()) {
    const [s, t] = k.split('\u0000');
    if (s === t) continue;                                        // the diagonal: in matrix.csv only
    const [a, b] = s < t ? [s, t] : [t, s];
    const key = `${a}\u0000${b}`;
    if (!pairs.has(key)) pairs.set(key, { a, b });
    pairs.get(key)[s === a ? 'ab' : 'ba'] = strengths.get(k);
  }
  const linkHead = ['from', 'to', '>>strength', '<<strength', '>>max', '<<max', '>>best', '<<best', '>>injections', '<<injections',
    '>>all', '<<all', '>>direction', '<<direction'];
  const linkRows = [...pairs.values()].map(({ a, b, ab, ba }) => [a, b,
    ab ? NUM[ab.best] : null, ba ? NUM[ba.best] : null, ab ? ab.max : null, ba ? ba.max : null, ab ? ab.best : null, ba ? ba.best : null,
    ab ? ab.injections : null, ba ? ba.injections : null, ab ? ab.extended : null, ba ? ba.extended : null, 'efferent', 'afferent']);

  // the plain tables
  const matrixRows = [];
  for (const s of srcs) for (const t of tgts) {
    const st = strengths.get(`${s}\u0000${t}`);
    if (st) matrixRows.push([s, t, st.max, st.best, st.extended, st.injections, st.papers]);
  }
  const evidenceRows = [...res.cells.values()].flat().map((e) => [e.src.region, e.tgt.region, e.iid, e.inj.SameAs || null, e.inj.Paper,
    e.inj.Tracer, e.label[1] === 'T' ? 'anterograde' : 'retrograde', e.inj.BrainSite, e.label[3], e.label[4], e.label[5], e.label[6] ?? null,
    e.label[2], e.large ? 1 : 0]);

  const num = (name, description, extra = {}) => ({ name, type: 'number', description, ...extra });
  const str = (name, description, extra = {}) => ({ name, type: 'string', description, ...extra });
  const int = (name, description, extra = {}) => ({ name, type: 'integer', description, ...extra });
  const manifest = {
    $schema: 'https://tractogram.observer/schema/graph-v1.json',
    name: `cocomac-matrix-${extra.toLowerCase().replace(/[^a-z0-9._-]+/g, '-')}`,
    title: `CoCoMac connectome ${extra}`,
    description: `Axonal connections between ${srcs.length} source and ${tgts.length} target regions in CoCoMac (${extra}), ` +
      `placed in atlases fitted to NMT v2 sym (left hemisphere). Each region is a point in that region (not a measured position); ` +
      `a link joins two regions, A -> B in the >> columns and B -> A in the << columns. Strength per cell: the strongest label of each ` +
      `independent injection (3 dense, 2 moderate, X present, 1 sparse, 0 absent); best estimate and maximum over the injections. ` +
      `matrix.csv has every cell, evidence.csv every piece of evidence, references.bib the studies.`,
    space: 'NMT_v2.0_sym',
    view: used.length ? { bounds: fileOf(used[0]), from: 'left' } : undefined,
    version: source.data_commit ? source.data_commit.slice(0, 7) : undefined,
    created: source.downloaded,
    homepage: source.page,
    citation: 'Bakker R, Wachtler T, Diesmann M (2012) CoCoMac 2.0 and the future of tract-tracing databases. Front. Neuroinform. 6:30. doi:10.3389/fninf.2012.00030; and the studies in references.bib',
    sources: [
      { title: 'CoCoMac (Bakker et al. 2012)', path: 'https://doi.org/10.3389/fninf.2012.00030' },
      ...(source.data_commit_url ? [{ title: `cocomac-data, commit ${source.data_commit.slice(0, 7)} (${(source.data_commit_date || '').slice(0, 10)})`, path: source.data_commit_url }] : []),
    ],
    cocomac: { ...source, settings, rules, sources: srcs, targets: tgts, left_out: res.dropped, regions_not_placed: unplaced },
    resources: [
      { name: 'nmt', path: base(FILES.template.webm), role: 'anat', title: FILES.template.title },
      { name: 'nmt-sidecar', path: base(FILES.template.sidecar), role: 'sidecar' },
      ...used.flatMap((t, i) => [
        { name: t, path: fileOf(t), role: 'label', title: tables[t].title, visible: i === 0, sources: sourcesOf(t, biblio), meshes: `${t}-meshes` },
        { name: `${t}-meshes`, path: base(MESHES[t]), format: 'glb', mediatype: 'model/gltf-binary', title: `${tables[t].title} (region surfaces)` },
        { name: `${t}-regions`, type: 'table', title: `${tables[t].title}: the regions of this connectome`,
          data: [['index', 'acr', 'parent', 'name', 'color'], ...regionTables.get(t).rows],
          schema: { fields: [int('index', 'value in the label volume'), str('acr', 'the region (a group: a connectome region over its labels)', { constraints: { required: true } }),
                             str('parent', 'the connectome region a label belongs to'), str('name', 'full name'), str('color', 'colour')],
                    primaryKey: ['acr'], foreignKeys: [{ fields: ['parent'], reference: { fields: ['acr'] } }] },
          geometry: { region: { volume: t, index: 'index' } },
          style: { color_column: 'color', name_column: 'name' } },
      ]),
      { name: 'regions', type: 'table', title: 'The regions of the connectome',
        data: [pointHead, ...pointRows],
        schema: { fields: [str('id', 'CoCoMac site of the region', { constraints: { required: true, unique: true } }), str('name', 'short name'),
                           str('full_name', 'full name'), str('role', 'source, target or both', { categories: ['source', 'target', 'both'] }),
                           int('efferents_tested', 'independent anterograde injections in the region'), int('afferents_tested', 'independent retrograde injections in the region'),
                           str('color', 'colour of the region'), ...used.map((t) => str(`region_${t}`, `the region in ${tables[t].title}`))],
                  primaryKey: ['id'],
                  foreignKeys: used.map((t) => ({ fields: [`region_${t}`], reference: { resource: `${t}-regions`, fields: ['acr'] } })) },
        geometry: { region: used.map((t) => ({ fields: [`region_${t}`] })), default_hemisphere: 'L' },
        style: { color_column: 'color', size_mm: 1.2 } },
      { name: 'connections', type: 'table', title: 'Connections between the regions',
        data: [linkHead, ...linkRows],
        schema: { fields: [str('from'), str('to'),
          num('>>strength', 'from -> to: best estimate (X as 2)', { direction: 'from-to', of: 'strength', range: [0, 3] }),
          num('<<strength', 'to -> from: best estimate (X as 2)', { direction: 'to-from', of: 'strength' }),
          str('>>max', 'from -> to: maximum', { direction: 'from-to', of: 'max', categories: CODES }), str('<<max', 'to -> from: maximum', { direction: 'to-from', of: 'max' }),
          str('>>best', 'from -> to: best estimate', { direction: 'from-to', of: 'best', categories: CODES }), str('<<best', 'to -> from: best estimate', { direction: 'to-from', of: 'best' }),
          int('>>injections', 'from -> to: independent injections', { direction: 'from-to', of: 'injections' }), int('<<injections', 'to -> from: independent injections', { direction: 'to-from', of: 'injections' }),
          str('>>all', 'from -> to: all injections (3×4, 2×1, …)', { direction: 'from-to', of: 'all' }), str('<<all', 'to -> from: all injections', { direction: 'to-from', of: 'all' }),
          str('>>direction', '', { direction: 'from-to', of: 'direction', categories: DIRECTIONS }), str('<<direction', '', { direction: 'to-from', of: 'direction' })],
          foreignKeys: [{ fields: ['from'], reference: { resource: 'regions', fields: ['id'] } }, { fields: ['to'], reference: { resource: 'regions', fields: ['id'] } }] },
        style: { width_by: 'strength', width_mm: [0.1, 1.0], color_by: 'direction', two_way: 'cones' } },
      { name: 'matrix', type: 'table', path: 'matrix.csv', mediatype: 'text/csv', title: 'Every cell of the connectome (the diagonal included)',
        schema: { fields: [str('source'), str('target'), str('max', 'maximum', { categories: CODES }), str('best', 'best estimate', { categories: CODES }),
                           str('extended', 'all injections'), int('injections', 'independent injections'), int('papers', 'papers with a label found')] } },
      { name: 'evidence', type: 'table', path: 'evidence.csv', mediatype: 'text/csv', title: 'Every piece of evidence behind the cells',
        schema: { fields: [str('source'), str('target'), str('injection'), str('same_as'), str('paper'), str('tracer'), str('tracing'),
                           str('injection_site'), str('labelled_site'), str('density'), str('extent'), str('laminae'), str('hemisphere'), int('large')] } },
      { name: 'references', path: 'references.bib', mediatype: 'application/x-bibtex', title: 'The studies behind the connectome, the most important first (BibTeX)' },
    ],
  };
  const texts = {
    'matrix.csv': csv(['source', 'target', 'max', 'best', 'extended', 'injections', 'papers'], matrixRows),
    'evidence.csv': csv(['source', 'target', 'injection', 'same_as', 'paper', 'tracer', 'tracing', 'injection_site', 'labelled_site', 'density', 'extent', 'laminae', 'hemisphere', 'large'], evidenceRows),
    'references.bib': bibText,
  };
  // what to fetch; optional: a mesh, left out of the manifest (and its volume's 'meshes') when it is not found
  const fetchList = [{ from: FILES.template.webm, as: base(FILES.template.webm) }, { from: FILES.template.sidecar, as: base(FILES.template.sidecar) },
    ...used.flatMap((t) => [{ from: FILES[t], as: fileOf(t) }, { from: MESHES[t], as: base(MESHES[t]), optional: `${t}-meshes`, volume: t }])];
  return { extra, filename: `cocomac_matrix_${extra}.dp.zip`, manifest, texts, fetch: fetchList, unplaced };
}
