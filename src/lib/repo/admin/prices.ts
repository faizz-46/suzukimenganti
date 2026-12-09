// Admin repository for OTR prices and regions. Prices carry `updated_at`, so every edit is guarded
// by the submitted value (concurrent edits are rejected with the shared conflict message).
import { env } from 'cloudflare:workers';
import { z } from 'astro/zod';
import { and, asc, eq, ne, sql } from 'drizzle-orm';
import { getDb } from '../../db';
import { models, prices, regions, variants } from '../../../db/schema';
import { assertFresh, ConflictError } from '../../forms';
import { jakartaDay } from '../../domain';
import { findPriceConflict, selectActivePrices, type PriceRecord } from '../../pricing';
import { bumpContentVersion } from '../public';
import {
  httpUrl, intField, nextTimestamp, optDate, optText, reqId, slugField, slugify, text,
  SLUG_MESSAGE, SLUG_RE, SLUG_TAKEN, ValidationError,
} from './common';

export const PRICE_STATUSES = ['draft', 'verified'] as const;
export type PriceStatus = (typeof PRICE_STATUSES)[number];
export const PRICE_STATUS_LABEL: Record<PriceStatus, string> = { draft: 'Draf', verified: 'Terverifikasi' };
export const priceStatusLabel = (s: string) => PRICE_STATUS_LABEL[s as PriceStatus] ?? s;

export const MAX_IDR = 10_000_000_000;
export const PRICE_CONFLICT = 'Sudah ada harga terverifikasi untuk tipe dan wilayah ini dengan tanggal berlaku yang sama.';
export const EXPIRY_BEFORE_EFFECTIVE = 'Tanggal berakhir harus sama atau setelah tanggal berlaku.';
export const AMOUNT_FORMAT = 'Isi harga dengan angka rupiah, misalnya 285.000.000.';
export const AMOUNT_POSITIVE = 'Harga harus lebih dari nol.';
export const AMOUNT_MAX = 'Harga maksimal Rp 10.000.000.000.';
export const DATE_INVALID = 'Format tanggal tidak valid.';
export const REGION_IN_USE = (n: number) => `Wilayah ini masih dipakai oleh ${n} harga OTR. Hapus atau pindahkan harganya terlebih dahulu.`;
const NOT_FOUND = 'Harga tidak ditemukan.';
const VARIANT_MISMATCH = 'Pilih tipe yang ada di mobil ini.';
const REGION_MISSING = 'Pilih wilayah yang tersedia.';

// ---------------------------------------------------------------- parsing helpers

/** "285.000.000" or "285000000" â†’ { value: 285000000 }; anything else â†’ { error } in Indonesian. */
export function parseIdr(raw: unknown): { value: number } | { error: string } {
  const s = (typeof raw === 'number' ? String(raw) : typeof raw === 'string' ? raw : '').trim().replace(/^Rp\.?\s*/i, '');
  if (s === '') return { error: 'Wajib diisi.' };
  if (/^-/.test(s) && /^-[\d.]+$/.test(s)) return { error: AMOUNT_POSITIVE };
  if (!/^\d+$/.test(s) && !/^\d{1,3}(\.\d{3})+$/.test(s)) return { error: AMOUNT_FORMAT };
  const n = Number(s.replace(/\./g, ''));
  if (!Number.isSafeInteger(n) || n > MAX_IDR) return { error: AMOUNT_MAX };
  if (n <= 0) return { error: AMOUNT_POSITIVE };
  return { value: n };
}

const idrField = z.preprocess((v) => (v == null ? '' : v), z.any()).transform((v, ctx) => {
  const r = parseIdr(v);
  if ('error' in r) { ctx.addIssue({ code: 'custom', message: r.error }); return z.NEVER; }
  return r.value;
});

const isRealDate = (v: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
};
const reqDate = z.preprocess((v) => (typeof v === 'string' ? v.trim() : ''), z.string().min(1).refine(isRealDate, DATE_INVALID));

export const priceSchema = z.object({
  variantId: reqId,
  regionId: reqId,
  idr: idrField,
  effective: reqDate,
  expires: optDate,
  status: z.enum(PRICE_STATUSES, { error: 'Pilih status harga.' }),
  sourceUrl: httpUrl,
  sourceLabel: optText(120),
  terms: optText(500),
}).superRefine((d, ctx) => {
  if (d.expires && d.expires < d.effective) ctx.addIssue({ code: 'custom', path: ['expires'], message: EXPIRY_BEFORE_EFFECTIVE });
});

export const copySchema = z.object({ effective: reqDate });

