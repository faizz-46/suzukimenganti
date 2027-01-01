import type { APIRoute } from 'astro';
import { getSiteSettings, listActivePromotions, listArticleCategories, listArticles, listModels } from '../lib/repo/public';
import { isIndexable, languageIndexable, sitemapXml } from '../lib/seo';
import { alternatesFor, langPath, LANGS } from '../lib/i18n';
import { articlePath, promotionPath, vehiclePath } from '../lib/paths';

// Indonesian-only pages; the three below exist in every language and carry hreflang alternates.
const STATIC = ['/mobil/', '/harga/', '/simulasi-kredit/', '/promo/', '/tentang/', '/privasi/'];
const MULTILINGUAL = ['/', '/artikel/', '/kontak/'];

export const GET: APIRoute = async ({ url, locals }) => {
  const { seo } = await getSiteSettings();
  let entries: { path: string; lastmod?: string | null; alternates?: { lang: (typeof LANGS)[number]; path: string }[] }[] = [];
  if (isIndexable(url, seo)) {
    const today = locals.today;
    const [models, promotions, allArticles, categories] = await Promise.all([
      listModels({ preview: false, today }), listActivePromotions(today),
      listArticles({ today, preview: false, lang: 'all' }), listArticleCategories(),
    ]);
    const articles = allArticles.filter(a => a.lang === 'id');
    const liveCategories = categories.filter(c => articles.some(a => a.category?.slug === c.slug));
    const alternates = alternatesFor(allArticles.map(a => ({ ...a, live: true })));
    // Only languages approved for indexing are listed; the others are noindex and must not be submitted.
    const approved = LANGS.filter(l => languageIndexable(l, seo));
    entries = [
      ...MULTILINGUAL.flatMap(path => {
        // An article index in a language with no published articles is a thin page: keep it out of the sitemap and hreflang.
        const langs = path === '/artikel/' ? approved.filter(l => l === 'id' || allArticles.some(a => a.lang === l)) : approved;
        return langs.map(lang => ({ path: langPath(lang, path), alternates: langs.map(l => ({ lang: l, path: langPath(l, path) })) }));
      }),
      ...STATIC.map((path) => ({ path })),
      ...models.map((m) => ({ path: vehiclePath(m.slug), lastmod: m.updatedAt })),
      ...promotions.map((p) => ({ path: promotionPath(p.slug) })),
      ...liveCategories.map((c) => ({ path: `/artikel/kategori/${c.slug}/` })),
      ...allArticles.filter(a => languageIndexable(a.lang, seo)).map((a) => ({
        path: langPath(a.lang, articlePath(a.slug)), lastmod: a.revisedOn ?? a.publishedOn, alternates: alternates.get(a.id) ?? [],
      })),
    ];
  }
  return new Response(sitemapXml(entries, seo), { headers: { 'Content-Type': 'application/xml; charset=utf-8' } });
};
