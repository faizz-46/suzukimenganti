import { describe, expect, it } from 'vitest';
import {
  hreflangLinks, isIndexable, jsonLdForArticle, jsonLdForModel, jsonLdWebSite, langOfPath, languageIndexable, llmsTxt, robotsTxt,
  sitemapXml, trailingSlashRedirect,
} from '../../src/lib/seo';

const domain = 'https://suzukibuana.co.id';
const seo = { index: true, domain };
/** Indexing on with English and Javanese approved after native review. */
const seoAll = { ...seo, indexLanguages: ['en' as const, 'jv' as const] };

describe('isIndexable', () => {
  it('is false on workers.dev even with indexing on', () => {
    expect(isIndexable(new URL('https://suzuki-buana.example.workers.dev/'), { index: true, domain })).toBe(false);
  });
  it('is false on the canonical domain while indexing is off', () => {
    expect(isIndexable(new URL('https://suzukibuana.co.id/'), { index: false, domain })).toBe(false);
  });
  it('is true on the canonical host with indexing on', () => {
    expect(isIndexable(new URL('https://suzukibuana.co.id/mobil/'), { index: true, domain })).toBe(true);
  });
  it('is false without a canonical domain, and for admin/api paths', () => {
    expect(isIndexable(new URL('https://suzukibuana.co.id/'), { index: true })).toBe(false);
    expect(isIndexable(new URL('https://suzukibuana.co.id/admin/'), { index: true, domain })).toBe(false);
    expect(isIndexable(new URL('https://suzukibuana.co.id/api/admin/x'), { index: true, domain })).toBe(false);
  });
});

describe('robotsTxt', () => {
  it('disallows everything when not indexable', () => {
    expect(robotsTxt(new URL('https://x.workers.dev/robots.txt'), { index: true, domain })).toContain('Disallow: /');
  });
  it('allows and points to the sitemap when indexable', () => {
    const txt = robotsTxt(new URL('https://suzukibuana.co.id/robots.txt'), { index: true, domain });
    expect(txt).toContain('Allow: /');
    expect(txt).toContain('Disallow: /admin');
    expect(txt).toContain('Sitemap: https://suzukibuana.co.id/sitemap.xml');
  });
});

describe('jsonLdForModel', () => {
  it('sets lowPrice to the cheapest active price and omits offers when empty', () => {
    const withPrices = jsonLdForModel({
      name: 'Fronx', category: { name: 'Mobil Penumpang' }, summary: 'SUV',
      prices: [{ idr: 285_000_000, region: 'Jakarta', expires: null }, { idr: 259_000_000, region: 'Jakarta', expires: null }],
    }, seo);
    expect(withPrices.offers).toMatchObject({ '@type': 'AggregateOffer', lowPrice: 259_000_000, highPrice: 285_000_000, priceCurrency: 'IDR' });
    const bare = jsonLdForModel({ name: 'Fronx', category: { name: 'Mobil Penumpang' }, prices: [] }, seo);
    expect(bare.offers).toBeUndefined();
  });
});

describe('jsonLdForArticle', () => {
  it('returns Article with headline and dates', () => {
    const ld = jsonLdForArticle({
      title: 'Cek Harga', author: 'Admin', publishedOn: '2026-11-01', revisedOn: '2026-11-15',
      summary: 'Ringkas', metaDescription: null, cover: null,
    }, seo);
    expect(ld).toMatchObject({ '@type': 'Article', headline: 'Cek Harga', datePublished: '2026-11-01', dateModified: '2026-11-15' });
  });
});

describe('sitemapXml', () => {
  it('includes lastmod when provided', () => {
    const xml = sitemapXml([{ path: '/mobil/fronx/', lastmod: '2026-12-01T10:00:00.000Z' }], seo);
    expect(xml).toContain('<loc>https://suzukibuana.co.id/mobil/fronx/</loc>');
    expect(xml).toContain('<lastmod>2026-12-01</lastmod>');
  });
});

describe('trailingSlashRedirect', () => {
  it('adds the canonical trailing slash to page paths only', () => {
    expect(trailingSlashRedirect(new URL('https://a.test/mobil'))).toBe('/mobil/');
    expect(trailingSlashRedirect(new URL('https://a.test/mobil/fronx?x=1'))).toBe('/mobil/fronx/?x=1');
    expect(trailingSlashRedirect(new URL('https://a.test//evil'))).toBe('/evil/');
    for (const p of ['/', '/mobil/', '/robots.txt', '/sitemap.xml', '/media/img/1/850.webp', '/media/pdf/2/file.pdf']) {
      expect(trailingSlashRedirect(new URL(`https://a.test${p}`)), p).toBeNull();
    }
  });
});

const alts = [
  { lang: 'id' as const, path: '/artikel/a/' },
  { lang: 'en' as const, path: '/en/artikel/b/' },
  { lang: 'jv' as const, path: '/jv/artikel/c/' },
];

