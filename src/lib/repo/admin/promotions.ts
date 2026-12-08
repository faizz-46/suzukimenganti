// Admin repository for promotions.
import { env } from 'cloudflare:workers';
import { z } from 'astro/zod';
import { and, asc, desc, eq, inArray, ne, sql, type SQL } from 'drizzle-orm';
import { getDb } from '../../db';
import { models, promotionModels, promotions } from '../../../db/schema';
import { assertFresh, ConflictError } from '../../forms';
import { promotionPath } from '../../paths';
import { bumpContentVersion } from '../public';
import {
  httpUrl, isHttpUrl, nextTimestamp, optDate, optId, optText, rowsField, slugField, slugify, statusField, text,
  SLUG_MESSAGE, SLUG_RE, SLUG_TAKEN, URL_MESSAGE, ValidationError, type Status,
} from './common';
import { checkMedia, commitGuarded, redirectStatements, toStmt, type Query } from './guarded';

const NOT_FOUND = 'Promo tidak ditemukan.';
const INVALID_CHOICE = 'Pilihan tidak valid.';
export const DATE_ORDER_MESSAGE = 'Tanggal berakhir harus sama atau setelah tanggal mulai.';

const str = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : String(v));

const idList = z.preprocess(
  (v) => (v === undefined || v === null || v === '' ? [] : Array.isArray(v) ? v : [v]),
  z.array(z.preprocess((x) => Number(x), z.number().int().positive())).max(50),
).transform((ids) => [...new Set(ids)]);

const termRowSchema = z.object({
  text: z.preprocess(str, z.string().trim().min(1).max(500)),
});

export const promotionSchema = z.object({
  title: text(160),
  slug: slugField,
  description: optText(2000),
  artworkMediaId: optId,
  starts: optDate,
  expires: optDate,
  terms: rowsField(termRowSchema, ['text']),
  modelIds: idList,
  sourceUrl: httpUrl,
  sourceLabel: optText(120),
  inquiry: optText(500),
  status: statusField,
}).superRefine((data, ctx) => {
  if (data.starts && data.expires && data.expires < data.starts) {
    ctx.addIssue({ code: 'custom', path: ['expires'], message: DATE_ORDER_MESSAGE });
  }
}).transform(({ terms, ...rest }) => ({
  ...rest,
  terms: terms.map((t) => t.text),
}));

export type PromotionInput = {
  id?: number;
  title?: string; slug?: string; description?: string | null;
  artworkMediaId?: number | null;
  starts?: string | null; expires?: string | null;
  terms?: string[];
  modelIds?: number[];
  sourceUrl?: string | null; sourceLabel?: string | null; inquiry?: string | null;
  status?: Status;
};

export type PromotionListItem = {
  id: number; slug: string; title: string; status: string;
  starts: string | null; expires: string | null; updatedAt: string;
};

export async function listPromotionsAdmin(): Promise<PromotionListItem[]> {
  return getDb().select({
    id: promotions.id, slug: promotions.slug, title: promotions.title, status: promotions.status,
    starts: promotions.starts, expires: promotions.expires, updatedAt: promotions.updatedAt,
  }).from(promotions).orderBy(desc(promotions.updatedAt), asc(promotions.slug));
}

export type PromotionEditor = {
  promotion: typeof promotions.$inferSelect;
  modelIds: number[];
};

export async function getPromotionEditor(id: number): Promise<PromotionEditor | null> {
  const db = getDb();
  const promotion = await db.select().from(promotions).where(eq(promotions.id, id)).get();
  if (!promotion) return null;
  const links = await db.select({ modelId: promotionModels.modelId }).from(promotionModels)
    .where(eq(promotionModels.promotionId, id));
  return { promotion, modelIds: links.map((l) => l.modelId) };
}

async function existingIds(ids: number[]): Promise<Set<number>> {
  if (!ids.length) return new Set();
  const rows = await getDb().select({ id: models.id }).from(models).where(inArray(models.id, ids));
  return new Set(rows.map((r) => r.id));
}

/**
 * Creates or updates a promotion. A slug change on a published promo inserts a redirect.
 * Related models are replaced when `modelIds` is present. Bumps content version once.
 */
