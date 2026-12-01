// Admin repository for models and their child rows (types, colours, spec rows, features, gallery).
// Concurrency: child rows have no updated_at, so every save on any tab claims the parent model with a
// guarded `UPDATE models SET updated_at = <new> WHERE id = ? AND updated_at = <submitted>` first.
import { env } from 'cloudflare:workers';
import { z } from 'astro/zod';
import { and, asc, eq, inArray, ne, sql } from 'drizzle-orm';
import { getDb } from '../../db';
import { categories, colours, media, modelFeatures, modelMedia, models, prices, redirects, specRows, variants } from '../../../db/schema';
import { assertFresh, ConflictError } from '../../forms';
import { bumpContentVersion } from '../public';
import {
  checkbox, httpUrl, intField, optDate, optHexColour, hexColour, optId, optText, reqId, rowsField, slugField, slugify,
  statusField, stringList, text, nextTimestamp, SLUG_RE, SLUG_MESSAGE, SLUG_TAKEN, ValidationError, type Status,
} from './common';

export type ModelRow = typeof models.$inferSelect;
export type FeatureKind = 'safety' | 'engine' | 'accessory';
export const FEATURE_KINDS: FeatureKind[] = ['safety', 'engine', 'accessory'];
export const FEATURE_LABEL: Record<FeatureKind, string> = { safety: 'Fitur keselamatan', engine: 'Mesin', accessory: 'Aksesori' };
export const SPEC_GROUPS = ['Mesin', 'Dimensi', 'Sasis & Suspensi', 'Kapasitas', 'Fitur'];

export const PRICE_BLOCK = (n: number) => `Tipe ini masih dipakai oleh ${n} harga OTR. Hapus atau pindahkan harganya terlebih dahulu.`;
export const COLOUR_BLOCK = (n: number) => `Tipe ini masih dipakai oleh ${n} warna. Ubah pilihan warnanya terlebih dahulu.`;
const NOT_FOUND = 'Mobil tidak ditemukan.';
const UNKNOWN_CODE = 'Pilih tipe yang ada di mobil ini.';
const MEDIA_MISSING = 'Pilih file yang tersedia.';

// ---------------------------------------------------------------- form schemas (one per editor tab)

export const modelInfoSchema = z.object({
  name: text(80),
  slug: slugField,
  categoryId: reqId,
  sort: intField(0),
  featured: checkbox,
  tagline: optText(160),
  summary: optText(400),
  overview: optText(5000),
  availability: optText(300),
  videoUrl: httpUrl,
  status: statusField,
});

export const galleryRowSchema = z.object({
  mediaId: reqId,
  kind: z.enum(['exterior', 'interior']),
  caption: optText(200),
  sort: intField(0),
});

export const modelPhotoSchema = z.object({
  heroMediaId: optId,
  heroMobileMediaId: optId,
  brochureMediaId: optId,
  brochureAuthorized: checkbox,
  gallery: rowsField(galleryRowSchema, ['mediaId', 'caption']),
});

export const modelSeoSchema = z.object({
  seoTitle: optText(120),
  metaDescription: optText(320),
  inquiry: optText(500),
  sourceUrl: httpUrl,
  sourceLabel: optText(120),
  sourceChecked: optDate,
});

/** "Label: nilai" per line → [{ label, value }]. */
const featureLines = z.preprocess((v) => (typeof v === 'string' ? v : ''), z.string().max(4000)).transform((v) =>
  v.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((line) => {
    const at = line.indexOf(':');
    return at < 0 ? { label: 'Fitur', value: line } : { label: line.slice(0, at).trim() || 'Fitur', value: line.slice(at + 1).trim() };
  }));

export const variantRowSchema = z.object({
  id: optId,
  code: slugField,
  name: text(80),
  grade: text(40),
  transmission: z.enum(['MT', 'AT', 'CVT']),
  tone: z.enum(['single', 'two']),
  features: featureLines,
  sort: intField(0),
  hapus: checkbox,
});
export const variantsSchema = z.object({ rows: rowsField(variantRowSchema, ['code', 'name', 'grade', 'features']) });

