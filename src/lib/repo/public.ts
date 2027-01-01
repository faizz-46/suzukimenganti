// Read-side repository for the public site. Every function that can see unpublished records takes
// `preview`; preview includes draft/review records, draft prices and reference images.
import { and, asc, desc, eq, inArray, isNotNull, lte, gte, type SQL } from 'drizzle-orm';
import { env } from 'cloudflare:workers';
import {
  articleCategories, articleLinks, articleModels, articles, categories, colours, media, modelFeatures, modelMedia,
  models, prices, promotionModels, promotions, redirects, regions, settings, specRows, variants,
} from '../../db/schema';
import { getDb } from '../db';
import { jakartaDay, offerState } from '../domain';
import { isAltLang, type AltLang, type Lang } from '../i18n';
import { selectActivePrices, startingPrice as cheapest, type PriceRecord } from '../pricing';
import { imageVisible, isPublic } from '../publish';
import { extractToc, parseRichTextDoc, renderRichText, richTextImageIds, type TocItem } from '../richtext';

// ---------------------------------------------------------------- settings (Phase 05 JSON shapes)

export type Source = { url: string; checked?: string; label: string };
/** Images stored inside settings JSON keep the Phase 05 shape. */
export type SettingImage = {
  src: string; mobileSrc?: string; alt: string; width: number; height: number;
  rights: 'approved' | 'reference'; caption?: string; credit?: string;
};
export type Person = {
  name?: string; title?: string; introduction?: string; experience?: string; portrait?: SettingImage;
  source?: Source; contact?: string; visible: boolean;
};
export type Business = {
  displayName: string; dealerName: string; publicationAuthorized: boolean; contactLabel: string;
  authorizationSource?: Source; branding?: { emblem?: SettingImage; dealershipMark?: SettingImage };
  whatsapp?: { number: string; verified: boolean; source?: Source };
  profile?: Person;
  showroom?: { name: string; address: string; hours: string[]; mapUrl: string; phone?: string; source?: Source };
  heroes?: { desktop?: SettingImage; mobile?: SettingImage };
  serviceAreas: { name: string; source?: Source }[];
  socials: { label: string; url: string; source?: Source }[];
};
export type HomepageSections = Record<'catalogue' | 'funding' | 'promotions' | 'profile' | 'process' | 'articles' | 'faq' | 'contact', boolean>;
export type Homepage = {
  headline: string; description: string; caption?: string; primaryCta: string; secondaryCta: string; contactCta: string;
  desktop?: SettingImage; mobile?: SettingImage; featuredVehicles: string[]; featuredPromotion?: string;
  featuredArticles: string[]; sections: HomepageSections;
};
export type Seo = {
  title?: string; description?: string; domain?: string; social?: SettingImage; index: boolean;
  /** Non-Indonesian languages approved for indexing (after native review). */
  indexLanguages: AltLang[];
  analytics?: { provider?: string; measurementId?: string };
};
export type SiteSettings = { business: Business; homepage: Homepage; seo: Seo; profile: Person };

const SECTION_KEYS: (keyof HomepageSections)[] = ['catalogue', 'funding', 'promotions', 'profile', 'process', 'articles', 'faq', 'contact'];
const obj = (v: unknown): Record<string, any> => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, any> : {});

/** Legacy Phase 05 image blob, or a media-id reference from the admin. */
function settingMediaId(slot: unknown): number | null {
  if (typeof slot === 'number' && Number.isInteger(slot) && slot > 0) return slot;
  if (slot && typeof slot === 'object' && typeof (slot as { mediaId?: unknown }).mediaId === 'number') {
    const id = (slot as { mediaId: number }).mediaId;
    return Number.isInteger(id) && id > 0 ? id : null;
  }
  return null;
}

