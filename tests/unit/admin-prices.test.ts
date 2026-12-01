import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { ConflictError, CONFLICT_MESSAGE } from '../../src/lib/forms';
import { getContentVersion } from '../../src/lib/repo/public';
import { saveModel, saveVariants } from '../../src/lib/repo/admin/models';
import {
  AMOUNT_MAX, AMOUNT_POSITIVE, copyPricesToNewPeriod, deletePrice, deleteRegion, EXPIRY_BEFORE_EFFECTIVE, listRegionsAdmin,
  parseIdr, periodLabel, PRICE_CONFLICT, priceHeading, REGION_IN_USE, savePrice, saveRegion, type PriceInput,
} from '../../src/lib/repo/admin/prices';
import { applySeed } from './fixtures/seed';

const run = (sql: string, ...binds: unknown[]) => env.DB.prepare(sql).bind(...binds).run();
const all = <T>(sql: string, ...binds: unknown[]) => env.DB.prepare(sql).bind(...binds).all<T>().then((r) => r.results);
const first = <T>(sql: string, ...binds: unknown[]) => env.DB.prepare(sql).bind(...binds).first<T>();

let modelId: number;
let otherModelId: number;
let v1: number;
let v2: number;
let ov: number;
let regionId: number;

async function modelWithTypes(name: string, slug: string, codes: string[]) {
  const categoryId = (await first<{ id: number }>('SELECT id FROM categories ORDER BY id LIMIT 1'))!.id;
  const m = await saveModel({ name, slug, categoryId, status: 'published' }, null);
  await saveVariants(m.id, codes.map((c, i) => ({ code: c, name: c.toUpperCase(), grade: 'GL', transmission: 'MT' as const, tone: 'single' as const, features: [], sort: i })), m.updatedAt);
  const ids = (await all<{ id: number }>('SELECT id FROM variants WHERE model_id = ? ORDER BY sort', m.id)).map((r) => r.id);
  return { id: m.id, ids };
}

const input = (extra: Partial<PriceInput> = {}): PriceInput => ({
  modelId, variantId: v1, regionId, idr: 285_000_000, effective: '2026-12-01', expires: null, status: 'verified', ...extra,
});

beforeEach(async () => {
  await applySeed();
  await run('DELETE FROM prices');
  await run('DELETE FROM redirects');
  const a = await modelWithTypes('Ertiga', 'ertiga', ['gl-mt', 'gx-at']);
  const b = await modelWithTypes('Swift', 'swift', ['gl']);
  modelId = a.id; [v1, v2] = a.ids; otherModelId = b.id; ov = b.ids[0];
  regionId = (await first<{ id: number }>("SELECT id FROM regions WHERE slug = 'jakarta'"))!.id;
});

describe('parseIdr', () => {
  it('accepts plain digits and thousand separators', () => {
    expect(parseIdr('285000000')).toEqual({ value: 285_000_000 });
    expect(parseIdr('285.000.000')).toEqual({ value: 285_000_000 });
  });
  it('rejects zero, negative, too large and malformed input in Indonesian', () => {
    expect(parseIdr('0')).toEqual({ error: AMOUNT_POSITIVE });
    expect(parseIdr('-5')).toEqual({ error: AMOUNT_POSITIVE });
    expect(parseIdr('10000000001')).toEqual({ error: AMOUNT_MAX });
    expect(parseIdr('10.000.000.000')).toEqual({ value: 10_000_000_000 });
    expect(parseIdr('12,5 juta')).toMatchObject({ error: expect.stringContaining('angka rupiah') });
    expect(parseIdr('')).toEqual({ error: 'Wajib diisi.' });
  });
});

