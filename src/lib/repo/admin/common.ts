// Shared pieces of the admin repositories: validation errors, slugs, form field schemas, timestamps.
import { z } from 'astro/zod';

/** Field errors raised by a repository (e.g. a slug already in use). Keys match the form field names. */
export class ValidationError extends Error {
  constructor(public errors: Record<string, string>) {
    super(Object.values(errors)[0] ?? 'Isian tidak valid.');
    this.name = 'ValidationError';
  }
}

export const STATUSES = ['draft', 'review', 'published'] as const;
export type Status = (typeof STATUSES)[number];
export const STATUS_LABEL: Record<Status, string> = { draft: 'Draf', review: 'Tinjauan', published: 'Terbit' };
export const statusLabel = (s: string) => STATUS_LABEL[s as Status] ?? s;

export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const SLUG_MESSAGE = 'Gunakan huruf kecil, angka dan tanda hubung.';
export const SLUG_TAKEN = 'Slug sudah dipakai.';
export const URL_MESSAGE = 'Gunakan alamat yang diawali http:// atau https://.';

/** True when a D1/SQLite write failed because of a unique index (map to a field error, not a 500). */
export function isUniqueConstraint(e: unknown): boolean {
  const msg = e instanceof Error ? e.message : String(e);
  return /UNIQUE|constraint failed/i.test(msg);
}

/** "All New Ertiga GX!" → "all-new-ertiga-gx". */
export function slugify(value: string): string {
  return value.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80).replace(/-+$/, '');
}

/** A new `updated_at` that always differs from the previous one (same format as the SQL default). */
export function nextTimestamp(previous?: string | null): string {
  const prev = previous ? Date.parse(previous) : NaN;
  return new Date(Number.isNaN(prev) ? Date.now() : Math.max(Date.now(), prev + 1)).toISOString();
}

const str = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : String(v));

// ---------------------------------------------------------------- zod field helpers (form values are strings)

/** Required text, trimmed. */
export const text = (max: number) => z.preprocess(str, z.string().trim().min(1).max(max));
/** Optional text: empty → null. */
export const optText = (max: number) => z.preprocess(str, z.string().trim().max(max)).transform((v) => v || null);
/** Optional slug; empty is allowed (the repository suggests one from the name). */
export const slugField = z.preprocess(str, z.string().trim().toLowerCase().max(80)
  .refine((v) => v === '' || SLUG_RE.test(v), SLUG_MESSAGE));
/** Optional http(s) URL: empty → null. */
export const httpUrl = z.preprocess(str, z.string().trim().max(500)
  .refine((v) => v === '' || isHttpUrl(v), URL_MESSAGE)).transform((v) => v || null);
/** Optional YYYY-MM-DD date: empty → null. */
export const optDate = z.preprocess(str, z.string().trim()
  .refine((v) => v === '' || /^\d{4}-\d{2}-\d{2}$/.test(v), 'Format tanggal tidak valid.')).transform((v) => v || null);
/** Integer with a default for empty input. */
export const intField = (fallback = 0) => z.preprocess(
  (v) => (v === '' || v == null ? fallback : Number(v)),
  z.number().int('Harus berupa angka bulat.'),
);
/** Optional positive id (select): empty → null. */
export const optId = z.preprocess((v) => (v === '' || v == null ? null : Number(v)), z.number().int().positive().nullable());
/** Required positive id. */
export const reqId = z.preprocess((v) => (v === '' || v == null ? undefined : Number(v)), z.number().int().positive());
/** Checkbox: present → true. */
export const checkbox = z.preprocess((v) => v === 'on' || v === '1' || v === 'true' || v === true, z.boolean());
/** Optional status from a submit button: empty → undefined (keep the current status). */
export const statusField = z.preprocess((v) => (v === '' || v == null ? undefined : v), z.enum(STATUSES).optional());
/** Values of repeated checkboxes (a single value arrives as a string). */
export const stringList = z.preprocess(
  (v) => (v === undefined || v === null || v === '' ? [] : Array.isArray(v) ? v : [v]),
  z.array(z.string().trim().max(80)),
);
const HEX_MESSAGE = 'Gunakan kode warna seperti #1A2B3C.';
export const hexColour = z.preprocess(str, z.string().trim().min(1).regex(/^#[0-9a-fA-F]{6}$/, HEX_MESSAGE)).transform((v) => v.toUpperCase());
export const optHexColour = z.preprocess(str, z.string().trim()
  .refine((v) => v === '' || /^#[0-9a-fA-F]{6}$/.test(v), HEX_MESSAGE)).transform((v) => (v ? v.toUpperCase() : null));

export function isHttpUrl(v: string): boolean {
  try {
    const u = new URL(v);
    return (u.protocol === 'http:' || u.protocol === 'https:') && /^https?:\/\//i.test(v);
  } catch {
    return false;
  }
}

/**
 * Repeatable table rows posted as `<name>.<index>.<field>`. Blank rows (no `id` and every content
 * field empty) and rows ticked "Hapus" without an id are dropped before validation; the index keys
 * are kept so error paths (`rows.3.name`) still match the inputs. Output: rows in index order.
 */
export function rowsField<T extends z.ZodType>(row: T, contentKeys: string[]) {
  return z.preprocess((v) => {
    const out: Record<string, unknown> = {};
    if (!v || typeof v !== 'object' || Array.isArray(v)) return out;
    for (const [k, r] of Object.entries(v as Record<string, unknown>)) {
      if (!/^\d{1,4}$/.test(k) || !r || typeof r !== 'object' || Array.isArray(r)) continue;
      const rec = r as Record<string, unknown>;
      const hasId = str(rec.id).trim() !== '';
      if (!hasId && rec.hapus) continue;
      if (!hasId && contentKeys.every((c) => str(rec[c]).trim() === '')) continue;
      out[k] = rec;
    }
    return out;
  }, z.record(z.string(), row)).transform((rec) =>
    Object.entries(rec).sort((a, b) => Number(a[0]) - Number(b[0])).map(([index, r]) => ({ ...(r as object), index: Number(index) }) as z.output<T> & { index: number }));
}
