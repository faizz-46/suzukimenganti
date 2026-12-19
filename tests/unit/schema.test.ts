import { env } from 'cloudflare:workers';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { getDb } from '../../src/lib/db';
import * as s from '../../src/db/schema';

async function seedModel(slug: string) {
  const db = getDb();
  const [cat] = await db.insert(s.categories).values({ slug: `cat-${slug}`, name: 'Cat', description: '', sort: 0 }).returning();
  const [model] = await db
    .insert(s.models)
    .values({ slug, categoryId: cat.id, name: 'Model', status: 'published', sort: 0 })
    .returning();
  return { db, model };
}

describe('schema', () => {
  it('has article language columns defaulting to Indonesian', async () => {
    const [cat] = await getDb().insert(s.articleCategories).values({ slug: 'lang-cat', name: 'C', sort: 0 }).returning();
    const [row] = await getDb().insert(s.articles).values({ slug: 'lang-default', title: 'T', categoryId: cat.id }).returning();
    expect(row).toMatchObject({ lang: 'id', translationOf: null });
  });

  it('rejects duplicate variant codes within a model', async () => {
    const { db, model } = await seedModel('dup');
    const v = { modelId: model.id, code: 'gx-at', name: 'GX', grade: 'GX', transmission: 'AT' as const, tone: 'single' as const, features: [], sort: 0 };
    await db.insert(s.variants).values(v);
    await expect(db.insert(s.variants).values(v)).rejects.toThrow();
  });

  it('blocks deleting a variant referenced by a price', async () => {
    const { db, model } = await seedModel('price');
    const [variant] = await db
      .insert(s.variants)
      .values({ modelId: model.id, code: 'gx', name: 'GX', grade: 'GX', transmission: 'MT', tone: 'single', features: [], sort: 0 })
      .returning();
    const [region] = await db.insert(s.regions).values({ slug: 'r-price', name: 'R', sort: 0 }).returning();
    await db.insert(s.prices).values({
      modelId: model.id, variantId: variant.id, regionId: region.id, idr: 100000000,
      effective: '2026-01-01', status: 'published',
    });
    const fk = await env.DB.prepare('PRAGMA foreign_keys').first<{ foreign_keys: number }>();
    expect(fk?.foreign_keys).toBe(1);
    await expect(db.delete(s.variants).where(eq(s.variants.id, variant.id))).rejects.toThrow();
  });

  it('cascades model delete to variants, colours, spec rows, features', async () => {
    const { db, model } = await seedModel('casc');
    await db.insert(s.variants).values({ modelId: model.id, code: 'a', name: 'A', grade: 'A', transmission: 'CVT', tone: 'two', features: [{ label: 'x', value: 'y' }], sort: 0 });
    await db.insert(s.colours).values({ modelId: model.id, name: 'Red', hex1: '#f00', variantCodes: ['a'], sort: 0 });
    await db.insert(s.specRows).values({ modelId: model.id, groupName: 'G', label: 'L', value: 'V', sort: 0 });
    await db.insert(s.modelFeatures).values({ modelId: model.id, kind: 'safety', title: 'T', description: 'D', sort: 0 });
    await db.delete(s.models).where(eq(s.models.id, model.id));
    for (const t of [s.variants, s.colours, s.specRows, s.modelFeatures]) {
      expect(await db.select().from(t).where(eq(t.modelId, model.id))).toHaveLength(0);
    }
  });
});
