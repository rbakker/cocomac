// What Axonal projections and Connectome construction show the same way: the element helper, data loading,
// the yellow hover box, the BibTeX references and the conflicts to curate. Browser only.

import { chainLines } from './qrt.js';

export const h = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null && v !== false) {
    if (k === 'class') e.className = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) e.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return e;
};
const plural = (k, w) => `${k} ${w}${k === 1 ? '' : 's'}`;

/** The data site (?data= overrides the published one), its connectivity folder, and a caching JSON loader. */
export function dataSource() {
  const d = new URLSearchParams(location.search).get('data');
  const DATA = d ? (d.endsWith('/') ? d : d + '/') : 'https://rbakker.github.io/cocomac-data/';
  const cache = new Map();
  const getJson = (url) => {
    if (!cache.has(url)) cache.set(url, fetch(url).then((r) => { if (!r.ok) throw new Error(`${url}: ${r.status}`); return r.json(); }));
    return cache.get(url);
  };
  return { DATA, Q: DATA + 'build/connectivity/', getJson };
}

/** An atlas in a menu: 'M132 (Markov et al. 2014)', not 'M132: M132 (...)'; 'CHARM-5: CHARM level 5 (...)'. */
export const atlasLabel = (key, label) => (label && label.startsWith(key + ' ') ? label : `${key}: ${label || key}`);

/** The data commit of the data site (build/commit.json: {sha, date}), or null. */
export async function dataVersion(getJson, DATA) {
  try { const c = await getJson(DATA + 'build/commit.json'); return c && c.sha ? c : null; } catch (e) { return null; }
}
/** '_fb14a7c': the short commit, for file names. */
export const versionTag = (v) => (v ? '_' + v.sha.slice(0, 7) : '');
/** 'data commit fb14a7c (2026-12-20)', for status lines and file headers. */
export const versionText = (v) => (v ? `data commit ${v.sha.slice(0, 7)} (${v.date.slice(0, 10)})` : 'data commit unknown');
/** Where a download came from: the data site and its commit, when, and the page with all its settings. */
export const provenance = (v, DATA) => ({
  data_site: DATA, data_commit: v ? v.sha : null, data_commit_date: v ? v.date : null,
  data_commit_url: v ? `https://github.com/rbakker/cocomac-data/commit/${v.sha}` : null,
  downloaded: new Date().toISOString(), page: location.href,
});

/** The yellow box: the text of data-tip, for any element inside container (hover, or tap on touch screens). */
export function installTips(container) {
  const box = document.getElementById('tipbox') || document.body.appendChild(h('div', { id: 'tipbox', hidden: true }));   // one box for all containers
  const place = (ev) => {
    const w = box.offsetWidth, hgt = box.offsetHeight;
    box.style.left = `${Math.max(4, Math.min(ev.clientX + 12, innerWidth - w - 8))}px`;
    box.style.top = `${ev.clientY + 16 + hgt > innerHeight ? ev.clientY - hgt - 10 : ev.clientY + 16}px`;
  };
  const show = (el, ev) => {
    const t = el && el.getAttribute('data-tip');
    if (!t) { box.hidden = true; return; }
    box.textContent = t; box.hidden = false; place(ev);
  };
  container.addEventListener('mouseover', (ev) => show(ev.target.closest('[data-tip]'), ev));
  container.addEventListener('mousemove', (ev) => { if (!box.hidden) place(ev); });
  container.addEventListener('mouseleave', () => { box.hidden = true; });
  container.addEventListener('click', (ev) => show(ev.target.closest('[data-tip]'), ev));
  return box;
}

const saveText = (text, name, type) => {
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name });
  document.body.appendChild(a); a.click(); a.remove();
};

// ---- references -------------------------------------------------------------------------------------------
const COCOMAC_BIB = { type: 'article', authors: ['Bakker, R', 'Wachtler, T', 'Diesmann, M'], year: 2012,
  title: 'CoCoMac 2.0 and the future of tract-tracing databases', journal: 'Front. Neuroinform.', volume: '6', pages: '30', doi: '10.3389/fninf.2012.00030' };
