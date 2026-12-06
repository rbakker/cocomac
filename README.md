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
