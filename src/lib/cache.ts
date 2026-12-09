// Edge cache for public pages (Cache API). Admin saves bump `content_version`, which changes every
// cache key, so stale pages simply stop being hit. Note: the Cache API is a no-op on *.workers.dev.
import { getContentVersion } from './repo/public';

export const EDGE_TTL = 300;
export const PAGE_CACHE_CONTROL = `public, max-age=0, s-maxage=${EDGE_TTL}`;

/** `/admin`, `/api` and `/media` (served with its own headers) are never page-cached. */
export const isCacheablePath = (path: string) => !/^\/(?:admin|api|media)(?:\/|$)/.test(path);

/** Allowlisted query params that change the rendered page; everything else is stripped for the cache key. */
const CACHE_QUERY = new Set(['kategori', 'q', 'model', 'transmisi', 'wilayah']);

export function cacheKey(url: string, version: number): string {
  const u = new URL(url);
  const keep = new URLSearchParams();
  for (const [k, v] of u.searchParams) {
    if (CACHE_QUERY.has(k)) keep.set(k, v);
  }
  u.search = keep.toString();
  u.searchParams.set('__v', String(version));
  return u.href;
}

const edgeCache = (): Cache | undefined => (globalThis as { caches?: CacheStorage & { default?: Cache } }).caches?.default;

/**
 * Serves anonymous GETs of public paths from `caches.default` keyed by `<url>?__v=<version>`;
 * renders, and stores only status-200 responses without cookies. Everything else just renders.
 * Pass `version` when the caller has already read it (saves a D1 read).
 */
export async function cachedResponse(
  request: Request, render: () => Promise<Response>, version?: number, anonymous = true,
): Promise<Response> {
  const url = new URL(request.url);
  const cache = edgeCache();
  const revalidate = /\bno-cache\b/i.test(request.headers.get('Cache-Control') ?? '');
  if (!cache || request.method !== 'GET' || !anonymous || !isCacheablePath(url.pathname) || revalidate) return render();
  const key = new Request(cacheKey(request.url, version ?? await getContentVersion()), { method: 'GET' });
  try {
    const hit = await cache.match(key);
    if (hit) return new Response(hit.body, hit);
  } catch {
    // A cache failure must never break the page.
  }
  const response = await render();
  if (response.status !== 200 || response.headers.has('Set-Cookie')) return response;
  const out = new Response(response.body, response);
  out.headers.set('Cache-Control', PAGE_CACHE_CONTROL);
  try {
    await cache.put(key, out.clone());
  } catch {
    // ignore
  }
  return out;
}
