import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { ConflictError, CONFLICT_MESSAGE } from '../../src/lib/forms';
import { findRedirect, getArticle, getContentVersion, listArticles } from '../../src/lib/repo/public';
import {
  articleSchema, articleStateLabel, deleteArticleCategory, getArticleEditor, listArticlesAdmin, saveArticle, saveArticleCategory,
} from '../../src/lib/repo/admin/articles';
import { validate } from '../../src/lib/forms';
import { mediaUses } from '../../src/lib/repo/admin/media';
import { applySeed } from './fixtures/seed';

const run = (sql: string, ...binds: unknown[]) => env.DB.prepare(sql).bind(...binds).run();
const first = <T>(sql: string, ...binds: unknown[]) => env.DB.prepare(sql).bind(...binds).first<T>();

const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const TODAY = '2026-12-01';
const TOMORROW = addDays(TODAY, 1);

const body = {
  type: 'doc',
  content: [
    { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Langkah pertama' }] },
    { type: 'paragraph', content: [{ type: 'text', text: '<b>Halo</b>' }] },
  ],
};

beforeEach(async () => {
  await applySeed();
  await run('DELETE FROM redirects');
});

async function newArticle(extra: Record<string, unknown> = {}) {
  return saveArticle({ title: 'Panduan Servis', slug: 'panduan-servis', body, ...extra }, null);
}

describe('saveArticle', () => {
  it('creates an article and renders body_html on the server from body_json', async () => {
    const r = await newArticle();
    const row = await first<{ slug: string; status: string; body_html: string; body_json: string; updated_at: string }>(
      'SELECT slug, status, body_html, body_json, updated_at FROM articles WHERE id = ?', r.id);
    expect(row).toMatchObject({ slug: 'panduan-servis', status: 'draft', updated_at: r.updatedAt });
    expect(row!.body_html).toBe('<h2 id="bagian-langkah-pertama">Langkah pertama</h2><p>&lt;b&gt;Halo&lt;/b&gt;</p>');
    expect(JSON.parse(row!.body_json)).toEqual(body);
  });

  it('keeps the stored body when no body is submitted (editor did not load)', async () => {
    const r = await newArticle();
    const saved = await saveArticle({ id: r.id, title: 'Panduan Servis Berkala' }, r.updatedAt);
    const row = await first<{ title: string; body_html: string }>('SELECT title, body_html FROM articles WHERE id = ?', r.id);
    expect(row!.title).toBe('Panduan Servis Berkala');
    expect(row!.body_html).toContain('Langkah pertama');
    expect(saved.updatedAt > r.updatedAt).toBe(true);
  });

  it('a published article dated tomorrow is excluded from listArticles today and included tomorrow', async () => {
    await newArticle({ status: 'published', publishedOn: TOMORROW });
    const slugs = async (today: string) => (await listArticles({ today, preview: false })).map((a) => a.slug);
    expect(await slugs(TODAY)).not.toContain('panduan-servis');
    expect(await getArticle('panduan-servis', { today: TODAY, preview: false })).toBeNull();
    expect(await slugs(TOMORROW)).toContain('panduan-servis');
    const page = await getArticle('panduan-servis', { today: TOMORROW, preview: false });
    expect(page?.toc).toEqual([{ id: 'bagian-langkah-pertama', text: 'Langkah pertama', level: 2 }]);
  });

  it('labels a future published article "Terjadwal" in the admin list', async () => {
    await newArticle({ status: 'published', publishedOn: TOMORROW });
    expect(articleStateLabel('published', TOMORROW, TODAY)).toBe('Terjadwal');
    expect(articleStateLabel('published', TODAY, TODAY)).toBe('Terbit');
    expect(articleStateLabel('review', TOMORROW, TODAY)).toBe('Tinjauan');
    const item = (await listArticlesAdmin(TODAY)).find((a) => a.slug === 'panduan-servis');
    expect(item?.state).toBe('Terjadwal');
  });

  it('publishing without a date uses today (WIB)', async () => {
    const r = await newArticle({ status: 'published' });
    const row = await first<{ published_on: string }>('SELECT published_on FROM articles WHERE id = ?', r.id);
    expect(row!.published_on).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('a slug change on a published article creates a redirect', async () => {
    const r = await newArticle({ status: 'published', publishedOn: TODAY });
    await saveArticle({ id: r.id, slug: 'panduan-servis-berkala' }, r.updatedAt);
    expect(await findRedirect('/artikel/panduan-servis/')).toBe('/artikel/panduan-servis-berkala/');
  });

  it('a slug change on a draft creates no redirect', async () => {
    const r = await newArticle();
    await saveArticle({ id: r.id, slug: 'lain' }, r.updatedAt);
    expect(await findRedirect('/artikel/panduan-servis/')).toBeNull();
  });

  it('rejects a stale save with the Review Focus 1 message and changes nothing', async () => {
    const r = await newArticle({ status: 'published', publishedOn: TODAY });
    await saveArticle({ id: r.id, title: 'Versi admin lain' }, r.updatedAt);
    const err = await saveArticle({ id: r.id, slug: 'basi', title: 'Basi' }, r.updatedAt).catch((e) => e);
    expect(err).toBeInstanceOf(ConflictError);
    expect(err.message).toBe(CONFLICT_MESSAGE);
    const row = await first<{ slug: string; title: string }>('SELECT slug, title FROM articles WHERE id = ?', r.id);
    expect(row).toEqual({ slug: 'panduan-servis', title: 'Versi admin lain' });
    expect(await findRedirect('/artikel/panduan-servis/')).toBeNull();
  });

  it('rejects a duplicate slug and unknown related ids', async () => {
    await newArticle();
    await expect(newArticle()).rejects.toMatchObject({ errors: { slug: 'Slug sudah dipakai.' } });
    await expect(saveArticle({ title: 'X', modelIds: [9999] }, null)).rejects.toMatchObject({ errors: { modelIds: 'Pilihan tidak valid.' } });
  });

  it('replaces related models, related articles and sources', async () => {
    const r = await newArticle({ modelIds: [1, 2], relatedIds: [1], sources: [{ url: 'https://example.com/a', label: 'Contoh' }] });
    const ed = await getArticleEditor(r.id);
    expect(ed?.modelIds.sort()).toEqual([1, 2]);
    expect(ed?.relatedIds).toEqual([1]);
    expect(ed?.article.sources).toEqual([{ url: 'https://example.com/a', label: 'Contoh' }]);
    const s = await saveArticle({ id: r.id, modelIds: [3], relatedIds: [] }, r.updatedAt);
    const ed2 = await getArticleEditor(r.id);
    expect(ed2?.modelIds).toEqual([3]);
    expect(ed2?.relatedIds).toEqual([]);
    expect(ed2?.article.updatedAt).toBe(s.updatedAt);
  });

  it('every save bumps content_version exactly once', async () => {
    const v0 = await getContentVersion();
    const r = await newArticle();
    expect(await getContentVersion()).toBe(v0 + 1);
    await saveArticle({ id: r.id, title: 'Lagi' }, r.updatedAt);
    expect(await getContentVersion()).toBe(v0 + 2);
  });
});

describe('inline images', () => {
  const withImage = (src: string) => ({ type: 'doc', content: [{ type: 'image', attrs: { src, alt: 'Foto' } }] });

  it('count as media usage and must exist', async () => {
    const before = await mediaUses(2);
    await newArticle({ body: withImage('/media/img/2/960.webp') });
    expect(await mediaUses(2)).toBe(before + 1);
    await expect(saveArticle({ title: 'B', body: withImage('/media/img/9999/960.webp') }, null))
      .rejects.toMatchObject({ errors: { body_json: 'Foto di isi artikel tidak ditemukan. Pilih foto dari Media.' } });
  });

  it('an image inside nested tables is checked on save and hidden publicly unless approved', async () => {
    const nested = (src: string) => {
      let inner: Record<string, unknown> = { type: 'paragraph', content: [{ type: 'image', attrs: { src, alt: 'x' } }] };
      for (let i = 0; i < 13; i++) inner = { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [inner] }] }] };
      return { type: 'doc', content: [inner] };
    };
    await expect(saveArticle({ title: 'C', body: nested('/media/img/9999/960.webp') }, null))
      .rejects.toMatchObject({ errors: { body_json: 'Foto di isi artikel tidak ditemukan. Pilih foto dari Media.' } });
    await run("UPDATE media SET rights = 'reference' WHERE id = 2");
    await newArticle({ status: 'published', publishedOn: TODAY, body: nested('/media/img/2/960.webp') });
    expect((await getArticle('panduan-servis', { today: TODAY, preview: false }))!.bodyHtml).not.toContain('<img');
    expect((await getArticle('panduan-servis', { today: TODAY, preview: true }))!.bodyHtml).toContain('/media/img/2/960.webp');
  });

  it('the public page shows only approved inline images (preview shows reference ones)', async () => {
    await run("UPDATE media SET rights = 'reference' WHERE id = 2");
    await newArticle({ status: 'published', publishedOn: TODAY, body: withImage('/media/img/2/960.webp') });
    expect((await getArticle('panduan-servis', { today: TODAY, preview: false }))!.bodyHtml).not.toContain('<img');
    expect((await getArticle('panduan-servis', { today: TODAY, preview: true }))!.bodyHtml).toContain('/media/img/2/960.webp');
    await run("UPDATE media SET rights = 'approved' WHERE id = 2");
    expect((await getArticle('panduan-servis', { today: TODAY, preview: false }))!.bodyHtml).toContain('/media/img/2/960.webp');
  });
});

