import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { ConflictError, CONFLICT_MESSAGE, validate } from '../../src/lib/forms';
import { previewAllowed } from '../../src/lib/auth/guard';
import { getContentVersion, getRequestSettings, getSiteSettings } from '../../src/lib/repo/public';
import { siteContext } from '../../src/lib/site';
import { ValidationError } from '../../src/lib/repo/admin/common';
import { mediaUses, deleteMedia } from '../../src/lib/repo/admin/media';
import {
  businessSchema, getSettingsEditor, homepageSchema, INDEX_NEEDS_DOMAIN, profileSchema, saveSettings, seoSchema,
} from '../../src/lib/repo/admin/settings';
import { DB_LIMIT_BYTES, getDashboard, MEDIA_LIMIT_BYTES, usageOf } from '../../src/lib/repo/admin/dashboard';
// @ts-expect-error plain ESM script without types
import { buildSeed } from '../../scripts/seed-lib.mjs';
import { applySeed } from './fixtures/seed';

const run = (sql: string, ...binds: unknown[]) => env.DB.prepare(sql).bind(...binds).run();
const TODAY = '2026-12-01';
const locals = (preview = false) => ({ preview, indexable: false, today: TODAY }) as App.Locals;

beforeEach(async () => {
  await applySeed();
});

async function parse<S extends Parameters<typeof validate>[1]>(schema: S, input: Record<string, unknown>) {
  const r = await validate(input, schema);
  if (!r.ok) throw new ValidationError(r.errors);
  return r.data as any;
}

describe('SEO settings', () => {
  it('turning indexing on without an https domain gives the exact error', async () => {
    const { updatedAt } = await getSettingsEditor('seo');
    const value = await parse(seoSchema, { title: 'Suzuki', index: 'on', domain: '' });
    await expect(saveSettings('seo', value, updatedAt)).rejects.toMatchObject({ errors: { index: INDEX_NEEDS_DOMAIN } });
    expect(INDEX_NEEDS_DOMAIN).toBe('Isi domain kanonis HTTPS terlebih dahulu.');
    // An http:// domain is not accepted by the form either.
    const http = await validate({ index: 'on', domain: 'http://contoh.co.id' }, seoSchema);
    expect(http.ok).toBe(false);
    expect((await getRequestSettings()).seo.index).toBe(false);
  });

  it('indexing on with an https origin is saved (normalized) and read by the middleware settings', async () => {
    const { updatedAt } = await getSettingsEditor('seo');
    const value = await parse(seoSchema, { title: 'Suzuki', index: 'on', domain: 'https://Contoh.co.id/' });
    await saveSettings('seo', value, updatedAt);
    const { seo } = await getRequestSettings();
    expect(seo).toMatchObject({ index: true, domain: 'https://contoh.co.id', title: 'Suzuki' });
  });

  it('rejects a domain with a path', async () => {
    const r = await validate({ domain: 'https://contoh.co.id/promo' }, seoSchema);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.domain).toBeTruthy();
  });

  it('a stale form is rejected with the Review Focus 1 message and changes nothing', async () => {
    const { updatedAt, value } = await getSettingsEditor('seo');
    await saveSettings('seo', { ...value, title: 'Admin A' }, updatedAt);
    const err = await saveSettings('seo', { ...value, title: 'Admin B' }, updatedAt).catch((e) => e);
    expect(err).toBeInstanceOf(ConflictError);
    expect(err.message).toBe(CONFLICT_MESSAGE);
    expect((await getRequestSettings()).seo.title).toBe('Admin A');
  });

  it('every save bumps the content version once', async () => {
    const v = await getContentVersion();
    const { updatedAt, value } = await getSettingsEditor('seo');
    await saveSettings('seo', value, updatedAt);
    expect(await getContentVersion()).toBe(v + 1);
  });
});

