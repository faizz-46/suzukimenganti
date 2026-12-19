// Admin repository for articles and article categories.
// The body arrives as the editor's JSON (hidden field `body_json`); body_html is always rendered here with the
// allowlist renderer (src/lib/richtext.ts), never taken from the browser.
import { env } from 'cloudflare:workers';
import { z } from 'astro/zod';
import { and, asc, desc, eq, inArray, ne, sql, type SQL } from 'drizzle-orm';
import { getDb } from '../../db';
import { articleCategories, articleLinks, articleModels, articles, media, models } from '../../../db/schema';
import { assertFresh, ConflictError } from '../../forms';
import { jakartaDay } from '../../domain';
import { LANGS, langPath, type Lang } from '../../i18n';
import { parseRichTextDoc, renderRichText, richTextImageIds, type JSONContent } from '../../richtext';
import { bumpContentVersion } from '../public';
import {
  intField, isHttpUrl, isUniqueConstraint, nextTimestamp, optDate, optId, optText, rowsField, slugField, slugify, statusField, text,
  SLUG_MESSAGE, SLUG_RE, SLUG_TAKEN, STATUS_LABEL, URL_MESSAGE, ValidationError, type Status,
} from './common';
import { checkMedia, commitGuarded, redirectStatements, toStmt, type Query } from './guarded';

const NOT_FOUND = 'Artikel tidak ditemukan.';
const INVALID_CHOICE = 'Pilihan tidak valid.';
const LANG_INVALID = 'Pilih bahasa Indonesia, English, atau Basa Jawa.';
const TRANSLATION_ORIGINAL = 'Artikel berbahasa Indonesia adalah artikel asli dan tidak bisa menjadi terjemahan.';
const TRANSLATION_TARGET = 'Pilih artikel asli berbahasa Indonesia.';
const LANG_HAS_TRANSLATIONS = 'Artikel ini sudah punya terjemahan. Pindahkan atau hapus terjemahannya terlebih dahulu.';
const TRANSLATION_TAKEN = 'Artikel asli ini sudah punya terjemahan dalam bahasa tersebut.';
const BODY_IMAGE_MISSING = 'Foto di isi artikel tidak ditemukan. Pilih foto dari Media.';
export const ARTICLE_CATEGORY_IN_USE = (n: number) => `Kategori ini masih dipakai oleh ${n} artikel. Pindahkan artikelnya terlebih dahulu.`;
export const SCHEDULED_LABEL = 'Terjadwal';

export const articlePath = (slug: string) => `/artikel/${slug}/`;
export const articleCategoryPath = (slug: string) => `/artikel/kategori/${slug}/`;

// ---------------------------------------------------------------- form schemas

const str = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : String(v));

/** Repeated checkbox / multi-select values → unique positive ids. */
const idList = z.preprocess(
  (v) => (v === undefined || v === null || v === '' ? [] : Array.isArray(v) ? v : [v]),
  z.array(z.preprocess((x) => Number(x), z.number().int().positive())).max(50),
).transform((ids) => [...new Set(ids)]);

export const sourceRowSchema = z.object({
  url: z.preprocess(str, z.string().trim().min(1).max(500).refine(isHttpUrl, URL_MESSAGE)),
  label: optText(120),
});

/** `body_json`: empty → undefined (keep the stored body: the editor did not load); else a valid editor doc. */
const bodyField = z.preprocess(str, z.string()).transform((v, ctx): JSONContent | undefined => {
  if (v.trim() === '') return undefined;
  const parsed = parseRichTextDoc(v);
  if (!parsed.ok) {
    ctx.addIssue({ code: 'custom', message: parsed.error });
    return z.NEVER;
  }
  return parsed.doc;
});

export const articleSchema = z.object({
  title: text(160),
  slug: slugField,
  categoryId: optId,
  summary: optText(400),
  body_json: bodyField,
  coverMediaId: optId,
  socialMediaId: optId,
  author: optText(120),
  publishedOn: optDate,
  revisedOn: optDate,
  seoTitle: optText(120),
  metaDescription: optText(320),
  inquiry: optText(500),
  sources: rowsField(sourceRowSchema, ['url', 'label']),
  modelIds: idList,
  relatedIds: idList,
  status: statusField,
  lang: z.enum(LANGS, { error: LANG_INVALID }).default('id'),
  translationOf: optId,
}).transform(({ body_json, sources, ...rest }) => ({
  ...rest,
  body: body_json,
  sources: sources.map((s) => ({ url: s.url, label: s.label ?? new URL(s.url).hostname })),
}));

export const articleCategorySchema = z.object({
  name: text(80),
  slug: slugField,
  sort: intField(0),
});