describe('articleSchema', () => {
  it('rejects body_json that is not a doc, keeps an empty one as "unchanged"', async () => {
    const bad = await validate({ title: 'A', body_json: '{"type":"paragraph"}' }, articleSchema);
    expect(bad).toEqual({ ok: false, errors: { body_json: 'Isi artikel tidak valid. Muat ulang halaman lalu coba lagi.' } });
    const keep = await validate({ title: 'A', body_json: '' }, articleSchema);
    expect(keep.ok && keep.data.body).toBeUndefined();
    const ok = await validate({ title: 'A', body_json: JSON.stringify(body), modelIds: ['1', '2'], sources: { 0: { url: 'ftp://x', label: '' } } }, articleSchema);
    expect(ok).toEqual({ ok: false, errors: { 'sources.0.url': 'Gunakan alamat yang diawali http:// atau https://.' } });
  });
});

describe('article categories', () => {
  it('saves with a guarded updated_at, redirects a renamed slug, blocks deleting a used category', async () => {
    const c = await saveArticleCategory({ name: 'Servis Mobil', slug: '', sort: 5 }, null);
    const row = await first<{ slug: string }>('SELECT slug FROM article_categories WHERE id = ?', c.id);
    expect(row!.slug).toBe('servis-mobil');
    const c2 = await saveArticleCategory({ id: c.id, name: 'Servis', slug: 'servis', sort: 5 }, c.updatedAt);
    expect(await findRedirect('/artikel/kategori/servis-mobil/')).toBe('/artikel/kategori/servis/');
    await expect(saveArticleCategory({ id: c.id, name: 'Basi', slug: 'servis', sort: 5 }, c.updatedAt)).rejects.toBeInstanceOf(ConflictError);
    await newArticle({ categoryId: c.id });
    await expect(deleteArticleCategory(c.id, c2.updatedAt)).rejects.toMatchObject({ errors: { _form: 'Kategori ini masih dipakai oleh 1 artikel. Pindahkan artikelnya terlebih dahulu.' } });
  });
});

