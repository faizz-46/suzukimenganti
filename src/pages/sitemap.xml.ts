import type { APIRoute } from 'astro';
import { getSiteSettings, listActivePromotions, listArticleCategories, listArticles, listModels } from '../lib/repo/public';
import { isIndexable, sitemapXml } from '../lib/seo';
import { articlePath, promotionPath, vehiclePath } from '../lib/paths';

const STATIC = ['/', '/mobil/', '/harga/', '/simulasi-kredit/', '/promo/', '/artikel/', '/tentang/', '/kontak/', '/privasi/'];

export const GET: APIRoute = async ({ url, locals }) => {
  const { seo } = await getSiteSettings();
  let paths: string[] = [];
  if (isIndexable(url, seo)) {
    const today = locals.today;
    const [models, promotions, articles, categories] = await Promise.all([
      listModels({ preview: false, today }), listActivePromotions(today), listArticles({ today, preview: false }), listArticleCategories(),
    ]);
    const liveCategories = categories.filter(c => articles.some(a => a.category?.slug === c.slug));
    paths = [
      ...STATIC, ...models.map(m => vehiclePath(m.slug)), ...promotions.map(p => promotionPath(p.slug)),
      ...liveCategories.map(c => `/artikel/kategori/${c.slug}/`), ...articles.map(a => articlePath(a.slug)),
    ];
  }
  return new Response(sitemapXml(paths, seo), { headers: { 'Content-Type': 'application/xml; charset=utf-8' } });
};
