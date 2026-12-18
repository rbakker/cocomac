"use strict";
/* ---------- state ---------- */
const S = {
  fs: null,            // {list(dir) -> names, read(path) -> text, write(path, text) | null}
  schema: null, defs: null, root: null,
  vocab: {},           // name -> {table, rows, key, file, dirty}
  sites: new Map(),    // global brain site name -> {map, FullName, SiteClass}
  papers: [],          // TextIDs available
  doc: null, file: null, dirty: false, sel: [],   // sel: path of the selected outline node
  errors: [], gridState: new Map(), handle: null,
  images: new Map(),   // figure file name (relative to figures/) -> PNG blob, added since the last save
  catalog: new Map(),  // TextID -> {Title, Year, Authors}: build/catalog.json, or collected from the papers
  side: "list",        // sidebar: "list" (the papers) or "outline" (the open paper)
  filter: "",          // filter of the paper list
  injections: new Map(),  // "<paper>-<Case>" -> {Paper, Case, Year, BrainSite, Tracer, SameAs}: build/injections.json, or collected
  autoCase: new WeakSet(),  // new injections whose Case is still the default name (follows their site and tracer)
  origTextID: null,    // the TextID the open paper had when it was opened (null for a new paper)
  docReadOnly: false,  // opened with Open file: saving downloads, whatever the source
  commit: null,        // {sha, date} of cocomac-data the files were read from (build/commit.json of the published data)
};
// The published data (rbakker/cocomac-data, .github/workflows/pages.yml); ?data=<url> reads another copy,
// e.g. ?data=http://localhost:8000/ for a clone served with `python -m http.server`.
const PUBLISHED = "https://rbakker.github.io/cocomac-data/";
// Schema keywords and values this editor understands; anything else in the schema gets a warning.
const KNOWN_X = { "x-table": null, "x-multiline": null, "x-vocabulary": ["brainsites", "acronyms", "tracers", "injections"],
                  "x-vocabulary-suggest": ["tracers"], "x-format": ["lines", "image"] };
const OUTLINE = new Set(["BrainMap", "InterMapRelations", "Methods", "Injections", "Results"]);
const ITEM_NODES = new Set(["Methods", "Injections", "Results"]);   // arrays whose items appear in the outline
const PAGE = 100;
const $ = (s, el = document) => el.querySelector(s);
const h = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (k === "class") e.className = v;
    else if (k === "dataset") Object.assign(e.dataset, v);
    else e.setAttribute(k, v === true ? "" : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) e.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return e;
};

