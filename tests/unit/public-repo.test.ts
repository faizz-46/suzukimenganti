import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  findRedirect, getArticle, getContentVersion, bumpContentVersion, getModelPage, getPromotion, getSiteSettings,
  listActivePromotions, listArticles, listCategories, listModels, listPriceRows, mediaUrl,
} from '../../src/lib/repo/public';
import { applySeed } from './fixtures/seed';

const today = '2026-11-30';
const run = (sql: string, ...binds: unknown[]) => env.DB.prepare(sql).bind(...binds).run();

beforeEach(async () => {
  await applySeed();
  // Every seeded model is `review`; publish XL7 so there is one public model.
  await run("UPDATE models SET status = 'published' WHERE slug = 'xl7-hybrid'");
  await run('DELETE FROM redirects');
});

describe('models', () => {
  it('listModels({preview:false}) excludes the review-status Fronx', async () => {
    const slugs = (await listModels({ preview: false })).map(m => m.slug);
    expect(slugs).toContain('xl7-hybrid');
    expect(slugs).not.toContain('fronx');
  });

  it('listModels({preview:true}) includes it', async () => {
    const slugs = (await listModels({ preview: true })).map(m => m.slug);
    expect(slugs).toContain('fronx');
  });

  it('filters listModels by category slug', async () => {
    const all = await listModels({ preview: true, categorySlug: 'kendaraan-niaga' });
    expect(all.map(m => m.slug)).toEqual(['new-carry']);
  });

  it("getModelPage('fronx',{preview:false}) is null", async () => {
    expect(await getModelPage('fronx', { preview: false })).toBeNull();
    expect(await getModelPage('fronx', { preview: true })).not.toBeNull();
    expect(await getModelPage('nope', { preview: true })).toBeNull();
  });

  it('builds the model page with category, variants, colours and grouped specs', async () => {
    const page = await getModelPage('fronx', { preview: true });
    expect(page!.category).toEqual({ slug: 'mobil-penumpang', name: 'Mobil Penumpang' });
    expect(page!.variants.map(v => v.code)).toEqual(['gl-mt', 'gl-at', 'gx-mt', 'gx-at', 'sgx-at']);
    expect(page!.colours.find(c => c.name === 'Savana Ivory')!.variantCodes).toEqual(['gx-mt', 'gx-at']);
    expect(page!.specGroups[0].group).toBe('Dimensi');
    expect(page!.specGroups[0].rows.length).toBeGreaterThan(0);
    expect(page!.features).toEqual({ safety: [], engine: [], accessory: [] });
  });

  it('an approved hero appears in ModelPage.hero; a reference hero only in preview', async () => {
    const hidden = await getModelPage('xl7-hybrid', { preview: false });
    expect(hidden!.hero).toBeUndefined();
    const shown = await getModelPage('xl7-hybrid', { preview: true });
    expect(shown!.hero).toBeDefined();

    await run("UPDATE media SET rights = 'approved' WHERE id = (SELECT hero_media_id FROM models WHERE slug = 'xl7-hybrid')");
    const page = await getModelPage('xl7-hybrid', { preview: false });
    const { key, width } = (await env.DB.prepare(
      'SELECT key, width FROM media WHERE id = (SELECT hero_media_id FROM models WHERE slug = ?)',
    ).bind('xl7-hybrid').first<{ key: string; width: number }>())!;
    expect(page!.hero).toMatchObject({ src: `/media/${key}${width}.webp`, srcset: `/media/${key}${width}.webp ${width}w`, width });
    expect(page!.hero!.alt).not.toBe('');
  });
});

describe('prices', () => {
  const addPrice = async (status: string, effective = '2026-11-01') => {
    const v = (await env.DB.prepare(
      "SELECT v.id, v.model_id FROM variants v JOIN models m ON m.id = v.model_id WHERE m.slug = 'xl7-hybrid' ORDER BY v.sort LIMIT 1",
    ).first<{ id: number; model_id: number }>())!;
    await run(
      'INSERT INTO prices (model_id, variant_id, region_id, idr, effective, status) VALUES (?, ?, 1, 285000000, ?, ?)',
      v.model_id, v.id, effective, status,
    );
  };

  it('a verified Jakarta price for a published model appears in listPriceRows', async () => {
    expect(await listPriceRows({ today, preview: false })).toEqual([]);
    await addPrice('verified');
    const rows = await listPriceRows({ today, preview: false });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ modelSlug: 'xl7-hybrid', region: 'Jakarta', idr: 285000000, effective: '2026-11-01' });
    const page = await getModelPage('xl7-hybrid', { preview: false, today });
    expect(page!.prices).toHaveLength(1);
    expect(page!.startingPrice!.idr).toBe(285000000);
    expect((await listModels({ preview: false, today }))[0].startingPrice!.idr).toBe(285000000);
  });

  it('ignores drafts and future prices publicly', async () => {
    await addPrice('draft');
    await addPrice('verified', '2026-12-15');
    expect(await listPriceRows({ today, preview: false })).toEqual([]);
  });

  it('hides prices of a non-public model', async () => {
    await addPrice('verified');
    await run("UPDATE models SET status = 'review' WHERE slug = 'xl7-hybrid'");
    expect(await listPriceRows({ today, preview: false })).toEqual([]);
  });
});