// ---------------------------------------------------------------- types

export type ArticleRow = typeof articles.$inferSelect;
export type ArticleInput = {
  id?: number;
  title?: string; slug?: string; categoryId?: number | null; summary?: string | null;
  /** Undefined keeps the stored body. */
  body?: JSONContent;
  coverMediaId?: number | null; socialMediaId?: number | null; author?: string | null;
  publishedOn?: string | null; revisedOn?: string | null; status?: Status;
  seoTitle?: string | null; metaDescription?: string | null; inquiry?: string | null;
  lang?: Lang; translationOf?: number | null;
  sources?: { url: string; label: string }[];
  /** When present, replace the related models / articles. */
  modelIds?: number[]; relatedIds?: number[];
};
export type ArticleCategoryInput = { id?: number; name: string; slug: string; sort: number };

/** Status label for the admin list: a published article dated after `today` (WIB) is "Terjadwal". */
export function articleStateLabel(status: string, publishedOn: string | null, today = jakartaDay()): string {
  if (status === 'published' && publishedOn && publishedOn > today) return SCHEDULED_LABEL;
  return STATUS_LABEL[status as Status] ?? status;
}

// ---------------------------------------------------------------- reads

export type ArticleListItem = {
  id: number; slug: string; title: string; status: string; lang: string; publishedOn: string | null; categoryName: string | null;
  updatedAt: string; state: string; scheduled: boolean;
};

export async function listArticlesAdmin(today = jakartaDay()): Promise<ArticleListItem[]> {
  const rows = await getDb().select({
    id: articles.id, slug: articles.slug, title: articles.title, status: articles.status, lang: articles.lang, publishedOn: articles.publishedOn,
    categoryName: articleCategories.name, updatedAt: articles.updatedAt,
  }).from(articles).leftJoin(articleCategories, eq(articleCategories.id, articles.categoryId))
    .orderBy(desc(sql`coalesce(${articles.publishedOn}, '9999-12-31')`), desc(articles.updatedAt));
  return rows.map((r) => {
    const state = articleStateLabel(r.status, r.publishedOn, today);
    return { ...r, state, scheduled: state === SCHEDULED_LABEL };
  });
}

export type ArticleEditor = { article: ArticleRow; modelIds: number[]; relatedIds: number[] };

export async function getArticleEditor(id: number): Promise<ArticleEditor | null> {
  const db = getDb();
  const article = await db.select().from(articles).where(eq(articles.id, id)).get();
  if (!article) return null;
  const [m, l] = await Promise.all([
    db.select({ id: articleModels.modelId }).from(articleModels).where(eq(articleModels.articleId, id)),
    db.select({ id: articleLinks.relatedId }).from(articleLinks).where(eq(articleLinks.articleId, id)),
  ]);
  return { article, modelIds: m.map((r) => r.id), relatedIds: l.map((r) => r.id) };
}

/** Choices for the "related articles" select (every article, any status). */
export async function listArticleOptions(): Promise<{ id: number; title: string; status: string; lang: string }[]> {
  return getDb().select({ id: articles.id, title: articles.title, status: articles.status, lang: articles.lang }).from(articles).orderBy(asc(articles.title));
}

/** Choices for the "related models" select. */
export async function listModelOptions(): Promise<{ id: number; name: string; status: string }[]> {
  return getDb().select({ id: models.id, name: models.name, status: models.status }).from(models).orderBy(asc(models.sort), asc(models.name));
}

// ---------------------------------------------------------------- writes

async function existingIds(table: typeof models | typeof articles, ids: number[]): Promise<Set<number>> {
  if (!ids.length) return new Set();
  return new Set((await getDb().select({ id: table.id }).from(table).where(inArray(table.id, ids))).map((r) => r.id));
}

/**
 * Creates (no `id`, `updatedAt` ignored) or updates an article. Only the fields present in `input`
 * change. The body is re-rendered on the server; a slug change of a published article adds a
 * redirect `/artikel/<old>/` → new. Publishing without a date uses today (WIB). Always bumps the
 * content version once.
 */