/* ---------- file access ---------- */
async function dirHandleFS(dir) {
  async function sub(path, create) {
    const parts = path.split("/").filter(Boolean); let d = dir;
    for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p, { create });
    return [d, parts[parts.length - 1]];
  }
  return {
    name: dir.name, kind: "repo", canWrite: true,
    async list(path) { const out = []; let d = dir; for (const p of path.split("/").filter(Boolean)) d = await d.getDirectoryHandle(p);
                       for await (const [n, e] of d.entries()) if (e.kind === "file") out.push(n); return out; },
    async read(path) { const [d, n] = await sub(path, false); return (await (await d.getFileHandle(n)).getFile()).text(); },
    async write(path, text) { const [d, n] = await sub(path, true); const w = await (await d.getFileHandle(n, { create: true })).createWritable();
                              await w.write(text); await w.close(); },
    async readBlob(path) { const [d, n] = await sub(path, false); return (await d.getFileHandle(n)).getFile(); },
    async remove(path) { const [d, n] = await sub(path, false); await d.removeEntry(n); },
  };
}
function fileListFS(files) {
  const byPath = new Map();
  for (const f of files) byPath.set(f.webkitRelativePath.split("/").slice(1).join("/"), f);
  return {
    name: files[0] ? files[0].webkitRelativePath.split("/")[0] : "folder", kind: "folder", canWrite: false,
    async list(path) { const pre = path.replace(/\/?$/, "/"); return [...byPath.keys()].filter(k => k.startsWith(pre) && !k.slice(pre.length).includes("/")).map(k => k.slice(pre.length)); },
    async read(path) { const f = byPath.get(path); if (!f) throw new Error("missing " + path); return f.text(); },
    async readBlob(path) { const f = byPath.get(path); if (!f) throw new Error("missing " + path); return f; },
    write: null,
  };
}
function httpFS(base) {     // data read over http: the published site, or a clone served with python -m http.server
  return {
    name: base === PUBLISHED ? "cocomac.org" : base, kind: base === PUBLISHED ? "published" : "http", canWrite: false,
    async list(path) {      // static hosts (GitHub Pages) have no directory listing: <path>/index.json
      const ix = await fetch(base + path + "/index.json");
      if (ix.ok) return (await ix.json()).filter(n => n !== "index.json");
      const r = await fetch(base + path + "/"); if (!r.ok) throw new Error(path);
      const html = await r.text(); return [...html.matchAll(/href="([^"?/]+\.json)"/g)].map(m => decodeURIComponent(m[1])); },
    async read(path) { const r = await fetch(base + path); if (!r.ok) throw new Error(`${path}: ${r.status}`); return r.text(); },
    async readBlob(path) { const r = await fetch(base + path); if (!r.ok) throw new Error(`${path}: ${r.status}`); return r.blob(); },
    write: null,
  };
}

/* ---------- schema compatibility ---------- */
function checkSchema(schema) {      // the schema lives in cocomac-data: warn when it uses something this editor doesn't know
  const unknown = new Set();
  (function walk(o) {
    if (Array.isArray(o)) return o.forEach(walk);
    if (!o || typeof o !== "object") return;
    for (const [k, v] of Object.entries(o)) {
      if (k.startsWith("x-")) {
        if (!(k in KNOWN_X)) unknown.add(k);
        else if (KNOWN_X[k] && !KNOWN_X[k].includes(v)) unknown.add(`${k}: ${v}`);
      }
      walk(v);
    }
  })(schema);
  const w = $("#schemawarn");
  w.hidden = !unknown.size;
  w.textContent = unknown.size ? `The schema uses ${[...unknown].join(", ")}, which this editor does not know yet: those fields may show as plain text. Check before saving.` : "";
}

/* ---------- loading ---------- */
async function loadAll(fs) {
  S.fs = fs; status("loading…");
  S.schema = JSON.parse(await fs.read("schema/paper.schema.json"));
  S.defs = S.schema.$defs; S.root = S.schema;
  checkSchema(S.schema);
  for (const [name, key] of [["acronyms", "Key"], ["tracers", "Abbreviation"]]) {
    const v = JSON.parse(await fs.read(`vocabulary/${name}.json`));
    S.vocab[name] = { ...v, key, file: `vocabulary/${name}.json`, dirty: false, keys: new Set(v.rows.map(r => r[key])) };
  }
  S.papers = (await fs.list("papers")).filter(n => n.endsWith(".json")).map(n => n.slice(0, -5)).sort((a, b) => a.localeCompare(b));
  let idx = null;
  try { idx = JSON.parse(await fs.read("build/cocomac-db/brainsites.json")); } catch (e) { /* not built yet */ }
  try { S.commit = JSON.parse(await fs.read("build/commit.json")); } catch (e) { S.commit = null; }
  S.catalog = new Map(); S.sites = new Map(); S.injections = new Map();
  const local = fs.kind === "repo" || fs.kind === "folder";   // build/ in a clone is not tracked by git: it may be stale
  if (local) idx = null;
  let injIdx = null;
  if (!local) {
    try { for (const c of JSON.parse(await fs.read("build/catalog.json"))) S.catalog.set(c.TextID, c); } catch (e) { /* collected below */ }
    try { injIdx = JSON.parse(await fs.read("build/injections.json")); } catch (e) { /* collected below */ }
  }
  if (injIdx) for (const i of injIdx) S.injections.set(i.id, i);
  if (idx) for (const s of idx) S.sites.set(s.BrainSite, s);
  if (!idx || !injIdx) {                // read every paper once: brain sites, injections and the paper list
    status("indexing papers…");
    for (const p of S.papers) {
      const d = JSON.parse(await fs.read(`papers/${p}.json`)); catalogAdd(p, d); injectionsAdd(d);
      if (idx) continue;
      const bm = d.BrainMap; if (!bm) continue;
      for (const s of bm.BrainSites || []) S.sites.set(s.BrainSite, { BrainSite: s.BrainSite, map: bm.BrainMap, SiteClass: s.SiteClass,
        FullName: (S.vocab.acronyms.rows.find(r => r.Key === s.Acronym) || {}).FullName });
    }
  }
  $("#paperlist").replaceChildren(...S.papers.map(p => h("option", { value: p })));
  $("#paperpick").disabled = false; $("#btnnew").disabled = false;
  status(`${S.papers.length} papers, ${S.sites.size} brain sites`);
  const want = (S.doc && S.doc.TextID && S.papers.includes(S.doc.TextID) && !S.dirty) ? S.doc.TextID
             : new URLSearchParams(location.search).get("paper");
  if (want) await openPaper(want);
  else { S.side = "list"; renderSidebar(); }
  if (S.catalog.size < S.papers.length) fillCatalog(fs);   // titles for the list, in the background
}
function injectionsAdd(d) {          // the injections of a paper, named as compile.py names unnamed ones
  const taken = new Set(allInjections(d).map(([, i]) => i.Case).filter(c => c != null));
  for (const [m, i] of allInjections(d)) {
    let c = i.Case; if (c == null) { c = defaultCase(m.TracerSubstance, i.BrainSite, taken); taken.add(c); }
    S.injections.set(injId(d.TextID, c), { Paper: d.TextID, Case: c, Year: d.Year, BrainSite: i.BrainSite, Tracer: m.TracerSubstance, SameAs: i.SameAs });
  }
}
// an injection's ID, used in SameAs: <paper>-<Case>, the Case trimmed and each run of spaces as one _
// (as tools/spec.py injection_id: 'Case 3' and 'Case  3' in BP89 -> BP89-Case_3)
const injId = (paper, c) => `${paper}-${String(c).trim().replace(/\s+/g, "_")}`;
const allInjections = d => (d.Methods || []).flatMap(m => (m.Injections || []).map(i => [m, i]));
// tracer-site#n, as tools/spec.py (injection_case_name) names an injection without a Case
function defaultCase(tracer, site, taken) {
  const acr = site && site.includes("-") ? site.slice(site.indexOf("-") + 1) : (site || "?");
  const prefix = `${tracer || "?"}-${acr}#`;
  let n = 1; while (taken.has(prefix + n)) n++;
  return prefix + n;
}
function newInjection(method) {      // a new injection, named by default until the person names it
  const inj = {}, taken = new Set(allInjections(S.doc).map(([, i]) => i.Case).filter(Boolean));
  inj.Case = defaultCase(method && method.TracerSubstance, null, taken);
  S.autoCase.add(inj); return inj;
}
function renameAuto(inj, method) {   // a default name follows the site and tracer until the person changes it
  if (!S.autoCase.has(inj)) return;
  const taken = new Set(allInjections(S.doc).filter(([, i]) => i !== inj).map(([, i]) => i.Case).filter(Boolean));
  inj.Case = defaultCase(method && method.TracerSubstance, inj.BrainSite, taken);
}
function dedupeCases() {             // after a copy: a Case must stay unique within the paper
  const taken = new Set();
  for (const [m, i] of allInjections(S.doc)) {
    if (i.Case == null || taken.has(i.Case)) { delete i.SameAs; i.Case = defaultCase(m.TracerSubstance, i.BrainSite, taken); S.autoCase.add(i); }
    taken.add(i.Case);
  }
}
function catalogAdd(p, d) {
  const au = d.Authors || [], last = a => a.split(",")[0];
  S.catalog.set(p, { TextID: p, Title: d.Title, Year: d.Year,
    Authors: au.length ? last(au[0]) + (au.length > 2 ? " et al." : au.length === 2 ? " & " + last(au[1]) : "") : null });
}
async function fillCatalog(fs) {
  for (const p of S.papers) {
    if (S.fs !== fs) return;                // another source was opened meanwhile
    if (S.catalog.has(p)) continue;
    try { catalogAdd(p, JSON.parse(await fs.read(`papers/${p}.json`))); } catch (e) { /* skip */ }
  }
  if (S.side === "list") renderSidebar();
}
async function openPaper(textId) {
  if (S.dirty && !confirm("Discard unsaved changes?")) return;
  try { setDoc(JSON.parse(await S.fs.read(`papers/${textId}.json`)), `papers/${textId}.json`);
        const q = new URLSearchParams(location.search); q.set("paper", textId); history.replaceState(null, "", "?" + q); }
  catch (e) { alert(`Cannot open ${textId}: ${e.message}`); }
}
function setDoc(doc, file) {
  S.doc = doc; S.file = file; S.origTextID = doc.TextID || null; S.dirty = false; S.sel = []; S.gridState.clear(); S.docReadOnly = false;
  S.side = "outline"; render();
}
function newPaper() {
  if (S.dirty && !confirm("Discard unsaved changes?")) return;
  setDoc({ "$schema": "../schema/paper.schema.json", TextID: "", Title: "" }, null); S.dirty = true; render();
  history.replaceState(null, "", location.pathname + location.search.replace(/[?&]paper=[^&]*/, "").replace(/^&/, "?"));
}

/* ---------- schema helpers ---------- */
const resolve = s => (s && s.$ref) ? S.defs[s.$ref.split("/").pop()] : s;
const isArr = s => s && s.type === "array";
const isObj = s => { s = resolve(s); return s && s.type === "object"; };
const isScalar = s => !isArr(s) && !isObj(s);
const consts = s => s.oneOf && s.oneOf.filter(o => "const" in o);
function defAt(path) {                // schema of the value at path
  let s = S.root;
  for (const k of path) { s = resolve(s); s = typeof k === "number" ? s.items : s.properties[k]; }
  return resolve(s);
}
function get(path, root = S.doc) { let v = root; for (const k of path) { if (v == null) return undefined; v = v[k]; } return v; }
function set(path, value) {
  let v = S.doc; for (const k of path.slice(0, -1)) v = v[k];
  const last = path[path.length - 1];
  if (value === undefined || value === null || value === "") { if (Array.isArray(v)) v[last] = value; else delete v[last]; }
  else v[last] = value;
  if (last === "Case") S.autoCase.delete(v);
  const i = path.lastIndexOf("Injections");
  if (last === "BrainSite" && i >= 0 && path.length === i + 3) { renameAuto(v, get(path.slice(0, i))); syncPath(pkey([...path.slice(0, -1), "Case"])); }
  if (last === "TracerSubstance" && path.length === 3 && path[0] === "Methods")
    (v.Injections || []).forEach((inj, k) => { renameAuto(inj, v); syncPath(pkey([...path.slice(0, -1), "Injections", k, "Case"])); });
  touch(); syncPath(pkey(path));
}
function syncPath(dp) {                // other inputs showing the same value (a grid cell and its detail form), and labels that follow it
  document.querySelectorAll(`[data-path="${CSS.escape(dp)}"], [data-follows="${CSS.escape(dp)}"]`).forEach(el => {
    if (el === document.activeElement || !el._refresh) return; el._refresh();
  });
}
function touch() { S.dirty = true; validateSoon(); updateTitle(); }
function updateTitle() {
  document.title = (S.dirty ? "● " : "") + (S.doc ? (S.doc.TextID || "new paper") + " – " : "") + "CoCoMac paper editor";
  const b = $("#btnsave"), writes = S.fs && S.fs.canWrite && !S.docReadOnly;
  b.disabled = !(S.doc && S.dirty);
  b.title = writes ? `save into ${S.fs.name}` : "this copy is read-only: the changed file is downloaded";
}
function ordered(obj, schema) {       // keys in schema order, recursively: the files stay diff-friendly
  schema = resolve(schema);
  if (Array.isArray(obj)) return obj.map(x => ordered(x, schema && schema.items));
  if (!obj || typeof obj !== "object" || !schema || !schema.properties) return obj;
  const out = {};
  for (const k of Object.keys(schema.properties)) if (k in obj && obj[k] !== undefined && obj[k] !== null) out[k] = ordered(obj[k], schema.properties[k]);
  for (const k of Object.keys(obj)) if (!(k in out) && obj[k] !== undefined && obj[k] !== null) out[k] = obj[k];
  return out;
}
const docSites = () => new Map(((S.doc && S.doc.BrainMap && S.doc.BrainMap.BrainSites) || []).filter(s => s.BrainSite)
  .map(s => [s.BrainSite, { BrainSite: s.BrainSite, map: S.doc.BrainMap.BrainMap, SiteClass: s.SiteClass, own: true,
    FullName: (S.vocab.acronyms.rows.find(r => r.Key === s.Acronym) || {}).FullName }]));

/* ---------- validation ---------- */
let vTimer = null;
function validateSoon() { clearTimeout(vTimer); vTimer = setTimeout(() => { validate(); renderErrors(); markInvalid(); }, 250); }
function validate() {
  const errs = []; const own = docSites(); const ownMap = S.doc.BrainMap && S.doc.BrainMap.BrainMap;
  function walk(v, s, path) {
    s = resolve(s);
    if (v === undefined) return;
    const cs = consts(s || {});
    if (cs && cs.length) {
      const nullable = s.oneOf.some(o => o.type === "null");
      if (!(v === null && nullable) && !cs.some(o => o.const === v)) errs.push({ path, msg: `"${v}" is not one of the codes` });
      return;
    }
    const types = [].concat(s.type || []);
    const t = v === null ? "null" : Array.isArray(v) ? "array" : Number.isInteger(v) ? "integer" : typeof v;
    if (types.length && !types.includes(t) && !(t === "integer" && types.includes("number"))) { errs.push({ path, msg: `should be ${types.join(" or ")}, is ${t}` }); return; }
    if (t === "object") {
      for (const r of s.required || []) if (v[r] == null || v[r] === "") errs.push({ path: [...path, r], msg: `${r} is required` });
      for (const k of Object.keys(v)) {
        if (!(k in (s.properties || {}))) { if (!(path.length === 0 && k === "$schema")) errs.push({ path: [...path, k], msg: `unknown field ${k}` }); continue; }
        walk(v[k], s.properties[k], [...path, k]);
      }
    } else if (t === "array") v.forEach((x, i) => walk(x, s.items, [...path, i]));
    else if (t === "string") {
      if (s.format === "date" && !/^\d{4}-\d\d-\d\d$/.test(v)) errs.push({ path, msg: "date should be YYYY-MM-DD" });
      if (s.pattern && !new RegExp(s.pattern).test(v)) errs.push({ path: path.slice(0, -1), msg: `"${v}" should look like ${s.pattern === "^[^,]+, [^,]+$" ? "'LastName, Initials'" : s.pattern}` });
      const voc = s["x-vocabulary"];
      if (voc === "brainsites" && !own.has(v) && !S.sites.has(v)) errs.push({ path, msg: `brain site "${v}" is not defined in any paper` });
      if ((voc === "authors" || voc === "acronyms" || voc === "tracers") && !S.vocab[voc].keys.has(v)) errs.push({ path, msg: `"${v}" is not in ${voc}` });
    } else if (t === "number" || t === "integer") {
      if (s.minimum != null && v < s.minimum) errs.push({ path, msg: `should be ≥ ${s.minimum}` });
      if (s.maximum != null && v > s.maximum) errs.push({ path, msg: `should be ≤ ${s.maximum}` });
    }
  }
  walk(S.doc, S.root, []);
  // brain sites this paper defines: named after its map, and not defined by another paper
  ((S.doc.BrainMap && S.doc.BrainMap.BrainSites) || []).forEach((s, i) => {
    const p = ["BrainMap", "BrainSites", i, "BrainSite"];
    if (!s.BrainSite) return;
    if (ownMap && !s.BrainSite.startsWith(ownMap + "-")) errs.push({ path: p, msg: `site names start with the map's code: ${ownMap}-…` });
    const g = S.sites.get(s.BrainSite); if (g && g.map !== ownMap) errs.push({ path: p, msg: `${s.BrainSite} is already defined by map ${g.map}` });
  });
  // an injection is <paper>-<Case>: unique within the paper; SameAs names the first report, in an earlier paper
  const cases = new Map();
  (S.doc.Methods || []).forEach((m, mi) => (m.Injections || []).forEach((inj, ii) => {
    const p = ["Methods", mi, "Injections", ii];
    if (inj.Case != null) { const k = injId("", inj.Case);   // 'Case 3' and 'Case  3' have the same ID
      if (cases.has(k)) errs.push({ path: [...p, "Case"], msg: `Case "${inj.Case}" is used by another injection of this paper` }); cases.set(k, p); }
    const t = inj.SameAs; if (t == null) return;
    const target = S.injections.get(t);
    if (S.doc.TextID && t.startsWith(S.doc.TextID + "-") && (!target || target.Paper === S.doc.TextID)) errs.push({ path: [...p, "SameAs"], msg: "SameAs names an injection of another paper" });
    else if (!target) errs.push({ path: [...p, "SameAs"], msg: `SameAs "${t}" is not an injection ID (<paper>-<Case>, spaces as one _)` });
    else if (target.SameAs) errs.push({ path: [...p, "SameAs"], msg: `${t} has a SameAs itself: point to ${target.SameAs}` });
    else if ((target.Year || 0) > (S.doc.Year || 9999)) errs.push({ path: [...p, "SameAs"], msg: `${t} is in a later paper (${target.Year})` });
  }));
  // a TextID names one paper: changing it to that of another paper would overwrite or duplicate it
  if (S.doc.TextID && S.doc.TextID !== S.origTextID && S.papers.includes(S.doc.TextID))
    errs.push({ path: ["TextID"], msg: `TextID ${S.doc.TextID} is already used by another paper` });
  if (S.doc.TextID && !/^[^\/\\:*?"<>|]+$/.test(S.doc.TextID)) errs.push({ path: ["TextID"], msg: "TextID is used as a file name: no / \\ : * ? \" < > |" });
  S.errors = errs; return errs;
}
const pkey = p => p.join("/");
const plural = (t, n) => n === 1 ? t : /ae$|s$/.test(t) ? t : t + "s";
function renderErrors() {
  const n = S.errors.length, b = $("#errcount");
  b.textContent = n ? `${n} problem${n > 1 ? "s" : ""}` : "valid"; b.className = n ? "bad" : "ok";
  $("#errors").replaceChildren(h("div", { style: "display:flex;justify-content:space-between;margin-bottom:4px" },
      h("b", {}, n ? `${n} problems` : "No problems"), h("button", { class: "small", onclick: () => $("#errors").classList.remove("open") }, "close")),
    ...S.errors.slice(0, 300).map(e => h("div", { class: "e", onclick: () => goTo(e.path) }, e.msg, " ", h("code", {}, pkey(e.path)))));
  renderOutline();
}
function markInvalid() {
  const bad = new Set(S.errors.map(e => pkey(e.path)));
  document.querySelectorAll("[data-path]").forEach(el => el.classList.toggle("invalid", bad.has(el.dataset.path)));
}

/* ---------- outline ---------- */
function outlineNodes() {
  const d = S.doc, out = [];
  const errIn = p => S.errors.some(e => pkey(e.path).startsWith(pkey(p)) && (p.length === 0 ? !OUTLINE.has(e.path[0]) : true));
  const add = (path, label, n, depth) => out.push({ path, label, n, depth, bad: errIn(path) });
  add([], "Publication", null, 0);
  if (d.BrainMap) add(["BrainMap"], `Brain map ${d.BrainMap.BrainMap || ""}`, (n => `${n} ${plural("site", n)}`)((d.BrainMap.BrainSites || []).length), 0);
  add(["InterMapRelations"], "Inter-map relations", (d.InterMapRelations || []).length, 0);
  add(["Methods"], "Methods", (d.Methods || []).length, 0);
  (d.Methods || []).forEach((m, i) => {
    add(["Methods", i], `Method ${i + 1}: ${m.TracerSubstance || "?"}`, null, 1);
    (m.Injections || []).forEach((inj, j) => {
      add(["Methods", i, "Injections", j], `Injection ${inj.Case || inj.BrainSite || "?"}${inj.Case && !inj.Case.includes("#") && inj.BrainSite ? ` · ${inj.BrainSite}` : ""}${inj.SameAs ? " ⇢" : ""}`, null, 2);
      (inj.Results || []).forEach((r, k) => add(["Methods", i, "Injections", j, "Results", k],
        `Result ${k + 1}: ${({ S: "somata", T: "terminals" })[(r.Terminal_vs_Soma || "").toUpperCase()] || r.Terminal_vs_Soma || "?"}`,
        (n => `${n} ${plural("site", n)}`)((r.LabelledSites || []).length), 3));
    });
  });
  return out;
}
function sourceHeading() {
  const f = S.fs;
  if (!f) return ["Papers", ""];
  const commit = S.commit ? ` · commit ${S.commit.sha.slice(0, 7)} (${S.commit.date.slice(0, 10)})` : "";
  return {
    published: ["Papers on cocomac.org", `Read-only copy${commit}. Changes you save are downloaded as files.`],
    http: [`Papers at ${f.name}`, `Read-only copy${commit}. Changes you save are downloaded as files.`],
    repo: [`Papers in your repository “${f.name}”`, "Changes you save are written into this folder."],
    folder: [`Papers in folder “${f.name}”`, "Read-only. Changes you save are downloaded as files."],
  }[f.kind];
}
function renderSidebar() {
  const [title, note] = sourceHeading();
  if (S.side === "outline" && S.doc) {
    $("#sidehead").replaceChildren(h("div", { class: "back" },
      h("a", { onclick: () => { S.side = "list"; renderSidebar(); } }, "◂ All papers"),
      h("span", { class: "src" }, S.docReadOnly ? " (opened file)" : ` · ${title.replace(/^Papers /, "")}`)));
    return renderOutline();
  }
  const filter = h("input", { type: "search", placeholder: "filter: TextID, author, title, year", value: S.filter });
  filter.addEventListener("input", () => { S.filter = filter.value; renderPaperList(); });
  $("#sidehead").replaceChildren(
    h("button", { class: "primary loadrepo", onclick: loadRepository,
                  title: window.showDirectoryPicker ? "choose your clone of cocomac-data; Save changes then writes into it"
                                                   : "choose your clone of cocomac-data (this browser reads it only: saved changes are downloaded)" }, "Load local repository"),
    h("h2", {}, title), note ? h("p", { class: "note" }, note) : null, filter);
  renderPaperList();
}
function renderPaperList() {
  const words = S.filter.toLowerCase().split(/\s+/).filter(Boolean), cur = S.doc && S.doc.TextID;
  const rows = S.papers.map(p => S.catalog.get(p) || { TextID: p })      // every word must occur in TextID, authors, year or title
    .filter(c => { const t = [c.TextID, c.Authors, c.Year, c.Title].filter(v => v != null).join(" ").toLowerCase(); return words.every(w => t.includes(w)); });
  $("#outline").replaceChildren(...rows.map(c => h("div", {
      class: "item paper" + (c.TextID === cur ? " sel" : ""), title: c.Title || c.TextID,
      onclick: () => (c.TextID === cur && S.doc) ? (S.side = "outline", renderSidebar()) : openPaper(c.TextID) },
    h("div", {}, h("b", {}, c.TextID), c.Authors || c.Year ? h("span", { class: "n" }, `  ${[c.Authors, c.Year].filter(Boolean).join(", ")}`) : null),
    c.Title ? h("div", { class: "t" }, c.Title) : null)),
    rows.length ? null : h("p", { class: "note" }, S.papers.length ? "No paper matches the filter." : "loading…"));
}
function renderOutline() {
  if (!S.doc) return;
  if (S.side !== "outline") return renderSidebar();
  $("#outline").replaceChildren(...outlineNodes().map(o => h("div", {
      class: "item" + (pkey(o.path) === pkey(S.sel) ? " sel" : ""), style: `padding-left:${10 + o.depth * 14}px`,
      title: o.label, onclick: () => { S.sel = o.path; renderView(); renderOutline(); } },
    o.bad ? h("span", { class: "dot" }, "● ") : null, o.label, o.n != null ? h("span", { class: "n" }, `  ${o.n}`) : null)));
}

/* ---------- views ---------- */
function render() { updateTitle(); validate(); renderErrors(); renderView(); renderSidebar(); }
function renderView() {
  const v = $("#view"), path = S.sel, def = defAt(path), val = get(path);
  const title = path.length === 0 ? (S.doc.TextID || "New paper") : (def && def.title) || path[path.length - 1];
  const parts = [h("h2", {}, title)];
  if (path.length === 0) parts.push(h("div", { class: "sub" }, S.doc.Title || ""));
  if (isArr(defAt(path)) || Array.isArray(val)) {
    const key = path[path.length - 1];
    const arr = Array.isArray(val) ? val : null;
    parts.push(ITEM_NODES.has(key) ? listView(path, arr) : grid(path, arr));
  } else if (val === undefined && path.length) {
    parts.push(h("button", { onclick: () => { set(path, blank(def)); render(); } }, `Add ${title.toLowerCase()}`));
  } else parts.push(form(val, def, path, true));
  v.replaceChildren(...parts); markInvalid();
}
function listView(path, arr) {          // arrays shown in the outline (methods, injections, results)
  const items = arr || [], key = path[path.length - 1], itemDef = resolve(defAt(path).items);
  const label = (x, i) => key === "Methods" ? `Method ${i + 1}: ${x.TracerSubstance || "?"}` :
                          key === "Injections" ? `${x.Case || "?"}  ·  ${x.BrainSite || "?"}${x.Hemisphere ? " " + x.Hemisphere : ""}${x.SameAs ? "  ⇢ " + x.SameAs : ""}` :
                          `Result ${i + 1}: ${x.Terminal_vs_Soma || "?"}, ${(x.LabelledSites || []).length} labelled sites`;
  return h("div", { class: "list" },
    ...items.map((x, i) => h("div", { class: "row" },
      h("a", { onclick: () => { S.sel = [...path, i]; renderView(); renderOutline(); } }, label(x, i)),
      rowActions(path, i, () => { renderView(); renderOutline(); }))),
    h("button", { onclick: () => { const a = get(path) || []; if (!get(path)) set(path, a); a.push(newItem(path, itemDef)); touch(); S.sel = [...path, a.length - 1]; render(); } },
      `Add ${itemDef.title.toLowerCase()}`));
}
function rowActions(path, i, after) {
  const arr = () => get(path);
  const mv = d => { const a = arr(); const j = i + d; if (j < 0 || j >= a.length) return; [a[i], a[j]] = [a[j], a[i]]; touch(); after(); };
  return h("span", { class: "acts" },
    h("button", { class: "small", title: "move up", onclick: () => mv(-1) }, "↑"),
    h("button", { class: "small", title: "move down", onclick: () => mv(1) }, "↓"),
    h("button", { class: "small", title: "duplicate (without IDs)", onclick: () => { const a = arr(); a.splice(i + 1, 0, stripIds(structuredClone(a[i]))); dedupeCases(); touch(); after(); } }, "⧉"),
    h("button", { class: "small", title: "delete", onclick: () => { if (!confirm("Delete this entry?")) return; arr().splice(i, 1); if (!arr().length) set(path, undefined); touch(); after(); } }, "✕"));
}
function blank(def) {                  // a new object, with the schema's defaults filled in
  def = resolve(def); const o = {};
  for (const [k, ps] of Object.entries(def.properties || {})) if (ps.default !== undefined) o[k] = ps.default;
  return o;
}
function newItem(path, itemDef) {   // a new list item; an injection gets its default Case
  return path[path.length - 1] === "Injections" ? Object.assign(newInjection(get(path.slice(0, -1))), blank(itemDef)) : blank(itemDef);
}
function stripIds(o) { if (Array.isArray(o)) o.forEach(stripIds); else if (o && typeof o === "object") { delete o.ID; Object.values(o).forEach(stripIds); } return o; }

function form(obj, def, path, top) {
  def = resolve(def); obj = obj || {};
  const scal = [], sections = [];
  for (const [k, ps] of Object.entries(def.properties)) {
    if (k === "ID" || k === "$schema") continue;
    const p = [...path, k], s = resolve(ps);
    if (isScalar(ps)) { scal.push(h("label", { class: (def.required || []).includes(k) ? "req" : "", title: ps.description || "" }, ps.title || k), widget(p, ps)); continue; }
    if (OUTLINE.has(k) && top) {       // navigable parts: a link, not inline
      const v = obj[k];
      sections.push(h("div", { class: "links" }, h("a", { onclick: () => { S.sel = p; renderView(); renderOutline(); } },
        `${isArr(ps) ? s.title || k : resolve(ps).title}${Array.isArray(v) ? ` (${v.length})` : v ? "" : " (none)"} →`)));
      continue;
    }
    if (isArr(ps) && !isObj(ps.items)) {          // a list of strings (authors): one per line
      scal.push(h("label", { class: (def.required || []).includes(k) ? "req" : "", title: ps.description || "" }, ps.title || k), lines(p, ps));
      continue;
    }
    if (isArr(ps)) {
      sections.push(h("h3", {}, plural(resolve(ps.items).title, 2)), grid(p, obj[k]));
    } else {
      const sub = obj[k];
      sections.push(h("fieldset", {}, h("legend", {}, s.title, sub !== undefined ? h("button", { class: "small", style: "margin-left:8px",
          onclick: () => { if (confirm(`Remove ${s.title}?`)) { set(p, undefined); renderView(); } } }, "remove") : null),
        sub === undefined ? h("button", { onclick: () => { set(p, blank(s)); renderView(); } }, `Add ${s.title.toLowerCase()}`) : form(sub, s, p, false)));
    }
  }
  let injHint = null;                   // an injection shows its full name, <paper>-<Case>, and follows changes to it
  if (path[path.length - 2] === "Injections") {
    injHint = h("div", { class: "hint", dataset: { follows: pkey([...path, "Case"]) } });
    injHint._refresh = () => { const c = get([...path, "Case"]); injHint.textContent = c ? `injection ${injId(S.doc.TextID || "?", c)}` : "injection without a Case"; };
    injHint._refresh();
  }
  return h("div", {}, injHint,
    h("div", { class: "form" }, scal), sections);
}

/* ---------- grid: an array of objects as an editable table ---------- */
function grid(path, arr) {
  const itemDef = resolve(defAt(path).items), items = arr || [];
  const k = pkey(path), st = S.gridState.get(k) || { page: 0, filter: "", open: new Set() };
  S.gridState.set(k, st);
  const cols = Object.entries(itemDef.properties).filter(([n, ps]) => n !== "ID" && isScalar(ps));
  const nested = Object.entries(itemDef.properties).filter(([n, ps]) => !isScalar(ps));
  const match = x => !st.filter || JSON.stringify(x).toLowerCase().includes(st.filter.toLowerCase());
  const idx = items.map((x, i) => i).filter(i => match(items[i]));
  const pages = Math.max(1, Math.ceil(idx.length / PAGE)); st.page = Math.min(st.page, pages - 1);
  const shown = idx.slice(st.page * PAGE, st.page * PAGE + PAGE);
  const rerender = () => { const w = wrap.parentNode; if (w) w.replaceChild(grid(path, get(path)), wrap); markInvalid(); renderOutline(); };
  const body = [];
  for (const i of shown) {
    const x = items[i], p = [...path, i];
    body.push(h("tr", { dataset: { row: pkey(p) } },
      h("td", { class: "num" }, i + 1),
      ...cols.map(([n, ps]) => ps["x-multiline"]
        ? h("td", { class: "long", title: x[n] || "", dataset: { path: pkey([...p, n]) }, onclick: () => { st.open.add(i); rerender(); } }, x[n] ? String(x[n]).slice(0, 60) : "")
        : h("td", {}, widget([...p, n], ps, true))),
      h("td", { class: "acts" },
        h("button", { class: "small", title: "details", onclick: () => { st.open.has(i) ? st.open.delete(i) : st.open.add(i); rerender(); } }, st.open.has(i) ? "▾" : "▸"),
        rowActions(path, i, rerender))));
    if (st.open.has(i)) body.push(h("tr", { class: "detail" }, h("td", { colspan: cols.length + 2 }, form(x, itemDef, p, false))));
  }
  const bar = h("div", { class: "gridbar" },
    h("button", { onclick: () => { const a = get(path) || []; if (!get(path)) set(path, a); a.push(newItem(path, itemDef)); touch(); st.filter = ""; st.page = Math.floor((a.length - 1) / PAGE); st.open.add(a.length - 1); rerender(); } }, `Add ${itemDef.title.toLowerCase()}`),
    items.length > 10 ? h("input", { type: "text", placeholder: "filter…", value: st.filter, oninput: e => { st.filter = e.target.value; st.page = 0; const pos = e.target.selectionStart; rerender(); const f = $(`[data-filter="${k}"]`); if (f) { f.focus(); f.setSelectionRange(pos, pos); } }, dataset: { filter: k } }) : null,
    h("span", { class: "hint" }, `${idx.length}${idx.length !== items.length ? ` of ${items.length}` : ""} ${plural(itemDef.title.toLowerCase(), items.length)}`),
    pages > 1 ? h("span", {}, h("button", { class: "small", disabled: st.page === 0, onclick: () => { st.page--; rerender(); } }, "‹"),
      ` page ${st.page + 1} / ${pages} `, h("button", { class: "small", disabled: st.page >= pages - 1, onclick: () => { st.page++; rerender(); } }, "›")) : null);
  const table = h("table", { class: "grid" },
    h("thead", {}, h("tr", {}, h("th", {}, "#"), ...cols.map(([n, ps]) => h("th", { title: ps.description || "" }, ps.title || n)), h("th", {}, nested.length ? nested.map(([n]) => n).join(", ").slice(0, 40) : ""))),
    h("tbody", {}, body));
  const wrap = h("div", {}, bar, items.length ? h("div", { class: "grid-wrap" }, table) : null);
  return wrap;
}

/* ---------- widgets ---------- */
function widget(path, ps, compact) {
  const v = get(path), dp = pkey(path), cs = consts(ps);
  if (cs && cs.length) {
    const sel = h("select", { dataset: { path: dp }, title: ps.description || "", onchange: e => { const o = cs[e.target.selectedIndex - 1]; set(path, o ? o.const : undefined); } },
      h("option", { value: "" }, ""), ...cs.map(o => h("option", { selected: o.const === v, title: o.title }, compact ? String(o.const) : o.title.slice(0, 90))));
    if (v != null && !cs.some(o => o.const === v)) sel.append(h("option", { selected: true }, `⚠ ${v}`));
    if (compact) sel.style.width = "auto";
    sel._refresh = () => { const cur = get(path), i = cs.findIndex(o => o.const === cur); if (i >= 0 || cur == null) sel.selectedIndex = i + 1; };
    return sel;
  }
  const voc = ps["x-vocabulary"];
  if (voc) return combo(path, voc, compact);
  const types = [].concat(ps.type || "string");
  const plain = el => { el._refresh = () => { el.value = get(path) ?? ""; }; return el; };
  if (types.includes("integer") || types.includes("number")) {
    return plain(h("input", { type: "text", inputmode: "decimal", value: v ?? "", dataset: { path: dp }, style: compact ? "width:6em" : null,
      onchange: e => { const t = e.target.value.trim(); if (t === "") return set(path, undefined);
        const n = Number(t); set(path, Number.isFinite(n) && (types.includes("number") || Number.isInteger(n)) ? n : t); } }));
  }
  if (ps["x-format"] === "image") return compact ? plain(h("input", { type: "text", value: v ?? "", dataset: { path: dp }, readonly: true }))
                                                  : imageField(path, ps);
  if (ps.format === "date") return plain(h("input", { type: "date", value: v ?? "", dataset: { path: dp }, onchange: e => set(path, e.target.value || undefined) }));
  if (ps["x-multiline"] && !compact) {
    const ta = h("textarea", { dataset: { path: dp }, rows: Math.min(12, Math.max(2, String(v ?? "").split("\n").length + Math.floor(String(v ?? "").length / 110))),
      oninput: e => set(path, e.target.value === "" ? undefined : e.target.value) });
    ta.value = v ?? ""; return plain(ta);
  }
  const sug = ps["x-vocabulary-suggest"];
  const inp = h("input", { type: "text", value: v ?? "", dataset: { path: dp }, list: sug ? `dl-${sug}` : null, style: compact ? "min-width:8em" : null,
    oninput: e => set(path, e.target.value === "" ? undefined : e.target.value) });
  if (sug && !document.getElementById(`dl-${sug}`)) document.body.append(h("datalist", { id: `dl-${sug}` },
    ...S.vocab[sug].rows.map(r => h("option", { value: r.Abbreviation }, r.FullName || ""))));
  return plain(inp);
}
/* ---------- figure images (figures/<source paper>/..., see tools/figures.py) ---------- */
function figSlug(label) { return String(label).replace(/^\s*case\s*/i, "").replace(/[^A-Za-z0-9.]+/g, "-").replace(/^[-.]+|[-.]+$/g, "") || "x"; }
async function figBlob(name) {
  if (S.images.has(name)) return S.images.get(name);
  try { return S.fs.readBlob ? await S.fs.readBlob("figures/" + name) : null; } catch (e) { return null; }
}
async function sameBytes(a, b) {
  const x = new Uint8Array(await a.arrayBuffer()), y = new Uint8Array(await b.arrayBuffer());
  return x.length === y.length && x.every((v, i) => v === y[i]);
}
async function toPng(file) {
  if (file.type === "image/png") return file;
  const bmp = await createImageBitmap(file), c = document.createElement("canvas");
  c.width = bmp.width; c.height = bmp.height; c.getContext("2d").drawImage(bmp, 0, 0);
  return new Promise(r => c.toBlob(r, "image/png"));
}
async function figureName(path, png) {
  // path: [..., "Injections", i, "Coordinates", k, "figure_file"]
  const coord = get(path.slice(0, -1)) || {}, inj = get(path.slice(0, -3)) || {};
  const source = coord.figure_source || S.doc.TextID || "new";
  let label = inj.Case || null;                // as tools/place_injection.py: the Case in the figure's own paper
  if (source !== S.doc.TextID) {
    const t = inj.SameAs && S.injections.get(inj.SameAs);       // this injection is that one, or that one is this
    const o = t && t.Paper === source ? t : [...S.injections.values()].find(i => i.Paper === source && inj.Case && i.SameAs === injId(S.doc.TextID, inj.Case));
    label = o ? o.Case : null;
  }
  if (!label) {
    const d = new Uint8Array(await crypto.subtle.digest("SHA-256", await png.arrayBuffer()));
    return `${source}/${[...d].map(b => b.toString(16).padStart(2, "0")).join("").slice(0, 12)}.png`;
  }
  const base = `${source}/case-${figSlug(label)}_injection`;
  for (let k = 1; k < 100; k++) {
    const cand = base + (k === 1 ? "" : `-${k}`) + ".png", old = await figBlob(cand);
    if (!old || await sameBytes(old, png)) return cand;
  }
  throw new Error("too many figures named " + base);
}
function imageField(path, ps) {
  const box = h("div", { class: "imgfield", tabindex: 0, dataset: { path: pkey(path) }, title: ps.description || "" });
  const take = async file => {
    try { const png = await toPng(file), name = await figureName(path, png);
          S.images.set(name, png); set(path, name); show(); status(`figure figures/${name}: saved with the paper`); }
    catch (e) { alert("Figure not added: " + e.message); }
  };
  async function show() {
    const v = get(path), kids = [];
    if (v) {
      const b = await figBlob(v);
      kids.push(b ? h("img", { src: URL.createObjectURL(b), alt: v }) : h("div", { class: "hint" }, `⚠ figures/${v} not found`),
                h("div", { class: "hint" }, `figures/${v} `, h("button", { onclick: () => { set(path, undefined); show(); } }, "remove")));
    }
    const fin = h("input", { type: "file", accept: "image/*", onchange: e => e.target.files[0] && take(e.target.files[0]) });
    kids.push(h("div", { class: "hint" }, v ? "replace: " : "", "click here and paste (Ctrl+V) a screenshot, drop an image, or ", fin));
    box.replaceChildren(...kids);
  }
  box.addEventListener("paste", e => { const it = [...e.clipboardData.items].find(i => i.type.startsWith("image/"));
    if (it) { e.preventDefault(); take(it.getAsFile()); } });
  box.addEventListener("dragover", e => e.preventDefault());
  box.addEventListener("drop", e => { e.preventDefault(); const f = [...e.dataTransfer.files].find(f => f.type.startsWith("image/")); if (f) take(f); });
  box._refresh = show; show();
  return box;
}
function usedFigures(o, out = new Set()) {
  if (Array.isArray(o)) o.forEach(x => usedFigures(x, out));
  else if (o && typeof o === "object") for (const [k, v] of Object.entries(o)) k === "figure_file" && typeof v === "string" ? out.add(v) : usedFigures(v, out);
  return out;
}
function lines(path, ps) {
  const v = get(path) || [];
  const ta = h("textarea", { dataset: { path: pkey(path) }, rows: Math.max(3, Math.min(14, v.length + 1)),
    placeholder: "one per line, e.g.\nKennedy, H",
    oninput: e => { const a = e.target.value.split("\n").map(s => s.trim()).filter(Boolean); set(path, a.length ? a : undefined); } });
  ta.value = v.join("\n");
  ta._refresh = () => { ta.value = (get(path) || []).join("\n"); };
  return h("div", {}, ta, h("div", { class: "hint" }, ps.description || ""));
}
function vocabOptions(voc) {
  if (voc === "brainsites") {
    const own = docSites(), all = [...own.values()];
    for (const [n, s] of S.sites) if (!own.has(n)) all.push(s);
    return all.map(s => ({ value: s.BrainSite, label: s.BrainSite, info: [s.FullName, s.map].filter(Boolean).join(" · "), own: !!s.own, map: s.map }));
  }
  if (voc === "injections") {        // first reports in other papers (an injection with a SameAs is no first report)
    const own = [S.doc.TextID, S.origTextID];
    return [...S.injections].filter(([, i]) => !own.includes(i.Paper) && !i.SameAs).map(([id, i]) => ({ value: id,
      label: id, info: [i.Case !== id.slice(i.Paper.length + 1) ? `“${i.Case}”` : null, i.BrainSite, i.Tracer, i.Year].filter(Boolean).join(" · ") }));
  }
  const V = S.vocab[voc];
  if (voc === "tracers") return V.rows.map(r => ({ value: r.Abbreviation, label: r.Abbreviation, info: [r.FullName, r.Direction].filter(Boolean).join(" · ") }));
  return V.rows.map(r => voc === "authors" ? { value: r.Key, label: r.Key, info: [r.LastName, r.Initials_FirstName].filter(Boolean).join(", ") }
                                            : { value: r.Key, label: r.Acronym, info: r.FullName || "" });
}
function combo(path, voc, compact) {
  const dp = pkey(path), wrapEl = h("div", { class: "combo" });
  const inp = h("input", { type: "text", value: get(path) ?? "", dataset: { path: dp }, autocomplete: "off", style: compact ? "min-width:11em" : null });
  const hint = compact ? null : h("div", { class: "hint" });
  let pop = null, act = 0, opts = [], edited = false;
  inp._refresh = () => { inp.value = get(path) ?? ""; showHintSoon(); };
  const showHintSoon = () => setTimeout(showHint, 0);
  const ownMap = () => S.doc.BrainMap && S.doc.BrainMap.BrainMap;
  const showHint = () => { if (!hint) return; const o = vocabOptions(voc).find(o => o.value === inp.value); hint.textContent = o ? o.info : ""; };
  const close = () => { if (pop) { pop.remove(); pop = null; } };
  const choose = val => { inp.value = val; edited = false; set(path, val || undefined); close(); showHint(); markInvalid(); renderOutline(); };
  function open() {
    const q = inp.value.trim().toLowerCase(), all = vocabOptions(voc);
    const score = o => { const l = o.label.toLowerCase(), v = o.value.toLowerCase(), i = (o.info || "").toLowerCase();
      if (!q) return o.own ? 0 : 9; if (v === q || l === q) return 0; let s = v.startsWith(q) || l.startsWith(q) ? 1 :
        (v.split("-").pop().startsWith(q) ? 2 : v.includes(q) || l.includes(q) ? 3 : i.includes(q) ? 4 : 99);
      if (s < 99 && (o.own || (o.map && o.map === ownMap()))) s -= 0.5; return s; };
    opts = all.map(o => [score(o), o]).filter(([s]) => s < 99).sort((a, b) => a[0] - b[0] || a[1].value.localeCompare(b[1].value)).slice(0, 60).map(x => x[1]);
    act = 0; close();
    pop = h("div", { class: "pop" }, ...opts.map((o, i) => h("div", { class: "opt" + (i === act ? " act" : ""), onmousedown: e => { e.preventDefault(); choose(o.value); } },
      o.label, o.label !== o.value ? h("small", {}, `  ${o.value}`) : null, o.info ? h("small", {}, `  ${o.info}`) : null)));
    if (voc === "authors" || voc === "acronyms") pop.append(h("div", { class: "opt new", onmousedown: e => { e.preventDefault(); close(); newVocab(voc, inp.value, choose); } }, `＋ new ${voc.slice(0, -1)}…`));
    else if (!opts.length) pop.append(h("div", { class: "opt", style: "cursor:default" }, h("small", {}, voc === "injections"
      ? "no such injection: <paper>-<Case> of an injection in an earlier paper" : "no such site. A new site is added in this paper's brain map.")));
    wrapEl.append(pop);
  }
  inp.addEventListener("focus", open);
  inp.addEventListener("input", () => { edited = true; open(); });
  inp.addEventListener("blur", () => { setTimeout(close, 150); if (edited && (get(path) ?? "") !== inp.value) set(path, inp.value || undefined); edited = false; showHint(); });
  inp.addEventListener("keydown", e => {
    if (!pop) return; const els = pop.querySelectorAll(".opt");
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); act = Math.max(0, Math.min(opts.length - 1, act + (e.key === "ArrowDown" ? 1 : -1)));
      els.forEach((el, i) => el.classList.toggle("act", i === act)); els[act] && els[act].scrollIntoView({ block: "nearest" }); }
    else if (e.key === "Enter") { e.preventDefault(); if (opts[act]) choose(opts[act].value); }
    else if (e.key === "Escape") close();
  });
  wrapEl.append(inp); if (hint) wrapEl.append(hint); showHint();
  return wrapEl;
}
function newVocab(voc, typed, done) {
  const V = S.vocab[voc], dlg = $("#dlg");
  const f = voc === "authors" ? [["LastName", typed.split(",")[0] || ""], ["Initials_FirstName", (typed.split(",")[1] || "").trim()]]
                              : [["Acronym", typed], ["FullName", ""]];
  const ins = f.map(([n, v]) => [n, h("input", { type: "text", value: v })]);
  dlg.replaceChildren(h("h3", { style: "margin-top:0" }, `New ${voc.slice(0, -1)}`), h("div", { class: "form" }, ins.flatMap(([n, i]) => [h("label", {}, n), i])),
    h("div", { class: "hint" }, `It is added to vocabulary/${voc}.json when you save.`),
    h("div", { style: "display:flex;gap:8px;justify-content:flex-end;margin-top:12px" },
      h("button", { onclick: () => dlg.close() }, "Cancel"),
      h("button", { class: "primary", onclick: () => {
        const r = Object.fromEntries(ins.map(([n, i]) => [n, i.value.trim() || null]));
        let row;
        if (voc === "authors") { if (!r.LastName) return; const key = `${r.LastName.toUpperCase()}, ${r.Initials_FirstName || ""}`.trim();
          row = { Key: key, Summary: `${r.LastName}, ${r.Initials_FirstName || ""}`.trim(), LastName: r.LastName, Initials_FirstName: r.Initials_FirstName }; }
        else { if (!r.Acronym) return; const key = `${r.Acronym} - ${(r.FullName || "").toUpperCase()}`.trim();
          row = { Key: key, Summary: null, Acronym: r.Acronym, FullName: r.FullName, LegacyID: null, BrainInfoID: null }; }
        if (V.keys.has(row.Key)) { alert(`${row.Key} exists already`); return; }
        V.rows.push(row); V.keys.add(row.Key); V.dirty = true; S.dirty = true; updateTitle(); dlg.close(); done(row.Key);
      } }, "Add")));
  dlg.showModal();
}

