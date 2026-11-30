import type { APIRoute } from 'astro';
import { activePromotions, articles, indexable, vehicles } from '../lib/content';
import { vehiclePath, articlePath, promotionPath } from '../lib/paths';

const xml = (value: string) => value.replace(/[&<>]/g, character => ({'&':'&amp;','<':'&lt;','>':'&gt;'}[character] ?? ''));
export const GET: APIRoute = ({ site }) => {
  const paths = indexable && site ? [
    '/', '/mobil/', '/harga/', '/simulasi-kredit/', '/promo/', '/artikel/', '/tentang/', '/kontak/', '/privasi/',
    ...vehicles.map(item => vehiclePath(item.id)), ...activePromotions.map(item => promotionPath(item.id)), ...articles.map(item => articlePath(item.id)),
  ] : [];
  const locations = site ? paths.map(path => `<url><loc>${xml(new URL(path, site).href)}</loc></url>`).join('') : '';
  return new Response(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${locations}</urlset>\n`,
    { headers: { 'Content-Type': 'application/xml; charset=utf-8' } });
};
