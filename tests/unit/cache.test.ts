import { beforeEach, describe, expect, it } from 'vitest';
import { cacheKey, cachedResponse, isCacheablePath } from '../../src/lib/cache';
import { bumpContentVersion } from '../../src/lib/repo/public';
import { applySeed } from './fixtures/seed';

beforeEach(applySeed);

describe('cache helpers', () => {
  it('versions the cache key', () => {
    expect(cacheKey('https://a.test/mobil/', 7)).toBe('https://a.test/mobil/?__v=7');
    expect(cacheKey('https://a.test/mobil/?kategori=x', 7)).toBe('https://a.test/mobil/?kategori=x&__v=7');
  });

  it('only caches public paths', () => {
    expect(isCacheablePath('/')).toBe(true);
    expect(isCacheablePath('/mobil/fronx/')).toBe(true);
    for (const p of ['/admin/', '/admin', '/api/admin/x', '/media/img/1/850.webp']) expect(isCacheablePath(p)).toBe(false);
  });
});

describe('cachedResponse', () => {
  let renders = 0;
  const render = (status = 200) => async () => {
    renders++;
    return new Response(`body ${renders}`, { status, headers: { 'Content-Type': 'text/html' } });
  };
  const get = (path: string, init?: RequestInit) => new Request(`https://cache.test${path}`, init);

  it('serves a cached copy of an anonymous GET 200 until the content version changes', async () => {
    renders = 0;
    const first = await cachedResponse(get('/a/'), render());
    expect(await first.text()).toBe('body 1');
    expect(first.headers.get('Cache-Control')).toContain('s-maxage=300');
    expect(await (await cachedResponse(get('/a/'), render())).text()).toBe('body 1');
    await bumpContentVersion();
    expect(await (await cachedResponse(get('/a/'), render())).text()).toBe('body 2');
  });

  it('skips the cache when the request asks for no-cache', async () => {
    renders = 0;
    expect(await (await cachedResponse(get('/d/'), render())).text()).toBe('body 1');
    const fresh = await cachedResponse(get('/d/', { headers: { 'Cache-Control': 'no-cache' } }), render());
    expect(await fresh.text()).toBe('body 2');
  });

  it('does not cache non-200, non-GET or admin paths', async () => {
    renders = 0;
    await cachedResponse(get('/b/'), render(404));
    expect(await (await cachedResponse(get('/b/'), render())).text()).toBe('body 2');
    await cachedResponse(get('/c/', { method: 'POST' }), render());
    expect(await (await cachedResponse(get('/c/', { method: 'POST' }), render())).text()).toBe('body 4');
    await cachedResponse(get('/admin/'), render());
    expect(await (await cachedResponse(get('/admin/'), render())).text()).toBe('body 6');
  });
});
