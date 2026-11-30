const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');

const origin = process.env.QA_ORIGIN || 'http://127.0.0.1:3000';
const root = process.env.QA_BASE || '/website';
const shots = process.env.QA_SCREENSHOTS;
const routes = {
  home: '/', catalogue: '/mobil/', fronx: '/mobil/fronx/', xl7: '/mobil/xl7-hybrid/', carry: '/mobil/new-carry/',
  pricing: '/harga/', credit: '/simulasi-kredit/', promotions: '/promo/', 'promotion-detail': '/promo/contoh-kampanye/',
  articles: '/artikel/', 'article-otr': '/artikel/cek-harga-otr/', 'article-credit': '/artikel/membandingkan-kredit/',
  'article-test-drive': '/artikel/persiapan-test-drive/', about: '/tentang/', contact: '/kontak/', privacy: '/privasi/', 'not-found': '/review-missing/',
};
const sizes = [['desktop',1440,900],['tablet',768,1024],['mobile',390,844]];
const browserPath = process.env.CHROMIUM_PATH || undefined;

async function load(page, route, status = 200) {
  const response = await page.goto(origin + root + route);
  assert.equal(response.status(), status, route);
  await page.evaluate(async () => {
    document.querySelectorAll('img').forEach(image => image.loading = 'eager');
    await Promise.all([...document.images].map(image => image.decode()));
    await document.fonts.ready;
  });
}

