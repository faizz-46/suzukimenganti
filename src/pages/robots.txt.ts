import type { APIRoute } from 'astro';
import { getSiteSettings } from '../lib/repo/public';
import { robotsTxt } from '../lib/seo';

export const GET: APIRoute = async ({ url }) => {
  const { seo } = await getSiteSettings();
  return new Response(robotsTxt(url, seo), { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
};