/* ---------- navigation to a path (from the problem list) ---------- */
function goTo(path) {
  let node = [];                         // the deepest outline node containing path
  for (let i = 1; i <= path.length; i++) { const p = path.slice(0, i), last = p[p.length - 1];
    if ((OUTLINE.has(last) && typeof last === "string") || (typeof last === "number" && ITEM_NODES.has(p[p.length - 2]))) node = p; }
  S.sel = node; const rest = path.slice(node.length);
  // a grid row below the node: open its page and its details
  for (let i = 0; i < rest.length; i++) if (typeof rest[i] === "number") {
    const gp = pkey([...node, ...rest.slice(0, i)]), st = S.gridState.get(gp) || { page: 0, filter: "", open: new Set() };
    st.filter = ""; st.page = Math.floor(rest[i] / PAGE); st.open.add(rest[i]); S.gridState.set(gp, st);
  }
  renderView(); renderOutline();
  const el = document.querySelector(`[data-path="${CSS.escape(pkey(path))}"]`) || document.querySelector(`[data-row="${CSS.escape(pkey(path.slice(0, -1)))}"]`);
  if (el) { el.scrollIntoView({ block: "center" }); el.classList.add("flash-el"); if (el.focus) el.focus(); }
}

/* ---------- saving ---------- */
function serialize() { const d = ordered(S.doc, S.root); return JSON.stringify({ "$schema": "../schema/paper.schema.json", ...d }, null, 2) + "\n"; }
async function save() {
  document.activeElement && document.activeElement.blur();
  await new Promise(r => setTimeout(r, 0));
  validate(); renderErrors();
  if (!S.doc.TextID) { alert("The paper needs a TextID before it can be saved."); return goTo(["TextID"]); }
  if (S.errors.length && !confirm(`${S.errors.length} problems remain. Save anyway? (The compiler will refuse the file until they are fixed.)`)) return;
  const name = `papers/${S.doc.TextID}.json`;
  const writes = S.fs.canWrite && !S.docReadOnly;
  if (writes && name !== S.file && S.papers.includes(S.doc.TextID) && !confirm(`${name} exists. Overwrite it?`)) return;
  const text = serialize();
  const files = [[name, text], ...Object.values(S.vocab).filter(v => v.dirty).map(v => [v.file, JSON.stringify({ table: v.table, rows: v.rows }, null, 1) + "\n"])];
  const used = usedFigures(S.doc), imgs = [...S.images].filter(([n]) => used.has(n)).map(([n, b]) => ["figures/" + n, b]);
  // a changed TextID renames the paper: the file under the old name goes, or the repository holds the paper twice
  const renamedFrom = writes && S.file && S.file !== name && S.papers.includes(S.origTextID) ? S.file : null;
  if (renamedFrom && !confirm(`The TextID changed from ${S.origTextID} to ${S.doc.TextID}: the paper is saved as ${name} and ${renamedFrom} is removed. Continue?`)) return;
  if (writes) { for (const [p, t] of files) await S.fs.write(p, t); for (const [p, b] of imgs) await S.fs.write(p, b); }
  if (renamedFrom) {
    await S.fs.remove(renamedFrom);
    S.papers = S.papers.filter(p => p !== S.origTextID); S.catalog.delete(S.origTextID);
    $("#paperlist").replaceChildren(...S.papers.map(p => h("option", { value: p })));
    files.push([renamedFrom + " (removed)"]);
  }
  else {
    for (const [p, t] of files) { const a = h("a", { href: URL.createObjectURL(new Blob([t], { type: "application/json" })), download: p.split("/").pop() }); a.click(); }
    for (const [p, b] of imgs) { const a = h("a", { href: URL.createObjectURL(b), download: p.split("/").slice(1).join("__") }); a.click(); }
    if (imgs.length) alert(`Put the downloaded figure(s) in ${imgs.map(([p]) => p).join(", ")} (the download name is the path with __ for /).`);
  }
  files.push(...imgs);
  S.images.clear();
  Object.values(S.vocab).forEach(v => v.dirty = false);
  if (writes && !S.papers.includes(S.doc.TextID)) { S.papers.push(S.doc.TextID); S.papers.sort((a, b) => a.localeCompare(b));
    $("#paperlist").append(h("option", { value: S.doc.TextID })); catalogAdd(S.doc.TextID, S.doc); }
  S.file = name; S.origTextID = S.doc.TextID; S.dirty = false; updateTitle();
  status(`${writes ? "Saved" : "Downloaded"} ${files.map(f => f[0]).join(", ")}`);
}
function status(t) { $("#status").textContent = t; }