export async function saveArticle(input: ArticleInput, updatedAt: string | null): Promise<{ id: number; updatedAt: string }> {
  const db = getDb();
  const { id, body, modelIds, relatedIds, ...fields } = input;
  const current = id ? await db.select().from(articles).where(eq(articles.id, id)).get() : undefined;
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
      const taken = await db.select({ id: articles.id }).from(articles)
        .where(current ? and(eq(articles.slug, slug), ne(articles.id, current.id)) : eq(articles.slug, slug)).get();
      if (taken) errors.slug = SLUG_TAKEN;
    }
  }
  if (fields.categoryId != null && !(await db.select({ id: articleCategories.id }).from(articleCategories).where(eq(articleCategories.id, fields.categoryId)).get())) {
    errors.categoryId = INVALID_CHOICE;
  }
  if (modelIds?.length) {
    const found = await existingIds(models, modelIds);
    if (modelIds.some((m) => !found.has(m))) errors.modelIds = INVALID_CHOICE;
  }
  if (relatedIds?.length) {
    const found = await existingIds(articles, relatedIds);
    if (relatedIds.some((a) => !found.has(a) || a === current?.id)) errors.relatedIds = INVALID_CHOICE;
  }
  const lang = (fields.lang ?? current?.lang ?? 'id') as Lang;
  const translationOf = fields.translationOf !== undefined ? fields.translationOf : current?.translationOf ?? null;
  if (fields.lang !== undefined && !LANGS.includes(fields.lang)) errors.lang = LANG_INVALID;
  if (!errors.lang && current && lang !== current.lang && (await db.select({ id: articles.id }).from(articles).where(eq(articles.translationOf, current.id)).get())) {
    errors.lang = LANG_HAS_TRANSLATIONS;
  }
  if (LANGS.includes(lang) && translationOf != null) {
    const target = await db.select({ id: articles.id, lang: articles.lang }).from(articles).where(eq(articles.id, translationOf)).get();
    if (lang === 'id') errors.translationOf = TRANSLATION_ORIGINAL;
    else if (!target || target.lang !== 'id' || target.id === current?.id) errors.translationOf = TRANSLATION_TARGET;
    else {
      const twin = await db.select({ id: articles.id }).from(articles)
        .where(and(eq(articles.translationOf, translationOf), eq(articles.lang, lang), current ? ne(articles.id, current.id) : undefined)).get();
      if (twin) errors.translationOf = TRANSLATION_TAKEN;
    }
  }
  if (body) {
    const imageIds = [...new Set(richTextImageIds(body))];
    if (imageIds.length) {
      const found = new Set((await db.select({ id: media.id }).from(media).where(and(inArray(media.id, imageIds), eq(media.kind, 'image')))).map((r) => r.id));
      if (imageIds.some((m) => !found.has(m))) errors.body_json = BODY_IMAGE_MISSING;
    }
  }
  if (Object.keys(errors).length) throw new ValidationError(errors);
  await checkMedia({ coverMediaId: fields.coverMediaId, socialMediaId: fields.socialMediaId }, 'image');

  const values: Partial<typeof articles.$inferInsert> = {};
  for (const [k, v] of Object.entries(fields)) if (v !== undefined) (values as Record<string, unknown>)[k] = v;
  if (slug !== undefined) values.slug = slug;
  if (body) {
    values.bodyJson = JSON.stringify(body);
    values.bodyHtml = renderRichText(body);
  }
  const status = fields.status ?? current?.status ?? 'draft';
  const publishedOn = fields.publishedOn !== undefined ? fields.publishedOn : current?.publishedOn ?? null;
  if (status === 'published' && !publishedOn) values.publishedOn = jakartaDay();
  const next = nextTimestamp(current?.updatedAt);
  values.updatedAt = next;

  /** Replace-all of the related rows; `ref` is the id or, for a new article, a subquery for it. */
  const links = (ref: number | SQL) => {
    const articleId = ref as number; // drizzle accepts SQL in values/where; the cast only satisfies the column type
    const stmts: Query[] = [];
    if (modelIds) {
      stmts.push(db.delete(articleModels).where(eq(articleModels.articleId, articleId)));
      for (const m of modelIds) stmts.push(db.insert(articleModels).values({ articleId, modelId: m }));
    }
    if (relatedIds) {
      stmts.push(db.delete(articleLinks).where(eq(articleLinks.articleId, articleId)));
      for (const a of relatedIds) stmts.push(db.insert(articleLinks).values({ articleId, relatedId: a }));
    }
    return stmts;
  };

  if (current) {
    const follow: Query[] = [];
    const oldPath = langPath(current.lang as Lang, articlePath(current.slug));
    const newPath = langPath(lang, articlePath(slug ?? current.slug));
    // A slug or language change moves the public URL, so the old one must redirect.
    if (oldPath !== newPath) follow.push(...redirectStatements(oldPath, newPath, current.status === 'published'));
    follow.push(...links(current.id));
    const claim = toStmt(db.update(articles).set(values).where(and(eq(articles.id, current.id), eq(articles.updatedAt, current.updatedAt))));
    await commitGuarded('articles', current.id, current.updatedAt, next, claim, follow);
    await bumpContentVersion();
    return { id: current.id, updatedAt: next };
  }

  // New article: the insert, the redirect cleanup and the related rows commit together.
  const newId = sql`(SELECT id FROM articles WHERE slug = ${slug!})`;
  try {
    const [inserted] = await db.batch([
      db.insert(articles).values({ status: 'draft', ...values } as typeof articles.$inferInsert).returning({ id: articles.id }),
      ...redirectStatements(null, langPath(lang, articlePath(slug!)), false),
      ...links(newId),
    ] as unknown as [any, ...any[]]);
    await bumpContentVersion();
    return { id: (inserted as { id: number }[])[0].id, updatedAt: next };
  } catch (e) {
    if (isUniqueConstraint(e)) throw new ValidationError({ slug: SLUG_TAKEN });
    throw e;
  }
}

