import { describe, expect, it } from 'vitest';
import { cloudflareBeaconToken } from '../../src/lib/analytics';

const TOKEN = '0123456789abcdef0123456789abcdef';

describe('cloudflareBeaconToken', () => {
  it('returns the token for a Cloudflare provider and a 32-hex token', () => {
    expect(cloudflareBeaconToken({ provider: 'Cloudflare', measurementId: TOKEN })).toBe(TOKEN);
    expect(cloudflareBeaconToken({ provider: 'cloudflare web analytics', measurementId: ` ${TOKEN} ` })).toBe(TOKEN);
  });

  it('is off when nothing or something else is configured', () => {
    expect(cloudflareBeaconToken(undefined)).toBeUndefined();
    expect(cloudflareBeaconToken({})).toBeUndefined();
    expect(cloudflareBeaconToken({ provider: 'Cloudflare' })).toBeUndefined();
    expect(cloudflareBeaconToken({ provider: 'Google Analytics', measurementId: TOKEN })).toBeUndefined();
    expect(cloudflareBeaconToken({ provider: 'Cloudflare', measurementId: 'G-ABC123' })).toBeUndefined();
  });

  it('rejects anything that could break out of the script attribute', () => {
    expect(cloudflareBeaconToken({ provider: 'Cloudflare', measurementId: `${TOKEN}"><script>` })).toBeUndefined();
  });
});
