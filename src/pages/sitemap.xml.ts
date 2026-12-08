import type { APIRoute } from 'astro';
import { getSiteSettings, listActivePromotions, listArticleCategories, listArticles, listModels } from '../lib/repo/public';
import { isIndexable, sitemapXml } from '../lib/seo';
import { articlePath, promotionPath, vehiclePath } from '../lib/paths';

const STATIC = ['/', '/mobil/', '/harga/', '/simulasi-kredit/', '/promo/', '/artikel/', '/tentang/', '/kontak/', '/privasi/'];

export const GET: APIRoute = async ({ url, locals }) => {
  const { seo } = await getSiteSettings();
  let entries: { path: string; lastmod?: string | null }[] = [];
  if (isIndexable(url, seo)) {
    const today = locals.today;
    const [models, promotions, articles, categories] = await Promise.all([
      listModels({ preview: false, today }), listActivePromotions(today), listArticles({ today, preview: false }), listArticleCategories(),
    ]);
    const liveCategories = categories.filter(c => articles.some(a => a.category?.slug === c.slug));
    entries = [
      ...STATIC.map((path) => ({ path })),
      ...models.map((m) => ({ path: vehiclePath(m.slug) })),
      ...promotions.map((p) => ({ path: promotionPath(p.slug), lastmod: p.expires })),
      ...liveCategories.map((c) => ({ path: `/artikel/kategori/${c.slug}/` })),
      ...articles.map((a) => ({ path: articlePath(a.slug), lastmod: a.revisedOn ?? a.publishedOn })),
    ];
  }
  return new Response(sitemapXml(entries, seo), { headers: { 'Content-Type': 'application/xml; charset=utf-8' } });
};