export const colourRowSchema = z.object({
  name: text(80),
  hex1: hexColour,
  hex2: optHexColour,
  mediaId: optId,
  variantCodes: stringList,
  sort: intField(0),
});
export const coloursSchema = z.object({ rows: rowsField(colourRowSchema, ['name', 'hex1', 'hex2']) });

export const specRowSchema = z.object({
  groupName: text(60),
  label: text(80),
  value: z.preprocess((v) => (typeof v === 'string' ? v : ''), z.string().trim().max(200)),
  perVariant: z.preprocess((v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {}), z.record(z.string(), z.preprocess((x) => (typeof x === 'string' ? x : ''), z.string().trim().max(200))))
    .transform((rec) => {
      const kept = Object.fromEntries(Object.entries(rec).filter(([, v]) => v !== ''));
      return Object.keys(kept).length ? kept : null;
    }),
  sort: intField(0),
}).refine((r) => r.value !== '' || r.perVariant, { message: 'Isi nilai untuk semua tipe atau nilai per tipe.', path: ['value'] });
export const specRowsSchema = z.object({ rows: rowsField(specRowSchema, ['groupName', 'label', 'value']) });

export const featureRowSchema = z.object({
  title: text(120),
  description: z.preprocess((v) => (typeof v === 'string' ? v : ''), z.string().trim().max(1000)),
  mediaId: optId,
  variantCodes: stringList.transform((v) => (v.length ? v : null)),
  sort: intField(0),
});
export const featuresSchema = z.object({ rows: rowsField(featureRowSchema, ['title', 'description']) });

// ---------------------------------------------------------------- input types

export type ModelInput = {
  id?: number;
  name?: string; slug?: string; categoryId?: number; status?: Status; sort?: number; featured?: boolean;
  tagline?: string | null; summary?: string | null; overview?: string | null; availability?: string | null; videoUrl?: string | null;
  heroMediaId?: number | null; heroMobileMediaId?: number | null; brochureMediaId?: number | null; brochureAuthorized?: boolean;
  seoTitle?: string | null; metaDescription?: string | null; inquiry?: string | null;
  sourceUrl?: string | null; sourceLabel?: string | null; sourceChecked?: string | null;
  /** When present, replaces the exterior/interior gallery. */
  gallery?: GalleryInput[];
};
type Indexed = { index?: number };
export type GalleryInput = Indexed & { mediaId: number; kind: 'exterior' | 'interior'; caption: string | null; sort: number };
export type VariantInput = Indexed & {
  id?: number | null; code: string; name: string; grade: string; transmission: 'MT' | 'AT' | 'CVT'; tone: 'single' | 'two';
  features: { label: string; value: string }[]; sort: number; remove?: boolean; hapus?: boolean;
};
export type ColourInput = Indexed & { name: string; hex1: string; hex2: string | null; mediaId: number | null; variantCodes: string[]; sort: number };
export type SpecRowInput = Indexed & { groupName: string; label: string; value: string; perVariant: Record<string, string> | null; sort: number };
export type FeatureInput = Indexed & { title: string; description: string; mediaId: number | null; variantCodes: string[] | null; sort: number };

// ---------------------------------------------------------------- reads

export type ModelListItem = { id: number; slug: string; name: string; status: string; sort: number; featured: boolean; categoryName: string; updatedAt: string; variantCount: number };

export async function listModelsAdmin(): Promise<ModelListItem[]> {
  const rows = await getDb().select({
    id: models.id, slug: models.slug, name: models.name, status: models.status, sort: models.sort, featured: models.featured,
    categoryName: categories.name, updatedAt: models.updatedAt,
    variantCount: sql<number>`(SELECT COUNT(*) FROM variants WHERE variants.model_id = ${models.id})`,
  }).from(models).innerJoin(categories, eq(categories.id, models.categoryId)).orderBy(asc(categories.sort), asc(models.sort), asc(models.name));
  return rows.map((r) => ({ ...r, featured: r.featured === 1, variantCount: Number(r.variantCount) }));
}