describe('multilingual seo', () => {
  it('sitemap emits xhtml alternates with x-default → Indonesian', () => {
    const xml = sitemapXml([{ path: '/artikel/a/', alternates: alts }], seoAll);
    expect(xml).toContain('xmlns:xhtml="http://www.w3.org/1999/xhtml"');
    expect(xml).toContain('<xhtml:link rel="alternate" hreflang="en" href="https://suzukibuana.co.id/en/artikel/b/"/>');
    expect(xml).toContain('<xhtml:link rel="alternate" hreflang="x-default" href="https://suzukibuana.co.id/artikel/a/"/>');
    expect((xml.match(/<xhtml:link/g) ?? []).length).toBe(4);
  });
  it('sitemap without alternates has no xhtml namespace', () => {
    expect(sitemapXml(['/'], seo)).not.toContain('xhtml');
  });
  it('hreflangLinks needs two languages and a domain', () => {
    expect(hreflangLinks([alts[0]], seoAll)).toEqual([]);
    expect(hreflangLinks(alts, { index: true, indexLanguages: ['en', 'jv'] })).toEqual([]);
    expect(hreflangLinks(alts, seoAll).map(l => l.hreflang)).toEqual(['id', 'en', 'jv', 'x-default']);
  });
  it('hreflangLinks omits x-default when there is no Indonesian version', () => {
    expect(hreflangLinks(alts.slice(1), seoAll).map(l => l.hreflang)).toEqual(['en', 'jv']);
  });
  it('llmsTxt is empty when not indexable and lists absolute links when indexable', () => {
    const input = { name: 'Suzuki Menganti', pages: [{ title: 'Guide', path: '/en/artikel/b/', lang: 'en' as const }, { title: 'Panduan', path: '/artikel/a/', lang: 'id' as const }] };
    expect(llmsTxt(new URL('https://x.workers.dev/llms.txt'), seoAll, input)).toBe('');
    const txt = llmsTxt(new URL('https://suzukibuana.co.id/llms.txt'), seoAll, input);
    expect(txt).toContain('# Suzuki Menganti');
    expect(txt).toContain('## English\n- [Guide](https://suzukibuana.co.id/en/artikel/b/)');
    expect(txt).not.toContain('## Basa Jawa');
  });
  it('article and website JSON-LD', () => {
    const ld = jsonLdForArticle({ title: 'T', author: 'A', publishedOn: '2026-12-01', revisedOn: null }, seo, 'jv');
    expect(ld).toMatchObject({ inLanguage: 'jv' });
    expect(jsonLdWebSite({ seo: { index: true }, name: 'X' })).toBeNull();
    expect(jsonLdWebSite({ seo, name: 'X' })).toMatchObject({ '@type': 'WebSite', url: 'https://suzukibuana.co.id/', name: 'X' });
  });
});

describe('language approval for indexing', () => {
  it('reads the language from the path prefix', () => {
    expect(langOfPath('/')).toBe('id');
    expect(langOfPath('/mobil/xl7-hybrid/')).toBe('id');
    expect(langOfPath('/en/')).toBe('en');
    expect(langOfPath('/en')).toBe('en');
    expect(langOfPath('/jv/artikel/x/')).toBe('jv');
    expect(langOfPath('/fr/')).toBe('id');
    expect(langOfPath('/entry/')).toBe('id');
    expect(langOfPath('/jvx/')).toBe('id');
  });

  it('always allows Indonesian and allows English/Javanese only when listed', () => {
    expect(languageIndexable('id', {})).toBe(true);
    expect(languageIndexable('en', {})).toBe(false);
    expect(languageIndexable('jv', { indexLanguages: ['en'] })).toBe(false);
    expect(languageIndexable('jv', { indexLanguages: ['jv'] })).toBe(true);
  });

  it('keeps English and Javanese pages noindex by default when site indexing is on', () => {
    expect(isIndexable(new URL('https://suzukibuana.co.id/'), seo)).toBe(true);
    expect(isIndexable(new URL('https://suzukibuana.co.id/harga/'), seo)).toBe(true);
    expect(isIndexable(new URL('https://suzukibuana.co.id/en/'), seo)).toBe(false);
    expect(isIndexable(new URL('https://suzukibuana.co.id/jv/kontak/'), seo)).toBe(false);
    expect(isIndexable(new URL('https://suzukibuana.co.id/jv/kontak/'), { ...seo, indexLanguages: ['jv'] })).toBe(true);
    expect(isIndexable(new URL('https://suzukibuana.co.id/en/'), { ...seo, indexLanguages: ['jv'] })).toBe(false);
  });

  it('never makes a language indexable while site indexing is off', () => {
    expect(isIndexable(new URL('https://suzukibuana.co.id/en/'), { ...seoAll, index: false })).toBe(false);
  });

  it('drops unapproved languages from hreflang clusters', () => {
    expect(hreflangLinks(alts, seo)).toEqual([]);
    expect(hreflangLinks(alts, { ...seo, indexLanguages: ['jv'] }).map(l => l.hreflang)).toEqual(['id', 'jv', 'x-default']);
    expect(hreflangLinks(alts.slice(1), { ...seo, indexLanguages: ['en'] })).toEqual([]);
  });

  it('leaves unapproved languages out of sitemap alternates and llms.txt', () => {
    const xml = sitemapXml([{ path: '/artikel/a/', alternates: alts }], seo);
    expect(xml).not.toContain('xhtml');
    expect(xml).toContain('<loc>https://suzukibuana.co.id/artikel/a/</loc>');
    const input = { name: 'S', pages: [{ title: 'Guide', path: '/en/artikel/b/', lang: 'en' as const }, { title: 'Panduan', path: '/artikel/a/', lang: 'id' as const }] };
    const txt = llmsTxt(new URL('https://suzukibuana.co.id/llms.txt'), seo, input);
    expect(txt).toContain('## Bahasa Indonesia');
    expect(txt).not.toContain('## English');
    expect(txt).toContain('Konten dalam Bahasa Indonesia.');
  });

  it('keeps robots.txt open so crawlers can read noindex on unapproved language pages', () => {
    const txt = robotsTxt(new URL('https://suzukibuana.co.id/robots.txt'), seo);
    expect(txt).toContain('Allow: /');
    expect(txt).not.toMatch(/Disallow: \/(en|jv)\//);
  });
});
