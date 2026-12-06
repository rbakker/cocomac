// Central page registry. Replaces the per-page SITEMAP JSON blocks of the PHP site.
// `path` uses the same "A|B|C" notation as the old fancysite.php; it drives the
// breadcrumb navigation bar and the site map.

export type PageInfo = {
  path: string;          // e.g. "CoCoMac|About|Legacy"
  href: string;          // relative to the site base, no leading slash
  title: string;
  description: string;
  status?: 'disabled' | 'experimental' | 'stub';
  oldUrl?: string;       // location on cocomac.g-node.org
};

export const pages: PageInfo[] = [
  { path: 'CoCoMac', href: '', title: 'CoCoMac - Macaque macro connectivity at your fingertips', description: 'CoCoMac 2nd edition home page', oldUrl: '/main/index.php' },
  { path: 'CoCoMac|About', href: 'main/about/', title: 'About CoCoMac', description: 'A brief history of CoCoMac and an overview of current developments.', oldUrl: '/main/about.php' },
  { path: 'CoCoMac|About|Citation policy', href: 'main/citation_policy/', title: 'CoCoMac Citation Policy', description: 'If you use CoCoMac connectivity, cite both CoCoMac and the original tracing studies.', oldUrl: '/main/citation_policy.php' },
  { path: 'CoCoMac|About|Publications', href: 'main/cocomac_pubs/', title: 'CoCoMac publications', description: 'Main publications about CoCoMac, and publications citing it.', oldUrl: '/main/cocomac_pubs.php' },
  { path: 'CoCoMac|About|Legacy', href: 'main/cocomac_legacy/', title: 'Legacy CoCoMac Website', description: 'G-node is rebuilding the legacy cocomac.org website.', oldUrl: '/main/cocomac_legacy.php' },
  { path: 'CoCoMac|FAQ', href: 'main/faq/', title: 'Frequently Asked Questions', description: 'Guidelines to using the API.', oldUrl: '/main/faq.php' },
  { path: 'CoCoMac|User guide', href: 'main/userguide/', title: 'User guide', description: 'How to use the CoCoMac website.', status: 'stub', oldUrl: '/main/userguide.php' },
  { path: 'CoCoMac|Search', href: 'services/search_wizard/', title: 'CoCoMac Search Wizard', description: 'Constructs complex search queries and lets you explore the database from the results page.', status: 'disabled', oldUrl: '/services/search_wizard.php' },
  { path: 'CoCoMac|Services|Axonal projections', href: 'services/axonal_projections/', title: 'Axonal Projections', description: 'Connectivity between a set of origin and terminal brain sites, in tabular form.', status: 'disabled', oldUrl: '/services/axonal_projections.php' },
  { path: 'CoCoMac|Services|Connectivity matrix', href: 'services/connectivity_matrix/', title: 'Generate Connectivity Matrix', description: 'Connectivity matrix from axonal projection results; can be invoked by URL from scripts.', status: 'disabled', oldUrl: '/services/connectivity_matrix.php' },
  { path: 'CoCoMac|Services|Custom SQL query', href: 'services/custom_sql_query/', title: 'Custom SQL Query', description: 'Run your own SQL queries against the CoCoMac database.', status: 'disabled', oldUrl: '/services/custom_sql_query.php' },
  { path: 'CoCoMac|Services|Site login', href: 'services/siteLogin/', title: 'Site login', description: 'Login for protected services.', status: 'disabled', oldUrl: '/services/siteLogin.php' },
  { path: 'CoCoMac|Data Entry|Add item', href: 'main/data_entry/', title: 'Add/edit table items', description: 'First iteration of the add/edit interface.', status: 'disabled', oldUrl: '/main/data_entry.php' },
  { path: 'CoCoMac|site map', href: 'main/sitemap/', title: 'Site map', description: 'Displays site map as a hierarchical tree', oldUrl: '/main/sitemap.php' },
];

export const menu: { label: string; href: string }[] = [
  { label: 'Home', href: '' },
  { label: 'Search', href: 'services/search_wizard/' },
  { label: 'About', href: 'main/about/' },
  { label: 'FAQ', href: 'main/faq/' },
  { label: 'Site map', href: 'main/sitemap/' },
];

export function pageByHref(href: string): PageInfo {
  const p = pages.find((x) => x.href === href);
  if (!p) throw new Error(`Unknown page: ${href}`);
  return p;
}

/** Base-aware URL for internal links and assets. */
export function url(href: string): string {
  const base = import.meta.env.BASE_URL.replace(/\/$/, '');
  return `${base}/${href.replace(/^\//, '')}`;
}
