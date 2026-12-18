// Central page registry. Replaces the per-page SITEMAP JSON blocks of the PHP site.
// `path` uses the same "A|B|C" notation as the old fancysite.php; it drives the
// breadcrumb navigation bar and the site map.

export type PageInfo = {
  path: string;          // e.g. "CoCoMac|About|Legacy"
  href: string;          // relative to the site base, no leading slash
  title: string;
  description: string;
  status?: 'disabled' | 'experimental';
  oldUrl?: string;       // location on cocomac.g-node.org
};

export const pages: PageInfo[] = [
  { path: 'CoCoMac', href: '', title: 'CoCoMac - Macaque macro connectivity at your fingertips', description: 'CoCoMac 2nd edition home page', oldUrl: '/main/index.php' },
  { path: 'CoCoMac|About', href: 'main/about/', title: 'About CoCoMac', description: 'A brief history of CoCoMac and an overview of current developments.', oldUrl: '/main/about.php' },
  { path: 'CoCoMac|About|Citation policy', href: 'main/citation_policy/', title: 'CoCoMac Citation Policy', description: 'If you use CoCoMac connectivity, cite both CoCoMac and the original tracing studies.', oldUrl: '/main/citation_policy.php' },
  { path: 'CoCoMac|About|Publications', href: 'main/cocomac_pubs/', title: 'CoCoMac publications', description: 'Main publications about CoCoMac, and publications citing it.', oldUrl: '/main/cocomac_pubs.php' },
  { path: 'CoCoMac|About|Legacy', href: 'main/cocomac_legacy/', title: 'Legacy CoCoMac Website', description: 'G-node is rebuilding the legacy cocomac.org website.', oldUrl: '/main/cocomac_legacy.php' },
  { path: 'CoCoMac|FAQ', href: 'main/faq/', title: 'Frequently Asked Questions', description: 'Guidelines to using the API.', oldUrl: '/main/faq.php' },
  { path: 'CoCoMac|Search', href: 'search/', title: 'Search CoCoMac', description: 'The services for finding connections in CoCoMac, building a connectome, and browsing the data as entered.' },
  { path: 'CoCoMac|Search|Search wizard', href: 'services/search_wizard/', title: 'CoCoMac Search Wizard', description: 'Constructs complex search queries and lets you explore the database from the results page.', status: 'disabled', oldUrl: '/services/search_wizard.php' },
  { path: 'CoCoMac|Search|Coverage', href: 'services/coverage/', title: 'Coverage of an atlas by tracer injections', description: 'Per region of an atlas (CHARM, PHT00, SARM, M132, ...), the anterograde and retrograde injections placed there, and the reported sites that could not be placed.', status: 'experimental' },
  { path: 'CoCoMac|Search|Axonal projections', href: 'services/axonal_projections/', title: 'Axonal projections of a brain site', description: 'All incoming and outgoing connections of one brain site, from every paper whose sites map onto it, grouped by a cortical and a subcortical atlas.', status: 'experimental', oldUrl: '/services/axonal_projections.php' },
  { path: 'CoCoMac|Search|Connectome construction', href: 'services/connectivity_matrix/', title: 'Connectome construction', description: "Construct a connectome in one of CoCoMac's atlases that have been ported to the NMT v2 template space (successor of the connectivity matrix service).", status: 'disabled', oldUrl: '/services/connectivity_matrix.php' },
  { path: 'CoCoMac|Services|Custom SQL query', href: 'services/custom_sql_query/', title: 'Custom SQL Query', description: 'Run your own SQL queries against the CoCoMac database.', status: 'disabled', oldUrl: '/services/custom_sql_query.php' },
  { path: 'CoCoMac|Utilities|F99|F99: Region overlap', href: 'services/f99_region_overlap/', title: 'Generate table with region overlap between F99-registered atlases', description: 'Given a selected pair of atlases that are registered to the F99 cortical surface, this tool counts the vertices that they have in common and returns the overlap as an absolute number or percentage. Note that the surface area represented by a vertex may vary; this is not taken into account.', oldUrl: '/services/f99_region_overlap.php' },
  { path: 'CoCoMac|Utilities|F99|F99: Sulcal depth', href: 'services/f99_sulcal_depth/', title: 'Compute average sulcal depths of F99-registered atlas regions', description: 'Given a selected atlas that is registered to the F99 cortical surface, this tool computes the average, median or maximum sulcal depth (or folding) of each atlas region from the values at its vertices.', oldUrl: '/services/f99_sulcal_depth.php' },
  { path: 'CoCoMac|Utilities|F99|F99: Surface plotting', href: 'services/f99_surface_plotting/', title: 'Plot CoCoMac statistics on the F99 surface', description: 'Returns vertex data to plot CoCoMac statistics on the F99 surface.', status: 'disabled', oldUrl: '/services/f99_surface_plotting.php' },
  { path: 'CoCoMac|Contribute', href: 'editor/', title: 'Contribute: the CoCoMac paper editor', description: 'View the CoCoMac data one publication at a time, or edit it in your clone of cocomac-data and propose the changes.', status: 'experimental', oldUrl: '/main/data_entry.php' },
  { path: 'CoCoMac|site map', href: 'main/sitemap/', title: 'Site map', description: 'Displays site map as a hierarchical tree', oldUrl: '/main/sitemap.php' },
];

export const menu: { label: string; href: string }[] = [
  { label: 'Home', href: '' },
  { label: 'Search', href: 'search/' },
  { label: 'Contribute', href: 'editor/' },
  { label: 'About', href: 'main/about/' },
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

/** Breadcrumb of a page: each ancestor path links to the page registered under it, if any. */
export function breadcrumbs(info: PageInfo): { label: string; href?: string }[] {
  const parts = info.path.split('|');
  return parts.map((label, i) => {
    const p = parts.slice(0, i + 1).join('|');
    const match = pages.find((x) => x.path === p);
    return { label, href: match && i < parts.length - 1 ? url(match.href) : undefined };
  });
}