describe('article language and translations', () => {
  const rejects = async (input: Record<string, unknown>, field: string, updatedAt: string | null = null) => {
    await expect(saveArticle({ title: 'T', slug: `t-${Math.random().toString(36).slice(2, 8)}`, body, ...input }, updatedAt))
      .rejects.toMatchObject({ errors: { [field]: expect.any(String) } });
  };

  it('saves an English translation linked to an Indonesian original', async () => {
    const orig = await newArticle();
    const tr = await newArticle({ slug: 'service-guide', lang: 'en', translationOf: orig.id });
    expect(await first('SELECT lang, translation_of FROM articles WHERE id = ?', tr.id)).toEqual({ lang: 'en', translation_of: orig.id });
    expect((await getArticleEditor(tr.id))!.article).toMatchObject({ lang: 'en', translationOf: orig.id });
    expect((await listArticlesAdmin()).find((a) => a.id === tr.id)).toMatchObject({ lang: 'en' });
  });

  it('rejects invalid translation links', async () => {
    const orig = await newArticle();
    const en = await newArticle({ slug: 'guide-en', lang: 'en', translationOf: orig.id });
    await rejects({ lang: 'fr' }, 'lang');
    await rejects({ lang: 'id', translationOf: orig.id }, 'translationOf'); // an original cannot be a translation
    await rejects({ lang: 'en', translationOf: 99999 }, 'translationOf'); // missing target
    await rejects({ lang: 'jv', translationOf: en.id }, 'translationOf'); // target is not Indonesian
    await rejects({ lang: 'en', translationOf: orig.id }, 'translationOf'); // second English translation
    await rejects({ id: orig.id, lang: 'en', translationOf: orig.id }, 'translationOf', orig.updatedAt); // itself
  });

  it('lets a translation be re-saved with its own link', async () => {
    const orig = await newArticle();
    const en = await newArticle({ slug: 'guide-en', lang: 'en', translationOf: orig.id });
    await expect(saveArticle({ id: en.id, title: 'Guide', lang: 'en', translationOf: orig.id }, en.updatedAt)).resolves.toBeTruthy();
  });

  it('parses lang and translationOf from the form', async () => {
    const parsed = await validate({ title: 'T', slug: '', lang: 'jv', translationOf: '4', status: 'draft' }, articleSchema);
    expect(parsed.ok && parsed.data).toMatchObject({ lang: 'jv', translationOf: 4 });
  });
});

describe('changing an article language', () => {
  it('refuses to move an original that already has translations', async () => {
    const orig = await newArticle();
    await newArticle({ slug: 'guide-en', lang: 'en', translationOf: orig.id });
    await expect(saveArticle({ id: orig.id, lang: 'en' }, orig.updatedAt)).rejects.toMatchObject({ errors: { lang: expect.any(String) } });
  });

  it('redirects the old URL when a published article changes language', async () => {
    const r = await newArticle({ status: 'published', publishedOn: '2026-11-01' });
    await saveArticle({ id: r.id, lang: 'en' }, r.updatedAt);
    expect(await findRedirect('/artikel/panduan-servis/')).toBe('/en/artikel/panduan-servis/');
  });
});
