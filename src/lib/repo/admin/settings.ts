// Admin repository for site settings (business, homepage, seo, profile).
// Image fields are stored as media ids so unused-media deletion can count them.
import { env } from 'cloudflare:workers';
import { z } from 'astro/zod';
import { eq } from 'drizzle-orm';
import { getDb } from '../../db';
import { settings } from '../../../db/schema';
import { assertFresh, ConflictError } from '../../forms';
import { bumpContentVersion, getSiteSettings, type Business, type Homepage, type Person, type Seo } from '../public';
import { checkbox, httpUrl, optId, optText, text } from './common';
import { checkMedia } from './guarded';

export const INDEX_DOMAIN_MESSAGE = 'Isi domain kanonis HTTPS terlebih dahulu.';

const str = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : String(v));

const sourceSchema = z.object({
  url: httpUrl,
  label: optText(120),
  checked: optText(20),
}).transform((s) => (s.url ? { url: s.url, label: s.label ?? 'Sumber', ...(s.checked ? { checked: s.checked } : {}) } : undefined));

export const seoSchema = z.object({
  title: optText(120),
  description: optText(400),
  domain: httpUrl,
  socialMediaId: optId,
  index: checkbox,
  // English / Javanese pages stay noindex until the owner approves each language after native review.
  indexEn: checkbox,
  indexJv: checkbox,
  analyticsProvider: optText(80),
  analyticsId: optText(80),
}).superRefine((data, ctx) => {
  if (data.index && !data.domain) {
    ctx.addIssue({ code: 'custom', path: ['index'], message: INDEX_DOMAIN_MESSAGE });
  }
  if (data.domain) {
    try {
      const u = new URL(data.domain);
      if (u.protocol !== 'https:') {
        ctx.addIssue({ code: 'custom', path: ['domain'], message: 'Domain harus diawali https://.' });
      }
    } catch {
      ctx.addIssue({ code: 'custom', path: ['domain'], message: 'Domain tidak valid.' });
    }
  }
});

export const homepageSchema = z.object({
  headline: text(200),
  description: text(600),
  caption: optText(200),
  primaryCta: text(80),
  secondaryCta: text(80),
  contactCta: text(80),
  desktopMediaId: optId,
  mobileMediaId: optId,
  featuredVehicles: z.preprocess(
    (v) => (v == null || v === '' ? [] : Array.isArray(v) ? v : [v]),
    z.array(z.string().trim().max(80)).max(3, 'Pilih paling banyak 3 mobil.'),
  ),
  featuredPromotion: optText(80),
  featuredArticles: z.preprocess(
    (v) => (v == null || v === '' ? [] : Array.isArray(v) ? v : [v]),
    z.array(z.string().trim().max(80)),
  ),
  sectionCatalogue: checkbox,
  sectionFunding: checkbox,
  sectionPromotions: checkbox,
  sectionProfile: checkbox,
  sectionProcess: checkbox,
  sectionArticles: checkbox,
  sectionFaq: checkbox,
  sectionContact: checkbox,
});

export const profileSchema = z.object({
  visible: checkbox,
  name: optText(120),
  title: optText(120),
  introduction: optText(2000),
  experience: optText(2000),
  contact: optText(200),
  portraitMediaId: optId,
  sourceUrl: httpUrl,
  sourceLabel: optText(120),
  sourceChecked: optText(20),
});

export const businessSchema = z.object({
  displayName: text(160),
  dealerName: text(120),
  contactLabel: text(80),
  publicationAuthorized: checkbox,
  authorizationUrl: httpUrl,
  authorizationLabel: optText(120),
  emblemMediaId: optId,
  dealershipMarkMediaId: optId,
  showroomName: optText(160),
  showroomAddress: optText(500),
  showroomHours: z.preprocess(
    (v) => (typeof v === 'string' ? v.split('\n').map((l) => l.trim()).filter(Boolean) : Array.isArray(v) ? v : []),
    z.array(z.string().max(200)).max(20),
  ),
  showroomMapUrl: httpUrl,
  showroomPhone: optText(40),
  whatsappNumber: z.preprocess(str, z.string().trim().max(20)
    .refine((v) => v === '' || /^[1-9]\d{7,14}$/.test(v), 'Gunakan 8–15 digit tanpa tanda tambah.')).transform((v) => v || ''),
  whatsappVerified: checkbox,
  whatsappSourceUrl: httpUrl,
  whatsappSourceLabel: optText(120),
});

