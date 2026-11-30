import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';

describe('Cloudflare runtime', () => {
  it('has D1 and R2 bindings', async () => {
    expect(env.DB).toBeDefined();
    expect(env.MEDIA).toBeDefined();
    expect(await env.DB.prepare('select 1 as x').first()).toEqual({ x: 1 });
    await env.MEDIA.put('smoke/hello.txt', 'halo suzuki');
    const object = await env.MEDIA.get('smoke/hello.txt');
    expect(await object?.text()).toBe('halo suzuki');
  });
});
