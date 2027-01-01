import { describe, expect, it } from 'vitest';
import {
  adminHostname,
  adminOrigin,
  adminPath,
  canonicalHostRedirect,
  DEFAULT_PUBLIC_HOST,
  isAdminHost,
  publicAdminRedirectLocation,
  publicHostname,
  publicOrigin,
  sessionCookieDomain,
  toAdminBrowserPath,
  toInternalAdminPath,
} from '../../src/lib/admin-host';

const SEO = 'https://suzukipusatjatim.id';

describe('adminHostname / isAdminHost', () => {
  it('derives admin.<apex> from the SEO domain', () => {
    expect(adminHostname(SEO)).toBe('admin.suzukipusatjatim.id');
    expect(adminHostname(null)).toBe('admin.suzukipusatjatim.id');
  });

  it('detects the admin host, admin.localhost, and ADMIN_HOST', () => {
    expect(isAdminHost(new URL('https://admin.suzukipusatjatim.id/masuk/'), SEO)).toBe(true);
    expect(isAdminHost(new URL('https://suzukipusatjatim.id/masuk/'), SEO)).toBe(false);
    expect(isAdminHost(new URL('http://admin.localhost:8787/'), SEO)).toBe(true);
    expect(isAdminHost(new URL('http://cms.local.test/'), SEO, 'cms.local.test')).toBe(true);
  });
});

describe('path strip / rewrite', () => {
  it('strips /admin and /api/admin for the browser', () => {
    expect(toAdminBrowserPath('/admin/masuk/')).toBe('/masuk/');
    expect(toAdminBrowserPath('/admin/')).toBe('/');
    expect(toAdminBrowserPath('/api/admin/media')).toBe('/api/media');
    expect(adminPath('/admin/mobil/')).toBe('/mobil/');
  });

  it('rewrites browser paths to internal Astro routes', () => {
    expect(toInternalAdminPath('/masuk/')).toBe('/admin/masuk/');
    expect(toInternalAdminPath('/')).toBe('/admin/');
    expect(toInternalAdminPath('/api/media')).toBe('/api/admin/media');
    expect(toInternalAdminPath('/admin/masuk/')).toBe('/admin/masuk/');
  });

  it('leaves public media assets alone but rewrites the CMS /media/ library', () => {
    expect(toInternalAdminPath('/media/')).toBe('/admin/media/');
    expect(toInternalAdminPath('/media/abc-800.webp')).toBeNull();
    expect(toInternalAdminPath('/_astro/x.js')).toBeNull();
  });
});

describe('origins and cookie domain', () => {
  it('builds admin and public origins', () => {
    expect(adminOrigin(new URL('https://suzukipusatjatim.id/x'), SEO)).toBe('https://admin.suzukipusatjatim.id');
    expect(publicOrigin(new URL('https://admin.suzukipusatjatim.id/x'), SEO)).toBe('https://suzukipusatjatim.id');
    expect(adminOrigin(new URL('http://localhost:8787/'), SEO)).toBe('http://admin.localhost:8787');
    expect(publicOrigin(new URL('http://admin.localhost:8787/'), SEO)).toBe('http://localhost:8787');
  });

  it('sets Domain=.apex on production hosts and omits it on localhost', () => {
    expect(sessionCookieDomain('admin.suzukipusatjatim.id')).toBe('.suzukipusatjatim.id');
    expect(sessionCookieDomain('suzukipusatjatim.id')).toBe('.suzukipusatjatim.id');
    expect(sessionCookieDomain('www.suzukipusatjatim.id')).toBe('.suzukipusatjatim.id');
    expect(sessionCookieDomain('admin.localhost')).toBeNull();
    expect(sessionCookieDomain('localhost')).toBeNull();
  });

  it('builds the public→admin 301 Location with the prefix stripped', () => {
    const url = new URL('https://suzukipusatjatim.id/admin/masuk/?lanjut=%2F');
    expect(publicAdminRedirectLocation(url, SEO)).toBe('https://admin.suzukipusatjatim.id/masuk/?lanjut=%2F');
    const api = new URL('https://suzukipusatjatim.id/api/admin/media');
    expect(publicAdminRedirectLocation(api, SEO)).toBe('https://admin.suzukipusatjatim.id/api/media');
  });
});

