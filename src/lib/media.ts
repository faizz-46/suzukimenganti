import { env } from 'cloudflare:workers';
import { eq } from 'drizzle-orm';
import { media } from '../db/schema';
import { getDb } from './db';

const KEY = /^((?:img|pdf)\/\d+\/)[A-Za-z0-9][A-Za-z0-9._-]*$/;
const TYPES: Record<string, string> = {
  webp: 'image/webp', pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', avif: 'image/avif',
};
export const MEDIA_CACHE_CONTROL = 'public, max-age=31536000, immutable';

const notFound = () => new Response('Tidak ditemukan', {
  status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
});

/**
 * Serves an R2 object (`img/<id>/<width>.webp`, `pdf/<id>/<file>`). The media row is looked up by its
 * `img/<id>/` / `pdf/<id>/` prefix. Only `approved` media is public; reference media is 404 for everyone
 * until admin access exists. Unknown keys are 404.
 */
export async function serveMedia(key: string): Promise<Response> {
  const match = KEY.exec(key);
  if (!match || key.includes('..')) return notFound();
  const [row] = await getDb().select({ rights: media.rights, kind: media.kind }).from(media).where(eq(media.key, match[1])).limit(1);
  if (!row || row.rights !== 'approved') return notFound();
  const object = await env.MEDIA.get(key);
  if (!object) return notFound();
  const headers = new Headers();
  object.writeHttpMetadata(headers);
  if (!headers.has('Content-Type')) headers.set('Content-Type', TYPES[key.split('.').pop()!.toLowerCase()] ?? 'application/octet-stream');
  headers.set('Cache-Control', MEDIA_CACHE_CONTROL);
  headers.set('ETag', object.httpEtag);
  headers.set('X-Content-Type-Options', 'nosniff');
  if (row.kind === 'pdf') headers.set('Content-Disposition', 'inline');
  return new Response(object.body, { headers });
}
