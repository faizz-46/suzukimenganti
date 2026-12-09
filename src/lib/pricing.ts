export type PriceRecord = {
  id: number; modelId: number; variantId: number; regionId: number;
  idr: number; effective: string; expires: string | null; status: 'draft' | 'verified';
};

const sameKey = (a: PriceRecord, b: PriceRecord) =>
  a.modelId === b.modelId && a.variantId === b.variantId && a.regionId === b.regionId;

export function selectActivePrices(rows: PriceRecord[], today: string): PriceRecord[] {
  const latest = new Map<string, PriceRecord>();
  for (const r of rows) {
    if (r.status !== 'verified' || r.effective > today || (r.expires && r.expires < today)) continue;
    const key = `${r.modelId}:${r.variantId}:${r.regionId}`;
    const cur = latest.get(key);
    if (!cur || r.effective > cur.effective || (r.effective === cur.effective && r.id > cur.id)) latest.set(key, r);
  }
  return [...latest.values()];
}

export function findPriceConflict(rows: PriceRecord[], candidate: PriceRecord): PriceRecord | undefined {
  return rows.find(r => r.status === 'verified' && r.id !== candidate.id && sameKey(r, candidate) && r.effective === candidate.effective);
}

export function startingPrice(rows: PriceRecord[], modelId: number): PriceRecord | undefined {
  let best: PriceRecord | undefined;
  for (const r of rows) if (r.modelId === modelId && (!best || r.idr < best.idr)) best = r;
  return best;
}

/** "Desember 2026" from "2026-12-01" (calendar day in UTC for stable labels). */
export const periodLabel = (effective: string) =>
  new Intl.DateTimeFormat('id-ID', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${effective}T00:00:00Z`));

/** "Harga OTR Jakarta Desember 2026" (falls back to "Harga OTR" without region/period). */
export const priceHeading = (region: string | null, effective: string | null) =>
  ['Harga OTR', region, effective ? periodLabel(effective) : null].filter(Boolean).join(' ');