export type ModelEditor = {
  model: ModelRow;
  variants: (typeof variants.$inferSelect & { priceCount: number })[];
  colours: (typeof colours.$inferSelect)[];
  specRows: (typeof specRows.$inferSelect)[];
  features: (typeof modelFeatures.$inferSelect)[];
  gallery: (typeof modelMedia.$inferSelect)[];
};

export async function getModelEditor(id: number): Promise<ModelEditor | null> {
  const db = getDb();
  const model = await db.select().from(models).where(eq(models.id, id)).get();
  if (!model) return null;
  const [v, c, s, f, g, pc] = await Promise.all([
    db.select().from(variants).where(eq(variants.modelId, id)).orderBy(asc(variants.sort), asc(variants.id)),
    db.select().from(colours).where(eq(colours.modelId, id)).orderBy(asc(colours.sort), asc(colours.id)),
    db.select().from(specRows).where(eq(specRows.modelId, id)).orderBy(asc(specRows.sort), asc(specRows.id)),
    db.select().from(modelFeatures).where(eq(modelFeatures.modelId, id)).orderBy(asc(modelFeatures.sort), asc(modelFeatures.id)),
    db.select().from(modelMedia).where(eq(modelMedia.modelId, id)).orderBy(asc(modelMedia.sort), asc(modelMedia.id)),
    db.select({ variantId: prices.variantId, n: sql<number>`COUNT(*)` }).from(prices).where(eq(prices.modelId, id)).groupBy(prices.variantId),
  ]);
  const counts = new Map(pc.map((r) => [r.variantId, Number(r.n)]));
  return { model, variants: v.map((x) => ({ ...x, priceCount: counts.get(x.id) ?? 0 })), colours: c, specRows: s, features: f, gallery: g };
}

export type MediaOption = {
  id: number; key: string; kind: 'image' | 'pdf'; alt: string; rights: 'reference' | 'approved'; widths: number[] | null; fileName: string | null;
};

/** Existing media for the pickers (see src/components/admin/MediaField.astro), oldest first. */
export async function listMediaOptions(): Promise<MediaOption[]> {
  const rows = await getDb().select({
    id: media.id, key: media.key, kind: media.kind, alt: media.alt, rights: media.rights, widths: media.widths, fileName: media.fileName,
  }).from(media).orderBy(asc(media.id));
  return rows.filter((r) => /^(?:img|pdf)\/\d+\/$/.test(r.key)); // skip unfinished uploads
}

// ---------------------------------------------------------------- helpers

type Query = { toSQL(): { sql: string; params: unknown[] } };
const toStmt = (q: Query) => {
  const { sql: text, params } = q.toSQL();
  return env.DB.prepare(text).bind(...params);
};

/**
 * Runs `claim` (a guarded UPDATE that moves models.updated_at from `old` to `next`) and the follow-up
 * statements in ONE D1 batch, i.e. one transaction. The second statement aborts the batch (json() of
 * an invalid string raises an error) unless the claim really happened, so a save that lost the race
 * changes nothing; a failing follow-up also rolls the claim back. Exported for tests.
 */
export async function commitClaimed(modelId: number, old: string, next: string, claim: D1PreparedStatement, follow: Query[]): Promise<void> {
  const guard = env.DB.prepare(
    "SELECT json(CASE WHEN EXISTS (SELECT 1 FROM models WHERE id = ? AND updated_at = ?) THEN '1' ELSE 'konflik' END) AS ok",
  ).bind(modelId, next);
  try {
    await env.DB.batch([claim, guard, ...follow.map(toStmt)]);
  } catch (e) {
    const now = await env.DB.prepare('SELECT updated_at AS u FROM models WHERE id = ?').bind(modelId).first<{ u: string }>();
    if (now?.u !== old) throw new ConflictError();
    throw e;
  }
}

