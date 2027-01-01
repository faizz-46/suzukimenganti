// Visitor analytics settings (Pengaturan → SEO global). Cloudflare Web Analytics is cookieless and free;
// its site token is a 32-character hex string from the Cloudflare dashboard.

const CLOUDFLARE_PROVIDER = /^\s*cloudflare(?:\s+web\s+analytics)?\s*$/i;
const BEACON_TOKEN = /^[0-9a-f]{32}$/i;

/** The Cloudflare Web Analytics beacon token when the owner configured one, else undefined. */
export function cloudflareBeaconToken(analytics?: { provider?: string; measurementId?: string } | null): string | undefined {
  if (!analytics?.provider || !CLOUDFLARE_PROVIDER.test(analytics.provider)) return undefined;
  const token = analytics.measurementId?.trim();
  return token && BEACON_TOKEN.test(token) ? token : undefined;
}