describe('canonical public host', () => {
  const WWW = 'https://www.suzukipusatjatim.id';
  const r = (u: string, domain: string | null | undefined = WWW, slash = true) => canonicalHostRedirect(new URL(u), domain, slash);

  it('uses the SEO domain host, else the approved www host', () => {
    expect(DEFAULT_PUBLIC_HOST).toBe('www.suzukipusatjatim.id');
    expect(publicHostname(WWW)).toBe('www.suzukipusatjatim.id');
    expect(publicHostname('https://suzukipusatjatim.id')).toBe('suzukipusatjatim.id');
    expect(publicHostname(null)).toBe('www.suzukipusatjatim.id');
    expect(publicHostname('http://www.suzukipusatjatim.id')).toBe('www.suzukipusatjatim.id');
    expect(publicHostname('not a url')).toBe('www.suzukipusatjatim.id');
  });

  it('redirects the apex to www keeping path and query', () => {
    expect(r('https://suzukipusatjatim.id/')).toBe('https://www.suzukipusatjatim.id/');
    expect(r('https://suzukipusatjatim.id/mobil/xl7-hybrid/?utm_source=wa&x=1')).toBe('https://www.suzukipusatjatim.id/mobil/xl7-hybrid/?utm_source=wa&x=1');
    expect(r('http://suzukipusatjatim.id/harga/')).toBe('https://www.suzukipusatjatim.id/harga/');
    expect(r('https://SUZUKIPUSATJATIM.ID/promo/')).toBe('https://www.suzukipusatjatim.id/promo/');
  });

  it('also redirects before the SEO domain is configured', () => {
    expect(r('https://suzukipusatjatim.id/kontak/', null)).toBe('https://www.suzukipusatjatim.id/kontak/');
    expect(r('https://suzukipusatjatim.id/kontak/', '')).toBe('https://www.suzukipusatjatim.id/kontak/');
  });

  it('adds the trailing slash in the same hop (no chain) but leaves files and non-GET paths alone', () => {
    expect(r('https://suzukipusatjatim.id/mobil?x=1')).toBe('https://www.suzukipusatjatim.id/mobil/?x=1');
    expect(r('https://suzukipusatjatim.id/sitemap.xml')).toBe('https://www.suzukipusatjatim.id/sitemap.xml');
    expect(r('https://suzukipusatjatim.id/media/img/2/1600.webp')).toBe('https://www.suzukipusatjatim.id/media/img/2/1600.webp');
    expect(r('https://suzukipusatjatim.id/mobil', WWW, false)).toBe('https://www.suzukipusatjatim.id/mobil');
    expect(r('https://suzukipusatjatim.id')).toBe('https://www.suzukipusatjatim.id/');
  });

  it('cannot be turned into an open redirect', () => {
    const loc = r('https://suzukipusatjatim.id//evil.example/x/')!;
    expect(new URL(loc).host).toBe('www.suzukipusatjatim.id');
    expect(loc).toBe('https://www.suzukipusatjatim.id/evil.example/x/');
  });

  it('does not redirect the canonical host itself (no loop)', () => {
    expect(r('https://www.suzukipusatjatim.id/')).toBeNull();
    expect(r('https://www.suzukipusatjatim.id/mobil')).toBeNull();
  });

  it('never touches the admin, local, workers.dev or unrelated hosts', () => {
    expect(r('https://admin.suzukipusatjatim.id/')).toBeNull();
    expect(r('http://localhost:8787/')).toBeNull();
    expect(r('http://admin.localhost:8787/')).toBeNull();
    expect(r('http://127.0.0.1:8787/')).toBeNull();
    expect(r('https://suzuki-buana.someone.workers.dev/')).toBeNull();
    expect(r('https://suzukimenganti.vercel.app/')).toBeNull();
    expect(r('https://www.www.suzukipusatjatim.id/')).toBeNull();
  });

  it('follows the CMS setting when the owner chooses the apex as canonical', () => {
    expect(r('https://www.suzukipusatjatim.id/harga/', 'https://suzukipusatjatim.id')).toBe('https://suzukipusatjatim.id/harga/');
    expect(r('https://suzukipusatjatim.id/harga/', 'https://suzukipusatjatim.id')).toBeNull();
  });

  it('builds public origins on the canonical host so admin preview links skip the redirect', () => {
    expect(publicOrigin(new URL('https://admin.suzukipusatjatim.id/x'), WWW)).toBe('https://www.suzukipusatjatim.id');
    expect(publicOrigin(new URL('https://admin.suzukipusatjatim.id/x'), null)).toBe('https://www.suzukipusatjatim.id');
    expect(publicOrigin(new URL('http://admin.localhost:8787/'), WWW)).toBe('http://localhost:8787');
  });
});