/** Checks the submitted updated_at, then commits `follow` together with the claim on the parent model. */
async function saveClaimed(modelId: number, submitted: string | null | undefined, follow: Query[]): Promise<string> {
  const row = await env.DB.prepare('SELECT updated_at AS u FROM models WHERE id = ?').bind(modelId).first<{ u: string }>();
  if (!row) throw new ValidationError({ _form: NOT_FOUND });
  assertFresh(row.u, submitted ?? '');
  const next = nextTimestamp(row.u);
  const claim = env.DB.prepare('UPDATE models SET updated_at = ? WHERE id = ? AND updated_at = ?').bind(next, modelId, row.u);
  await commitClaimed(modelId, row.u, next, claim, follow);
  return next;
}

async function checkMedia(fields: Record<string, number | null | undefined>, kind: 'image' | 'pdf'): Promise<void> {
  const ids = [...new Set(Object.values(fields).filter((v): v is number => typeof v === 'number'))];
  if (!ids.length) return;
  const found = new Set((await getDb().select({ id: media.id }).from(media).where(and(inArray(media.id, ids), eq(media.kind, kind)))).map((r) => r.id));
  const errors: Record<string, string> = {};
  for (const [field, id] of Object.entries(fields)) if (typeof id === 'number' && !found.has(id)) errors[field] = MEDIA_MISSING;
  if (Object.keys(errors).length) throw new ValidationError(errors);
}

const rowKey = (prefix: string, row: Indexed, i: number, field: string) => `${prefix}.${row.index ?? i}.${field}`;

async function modelCodes(modelId: number): Promise<string[]> {
  return (await getDb().select({ code: variants.code }).from(variants).where(eq(variants.modelId, modelId))).map((r) => r.code);
}

function checkCodes(rows: ({ variantCodes: string[] | null } & Indexed)[], codes: string[]): void {
  const known = new Set(codes);
  const errors: Record<string, string> = {};
  rows.forEach((r, i) => {
    if (r.variantCodes?.some((c) => !known.has(c))) errors[rowKey('rows', r, i, 'variantCodes')] = UNKNOWN_CODE;
  });
  if (Object.keys(errors).length) throw new ValidationError(errors);
}

const vehiclePath = (slug: string) => `/mobil/${slug}/`;
const slashed = (p: string) => (p.endsWith('/') ? p : `${p}/`);

/** Redirect bookkeeping for a slug change (or a new slug taking over a path). */
function redirectStatements(oldSlug: string | null, newSlug: string, published: boolean) {
  const db = getDb();
  const to = slashed(vehiclePath(newSlug));
  // A live slug must never be shadowed by (or loop through) a redirect.
  const stmts: Query[] = [db.delete(redirects).where(eq(redirects.fromPath, to))];
  if (oldSlug && oldSlug !== newSlug && published) {
    const from = slashed(vehiclePath(oldSlug));
    stmts.push(
      db.update(redirects).set({ toPath: to }).where(eq(redirects.toPath, from)),
      db.insert(redirects).values({ fromPath: from, toPath: to }).onConflictDoUpdate({ target: redirects.fromPath, set: { toPath: to } }),
    );
  }
  return stmts;
}

// ---------------------------------------------------------------- writes

/**
 * Creates (no `id`, `updatedAt` ignored) or updates a model. Only the fields present in `input` are
 * changed, so each editor tab saves its own subset. A slug change on a published model adds a
 * redirect from the old URL. Always bumps the content version.
 */
