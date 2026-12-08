// Usage: node shoot.mjs <dir> [<dir>...]  (from design/mockups)
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const dirs = process.argv.slice(2);
const browser = await chromium.launch();
for (const dir of dirs) {
  mkdirSync(resolve(dir, 'shots'), { recursive: true });
  for (const page of ['index', 'model']) {
    for (const width of [390, 1440]) {
      const ctx = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 900 }, deviceScaleFactor: 1 });
      const p = await ctx.newPage();
      await p.goto(pathToFileURL(resolve(dir, `${page}.html`)).href, { waitUntil: 'networkidle' });
      await p.evaluate(async () => { document.querySelectorAll('img[loading=lazy]').forEach(i => i.loading = 'eager'); await document.fonts.ready; await Promise.all([...document.images].map(i => i.complete ? 0 : new Promise(r => { i.onload = i.onerror = r; }))); });
      await p.screenshot({ path: resolve(dir, 'shots', `${page}-${width}-top.png`) });
      const overflow = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      if (overflow > 0) console.log(`OVERFLOW ${dir}/${page} @${width}: ${overflow}px`);
      await p.screenshot({ path: resolve(dir, 'shots', `${page}-${width}.png`), fullPage: true });
      await ctx.close();
    }
  }
}
await browser.close();
console.log('done');
