import { env } from 'cloudflare:workers';
import { eq } from 'drizzle-orm';
import { media } from '../db/schema';
import { getDb } from './db';

// Object keys: images `img/<id>/<width>.webp`, PDFs `pdf/<id>/<name>.pdf` (name: letters, digits, `.`, `_`, `-`).
const KEY = /^((img|pdf)\/\d+\/)([A-Za-z0-9][A-Za-z0-9._-]*)$/;
const TYPES: Record<string, string> = {
  webp: 'image/webp', pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', avif: 'image/avif',
};
export const MEDIA_CACHE_CONTROL = 'public, max-age=31536000, immutable';
export const PRIVATE_CACHE_CONTROL = 'private, no-store';

const notFound = () => new Response('Tidak ditemukan', {
  status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
});

/**
 * Serves an R2 object. The media row is looked up by its `img/<id>/` / `pdf/<id>/` prefix.
 * `approved` media is public and immutable. `reference` media is served only to a logged-in admin
 * (`admin: true`) with `private, no-store`, and is 404 for everyone else. Unknown keys are 404.
 */
export async function serveMedia(key: string, { admin = false }: { admin?: boolean } = {}): Promise<Response> {
  const match = KEY.exec(key);
  if (!match || key.includes('..')) return notFound();
  const [, prefix, type, name] = match;
  const pdf = type === 'pdf';
  if (pdf ? !/\.pdf$/i.test(name) || name.length < 5 : !/^\d+\.webp$/.test(name)) return notFound();
  const [row] = await getDb().select({ rights: media.rights, kind: media.kind }).from(media).where(eq(media.key, prefix)).limit(1);
  if (!row || row.kind !== (pdf ? 'pdf' : 'image')) return notFound();
  if (row.rights !== 'approved' && !admin) return notFound();
  const object = await env.MEDIA.get(key);
  if (!object) return notFound();
  const headers = new Headers();
  object.writeHttpMetadata(headers);
  if (pdf) headers.set('Content-Type', 'application/pdf');
  else if (!headers.has('Content-Type')) headers.set('Content-Type', TYPES[key.split('.').pop()!.toLowerCase()] ?? 'application/octet-stream');
  headers.set('Cache-Control', row.rights === 'approved' ? MEDIA_CACHE_CONTROL : PRIVATE_CACHE_CONTROL);
  headers.set('ETag', object.httpEtag);
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Content-Security-Policy', 'sandbox');
  if (pdf) headers.set('Content-Disposition', 'inline');
  // Approved media uses immutable Cache-Control so the edge/CDN can store it; reference stays private.
  return new Response(object.body, { headers });
}
