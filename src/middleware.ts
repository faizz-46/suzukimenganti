import { env } from 'cloudflare:workers';
import { defineMiddleware } from 'astro:middleware';
import {
  canonicalHostRedirect,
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

/**
 * `new Response(body, response)` can drop Set-Cookie. Always re-apply via getSetCookie()
 * — do not gate on headers.has('Set-Cookie') (unreliable across runtimes).
 * Without this, a successful login 303s with no cookie and the form reloads with no error.
 */
function withSessionCookie(out: Response, response: Response, token: string | undefined, session: Awaited<ReturnType<typeof readSession>>, hostname: string) {
  const cookies = typeof response.headers.getSetCookie === 'function' ? response.headers.getSetCookie() : [];
  if (cookies.length) {
    for (const c of cookies) {
      if (!c.startsWith('sb_session=')) {
        out.headers.append('Set-Cookie', c);
        continue;
      }
      const tokenPart = c.split(';')[0] ?? '';
      const value = tokenPart.slice('sb_session='.length);
      const clearing =
        /Max-Age=0/i.test(c) || value === '' || value === 'deleted' || /Expires=Thu,\s*01 Jan 1970/i.test(c);
      out.headers.append('Set-Cookie', sessionCookie(clearing ? '' : value, hostname));
    }
    return;
  }
  if (session?.renewed) out.headers.append('Set-Cookie', sessionCookie(token!, hostname));
  else if (token && !session) out.headers.append('Set-Cookie', sessionCookie('', hostname));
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

  // One public hostname: the apex (or www, whichever is not canonical) 301s to the canonical host, with the
  // trailing slash fixed in the same hop. 308 for non-GET keeps the method. Local and admin hosts are untouched.
  const hostTarget = adminHost ? null : canonicalHostRedirect(url, seo.domain, safe && !isApi(path));
  if (hostTarget) return redirect(hostTarget, safe ? 301 : 308);

  // Admin host: map prefix-free browser paths onto internal /admin and /api/admin routes.
  // Use next(internal) — not context.rewrite() — so this middleware still wraps Set-Cookie
  // after login (rewrite re-enters middleware and the outer return skipped cookie handling).
  const internal = adminHost ? toInternalAdminPath(path) : null;
  const needsRewrite = !!(internal && internal !== path);
  const workPath = needsRewrite ? internal! : path;
  const workUrl = needsRewrite ? new URL(internal! + url.search, url) : url;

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
    response = await cachedResponse(
      request,
      () => (needsRewrite ? next(internal! + url.search) : next()),
      contentVersion,
      !locals.admin && !locals.preview && !adminHost,
    );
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
