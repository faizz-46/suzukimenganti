import { describe, expect, it } from 'vitest';
import { findPriceConflict, selectActivePrices, startingPrice, type PriceRecord } from '../../src/lib/pricing';

const row = (o: Partial<PriceRecord>): PriceRecord => ({
  id: 1, modelId: 1, variantId: 1, regionId: 1, idr: 100, effective: '2026-01-01', expires: null, status: 'verified', ...o,
});

describe('selectActivePrices', () => {
  it('excludes expired yesterday, includes expiring today', () => {
    expect(selectActivePrices([row({ expires: '2026-11-29' })], '2026-11-30')).toEqual([]);
    expect(selectActivePrices([row({ expires: '2026-11-30' })], '2026-11-30')).toHaveLength(1);
  });
  it('later effective date wins per key', () => {
    const r = selectActivePrices([row({ id: 1, effective: '2026-01-01' }), row({ id: 2, effective: '2026-06-01', idr: 90 })], '2026-11-30');
    expect(r.map(x => x.id)).toEqual([2]);
  });
  it('excludes future and draft rows', () => {
    expect(selectActivePrices([row({ effective: '2026-12-01' })], '2026-11-30')).toEqual([]);
    expect(selectActivePrices([row({ status: 'draft' })], '2026-11-30')).toEqual([]);
  });
  it('keeps separate keys', () => {
    expect(selectActivePrices([row({ id: 1 }), row({ id: 2, regionId: 2 })], '2026-11-30')).toHaveLength(2);
  });
  it('respects Jakarta midnight boundary', async () => {
    const { jakartaDay } = await import('../../src/lib/domain');
    const r = [row({ expires: '2026-11-29' })];
    expect(selectActivePrices(r, jakartaDay(new Date('2026-11-29T16:59:59Z')))).toHaveLength(1);
    expect(selectActivePrices(r, jakartaDay(new Date('2026-11-29T17:00:00Z')))).toEqual([]);
  });
});

describe('findPriceConflict', () => {
  const existing = row({ id: 1 });
  it('detects identical key + effective', () => {
    expect(findPriceConflict([existing], row({ id: 2 }))).toBe(existing);
  });
  it('ignores different key/effective, itself, and drafts', () => {
    expect(findPriceConflict([existing], row({ id: 2, effective: '2026-02-01' }))).toBeUndefined();
    expect(findPriceConflict([existing], row({ id: 2, regionId: 9 }))).toBeUndefined();
    expect(findPriceConflict([existing], row({ id: 1 }))).toBeUndefined();
    expect(findPriceConflict([row({ id: 3, status: 'draft' })], row({ id: 2 }))).toBeUndefined();
  });
});

describe('startingPrice', () => {
  it('returns lowest idr for the model', () => {
    const rows = [row({ id: 1, idr: 300 }), row({ id: 2, idr: 200 }), row({ id: 3, modelId: 2, idr: 1 })];
    expect(startingPrice(rows, 1)?.id).toBe(2);
    expect(startingPrice(rows, 5)).toBeUndefined();
  });
});
