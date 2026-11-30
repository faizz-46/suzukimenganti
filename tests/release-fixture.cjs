const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const directory = process.env.QA_FIXTURE;
const files = path.join(directory, 'dist');
const { tomorrow } = JSON.parse(fs.readFileSync(path.join(directory,'clock.json'),'utf8'));
const origin = 'http://localhost:8099';
const browserPath = process.env.CHROMIUM_PATH || undefined;
const html = name => fs.readFileSync(path.join(files,name),'utf8');
assert(!fs.existsSync(path.join(files,'media/review')));
assert(!fs.existsSync(path.join(files,'artikel/cek-harga-otr/')));
assert(!fs.existsSync(path.join(files,'promo/contoh-kampanye/')));
assert(!fs.existsSync(path.join(files,'promo/qa-future/')));
assert(!fs.existsSync(path.join(files,'mobil/xl7-hybrid/')));
assert.match(html('robots.txt'), /Sitemap: https:\/\/example.test\/sitemap.xml/);
const sitemap = html('sitemap.xml');
assert.match(sitemap, /https:\/\/example.test\/promo\/qa-active\//);
assert(!/qa-expired|qa-future|contoh-kampanye|xl7-hybrid|cek-harga-otr/.test(sitemap));
assert.match(html('mobil/fronx/index.html'), /rel="canonical" href="https:\/\/example.test\/mobil\/fronx\/"/);
assert.match(html('mobil/fronx/index.html'), /"@type":"Product"/);
assert.match(html('mobil/fronx/index.html'), /"@type":"BreadcrumbList"/);
assert.match(html('artikel/qa-public/index.html'), /"@type":"Article"/);
assert.match(html('promo/qa-expired/index.html'), /noindex/);
assert(!/Rp 111\.000\.000|Rp 140\.000\.000/.test(html('harga/index.html')));

(async () => {
  const browser = await chromium.launch({executablePath:browserPath,args:browserPath ? ['--no-sandbox']:[]});
  try {
    const context = await browser.newContext();
    await context.route(origin+'/**', route => {
      let file = path.join(files,new URL(route.request().url()).pathname);
      if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file,'index.html');
      return fs.existsSync(file) ? route.fulfill({path:file}) : route.fulfill({status:404});
    });
    const page = await context.newPage();
    await page.goto(origin+'/harga/');
    assert.equal(await page.locator('[data-price-row]:visible').count(),2);
    await page.locator('[name=region]').selectOption('Wilayah Uji Satu');
    await page.locator('[name=transmission]').selectOption('Otomatis');
    await page.getByRole('searchbox').fill('GX');
    assert.equal(await page.locator('[data-price-row]:visible').count(),1);
    assert.match(await page.locator('[data-price-row]:visible').innerText(), /123\.000\.000/);
    await page.locator('[name=transmission]').selectOption('Manual');
    assert.equal(await page.locator('[data-price-row]:visible').count(),0);

    await page.goto(origin+'/promo/');
    assert.equal(await page.locator('[data-active-offer]:visible').count(),1);
    assert.match(await page.locator('[data-active-offer]:visible').innerText(), /Kampanye uji aktif/);
    await page.getByRole('link',{name:'Lihat penawaran',exact:true}).click();
    await page.getByRole('link',{name:'Tanya penawaran ini'}).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Pesan',{exact:true}).fill('Pesan diubah untuk uji');
    assert.equal(await dialog.getByRole('link',{name:'Buka WhatsApp'}).getAttribute('href'),'https://wa.me/12025550123?text=Pesan%20diubah%20untuk%20uji');
    await page.keyboard.press('Escape');
    await page.goto(origin+'/promo/qa-expired/');
    assert(await page.getByText('Penawaran telah berakhir.',{exact:true}).isVisible());
    assert(!(await page.getByRole('link',{name:'Tanya penawaran ini'}).isVisible()));

    await page.clock.install({time:new Date(tomorrow+'T12:00:00+07:00')});
    await page.goto(origin+'/promo/qa-active/');
    await page.getByText('Penawaran telah berakhir.',{exact:true}).waitFor();
    assert(!(await page.getByRole('link',{name:'Tanya penawaran ini'}).isVisible()));
    await page.goto(origin+'/promo/');
    assert.equal(await page.locator('[data-active-offer]:visible').count(),0);
    assert(await page.locator('[data-offer-empty]').isVisible());
    console.log('Release fixture passed: approved content, robots, sitemap, canonical, schema, filters, effective prices, live offer expiry and verified WhatsApp link.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode=1; });