function settingImageFromMedia(m: MediaRow | undefined): SettingImage | undefined {
  if (!m || m.kind !== 'image') return undefined;
  const widths = [...(m.widths ?? [])].filter(w => Number.isInteger(w) && w > 0).sort((a, b) => a - b);
  if (!widths.length) return undefined;
  const largest = widths[widths.length - 1];
  return {
    src: mediaUrl(m.key, largest),
    alt: m.alt, width: m.width ?? largest, height: m.height ?? Math.round(largest * 9 / 16),
    rights: m.rights, ...(m.caption ? { caption: m.caption } : {}), ...(m.credit ? { credit: m.credit } : {}),
  };
}

/** Prefer a resolved media id; fall back to a legacy inline SettingImage blob from the seed. */
function resolveSettingImage(slot: unknown, byId: Map<number, MediaRow>): SettingImage | undefined {
  const id = settingMediaId(slot);
  if (id != null) return settingImageFromMedia(byId.get(id));
  if (slot && typeof slot === 'object' && typeof (slot as SettingImage).src === 'string') {
    const img = slot as SettingImage;
    if (img.src && img.width && img.height && (img.rights === 'approved' || img.rights === 'reference')) return img;
  }
  return undefined;
}

function normalizeSettings(raw: Map<string, unknown>, byId: Map<number, MediaRow> = new Map()): SiteSettings {
  const b = obj(raw.get('business'));
  const h = obj(raw.get('homepage'));
  const s = obj(raw.get('seo'));
  const p = obj(raw.get('profile'));
  const sections = obj(h.sections);
  const branding = obj(b.branding);
  const emblem = resolveSettingImage(b.emblemMediaId ?? branding.emblemMediaId ?? branding.emblem, byId);
  const dealershipMark = resolveSettingImage(b.dealershipMarkMediaId ?? branding.dealershipMarkMediaId ?? branding.dealershipMark, byId);
  const desktop = resolveSettingImage(h.desktopMediaId ?? h.desktop, byId);
  const mobile = resolveSettingImage(h.mobileMediaId ?? h.mobile, byId);
  const social = resolveSettingImage(s.socialMediaId ?? s.social, byId);
  const portrait = resolveSettingImage(p.portraitMediaId ?? p.portrait, byId);
  return {
    business: {
      ...b,
      displayName: b.displayName ?? 'Suzuki | Buana Indomobil Trada',
      dealerName: b.dealerName ?? 'Buana Indomobil Trada',
      publicationAuthorized: b.publicationAuthorized === true,
      contactLabel: b.contactLabel ?? 'Konsultasi WhatsApp',
      serviceAreas: Array.isArray(b.serviceAreas) ? b.serviceAreas : [],
      socials: Array.isArray(b.socials) ? b.socials : [],
      ...(emblem || dealershipMark ? { branding: { ...(emblem ? { emblem } : {}), ...(dealershipMark ? { dealershipMark } : {}) } } : {}),
    } as Business,
    homepage: {
      ...h,
      headline: h.headline ?? '', description: h.description ?? '',
      primaryCta: h.primaryCta ?? 'Jelajahi Mobil', secondaryCta: h.secondaryCta ?? 'Lihat Daftar Harga',
      contactCta: h.contactCta ?? 'Konsultasi via WhatsApp',
      featuredVehicles: Array.isArray(h.featuredVehicles) ? h.featuredVehicles : [],
      featuredArticles: Array.isArray(h.featuredArticles) ? h.featuredArticles : [],
      sections: Object.fromEntries(SECTION_KEYS.map(k => [k, sections[k] !== false])) as HomepageSections,
      ...(desktop ? { desktop } : {}), ...(mobile ? { mobile } : {}),
    } as Homepage,
    seo: {
      ...s, index: s.index === true, ...(social ? { social } : {}),
      indexLanguages: Array.isArray(s.indexLanguages) ? [...new Set(s.indexLanguages.filter(isAltLang))] : [],
    } as Seo,
    profile: { ...p, visible: p.visible === true, ...(portrait ? { portrait } : {}) } as Person,
  };
}

async function readSettings(keys: string[]) {
  const rows = await getDb().select({ key: settings.key, value: settings.value }).from(settings).where(inArray(settings.key, keys));
  return new Map(rows.map(r => [r.key, r.value]));
}

