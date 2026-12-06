// Converts the Caret paint/surface_shape files in data-src/f99/ into compact
// files the browser can load: public/data/f99/index.json plus one binary file
// per data column (Uint16 labels for paint columns, Float64 values for shape
// columns, little-endian).
//
// Mirrors the header parsing of the old f99surface/f99.php:
//  - only `tag-column-name N name` columns are offered (`tag-column-name-skip` is ignored)
//  - the atlas abbreviation is the part of the column name before ': '
//
// Usage: node scripts/build-f99-data.mjs

import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const SRC = 'data-src/f99';
const OUT = 'public/data/f99';

const paintFiles = [
  'Macaque.F99.COMPOSITE.74k_f99.ascii.paint',
  'M129.R.Markov_CC10_Areas.74k_f99.paint',
  'M132.L.areas_F2-injection.74k_f99.paint',
  'Macaque.F99UA1.RegionalMap.73730.ascii.paint',
];
const shapeFiles = ['Macaque.F99.BOTH-HEMS_73730_ascii.surface_shape'];

function parseCaretFile(fname) {
  const lines = readFileSync(join(SRC, fname), 'utf8').split(/\r?\n/);
  let i = 0;
  const hdr = { columns: [] };
  for (; i < lines.length; i++) {
    const a = lines[i].trimEnd();
    if (a.startsWith('tag-BEGIN-DATA')) { i++; break; }
    const sp = a.indexOf(' ');
    if (sp < 0) continue;
    const tag = a.slice(0, sp), val = a.slice(sp + 1);
    if (tag === 'encoding') hdr.encoding = val;
    else if (tag === 'tag-number-of-nodes') hdr.nodes = +val;
    else if (tag === 'tag-number-of-columns') hdr.ncols = +val;
    else if (tag === 'tag-number-of-paint-names') hdr.nnames = +val;
    else if (tag === 'tag-column-name') {
      const sp2 = val.indexOf(' ');
      hdr.columns.push({ col: +val.slice(0, sp2), full: val.slice(sp2 + 1) });
    }
  }
  if (hdr.encoding !== 'ASCII') throw new Error(`${fname}: only ASCII encoding is supported`);
  // paint names
  const names = [];
  for (let k = 0; k < (hdr.nnames ?? 0); k++, i++) {
    const a = lines[i].trimEnd();
    const sp = a.indexOf(' ');
    names[+a.slice(0, sp)] = a.slice(sp + 1);
  }
  // data rows: "node v0 v1 ..."
  const rows = [];
  for (; i < lines.length; i++) {
    if (lines[i].trim() === '') continue;
    rows.push(lines[i].trim().split(' '));
  }
  if (rows.length !== hdr.nodes) throw new Error(`${fname}: expected ${hdr.nodes} rows, got ${rows.length}`);
  return { hdr, names, rows };
}

const abbrOf = (full) => { const p = full.indexOf(': '); return p < 0 ? full : full.slice(0, p); };

function convert(files, kind) {
  const out = [];
  files.forEach((fname, fi) => {
    const { hdr, names, rows } = parseCaretFile(fname);
    const entry = { file: fname, nodes: hdr.nodes, columns: [] };
    if (kind === 'paint') {
      entry.names = Array.from({ length: names.length }, (_, k) => names[k] ?? null);
      entry.namesFile = `${kind}${fi}_names.json`;
    }
    for (const { col, full } of hdr.columns) {
      const dataFile = `${kind}${fi}_c${col}.bin`;
      let buf;
      if (kind === 'paint') {
        const arr = new Uint16Array(hdr.nodes);
        rows.forEach((r, n) => {
          const v = +r[col + 1];
          if (!Number.isInteger(v) || v < 0 || v > 65535) throw new Error(`${fname}: bad label ${r[col + 1]}`);
          arr[n] = v;
        });
        buf = Buffer.from(arr.buffer);
      } else {
        const arr = new Float64Array(hdr.nodes);
        rows.forEach((r, n) => { arr[n] = parseFloat(r[col + 1]); });
        buf = Buffer.from(arr.buffer);
      }
      writeFileSync(join(OUT, dataFile), buf);
      entry.columns.push({ abbr: abbrOf(full), full, col, data: dataFile });
    }
    if (kind === 'paint') {
      writeFileSync(join(OUT, entry.namesFile), JSON.stringify(entry.names));
      delete entry.names;
    }
    out.push(entry);
  });
  return out;
}

if (new Uint8Array(new Uint16Array([1]).buffer)[0] !== 1) throw new Error('This script assumes a little-endian machine');
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
const index = {
  generated: new Date().toISOString().slice(0, 10),
  source: 'Van Essen lab Caret files on the F99 macaque atlas surface; see data-src/f99/',
  paint: convert(paintFiles, 'paint'),
  shape: convert(shapeFiles, 'shape'),
};
writeFileSync(join(OUT, 'index.json'), JSON.stringify(index, null, 1));
const n = index.paint.reduce((s, f) => s + f.columns.length, 0);
console.log(`Wrote ${n} paint columns and ${index.shape[0].columns.length} shape columns to ${OUT}`);