function bibtex(key, b, comment) {
  const f = [['author', (b.authors || []).join(' and ')], ['title', b.title && `{${b.title}}`], ['journal', b.journal],
    ['booktitle', b.booktitle], ['editor', b.editors && String(b.editors).split(/\s*,\s*/).join(' and ')], ['year', b.year],
    ['volume', b.volume], ['number', b.number], ['pages', b.pages && String(b.pages).replace(/-+/, '--')], ['publisher', b.publisher],
    ['address', b.address], ['isbn', b.isbn], ['pmid', b.pmid], ['doi', b.doi]];
  const lines = f.filter(([, v]) => v !== undefined && v !== null && v !== '');
  return h('div', { class: 'bibentry' }, h('span', { class: 'hint' }, `% ${comment}\n`), `@${b.type || 'misc'}{${key},\n`,
    ...lines.flatMap(([k, v], i) => [`  ${k} = {`, k === 'doi' ? h('a', { href: `https://doi.org/${v}` }, String(v)) : String(v), `}${i < lines.length - 1 ? ',' : ''}\n`]), '}\n');
}
/**
 * The studies behind a result as BibTeX, the most important first (injections with labels found, then all
 * injections, then pieces of evidence), after CoCoMac itself. evidence: [{iid, inj, absent}];
 * biblio: bibliography.json (or {}); catalogOf(paper): its catalog entry, the fallback.
 */
export function referenceSection(evidence, { biblio, catalogOf, siteRoot, filename, what = 'this result', version = null }) {
  const per = new Map();
  for (const e of evidence) {
    const p = e.inj.Paper; if (!per.has(p)) per.set(p, { found: new Set(), all: new Set(), pieces: 0 });
    const c = per.get(p); c.all.add(e.iid); if (!e.absent) c.found.add(e.iid); c.pieces++;
  }
  const order = [...per.entries()].sort(([a, x], [b, y]) => y.found.size - x.found.size || y.all.size - x.all.size || y.pieces - x.pieces || a.localeCompare(b));
  const entries = [bibtex('Bakker2012CoCoMac', COCOMAC_BIB, 'CoCoMac (see the citation policy)'),
    ...order.map(([p, c]) => {
      const s = catalogOf(p), b = (biblio || {})[p] || { type: 'misc', authors: s && s.Authors ? [s.Authors] : [], title: s && s.Title, year: s && s.Year };
      const absentOnly = c.all.size - c.found.size;
      return bibtex(p, b, `${plural(c.found.size, 'injection')} with labels found${absentOnly ? `, ${absentOnly} with absent labels only` : ''}; ${plural(c.pieces, 'piece')} of evidence`);
    })];
  const pre = h('pre', { class: 'bib' }, h('span', { class: 'hint' }, `% CoCoMac (cocomac.org), ${versionText(version)}, ${location.href}\n\n`), ...entries);
  const copy = h('button', { type: 'button' }, 'Copy BibTeX'), dl = h('button', { type: 'button' }, 'Download .bib');
  copy.addEventListener('click', async () => { try { await navigator.clipboard.writeText(pre.textContent || ''); copy.textContent = 'Copied'; } catch (e) { copy.textContent = 'Copy failed'; } });
  dl.addEventListener('click', () => saveText(pre.textContent || '', filename, 'application/x-bibtex'));
  return h('div', { class: 'apsection', id: 'references' },
    h('h3', {}, `References: ${per.size} stud${per.size === 1 ? 'y' : 'ies'}`),
    h('p', { class: 'hint' }, `The studies behind ${what}, the most important first (by the number of injections with labels found), after CoCoMac itself. Please cite them as the `,
      h('a', { href: siteRoot + 'main/citation_policy/' }, 'citation policy'), ' asks.'),
    h('p', {}, copy, ' ', dl), pre);
}