function collectSettingMediaIds(raw: Map<string, unknown>): number[] {
  const ids: number[] = [];
  const push = (v: unknown) => { const id = settingMediaId(v); if (id != null) ids.push(id); };
  const b = obj(raw.get('business'));
  const branding = obj(b.branding);
  const h = obj(raw.get('homepage'));
  const s = obj(raw.get('seo'));
  const p = obj(raw.get('profile'));
  push(b.emblemMediaId); push(b.dealershipMarkMediaId);
  push(branding.emblemMediaId); push(branding.dealershipMarkMediaId);
  push(h.desktopMediaId); push(h.mobileMediaId);
  push(s.socialMediaId); push(p.portraitMediaId);
  return ids;
}

export async function getSiteSettings(): Promise<SiteSettings> {
  const raw = await readSettings(['business', 'homepage', 'seo', 'profile']);
  const byId = await loadMedia(collectSettingMediaIds(raw));
  return normalizeSettings(raw, byId);
}

/** One query for what the middleware needs on every request. */
export async function getRequestSettings(): Promise<{ seo: Seo; contentVersion: number }> {
  const raw = await readSettings(['seo', 'content_version']);
  return { seo: normalizeSettings(raw).seo, contentVersion: Number(raw.get('content_version') ?? 0) || 0 };
}

export async function getContentVersion(): Promise<number> {
  const row = await env.DB.prepare("SELECT value FROM settings WHERE key = 'content_version'").first<{ value: unknown }>();
  return Number(row?.value ?? 0) || 0;
}

export async function bumpContentVersion(): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO settings (key, value) VALUES ('content_version', 1)
     ON CONFLICT(key) DO UPDATE SET value = CAST(value AS INTEGER) + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')`,
  ).run();
}

// ---------------------------------------------------------------- media

/** R2 object name of a PDF inside its `pdf/<id>/` prefix when the row has no `file_name` (older rows). */
export const PDF_FILE = 'file.pdf';

/** `/media/<key>` or, for an image prefix and a width, `/media/<key><width>.webp`. */
export const mediaUrl = (key: string, width?: number) => `/media/${key}${width ? `${width}.webp` : ''}`;

export type Img = {
  id: number; src: string; srcset: string; width: number; height: number; alt: string;
  caption?: string; credit?: string; rights: 'approved' | 'reference';
};
type MediaRow = typeof media.$inferSelect;

function toImg(m: MediaRow | undefined, preview: boolean): Img | undefined {
  if (!m || m.kind !== 'image' || !imageVisible(m, preview)) return undefined;
  const widths = [...(m.widths ?? [])].filter(w => Number.isInteger(w) && w > 0).sort((a, b) => a - b);
  if (!widths.length) return undefined;
  const largest = widths[widths.length - 1];
  const width = m.width ?? largest;
  const height = m.height ?? Math.round(largest * 9 / 16);
  return {
    id: m.id, src: mediaUrl(m.key, largest), srcset: widths.map(w => `${mediaUrl(m.key, w)} ${w}w`).join(', '),
    width, height, alt: m.alt, rights: m.rights,
    ...(m.caption ? { caption: m.caption } : {}), ...(m.credit ? { credit: m.credit } : {}),
  };
}

async function loadMedia(ids: (number | null | undefined)[]) {
  const wanted = [...new Set(ids.filter((id): id is number => typeof id === 'number'))];
  if (!wanted.length) return new Map<number, MediaRow>();
  const rows = await getDb().select().from(media).where(inArray(media.id, wanted));
  return new Map(rows.map(r => [r.id, r]));
}

// ---------------------------------------------------------------- categories, prices

export type Category = { id: number; slug: string; name: string; description: string };

export async function listCategories(): Promise<Category[]> {
  return getDb().select({ id: categories.id, slug: categories.slug, name: categories.name, description: categories.description })
    .from(categories).orderBy(asc(categories.sort), asc(categories.name));
}

export type PriceRow = {
  id: number; modelId: number; modelSlug: string; model: string;
  variantId: number; variantCode: string; variant: string; transmission: string;
  regionId: number; regionSlug: string; region: string;
  idr: number; effective: string; expires: string | null; terms: string | null;
  sourceUrl: string | null; sourceLabel: string | null;
};