export async function saveModel(input: ModelInput, updatedAt: string | null): Promise<{ id: number; updatedAt: string }> {
  const db = getDb();
  const { id, gallery, ...fields } = input;
  const current = id ? await db.select().from(models).where(eq(models.id, id)).get() : undefined;
  if (id && !current) throw new ValidationError({ _form: NOT_FOUND });
  if (current) assertFresh(current.updatedAt, updatedAt ?? '');

  const errors: Record<string, string> = {};
  if (!current && !fields.name) errors.name = 'Wajib diisi.';
  if (!current && !fields.categoryId) errors.categoryId = 'Wajib diisi.';
  let slug = fields.slug;
  if (slug !== undefined || !current) {
    slug = slug || slugify(fields.name ?? current?.name ?? '');
    if (!slug) errors.slug = 'Wajib diisi.';
    else if (!SLUG_RE.test(slug)) errors.slug = SLUG_MESSAGE;
    else {
      const taken = await db.select({ id: models.id }).from(models).where(current ? and(eq(models.slug, slug), ne(models.id, current.id)) : eq(models.slug, slug)).get();
      if (taken) errors.slug = SLUG_TAKEN;
    }
  }
  if (fields.categoryId !== undefined && !(await db.select({ id: categories.id }).from(categories).where(eq(categories.id, fields.categoryId)).get())) {
    errors.categoryId = 'Pilihan tidak valid.';
  }
  if (Object.keys(errors).length) throw new ValidationError(errors);
  await checkMedia({ heroMediaId: fields.heroMediaId, heroMobileMediaId: fields.heroMobileMediaId }, 'image');
  await checkMedia({ brochureMediaId: fields.brochureMediaId }, 'pdf');
  if (gallery) {
    const errs: Record<string, string> = {};
    const imgs = gallery.map((g) => g.mediaId);
    const found = new Set(imgs.length ? (await db.select({ id: media.id }).from(media).where(and(inArray(media.id, imgs), eq(media.kind, 'image')))).map((r) => r.id) : []);
    gallery.forEach((g, i) => { if (!found.has(g.mediaId)) errs[rowKey('gallery', g, i, 'mediaId')] = MEDIA_MISSING; });
    if (Object.keys(errs).length) throw new ValidationError(errs);
  }

  const values: Partial<typeof models.$inferInsert> = {};
  for (const [k, v] of Object.entries(fields)) if (v !== undefined) (values as Record<string, unknown>)[k] = v;
  if (slug !== undefined) values.slug = slug;
  if (fields.featured !== undefined) values.featured = fields.featured ? 1 : 0;
  if (fields.brochureAuthorized !== undefined) values.brochureAuthorized = fields.brochureAuthorized ? 1 : 0;
  const next = nextTimestamp(current?.updatedAt);
  values.updatedAt = next;

  if (current) {
    const modelId = current.id;
    const follow: Query[] = [];
    if (slug !== undefined && slug !== current.slug) follow.push(...redirectStatements(current.slug, slug, current.status === 'published'));
    if (gallery) {
      follow.push(db.delete(modelMedia).where(eq(modelMedia.modelId, modelId)));
      for (const g of gallery) follow.push(db.insert(modelMedia).values({ modelId, mediaId: g.mediaId, kind: g.kind, caption: g.caption, sort: g.sort }));
    }
    // The field update, the redirect bookkeeping and the gallery commit together or not at all.
    const claim = toStmt(db.update(models).set(values).where(and(eq(models.id, modelId), eq(models.updatedAt, current.updatedAt))));
    await commitClaimed(modelId, current.updatedAt, next, claim, follow);
    await bumpContentVersion();
    return { id: modelId, updatedAt: next };
  }
  const [inserted] = await db.batch([
    db.insert(models).values({ status: 'draft', ...values } as typeof models.$inferInsert).returning({ id: models.id }),
    ...redirectStatements(null, slug!, false),
  ] as [any, ...any[]]);
  await bumpContentVersion();
  return { id: (inserted as { id: number }[])[0].id, updatedAt: next };
}