describe('savePrice', () => {
  it('creates a price and bumps the content version once', async () => {
    const before = await getContentVersion();
    const r = await savePrice(input());
    expect(await first('SELECT idr, effective, status FROM prices WHERE id = ?', r.id)).toEqual({ idr: 285_000_000, effective: '2026-12-01', status: 'verified' });
    expect(await getContentVersion()).toBe(before + 1);
  });

  it('rejects a second verified price for the same type, region and effective date', async () => {
    await savePrice(input());
    await expect(savePrice(input({ idr: 290_000_000 }))).rejects.toMatchObject({ message: PRICE_CONFLICT });
    expect(PRICE_CONFLICT).toBe('Sudah ada harga terverifikasi untuk tipe dan wilayah ini dengan tanggal berlaku yang sama.');
    expect((await all('SELECT id FROM prices')).length).toBe(1);
  });

  it('allows a draft beside a verified price, but not verifying it afterwards', async () => {
    await savePrice(input());
    const d = await savePrice(input({ idr: 290_000_000, status: 'draft' }));
    await expect(savePrice(input({ id: d.id, idr: 290_000_000, status: 'verified' }), d.updatedAt)).rejects.toMatchObject({ message: PRICE_CONFLICT });
    expect((await first<{ status: string }>('SELECT status FROM prices WHERE id = ?', d.id))!.status).toBe('draft');
  });

  it('allows other dates, types, regions and models', async () => {
    await savePrice(input());
    await savePrice(input({ effective: '2027-01-01' }));
    await savePrice(input({ variantId: v2 }));
    await run("INSERT INTO regions (slug, name, sort) VALUES ('bandung', 'Bandung', 2)");
    const bandung = (await first<{ id: number }>("SELECT id FROM regions WHERE slug = 'bandung'"))!.id;
    await savePrice(input({ regionId: bandung }));
    await savePrice({ ...input(), modelId: otherModelId, variantId: ov });
    expect((await all('SELECT id FROM prices')).length).toBe(5);
  });

  it('rejects an expiry before the effective date and accepts the same day', async () => {
    await expect(savePrice(input({ expires: '2026-11-30' }))).rejects.toMatchObject({ message: EXPIRY_BEFORE_EFFECTIVE, errors: { expires: EXPIRY_BEFORE_EFFECTIVE } });
    expect(EXPIRY_BEFORE_EFFECTIVE).toBe('Tanggal berakhir harus sama atau setelah tanggal berlaku.');
    await expect(savePrice(input({ expires: '2026-12-01' }))).resolves.toBeTruthy();
  });

  it('rejects bad amounts and a type of another model', async () => {
    await expect(savePrice(input({ idr: 0 }))).rejects.toMatchObject({ errors: { idr: AMOUNT_POSITIVE } });
    await expect(savePrice(input({ idr: 10_000_000_001 }))).rejects.toMatchObject({ errors: { idr: AMOUNT_MAX } });
    await expect(savePrice(input({ variantId: ov }))).rejects.toMatchObject({ errors: { variantId: 'Pilih tipe yang ada di mobil ini.' } });
  });

  it('rejects a stale update and leaves the row unchanged', async () => {
    const r = await savePrice(input());
    await savePrice(input({ id: r.id, idr: 286_000_000 }), r.updatedAt); // another admin
    await expect(savePrice(input({ id: r.id, idr: 1_000_000 }), r.updatedAt)).rejects.toBeInstanceOf(ConflictError);
    await expect(savePrice(input({ id: r.id, idr: 1_000_000 }), r.updatedAt)).rejects.toMatchObject({ message: CONFLICT_MESSAGE });
    expect((await first<{ idr: number }>('SELECT idr FROM prices WHERE id = ?', r.id))!.idr).toBe(286_000_000);
  });

  it('deletes with a fresh timestamp only', async () => {
    const r = await savePrice(input());
    await expect(deletePrice(r.id, 'stale')).rejects.toBeInstanceOf(ConflictError);
    await deletePrice(r.id, r.updatedAt);
    expect((await all('SELECT id FROM prices')).length).toBe(0);
  });
});

describe('copyPricesToNewPeriod', () => {
  it('copies the active verified prices as drafts with the new effective date', async () => {
    await savePrice(input({ effective: '2026-10-01', idr: 280_000_000 }));
    await savePrice(input({ effective: '2026-11-01' })); // newer period supersedes the October row
    await savePrice(input({ variantId: v2, idr: 310_000_000, terms: 'Termasuk PPN' }));
    await savePrice(input({ effective: '2026-11-15', status: 'draft', idr: 1 })); // draft: not active
    await savePrice(input({ effective: '2099-01-01', idr: 2, variantId: v2 })); // future: not active yet
    await savePrice({ ...input(), modelId: otherModelId, variantId: ov, idr: 150_000_000 });
    const before = await getContentVersion();

    expect(await copyPricesToNewPeriod(modelId, '2027-01-01', '2026-12-01')).toBe(2);
    const copies = await all<{ variant_id: number; idr: number; status: string; terms: string | null; expires: string | null }>(
      "SELECT variant_id, idr, status, terms, expires FROM prices WHERE effective = '2027-01-01' ORDER BY variant_id");
    expect(copies).toEqual([
      { variant_id: v1, idr: 285_000_000, status: 'draft', terms: null, expires: null },
      { variant_id: v2, idr: 310_000_000, status: 'draft', terms: 'Termasuk PPN', expires: null },
    ]);
    expect(await getContentVersion()).toBe(before + 1);

    expect(await copyPricesToNewPeriod(modelId, '2027-01-01', '2026-12-01')).toBe(0); // idempotent
    expect(await copyPricesToNewPeriod('all', '2027-01-01', '2026-12-01')).toBe(1); // only the other model is new
    expect((await first<{ status: string }>("SELECT status FROM prices WHERE model_id = ? AND effective = '2027-01-01'", otherModelId))!.status).toBe('draft');
  });

  it('rejects an invalid date', async () => {
    await expect(copyPricesToNewPeriod('all', '2027-13-45')).rejects.toMatchObject({ errors: { effective: 'Format tanggal tidak valid.' } });
  });
});

describe('regions', () => {
  it('blocks deleting a region used by prices and deletes an unused one', async () => {
    await savePrice(input());
    await expect(deleteRegion(regionId)).rejects.toMatchObject({ message: REGION_IN_USE(1) });
    const { id } = await saveRegion({ name: 'Bogor', slug: '', sort: 3 });
    expect((await listRegionsAdmin()).find((r) => r.id === id)).toMatchObject({ slug: 'bogor', priceCount: 0 });
    await deleteRegion(id);
    expect((await listRegionsAdmin()).some((r) => r.id === id)).toBe(false);
  });

  it('rejects a duplicate slug', async () => {
    await expect(saveRegion({ name: 'Jakarta 2', slug: 'jakarta', sort: 0 })).rejects.toMatchObject({ errors: { slug: 'Slug sudah dipakai.' } });
  });
});

describe('heading', () => {
  it('formats region and month', () => {
    expect(periodLabel('2026-12-01')).toBe('Desember 2026');
    expect(priceHeading('Jakarta', '2026-12-01')).toBe('Harga OTR Jakarta Desember 2026');
    expect(priceHeading(null, null)).toBe('Harga OTR');
  });
});
