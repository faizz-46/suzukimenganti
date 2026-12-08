import { describe, expect, it } from 'vitest';
import {
  isIndexable, jsonLdForArticle, jsonLdForModel, robotsTxt, sitemapXml, trailingSlashRedirect,
} from '../../src/lib/seo';

const domain = 'https://suzukibuana.co.id';
const seo = { index: true, domain };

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