async function loadPrices(opts: { today: string; preview: boolean; modelIds?: number[] }): Promise<PriceRow[]> {
  if (opts.modelIds && !opts.modelIds.length) return [];
  const where: SQL[] = [];
  if (opts.modelIds) where.push(inArray(prices.modelId, opts.modelIds));
  if (!opts.preview) where.push(eq(prices.status, 'verified'), eq(models.status, 'published'));
  const rows = await getDb().select({
    id: prices.id, modelId: prices.modelId, modelSlug: models.slug, model: models.name,
    variantId: prices.variantId, variantCode: variants.code, variant: variants.name, transmission: variants.transmission,
    regionId: prices.regionId, regionSlug: regions.slug, region: regions.name,
    idr: prices.idr, effective: prices.effective, expires: prices.expires, status: prices.status,
    terms: prices.terms, sourceUrl: prices.sourceUrl, sourceLabel: prices.sourceLabel,
  }).from(prices)
    .innerJoin(models, eq(models.id, prices.modelId))
    .innerJoin(variants, and(eq(variants.id, prices.variantId), eq(variants.modelId, prices.modelId)))
    .innerJoin(regions, eq(regions.id, prices.regionId))
    .where(where.length ? and(...where) : undefined);
  // In preview a draft price is shown as if it were verified, so admins can check it before publishing.
  const records: PriceRecord[] = rows.map(r => ({ ...r, status: opts.preview || r.status === 'verified' ? 'verified' : 'draft' }));
  const active = new Set(selectActivePrices(records, opts.today).map(r => r.id));
  return rows.filter(r => active.has(r.id))
    .map(({ status: _status, ...r }) => r)
    .sort((a, b) => a.model.localeCompare(b.model, 'id') || a.idr - b.idr || a.variant.localeCompare(b.variant, 'id'));
}

const startingFrom = (rows: PriceRow[], modelId: number) => {
  const best = cheapest(rows.map(r => ({ ...r, status: 'verified' as const })), modelId);
  return best ? rows.find(r => r.id === best.id) : undefined;
};

export async function listPriceRows({ today, preview }: { today: string; preview: boolean }): Promise<PriceRow[]> {
  return loadPrices({ today, preview });
}

// ---------------------------------------------------------------- models

export type ModelCard = {
  id: number; slug: string; name: string; tagline: string | null; summary: string | null; inquiry: string | null;
  featured: boolean; status: string; updatedAt: string; category: { slug: string; name: string }; hero?: Img; startingPrice?: PriceRow;
  variants: { id: number; code: string; name: string }[];
};

export async function listModels(
  { categorySlug, preview, today = jakartaDay() }: { categorySlug?: string; preview: boolean; today?: string },
): Promise<ModelCard[]> {
  const db = getDb();
  const where: SQL[] = [];
  if (!preview) where.push(eq(models.status, 'published'));
  if (categorySlug) where.push(eq(categories.slug, categorySlug));
  const rows = await db.select({
    id: models.id, slug: models.slug, name: models.name, tagline: models.tagline, summary: models.summary,
    inquiry: models.inquiry, featured: models.featured, status: models.status, updatedAt: models.updatedAt, heroMediaId: models.heroMediaId,
    sort: models.sort, categorySlug: categories.slug, categoryName: categories.name,
  }).from(models).innerJoin(categories, eq(categories.id, models.categoryId))
    .where(where.length ? and(...where) : undefined)
    .orderBy(asc(categories.sort), asc(models.sort), asc(models.name));
  if (!rows.length) return [];
  const ids = rows.map(r => r.id);
  const [variantRows, mediaById, priceRows] = await Promise.all([
    db.select({ id: variants.id, modelId: variants.modelId, code: variants.code, name: variants.name })
      .from(variants).where(inArray(variants.modelId, ids)).orderBy(asc(variants.sort), asc(variants.id)),
    loadMedia(rows.map(r => r.heroMediaId)),
    loadPrices({ today, preview, modelIds: ids }),
  ]);
  return rows.map(r => ({
    id: r.id, slug: r.slug, name: r.name, tagline: r.tagline, summary: r.summary, inquiry: r.inquiry,
    featured: r.featured === 1, status: r.status, updatedAt: r.updatedAt, category: { slug: r.categorySlug, name: r.categoryName },
    hero: toImg(mediaById.get(r.heroMediaId ?? -1), preview),
    startingPrice: startingFrom(priceRows, r.id),
    variants: variantRows.filter(v => v.modelId === r.id).map(({ id, code, name }) => ({ id, code, name })),
  }));
}

