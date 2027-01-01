import { isAltLang, type Alt, type AltLang, type Lang } from './i18n';

/**
 * `indexLanguages` lists the non-Indonesian languages the owner approved for search (after native review).
 * Indonesian is always eligible; English and Javanese stay noindex, out of the sitemap and out of hreflang
 * until they are listed here.
 */
export type SeoIndexing = { index: boolean; domain?: string; indexLanguages?: AltLang[] };

export const NOINDEX = 'noindex, nofollow, noarchive';

const privatePath = (path: string) => /^\/(?:admin|api)(?:\/|$)/.test(path);

/** Language of a public path: `/en/…` and `/jv/…` are prefixed, everything else is Indonesian. */
export function langOfPath(path: string): Lang {
  const prefix = /^\/([a-z]{2})(?:\/|$)/.exec(path)?.[1];
  return isAltLang(prefix) ? prefix : 'id';
}

/** Whether pages in this language may be indexed once site indexing is on. */
export function languageIndexable(lang: Lang, seo: Pick<SeoIndexing, 'indexLanguages'>): boolean {
  return lang === 'id' || (Array.isArray(seo.indexLanguages) && seo.indexLanguages.includes(lang));
}

type JsonLd = Record<string, unknown>;

/** Product JSON-LD for a model page. Offers only when active prices exist. */
export function jsonLdForModel(
  page: {
    name: string; summary?: string | null; tagline?: string | null; category: { name: string };
    hero?: { src: string; rights: string } | null;
    prices: { idr: number; region: string; expires: string | null }[];
  },
  site: SeoIndexing & { displayName?: string },
): JsonLd {
  const prices = page.prices.map((p) => p.idr);
  const image = page.hero?.rights === 'approved' ? canonicalUrl(page.hero.src, site) : undefined;
  const out: JsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: `Suzuki ${page.name}`,
    brand: { '@type': 'Brand', name: 'Suzuki' },
    category: page.category.name,
    description: page.summary ?? page.tagline ?? undefined,
  };
  if (image) out.image = image;
  if (prices.length) {
    out.offers = {
      '@type': 'AggregateOffer',
      priceCurrency: 'IDR',
      lowPrice: Math.min(...prices),
      highPrice: Math.max(...prices),
      offerCount: prices.length,
    };
  }
  return out;
}

/** Article JSON-LD. */
export function jsonLdForArticle(
  article: {
    title: string; summary?: string | null; metaDescription?: string | null; author: string | null;
    publishedOn: string | null; revisedOn: string | null;
    cover?: { src: string; rights: string } | null;
  },
  site: SeoIndexing,
  lang: Lang = 'id',
): JsonLd | null {
  if (!article.publishedOn || !article.author) return null;
  const image = article.cover?.rights === 'approved' ? canonicalUrl(article.cover.src, site) : undefined;
  return {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: article.title,
    inLanguage: lang,
    description: article.metaDescription ?? article.summary ?? article.title,
    author: { '@type': 'Person', name: article.author },
    datePublished: article.publishedOn,
    dateModified: article.revisedOn ?? article.publishedOn,
    ...(image ? { image } : {}),
  };
}

/** WebSite JSON-LD; needs the canonical domain. */
export function jsonLdWebSite(site: { seo: SeoIndexing; name: string }): JsonLd | null {
  const url = canonicalUrl('/', site.seo);
  return url ? { '@context': 'https://schema.org', '@type': 'WebSite', name: site.name, url } : null;
}

/** BreadcrumbList JSON-LD. */
export function jsonLdBreadcrumbs(
  items: { label: string; path?: string }[],
  site: SeoIndexing,
): JsonLd {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map(({ label, path }, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: label,
      ...(path ? { item: canonicalUrl(path, site) } : {}),
    })),
  };
}

/** AutoDealer JSON-LD — only when identity is authorized and the showroom address is set. */
export function jsonLdDealer(site: {
  seo: SeoIndexing;
  business: {
    displayName: string; publicationAuthorized: boolean;
    showroom?: { name: string; address: string; phone?: string; mapUrl?: string } | null;
    whatsapp?: { number: string; verified: boolean } | null;
  };
}): JsonLd | null {
  const { business, seo } = site;
  if (!business.publicationAuthorized || !business.showroom?.address) return null;
  const url = seo.domain ? canonicalUrl('/', seo) : undefined;
  return {
    '@context': 'https://schema.org',
    '@type': 'AutoDealer',
    name: business.displayName,
    ...(url ? { url } : {}),
    address: {
      '@type': 'PostalAddress',
      streetAddress: business.showroom.address,
      addressCountry: 'ID',
    },
    ...(business.showroom.phone ? { telephone: business.showroom.phone } : {}),
    ...(business.whatsapp?.verified && business.whatsapp.number
      ? { telephone: `+${business.whatsapp.number}` }
      : {}),
  };
}

