// @ts-check
import { defineConfig } from 'astro/config';

// Served from the custom domain https://cocomac.org/ (set under Settings → Pages → Custom domain).
// GitHub redirects https://rbakker.github.io/cocomac/ there automatically.
export default defineConfig({
  site: 'https://cocomac.org',
  base: '/',
  trailingSlash: 'ignore',
  build: { format: 'directory' },
});
