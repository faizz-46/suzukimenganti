import { readFileSync } from 'node:fs';
import { ADMIN_ORIGIN, PUBLIC_ORIGIN } from './admin-origin';
import { expect, test, type Page } from '@playwright/test';

// Browser flow through the admin: category → model with types, a colour and spec rows → publish → slug change.
// The admin comes from tests/e2e/fixtures/seed-admin.mjs (read lazily: the webServer writes it).
const admin = () => JSON.parse(readFileSync(new URL('../../.wrangler/e2e-admin.json', import.meta.url), 'utf8')) as { email: string; password: string };

async function login(page: Page) {
  const { email, password } = admin();
  await page.goto(`${ADMIN_ORIGIN}/masuk/`);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Kata sandi').fill(password);
  await page.getByRole('button', { name: 'Masuk' }).click();
  await expect(page).toHaveURL(ADMIN_ORIGIN + "/");
}

test.describe.configure({ mode: 'serial' });

test('create a category and a published model, then rename its slug', async ({ page, playwright }) => {
  await login(page);

  await test.step('category "Uji"', async () => {
    await page.goto(`${ADMIN_ORIGIN}/kategori/baru/`);
    await page.getByLabel('Nama').fill('Uji');
    await expect(page.getByLabel(/^Slug/)).toHaveValue('uji'); // suggested from the name
    await page.getByRole('button', { name: 'Simpan', exact: true }).click();
    await expect(page.getByRole('status')).toHaveText('Kategori disimpan.');
    await expect(page.getByRole('link', { name: 'Uji' })).toBeVisible();
  });

  await test.step('model "Ertiga"', async () => {
    await page.goto(`${ADMIN_ORIGIN}/mobil/baru/`);
    await page.getByLabel('Nama mobil').fill('Ertiga');
    await page.getByLabel('Kategori').selectOption({ label: 'Uji' });
    await page.getByRole('button', { name: 'Simpan draf' }).click();
    await expect(page).toHaveURL(/\/mobil\/\d+\/\?disimpan=info#info$/);
    await expect(page.getByRole('status')).toHaveText('Info mobil disimpan.');
  });

  await test.step('two types', async () => {
    await page.getByRole('link', { name: 'Tipe', exact: true }).click();
    const tipe = page.locator('#tipe');
    await expect(tipe).toBeVisible();
    await expect(page.locator('#warna')).toBeHidden();
    for (const [i, name, grade, tr] of [[0, 'GL MT', 'GL', 'MT'], [1, 'GX AT', 'GX', 'AT']] as const) {
      await tipe.locator(`[name="rows.${i}.name"]`).fill(name);
      await tipe.locator(`[name="rows.${i}.grade"]`).fill(grade);
      await tipe.locator(`[name="rows.${i}.transmission"]`).selectOption(tr);
    }
    await tipe.getByRole('button', { name: 'Simpan tipe' }).click();
    await expect(page.getByRole('status')).toHaveText('Tipe disimpan.');
    await expect(page.locator('#tipe code')).toHaveText(['gl-mt', 'gx-at']);
    // With JS, "Tambah baris" appends a row after the 2 saved + 3 blank rows.
    await page.locator('#tipe').getByRole('button', { name: 'Tambah baris' }).click();
    await expect(page.locator('#tipe [name="rows.5.code"]')).toBeFocused();
    await expect(page.locator('#tipe [name="rows.5.name"]')).toBeVisible();
  });

  await test.step('one colour on one type', async () => {
    await page.getByRole('link', { name: 'Warna', exact: true }).click();
    const warna = page.locator('#warna');
    await warna.locator('[name="rows.0.name"]').fill('Putih');
    await warna.locator('[name="rows.0.hex1"]').fill('#ffffff');
    await warna.locator('[name="rows.0.variantCodes"][value="gx-at"]').check();
    await warna.getByRole('button', { name: 'Simpan warna' }).click();
    await expect(page.getByRole('status')).toHaveText('Warna disimpan.');
    await expect(page.locator('#warna [name="rows.0.hex1"]')).toHaveValue('#FFFFFF');
  });

  await test.step('two spec rows in "Mesin"', async () => {
    await page.getByRole('link', { name: 'Spesifikasi', exact: true }).click();
    const spec = page.locator('#spesifikasi');
    await spec.locator('[name="rows.0.groupName"]').fill('Mesin');
    await spec.locator('[name="rows.0.label"]').fill('Kapasitas mesin');
    await spec.locator('[name="rows.0.value"]').fill('1.462 cc');
    await spec.locator('[name="rows.1.groupName"]').fill('Mesin');
    await spec.locator('[name="rows.1.label"]').fill('Transmisi');
    await spec.locator('[name="rows.1.perVariant.gl-mt"]').fill('5 percepatan manual');
    await spec.locator('[name="rows.1.perVariant.gx-at"]').fill('4 percepatan otomatis');
    await spec.getByRole('button', { name: 'Simpan spesifikasi' }).click();
    await expect(page.getByRole('status')).toHaveText('Spesifikasi disimpan.');
  });

  const anonymous = await playwright.request.newContext({ baseURL: PUBLIC_ORIGIN });

  await test.step('publish', async () => {
    expect((await anonymous.get('/mobil/ertiga/')).status()).toBe(404);
    await page.getByRole('link', { name: 'Info', exact: true }).click();
    await page.getByRole('button', { name: 'Terbitkan' }).click();
    await expect(page.getByRole('status')).toHaveText('Info mobil disimpan.');
    await expect(page.locator('.head .badge')).toHaveText('Terbit');
    const res = await anonymous.get('/mobil/ertiga/');
    expect(res.status()).toBe(200);
    const html = await res.text();
    for (const text of ['GL MT', 'GX AT', 'Kapasitas mesin']) expect(html).toContain(text);
    expect(html).toMatch(/<h3[^>]*>Mesin<\/h3>/);
  });

  await test.step('slug change keeps the old URL working', async () => {
    await page.getByLabel(/^Slug/).fill('all-new-ertiga');
    await page.getByRole('button', { name: 'Simpan', exact: true }).click();
    await expect(page.getByRole('status')).toHaveText('Info mobil disimpan.');
    const old = await anonymous.get('/mobil/ertiga/', { maxRedirects: 0 });
    expect(old.status()).toBe(301);
    expect(old.headers()['location']).toBe('/mobil/all-new-ertiga/');
    expect((await anonymous.get('/mobil/all-new-ertiga/')).status()).toBe(200);
  });

  await test.step('a stale form is rejected', async () => {
    // Load the SEO form, let "another admin" save first, then submit the stale form.
    const other = await page.context().newPage();
    await other.goto(page.url().replace(/[?#].*$/, '') + '#seo');
    await page.getByRole('link', { name: 'SEO', exact: true }).click();
    await other.locator('#seo [name="seoTitle"]').fill('Judul dari admin lain');
    await other.getByRole('button', { name: 'Simpan SEO' }).click();
    await expect(other.getByRole('status')).toHaveText('SEO disimpan.');
    await page.locator('#seo [name="seoTitle"]').fill('Judul saya');
    await page.getByRole('button', { name: 'Simpan SEO' }).click();
    await expect(page.getByRole('alert')).toHaveText('Data ini sudah diubah oleh admin lain. Muat ulang halaman untuk melihat versi terbaru.');
    await other.close();
  });

  await anonymous.dispose();
});

test('the model editor fits a 390px screen and works without JavaScript', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, javaScriptEnabled: false });
  const page = await context.newPage();
  await login(page);
  await page.goto(`${ADMIN_ORIGIN}/mobil/`);
  await page.getByRole('link', { name: 'XL7 Hybrid' }).click();
  // Without JS every tab is a visible section, and "Tambah baris" is not offered (blank rows are).
  for (const id of ['info', 'foto', 'tipe', 'warna', 'spesifikasi', 'fitur', 'seo']) await expect(page.locator(`#${id}`)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Tambah baris' })).toHaveCount(0);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await page.getByRole('link', { name: 'Akun' }).click();
  await expect(page.getByRole('heading', { name: 'Akun admin' })).toBeVisible();
  await expect(page.getByRole('rowheader', { name: /Admin E2E/ })).toBeVisible();
  await page.getByRole('link', { name: 'Ganti kata sandi saya' }).click();
  await expect(page.getByLabel('Kata sandi baru', { exact: true })).toBeVisible();
  await page.getByLabel('Kata sandi saat ini').fill('salah-sekali-ya');
  await page.getByLabel('Kata sandi baru', { exact: true }).fill('pendek');
  await page.getByLabel('Ulangi kata sandi baru').fill('pendek');
  await page.getByRole('button', { name: 'Simpan kata sandi' }).click();
  await expect(page.locator('.field-error')).toHaveText(['Minimal 12 karakter.']);
  await context.close();
});
