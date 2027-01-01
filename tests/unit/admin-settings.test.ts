import { beforeEach, describe, expect, it } from 'vitest';
import { validate } from '../../src/lib/forms';
import { getContentVersion, getSiteSettings } from '../../src/lib/repo/public';
import {
  INDEX_DOMAIN_MESSAGE, getDashboard, saveSeo, seoSchema,
} from '../../src/lib/repo/admin/settings';
import { applySeed } from './fixtures/seed';

beforeEach(async () => {
  await applySeed();
});

describe('seoSchema', () => {
  it('rejects enabling indexing without a domain', async () => {
    const parsed = await validate({ title: 'Situs', index: 'on', domain: '' }, seoSchema);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.errors.index).toBe(INDEX_DOMAIN_MESSAGE);
  });

  it('allows indexing when an https domain is set', async () => {
    const parsed = await validate({
      title: 'Situs', index: 'on', domain: 'https://suzukipusatjatim.id',
    }, seoSchema);
    expect(parsed.ok).toBe(true);
  });
});

describe('saveSeo', () => {
  it('persists domain and keeps index false by default from seed', async () => {
    const { getSettingsMeta } = await import('../../src/lib/repo/admin/settings');
    const before = await getContentVersion();
    const { updatedAt } = await getSettingsMeta('seo');
    const meta = await saveSeo({
      title: 'Suzuki Uji', description: null, domain: 'https://suzukipusatjatim.id',
      socialMediaId: null, index: false, indexEn: false, indexJv: false, analyticsProvider: null, analyticsId: null,
    }, updatedAt);
    expect(meta.updatedAt).toBeTruthy();
    expect(await getContentVersion()).toBe(before + 1);
    const site = await getSiteSettings();
    expect(site.seo.domain).toBe('https://suzukipusatjatim.id');
    expect(site.seo.index).toBe(false);
    expect(site.seo.indexLanguages).toEqual([]);
  });

  it('stores approved languages for indexing from the two checkboxes', async () => {
    const { getSettingsMeta } = await import('../../src/lib/repo/admin/settings');
    const parsed = await validate({ index: 'on', domain: 'https://www.suzukipusatjatim.id', indexJv: 'on' }, seoSchema);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.data.indexEn).toBe(false);
    await saveSeo(parsed.data, (await getSettingsMeta('seo')).updatedAt);
    const site = await getSiteSettings();
    expect(site.seo.indexLanguages).toEqual(['jv']);
  });
});

describe('getDashboard', () => {
  it('returns draft counts and storage numbers', async () => {
    const dash = await getDashboard('2026-12-01');
    expect(dash.drafts.models).toBeGreaterThanOrEqual(0);
    expect(dash.drafts.articles).toBeGreaterThanOrEqual(0);
    expect(dash.drafts.promotions).toBeGreaterThanOrEqual(0);
    expect(dash.storage.r2Cap).toBe(10 * 1024 * 1024 * 1024);
    expect(dash.storage.d1Cap).toBe(500 * 1024 * 1024);
    expect(typeof dash.storage.r2Bytes).toBe('number');
    expect(typeof dash.storage.d1Bytes).toBe('number');
  });
});
