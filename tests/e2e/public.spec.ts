import { expect, test } from '@playwright/test';

// Public site structure table (spec "Public site structure"). The seeded models, articles and the
// promotion are all in review, so their detail URLs are covered by the 404 checks instead.
const routes = [
  '/', '/mobil/', '/mobil/?kategori=kendaraan-niaga', '/harga/', '/simulasi-kredit/', '/promo/',
  '/artikel/', '/artikel/kategori/harga-dan-pembiayaan/', '/tentang/', '/kontak/', '/privasi/',
];

for (const route of routes) {
  test(`${route} returns 200 with noindex`, async ({ request }) => {
    const res = await request.get(route);
    expect(res.status()).toBe(200);
    expect(res.headers()['x-robots-tag']).toContain('noindex');
    const html = await res.text();
    expect(html).toContain('<meta name="robots" content="noindex,nofollow,noarchive"');
  });
}

for (const route of ['/mobil/fronx/', '/promo/contoh-kampanye/', '/artikel/kategori/tidak-ada/', '/tidak-ada/']) {
  test(`${route} returns 404 with noindex (unpublished or unknown)`, async ({ request }) => {
    const res = await request.get(route);
    expect(res.status()).toBe(404);
    expect(res.headers()['x-robots-tag']).toContain('noindex');
  });
}

test('reference media is not served; unknown media is 404', async ({ request }) => {
  for (const path of ['/media/img/1/850.webp', '/media/img/999/850.webp', '/media/../wrangler.jsonc']) {
    const res = await request.get(path);
    expect(res.status(), path).toBe(404);
    expect(res.headers()['x-robots-tag']).toContain('noindex');
  }
});

test('robots.txt disallows everything while not indexable', async ({ request }) => {
  const res = await request.get('/robots.txt');
  expect(res.status()).toBe(200);
  expect(await res.text()).toContain('Disallow: /');
  expect(res.headers()['x-robots-tag']).toContain('noindex');
});

test('sitemap is empty while not indexable', async ({ request }) => {
  const res = await request.get('/sitemap.xml');
  expect(res.status()).toBe(200);
  expect(await res.text()).not.toContain('<loc>');
});

test('/ ships no admin script bundles and works without JS-only content', async ({ request }) => {
  const html = await (await request.get('/')).text();
  const scripts = [...html.matchAll(/<script\b[^>]*>/g)].map(m => m[0]);
  for (const tag of scripts) expect(tag).not.toMatch(/admin/i);
  expect(html).toContain('<h1');
  expect(html).not.toContain('/media/review/');
});

test('public pages carry the edge cache header', async ({ request }) => {
  const res = await request.get('/harga/');
  expect(res.headers()['cache-control']).toContain('s-maxage=300');
});

test('page paths without a trailing slash 301 to the canonical URL', async ({ request }) => {
  const res = await request.get('/mobil', { maxRedirects: 0 });
  expect(res.status()).toBe(301);
  expect(res.headers()['location']).toBe('/mobil/');
});

test('/mobil/?kategori=kendaraan-niaga lists only commercial models', async ({ request }) => {
  const html = await (await request.get('/mobil/?kategori=kendaraan-niaga')).text();
  expect(html).toContain('New Carry');
  expect(html).not.toContain('XL7');
  expect(html).toMatch(/kategori=kendaraan-niaga/);
  expect(html).toMatch(/aria-current="page"[^>]*>Kendaraan Niaga|>Kendaraan Niaga<\/a>[^>]*aria-current="page"/);
});

test('model page and price list render without JavaScript', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto('/mobil/xl7-hybrid/');
  await expect(page.locator('h1')).toContainText(/XL7/i);
  await expect(page.locator('.tipe-switch .tipe-panel').first()).toBeVisible();
  await page.goto('/harga/');
  await expect(page.locator('h1')).toContainText(/Harga OTR/);
  await expect(page.getByText('Harga tidak mengikat, dapat berubah sewaktu-waktu.')).toBeVisible();
  const filters = page.locator('#price-filters');
  if (await filters.count()) await expect(filters.locator('fieldset')).toHaveAttribute('disabled', '');
  await context.close();
});

test.describe('multilingual', () => {
  for (const [lang, route] of [['en', '/en/'], ['jv', '/jv/'], ['en', '/en/kontak/'], ['jv', '/jv/kontak/'], ['en', '/en/artikel/'], ['jv', '/jv/artikel/']] as const) {
    test(`${route} is ${lang}, noindex while not indexable, no canonical or hreflang`, async ({ request }) => {
      const res = await request.get(route);
      expect(res.status()).toBe(200);
      expect(res.headers()['x-robots-tag']).toContain('noindex');
      const html = await res.text();
      expect(html).toContain(`<html lang="${lang}"`);
      expect(html).toContain('<meta name="robots" content="noindex,nofollow,noarchive"');
      expect(html).not.toContain('rel="canonical"');
      expect(html).not.toContain('hreflang="x-default"');
      expect(html).not.toMatch(/UNVERIFIED|PLACEHOLDER/);
      // the language switcher lists all three versions
      expect(html).toContain('class="lang-switch"');
    });
  }

  for (const route of ['/fr/', '/en/nope/', '/en/artikel/tidak-ada/', '/jv/artikel/cek-harga-otr/', '/artikel/tidak-ada-en/']) {
    test(`${route} is a 404`, async ({ request }) => {
      expect((await request.get(route)).status()).toBe(404);
    });
  }

  test('/en redirects to /en/', async ({ request }) => {
    const res = await request.get('/en', { maxRedirects: 0 });
    expect(res.status()).toBe(301);
    expect(res.headers().location).toContain('/en/');
  });

  test('llms.txt and sitemap.xml are empty while not indexable', async ({ request }) => {
    expect((await (await request.get('/llms.txt')).text()).trim()).toBe('');
    expect(await (await request.get('/sitemap.xml')).text()).not.toContain('<loc>');
  });
});