export const regionSchema = z.object({ name: text(80), slug: slugField, sort: intField(0) });

/** "Desember 2026" from "2026-12-01". */
export const periodLabel = (effective: string) =>
  new Intl.DateTimeFormat('id-ID', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${effective}T00:00:00Z`));

/** Heading: "Harga OTR Jakarta Desember 2026" (falls back to "Harga OTR" without prices). */
export const priceHeading = (region: string | null, effective: string | null) =>
  ['Harga OTR', region, effective ? periodLabel(effective) : null].filter(Boolean).join(' ');

// ---------------------------------------------------------------- types

export type PriceInput = {
  id?: number; modelId: number; variantId: number; regionId: number; idr: number; effective: string;
  expires?: string | null; status: PriceStatus; sourceUrl?: string | null; sourceLabel?: string | null; terms?: string | null;
};
export type PriceRowAdmin = typeof prices.$inferSelect;
export type RegionRow = typeof regions.$inferSelect;
export type RegionAdmin = RegionRow & { priceCount: number };

export type PriceModelItem = {
  id: number; name: string; slug: string; status: string; variantCount: number;
  verifiedCount: number; draftCount: number; latestEffective: string | null;
};

export type PriceGrid = {
  model: { id: number; name: string; slug: string; status: string };
  variants: { id: number; code: string; name: string; transmission: string }[];
  regions: RegionRow[];
  prices: PriceRowAdmin[];
};

const toRecord = (r: PriceRowAdmin): PriceRecord => ({
  id: r.id, modelId: r.modelId, variantId: r.variantId, regionId: r.regionId, idr: r.idr,
  effective: r.effective, expires: r.expires, status: r.status === 'verified' ? 'verified' : 'draft',
});

// ---------------------------------------------------------------- reads

export async function listPriceModels(): Promise<PriceModelItem[]> {
  const rows = await getDb().select({
    id: models.id, name: models.name, slug: models.slug, status: models.status,
    variantCount: sql<number>`(SELECT COUNT(*) FROM variants WHERE variants.model_id = ${models.id})`,
    verifiedCount: sql<number>`(SELECT COUNT(*) FROM prices WHERE prices.model_id = ${models.id} AND prices.status = 'verified')`,
    draftCount: sql<number>`(SELECT COUNT(*) FROM prices WHERE prices.model_id = ${models.id} AND prices.status <> 'verified')`,
    latestEffective: sql<string | null>`(SELECT MAX(effective) FROM prices WHERE prices.model_id = ${models.id})`,
  }).from(models).orderBy(asc(models.sort), asc(models.name));
  return rows.map((r) => ({ ...r, variantCount: Number(r.variantCount), verifiedCount: Number(r.verifiedCount), draftCount: Number(r.draftCount) }));
}

export async function getPriceGrid(modelId: number): Promise<PriceGrid | null> {
  const db = getDb();
  const model = await db.select({ id: models.id, name: models.name, slug: models.slug, status: models.status })
    .from(models).where(eq(models.id, modelId)).get();
  if (!model) return null;
  const [vs, rs, ps] = await Promise.all([
    db.select({ id: variants.id, code: variants.code, name: variants.name, transmission: variants.transmission })
      .from(variants).where(eq(variants.modelId, modelId)).orderBy(asc(variants.sort), asc(variants.id)),
    db.select().from(regions).orderBy(asc(regions.sort), asc(regions.name)),
    db.select().from(prices).where(eq(prices.modelId, modelId)),
  ]);
  return { model, variants: vs, regions: rs, prices: ps };
}

export async function getPrice(id: number): Promise<PriceRowAdmin | null> {
  return (await getDb().select().from(prices).where(eq(prices.id, id)).get()) ?? null;
}

/** Region and effective date of the newest price row (used for the page heading). */
export async function latestPricePeriod(modelId?: number): Promise<{ region: string; effective: string } | null> {
  const where = modelId ? eq(prices.modelId, modelId) : undefined;
  const row = await getDb().select({ region: regions.name, effective: prices.effective }).from(prices)
    .innerJoin(regions, eq(regions.id, prices.regionId)).where(where)
    .orderBy(sql`${prices.effective} DESC`, sql`${prices.id} DESC`).limit(1).get();
  return row ?? null;
}

// ---------------------------------------------------------------- price writes

function validatePrice(input: PriceInput): void {
  const errors: Record<string, string> = {};
  const idr = parseIdr(input.idr);
  if ('error' in idr) errors.idr = idr.error;
  if (!isRealDate(input.effective)) errors.effective = DATE_INVALID;
  if (input.expires && !isRealDate(input.expires)) errors.expires = DATE_INVALID;
  else if (input.expires && !errors.effective && input.expires < input.effective) errors.expires = EXPIRY_BEFORE_EFFECTIVE;
  if (!PRICE_STATUSES.includes(input.status)) errors.status = 'Pilih status harga.';
  if (Object.keys(errors).length) throw new ValidationError(errors);
}

/** Creates (no `id`) or updates a price. Updates need the `updated_at` the form was loaded with. */
export async function savePrice(input: PriceInput, updatedAt?: string | null): Promise<{ id: number; updatedAt: string }> {
  const db = getDb();
  const current = input.id ? await getPrice(input.id) : null;
  if (input.id && !current) throw new ValidationError({ _form: NOT_FOUND });
  // A price id posted on another model's editor must not update that row.
  if (current && current.modelId !== input.modelId) throw new ValidationError({ _form: NOT_FOUND });
  if (current) assertFresh(current.updatedAt, updatedAt ?? '');
  const modelId = input.modelId;
  validatePrice(input);

  const variant = await db.select({ id: variants.id }).from(variants)
    .where(and(eq(variants.id, input.variantId), eq(variants.modelId, modelId))).get();
  if (!variant) throw new ValidationError({ variantId: VARIANT_MISMATCH });
  if (!(await db.select({ id: regions.id }).from(regions).where(eq(regions.id, input.regionId)).get())) {
    throw new ValidationError({ regionId: REGION_MISSING });
  }

  const record: PriceRecord = {
    id: current?.id ?? 0, modelId, variantId: input.variantId, regionId: input.regionId,
    idr: input.idr, effective: input.effective, expires: input.expires ?? null, status: input.status,
  };
  // Only a verified save competes with other verified rows (a draft never blocks anything).
  if (input.status === 'verified') {
    const same = await db.select().from(prices).where(and(
      eq(prices.modelId, modelId), eq(prices.variantId, input.variantId), eq(prices.regionId, input.regionId),
    ));
    if (findPriceConflict(same.map(toRecord), record)) throw new ValidationError({ _form: PRICE_CONFLICT });
  }

  const next = nextTimestamp(current?.updatedAt);
  const values = {
    variantId: input.variantId, regionId: input.regionId, idr: input.idr, effective: input.effective,
    expires: input.expires || null, status: input.status, sourceUrl: input.sourceUrl || null,
    sourceLabel: input.sourceLabel || null, terms: input.terms || null, updatedAt: next,
  };
  // The conflicting-row check is repeated inside the statement so a concurrent verified save cannot slip between.
  const clash = input.status === 'verified'
    ? sql`NOT EXISTS (SELECT 1 FROM prices p WHERE p.model_id = ${modelId} AND p.variant_id = ${input.variantId}
        AND p.region_id = ${input.regionId} AND p.effective = ${input.effective} AND p.status = 'verified' AND p.id <> ${current?.id ?? 0})`
    : sql`1`;
  let id: number;
  if (current) {
    const r = await db.update(prices).set(values)
      .where(and(eq(prices.id, current.id), eq(prices.updatedAt, current.updatedAt), clash)).run();
    if (!r.meta.changes) {
      const now = await getPrice(current.id);
      if (!now || now.updatedAt !== current.updatedAt) throw new ConflictError();
      throw new ValidationError({ _form: PRICE_CONFLICT });
    }
    id = current.id;
  } else {
    const r = await env.DB.prepare(
      `INSERT INTO prices (model_id, variant_id, region_id, idr, effective, expires, status, source_url, source_label, terms, updated_at)
       SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM prices p WHERE ? = 'verified' AND p.model_id = ?
         AND p.variant_id = ? AND p.region_id = ? AND p.effective = ? AND p.status = 'verified')`,
    ).bind(modelId, values.variantId, values.regionId, values.idr, values.effective, values.expires, values.status,
      values.sourceUrl, values.sourceLabel, values.terms, next,
      values.status, modelId, values.variantId, values.regionId, values.effective).run();
    if (!r.meta.changes) throw new ValidationError({ _form: PRICE_CONFLICT });
    id = Number(r.meta.last_row_id);
  }
  await bumpContentVersion();
  return { id, updatedAt: next };
}

export async function deletePrice(id: number, updatedAt?: string | null, modelId?: number): Promise<void> {
  const current = await getPrice(id);
  if (!current) throw new ValidationError({ _form: NOT_FOUND });
  if (modelId != null && current.modelId !== modelId) throw new ValidationError({ _form: NOT_FOUND });
  assertFresh(current.updatedAt, updatedAt ?? '');
  const r = await getDb().delete(prices).where(and(eq(prices.id, id), eq(prices.updatedAt, current.updatedAt))).run();
  if (!r.meta.changes) throw new ConflictError();
  await bumpContentVersion();
}

/**
 * Duplicates the currently active verified prices (today in WIB) as **draft** rows with the new
 * effective date. A key that already has a row with that effective date is skipped, so repeating the
 * copy never doubles rows. Returns the number of rows created.
 */
export async function copyPricesToNewPeriod(modelId: number | 'all', effective: string, today = jakartaDay()): Promise<number> {
  if (!isRealDate(effective)) throw new ValidationError({ effective: DATE_INVALID });
  const db = getDb();
  const rows = await db.select().from(prices).where(modelId === 'all' ? undefined : eq(prices.modelId, modelId));
  const active = selectActivePrices(rows.map(toRecord), today);
  const taken = new Set(rows.filter((r) => r.effective === effective).map((r) => `${r.modelId}:${r.variantId}:${r.regionId}`));
  const byId = new Map(rows.map((r) => [r.id, r]));
  const stamp = nextTimestamp();
  const statements = active.flatMap((a) => {
    const src = byId.get(a.id)!;
    if (taken.has(`${src.modelId}:${src.variantId}:${src.regionId}`)) return [];
    return [env.DB.prepare(
      `INSERT INTO prices (model_id, variant_id, region_id, idr, effective, expires, status, source_url, source_label, terms, updated_at)
       VALUES (?, ?, ?, ?, ?, NULL, 'draft', ?, ?, ?, ?)`,
    ).bind(src.modelId, src.variantId, src.regionId, src.idr, effective, src.sourceUrl, src.sourceLabel, src.terms, stamp)];
  });
  if (!statements.length) return 0;
  await env.DB.batch(statements);
  await bumpContentVersion();
  return statements.length;
}

// ---------------------------------------------------------------- regions

export async function listRegionsAdmin(): Promise<RegionAdmin[]> {
  const rows = await getDb().select({
    region: regions,
    priceCount: sql<number>`(SELECT COUNT(*) FROM prices WHERE prices.region_id = ${regions.id})`,
  }).from(regions).orderBy(asc(regions.sort), asc(regions.name));
  return rows.map((r) => ({ ...r.region, priceCount: Number(r.priceCount) }));
}

export async function saveRegion(input: { id?: number; name: string; slug: string; sort: number }): Promise<{ id: number }> {
  const db = getDb();
  if (input.id && !(await db.select({ id: regions.id }).from(regions).where(eq(regions.id, input.id)).get())) {
    throw new ValidationError({ _form: 'Wilayah tidak ditemukan.' });
  }
  const slug = input.slug || slugify(input.name);
  if (!slug) throw new ValidationError({ slug: 'Wajib diisi.' });
  if (!SLUG_RE.test(slug)) throw new ValidationError({ slug: SLUG_MESSAGE });
  const taken = await db.select({ id: regions.id }).from(regions)
    .where(input.id ? and(eq(regions.slug, slug), ne(regions.id, input.id)) : eq(regions.slug, slug)).get();
  if (taken) throw new ValidationError({ slug: SLUG_TAKEN });
  let id: number;
  if (input.id) {
    await db.update(regions).set({ name: input.name, slug, sort: input.sort }).where(eq(regions.id, input.id)).run();
    id = input.id;
  } else {
    id = (await db.insert(regions).values({ name: input.name, slug, sort: input.sort }).returning({ id: regions.id }))[0].id;
  }
  await bumpContentVersion();
  return { id };
}

/** Deletes an unused region; blocked while any price (draft or verified) uses it. */
export async function deleteRegion(id: number): Promise<void> {
  const db = getDb();
  if (!(await db.select({ id: regions.id }).from(regions).where(eq(regions.id, id)).get())) {
    throw new ValidationError({ _form: 'Wilayah tidak ditemukan.' });
  }
  // Atomic: refuse if any price row references the region between the check and the delete.
  const r = await env.DB.prepare(
    `DELETE FROM regions WHERE id = ? AND NOT EXISTS (SELECT 1 FROM prices WHERE region_id = ?)`,
  ).bind(id, id).run();
  if (!r.meta.changes) {
    const used = Number((await db.select({ n: sql<number>`COUNT(*)` }).from(prices).where(eq(prices.regionId, id)).get())?.n ?? 0);
    if (used > 0) throw new ValidationError({ _form: REGION_IN_USE(used) });
    throw new ValidationError({ _form: 'Wilayah tidak ditemukan.' });
  }
  await bumpContentVersion();
}