async function variantBlock(variantId: number, modelId: number, code: string): Promise<string | null> {
  const db = getDb();
  const p = await db.select({ n: sql<number>`COUNT(*)` }).from(prices).where(eq(prices.variantId, variantId)).get();
  if (Number(p?.n ?? 0) > 0) return PRICE_BLOCK(Number(p!.n));
  const cs = await db.select({ codes: colours.variantCodes }).from(colours).where(eq(colours.modelId, modelId));
  const n = cs.filter((c) => (c.codes ?? []).includes(code)).length;
  return n > 0 ? COLOUR_BLOCK(n) : null;
}

/** Deletes a type unless OTR prices or colours still use it. `updatedAt` (the model's) is checked when given. */
export async function deleteVariant(id: number, updatedAt?: string): Promise<{ updatedAt: string }> {
  const db = getDb();
  const v = await db.select().from(variants).where(eq(variants.id, id)).get();
  if (!v) throw new ValidationError({ _form: 'Tipe tidak ditemukan.' });
  const block = await variantBlock(v.id, v.modelId, v.code);
  if (block) throw new ValidationError({ _form: block });
  const submitted = updatedAt ?? (await db.select({ u: models.updatedAt }).from(models).where(eq(models.id, v.modelId)).get())!.u;
  const next = await saveClaimed(v.modelId, submitted, [db.delete(variants).where(eq(variants.id, id))]);
  await bumpContentVersion();
  return { updatedAt: next };
}

/**
 * Upserts the types of a model. Rows with an `id` update that type (its code is stable and never
 * changes); rows without one are inserted (code suggested from the name when empty). Rows marked
 * `remove`/`hapus` are deleted with the same checks as deleteVariant.
 */
export async function saveVariants(modelId: number, rows: VariantInput[], updatedAt?: string): Promise<{ updatedAt: string }> {
  const db = getDb();
  const model = await db.select({ u: models.updatedAt }).from(models).where(eq(models.id, modelId)).get();
  if (!model) throw new ValidationError({ _form: NOT_FOUND });
  assertFresh(model.u, updatedAt ?? '');
  const existing = await db.select().from(variants).where(eq(variants.modelId, modelId));
  const byId = new Map(existing.map((v) => [v.id, v]));
  const errors: Record<string, string> = {};
  const removals: typeof existing = [];
  const codes = new Set<string>();
  const planned: { row: VariantInput; code: string; i: number }[] = [];

  for (const [i, row] of rows.entries()) {
    const old = row.id ? byId.get(row.id) : undefined;
    if (row.id && !old) { errors[rowKey('rows', row, i, 'name')] = 'Tipe tidak ditemukan.'; continue; }
    if (old && (row.remove || row.hapus)) {
      const block = await variantBlock(old.id, modelId, old.code);
      if (block) throw new ValidationError({ [rowKey('rows', row, i, 'hapus')]: block, _form: block });
      removals.push(old);
      continue;
    }
    const code = old ? old.code : row.code || slugify(row.name);
    if (!code || !SLUG_RE.test(code)) errors[rowKey('rows', row, i, 'code')] = SLUG_MESSAGE;
    else if (codes.has(code)) errors[rowKey('rows', row, i, 'code')] = 'Kode tipe sudah dipakai.';
    codes.add(code);
    planned.push({ row, code, i });
  }
  // Codes of types that are neither in the form nor removed stay taken.
  for (const v of existing) {
    if (rows.some((r) => r.id === v.id)) continue;
    for (const p of planned) if (!p.row.id && p.code === v.code) errors[rowKey('rows', p.row, p.i, 'code')] = 'Kode tipe sudah dipakai.';
  }
  if (Object.keys(errors).length) throw new ValidationError(errors);

  const stmts: Query[] = [];
  for (const v of removals) stmts.push(db.delete(variants).where(eq(variants.id, v.id)));
  for (const { row, code } of planned) {
    const values = { name: row.name, grade: row.grade, transmission: row.transmission, tone: row.tone, features: row.features, sort: row.sort };
    stmts.push(row.id ? db.update(variants).set(values).where(eq(variants.id, row.id)) : db.insert(variants).values({ modelId, code, ...values }));
  }
  const next = await saveClaimed(modelId, updatedAt, stmts);
  await bumpContentVersion();
  return { updatedAt: next };
}

