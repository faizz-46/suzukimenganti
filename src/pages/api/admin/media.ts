import type { APIRoute } from 'astro';
import { MSG } from '../../../lib/media-rules';
import { ValidationError } from '../../../lib/repo/admin/common';
import { createImage, createPdf, deleteMedia, MediaError } from '../../../lib/repo/admin/media';

// Media uploads for the admin (src/admin/upload.ts). The middleware has already checked the session
// (401) and the Origin header (403); the handlers check the session again so they are safe on their own.
//   POST   multipart, kind=image | kind=pdf → 200 { id, key, ... } | 400 { error, errors }
//   DELETE ?id=<id>                          → 200 { ok: true } | 404 | 409 { error: 'Media ini masih dipakai.' }

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, no-store' },
});
const unauthorized = () => json(401, { error: 'Sesi berakhir. Silakan masuk lagi.' });

export const POST: APIRoute = async ({ request, locals }) => {
  if (!locals.admin) return unauthorized();
  // Refuse oversized bodies before parsing multipart (each WebP variant ≤ 5 MB; PDF ≤ 20 MB + fields).
  const declared = Number(request.headers.get('Content-Length') ?? 0);
  if (declared > 25 * 1024 * 1024) return json(413, { error: MSG.uploadFailed, errors: { _form: MSG.uploadFailed } });
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return json(400, { error: MSG.uploadFailed, errors: { _form: MSG.uploadFailed } });
  }
  try {
    const kind = form.get('kind');
    if (kind === 'image') return json(200, await createImage(form));
    if (kind === 'pdf') return json(200, await createPdf(form));
    throw new ValidationError({ kind: 'Jenis media tidak dikenal.' });
  } catch (e) {
    if (e instanceof ValidationError) return json(400, { error: e.message, errors: e.errors });
    throw e;
  }
};

export const DELETE: APIRoute = async ({ url, locals }) => {
  if (!locals.admin) return unauthorized();
  const id = Number(url.searchParams.get('id'));
  if (!Number.isInteger(id) || id <= 0) return json(404, { error: MSG.notFound });
  try {
    await deleteMedia(id);
    return json(200, { ok: true });
  } catch (e) {
    if (e instanceof MediaError) return json(e.status, { error: e.message });
    throw e;
  }
};
