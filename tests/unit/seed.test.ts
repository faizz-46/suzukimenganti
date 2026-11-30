import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain ESM script without types
import { buildSeed, markdownToDoc } from '../../scripts/seed-lib.mjs';
import fronx from '../../src/content/vehicles/fronx.json';
import newCarry from '../../src/content/vehicles/new-carry.json';
import xl7 from '../../src/content/vehicles/xl7-hybrid.json';
import cekHarga from '../../src/content/articles/cek-harga-otr.json';
import kredit from '../../src/content/articles/membandingkan-kredit.json';
import testDrive from '../../src/content/articles/persiapan-test-drive.json';
import promo from '../../src/content/promotions/contoh-kampanye.json';
import template from '../../src/content/prices/template-otr.json';
import homepage from '../../src/content/settings/homepage.json';
import seo from '../../src/content/settings/seo.json';
import profile from '../../src/content/settings/profile.json';
import site from '../../src/content/business/site.json';

const seed = buildSeed({
  vehicles: { fronx, 'new-carry': newCarry, 'xl7-hybrid': xl7 },
  articles: { 'cek-harga-otr': cekHarga, 'membandingkan-kredit': kredit, 'persiapan-test-drive': testDrive },
  promotions: { 'contoh-kampanye': promo },
  prices: [template],
  settings: { homepage, seo, profile, site },
});

describe('seed-lib conversion', () => {
  it('converts Fronx to 5 variants with codes and transmissions', () => {
    const v = seed.rows.variants.filter((r: any) => r.model_id === 1);
    expect(v.map((r: any) => r.code)).toEqual(['gl-mt', 'gl-at', 'gx-mt', 'gx-at', 'sgx-at']);
    expect(v.map((r: any) => r.transmission)).toEqual(['MT', 'AT', 'MT', 'AT', 'AT']);
    expect(v[0].grade).toBe('GL');
  });
  it('keeps variant codes on colours', () => {
    const c = seed.rows.colours.find((r: any) => r.name === 'Savana Ivory');
    expect(c.variant_codes).toEqual(['gx-mt', 'gx-at']);
  });
  it('forces seo.index to false', () => {
    const s = seed.rows.settings.find((r: any) => r.key === 'seo');
    expect(s.value.index).toBe(false);
  });
  it('maps statuses, categories, and skips the empty price template', () => {
    expect(seed.rows.models.map((m: any) => m.status)).toEqual(['review', 'review', 'review']);
    expect(seed.rows.models.find((m: any) => m.slug === 'new-carry').category_id).toBe(2);
    expect(seed.rows.prices ?? []).toHaveLength(0);
  });
  it('deduplicates media by source file with img/<id>/ prefix keys', () => {
    const keys = seed.rows.media.map((m: any) => m.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(seed.rows.media[0].key).toMatch(/^img\/1\/$/);
    expect(seed.mediaFiles[0].key).toMatch(/^img\/1\/\d+\.webp$/);
    expect(seed.mediaFiles.length).toBe(seed.rows.media.length);
  });
  it('converts markdown to ProseMirror JSON', () => {
    const d = markdownToDoc('## H\n\nHalo [x](https://a.b) dunia\n\n- satu\n- dua\n');
    expect(d.content[0]).toMatchObject({ type: 'heading', attrs: { level: 2 } });
    expect(d.content[1].content[1].marks[0]).toEqual({ type: 'link', attrs: { href: 'https://a.b' } });
    expect(d.content[2].type).toBe('bulletList');
    expect(d.content[2].content).toHaveLength(2);
  });
});

describe('seed SQL', () => {
  it('applies to D1 (twice, idempotent) giving 3 models and 2 categories', async () => {
    for (let i = 0; i < 2; i++) {
      await env.DB.batch(seed.statements.map((s: string) => env.DB.prepare(s)));
    }
    const m = await env.DB.prepare('SELECT COUNT(*) AS n FROM models').first<{ n: number }>();
    const c = await env.DB.prepare('SELECT COUNT(*) AS n FROM categories').first<{ n: number }>();
    const a = await env.DB.prepare('SELECT COUNT(*) AS n FROM articles').first<{ n: number }>();
    expect(m?.n).toBe(3);
    expect(c?.n).toBe(2);
    expect(a?.n).toBe(3);
  });
});
