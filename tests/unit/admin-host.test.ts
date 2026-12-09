import { describe, expect, it } from 'vitest';
import {
  adminHostname,
  adminOrigin,
  adminPath,
  isAdminHost,
  publicAdminRedirectLocation,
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