describe('business settings', () => {
  const base = { displayName: 'Suzuki | Buana Indomobil Trada', dealerName: 'Buana Indomobil Trada', contactLabel: 'Konsultasi WhatsApp' };

  it('uses the WhatsApp number only when "verified" is ticked (source optional)', async () => {
    let { updatedAt } = await getSettingsEditor('business');
    const unverified = await parse(businessSchema, { ...base, whatsapp: { number: '6281234567890' } });
    ({ updatedAt } = await saveSettings('business', unverified, updatedAt));
    expect((await siteContext(locals())).whatsapp).toBeUndefined();
    const verified = await parse(businessSchema, { ...base, whatsapp: { number: '6281234567890', verified: 'on' } });
    await saveSettings('business', verified, updatedAt);
    expect((await siteContext(locals())).whatsapp).toBe('6281234567890');
  });

  it('validates the WhatsApp number format', async () => {
    const r = await validate({ ...base, whatsapp: { number: '+62 812' } }, businessSchema);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors['whatsapp.number']).toBe('Gunakan 8–15 digit tanpa tanda tambah.');
  });

  it('stores showroom, hours (one per line), service areas and socials', async () => {
    const { updatedAt } = await getSettingsEditor('business');
    const value = await parse(businessSchema, {
      ...base,
      showroom: { name: 'Showroom Uji', address: 'Jl. Contoh 1', hours: 'Senin–Jumat 08.00–17.00 WIB\n\nSabtu 08.00–14.00 WIB', mapUrl: '' },
      serviceAreas: { 0: { name: 'Jakarta Barat' }, 1: { name: '' } },
      socials: { 0: { label: 'Instagram', url: 'https://instagram.com/contoh' } },
    });
    await saveSettings('business', value, updatedAt);
    const s = await getSiteSettings();
    expect(s.business.showroom).toMatchObject({ name: 'Showroom Uji', hours: ['Senin–Jumat 08.00–17.00 WIB', 'Sabtu 08.00–14.00 WIB'] });
    expect(s.business.serviceAreas).toEqual([{ name: 'Jakarta Barat' }]);
    expect(s.business.socials).toEqual([{ label: 'Instagram', url: 'https://instagram.com/contoh' }]);
  });
});

describe('settings images are media ids', () => {
  async function setHomepageHero(id: number) {
    const { updatedAt, value } = await getSettingsEditor('homepage');
    return saveSettings('homepage', { ...value, desktopMediaId: id, mobileMediaId: null }, updatedAt);
  }

  it('resolves only approved images publicly; reference images only in preview', async () => {
    await run("UPDATE media SET rights = 'reference' WHERE id = 1");
    await setHomepageHero(1);
    expect((await getSiteSettings()).homepage.desktop).toBeUndefined();
    expect((await getSiteSettings({ preview: true })).homepage.desktop?.src).toMatch(/^\/media\/img\/1\/\d+\.webp$/);
    await run("UPDATE media SET rights = 'approved' WHERE id = 1");
    expect((await getSiteSettings()).homepage.desktop?.id).toBe(1);
  });

  it('rejects a media id that does not exist', async () => {
    const err = await setHomepageHero(9999).catch((e) => e);
    expect(err).toBeInstanceOf(ValidationError);
    expect(err.errors.desktopMediaId).toBeTruthy();
  });

  it('counts settings references as media usage, so used media cannot be deleted', async () => {
    const before = await mediaUses(2);
    let { updatedAt, value } = await getSettingsEditor('seo');
    await saveSettings('seo', { ...value, socialMediaId: 2 }, updatedAt);
    ({ updatedAt, value } = await getSettingsEditor('profile'));
    await saveSettings('profile', { ...value, portraitMediaId: 2 }, updatedAt);
    const business = await getSettingsEditor('business');
    await saveSettings('business', { ...business.value, branding: { emblemMediaId: 2, dealershipMarkMediaId: null } }, business.updatedAt);
    expect(await mediaUses(2)).toBe(before + 3);
    await expect(deleteMedia(2)).rejects.toMatchObject({ status: 409 });
  });

  it('profile portrait and seo share image resolve through media', async () => {
    await run("UPDATE media SET rights = 'approved' WHERE id = 2");
    let { updatedAt, value } = await getSettingsEditor('profile');
    const profile = await parse(profileSchema, { visible: 'on', name: 'Budi', title: 'Sales Head', introduction: 'Halo.', portraitMediaId: '2' });
    await saveSettings('profile', profile, updatedAt);
    ({ updatedAt, value } = await getSettingsEditor('seo'));
    await saveSettings('seo', { ...value, socialMediaId: 2 }, updatedAt);
    const s = await getSiteSettings();
    expect(s.profile.portrait?.id).toBe(2);
    expect(s.seo.social?.id).toBe(2);
    // A visible, complete profile is public without a source (sources are optional).
    expect((await siteContext(locals())).salesProfile?.name).toBe('Budi');
  });

  it('homepage featured items are stored as ids and section toggles as booleans', async () => {
    const { updatedAt } = await getSettingsEditor('homepage');
    const value = await parse(homepageSchema, {
      headline: 'Judul', description: 'Deskripsi', primaryCta: 'A', secondaryCta: 'B', contactCta: 'C',
      featuredModelIds: ['2', '1'], featuredArticleIds: '3', featuredPromotionId: '1', sections: { catalogue: 'on' },
    });
    expect(value).toMatchObject({ featuredModelIds: [2, 1], featuredArticleIds: [3], featuredPromotionId: 1 });
    await saveSettings('homepage', value, updatedAt);
    const s = await getSiteSettings();
    expect(s.homepage.featuredModelIds).toEqual([2, 1]);
    expect(s.homepage.sections).toMatchObject({ catalogue: true, faq: false });
  });

  it('seed-lib migrates Phase 05 settings images to media ids', () => {
    const img = { src: '/media/review/hero.webp', alt: 'Fronx', width: 1600, height: 900, rights: 'reference' };
    const out = buildSeed({
      settings: {
        homepage: { headline: 'H', desktop: img, mobile: img },
        seo: { social: { ...img, src: '/media/review/share.webp' } },
        profile: { visible: false, portrait: img },
        site: { displayName: 'X', branding: { emblem: img } },
      },
    });
    const value = (key: string) => out.rows.settings.find((r: any) => r.key === key).value;
    expect(value('homepage')).toMatchObject({ desktopMediaId: 1, mobileMediaId: 1 });
    expect(value('homepage').desktop).toBeUndefined();
    expect(value('seo')).toMatchObject({ socialMediaId: 2 });
    expect(value('profile')).toMatchObject({ portraitMediaId: 1 });
    expect(value('business').branding).toEqual({ emblemMediaId: 1 });
    expect(out.rows.media).toHaveLength(2);
  });
});

