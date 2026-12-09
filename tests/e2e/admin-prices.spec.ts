import { readFileSync } from 'node:fs';
import { ADMIN_ORIGIN, PUBLIC_ORIGIN } from './admin-origin';
import { expect, test, type Page } from '@playwright/test';

// Browser flow: a published model gets an OTR price in the grid; the public /harga/ shows it once verified.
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

test('enter a price as draft, verify it, and see it on the public price list', async ({ page, playwright }) => {
  await login(page);
  const anonymous = await playwright.request.newContext({ baseURL: PUBLIC_ORIGIN });
  const harga = () => anonymous.get('/harga/', { headers: { 'Cache-Control': 'no-cache' } });
  let modelUrl = '';

  await test.step('a published model with one type', async () => {
    await page.goto(`${ADMIN_ORIGIN}/mobil/baru/`);
    await page.getByLabel('Nama mobil').fill('Swift Uji Harga');
    await page.getByLabel('Kategori').selectOption({ label: 'Mobil Penumpang' });
    await page.getByRole('button', { name: 'Simpan draf' }).click();
    await expect(page.getByRole('status')).toHaveText('Info mobil disimpan.');
    await page.getByRole('link', { name: 'Tipe', exact: true }).click();
    const tipe = page.locator('#tipe');
    await tipe.locator('[name="rows.0.name"]').fill('GL MT');
    await tipe.locator('[name="rows.0.grade"]').fill('GL');
    await tipe.locator('[name="rows.0.transmission"]').selectOption('MT');
    await tipe.getByRole('button', { name: 'Simpan tipe' }).click();
    await expect(page.getByRole('status')).toHaveText('Tipe disimpan.');
    await page.getByRole('link', { name: 'Info', exact: true }).click();
    await page.getByRole('button', { name: 'Terbitkan' }).click();
    await expect(page.locator('.head .badge')).toHaveText('Terbit');
  });

  await test.step('the price page is linked from the menu', async () => {
    await page.getByRole('navigation', { name: 'Menu admin' }).getByRole('link', { name: 'Harga OTR' }).click();
    await expect(page).toHaveURL(/\/harga\/$/);
    await page.getByRole('link', { name: 'Swift Uji Harga' }).click();
    modelUrl = page.url();
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Harga OTR');
  });

  await test.step('a draft price is not public', async () => {
    await page.getByRole('link', { name: /Tambah harga GL MT Jakarta/ }).click();
    await page.getByLabel(/^Harga OTR/).fill('285000000');
    await page.getByLabel(/^Berlaku sejak/).fill('2026-01-01');
    await page.getByRole('button', { name: 'Simpan harga' }).click();
    await expect(page.getByRole('status')).toHaveText('Harga disimpan.');
    await expect(page.getByRole('link', { name: /Ubah harga GL MT Jakarta/ })).toHaveText('Rp 285.000.000');
    await expect(page.locator('.price-cell .badge')).toHaveText('Draf');
    expect(await (await harga()).text()).not.toContain('Swift Uji Harga');
  });

  await test.step('verify it: public shows Rp 285.000.000', async () => {
    await page.getByRole('link', { name: /Ubah harga GL MT Jakarta/ }).click();
    await page.getByLabel('Status').selectOption('verified');
    await page.getByRole('button', { name: 'Simpan harga' }).click();
    await expect(page.getByRole('status')).toHaveText('Harga disimpan.');
    await expect(page.locator('.price-cell .badge')).toHaveText('Terverifikasi');
    const html = await (await harga()).text();
    expect(html).toContain('Swift Uji Harga');
    expect(html).toContain('Rp 285.000.000');
  });

  await test.step('invalid input shows Indonesian messages', async () => {
    await page.getByRole('link', { name: /Ubah harga GL MT Jakarta/ }).click();
    await page.getByLabel(/^Harga OTR/).fill('0');
    await page.getByLabel(/^Berlaku sampai/).fill('2025-12-31');
    await page.getByRole('button', { name: 'Simpan harga' }).click();
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(page.getByText('Harga harus lebih dari nol.')).toBeVisible();
    await page.getByLabel(/^Harga OTR/).fill('285.000.000');
    await page.getByRole('button', { name: 'Simpan harga' }).click();
    await expect(page.getByText('Tanggal berakhir harus sama atau setelah tanggal berlaku.')).toBeVisible();
  });

  await test.step('copy to a new period creates a draft', async () => {
    await page.goto(modelUrl);
    await page.getByLabel('Tanggal berlaku baru').fill('2027-01-01');
    await page.getByRole('button', { name: 'Salin ke periode baru' }).click();
    await expect(page.getByRole('status')).toHaveText('1 harga disalin sebagai draf.');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Januari 2027');
    await expect(page.locator('.price-cell .badge')).toHaveText(['Draf', 'Terverifikasi']);
    expect(await (await harga()).text()).toContain('Rp 285.000.000');
  });

  await test.step('a second verified price on the same date is rejected', async () => {
    await page.getByRole('link', { name: /Tambah harga GL MT Jakarta/ }).click();
    await page.getByLabel(/^Harga OTR/).fill('290.000.000');
    await page.getByLabel(/^Berlaku sejak/).fill('2026-01-01');
    await page.getByLabel('Status').selectOption('verified');
    await page.getByRole('button', { name: 'Simpan harga' }).click();
    await expect(page.getByRole('alert')).toHaveText('Sudah ada harga terverifikasi untuk tipe dan wilayah ini dengan tanggal berlaku yang sama.');
  });

  await test.step('a region used by prices cannot be deleted', async () => {
    await page.goto(`${ADMIN_ORIGIN}/harga/wilayah/`);
    await page.getByRole('button', { name: 'Hapus' }).first().click();
    await expect(page.getByRole('alert')).toContainText('Wilayah ini masih dipakai oleh');
  });
});

test('a single price can be edited at 390px without page overflow', async ({ page }) => {
  await login(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${ADMIN_ORIGIN}/harga/`);
  await page.getByRole('link', { name: 'Swift Uji Harga' }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByRole('link', { name: /Ubah harga GL MT Jakarta berlaku 1 Januari 2026/ }).click();
  await expect(page.getByLabel(/^Harga OTR/)).toHaveValue('285.000.000');
  await page.getByLabel(/^Harga OTR/).fill('286.500.000');
  await page.getByRole('button', { name: 'Simpan harga' }).click();
  await expect(page.getByRole('status')).toHaveText('Harga disimpan.');
  await expect(page.getByRole('link', { name: /Ubah harga GL MT Jakarta berlaku 1 Januari 2026/ })).toHaveText('Rp 286.500.000');
});
