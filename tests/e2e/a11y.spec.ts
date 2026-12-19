import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const audit = (path: string) => test(`axe: no serious/critical issues on ${path}`, async ({ page }) => {
  await page.goto(path);
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const blocking = results.violations.filter(v => v.impact === 'serious' || v.impact === 'critical');
  expect(blocking, blocking.map(v => `${v.id}: ${v.help}`).join('\n')).toEqual([]);
});

for (const path of ['/', '/en/', '/jv/', '/en/kontak/', '/mobil/', '/mobil/xl7-hybrid/', '/harga/', '/artikel/cek-harga-otr/']) {
  audit(path);
}