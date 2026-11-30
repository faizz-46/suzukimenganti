const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = process.env.QA_FIXTURE;
if (!root || !(path.basename(root).startsWith('phase05-cms-fixture'))) throw new Error('Use a separate phase05-cms-fixture directory.');
const origin = process.env.QA_CMS_ORIGIN || 'http://127.0.0.1:4322';
const shots = process.env.QA_SCREENSHOTS;
const chromiumPath = process.env.CHROMIUM_PATH;
const read = (name) => fs.readFile(path.join(root, 'src/content', name), 'utf8');
const write = (name, obj) => fs.writeFile(path.join(root, 'src/content', name), JSON.stringify(obj, null, 2) + '\n');
const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Jakarta', dateStyle: 'short' }).format(new Date());
const existing = 'collection/articles/item/cek-harga-otr';
const region = 'Wilayah Demo A';
const source = { url: 'https://example.test/sumber-uji', checked: today, label: 'Sumber sintetis untuk QA' };

async function main() {
  if (shots) await fs.mkdir(shots, {recursive:true});
  const browser = await chromium.launch({ executablePath: chromiumPath, args: chromiumPath ? ['--no-sandbox'] : [] });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
    page.on('console', message => { if (/Field validation failed/.test(message.text())) console.log(message.text().split('\n').slice(0,4).join('\n')); });
    await page.route(url => url.origin !== origin, route => route.abort());
    const cms = (route = '') => page.goto(origin + '/keystatic/' + route, {waitUntil:'domcontentloaded'});
    const main = page.locator('main');
    const box = (name) => main.getByRole('textbox', { name, exact: true });
    const shot = (name) => shots && page.screenshot({ path: path.join(shots, name + '.png') });
    const update = async (action) => {
      const response = page.waitForResponse(res => res.url().endsWith('/api/keystatic/update') && res.request().method() === 'POST');
      await main.getByRole('button', { name: action, exact: true }).click();
      const result = await response;
      if (result.status() !== 200) throw new Error(`Keystatic ${action}: HTTP ${result.status()} ${await result.text().catch(() => "")}`);
      await main.getByText(/Saved|Created/i).first().waitFor({state:'visible',timeout:5000}).catch(() => {});
    };
    const selectStatus = async () => {
      await main.getByRole('button', { name: /Status publikasi dan verifikasi/ }).click();
      await page.getByRole('option', { name: 'Terverifikasi · siap terbit' }).click();
    };
    const replacement = async (group, file, width, height) => {
      const media = main.getByRole('group', { name: group, exact: true });
      const chooser = page.waitForEvent('filechooser');
      await media.getByRole('button', {name:/Choose file|Replace/i}).click();
      await (await chooser).setFiles(path.join(root, 'public/media/review', file));
      await media.getByRole('textbox', {name:'Teks alternatif',exact:true}).fill('Foto referensi untuk pengujian unggahan');
      await media.getByRole('textbox', {name:'Lebar asli (piksel)'}).fill(String(width));
      await media.getByRole('textbox', {name:'Tinggi asli (piksel)'}).fill(String(height));
    };
    const waitRendered = async (route, locator, text) => {
      for (let attempt = 0; attempt < 12; attempt++) {
        await page.goto(origin + route, {waitUntil:'domcontentloaded', timeout:10000});
        if ((await page.locator(locator).first().textContent({timeout: 2500}).catch(() => ''))?.includes(text)) return;
        await page.waitForTimeout(300);
      }
      throw new Error(`${route} did not render ${text}`);
    };

    await cms();
    await main.getByRole('heading', {name:'Dashboard'}).waitFor();
    await shot('cms-dashboard');
    const csrf = await page.request.post(origin + '/api/keystatic/update', {headers:{Origin:'https://example.test'},data:{}});
    assert.equal(csrf.status(),403);
    console.log('Local CMS loads and rejects a cross-origin write.');

    await cms('collection/articles/create');
    await box('Judul artikel').fill('Artikel demo CMS');
    await box('Slug URL').fill('artikel-demo-cms');
    await box('Kategori').fill('Draf pengujian');
    await box('Ringkasan').fill('Contoh artikel terisolasi untuk menguji editor Phase 05.');
    await box('Isi artikel').fill('Isi demo yang dibuat melalui editor Keystatic.');
    await replacement('Foto sampul', 'cabin.webp', 960, 409);
    await shot('cms-article-create');
    await update('Create');
    const article = JSON.parse(await read('articles/artikel-demo-cms.json'));
    assert.equal(article.status, 'draft');
    assert.match(article.cover.upload, /^\/media\/editor\//);
    assert.match(article.richBody, /Isi demo yang dibuat/);
    await waitRendered('/artikel/artikel-demo-cms/', '.rich-article', 'Isi demo yang dibuat');
    const firstCover = await page.locator('.article-cover img, img.article-cover').getAttribute('src');
    assert.equal(firstCover, article.cover.upload);
    assert.equal((await page.request.get(origin + firstCover)).status(), 200);

    await cms('collection/articles/item/artikel-demo-cms');
    await replacement('Foto sampul', 'fronx.webp', 850, 520);
    await box('Isi artikel').press('End');
    await box('Isi artikel').press('Enter');
    await box('Isi artikel').pressSequentially('Paragraf setelah penggantian gambar.');
    await update('Save');
    const after = JSON.parse(await read('articles/artikel-demo-cms.json'));
    const pathFor = (url) => path.join(root, 'public', url);
    const replaced = await fs.readFile(pathFor(after.cover.upload));
    assert(replaced.equals(await fs.readFile(path.join(root,'public/media/review/fronx.webp'))));
    await waitRendered('/artikel/artikel-demo-cms/', '.rich-article','Paragraf setelah penggantian gambar.');
    await shot('article-rendered');

    await cms(existing);
    await box('Ringkasan').fill('Ringkasan artikel yang diperbarui melalui Keystatic.');
    await update('Save');
    await waitRendered('/artikel/cek-harga-otr/', '.article-intro', 'Ringkasan artikel yang diperbarui');
    assert.equal(await page.getByRole('link', {name: 'Suzuki Fronx', exact: true}).getAttribute('href'), '/mobil/fronx/');
    assert(await page.getByRole('link', {name: /Hal yang perlu dibandingkan|membandingkan/i}).count() > 0);
    console.log('Draft article creation, Markdoc, cover upload and replacement, existing article edit and related links passed.');

    await cms('collection/vehicles/item/fronx');
    await box('Ringkasan').fill('Deskripsi Fronx untuk demonstrasi CMS terisolasi.');
    await selectStatus();
    await shot('cms-vehicle-edit');
    await update('Save');
    await waitRendered('/mobil/fronx/', '.vehicle-detail', 'Deskripsi Fronx untuk demonstrasi');
    console.log('Vehicle edit is visible in local detail preview.');

    await cms('collection/prices/item/template-otr');
    await box('Nama entri').fill('Demo OTR Fronx GX AT');
    await box('ID tipe kendaraan').fill('gx-at');
    await box('Wilayah registrasi OTR').fill(region);
    await box('Harga OTR (Rp)').fill('200000000');
    await box('Berlaku sejak (WIB)').fill('2000-01-01');
    await box('URL referensi').fill(source.url);
    await box('Tanggal pemeriksaan').fill(today);
    await box('Nama referensi').fill(source.label);
    await box('Catatan dan ketentuan').fill('Angka contoh. Bukan harga resmi.');
    await selectStatus();
    await shot('cms-price-before');
    await update('Save');
    await waitRendered('/harga/', 'tbody', 'Rp 200.000.000');
    await shot('otr-before');
    await cms('collection/prices/item/template-otr');
    await box('Harga OTR (Rp)').fill('210000000');
    await shot('cms-price-after');
    await update('Save');
    const newPrice = JSON.parse(await read('prices/template-otr.json'));
    assert.equal(newPrice.idr, 210_000_000);
    assert.equal(newPrice.variantId, 'gx-at');
    await waitRendered('/harga/', 'tbody', 'Rp 210.000.000');

    await cms('collection/promotions/create');
    await box('Judul kampanye').fill('Kampanye demonstrasi CMS');
    await box('Slug URL').fill('kampanye-demonstrasi-cms');
    await box('Deskripsi').fill('Draf contoh dari Keystatic untuk pengujian internal.');
    await box('Mulai (WIB)').fill('2000-01-01');
    await box('Berakhir (WIB, inklusif)').fill('2000-01-02');
    await shot('cms-promotion-create');
    await update('Create');
    const promotion = JSON.parse(await read('promotions/kampanye-demonstrasi-cms.json'));
    assert.equal(promotion.status, 'draft');
    await waitRendered('/promo/kampanye-demonstrasi-cms/', 'h1', 'Kampanye demonstrasi CMS');

    await cms('singleton/business');
    await box('Label tombol WhatsApp').fill('Konsultasi WA · QA');
    await shot('cms-business');
    await update('Save');
    await waitRendered('/', '.header-chat', 'Konsultasi WA · QA');
    await cms('singleton/homepage');
    await box('Keterangan foto').fill('Suzuki Fronx · QA');
    await update('Save');
    await waitRendered('/', '.hero-caption','Suzuki Fronx · QA');
    console.log('OTR pricing edits, promotion creation, business and homepage settings passed.');

    await write('prices/qa-region-b.json', { ...newPrice, region:'Wilayah Demo B', idr:230_000_000 });
    await write('prices/qa-expired.json', { ...newPrice, variantId:'gl-at', idr:150_000_000, expires:'2000-01-02' });
    await write('prices/qa-future.json', { ...newPrice, variantId:'gl-mt', idr:140_000_000, effective:'2099-01-01' });
    await write('promotions/kampanye-demonstrasi-cms.json', {...promotion,status:'verified',source,terms:['Uji kedaluwarsa'],vehicleIds:['fronx']});
    await waitRendered('/promo/kampanye-demonstrasi-cms/', 'main', 'Penawaran telah berakhir.');
    assert.equal(await page.getByRole('link', {name:'Tanya penawaran ini'}).isVisible(),false);
    console.log('Verified but expired promotion shows expired status and has no visible active CTA.');

    await waitRendered('/', '.card-price', 'Rp 210.000.000');
    await waitRendered('/mobil/fronx/', 'main', 'Rp 210.000.000');
    await waitRendered('/harga/', 'tbody', 'Rp 230.000.000');
    await page.getByRole('searchbox').fill('fronx GX');
    await page.locator('[name=transmission]').selectOption('Otomatis');
    await page.locator('[name=region]').selectOption(region);
    assert.equal(await page.locator('[data-price-row]:visible').count(),1);
    assert.match(await page.locator('[data-price-row]:visible').innerText(), /Rp 210\.000\.000/);
    await shot('otr-filtered');
    await page.getByRole('link', {name:/Simulasikan Fronx/}).click({noWaitAfter:true});
    await page.locator('[name=price]').waitFor();
    await page.waitForFunction(() => document.querySelector('[name=price]')?.value === '210000000');
    assert.equal(await page.locator('[name=model]').inputValue(),'fronx');
    assert.equal(await page.locator('[name=variant]').inputValue(),'gx-at');
    assert.equal(await page.locator('[name=region]').inputValue(),region);
    assert.equal(await page.locator('[name=price]').inputValue(),'210000000');
    for (const [key, value] of Object.entries({down:'50000000', months:'36', rate:'12'})) await page.locator(`[name=${key}]`).fill(value);
    assert.equal(await page.locator('#monthly').textContent(), 'Rp 5.314.290');
    assert.equal(await page.locator('#principal').textContent(), 'Rp 160.000.000');
    assert.equal(await page.locator('#interest').textContent(), 'Rp 31.314.425');
    assert.equal(await page.locator('#total').textContent(), 'Rp 191.314.425');
    assert.equal(await page.locator('#total-paid').textContent(), 'Rp 241.314.425');
    assert.equal(await page.locator('#down-payment').textContent(), 'Rp 50.000.000');
    await shot('credit-calculated');
    await page.getByRole('link', {name:'Tanya pembiayaan',exact:true}).click();
    const draft = await page.getByRole('dialog').getByRole('textbox').inputValue();
    assert.match(draft,/Suzuki Fronx GX AT.*Wilayah Demo A.*210\.000\.000.*50\.000\.000.*36 bulan.*12%.*5\.314\.290/);
    await shot('credit-inquiry');
    await page.keyboard.press('Escape');
    await page.locator('[name=region]').selectOption('Wilayah Demo B');
    assert.equal(await page.locator('[name=price]').inputValue(),'230000000');
    assert.equal(await page.locator('#monthly').textContent(),'Rp 5.978.576');
    await page.locator('[name=rate]').fill('0');
    assert.equal(await page.locator('#monthly').textContent(),'Rp 5.000.000');
    assert.equal(await page.locator('#interest').textContent(),'Rp 0');
    await page.locator('[name=down]').fill('230000000');
    assert(await page.locator('#credit-error').isVisible());
    assert(!await page.locator('[data-credit-calculated]').isVisible());
    await page.locator('[name=variant]').selectOption('gl-at');
    assert.equal(await page.locator('[name=price]').inputValue(),'');
    assert.match(await page.locator('#price-hint').textContent(), /belum tersedia/);
    await page.locator('[name=price]').fill('200000000');
    await page.locator('[name=down]').fill('50000000');
    await page.locator('[name=rate]').fill('-1');
    assert(!await page.locator('[data-credit-calculated]').isVisible());
    await page.locator('[name=rate]').fill('12');
    assert.equal(await page.locator('#monthly').textContent(),'Rp 4.982.146');
    assert.match(await page.locator('#price-hint').textContent(), /manual/);
    console.log('Live propagation, filters, deep link, two regions, annuity, zero interest, WhatsApp, validation and missing-price fallback passed.');

    const business = JSON.parse(await read('business/site.json'));
    await write('business/site.json',{ ...business, publicationAuthorized:true, authorizationSource:source });
    await write('settings/seo.json',{ domain:'https://example.test', index:true });
    const env = { ...process.env, SITE_STAGE:'launch', SITE_OUTPUT:'./dist-test-launch' };
    delete env.CMS_MODE;
    execFileSync('npm',['run','build'],{cwd:root,env,stdio:'inherit'});
    const output = name => path.join(root, 'dist-test-launch', name);
    const exists = async name => fs.access(output(name)).then(()=>true,()=>false);
    for (const name of ['keystatic','api','artikel/artikel-demo-cms','artikel/cek-harga-otr','media/review','media/editor/articles/artikel-demo-cms/cover/upload.webp']) assert(!await exists(name),name);
    const html = name => fs.readFile(output(name), 'utf8');
    assert(!/artikel-demo-cms|kampanye-demonstrasi-cms/.test(await html('sitemap.xml')));
    assert.match(await html('index.html'), /Rp 210\.000\.000/);
    assert.match(await html('mobil/fronx/index.html'), /Rp 210\.000\.000/);
    assert.match(await html('harga/index.html'), /Rp 210\.000\.000/);
    assert.match(await html('simulasi-kredit/index.html'), /"idr":210000000/);
    assert.match(await html('robots.txt'), /https:\/\/example.test\/sitemap.xml/);
    console.log('Fresh launch build: no CMS, no drafts or review assets, no expired offer in sitemap, updated prices on all four surfaces.');
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