export type SettingsKey = 'business' | 'homepage' | 'seo' | 'profile';

export async function getSettingsMeta(key: SettingsKey): Promise<{ updatedAt: string }> {
  const row = await getDb().select({ updatedAt: settings.updatedAt }).from(settings).where(eq(settings.key, key)).get();
  return { updatedAt: row?.updatedAt ?? '' };
}

/** Flattened editor values for the four settings screens. */
export async function getSettingsEditor(): Promise<{
  business: Business & { emblemMediaId: number | null; dealershipMarkMediaId: number | null };
  homepage: Homepage & { desktopMediaId: number | null; mobileMediaId: number | null };
  seo: Seo & { socialMediaId: number | null };
  profile: Person & { portraitMediaId: number | null };
  updatedAt: Record<SettingsKey, string>;
}> {
  const site = await getSiteSettings();
  const metas = await Promise.all((['business', 'homepage', 'seo', 'profile'] as const).map(async (k) => [k, (await getSettingsMeta(k)).updatedAt] as const));
  const updatedAt = Object.fromEntries(metas) as Record<SettingsKey, string>;
  const raw = await getDb().select().from(settings);
  const byKey = new Map(raw.map((r) => [r.key, r.value as Record<string, unknown>]));
  const b = (byKey.get('business') ?? {}) as Record<string, any>;
  const h = (byKey.get('homepage') ?? {}) as Record<string, any>;
  const s = (byKey.get('seo') ?? {}) as Record<string, any>;
  const p = (byKey.get('profile') ?? {}) as Record<string, any>;
  return {
    business: {
      ...site.business,
      emblemMediaId: typeof b.branding?.emblemMediaId === 'number' ? b.branding.emblemMediaId : null,
      dealershipMarkMediaId: typeof b.branding?.dealershipMarkMediaId === 'number' ? b.branding.dealershipMarkMediaId : null,
    },
    homepage: {
      ...site.homepage,
      desktopMediaId: typeof h.desktopMediaId === 'number' ? h.desktopMediaId : null,
      mobileMediaId: typeof h.mobileMediaId === 'number' ? h.mobileMediaId : null,
    },
    seo: {
      ...site.seo,
      socialMediaId: typeof s.socialMediaId === 'number' ? s.socialMediaId : null,
    },
    profile: {
      ...site.profile,
      portraitMediaId: typeof p.portraitMediaId === 'number' ? p.portraitMediaId : null,
    },
    updatedAt,
  };
}

async function writeSetting(key: SettingsKey, value: unknown, updatedAt: string | null): Promise<{ updatedAt: string }> {
  const db = getDb();
  const current = await db.select().from(settings).where(eq(settings.key, key)).get();
  if (current) assertFresh(current.updatedAt, updatedAt ?? '');
  const next = new Date(Math.max(Date.now(), current ? Date.parse(current.updatedAt) + 1 : Date.now())).toISOString();
  if (current) {
    const r = await db.update(settings).set({ value, updatedAt: next })
      .where(eq(settings.key, key)).run();
    // Re-check concurrency: if another writer raced, updated_at may differ
    const after = await db.select({ updatedAt: settings.updatedAt }).from(settings).where(eq(settings.key, key)).get();
    if (!r.meta.changes && after && after.updatedAt !== next) throw new ConflictError();
  } else {
    await db.insert(settings).values({ key, value, updatedAt: next }).run();
  }
  await bumpContentVersion();
  return { updatedAt: next };
}

