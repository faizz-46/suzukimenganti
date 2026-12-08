import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { ConflictError, CONFLICT_MESSAGE, validate } from '../../src/lib/forms';
import { findRedirect, getContentVersion, getPromotion, listActivePromotions } from '../../src/lib/repo/public';
import {
  DATES_REQUIRED, EXPIRES_BEFORE_STARTS, getPromotionEditor, listPromotionsAdmin, promotionSchema, savePromotion,
} from '../../src/lib/repo/admin/promotions';
import { applySeed } from './fixtures/seed';

const run = (sql: string, ...binds: unknown[]) => env.DB.prepare(sql).bind(...binds).run();
const TODAY = '2026-12-01';

beforeEach(async () => {
  await applySeed();
  await run('DELETE FROM redirects');
});

const live = { title: 'Promo Akhir Tahun', slug: 'akhir-tahun', starts: '2026-11-15', expires: '2026-12-31', terms: ['Berlaku di Jakarta.'] };

describe('promotionSchema', () => {
  it('reads terms one per line, models from a multi-select and an optional http(s) source', async () => {
    const r = await validate({
      title: 'Promo', slug: '', terms: 'Satu\r\n\r\n Dua ', modelIds: ['1', '2'], sourceUrl: '', starts: '2026-12-01', expires: '2026-12-31',
    }, promotionSchema);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.data).toMatchObject({ terms: ['Satu', 'Dua'], modelIds: [1, 2], sourceUrl: null });
    const bad = await validate({ title: 'Promo', sourceUrl: 'javascript:alert(1)' }, promotionSchema);
    expect(bad.ok).toBe(false);
  });
});

describe('savePromotion', () => {
  it('creates a draft, links models, and publishes it into the active list', async () => {
    const r = await savePromotion({ ...live, modelIds: [1] }, null);
    expect(await listActivePromotions(TODAY)).toEqual([]);
    const ed = await getPromotionEditor(r.id);
    expect(ed!.modelIds).toEqual([1]);
    await savePromotion({ id: r.id, status: 'published' }, r.updatedAt);
    const active = await listActivePromotions(TODAY);
    expect(active.map((p) => p.slug)).toEqual(['akhir-tahun']);
    expect(active[0].terms).toEqual(['Berlaku di Jakarta.']);
  });

  it('publishing needs both dates, and the end date cannot be before the start', async () => {
    await expect(savePromotion({ title: 'Tanpa tanggal', status: 'published' }, null)).rejects.toMatchObject({ errors: { starts: DATES_REQUIRED } });
    await expect(savePromotion({ ...live, starts: '2026-12-10', expires: '2026-12-01' }, null)).rejects.toMatchObject({ errors: { expires: EXPIRES_BEFORE_STARTS } });
  });

  it('renaming a published promotion keeps the old URL working (301 target); a draft rename does not', async () => {
    const r = await savePromotion({ ...live, status: 'published' }, null);
    await savePromotion({ id: r.id, slug: 'akhir-tahun-2026' }, r.updatedAt);
    expect(await findRedirect('/promo/akhir-tahun/')).toBe('/promo/akhir-tahun-2026/');
    const d = await savePromotion({ title: 'Draf', slug: 'draf-a' }, null);
    await savePromotion({ id: d.id, slug: 'draf-b' }, d.updatedAt);
    expect(await findRedirect('/promo/draf-a/')).toBeNull();
  });

  it('a stale save is rejected and changes nothing', async () => {
    const r = await savePromotion(live, null);
    await savePromotion({ id: r.id, title: 'Admin A' }, r.updatedAt);
    const err = await savePromotion({ id: r.id, title: 'Admin B', slug: 'lain' }, r.updatedAt).catch((e) => e);
    expect(err).toBeInstanceOf(ConflictError);
    expect(err.message).toBe(CONFLICT_MESSAGE);
    const ed = await getPromotionEditor(r.id);
    expect(ed!.promotion).toMatchObject({ title: 'Admin A', slug: 'akhir-tahun' });
  });

  it('rejects a duplicate slug, unknown models and missing artwork', async () => {
    await savePromotion(live, null);
    await expect(savePromotion(live, null)).rejects.toMatchObject({ errors: { slug: 'Slug sudah dipakai.' } });
    await expect(savePromotion({ ...live, slug: 'x', modelIds: [999] }, null)).rejects.toMatchObject({ errors: { modelIds: 'Pilihan tidak valid.' } });
    await expect(savePromotion({ ...live, slug: 'y', artworkMediaId: 999 }, null)).rejects.toMatchObject({ errors: { artworkMediaId: expect.any(String) } });
  });

  it('bumps the content version once per save', async () => {
    const v = await getContentVersion();
    const r = await savePromotion(live, null);
    await savePromotion({ id: r.id, title: 'Lagi' }, r.updatedAt);
    expect(await getContentVersion()).toBe(v + 2);
  });

  it('lists promotions for the admin with a period state', async () => {
    await savePromotion({ ...live, status: 'published' }, null);
    const list = await listPromotionsAdmin(TODAY);
    expect(list.find((p) => p.slug === 'akhir-tahun')).toMatchObject({ status: 'published', state: 'Aktif' });
    expect(list.find((p) => p.slug === 'contoh-kampanye')).toMatchObject({ status: 'draft', state: 'Tanpa tanggal' });
  });

  it('preview shows draft promotions in the active list; public does not', async () => {
    await savePromotion({ ...live, status: 'draft' }, null);
    expect((await listActivePromotions(TODAY)).map((p) => p.slug)).toEqual([]);
    expect((await listActivePromotions(TODAY, { preview: true })).map((p) => p.slug)).toContain('akhir-tahun');
    expect(await getPromotion('akhir-tahun', { preview: false, today: TODAY })).toBeNull();
    expect(await getPromotion('akhir-tahun', { preview: true, today: TODAY })).not.toBeNull();
  });
});
