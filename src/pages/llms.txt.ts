import type { APIRoute } from 'astro';
import { getSiteSettings, listArticles } from '../lib/repo/public';
import { llmsTxt } from '../lib/seo';
import { langPath, LANGS } from '../lib/i18n';
import { articlePath } from '../lib/paths';

const PAGES = [['Beranda', 'Home', 'Ngarep', '/'], ['Artikel', 'Articles', 'Artikel', '/artikel/'], ['Kontak', 'Contact', 'Kontak', '/kontak/']] as const;

export const GET: APIRoute = async ({ url, locals }) => {
  const { seo, business } = await getSiteSettings();
  const articles = await listArticles({ today: locals.today, preview: false, lang: 'all' });
  const pages = [
    ...LANGS.flatMap((lang, i) => PAGES
      .filter(p => p[3] !== '/artikel/' || lang === 'id' || articles.some(a => a.lang === lang))
      .map(p => ({ title: p[i], path: langPath(lang, p[3]), lang }))),
    { title: 'Mobil Suzuki', path: '/mobil/', lang: 'id' as const },
    ...articles.map(a => ({ title: a.title, path: langPath(a.lang, articlePath(a.slug)), lang: a.lang })),
  ];
  return new Response(llmsTxt(url, seo, { name: business.displayName, pages }), {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
};