/** Replaces the colours of a model. */
export async function saveColours(modelId: number, rows: ColourInput[], updatedAt?: string): Promise<{ updatedAt: string }> {
  const db = getDb();
  const model = await db.select({ u: models.updatedAt }).from(models).where(eq(models.id, modelId)).get();
  if (!model) throw new ValidationError({ _form: NOT_FOUND });
  assertFresh(model.u, updatedAt ?? '');
  checkCodes(rows, await modelCodes(modelId));
  await checkMedia(Object.fromEntries(rows.map((r, i) => [rowKey('rows', r, i, 'mediaId'), r.mediaId])), 'image');
  const next = await saveClaimed(modelId, updatedAt, [
    db.delete(colours).where(eq(colours.modelId, modelId)),
    ...rows.map((r) => db.insert(colours).values({
      modelId, name: r.name, hex1: r.hex1, hex2: r.hex2, mediaId: r.mediaId, variantCodes: r.variantCodes, sort: r.sort,
    })),
  ]);
  await bumpContentVersion();
  return { updatedAt: next };
}

/** Replaces the specification rows of a model. */
export async function saveSpecRows(modelId: number, rows: SpecRowInput[], updatedAt?: string): Promise<{ updatedAt: string }> {
  const db = getDb();
  const model = await db.select({ u: models.updatedAt }).from(models).where(eq(models.id, modelId)).get();
  if (!model) throw new ValidationError({ _form: NOT_FOUND });
  assertFresh(model.u, updatedAt ?? '');
  const known = new Set(await modelCodes(modelId));
  const errors: Record<string, string> = {};
  rows.forEach((r, i) => {
    if (r.perVariant && Object.keys(r.perVariant).some((c) => !known.has(c))) errors[rowKey('rows', r, i, 'value')] = UNKNOWN_CODE;
  });
  if (Object.keys(errors).length) throw new ValidationError(errors);
  const next = await saveClaimed(modelId, updatedAt, [
    db.delete(specRows).where(eq(specRows.modelId, modelId)),
    ...rows.map((r) => db.insert(specRows).values({
      modelId, groupName: r.groupName, label: r.label, value: r.value, perVariant: r.perVariant, sort: r.sort,
    })),
  ]);
  await bumpContentVersion();
  return { updatedAt: next };
}

/** Replaces the features of one kind (safety, engine or accessory) of a model. */
export async function saveFeatures(modelId: number, kind: FeatureKind, rows: FeatureInput[], updatedAt?: string): Promise<{ updatedAt: string }> {
  if (!FEATURE_KINDS.includes(kind)) throw new ValidationError({ _form: 'Pilihan tidak valid.' });
  const db = getDb();
  const model = await db.select({ u: models.updatedAt }).from(models).where(eq(models.id, modelId)).get();
  if (!model) throw new ValidationError({ _form: NOT_FOUND });
  assertFresh(model.u, updatedAt ?? '');
  checkCodes(rows, await modelCodes(modelId));
  await checkMedia(Object.fromEntries(rows.map((r, i) => [rowKey('rows', r, i, 'mediaId'), r.mediaId])), 'image');
  const next = await saveClaimed(modelId, updatedAt, [
    db.delete(modelFeatures).where(and(eq(modelFeatures.modelId, modelId), eq(modelFeatures.kind, kind))),
    ...rows.map((r) => db.insert(modelFeatures).values({
      modelId, kind, title: r.title, description: r.description, mediaId: r.mediaId, variantCodes: r.variantCodes, sort: r.sort,
    })),
  ]);
  await bumpContentVersion();
  return { updatedAt: next };
}
