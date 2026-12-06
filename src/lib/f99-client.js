// Browser helpers for the F99 tools: data loading, URL parameters, output.

const BASE = import.meta.env.BASE_URL.replace(/\/$/, '') + '/data/f99/';
const cache = new Map();

async function fetchOnce(file, kind) {
  if (!cache.has(file)) {
    cache.set(file, fetch(BASE + file).then((r) => {
      if (!r.ok) throw new Error(`Could not load ${file} (${r.status})`);
      return kind === 'json' ? r.json() : r.arrayBuffer();
    }));
  }
  return cache.get(file);
}

export const loadIndex = () => fetchOnce('index.json', 'json');
export const loadNames = (namesFile) => fetchOnce(namesFile, 'json');
export const loadLabels = async (file) => new Uint16Array(await fetchOnce(file, 'bin'));
export const loadShape = async (file) => new Float64Array(await fetchOnce(file, 'bin'));

/** Fill a <select> with atlas choices. */
export function fillSelect(select, choices, preferred) {
  select.innerHTML = '';
  for (const c of choices) {
    const o = document.createElement('option');
    o.value = c.abbr;
    o.textContent = c.abbr === c.full ? c.full : `${c.abbr} — ${c.full.slice(c.abbr.length + 2)}`;
    select.append(o);
  }
  if (choices.some((c) => c.abbr === preferred)) select.value = preferred;
}

/** Apply ?name=value query parameters to the form; returns true if ?run=1 was given. */
export function applyQuery(form) {
  const q = new URLSearchParams(location.search);
  for (const [k, v] of q) {
    const el = form.elements.namedItem(k);
    if (el && 'value' in el && [...(el.options ?? [])].some((o) => o.value === v)) el.value = v;
  }
  return q.get('run') === '1';
}

/** Put the current form values in the address bar, so the result can be linked to. */
export function updateQuery(form) {
  const q = new URLSearchParams(new FormData(form));
  q.set('run', '1');
  history.replaceState(null, '', `${location.pathname}?${q}`);
}

export function download(text, filename, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Render tab-separated text as an HTML table (first row and first column as headers). */
export function tsvToTable(tsv) {
  const table = document.createElement('table');
  table.className = 'result';
  tsv.replace(/\n$/, '').split('\n').forEach((line, i) => {
    const tr = table.insertRow();
    line.split('\t').forEach((cell, j) => {
      const td = document.createElement(i === 0 || j === 0 ? 'th' : 'td');
      td.textContent = cell;
      if (i > 0 && j > 0 && cell === '0') td.className = 'zero';
      tr.append(td);
    });
  });
  return table;
}

export const safeName = (s) => s.replace(/[^A-Za-z0-9._-]+/g, '_');
