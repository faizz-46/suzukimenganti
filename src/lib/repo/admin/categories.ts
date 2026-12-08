// Admin repository for model categories (Mobil Penumpang, Kendaraan Niaga, ...).
import { z } from 'astro/zod';
import { and, asc, eq, ne, sql } from 'drizzle-orm';
import { getDb } from '../../db';
import { categories, models } from '../../../db/schema';
import { assertFresh, ConflictError } from '../../forms';
import { bumpContentVersion } from '../public';
import { intField, nextTimestamp, slugField, slugify, SLUG_RE, SLUG_MESSAGE, SLUG_TAKEN, text, ValidationError } from './common';

export const CATEGORY_IN_USE = (n: number) => `Kategori ini masih dipakai oleh ${n} mobil. Pindahkan mobilnya terlebih dahulu.`;

export const categorySchema = z.object({
  name: text(80),
  slug: slugField,
  description: z.preprocess((v) => (typeof v === 'string' ? v : ''), z.string().trim().max(400)),
  sort: intField(0),
});

export type CategoryInput = { id?: number; name: string; slug: string; description: string; sort: number };
export type CategoryRow = typeof categories.$inferSelect;
export type CategoryListItem = CategoryRow & { modelCount: number };

export async function listCategoriesAdmin(): Promise<CategoryListItem[]> {
  const rows = await getDb().select({
    category: categories,
    modelCount: sql<number>`(SELECT COUNT(*) FROM models WHERE models.category_id = ${categories.id})`,
  }).from(categories).orderBy(asc(categories.sort), asc(categories.name));
  return rows.map((r) => ({ ...r.category, modelCount: Number(r.modelCount) }));
}

export async function getCategory(id: number): Promise<CategoryRow | null> {
  return (await getDb().select().from(categories).where(eq(categories.id, id)).get()) ?? null;
}

/** Creates (no `id`) or updates a category. `updatedAt` must match the row for updates. */
export async function saveCategory(input: CategoryInput, updatedAt: string | null): Promise<{ id: number; updatedAt: string }> {
  const db = getDb();
  const current = input.id ? await getCategory(input.id) : null;
  if (input.id && !current) throw new ValidationError({ _form: 'Kategori tidak ditemukan.' });
  if (current) assertFresh(current.updatedAt, updatedAt ?? '');
  const slug = input.slug || slugify(input.name);
  if (!slug) throw new ValidationError({ slug: 'Wajib diisi.' });
  if (!SLUG_RE.test(slug)) throw new ValidationError({ slug: SLUG_MESSAGE });
  const taken = await db.select({ id: categories.id }).from(categories)
    .where(current ? and(eq(categories.slug, slug), ne(categories.id, current.id)) : eq(categories.slug, slug)).get();
  if (taken) throw new ValidationError({ slug: SLUG_TAKEN });
  const next = nextTimestamp(current?.updatedAt);
  const values = { name: input.name, slug, description: input.description, sort: input.sort, updatedAt: next };
  let id: number;
  if (current) {
    const r = await db.update(categories).set(values).where(and(eq(categories.id, current.id), eq(categories.updatedAt, current.updatedAt))).run();
    if (!r.meta.changes) throw new ConflictError();
    id = current.id;
  } else {
    id = (await db.insert(categories).values(values).returning({ id: categories.id }))[0].id;
  }
  await bumpContentVersion();
  return { id, updatedAt: next };
}

/** Deletes an unused category. Blocked while models use it. */
export async function deleteCategory(id: number, updatedAt: string): Promise<void> {
  const db = getDb();
  const current = await getCategory(id);
  if (!current) throw new ValidationError({ _form: 'Kategori tidak ditemukan.' });
  const used = Number((await db.select({ n: sql<number>`COUNT(*)` }).from(models).where(eq(models.categoryId, id)).get())?.n ?? 0);
  if (used > 0) throw new ValidationError({ _form: CATEGORY_IN_USE(used) });
  assertFresh(current.updatedAt, updatedAt);
  const r = await db.delete(categories).where(and(eq(categories.id, id), eq(categories.updatedAt, current.updatedAt))).run();
  if (!r.meta.changes) throw new ConflictError();
  await bumpContentVersion();
}
