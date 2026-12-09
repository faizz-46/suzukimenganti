import { defineMiddleware } from 'astro:middleware';
import { adminGuard, isAdminApi, isAdminPage, isApi } from './lib/auth/guard';
import { readSession, sessionCookie, sessionToken } from './lib/auth/session';
import { cachedResponse } from './lib/cache';
import { jakartaDay } from './lib/domain';
import { getRequestSettings } from './lib/repo/public';
import { isIndexable, NOINDEX, trailingSlashRedirect } from './lib/seo';

const json = (status: number, error: string) =>
  new Response(JSON.stringify({ error }), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, no-store', 'X-Robots-Tag': NOINDEX },
  });

export const onRequest = defineMiddleware(async (context, next) => {
  const { locals, request, url } = context;
  const path = url.pathname;
  const safe = request.method === 'GET' || request.method === 'HEAD';
  const adminArea = isAdminPage(path) || isApi(path);

  // Canonical page URLs end with '/'. Done here because astro.config uses trailingSlash 'ignore'.
  const slashed = safe && !isApi(path) ? trailingSlashRedirect(url) : null;
  if (slashed) {
    return new Response(null, { status: 301, headers: { Location: slashed, 'X-Robots-Tag': NOINDEX } });
  }

  // Requests that change data must come from this site (Origin header must match exactly).
  if (!safe && (isAdminPage(path) || isAdminApi(path)) && request.headers.get('Origin') !== url.origin) {
    return isAdminApi(path)
      ? json(403, 'Permintaan ditolak.')
      : new Response('Permintaan ditolak.', { status: 403, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'private, no-store', 'X-Robots-Tag': NOINDEX } });
  }

  const { seo, contentVersion } = await getRequestSettings();

  // 1. Indexing: noindex unless this is the canonical domain with indexing switched on.
  locals.indexable = isIndexable(url, seo);
  locals.today = jakartaDay();

  // 2. Authentication: only requests carrying the cookie cost a session lookup.
  const token = sessionToken(request);
  const session = token ? await readSession(token) : null;
  if (session) {
    const { renewed: _renewed, ...admin } = session;
    locals.admin = admin;
  } else {
    locals.admin = undefined;
  }
  // Preview (drafts, reference images) only for a logged-in admin who asks for it with ?pratinjau=1,
  // and never while a password change is still required.
  locals.preview = !!locals.admin && !locals.admin.mustChangePassword && url.searchParams.get('pratinjau') === '1';

  const guard = adminGuard(url, locals.admin);
  let response: Response;
  if (guard && 'redirect' in guard) {
    response = new Response(null, { status: 302, headers: { Location: guard.redirect } });
  } else if (guard) {
    response = guard.status === 401 ? json(401, 'Sesi berakhir. Silakan masuk lagi.') : json(403, 'Ganti kata sandi terlebih dahulu.');
  } else {
    // 3. Edge cache for anonymous public GETs only (cachedResponse skips /admin, /api, /media and non-200;
    //    /media/* routes set their own immutable cache headers).
    response = await cachedResponse(request, () => next(), contentVersion, !locals.admin && !locals.preview);
  }

  const out = new Response(response.body, response);
  // Do not append Set-Cookie when the handler already set one (login / logout / password change).
  if (!response.headers.has('Set-Cookie')) {
    if (session?.renewed) out.headers.append('Set-Cookie', sessionCookie(token!));
    else if (token && !session) out.headers.append('Set-Cookie', sessionCookie(''));
  }
  // Admin pages, API answers and pages rendered for a logged-in admin must never be stored by a shared cache.
  // (/media sets its own headers: immutable for approved files, private for reference files.)
  const personal = (locals.admin || locals.preview) && !path.startsWith('/media/');
  if (adminArea || personal) out.headers.set('Cache-Control', 'private, no-store');
  if (!locals.indexable || locals.preview || locals.admin || adminArea) out.headers.set('X-Robots-Tag', NOINDEX);
  return out;
});
