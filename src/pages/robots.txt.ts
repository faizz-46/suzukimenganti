import type { APIRoute } from 'astro';
import { indexable } from '../lib/content';
export const GET: APIRoute = ({ site }) => new Response(
  indexable && site ? `User-agent: *\nAllow: /\nSitemap: ${new URL('/sitemap.xml', site).href}\n` : 'User-agent: *\nDisallow: /\n',
  { headers: { 'Content-Type': 'text/plain; charset=utf-8' } },
);