(async () => {
  if (shots) await fs.mkdir(shots, {recursive:true});
  const browser = await chromium.launch({executablePath:browserPath,args:browserPath ? ['--no-sandbox']:[]});
  const internal = new Set();
  try {
    for (const [device,width,height] of sizes) {
      const context = await browser.newContext({viewport:{width,height},reducedMotion:'reduce',permissions:['clipboard-read','clipboard-write']});
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      const titles = new Set();
      for (const [name,route] of Object.entries(routes)) {
        await load(page, route, name === 'not-found' ? 404 : 200);
        assert.equal(await page.locator('h1').count(),1,route);
        assert.equal(await page.locator('html').getAttribute('lang'),'id');
        assert.match(await page.locator('meta[name=robots]').getAttribute('content'), /noindex/);
        assert((await page.locator('meta[name=description]').getAttribute('content')).length > 30);
        assert(!titles.has(await page.title()),route);
        titles.add(await page.title());
        const geometry = await page.evaluate(() => {
          const dock = document.querySelector('.mobile-inquiry');
          const viewport = document.querySelector('.site-viewport');
          const text = [...document.querySelectorAll('main h1, main h2, main h3')].map(el => {
            const range = document.createRange(); range.selectNodeContents(el);
            const box = range.getBoundingClientRect();
            return [el.textContent,box.left,box.right];
          });
          return { overflow:document.documentElement.scrollWidth-innerWidth, innerOverflow:viewport.scrollWidth-viewport.clientWidth,
            dockTop:dock.getBoundingClientRect().top, dockHeight:dock.getBoundingClientRect().height,
            paneBottom:viewport.getBoundingClientRect().bottom, clipping:text.filter(([,left,right]) => left < -1 || right > innerWidth+1) };
        });
        assert.equal(geometry.overflow,0,route);
        assert.equal(geometry.innerOverflow,0,route);
        assert.deepEqual(geometry.clipping,[],route);
        if (device === 'mobile') {
          assert(geometry.dockHeight >= 46,route);
          assert(geometry.dockTop >= geometry.paneBottom - 1,route);
        }
        const links = await page.locator('a[href]').evaluateAll(elements => elements.map(a => a.href));
        for (const link of links) {
          const url = new URL(link);
          if (url.origin === origin) {
            if (url.hash && url.pathname === new URL(page.url()).pathname) {
              assert.equal(await page.locator('#' + url.hash.slice(1)).count(),1,link);
            } else internal.add(url.origin + url.pathname);
          }
        }
        if (shots && device !== 'tablet') {
          await page.screenshot({path:path.join(shots,name+'-'+device+'.png'),fullPage:true,animations:'disabled',
            style:device === 'mobile' ? 'body.website { display:block!important; height:auto!important; } .site-viewport { overflow:visible!important; }' : ''});
          if (name === 'home') await page.screenshot({path:path.join(shots,'home-'+device+'-fold.png'),animations:'disabled'});
        }
      }

      await load(page, '/');
      await page.keyboard.press('Tab');
      assert.equal(await page.locator(':focus').innerText(),'Lewati ke konten');
      if (device !== 'desktop') {
        const menu = page.getByRole('button',{name:'Menu',exact:true});
        await menu.focus();
        await page.keyboard.press('Enter');
        assert.equal(await menu.getAttribute('aria-expanded'),'true');
        await page.keyboard.press('Escape');
        assert.equal(await menu.getAttribute('aria-expanded'),'false');
        assert(await menu.evaluate(el => document.activeElement === el));
        await menu.click();
        await page.getByRole('navigation',{name:'Navigasi utama'}).getByRole('link',{name:'Mobil'}).click();
      } else await page.getByRole('link',{name:'Jelajahi Mobil',exact:true}).click();
      assert.equal(new URL(page.url()).pathname,root+'/mobil/');
      await page.getByRole('link',{name:'Lihat detail Fronx',exact:true}).click();
      assert.equal(new URL(page.url()).pathname,root+'/mobil/fronx/');
      await page.getByRole('heading',{name:'Spesifikasi, tipe dan warna'}).waitFor();
      const inquiry = async (button, pattern, intent) => {
        await page.evaluate(() => {
          const pane = window;
          pane.suzukiEvent = undefined;
          pane.addEventListener('suzuki:inquiry', event => { pane.suzukiEvent = event.detail; }, { once:true });
        });
        await button.click();
        const dialog = page.getByRole('dialog');
        await dialog.waitFor();
        const message = dialog.getByLabel('Pesan',{exact:true});
        assert.match(await message.inputValue(),pattern);
        assert.deepEqual(await page.evaluate(() => window.suzukiEvent),{action:'draft_open',intent});
        await message.fill('Draf yang saya ubah');
        await dialog.getByRole('button',{name:'Salin pesan'}).click();
        await dialog.getByText('Pesan disalin.').waitFor();
        assert.equal(await page.evaluate(() => navigator.clipboard.readText()),'Draf yang saya ubah');
        await page.keyboard.press('Escape');
        assert(!(await dialog.isVisible()));
      };
      await inquiry(page.getByRole('link',{name:'Tanya Fronx',exact:true}), /ketersediaan Suzuki Fronx/, 'model');
      await inquiry(page.getByRole('link',{name:'Tanya test drive',exact:true}), /test drive Suzuki Fronx/, 'test-drive');
      await inquiry(page.getByRole('link',{name:'Tanya harga OTR',exact:true}), /harga OTR Suzuki Fronx/, 'price');

      await load(page,'/harga/');
      const query = page.getByRole('searchbox');
      await query.fill('Fronx');
      assert.equal(await page.locator('[data-price-row]:visible').count(),1);
      await page.locator('[name=model]').selectOption('XL7 Hybrid');
      assert.equal(await page.locator('[data-price-row]:visible').count(),0);
      await page.getByRole('button',{name:'Atur ulang'}).click();
      await page.getByText('3 baris ditampilkan.').waitFor();
      assert.equal(await page.locator('[data-price-row]:visible').count(),3);

      await load(page,'/simulasi-kredit/?mobil=fronx');
      assert.equal(await page.locator('[name=model]').inputValue(),'fronx');
      await page.locator('[name=price]').fill('200000000');
      await page.locator('[name=down]').fill('50000000');
      await page.locator('[name=months]').fill('36');
      await page.locator('[name=rate]').fill('12');
      await page.getByRole('button',{name:'Hitung angsuran'}).click();
      assert.equal(await page.locator('#monthly').innerText(),'Rp 4.982.146');
      await inquiry(page.getByRole('link',{name:'Tanya pembiayaan',exact:true}), /Suzuki Fronx.*36 bulan.*12%.*4\.982\.146/, 'finance');
      await page.locator('[name=down]').fill('200000000');
      await page.getByRole('button',{name:'Hitung angsuran'}).click();
      assert(await page.getByRole('alert').isVisible());
      assert(!(await page.locator('[data-credit-calculated]').isVisible()));
      await page.locator('[name=down]').fill('50000000');
      await page.locator('[name=months]').fill('0');
      await page.getByRole('button',{name:'Hitung angsuran'}).click();
      assert(!(await page.locator('[name=months]').evaluate(el => el.checkValidity())));
      assert(!(await page.locator('[data-credit-calculated]').isVisible()));

      await load(page,'/promo/');
      assert.equal(await page.locator('[data-active-offer]:visible').count(),0);
      await page.getByRole('link',{name:'Lihat contoh kampanye'}).click();
      assert.equal(new URL(page.url()).pathname,root+'/promo/contoh-kampanye/');
      await page.getByText('Draf tinjauan',{exact:true}).waitFor();
      await inquiry(page.getByRole('link',{name:'Tanya penawaran yang tersedia'}), /sedang berlaku/, 'promotion');

      await load(page,'/artikel/');
      await page.getByRole('link',{name:'Apa saja yang perlu dicek pada harga OTR?',exact:true}).last().click();
      assert.equal(new URL(page.url()).pathname,root+'/artikel/cek-harga-otr/');
      assert(await page.getByRole('navigation',{name:'Jejak navigasi'}).getByRole('link',{name:'Artikel'}).isVisible());
      assert(await page.getByRole('heading',{name:'Artikel terkait'}).isVisible());
      await load(page,'/kontak/');
      await inquiry(page.locator('.contact-panel').getByRole('link',{name:'Konsultasi WhatsApp',exact:true}), /pilihan mobil Suzuki/, 'general');

      assert.deepEqual(errors,[]);
      console.log(`${device} ${width}×${height}: ${titles.size} pages, no overflow/clipped headings, and navigation, draft, price and calculator flows passed.`);
      await context.close();
    }
    const context = await browser.newContext({javaScriptEnabled:false,viewport:{width:390,height:844}});
    const page = await context.newPage();
    await page.goto(origin + root + '/simulasi-kredit/');
    assert(!(await page.getByRole('button',{name:'Hitung angsuran'}).isEnabled()));
    assert(await page.getByText('Kalkulator interaktif memerlukan JavaScript.').isVisible());
    assert(await page.getByRole('navigation',{name:'Navigasi utama'}).getByRole('link',{name:'Mobil'}).isVisible());
    for (const target of internal) assert.equal((await page.request.head(target)).status(),200,target);
    const robots = await page.request.get(origin+root+'/robots.txt');
    assert.match(await robots.text(),/Disallow: \//);
    const sitemap = await page.request.get(origin+root+'/sitemap.xml');
    assert(!(await sitemap.text()).includes('<loc>'));
    console.log(`${internal.size} distinct internal destinations returned HTTP 200. No-JS navigation, private robots.txt and empty preview sitemap verified.`);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode=1; });