export type Variant = {
  id: number; code: string; name: string; grade: string; transmission: 'MT' | 'AT' | 'CVT'; tone: 'single' | 'two';
  features: { label: string; value: string }[];
};
export type Colour = { name: string; hex1: string; hex2: string | null; image?: Img; variantCodes: string[] };
export type SpecGroup = { group: string; rows: { label: string; value: string; perVariant?: Record<string, string> }[] };
export type Feature = { title: string; description: string; image?: Img; variantCodes: string[] | null; appliesTo?: string };
export type ArticleSummary = {
  id: number; slug: string; title: string; summary: string | null; status: string; lang: Lang; translationOf: number | null;
  category?: { slug: string; name: string }; cover?: Img; publishedOn: string | null; revisedOn: string | null;
};
export type ModelPage = {
  id: number; slug: string; name: string; status: string; tagline: string | null; summary: string | null; overview: string | null;
  availability: string | null; inquiry: string | null; seoTitle: string | null; metaDescription: string | null; videoUrl: string | null;
  source?: { url: string; label: string; checked: string | null };
  category: { slug: string; name: string };
  hero?: Img; heroMobile?: Img; exterior: Img[]; interior: Img[];
  brochure?: { href: string };
  variants: Variant[]; colours: Colour[]; specGroups: SpecGroup[];
  features: { safety: Feature[]; engine: Feature[]; accessory: Feature[] };
  prices: PriceRow[]; startingPrice?: PriceRow; relatedArticles: ArticleSummary[];
};

const SPEC_GROUP_ORDER = ['Mesin', 'Dimensi', 'Sasis & Suspensi', 'Kapasitas', 'Fitur'];

/** "(SGX & GX Only)" when a feature applies to some, not all, types. */
function appliesTo(codes: string[] | null, all: Variant[]): string | undefined {
  if (!codes?.length || all.every(v => codes.includes(v.code))) return undefined;
  const grades = [...new Set(all.filter(v => codes.includes(v.code)).map(v => v.grade))];
  return grades.length ? `(${grades.join(' & ')} Only)` : undefined;
}