export async function savePromotion(input: PromotionInput, updatedAt: string | null): Promise<{ id: number; updatedAt: string }> {
  const db = getDb();
  const { id, modelIds, ...fields } = input;
  const current = id ? await db.select().from(promotions).where(eq(promotions.id, id)).get() : undefined;
  if (id && !current) throw new ValidationError({ _form: NOT_FOUND });
  if (current) assertFresh(current.updatedAt, updatedAt ?? '');

  const errors: Record<string, string> = {};
  if (!current && !fields.title) errors.title = 'Wajib diisi.';
  let slug = fields.slug;
  if (slug !== undefined || !current) {
    slug = slug || slugify(fields.title ?? current?.title ?? '');
    if (!slug) errors.slug = 'Wajib diisi.';
    else if (!SLUG_RE.test(slug)) errors.slug = SLUG_MESSAGE;
    else {
      const taken = await db.select({ id: promotions.id }).from(promotions)
        .where(current ? and(eq(promotions.slug, slug), ne(promotions.id, current.id)) : eq(promotions.slug, slug)).get();
      if (taken) errors.slug = SLUG_TAKEN;
    }
  }
  const starts = fields.starts !== undefined ? fields.starts : current?.starts ?? null;
  const expires = fields.expires !== undefined ? fields.expires : current?.expires ?? null;
  if (starts && expires && expires < starts) errors.expires = DATE_ORDER_MESSAGE;
  if (modelIds?.length) {
    const found = await existingIds(modelIds);
    if (modelIds.some((m) => !found.has(m))) errors.modelIds = INVALID_CHOICE;
  }
  if (fields.sourceUrl && !isHttpUrl(fields.sourceUrl)) errors.sourceUrl = URL_MESSAGE;
  if (Object.keys(errors).length) throw new ValidationError(errors);
  await checkMedia({ artworkMediaId: fields.artworkMediaId }, 'image');

  const values: Partial<typeof promotions.$inferInsert> = {};
  for (const [k, v] of Object.entries(fields)) if (v !== undefined) (values as Record<string, unknown>)[k] = v;
  if (slug !== undefined) values.slug = slug;
  const next = nextTimestamp(current?.updatedAt);
  values.updatedAt = next;
  const status = fields.status ?? current?.status ?? 'draft';

  const links = (ref: number | SQL) => {
    const promotionId = ref as number;
    const stmts: Query[] = [];
    if (modelIds) {
      stmts.push(db.delete(promotionModels).where(eq(promotionModels.promotionId, promotionId)));
      for (const m of modelIds) stmts.push(db.insert(promotionModels).values({ promotionId, modelId: m }));
    }
    return stmts;
  };

  if (current) {
    const follow: Query[] = [];
    if (slug !== undefined && slug !== current.slug) {
      follow.push(...redirectStatements(promotionPath(current.slug), promotionPath(slug), status === 'published'));
    }
    follow.push(...links(current.id));
    const claim = toStmt(db.update(promotions).set(values).where(and(eq(promotions.id, current.id), eq(promotions.updatedAt, current.updatedAt))));
    await commitGuarded('promotions', current.id, current.updatedAt, next, claim, follow);
    await bumpContentVersion();
    return { id: current.id, updatedAt: next };
  }

  const newId = sql`(SELECT id FROM promotions WHERE slug = ${slug!})`;
  const [inserted] = await db.batch([
    db.insert(promotions).values({ status: 'draft', ...values } as typeof promotions.$inferInsert).returning({ id: promotions.id }),
    ...redirectStatements(null, promotionPath(slug!), false),
    ...links(newId),
  ] as unknown as [any, ...any[]]);
  await bumpContentVersion();
  return { id: (inserted as { id: number }[])[0].id, updatedAt: next };
}

/** Deletes a promotion. Cascades to promotion_models. */
export async function deletePromotion(id: number, updatedAt: string): Promise<void> {
  const db = getDb();
  const current = await db.select().from(promotions).where(eq(promotions.id, id)).get();
  if (!current) throw new ValidationError({ _form: NOT_FOUND });
  assertFresh(current.updatedAt, updatedAt);
  const r = await env.DB.prepare('DELETE FROM promotions WHERE id = ? AND updated_at = ?').bind(id, current.updatedAt).run();
  if (!r.meta.changes) throw new ConflictError();
  await bumpContentVersion();
}