describe('preview rule', () => {
  const url = new URL('https://contoh.test/mobil/fronx/?pratinjau=1');
  const admin = { id: 1, email: 'a@b.c', name: 'A', mustChangePassword: false };
  it('needs a session, ?pratinjau=1 and no pending password change', () => {
    expect(previewAllowed(url, admin)).toBe(true);
    expect(previewAllowed(url, undefined)).toBe(false);
    expect(previewAllowed(new URL('https://contoh.test/mobil/fronx/'), admin)).toBe(false);
    expect(previewAllowed(url, { ...admin, mustChangePassword: true })).toBe(false);
  });
});

describe('dashboard', () => {
  it('counts drafts per type, expiring prices, ending promotions, latest articles and storage', async () => {
    await run(`INSERT INTO prices (model_id, variant_id, region_id, idr, effective, expires, status)
      VALUES (1, 1, 1, 285000000, '2026-11-01', '2026-12-10', 'verified'), (1, 2, 1, 290000000, '2026-11-01', '2027-03-01', 'verified')`);
    await run("UPDATE promotions SET status = 'published', starts = '2026-11-01', expires = '2026-12-05' WHERE id = 1");
    await run('UPDATE media SET bytes = 1000');
    const d = await getDashboard(TODAY);
    const models = d.drafts.find((r) => r.type === 'models')!;
    expect(models).toMatchObject({ label: 'Mobil', draft: 0, review: 3 });
    expect(d.drafts.map((r) => r.label)).toEqual(['Mobil', 'Artikel', 'Promo', 'Harga OTR']);
    expect(d.expiringPrices.map((p) => p.expires)).toEqual(['2026-12-10']);
    expect(d.endingPromotions.map((p) => p.slug)).toEqual(['contoh-kampanye']);
    expect(d.latestArticles.length).toBeLessThanOrEqual(5);
    expect(d.latestArticles.length).toBe(3);
    const mediaCount = Number((await env.DB.prepare('SELECT COUNT(*) AS n FROM media').first<{ n: number }>())!.n);
    expect(d.storage.media).toMatchObject({ used: mediaCount * 1000, limit: MEDIA_LIMIT_BYTES, warn: false });
    expect(d.storage.database.limit).toBe(DB_LIMIT_BYTES);
    expect(d.storage.database.used === null || d.storage.database.used > 0).toBe(true);
  });

  it('warns at 80% of a limit', () => {
    expect(usageOf(799, 1000).warn).toBe(false);
    expect(usageOf(800, 1000)).toMatchObject({ warn: true, ratio: 0.8 });
    expect(usageOf(null, 1000)).toMatchObject({ used: null, ratio: null, warn: false });
  });
});