/* ---------- wiring ---------- */
// A question whose answer opens a file chooser: browsers only open one directly from a click,
// and a confirm() box in between uses that click up. So ask in our own dialog, whose button is the click.
function ask(title, text, okLabel, action) {
  const dlg = $("#dlg");
  dlg.replaceChildren(h("h3", { style: "margin-top:0" }, title), ...text.map(t => h("p", {}, t)),
    h("div", { class: "choices", style: "display:flex;gap:10px;justify-content:flex-end" },
      h("button", { onclick: () => dlg.close() }, "Cancel"),
      h("button", { class: "primary", onclick: () => { dlg.close(); action(); } }, okLabel)));
  dlg.showModal();
}
async function loadRepository() {  // edit: the person's clone of cocomac-data (File System Access API: Chrome, Edge)
  if (!window.showDirectoryPicker) return $("#btnopenfolder").onclick();   // Firefox, Safari: read the clone; saving downloads
  const pick = async () => {
    try { const d = await showDirectoryPicker({ mode: "readwrite" }); S.dirty = false; await loadAll(await dirHandleFS(d)); }
    catch (e) { if (e.name !== "AbortError") alert(e.message); }
  };
  if (!S.dirty) return pick();
  ask("Discard unsaved changes?", ["Loading a repository closes the open paper; your unsaved changes will be lost."], "Discard and choose folder…", pick);
}
$("#btnopenfolder").onclick = () => {
  if (!S.dirty) return $("#dirin").click();
  ask("Discard unsaved changes?", ["Opening a folder closes the open paper; your unsaved changes will be lost."],
      "Discard and choose folder…", () => { S.dirty = false; $("#dirin").click(); });
};
$("#dirin").onchange = e => { const f = [...e.target.files]; e.target.value = ""; if (f.length) loadAll(fileListFS(f)).catch(err => alert(err.message)); };
$("#paperpick").onchange = e => { const t = e.target.value.trim(); if (S.papers.includes(t)) { openPaper(t); e.target.value = ""; } };
$("#btnnew").onclick = newPaper;
$("#btnsave").onclick = () => save().catch(e => alert("Save failed: " + e.message));
$("#btnopenfile").onclick = () => {
  if (!S.schema) { alert("Wait until the schema and vocabularies have loaded, or open a folder first."); return; }
  if (!S.dirty) return $("#filein").click();
  ask("Discard unsaved changes?", ["Opening a file closes the open paper; your unsaved changes will be lost."],
      "Discard and choose file…", () => { S.dirty = false; $("#filein").click(); });
};
$("#filein").onchange = async e => { const f = e.target.files[0]; if (!f) return;
  try { setDoc(JSON.parse(await f.text()), null); S.docReadOnly = true; S.dirty = true; render(); } catch (err) { alert(err.message); } e.target.value = ""; };
$("#errcount").onclick = () => $("#errors").classList.toggle("open");
window.addEventListener("beforeunload", e => { if (S.dirty) { e.preventDefault(); e.returnValue = ""; } });
document.addEventListener("keydown", e => { if ((e.ctrlKey || e.metaKey) && e.key === "s") { e.preventDefault(); if (S.doc && S.dirty) save(); } });
// start in view mode: the published data, or the copy named by ?data=
if (location.protocol.startsWith("http")) {
  const d = new URLSearchParams(location.search).get("data");
  const base = d ? new URL(d.endsWith("/") ? d : d + "/", location.href).href : PUBLISHED;
  renderSidebar();
  loadAll(httpFS(base)).catch(e => { status(""); $("#servedhint").textContent = `Could not read ${base} (${e.message}). Load your local repository or open a folder instead.`; });
}
