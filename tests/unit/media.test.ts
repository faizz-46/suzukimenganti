import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { serveMedia } from '../../src/lib/media';
import { applySeed } from './fixtures/seed';

beforeEach(async () => {
  await applySeed();
  await env.MEDIA.put('img/1/850.webp', new Uint8Array([1, 2, 3]), { httpMetadata: { contentType: 'image/webp' } });
  await env.MEDIA.put('img/2/850.webp', new Uint8Array([4, 5]), { httpMetadata: { contentType: 'image/webp' } });
});

describe('serveMedia', () => {
  it('serves approved media with immutable caching', async () => {
    await env.DB.prepare("UPDATE media SET rights = 'approved' WHERE id = 1").run();
    const res = await serveMedia('img/1/850.webp');
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('image/webp');
    expect(res.headers.get('Cache-Control')).toBe('public, max-age=31536000, immutable');
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
  });

  it('404s reference, unknown, missing and malformed keys', async () => {
    for (const key of ['img/2/850.webp', 'img/999/850.webp', 'img/1/480.webp', '../x', 'img/1/', 'other/1/a.webp']) {
      if (key === 'img/1/480.webp') await env.DB.prepare("UPDATE media SET rights = 'approved' WHERE id = 1").run();
      expect((await serveMedia(key)).status, key).toBe(404);
    }
  });
});