export async function saveSeo(input: z.infer<typeof seoSchema>, updatedAt: string | null) {
  await checkMedia({ socialMediaId: input.socialMediaId }, 'image');
  const value = {
    title: input.title ?? undefined,
    description: input.description ?? undefined,
    domain: input.domain ?? undefined,
    socialMediaId: input.socialMediaId,
    index: input.index,
    indexLanguages: [...(input.indexEn ? ['en' as const] : []), ...(input.indexJv ? ['jv' as const] : [])],
    analytics: {
      ...(input.analyticsProvider ? { provider: input.analyticsProvider } : {}),
      ...(input.analyticsId ? { measurementId: input.analyticsId } : {}),
    },
  };
  return writeSetting('seo', value, updatedAt);
}

export async function saveHomepage(input: z.infer<typeof homepageSchema>, updatedAt: string | null) {
  await checkMedia({ desktopMediaId: input.desktopMediaId, mobileMediaId: input.mobileMediaId }, 'image');
  const value = {
    headline: input.headline,
    description: input.description,
    caption: input.caption ?? undefined,
    primaryCta: input.primaryCta,
    secondaryCta: input.secondaryCta,
    contactCta: input.contactCta,
    desktopMediaId: input.desktopMediaId,
    mobileMediaId: input.mobileMediaId,
    featuredVehicles: input.featuredVehicles,
    featuredPromotion: input.featuredPromotion ?? undefined,
    featuredArticles: input.featuredArticles,
    sections: {
      catalogue: input.sectionCatalogue,
      funding: input.sectionFunding,
      promotions: input.sectionPromotions,
      profile: input.sectionProfile,
      process: input.sectionProcess,
      articles: input.sectionArticles,
      faq: input.sectionFaq,
      contact: input.sectionContact,
    },
  };
  return writeSetting('homepage', value, updatedAt);
}

export async function saveProfile(input: z.infer<typeof profileSchema>, updatedAt: string | null) {
  await checkMedia({ portraitMediaId: input.portraitMediaId }, 'image');
  const value = {
    visible: input.visible,
    name: input.name ?? undefined,
    title: input.title ?? undefined,
    introduction: input.introduction ?? undefined,
    experience: input.experience ?? undefined,
    contact: input.contact ?? undefined,
    portraitMediaId: input.portraitMediaId,
    source: input.sourceUrl ? {
      url: input.sourceUrl,
      label: input.sourceLabel ?? 'Sumber',
      ...(input.sourceChecked ? { checked: input.sourceChecked } : {}),
    } : undefined,
  };
  return writeSetting('profile', value, updatedAt);
}

export async function saveBusiness(input: z.infer<typeof businessSchema>, updatedAt: string | null) {
  await checkMedia({ emblemMediaId: input.emblemMediaId, dealershipMarkMediaId: input.dealershipMarkMediaId }, 'image');
  const value = {
    displayName: input.displayName,
    dealerName: input.dealerName,
    contactLabel: input.contactLabel,
    publicationAuthorized: input.publicationAuthorized,
    authorizationSource: input.authorizationUrl ? {
      url: input.authorizationUrl,
      label: input.authorizationLabel ?? 'Sumber',
    } : undefined,
    branding: {
      emblemMediaId: input.emblemMediaId,
      dealershipMarkMediaId: input.dealershipMarkMediaId,
    },
    showroom: (input.showroomName || input.showroomAddress || input.showroomMapUrl) ? {
      name: input.showroomName ?? '',
      address: input.showroomAddress ?? '',
      hours: input.showroomHours,
      mapUrl: input.showroomMapUrl ?? '',
      phone: input.showroomPhone ?? undefined,
    } : undefined,
    whatsapp: {
      number: input.whatsappNumber,
      verified: input.whatsappVerified,
      source: input.whatsappSourceUrl ? {
        url: input.whatsappSourceUrl,
        label: input.whatsappSourceLabel ?? 'Sumber',
      } : undefined,
    },
    serviceAreas: [],
    socials: [],
  };
  return writeSetting('business', value, updatedAt);
}

