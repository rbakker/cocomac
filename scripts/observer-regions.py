#!/usr/bin/env python3
"""public/observer/regions.json: where the regions of CoCoMac's atlases are in a tractogram.observer package.

The Axonal projections page builds a marker file (<site>.markers.json) for tractogram.observer from it: one point
per region, placed in that region of a label volume of the package (the observer puts it at the region's deepest
point), and links between them. This file tells the page, per atlas of the page (CHARM-5, CHARM-6, SARM-5, SARM-6,
PHT00ctx-5, PHT00ctx-6, PHT00sub, M132, FV91), which regions of which label volume each CoCoMac region covers, and gives the rows of
those region tables (index, acr, parent, name, color) so the page can copy what it needs into the marker file.

    python scripts/observer-regions.py <datapackage.json of the package> <cocomac-data clone> <atlases.json> [out]

atlases.json: build/connectivity/atlases.json of the data site (the page's atlases); hierarchy.json next to it
gives the PHT00ctx groups (a level-5 region is the union of its PHT00 sites' labels).
Names are matched as tools/volume_relations.py of cocomac-data does: CHARM/SARM by their key-table names (SARM
with the package's "SARM:" prefix), PHT00 through the CIVM labels of Calabrese et al. 2015 (CBCetal15, with
atlases/PHT00_label_names.csv where the names differ; a parent area is the union of its labels), M132 and FV91 by
name without case and punctuation, an FV91 parent area (MST, CIT, ...) as the union of its parts (MSTd, MSTl).
"""
import json
import os
import re
import sys

manifest, data_root, atlases_json = sys.argv[1:4]
out = sys.argv[4] if len(sys.argv) > 4 else os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "public", "observer", "regions.json")
sys.path.insert(0, os.path.join(data_root, "tools"))
from atlas_names import NO_COUNTERPART, SITE2LABELS, label_lookup, norm  # noqa: E402

pkg = json.load(open(manifest, encoding="utf-8"))
res = {r["name"]: r for r in pkg["resources"]}
atl = json.load(open(atlases_json, encoding="utf-8"))

tables = {}
for r in pkg["resources"]:
    vol = (r.get("geometry") or {}).get("region", {}).get("volume")
    if r.get("type") != "table" or not vol:
        continue
    head, rows = r["data"][0], r["data"][1:]
    col = {c: head.index(c) for c in ("index", "acr", "parent", "name", "color") if c in head}
    get = lambda x, c: x[col[c]] if c in col else None
    # rows: [index, acr, parent, name, color]
    tables[vol] = {"volume": {"name": vol, "path": res[vol]["path"]}, "title": res[vol].get("title", vol),
                   "rows": [[get(x, "index"), get(x, "acr"), get(x, "parent") or None, get(x, "name"), get(x, "color")] for x in rows]}
acrs = {t: [x[1] for x in v["rows"]] for t, v in tables.items()}


def charm_sarm(site):
    suf = site.split("-", 1)[1]
    return next(([c] for c in (suf, "SARM:" + suf) if c in acrs["charm-sarm"]), None)


def by_name(site, t):
    suf, look = site.split("-", 1)[1], {norm(a): a for a in acrs[t]}
    if norm(suf) in look:
        return [look[norm(suf)]]
    parts = [a for a in acrs[t] if norm(a)[:-1] == norm(suf) and norm(a)[-1] in "dvalpm"]   # MST -> MSTd, MSTl
    return parts if len(parts) > 1 else None


pht00_look = label_lookup({i: a for i, a in enumerate(acrs["pht00"])})


def pht00(site):
    if site in NO_COUNTERPART:
        return None
    labs = [pht00_look.get(norm(lab)) for lab in SITE2LABELS.get(site, [site.split("-", 1)[1]])]
    return labs if labs and all(labs) else None


ATLASES = [("CHARM-5", "cortical", "charm-sarm", charm_sarm), ("CHARM-6", "cortical", "charm-sarm", charm_sarm),
           ("SARM-5", "subcortical", "charm-sarm", charm_sarm), ("SARM-6", "subcortical", "charm-sarm", charm_sarm),
           ("PHT00sub", "subcortical", "pht00", pht00), ("PHT00ctx-6", "cortical", "pht00", pht00),
           ("M132", "cortical", "m132", lambda s: by_name(s, "m132")),
           ("FV91", "cortical", "fv91", lambda s: by_name(s, "fv91"))]
atlases, report = {}, []
for key, group, t, find in ATLASES:
    regions = {s: find(s) for s in atl[group][key]["sites"]}
    atlases[key] = {"table": t, "regions": {s: v for s, v in regions.items() if v}}
    report.append(f"{key}: {len(atlases[key]['regions'])} of {len(regions)} regions in {t}")
# PHT00ctx-5: a group is the union of the labels of its PHT00 sites (level 6)
hier = json.load(open(os.path.join(os.path.dirname(atlases_json), "hierarchy.json"), encoding="utf-8"))["PHT00ctx"]
groups = {}
for s, g in hier["parent"].items():
    labs = atlases["PHT00ctx-6"]["regions"].get(s)
    if labs:
        groups.setdefault(g, [])
        groups[g] += [x for x in labs if x not in groups[g]]
atlases["PHT00ctx-5"] = {"table": "pht00", "regions": groups}
report.append(f"PHT00ctx-5: {len(groups)} of {len(hier['levels']['5'])} groups in pht00")

json.dump({"package": pkg.get("name"), "title": pkg.get("title"), "space": pkg.get("space"), "tables": tables, "atlases": atlases},
          open(out, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
print(out, f"{os.path.getsize(out) // 1024} kB")
print("\n".join(report))