export async function getModelPage(
  slug: string, { preview, today = jakartaDay() }: { preview: boolean; today?: string },
): Promise<ModelPage | null> {
  const db = getDb();
  const [m] = await db.select({ model: models, categorySlug: categories.slug, categoryName: categories.name })
    .from(models).innerJoin(categories, eq(categories.id, models.categoryId))
    .where(preview ? eq(models.slug, slug) : and(eq(models.slug, slug), eq(models.status, 'published'))).limit(1);
  if (!m) return null;
  const model = m.model;
  const [gallery, variantRows, colourRows, specs, features, priceRows, related] = await Promise.all([
    db.select().from(modelMedia).where(eq(modelMedia.modelId, model.id)).orderBy(asc(modelMedia.sort), asc(modelMedia.id)),
    db.select().from(variants).where(eq(variants.modelId, model.id)).orderBy(asc(variants.sort), asc(variants.id)),
    db.select().from(colours).where(eq(colours.modelId, model.id)).orderBy(asc(colours.sort), asc(colours.id)),
    db.select().from(specRows).where(eq(specRows.modelId, model.id)).orderBy(asc(specRows.sort), asc(specRows.id)),
    db.select().from(modelFeatures).where(eq(modelFeatures.modelId, model.id)).orderBy(asc(modelFeatures.sort), asc(modelFeatures.id)),
    loadPrices({ today, preview, modelIds: [model.id] }),
    articleSummaries({ today, preview, where: [inArray(articles.id,
      db.select({ id: articleModels.articleId }).from(articleModels).where(eq(articleModels.modelId, model.id)))], limit: 3 }),
  ]);
  const mediaById = await loadMedia([
    model.heroMediaId, model.heroMobileMediaId, model.brochureMediaId,
    ...gallery.map(g => g.mediaId), ...colourRows.map(c => c.mediaId), ...features.map(f => f.mediaId),
  ]);
  const img = (id: number | null) => toImg(id == null ? undefined : mediaById.get(id), preview);
  const typed: Variant[] = variantRows.map(v => ({
    id: v.id, code: v.code, name: v.name, grade: v.grade, transmission: v.transmission, tone: v.tone, features: v.features ?? [],
  }));
  const photos = (kind: 'exterior' | 'interior') => gallery.filter(g => g.kind === kind).flatMap(g => {
    const i = img(g.mediaId);
    return i ? [{ ...i, ...(g.caption ? { caption: g.caption } : {}) }] : [];
  });

  const groups = new Map<string, SpecGroup>();
  for (const r of specs) {
    const group = groups.get(r.groupName) ?? { group: r.groupName, rows: [] };
    group.rows.push({ label: r.label, value: r.value, ...(r.perVariant && Object.keys(r.perVariant).length ? { perVariant: r.perVariant } : {}) });
    groups.set(r.groupName, group);
  }
  const rank = (g: string) => (SPEC_GROUP_ORDER.indexOf(g) + 1 || SPEC_GROUP_ORDER.length + 1);
  const specGroups = [...groups.values()].sort((a, b) => rank(a.group) - rank(b.group));

  const byKind = (kind: 'safety' | 'engine' | 'accessory'): Feature[] => features.filter(f => f.kind === kind).map(f => ({
    title: f.title, description: f.description, variantCodes: f.variantCodes ?? null,
    ...(img(f.mediaId) ? { image: img(f.mediaId) } : {}),
    ...(appliesTo(f.variantCodes ?? null, typed) ? { appliesTo: appliesTo(f.variantCodes ?? null, typed) } : {}),
  }));

  const brochureMedia = model.brochureMediaId == null ? undefined : mediaById.get(model.brochureMediaId);
  const brochure = model.brochureAuthorized === 1 && brochureMedia?.kind === 'pdf' && imageVisible(brochureMedia, preview)
    ? { href: mediaUrl(`${brochureMedia.key}${brochureMedia.fileName ?? PDF_FILE}`) } : undefined;

  return {
    id: model.id, slug: model.slug, name: model.name, status: model.status, tagline: model.tagline, summary: model.summary,
    overview: model.overview, availability: model.availability, inquiry: model.inquiry, seoTitle: model.seoTitle,
    metaDescription: model.metaDescription, videoUrl: model.videoUrl,
    ...(model.sourceUrl ? { source: { url: model.sourceUrl, label: model.sourceLabel ?? 'Sumber', checked: model.sourceChecked } } : {}),
    category: { slug: m.categorySlug, name: m.categoryName },
    hero: img(model.heroMediaId), heroMobile: img(model.heroMobileMediaId),
    exterior: photos('exterior'), interior: photos('interior'),
    ...(brochure ? { brochure } : {}),
    variants: typed,
    colours: colourRows.map(c => ({
      name: c.name, hex1: c.hex1, hex2: c.hex2, variantCodes: c.variantCodes ?? [], ...(img(c.mediaId) ? { image: img(c.mediaId) } : {}),
    })),
    specGroups,
    features: { safety: byKind('safety'), engine: byKind('engine'), accessory: byKind('accessory') },
    prices: priceRows, startingPrice: startingFrom(priceRows, model.id), relatedArticles: related,
  };
}

// ---------------------------------------------------------------- articles

const liveArticle = (today: string) =>
  and(eq(articles.status, 'published'), isNotNull(articles.publishedOn), lte(articles.publishedOn, today))!;