// ---- conflicts --------------------------------------------------------------------------------------------
const WORD = { I: 'is identical to', S: 'lies inside', L: 'contains' };
const SYM = { I: '=', S: '<', L: '>' };
/**
 * Real conflicts: chains of the same (shortest) length between two sites that disagree (= with <, = with >,
 * < with >). items: [{site, c}] with c from the QRT's conflicts. Shows at most `limit`, all in the download.
 */
export function conflictSection(items, rels, { intro, filename, limit = 200, version = null }) {
  const seen = new Set(), list = [];
  for (const { site, c } of items) {                     // a pair once, whichever end it was found from
    const k = [site, c.other].sort().join('\u0000');
    if (!seen.has(k)) { seen.add(k); list.push({ site, c }); }
  }
  list.sort((a, b) => a.site.localeCompare(b.site) || a.c.other.localeCompare(b.c.other));
  const chainList = (head, chain) => h('div', { class: 'cchain' }, h('div', {}, head), ...chainLines(rels, chain).map((l) => h('div', { class: 'rel' }, l)));
  const rows = list.slice(0, limit).map(({ site, c }) => h('details', { class: 'conflict' },
    h('summary', {}, h('b', {}, `${site} ${c.codes.map((k) => SYM[k]).join(' / ')} ${c.other}`),
      ` — chains of ${plural(c.steps, 'step')} disagree; ${c.used ? `used: ${site} ${SYM[c.used]} ${c.other}` : 'neither is used'}`),
    ...c.codes.map((k, i) => chainList(`${site} ${WORD[k] || k} ${c.other}:`, c.chains[i]))));
  const dl = h('button', { type: 'button' }, 'Download all (TSV)');
  dl.addEventListener('click', () => saveText([`# CoCoMac conflicts, ${versionText(version)}, ${location.href}`, 'site\tother\tcodes\tsteps\tused\tchains',
    ...list.map(({ site, c }) => [site, c.other, c.codes.map((k) => SYM[k]).join(' '), c.steps, c.used ? SYM[c.used] : '',
      c.codes.map((k, i) => chainLines(rels, c.chains[i]).join(' ; ')).join(' | ')].join('\t'))].join('\n') + '\n', filename, 'text/tab-separated-values'));
  return h('div', { class: 'apsection', id: 'conflicts' },
    h('h3', {}, `Conflicts to curate: ${list.length}`),
    h('p', { class: 'hint' }, list.length ? intro : 'The relations agree here (within the chosen number of steps).'),
    list.length ? h('p', {}, dl, list.length > limit ? h('span', { class: 'hint' }, ` (the first ${limit} are shown)`) : null) : null,
    ...rows);
}

const SHARED_CSS = `
.apsection h3 { margin: 1.4em 0 0.4em; }
.hint { color: #666; font-size: 90%; }
.tip { border-bottom: 1px dotted #888; cursor: help; }
pre.bib { background: #f8f8f4; border: 1px solid #e4e4d8; padding: 0.6em 0.8em; font-size: 85%; max-height: 30em; overflow: auto; white-space: pre-wrap; }
.bibentry { margin-bottom: 0.6em; }
details.conflict { border-top: 1px solid #f0e0c0; padding: 0.25em 0; }
details.conflict > summary { cursor: pointer; }
.cchain { margin: 0.4em 0 0.4em 1.4em; font-size: 90%; }
.cchain .rel { margin-left: 1.2em; color: #444; }
#tipbox { position: fixed; z-index: 100; max-width: 48em; background: #ffffcc; border: 1px solid #c8c080; border-radius: 3px;
  padding: 0.4em 0.6em; font-size: 85%; color: #222; white-space: pre-line; box-shadow: 0 2px 6px rgba(0,0,0,0.2); pointer-events: none; }
#tipbox[hidden] { display: none; }
`;
if (typeof document !== 'undefined' && !document.getElementById('cocomac-ui-css'))
  document.head.appendChild(Object.assign(document.createElement('style'), { id: 'cocomac-ui-css', textContent: SHARED_CSS }));
