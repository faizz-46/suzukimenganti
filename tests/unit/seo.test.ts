import { describe, expect, it } from 'vitest';
import { isIndexable, robotsTxt, trailingSlashRedirect } from '../../src/lib/seo';

const domain = 'https://suzukibuana.co.id';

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
