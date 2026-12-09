import { readFileSync } from 'node:fs';
import { crc32, deflateSync } from 'node:zlib';
import { ADMIN_ORIGIN, PUBLIC_ORIGIN } from './admin-origin';
import { expect, test, type Page, type Request } from '@playwright/test';

// Media uploads through the admin UI: photos are resized to WebP in the browser, unusable photos never leave it.
const admin = () => JSON.parse(readFileSync(new URL('../../.wrangler/e2e-admin.json', import.meta.url), 'utf8')) as { email: string; password: string };
const HEIC = readFileSync(new URL('./fixtures/foto-iphone.heic', import.meta.url));
const FORMAT = 'Format foto tidak didukung. Gunakan JPG, PNG, atau WebP.';
const SIZE = 'Ukuran foto melebihi 25 MB.';

async function login(page: Page) {
  const { email, password } = admin();
  await page.goto(`${ADMIN_ORIGIN}/masuk/`);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Kata sandi').fill(password);
  await page.getByRole('button', { name: 'Masuk' }).click();
  await expect(page).toHaveURL(ADMIN_ORIGIN + "/");
}

/** A real RGB PNG (diagonal gradient) of the given size. */
function png(width: number, height: number): Buffer {
  const row = width * 3 + 1;
  const raw = Buffer.alloc(row * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const o = y * row + 1 + x * 3;
      raw[o] = (x * 255) / width; raw[o + 1] = (y * 255) / height; raw[o + 2] = 119;
    }
  }
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body) >>> 0, body.length + 4);
    return out;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ]);
}

const isUpload = (r: Request) => r.method() === 'POST' && new URL(r.url()).pathname === '/api/media';

test.describe.configure({ mode: 'serial' });

