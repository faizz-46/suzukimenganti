import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
// @ts-expect-error plain ESM script without types
import { articleStatements, validateArticleFile } from '../../scripts/articles-lib.mjs';
import { applySeed } from './fixtures/seed';

const base = {
  slug: 'suzuki-otr-price-checklist', lang: 'en', translationOf: 'cek-harga-otr', title: "What's in an OTR price?",
  category: 'Harga dan pembiayaan', description: 'Short.', seoTitle: 'OTR price checklist',
  metaDescription: 'Check the OTR price.', richBody: '## First question\n\nAnswer with an apostrophe: it\'s fine.\n\n- one\n- two',
  relatedVehicles: ['fronx', 'tidak-ada'], relatedArticles: [],
};
const run = async (statements: string[]) => { for (const s of statements) await env.DB.prepare(s).run(); };
const first = <T>(sql: string) => env.DB.prepare(sql).first<T>();

beforeEach(applySeed);

describe('articleStatements', () => {
  it('only inserts, as drafts, linked to the original, and is idempotent', async () => {
    const statements: string[] = articleStatements([base]);
    expect(statements.join('\n')).not.toMatch(/\b(DELETE|DROP|UPDATE)\b/i);
    await run(statements);
    await run(statements);
    const row = await first<Record<string, unknown>>("SELECT * FROM articles WHERE slug = 'suzuki-otr-price-checklist'");
    expect(row).toMatchObject({ lang: 'en', status: 'draft', author: null, published_on: null, title: "What's in an OTR price?" });
    const orig = await first<{ id: number }>("SELECT id FROM articles WHERE slug = 'cek-harga-otr'");
    expect(row!.translation_of).toBe(orig!.id);
    expect(String(row!.body_html)).toContain('<h2');
    expect((await first<{ n: number }>("SELECT count(*) n FROM articles WHERE slug = 'suzuki-otr-price-checklist'"))!.n).toBe(1);
    // existing model linked, unknown model silently skipped
    expect((await first<{ n: number }>('SELECT count(*) n FROM article_models WHERE article_id = ?'.replace('?', String(row!.id))))!.n).toBe(1);
  });

  it('links a translation even when its file sorts before the original', async () => {
    const original = { ...base, slug: 'zzz-original', lang: 'id', translationOf: undefined, relatedVehicles: [] };
    const translation = { ...base, slug: 'aaa-translation', translationOf: 'zzz-original', relatedVehicles: [] };
    await run(articleStatements([translation, original]));
    const t = await first<{ translation_of: number | null }>("SELECT translation_of FROM articles WHERE slug = 'aaa-translation'");
    const o = await first<{ id: number }>("SELECT id FROM articles WHERE slug = 'zzz-original'");
    expect(t!.translation_of).toBe(o!.id);
  });

  it('creates a missing category once', async () => {
    const statements: string[] = articleStatements([{ ...base, category: 'Kategori Baru' }]);
    await run(statements);
    await run(statements);
    expect((await first<{ n: number }>("SELECT count(*) n FROM article_categories WHERE slug = 'kategori-baru'"))!.n).toBe(1);
  });
});

describe('validateArticleFile', () => {
  it('accepts a valid file and rejects bad ones by name', () => {
    expect(() => validateArticleFile('ok.json', base)).not.toThrow();
    expect(() => validateArticleFile('a.json', { ...base, metaDescription: 'x'.repeat(161) })).toThrow(/a\.json/);
    expect(() => validateArticleFile('b.json', { ...base, seoTitle: 'x'.repeat(61) })).toThrow(/b\.json/);
    expect(() => validateArticleFile('c.json', { ...base, translationOf: undefined })).toThrow(/c\.json/);
    expect(() => validateArticleFile('d.json', { ...base, lang: 'id' })).toThrow(/d\.json/);
    expect(() => validateArticleFile('e.json', { ...base, title: '' })).toThrow(/e\.json/);
  });
});
