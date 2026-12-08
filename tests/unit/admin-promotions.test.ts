import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { ConflictError, CONFLICT_MESSAGE, validate } from '../../src/lib/forms';
import { findRedirect, getContentVersion } from '../../src/lib/repo/public';
import {
  DATE_ORDER_MESSAGE, getPromotionEditor, promotionSchema, savePromotion,
} from '../../src/lib/repo/admin/promotions';
import { applySeed } from './fixtures/seed';

const run = (sql: string, ...binds: unknown[]) => env.DB.prepare(sql).bind(...binds).run();
const first = <T>(sql: string, ...binds: unknown[]) => env.DB.prepare(sql).bind(...binds).first<T>();

beforeEach(async () => {
  await applySeed();
  await run('DELETE FROM redirects');
});

async function newPromo(extra: Record<string, unknown> = {}) {
  return savePromotion({
    title: 'Promo Uji', slug: 'promo-uji', description: 'Deskripsi uji',
    starts: '2026-12-01', expires: '2026-12-31', terms: ['Syarat satu'],
    ...extra,
  }, null);
}

describe('promotionSchema', () => {
  it('rejects expires before starts', async () => {
    const parsed = await validate({
      title: 'X', slug: 'x', starts: '2026-12-10', expires: '2026-12-01', terms: {}, modelIds: [],
    }, promotionSchema);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.errors.expires).toBe(DATE_ORDER_MESSAGE);
  });
});

describe('savePromotion', () => {
  it('a slug change on a published promo creates a redirect', async () => {
    const r = await newPromo({ status: 'published' });
    await savePromotion({ id: r.id, slug: 'promo-uji-baru' }, r.updatedAt);
    expect(await findRedirect('/promo/promo-uji/')).toBe('/promo/promo-uji-baru/');
  });

  it('a slug change on a draft creates no redirect', async () => {
    const r = await newPromo();
    await savePromotion({ id: r.id, slug: 'lain' }, r.updatedAt);
    expect(await findRedirect('/promo/promo-uji/')).toBeNull();
  });

  it('rejects a stale save with the Review Focus 1 message', async () => {
    const r = await newPromo({ status: 'published' });
    await savePromotion({ id: r.id, title: 'Versi admin lain' }, r.updatedAt);
    const err = await savePromotion({ id: r.id, slug: 'basi' }, r.updatedAt).catch((e) => e);
    expect(err).toBeInstanceOf(ConflictError);
    expect(err.message).toBe(CONFLICT_MESSAGE);
  });

  it('every save increments content_version', async () => {
    const before = await getContentVersion();
    const r = await newPromo();
    expect(await getContentVersion()).toBe(before + 1);
    await savePromotion({ id: r.id, title: 'Promo Uji 2' }, r.updatedAt);
    expect(await getContentVersion()).toBe(before + 2);
  });

  it('linking model ids persists and comes back on getPromotionEditor', async () => {
    const model = await first<{ id: number }>('SELECT id FROM models WHERE slug = ?', 'xl7-hybrid');
    expect(model).toBeTruthy();
    const r = await newPromo({ modelIds: [model!.id], status: 'published' });
    const editor = await getPromotionEditor(r.id);
    expect(editor?.modelIds).toEqual([model!.id]);
  });
});
