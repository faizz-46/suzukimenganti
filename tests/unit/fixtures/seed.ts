import { env } from 'cloudflare:workers';
// @ts-expect-error plain ESM script without types
import { buildSeed } from '../../../scripts/seed-lib.mjs';
import fronx from '../../../scripts/seed-data/vehicles/fronx.json';
import newCarry from '../../../scripts/seed-data/vehicles/new-carry.json';
import xl7 from '../../../scripts/seed-data/vehicles/xl7-hybrid.json';
import cekHarga from '../../../scripts/seed-data/articles/cek-harga-otr.json';
import kredit from '../../../scripts/seed-data/articles/membandingkan-kredit.json';
import testDrive from '../../../scripts/seed-data/articles/persiapan-test-drive.json';
import promo from '../../../scripts/seed-data/promotions/contoh-kampanye.json';
import template from '../../../scripts/seed-data/prices/template-otr.json';
import homepage from '../../../scripts/seed-data/settings/homepage.json';
import seo from '../../../scripts/seed-data/settings/seo.json';
import profile from '../../../scripts/seed-data/settings/profile.json';
import site from '../../../scripts/seed-data/business/site.json';

/** The Phase 05 content converted by seed-lib (same input as scripts/seed.mjs). */
export const seed = buildSeed({
  vehicles: { fronx, 'new-carry': newCarry, 'xl7-hybrid': xl7 },
  articles: { 'cek-harga-otr': cekHarga, 'membandingkan-kredit': kredit, 'persiapan-test-drive': testDrive },
  promotions: { 'contoh-kampanye': promo },
  prices: [template],
  settings: { homepage, seo, profile, site },
});

/** Wipes the content tables and loads the seed into env.DB (idempotent). */
export async function applySeed() {
  await env.DB.batch(seed.statements.map((s: string) => env.DB.prepare(s)));
}