describe('articles and promotions', () => {
  it('lists only live articles, evaluated against today', async () => {
    expect(await listArticles({ today, preview: false })).toEqual([]);
    await run("UPDATE articles SET status = 'published', published_on = '2026-11-29' WHERE slug = 'cek-harga-otr'");
    await run("UPDATE articles SET status = 'published', published_on = '2026-12-02' WHERE slug = 'membandingkan-kredit'");
    expect((await listArticles({ today, preview: false })).map(a => a.slug)).toEqual(['cek-harga-otr']);
    expect(await getArticle('membandingkan-kredit', { today, preview: false })).toBeNull();
    const art = await getArticle('cek-harga-otr', { today, preview: false });
    expect(art!.bodyHtml).toContain('<');
    expect((await listArticles({ today, preview: true })).length).toBe(3);
  });

  it('filters articles by language and links translations', async () => {
    await run("UPDATE articles SET status = 'published', published_on = '2026-11-29' WHERE slug = 'cek-harga-otr'");
    const orig = (await env.DB.prepare("SELECT id FROM articles WHERE slug = 'cek-harga-otr'").first<{ id: number }>())!.id;
    await run("INSERT INTO articles (slug, title, lang, translation_of, status, published_on) VALUES ('otr-en', 'OTR', 'en', ?, 'published', '2026-11-29')", orig);
    await run("INSERT INTO articles (slug, title, lang, translation_of, status, published_on) VALUES ('otr-jv', 'OTR', 'jv', ?, 'draft', NULL)", orig);
    expect((await listArticles({ today, preview: false })).map(a => a.slug)).toEqual(['cek-harga-otr']);
    expect((await listArticles({ today, preview: false, lang: 'en' })).map(a => a.slug)).toEqual(['otr-en']);
    expect((await listArticles({ today, preview: false, lang: 'all' })).map(a => a.slug).sort()).toEqual(['cek-harga-otr', 'otr-en']);
    expect((await listArticles({ today, preview: true, lang: 'jv' })).map(a => a.slug)).toEqual(['otr-jv']);
    expect(await getArticle('otr-en', { today, preview: false })).toBeNull();
    expect(await getArticle('cek-harga-otr', { today, preview: false, lang: 'en' })).toBeNull();
    const en = await getArticle('otr-en', { today, preview: false, lang: 'en' });
    expect(en).toMatchObject({ lang: 'en', translationOf: orig });
  });

  it('only lists active published promotions', async () => {
    expect(await listActivePromotions(today)).toEqual([]);
    await run("UPDATE promotions SET status = 'published', starts = '2026-11-01', expires = '2026-12-31'");
    expect((await listActivePromotions(today)).map(p => p.slug)).toEqual(['contoh-kampanye']);
    expect(await getPromotion('contoh-kampanye', { preview: false, today })).not.toBeNull();
    expect(await listActivePromotions('2027-01-01')).toEqual([]);
  });
});

describe('settings, categories, redirects, media urls, content version', () => {
  it('returns the Phase 05 settings shapes', async () => {
    const s = await getSiteSettings();
    expect(s.business.displayName).toBe('Suzuki | Buana Indomobil Trada');
    expect(s.homepage.sections.catalogue).toBe(true);
    expect(s.seo.index).toBe(false);
    expect(s.profile.visible).toBe(false);
  });

  it('lists categories in sort order', async () => {
    expect((await listCategories()).map(c => c.slug)).toEqual(['mobil-penumpang', 'kendaraan-niaga']);
  });

  it('finds redirects', async () => {
    expect(await findRedirect('/mobil/lama/')).toBeNull();
    await run("INSERT INTO redirects (from_path, to_path) VALUES ('/mobil/lama/', '/mobil/xl7-hybrid/')");
    expect(await findRedirect('/mobil/lama/')).toBe('/mobil/xl7-hybrid/');
  });

  it('builds media urls', () => {
    expect(mediaUrl('img/3/', 960)).toBe('/media/img/3/960.webp');
    expect(mediaUrl('pdf/4/file.pdf')).toBe('/media/pdf/4/file.pdf');
  });

  it('bumps the content version', async () => {
    const v = await getContentVersion();
    await bumpContentVersion();
    expect(await getContentVersion()).toBe(v + 1);
  });
});