// ---------------------------------------------------------------- article categories

export type ArticleCategoryRow = typeof articleCategories.$inferSelect;

export async function listArticleCategoriesAdmin(): Promise<(ArticleCategoryRow & { articleCount: number })[]> {
  const rows = await getDb().select({
    category: articleCategories,
    articleCount: sql<number>`(SELECT COUNT(*) FROM articles WHERE articles.category_id = ${articleCategories.id})`,
  }).from(articleCategories).orderBy(asc(articleCategories.sort), asc(articleCategories.name));
  return rows.map((r) => ({ ...r.category, articleCount: Number(r.articleCount) }));
}

/** Creates (no `id`) or updates an article category. A slug change redirects the old category page. */
export async function saveArticleCategory(input: ArticleCategoryInput, updatedAt: string | null): Promise<{ id: number; updatedAt: string }> {
  const db = getDb();
  const current = input.id ? await db.select().from(articleCategories).where(eq(articleCategories.id, input.id)).get() : undefined;
  if (input.id && !current) throw new ValidationError({ _form: 'Kategori tidak ditemukan.' });
  if (current) assertFresh(current.updatedAt, updatedAt ?? '');
  const slug = input.slug || slugify(input.name);
  if (!slug) throw new ValidationError({ slug: 'Wajib diisi.' });
  if (!SLUG_RE.test(slug)) throw new ValidationError({ slug: SLUG_MESSAGE });
  const taken = await db.select({ id: articleCategories.id }).from(articleCategories)
    .where(current ? and(eq(articleCategories.slug, slug), ne(articleCategories.id, current.id)) : eq(articleCategories.slug, slug)).get();
  if (taken) throw new ValidationError({ slug: SLUG_TAKEN });
  const next = nextTimestamp(current?.updatedAt || null);
  const values = { name: input.name, slug, sort: input.sort, updatedAt: next };
  let id: number;
  if (current) {
    const claim = toStmt(db.update(articleCategories).set(values)
      .where(and(eq(articleCategories.id, current.id), eq(articleCategories.updatedAt, current.updatedAt))));
    await commitGuarded('article_categories', current.id, current.updatedAt, next, claim,
      slug !== current.slug ? redirectStatements(articleCategoryPath(current.slug), articleCategoryPath(slug), true) : []);
    id = current.id;
  } else {
    const [inserted] = await db.batch([
      db.insert(articleCategories).values(values).returning({ id: articleCategories.id }),
      ...redirectStatements(null, articleCategoryPath(slug), false),
    ] as unknown as [any, ...any[]]);
    id = (inserted as { id: number }[])[0].id;
  }
  await bumpContentVersion();
  return { id, updatedAt: next };
}

/** Deletes an unused article category. Blocked while articles use it. */
export async function deleteArticleCategory(id: number, updatedAt: string): Promise<void> {
  const db = getDb();
  const current = await db.select().from(articleCategories).where(eq(articleCategories.id, id)).get();
  if (!current) throw new ValidationError({ _form: 'Kategori tidak ditemukan.' });
  assertFresh(current.updatedAt, updatedAt);
  // Atomic with the usage check so a concurrent article insert cannot orphan a delete.
  const r = await env.DB.prepare(
    `DELETE FROM article_categories WHERE id = ? AND updated_at = ?
     AND NOT EXISTS (SELECT 1 FROM articles WHERE category_id = ?)`,
  ).bind(id, current.updatedAt, id).run();
  if (!r.meta.changes) {
    const now = await db.select().from(articleCategories).where(eq(articleCategories.id, id)).get();
    if (!now || now.updatedAt !== current.updatedAt) throw new ConflictError();
    const used = Number((await db.select({ n: sql<number>`COUNT(*)` }).from(articles).where(eq(articles.categoryId, id)).get())?.n ?? 0);
    if (used > 0) throw new ValidationError({ _form: ARTICLE_CATEGORY_IN_USE(used) });
    throw new ConflictError();
  }
  await bumpContentVersion();
}
