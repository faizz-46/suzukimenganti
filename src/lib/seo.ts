export type SeoIndexing = { index: boolean; domain?: string };

export const NOINDEX = 'noindex, nofollow, noarchive';

const privatePath = (path: string) => /^\/(?:admin|api)(?:\/|$)/.test(path);

/**
 * A request may be indexed only when the owner switched indexing on, a canonical https domain is set,
 * the request is on exactly that host, and the path is public. `*.workers.dev` never matches.
 */
export function isIndexable(url: URL, seo: SeoIndexing): boolean {
  if (!seo.index || !seo.domain || privatePath(url.pathname)) return false;
  let canonical: URL;
  try {
    canonical = new URL(seo.domain);
  } catch {
    return false;
  }
  if (canonical.protocol !== 'https:' || url.hostname.endsWith('.workers.dev')) return false;
  return url.protocol === 'https:' && url.host === canonical.host;
}

/** Absolute URL on the canonical domain, or undefined when none is configured. */
export function canonicalUrl(path: string, seo: SeoIndexing): string | undefined {
  if (!seo.domain) return undefined;
  try {
    return new URL(path, seo.domain).href;
  } catch {
    return undefined;
  }
}

export function robotsTxt(url: URL, seo: SeoIndexing): string {
  if (!isIndexable(url, seo)) return 'User-agent: *\nDisallow: /\n';
  return `User-agent: *\nAllow: /\nDisallow: /admin/\nDisallow: /api/\nSitemap: ${canonicalUrl('/sitemap.xml', seo)}\n`;
}

const xml = (value: string) => value.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c] ?? c);

export function sitemapXml(paths: string[], seo: SeoIndexing): string {
  const locations = paths.flatMap(path => {
    const loc = canonicalUrl(path, seo);
    return loc ? [`<url><loc>${xml(loc)}</loc></url>`] : [];
  });
  return `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${locations.join('')}</urlset>\n`;
}

/**
 * Pages live at trailing-slash URLs. Astro runs with trailingSlash 'ignore' (so `/media/<key>.webp`
 * can match), and this returns the 301 target for an extension-less path without a slash, else null.
 */
export function trailingSlashRedirect(url: URL): string | null {
  const { pathname, search } = url;
  if (pathname.endsWith('/') || /\.[A-Za-z0-9]+$/.test(pathname.slice(pathname.lastIndexOf('/')))) return null;
  // Collapse leading slashes so `//evil.example` can never become a protocol-relative Location.
  return `/${pathname.replace(/^[/\\]+/, '')}/${search}`;
}