async function articleSummaries(
  { today, preview, where = [], limit, lang = 'id' }: { today: string; preview: boolean; where?: SQL[]; limit?: number; lang?: Lang | 'all' },
): Promise<ArticleSummary[]> {
  const conditions = [...where, ...(lang === 'all' ? [] : [eq(articles.lang, lang)]), ...(preview ? [] : [liveArticle(today)])];
  const query = getDb().select({
    id: articles.id, slug: articles.slug, title: articles.title, summary: articles.summary, status: articles.status,
    lang: articles.lang, translationOf: articles.translationOf,
    coverMediaId: articles.coverMediaId, publishedOn: articles.publishedOn, revisedOn: articles.revisedOn,
    categorySlug: articleCategories.slug, categoryName: articleCategories.name,
  }).from(articles).leftJoin(articleCategories, eq(articleCategories.id, articles.categoryId))
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(desc(articles.publishedOn), asc(articles.slug));
  const rows = limit ? await query.limit(limit) : await query;
  const mediaById = await loadMedia(rows.map(r => r.coverMediaId));
  return rows.map(r => ({
    id: r.id, slug: r.slug, title: r.title, summary: r.summary, status: r.status,
    lang: r.lang as Lang, translationOf: r.translationOf,
    publishedOn: r.publishedOn, revisedOn: r.revisedOn,
    ...(r.categorySlug ? { category: { slug: r.categorySlug, name: r.categoryName! } } : {}),
    ...(r.coverMediaId != null && toImg(mediaById.get(r.coverMediaId), preview) ? { cover: toImg(mediaById.get(r.coverMediaId), preview) } : {}),
  }));
}

export async function listArticles(
  { today, preview, categorySlug, lang }: { today: string; preview: boolean; categorySlug?: string; lang?: Lang | 'all' },
): Promise<ArticleSummary[]> {
  return articleSummaries({ today, preview, lang, where: categorySlug ? [eq(articleCategories.slug, categorySlug)] : [] });
}

export async function listArticleCategories(): Promise<{ id: number; slug: string; name: string }[]> {
  return getDb().select({ id: articleCategories.id, slug: articleCategories.slug, name: articleCategories.name })
    .from(articleCategories).orderBy(asc(articleCategories.sort), asc(articleCategories.name));
}

export type ArticlePage = ArticleSummary & {
  bodyHtml: string; toc: TocItem[]; author: string | null; seoTitle: string | null; metaDescription: string | null; inquiry: string | null;
  sources: { url: string; label: string }[]; social?: Img;
  relatedModels: { slug: string; name: string }[]; relatedArticles: ArticleSummary[];
};

export async function getArticle(slug: string, { today, preview, lang = 'id' }: { today: string; preview: boolean; lang?: Lang }): Promise<ArticlePage | null> {
  const db = getDb();
  const [summary] = await articleSummaries({ today, preview, lang, where: [eq(articles.slug, slug)], limit: 1 });
  if (!summary) return null;
  const [[row], modelRows, related] = await Promise.all([
    db.select().from(articles).where(eq(articles.id, summary.id)).limit(1),
    db.select({ slug: models.slug, name: models.name }).from(articleModels)
      .innerJoin(models, eq(models.id, articleModels.modelId))
      .where(preview ? eq(articleModels.articleId, summary.id) : and(eq(articleModels.articleId, summary.id), eq(models.status, 'published')))
      .orderBy(asc(models.sort), asc(models.name)),
    articleSummaries({ today, preview, lang, where: [inArray(articles.id,
      db.select({ id: articleLinks.relatedId }).from(articleLinks).where(eq(articleLinks.articleId, summary.id)))] }),
  ]);
  const social = row.socialMediaId == null ? undefined : toImg((await loadMedia([row.socialMediaId])).get(row.socialMediaId), preview);
  const parsed = row.bodyJson ? parseRichTextDoc(row.bodyJson) : null;
  const body = parsed?.ok ? parsed.doc : null;
  let bodyHtml = row.bodyHtml ?? '';
  // Inline images: the public page shows only approved media (previews also show reference media).
  const imageIds = body ? richTextImageIds(body) : [];
  if (body && imageIds.length) {
    const found = await loadMedia(imageIds);
    const visible = (id: number) => { const m = found.get(id); return !!m && m.kind === 'image' && imageVisible(m, preview); };
    if (!imageIds.every(visible)) bodyHtml = renderRichText(body, { imageAllowed: visible });
  }
  return {
    ...summary, bodyHtml, toc: body ? extractToc(body) : [], author: row.author, seoTitle: row.seoTitle, metaDescription: row.metaDescription,
    inquiry: row.inquiry, sources: row.sources ?? [], ...(social ? { social } : {}), relatedModels: modelRows, relatedArticles: related,
  };
}

