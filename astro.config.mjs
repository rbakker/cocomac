// @ts-check
import { defineConfig } from 'astro/config';

// Deployed as a GitHub Pages project site: https://rbakker.github.io/cocomac/
// If you later use a custom domain (e.g. cocomac.g-node.org), set `site` to it and `base` to '/'.
export default defineConfig({
  site: 'https://rbakker.github.io',
  base: '/cocomac',
  trailingSlash: 'ignore',
  build: { format: 'directory' },
});
