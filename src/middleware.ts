import { env } from 'cloudflare:workers';
import { defineMiddleware } from 'astro:middleware';
import {
  isAdminApiPath,
  isAdminHost,
  isAdminPagePath,
  publicAdminRedirectLocation,
  toAdminBrowserPath,
  toInternalAdminPath,
} from './lib/admin-host';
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

const redirect = (location: string, status = 301) =>
  new Response(null, { status, headers: { Location: location, 'X-Robots-Tag': NOINDEX, 'Cache-Control': 'private, no-store' } });

/** Strip /admin from a same-origin Location so browsers stay on prefix-free admin URLs. */
function stripAdminLocation(location: string, requestUrl: URL): string {
  try {
    const abs = new URL(location, requestUrl);
    if (abs.origin !== requestUrl.origin) return location;
    if (isAdminPagePath(abs.pathname) || isAdminApiPath(abs.pathname)) {
      return `${toAdminBrowserPath(abs.pathname)}${abs.search}${abs.hash}`;
    }
  } catch { /* keep */ }
  return location;
}

function withSessionCookie(out: Response, response: Response, token: string | undefined, session: Awaited<ReturnType<typeof readSession>>, hostname: string) {
  if (!response.headers.has('Set-Cookie')) {
    if (session?.renewed) out.headers.append('Set-Cookie', sessionCookie(token!, hostname));
    else if (token && !session) out.headers.append('Set-Cookie', sessionCookie('', hostname));
    return;
  }
  const cookies = typeof response.headers.getSetCookie === 'function' ? response.headers.getSetCookie() : [];
  if (!cookies.length) return;
  out.headers.delete('Set-Cookie');
  for (const c of cookies) {
    if (!c.startsWith('sb_session=')) {
      out.headers.append('Set-Cookie', c);
      continue;
    }
    const tokenPart = c.split(';')[0] ?? '';
    const value = tokenPart.slice('sb_session='.length);
    const clearing = /Max-Age=0/i.test(c) || value === '';
    out.headers.append('Set-Cookie', sessionCookie(clearing ? '' : value, hostname));
  }
}

export const onRequest = defineMiddleware(async (context, next) => {
  const { locals, request, url } = context;
  const path = url.pathname;
  const safe = request.method === 'GET' || request.method === 'HEAD';

  const { seo, contentVersion } = await getRequestSettings();
  const adminHostEnv = 'ADMIN_HOST' in env ? String((env as { ADMIN_HOST?: string }).ADMIN_HOST ?? '') : '';
  const adminHost = isAdminHost(url, seo.domain, adminHostEnv || null);

  // Public site: never serve CMS — send browsers to the admin subdomain (prefix stripped).
  if (!adminHost && (isAdminPagePath(path) || isAdminApiPath(path))) {
    return redirect(publicAdminRedirectLocation(url, seo.domain));
  }

  // Admin host: map prefix-free browser paths onto internal /admin and /api/admin routes.
  // Both /masuk/ (rewritten) and /admin/masuk/ (legacy) are served; UI emits the stripped form.
  // We rewrite by calling next() against a rewritten request via context.rewrite — Astro may
  // re-enter middleware, so we must NOT 301-strip /admin on the admin host (that would loop).
  if (adminHost) {
    const internal = toInternalAdminPath(path);
    if (internal && internal !== path) {
      return context.rewrite(internal + url.search);
    }
  }

  const workUrl = url;
  const workPath = workUrl.pathname;

  // Canonical page URLs end with '/'. Done here because astro.config uses trailingSlash 'ignore'.
  const slashed = safe && !isApi(workPath) ? trailingSlashRedirect(workUrl) : null;
  if (slashed) {
    const location = adminHost ? stripAdminLocation(slashed, url) : slashed;
    return redirect(location);
  }

  const adminArea = isAdminPage(workPath) || isApi(workPath);

  // Requests that change data must come from this site (Origin header must match exactly).
  if (!safe && (isAdminPage(workPath) || isAdminApi(workPath)) && request.headers.get('Origin') !== url.origin) {
    return isAdminApi(workPath)
      ? json(403, 'Permintaan ditolak.')
      : new Response('Permintaan ditolak.', { status: 403, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'private, no-store', 'X-Robots-Tag': NOINDEX } });
  }

  locals.indexable = !adminHost && isIndexable(url, seo);
  locals.today = jakartaDay();

  const token = sessionToken(request);
  const session = token ? await readSession(token) : null;
  if (session) {
    const { renewed: _renewed, ...admin } = session;
    locals.admin = admin;
  } else {
    locals.admin = undefined;
  }
  locals.preview = !!locals.admin && !locals.admin.mustChangePassword && url.searchParams.get('pratinjau') === '1';

  const guard = adminGuard(workUrl, locals.admin);
  let response: Response;
  if (guard && 'redirect' in guard) {
    const dest = adminHost ? stripAdminLocation(guard.redirect, url) : guard.redirect;
    response = new Response(null, { status: 302, headers: { Location: dest } });
  } else if (guard) {
    response = guard.status === 401 ? json(401, 'Sesi berakhir. Silakan masuk lagi.') : json(403, 'Ganti kata sandi terlebih dahulu.');
  } else {
    response = await cachedResponse(request, () => next(), contentVersion, !locals.admin && !locals.preview && !adminHost);
  }

  const out = new Response(response.body, response);
  withSessionCookie(out, response, token, session, url.hostname);

  if (adminHost) {
    const loc = out.headers.get('Location');
    if (loc) out.headers.set('Location', stripAdminLocation(loc, url));
    out.headers.set('Cache-Control', 'private, no-store');
    out.headers.set('X-Robots-Tag', NOINDEX);
    return out;
  }

  const personal = (locals.admin || locals.preview) && !workPath.startsWith('/media/');
  if (adminArea || personal) out.headers.set('Cache-Control', 'private, no-store');
  if (!locals.indexable || locals.preview || locals.admin || adminArea) out.headers.set('X-Robots-Tag', NOINDEX);
  return out;
});