// ---------------------------------------------------------------- promotions

export type Promotion = {
  id: number; slug: string; title: string; description: string | null; artwork?: Img;
  starts: string | null; expires: string | null; terms: string[]; status: string;
  sourceUrl: string | null; sourceLabel: string | null; inquiry: string | null; models: { slug: string; name: string }[];
};

async function loadPromotions(where: SQL, preview: boolean): Promise<Promotion[]> {
  const db = getDb();
  const rows = await db.select().from(promotions).where(where).orderBy(asc(promotions.expires), asc(promotions.slug));
  if (!rows.length) return [];
  const ids = rows.map(r => r.id);
  const [links, mediaById] = await Promise.all([
    db.select({ promotionId: promotionModels.promotionId, slug: models.slug, name: models.name, status: models.status })
      .from(promotionModels).innerJoin(models, eq(models.id, promotionModels.modelId))
      .where(inArray(promotionModels.promotionId, ids)).orderBy(asc(models.sort), asc(models.name)),
    loadMedia(rows.map(r => r.artworkMediaId)),
  ]);
  return rows.map(r => {
    const artwork = r.artworkMediaId == null ? undefined : toImg(mediaById.get(r.artworkMediaId), preview);
    return {
      id: r.id, slug: r.slug, title: r.title, description: r.description, starts: r.starts, expires: r.expires,
      terms: r.terms ?? [], status: r.status, sourceUrl: r.sourceUrl, sourceLabel: r.sourceLabel, inquiry: r.inquiry,
      ...(artwork ? { artwork } : {}),
      models: links.filter(l => l.promotionId === r.id && (preview || isPublic(l.status))).map(({ slug, name }) => ({ slug, name })),
    };
  });
}

/** Published promotions whose inclusive WIB period contains `today`. */
export async function listActivePromotions(today: string): Promise<Promotion[]> {
  return loadPromotions(and(
    eq(promotions.status, 'published'), isNotNull(promotions.starts), isNotNull(promotions.expires),
    lte(promotions.starts, today), gte(promotions.expires, today),
  )!, false);
}

/** Public: published, dated, and already started (expired ones stay reachable and say so). */
export async function getPromotion(
  slug: string, { preview, today = jakartaDay() }: { preview: boolean; today?: string },
): Promise<Promotion | null> {
  const [promotion] = await loadPromotions(eq(promotions.slug, slug), preview);
  if (!promotion) return null;
  if (preview) return promotion;
  const state = offerState(promotion.starts ?? undefined, promotion.expires ?? undefined, today);
  return isPublic(promotion.status) && (state === 'active' || state === 'expired') ? promotion : null;
}

// ---------------------------------------------------------------- redirects

export async function findRedirect(path: string): Promise<string | null> {
  const candidates = [...new Set([path, path.endsWith('/') ? path.slice(0, -1) : `${path}/`])].filter(Boolean);
  const rows = await getDb().select({ from: redirects.fromPath, to: redirects.toPath }).from(redirects)
    .where(inArray(redirects.fromPath, candidates));
  const to = (rows.find(r => r.from === path) ?? rows[0])?.to;
  // Only same-site absolute paths; never an open redirect.
  return to && /^\/(?![/\\])/.test(to) && to !== path ? to : null;
}
