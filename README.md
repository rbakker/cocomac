# CoCoMac (static rebuild)

Static rebuild of the former cocomac.g-node.org website, built with [Astro](https://astro.build) and hosted on GitHub Pages at https://cocomac.org/ (repository rbakker/cocomac).

All server-side (PHP/database) features currently show a "Feature temporarily disabled" notice. They will be rebuilt client-side one at a time.

## Develop

```sh
npm install
npm run dev      # http://localhost:4321/
npm run build    # output in dist/
```

## Deploy

Pushing to `main` runs `.github/workflows/deploy.yml`. One-time setup: in the repository settings, under **Pages**, set **Source** to **GitHub Actions**.

## Structure

| Path | Purpose |
| --- | --- |
| `src/data/pages.ts` | Page registry (path, title, description, status): drives breadcrumbs, menu and site map |
| `src/layouts/FancyLayout.astro` | Port of `default.html` + `fancysite.php` layout |
| `src/components/FeatureDisabled.astro` | The "temporarily disabled" notice |
| `src/pages/main/*`, `src/pages/services/*` | Pages, at the same paths as the old site (without `.php`) |
| `public/` | Static assets (logo, images, PDFs, schema JSON) |

To rebuild a service, replace its `<DisabledServicePage>` in `src/pages/services/` with a real page and remove `status: 'disabled'` from its entry in `pages.ts`.

## Paper editor

`src/editor/` (CSS, body HTML, JavaScript) is the CoCoMac paper editor (moved here from rbakker/cocomac-data), included unprocessed by `src/pages/editor/index.astro` under the site menu, at
https://cocomac.org/editor/. It is driven by the schema in cocomac-data.

- **View**: reads the data that cocomac-data publishes on GitHub Pages (https://rbakker.github.io/cocomac-data/),
  `?paper=BP89` opens a paper, `?data=<url>` reads another copy (e.g. `http://localhost:8000/` for a clone served
  with `python -m http.server`). Save downloads the file.
- **Edit**: Open folder (Chrome, Edge) on a clone of cocomac-data; Save writes into it.

If the schema uses a keyword or value the editor does not know (`KNOWN_X` in the editor), a warning bar appears.