/**
 * A request may be indexed only when the owner switched indexing on, a canonical https domain is set,
 * the request is on exactly that host, the path is public, and its language is approved.
 * `*.workers.dev` never matches.
 */
export function isIndexable(url: URL, seo: SeoIndexing): boolean {
  if (!seo.index || !seo.domain || privatePath(url.pathname)) return false;
  if (!languageIndexable(langOfPath(url.pathname), seo)) return false;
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

/**
 * hreflang link set for a page's language versions; `x-default` is the Indonesian one. Versions in a language
 * that is not approved for indexing are left out, and the set is empty when fewer than two remain.
 */
export function hreflangLinks(alternates: Alt[], seo: SeoIndexing): { hreflang: string; href: string }[] {
  const eligible = alternates.filter(a => languageIndexable(a.lang, seo));
  if (eligible.length < 2) return [];
  const links = eligible.flatMap(a => {
    const href = canonicalUrl(a.path, seo);
    return href ? [{ hreflang: a.lang, href }] : [];
  });
  const fallback = links.find(l => l.hreflang === 'id');
  return fallback ? [...links, { hreflang: 'x-default', href: fallback.href }] : links;
}

const LLMS_HEADINGS: Record<Lang, string> = { id: 'Bahasa Indonesia', en: 'English', jv: 'Basa Jawa' };

/** Plain-markdown site map for AI answer engines (llms.txt). Empty unless the request may be indexed. */
export function llmsTxt(
  url: URL, seo: SeoIndexing, input: { name: string; pages: { title: string; path: string; lang: Lang }[] },
): string {
  if (!isIndexable(url, seo)) return '';
  const sections = (Object.keys(LLMS_HEADINGS) as Lang[]).filter(lang => languageIndexable(lang, seo)).flatMap(lang => {
    const items = input.pages.filter(p => p.lang === lang && canonicalUrl(p.path, seo))
      .map(p => `- [${p.title}](${canonicalUrl(p.path, seo)})`);
    return items.length ? [`## ${LLMS_HEADINGS[lang]}\n${items.join('\n')}`] : [];
  });
  const languages = (Object.keys(LLMS_HEADINGS) as Lang[]).filter(lang => languageIndexable(lang, seo)).map(lang => LLMS_HEADINGS[lang]);
  return `# ${input.name}\n\n> Dealer Suzuki di Menganti, Gresik. Konten dalam ${languages.join(', ')}.\n\n${sections.join('\n\n')}\n`;
}

const xml = (value: string) => value.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c] ?? c);

export function sitemapXml(
  entries: (string | { path: string; lastmod?: string | null; alternates?: Alt[] })[],
  seo: SeoIndexing,
): string {
  let hasAlternates = false;
  const locations = entries.flatMap((entry) => {
    const path = typeof entry === 'string' ? entry : entry.path;
    const lastmod = typeof entry === 'string' ? undefined : entry.lastmod ?? undefined;
    const loc = canonicalUrl(path, seo);
    if (!loc) return [];
    const mod = lastmod && /^\d{4}-\d{2}-\d{2}/.test(lastmod) ? `<lastmod>${xml(lastmod.slice(0, 10))}</lastmod>` : '';
    const alternates = typeof entry === 'string' ? [] : hreflangLinks(entry.alternates ?? [], seo);
    if (alternates.length) hasAlternates = true;
    const links = alternates.map(l => `<xhtml:link rel="alternate" hreflang="${l.hreflang}" href="${xml(l.href)}"/>`).join('');
    return [`<url><loc>${xml(loc)}</loc>${mod}${links}</url>`];
  });
  const ns = hasAlternates ? ' xmlns:xhtml="http://www.w3.org/1999/xhtml"' : '';
  return `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"${ns}>${locations.join('')}</urlset>\n`;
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
