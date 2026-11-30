import { defineMiddleware } from 'astro:middleware';
import { cachedResponse } from './lib/cache';
import { jakartaDay } from './lib/domain';
import { getRequestSettings } from './lib/repo/public';
import { isIndexable, NOINDEX, trailingSlashRedirect } from './lib/seo';

export const onRequest = defineMiddleware(async (context, next) => {
  const { locals, request, url } = context;
  // Canonical page URLs end with '/'. Done here because astro.config uses trailingSlash 'ignore'.
  const slashed = (request.method === 'GET' || request.method === 'HEAD') ? trailingSlashRedirect(url) : null;
  if (slashed) {
    return new Response(null, { status: 301, headers: { Location: slashed, 'X-Robots-Tag': NOINDEX } });
  }
  const { seo, contentVersion } = await getRequestSettings();

  // 1. Indexing: noindex unless this is the canonical domain with indexing switched on.
  locals.indexable = isIndexable(url, seo);
  locals.today = jakartaDay();

  // 2. Authentication — stub; the auth task replaces this with the session lookup.
  locals.admin = undefined;
  locals.preview = false;

  // 3. Edge cache for anonymous public GETs (cachedResponse skips /admin, /api, /media and non-200;
  //    /media/* routes set their own immutable cache headers).
  const response = await cachedResponse(request, () => next(), contentVersion, !locals.admin);

  const out = new Response(response.body, response);
  if (!locals.indexable) out.headers.set('X-Robots-Tag', NOINDEX);
  return out;
});
