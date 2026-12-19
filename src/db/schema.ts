import { sql } from 'drizzle-orm';
import { type AnySQLiteColumn, index, integer, primaryKey, sqliteTable, text, unique } from 'drizzle-orm/sqlite-core';

const now = sql`(strftime('%Y-%m-%dT%H:%M:%fZ','now'))`;
const id = () => integer('id').primaryKey({ autoIncrement: true });
const createdAt = () => text('created_at').notNull().default(now);
const updatedAt = () => text('updated_at').notNull().default(now);

export const admins = sqliteTable('admins', {
  id: id(),
  email: text('email').notNull().unique(),
  name: text('name').notNull(),
  passwordHash: text('password_hash').notNull(),
  passwordSalt: text('password_salt').notNull(),
  passwordIterations: integer('password_iterations').notNull(),
  mustChangePassword: integer('must_change_password').notNull().default(1),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const sessions = sqliteTable('sessions', {
  tokenHash: text('token_hash').primaryKey(),
  adminId: integer('admin_id').notNull().references(() => admins.id, { onDelete: 'cascade' }),
  expiresAt: text('expires_at').notNull(),
  createdAt: createdAt(),
});

/** key is `email:<lowercased email>` or `ip:<ip>` */
export const loginAttempts = sqliteTable('login_attempts', {
  key: text('key').primaryKey(),
  count: integer('count').notNull().default(0),
  windowStart: text('window_start').notNull(),
});

export const media = sqliteTable('media', {
  id: id(),
  key: text('key').notNull().unique(),
  kind: text('kind', { enum: ['image', 'pdf'] }).notNull(),
  alt: text('alt').notNull().default(''),
  width: integer('width'),
  height: integer('height'),
  widths: text('widths', { mode: 'json' }).$type<number[]>().notNull().default(sql`'[]'`),
  rights: text('rights', { enum: ['reference', 'approved'] }).notNull().default('reference'),
  caption: text('caption'),
  credit: text('credit'),
  bytes: integer('bytes').notNull().default(0),
  /** PDFs only: the R2 object name inside the `pdf/<id>/` prefix (slugified upload name). */
  fileName: text('file_name'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const categories = sqliteTable('categories', {
  id: id(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  sort: integer('sort').notNull().default(0),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const models = sqliteTable('models', {
  id: id(),
  slug: text('slug').notNull().unique(),
  categoryId: integer('category_id').notNull().references(() => categories.id, { onDelete: 'restrict' }),
  name: text('name').notNull(),
  status: text('status').notNull().default('draft'),
  sort: integer('sort').notNull().default(0),
  featured: integer('featured').notNull().default(0),
  tagline: text('tagline'),
  summary: text('summary'),
  overview: text('overview'),
  heroMediaId: integer('hero_media_id').references(() => media.id),
  heroMobileMediaId: integer('hero_mobile_media_id').references(() => media.id),
  brochureMediaId: integer('brochure_media_id').references(() => media.id),
  brochureAuthorized: integer('brochure_authorized').notNull().default(0),
  videoUrl: text('video_url'),
  seoTitle: text('seo_title'),
  metaDescription: text('meta_description'),
  inquiry: text('inquiry'),
  availability: text('availability'),
  sourceUrl: text('source_url'),
  sourceLabel: text('source_label'),
  sourceChecked: text('source_checked'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const modelMedia = sqliteTable('model_media', {
  id: id(),
  modelId: integer('model_id').notNull().references(() => models.id, { onDelete: 'cascade' }),
  mediaId: integer('media_id').notNull().references(() => media.id),
  kind: text('kind', { enum: ['exterior', 'interior'] }).notNull(),
  caption: text('caption'),
  sort: integer('sort').notNull().default(0),
});

export const variants = sqliteTable(
  'variants',
  {
    id: id(),
    modelId: integer('model_id').notNull().references(() => models.id, { onDelete: 'cascade' }),
    code: text('code').notNull(),
    name: text('name').notNull(),
    grade: text('grade').notNull(),
    transmission: text('transmission', { enum: ['MT', 'AT', 'CVT'] }).notNull(),
    tone: text('tone', { enum: ['single', 'two'] }).notNull().default('single'),
    features: text('features', { mode: 'json' }).$type<{ label: string; value: string }[]>().notNull().default(sql`'[]'`),
    sort: integer('sort').notNull().default(0),
  },
  (t) => [unique('variants_model_code_unique').on(t.modelId, t.code)],
);

export const colours = sqliteTable('colours', {
  id: id(),
  modelId: integer('model_id').notNull().references(() => models.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  hex1: text('hex1').notNull(),
  hex2: text('hex2'),
  mediaId: integer('media_id').references(() => media.id),
  variantCodes: text('variant_codes', { mode: 'json' }).$type<string[]>().notNull().default(sql`'[]'`),
  sort: integer('sort').notNull().default(0),
});

export const specRows = sqliteTable('spec_rows', {
  id: id(),
  modelId: integer('model_id').notNull().references(() => models.id, { onDelete: 'cascade' }),
  groupName: text('group_name').notNull(),
  label: text('label').notNull(),
  value: text('value').notNull(),
  perVariant: text('per_variant', { mode: 'json' }).$type<Record<string, string> | null>(),
  sort: integer('sort').notNull().default(0),
});

export const modelFeatures = sqliteTable('model_features', {
  id: id(),
  modelId: integer('model_id').notNull().references(() => models.id, { onDelete: 'cascade' }),
  kind: text('kind', { enum: ['safety', 'engine', 'accessory'] }).notNull(),
  title: text('title').notNull(),
  description: text('description').notNull().default(''),
  mediaId: integer('media_id').references(() => media.id),
  variantCodes: text('variant_codes', { mode: 'json' }).$type<string[] | null>(),
  sort: integer('sort').notNull().default(0),
});

export const regions = sqliteTable('regions', {
  id: id(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  sort: integer('sort').notNull().default(0),
});

export const prices = sqliteTable(
  'prices',
  {
    id: id(),
    modelId: integer('model_id').notNull().references(() => models.id),
    variantId: integer('variant_id').notNull().references(() => variants.id, { onDelete: 'restrict' }),
    regionId: integer('region_id').notNull().references(() => regions.id, { onDelete: 'restrict' }),
    idr: integer('idr').notNull(),
    effective: text('effective').notNull(),
    expires: text('expires'),
    status: text('status').notNull().default('draft'),
    sourceUrl: text('source_url'),
    sourceLabel: text('source_label'),
    terms: text('terms'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('prices_model_idx').on(t.modelId), index('prices_variant_idx').on(t.variantId)],
);

export const articleCategories = sqliteTable('article_categories', {
  id: id(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  sort: integer('sort').notNull().default(0),
  /** Added later (ALTER TABLE needs a constant default); the admin repository always sets it. */
  updatedAt: text('updated_at').notNull().default(''),
});

export const articles = sqliteTable('articles', {
  id: id(),
  slug: text('slug').notNull().unique(),
  categoryId: integer('category_id').references(() => articleCategories.id),
  title: text('title').notNull(),
  summary: text('summary'),
  bodyJson: text('body_json'),
  bodyHtml: text('body_html'),
  coverMediaId: integer('cover_media_id').references(() => media.id),
  socialMediaId: integer('social_media_id').references(() => media.id),
  author: text('author'),
  publishedOn: text('published_on'),
  revisedOn: text('revised_on'),
  status: text('status').notNull().default('draft'),
  /** 'id' | 'en' | 'jv'. Translations point at the Indonesian original via translationOf. */
  lang: text('lang').notNull().default('id'),
  translationOf: integer('translation_of').references((): AnySQLiteColumn => articles.id, { onDelete: 'set null' }),
  seoTitle: text('seo_title'),
  metaDescription: text('meta_description'),
  sources: text('sources', { mode: 'json' }).$type<{ url: string; label: string }[]>().notNull().default(sql`'[]'`),
  inquiry: text('inquiry'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const articleModels = sqliteTable(
  'article_models',
  {
    articleId: integer('article_id').notNull().references(() => articles.id, { onDelete: 'cascade' }),
    modelId: integer('model_id').notNull().references(() => models.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.articleId, t.modelId] })],
);

export const articleLinks = sqliteTable(
  'article_links',
  {
    articleId: integer('article_id').notNull().references(() => articles.id, { onDelete: 'cascade' }),
    relatedId: integer('related_id').notNull().references(() => articles.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.articleId, t.relatedId] })],
);

export const promotions = sqliteTable('promotions', {
  id: id(),
  slug: text('slug').notNull().unique(),
  title: text('title').notNull(),
  description: text('description'),
  artworkMediaId: integer('artwork_media_id').references(() => media.id),
  starts: text('starts'),
  expires: text('expires'),
  terms: text('terms', { mode: 'json' }).$type<string[]>().notNull().default(sql`'[]'`),
  status: text('status').notNull().default('draft'),
  sourceUrl: text('source_url'),
  sourceLabel: text('source_label'),
  inquiry: text('inquiry'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const promotionModels = sqliteTable(
  'promotion_models',
  {
    promotionId: integer('promotion_id').notNull().references(() => promotions.id, { onDelete: 'cascade' }),
    modelId: integer('model_id').notNull().references(() => models.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.promotionId, t.modelId] })],
);

/** keys: business, homepage, seo, profile, content_version */
export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value', { mode: 'json' }).$type<unknown>().notNull(),
  updatedAt: updatedAt(),
});

export const redirects = sqliteTable('redirects', {
  fromPath: text('from_path').primaryKey(),
  toPath: text('to_path').notNull(),
  createdAt: createdAt(),
});
