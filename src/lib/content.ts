import { getEntry, getCollection, type CollectionEntry } from 'astro:content';
import { jakartaDay, offerState } from './domain';
import { articleBody } from './article-body';

// Launch gating moves to D1 settings in a later task; until then every build is a private preview.
export const launch = false;
export const buildDay = jakartaDay();
export const homepage = (await getEntry('homepage', 'homepage'))!.data;
export const seo = (await getEntry('seo', 'seo'))!.data;
export const indexable = launch && seo.index;
const profile = (await getEntry('profile', 'profile'))!.data;
export const business = (await getCollection('business')).find(record => record.id === 'site')!.data;
if (launch && (!business.publicationAuthorized || !business.authorizationSource)) {
  throw new Error('The public identity needs documented authorization before a launch build.');
}

export const salesProfile = profile.visible && (!launch || (profile.source && profile.name && profile.title && profile.introduction))
  ? profile : undefined;

export const whatsapp = business.whatsapp?.verified && business.whatsapp.source ? business.whatsapp.number : undefined;
const verify = (ok: unknown, message: string) => {
  if (!ok) throw new Error(message);
};
export const canUseImage = (media?: { rights: 'approved' | 'reference'; src: string; mobileSrc?: string }) =>
  Boolean(media && (!launch || (media.rights === 'approved' && !media.src.startsWith('/media/review/') && !media.mobileSrc?.startsWith('/media/review/'))));

const desktop = homepage.desktop ?? business.heroes?.desktop;
const mobile = homepage.mobile ?? business.heroes?.mobile;
export const homepageHero = desktop && canUseImage(desktop)
  ? { desktop, mobile: mobile && canUseImage(mobile) ? mobile : desktop }
  : undefined;
const visible = ({ data }: { data: { status: string } }) => !launch || data.status === 'verified';
const allVehicles = await getCollection('vehicles');
const byVehicleId = new Map(allVehicles.map(entry => [entry.id, entry]));
export const vehicles = allVehicles.filter(visible)
  .sort((a, b) => a.data.priority - b.data.priority || a.data.name.localeCompare(b.data.name, 'id'));

for (const { id, data } of allVehicles) {
  const variants = new Set(data.variants.map(variant => variant.id));
  verify(variants.size === data.variants.length, `${id} contains duplicate vehicle variants.`);
  verify(data.colours.every(colour => colour.variantIds.every(variant => variants.has(variant))), `${id} refers to an unknown colour variant.`);
}

const allPrices = await getCollection('prices');
const usablePrices = allPrices.flatMap(({ id, data }) => {
  if (data.status !== 'verified') return [];
  const parent = byVehicleId.get(data.vehicleId);
  const variant = parent?.data.variants.find(item => item.id === data.variantId);
  verify(parent?.data.status === 'verified' && variant && (!data.transmission || variant.transmission === data.transmission), `${id} needs a verified model and matching variant transmission.`);
  verify(!data.expires || data.expires >= data.effective, `${id} has an invalid price period.`);
  return [{ id, data: { ...data, transmission: variant!.transmission } }];
});
const latest = new Map<string, (typeof usablePrices)[number]>();
const seenEffectiveDates = new Set<string>();
for (const entry of usablePrices) {
  const row = entry.data;
  const key = [row.vehicleId, row.variantId, row.region.normalize().trim().toLowerCase()].join('|');
  const prior = latest.get(key);
  const dateKey = `${key}|${row.effective}`;
  verify(!seenEffectiveDates.has(dateKey), `Conflicting prices for ${key} on ${row.effective}.`);
  seenEffectiveDates.add(dateKey);
  if (row.effective <= buildDay && (!row.expires || row.expires >= buildDay) && (!prior || prior.data.effective < row.effective)) latest.set(key, entry);
}
export const prices = [...latest.values()].map(({ data }) => ({
  ...data, model: byVehicleId.get(data.vehicleId)!.data.name,
  variant: byVehicleId.get(data.vehicleId)!.data.variants.find(item => item.id === data.variantId)!.name,
})).sort((a, b) => a.model.localeCompare(b.model, 'id') || a.idr - b.idr);
export const pricesFor = (id: string) => prices.filter(price => price.vehicleId === id);
export const minimumPrice = (id: string) => pricesFor(id).sort((a, b) => a.idr - b.idr)[0];

const allPromotions = await getCollection('promotions');
for (const { id, data } of allPromotions) {
  if (data.status !== 'verified') continue;
  verify(data.source && data.terms.length && offerState(data.starts, data.expires) !== 'undated', `${id} needs dates, terms and a verified source.`);
  verify(data.vehicleIds.every(key => byVehicleId.get(key)?.data.status === 'verified'), `${id} refers to a model that has not been verified.`);
}
export const promotions = allPromotions.filter(visible).filter(({ data }) => !launch || offerState(data.starts, data.expires) !== 'upcoming');
export const activePromotions = promotions.filter(({ data }) => data.status === 'verified' && offerState(data.starts, data.expires, buildDay) === 'active');

const allArticles = await getCollection('articles');
for (const { id, data } of allArticles) {
  verify(data.relatedVehicles.every(key => byVehicleId.has(key)), `${id} refers to an unknown vehicle.`);
  verify(data.relatedArticles.every(key => key !== id && allArticles.some(item => item.id === key)), `${id} has an invalid related article.`);
  if (data.status === 'verified') {
    verify((data.body.length || articleBody(data.richBody, launch, data.inlineApproved)) && data.author && data.published && data.sources.length && (!data.updated || data.updated >= data.published), `${id} needs an author, valid dates and sources.`);
  }
}
export const articles = allArticles.filter(visible).filter(({ data }) => !launch || Boolean(data.published && data.published <= buildDay))
  .sort((a, b) => (b.data.published ?? '').localeCompare(a.data.published ?? '') || a.id.localeCompare(b.id));
const configuredArticles = homepage.featuredArticles.flatMap(id => articles.filter(item => item.id === id));
export const featuredArticles = (configuredArticles.length ? configuredArticles : [...articles].sort((a, b) =>
  Number(Boolean(b.data.cover)) - Number(Boolean(a.data.cover)))).slice(0, 3);
const configuredVehicles = homepage.featuredVehicles.flatMap(id => vehicles.filter(item => item.id === id));
const preferredVehicles = vehicles.filter(item => item.data.featured);
export const featuredVehicles = (configuredVehicles.length ? configuredVehicles : preferredVehicles.length ? preferredVehicles : vehicles).slice(0, 3);
export const relatedVehicles = (ids: string[]) => ids.flatMap(id => vehicles.filter(vehicle => vehicle.id === id));
export const relatedArticles = (ids: string[]) => ids.flatMap(id => articles.filter(article => article.id === id));
export type Vehicle = CollectionEntry<'vehicles'>;
export type Article = CollectionEntry<'articles'>;
export type Promotion = CollectionEntry<'promotions'>;