test('a 2000×1200 PNG is uploaded as three WebP widths and can be used as a model hero', async ({ page, playwright }) => {
  await login(page);
  await page.goto(`${ADMIN_ORIGIN}/media/`);
  const field = page.locator('[data-media-field][data-kind="image"]');
  await field.getByLabel(/^Foto \(JPG, PNG/).setInputFiles({ name: 'ertiga.png', mimeType: 'image/png', buffer: png(2000, 1200) });
  await field.getByLabel('Teks alternatif').fill('Mobil uji tampak samping');
  await field.getByLabel('Hak pakai').selectOption('reference');
  const [response] = await Promise.all([
    page.waitForResponse((r) => isUpload(r.request())),
    field.getByRole('button', { name: 'Unggah foto' }).click(),
  ]);
  expect(response.status()).toBe(200);
  // The library reloads after an upload (so the JSON body is gone): read the new id from the URL.
  await expect(page).toHaveURL(/\/media\/\?diunggah=\d+#media-\d+$/);
  const id = Number(new URL(page.url()).searchParams.get('diunggah'));
  const body = { id, key: `img/${id}/`, widths: [480, 960, 1600] };
  await expect(page.getByRole('status')).toHaveText(`Media #${body.id} diunggah.`);
  await expect(page.locator(`#media-${body.id}`)).toContainText('Foto 1600×960');
  await expect(page.locator(`#media-${body.id}`)).toContainText('lebar 480, 960, 1600');

  const anonymous = await playwright.request.newContext({ baseURL: PUBLIC_ORIGIN });
  for (const w of body.widths) {
    const res = await page.request.get(`${ADMIN_ORIGIN}/media/${body.key}${w}.webp`);
    expect(res.status(), `${w}`).toBe(200);
    expect(res.headers()['content-type']).toBe('image/webp');
    expect(res.headers()['cache-control']).toBe('private, no-store');
    expect((await res.body()).subarray(8, 12).toString('ascii')).toBe('WEBP');
    // Reference media is never public.
    expect((await anonymous.get(`/media/${body.key}${w}.webp`)).status()).toBe(404);
  }
  expect((await page.request.get(`${ADMIN_ORIGIN}/media/${body.key}2000.webp`)).status()).toBe(404); // never upscaled or kept at full size
  await anonymous.dispose();

  await test.step('the upload box in the model editor sets the hero field', async () => {
    await page.goto(`${ADMIN_ORIGIN}/mobil/`);
    await page.getByRole('link', { name: 'Fronx', exact: true }).click();
    await page.getByRole('link', { name: 'Foto', exact: true }).click();
    const hero = page.locator('#foto [data-media-field]').filter({ has: page.locator('select[name="heroMediaId"]') });
    await hero.getByLabel(/^Foto \(JPG, PNG/).setInputFiles({ name: 'hero.png', mimeType: 'image/png', buffer: png(1000, 600) });
    await hero.getByLabel('Teks alternatif').fill('Fronx tampak depan');
    const [res] = await Promise.all([
      page.waitForResponse((r) => isUpload(r.request())),
      hero.getByRole('button', { name: 'Unggah foto' }).click(),
    ]);
    const uploaded = await res.json() as { id: number; widths: number[] };
    expect(uploaded.widths).toEqual([480, 960]); // 1600 is wider than the photo
    await expect(hero.getByRole('status')).toContainText(`Foto diunggah (#${uploaded.id})`);
    await expect(page.locator('select[name="heroMediaId"]')).toHaveValue(String(uploaded.id));
    // The new photo is offered in the gallery pickers too.
    await expect(page.locator(`select[name="gallery.0.mediaId"] option[value="${uploaded.id}"]`)).toHaveCount(1);
    await page.getByRole('button', { name: 'Simpan foto' }).click();
    await expect(page.getByRole('status').first()).toHaveText('Foto disimpan.');
    await expect(page.locator('select[name="heroMediaId"]')).toHaveValue(String(uploaded.id));

    // Now in use: the library offers no delete button and the API refuses.
    const del = await page.request.delete(`${ADMIN_ORIGIN}/api/media?id=${uploaded.id}`, { headers: { Origin: ADMIN_ORIGIN } });
    expect(del.status()).toBe(409);
    expect((await del.json()).error).toBe('Media ini masih dipakai.');
  });
});

test('HEIC and oversized photos show a message and nothing is uploaded', async ({ page }) => {
  await login(page);
  const sent: string[] = [];
  page.on('request', (r) => { if (isUpload(r)) sent.push(r.url()); });
  await page.goto(`${ADMIN_ORIGIN}/media/`);
  const field = page.locator('[data-media-field][data-kind="image"]');
  const file = field.getByLabel(/^Foto \(JPG, PNG/);
  const upload = field.getByRole('button', { name: 'Unggah foto' });
  await field.getByLabel('Teks alternatif').fill('Foto dari iPhone');

  await file.setInputFiles({ name: 'IMG_0001.heic', mimeType: 'image/heic', buffer: HEIC });
  await expect(field.getByRole('alert')).toHaveText(FORMAT);
  await upload.click();
  await expect(field.getByRole('alert')).toHaveText(FORMAT);

  // Same bytes with a JPG name and type: the browser cannot decode them either.
  await file.setInputFiles({ name: 'IMG_0001.jpg', mimeType: 'image/jpeg', buffer: HEIC });
  await expect(field.getByRole('alert')).toHaveText(FORMAT);
  await upload.click();
  await expect(field.getByRole('alert')).toHaveText(FORMAT);

  await file.setInputFiles({ name: 'besar.jpg', mimeType: 'image/jpeg', buffer: Buffer.alloc(25 * 1024 * 1024 + 1) });
  await expect(field.getByRole('alert')).toHaveText(SIZE);
  await upload.click();
  await expect(field.getByRole('alert')).toHaveText(SIZE);

  await page.waitForTimeout(500);
  expect(sent).toEqual([]);
});

test('without JavaScript the upload box is replaced by a notice', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await login(page); // the login form works without JS
  await page.goto(`${ADMIN_ORIGIN}/media/`);
  await expect(page.getByText('Unggah foto memerlukan JavaScript.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Unggah foto' })).toBeHidden();
  await context.close();
});
