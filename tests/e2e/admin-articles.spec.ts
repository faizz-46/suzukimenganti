import { readFileSync } from 'node:fs';
import { ADMIN_ORIGIN, PUBLIC_ORIGIN } from './admin-origin';
import { expect, test, type Page } from '@playwright/test';

// Article editor: write a heading + paragraph with the rich-text editor, publish with today's date (WIB),
// read it on /artikel/<slug>/ with its table of contents. The admin comes from tests/e2e/fixtures/seed-admin.mjs.
const admin = () => JSON.parse(readFileSync(new URL('../../.wrangler/e2e-admin.json', import.meta.url), 'utf8')) as { email: string; password: string };
const todayWib = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

async function login(page: Page) {
  const { email, password } = admin();
  await page.goto(`${ADMIN_ORIGIN}/masuk/`);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Kata sandi').fill(password);
  await page.getByRole('button', { name: 'Masuk' }).click();
  await expect(page).toHaveURL(ADMIN_ORIGIN + "/");
}

test.describe.configure({ mode: 'serial' });

const slug = `uji-artikel-${Date.now()}`;

test('write and publish an article with the editor, see it with its table of contents', async ({ page, playwright }) => {
  await login(page);
  await page.goto(`${ADMIN_ORIGIN}/artikel/`);
  await page.getByRole('link', { name: 'Tambah artikel' }).click();
  await expect(page).toHaveURL(/\/artikel\/baru\/$/);

  await page.getByLabel('Judul', { exact: true }).fill('Uji Artikel Editor');
  await page.getByLabel(/^Slug/).fill(slug);

  await test.step('heading + paragraph in the editor', async () => {
    const body = page.getByRole('textbox', { name: 'Isi artikel' });
    await expect(body).toBeVisible();
    await expect(page.getByText('Editor artikel memerlukan JavaScript.')).toBeHidden();
    await body.click();
    await page.getByRole('toolbar', { name: 'Format isi artikel' }).getByRole('button', { name: 'H2', exact: true }).click();
    await page.keyboard.type('Langkah pertama');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Datang ke dealer <bawa KTP>.');
    await expect(body.locator('h2')).toHaveText('Langkah pertama');
  });

  await test.step('SEO panel: counter warning and snippet preview', async () => {
    await page.getByLabel(/^Judul SEO/).fill('J'.repeat(61));
    await expect(page.locator('[data-count-for="f-seoTitle"]')).toHaveText('61 karakter. Lebih dari 60, bisa terpotong di hasil pencarian.');
    await page.getByLabel(/^Judul SEO/).fill('Uji Artikel');
    await expect(page.locator('[data-count-for="f-seoTitle"]')).toHaveText('11/60 karakter.');
    await expect(page.locator('[data-snippet-title]')).toHaveText(/^Uji Artikel \| .+/);
    await expect(page.locator('[data-snippet-url]')).toContainText(`/artikel/${slug}/`);
  });

  await page.getByLabel(/^Tanggal terbit/).fill(todayWib());
  await page.getByRole('button', { name: 'Terbitkan' }).click();
  await expect(page).toHaveURL(/\/artikel\/\d+\/\?disimpan=1$/);
  await expect(page.getByRole('status').first()).toHaveText('Artikel disimpan.');

  const anonymous = await playwright.request.newContext({ baseURL: PUBLIC_ORIGIN });
  await test.step('public page: server-rendered body, escaped text, TOC entry', async () => {
    const res = await anonymous.get(`/artikel/${slug}/`);
    expect(res.status()).toBe(200);
    const html = await res.text();
    expect(html).toContain('<h2 id="bagian-langkah-pertama">Langkah pertama</h2>');
    expect(html).toContain('<p>Datang ke dealer &lt;bawa KTP&gt;.</p>');
    expect(html).toContain('href="#bagian-langkah-pertama"');
    const list = await anonymous.get('/artikel/', { headers: { 'Cache-Control': 'no-cache' } });
    expect(await list.text()).toContain(`/artikel/${slug}/`);
  });

  await test.step('the editor bundle never reaches public pages', async () => {
    for (const path of ['/', '/artikel/', `/artikel/${slug}/`, '/harga/']) {
      const res = await anonymous.get(path);
      const html = await res.text();
      expect(html.toLowerCase()).not.toContain('tiptap');
      for (const [, src] of html.matchAll(/<script[^>]+src="([^"]+)"/g)) {
        const js = await (await anonymous.get(src)).text();
        expect(js, `${path} → ${src}`).not.toMatch(/tiptap|ProseMirror/i);
      }
    }
  });

  await page.goto(`${PUBLIC_ORIGIN}/artikel/${slug}/`);
  await page.getByRole('navigation', { name: 'Daftar isi' }).getByRole('link', { name: 'Langkah pertama' }).click();
  await expect(page).toHaveURL(/#bagian-langkah-pertama$/);
  await anonymous.dispose();
});

test('without JavaScript the editor shows a notice and saving keeps the body', async ({ browser, playwright }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, javaScriptEnabled: false });
  const page = await context.newPage();
  await login(page);
  await page.goto(`${ADMIN_ORIGIN}/artikel/`);
  await page.getByRole('link', { name: 'Uji Artikel Editor' }).first().click();
  await expect(page.getByText('Editor artikel memerlukan JavaScript.')).toBeVisible();
  await page.getByLabel('Judul', { exact: true }).fill('Uji Artikel Tanpa JS');
  await page.getByRole('button', { name: 'Simpan', exact: true }).click();
  await expect(page.getByRole('status').first()).toHaveText('Artikel disimpan.');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  const anonymous = await playwright.request.newContext({ baseURL: PUBLIC_ORIGIN });
  const html = await (await anonymous.get(`/artikel/${slug}/`)).text();
  expect(html).toContain('Uji Artikel Tanpa JS');
  expect(html).toContain('<h2 id="bagian-langkah-pertama">Langkah pertama</h2>');
  await anonymous.dispose();
  await context.close();
});