/** Collect media ids stored in settings JSON (for media-in-use checks). */
export function collectSettingsMediaIds(raw: Map<string, unknown>): number[] {
  const ids: number[] = [];
  const push = (v: unknown) => { if (typeof v === 'number' && Number.isInteger(v) && v > 0) ids.push(v); };
  const b = (raw.get('business') ?? {}) as Record<string, any>;
  const h = (raw.get('homepage') ?? {}) as Record<string, any>;
  const s = (raw.get('seo') ?? {}) as Record<string, any>;
  const p = (raw.get('profile') ?? {}) as Record<string, any>;
  push(b.branding?.emblemMediaId);
  push(b.branding?.dealershipMarkMediaId);
  push(h.desktopMediaId);
  push(h.mobileMediaId);
  push(s.socialMediaId);
  push(p.portraitMediaId);
  return ids;
}

/** Dashboard attention lists and storage usage. */
export async function getDashboard(today: string) {
  const dayPlus = (n: number) => {
    const d = new Date(`${today}T00:00:00+07:00`);
    d.setDate(d.getDate() + n);
    return d.toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
  };
  const in14 = dayPlus(14);
  const in7 = dayPlus(7);

  const [draftModels, draftArticles, draftPromos, expiringPrices, endingPromos, latestArticles, mediaBytes, page] = await Promise.all([
    env.DB.prepare(`SELECT COUNT(*) AS n FROM models WHERE status = 'draft'`).first<{ n: number }>(),
    env.DB.prepare(`SELECT COUNT(*) AS n FROM articles WHERE status = 'draft'`).first<{ n: number }>(),
    env.DB.prepare(`SELECT COUNT(*) AS n FROM promotions WHERE status = 'draft'`).first<{ n: number }>(),
    env.DB.prepare(
      `SELECT prices.id, models.name AS model, prices.expires, prices.idr FROM prices
       INNER JOIN models ON models.id = prices.model_id
       WHERE prices.status = 'verified' AND prices.expires IS NOT NULL AND prices.expires >= ? AND prices.expires <= ?
       ORDER BY prices.expires ASC LIMIT 20`,
    ).bind(today, in14).all<{ id: number; model: string; expires: string; idr: number }>(),
    env.DB.prepare(
      `SELECT id, title, expires FROM promotions
       WHERE status = 'published' AND expires IS NOT NULL AND expires >= ? AND expires <= ?
       ORDER BY expires ASC LIMIT 20`,
    ).bind(today, in7).all<{ id: number; title: string; expires: string }>(),
    env.DB.prepare(
      `SELECT id, title, status, published_on FROM articles ORDER BY updated_at DESC LIMIT 5`,
    ).all<{ id: number; title: string; status: string; published_on: string | null }>(),
    env.DB.prepare(`SELECT COALESCE(SUM(bytes), 0) AS n FROM media`).first<{ n: number }>(),
    // PRAGMA is blocked in some D1 runtimes (local vitest pool); treat failure as unknown size 0.
    env.DB.prepare(`SELECT (SELECT page_count FROM pragma_page_count()) * (SELECT page_size FROM pragma_page_size()) AS n`)
      .first<{ n: number }>().catch(() => ({ n: 0 })),
  ]);

  const r2Bytes = Number(mediaBytes?.n ?? 0);
  const d1Bytes = Number(page?.n ?? 0);
  const R2_CAP = 10 * 1024 * 1024 * 1024;
  const D1_CAP = 500 * 1024 * 1024;

  return {
    drafts: {
      models: Number(draftModels?.n ?? 0),
      articles: Number(draftArticles?.n ?? 0),
      promotions: Number(draftPromos?.n ?? 0),
    },
    expiringPrices: expiringPrices.results ?? [],
    endingPromos: endingPromos.results ?? [],
    latestArticles: latestArticles.results ?? [],
    storage: {
      r2Bytes, r2Cap: R2_CAP, r2Warn: r2Bytes / R2_CAP >= 0.8,
      d1Bytes, d1Cap: D1_CAP, d1Warn: d1Bytes / D1_CAP >= 0.8,
    },
  };
}
