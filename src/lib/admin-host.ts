// Admin CMS lives on admin.<apex> with browser paths stripped of `/admin` (and `/api/admin` → `/api`).
// Page files stay under src/pages/admin/; middleware rewrites inbound and redirects the public host.

export const DEFAULT_ADMIN_HOST = 'admin.suzukipusatjatim.id';
export const LOCAL_ADMIN_HOST = 'admin.localhost';

/** Apex hostname from an https SEO domain, or null. */
export function apexFromSeoDomain(seoDomain?: string | null): string | null {
  if (!seoDomain) return null;
  try {
    const host = new URL(seoDomain).hostname.toLowerCase();
    return host.replace(/^www\./, '') || null;
  } catch {
    return null;
  }
}

/** `admin.` + apex of the configured SEO domain, with a production fallback. */
export function adminHostname(seoDomain?: string | null): string {
  const apex = apexFromSeoDomain(seoDomain);
  return apex ? `admin.${apex}` : DEFAULT_ADMIN_HOST;
}

export function isLocalHostname(hostname: string): boolean {
  const h = hostname.toLowerCase().split(':')[0]!;
  return h === 'localhost' || h === '127.0.0.1' || h === '::1' || h.endsWith('.localhost');
}

/** True when this request should be treated as the admin CMS host. */
export function isAdminHost(url: URL, seoDomain?: string | null, adminHostEnv?: string | null): boolean {
  const host = url.hostname.toLowerCase();
  if (adminHostEnv && host === adminHostEnv.toLowerCase()) return true;
  if (host === LOCAL_ADMIN_HOST) return true;
  return host === adminHostname(seoDomain).toLowerCase();
}

/** Absolute origin for the admin host (same protocol/port as the current request when local). */
export function adminOrigin(url: URL, seoDomain?: string | null): string {
  if (isLocalHostname(url.hostname)) {
    const port = url.port ? `:${url.port}` : '';
    return `${url.protocol}//${LOCAL_ADMIN_HOST}${port}`;
  }
  return `https://${adminHostname(seoDomain)}`;
}

/** Approved public hostname when the SEO setting has no canonical domain yet. */
export const DEFAULT_PUBLIC_HOST = 'www.suzukipusatjatim.id';

/** Canonical public hostname: the host of the https SEO domain setting, else the approved default. */
export function publicHostname(seoDomain?: string | null): string {
  if (seoDomain) {
    try {
      const u = new URL(seoDomain);
      if (u.protocol === 'https:' && u.hostname) return u.hostname.toLowerCase();
    } catch { /* fall through to the default */ }
  }
  return DEFAULT_PUBLIC_HOST;
}

/**
 * 301/308 target when a request arrives on the other spelling of the canonical public host
 * (apex ↔ www), else null. Path and query are kept; when `slash` is set the canonical trailing slash
 * is added in the same hop so there is never a chain. Admin, local and workers.dev hosts never match.
 */
export function canonicalHostRedirect(url: URL, seoDomain: string | null | undefined, slash: boolean): string | null {
  const host = url.hostname.toLowerCase();
  if (isLocalHostname(host) || host.endsWith('.workers.dev')) return null;
  const target = publicHostname(seoDomain);
  const alias = target.startsWith('www.') ? target.slice(4) : `www.${target}`;
  if (host === target || host !== alias) return null;
  const path = `/${url.pathname.replace(/^[/\\]+/, '')}`;
  const slashed = slash && !path.endsWith('/') && !/\.[A-Za-z0-9]+$/.test(path.slice(path.lastIndexOf('/'))) ? `${path}/` : path;
  return `https://${target}${slashed}${url.search}`;
}

/** Absolute origin for the public site, on its canonical host so links never pass through a redirect. */
export function publicOrigin(url: URL, seoDomain?: string | null): string {
  if (isLocalHostname(url.hostname)) {
    const port = url.port ? `:${url.port}` : '';
    return `${url.protocol}//localhost${port}`;
  }
  if (seoDomain) return `https://${publicHostname(seoDomain)}`;
  const host = url.hostname.replace(/^admin\./i, '') || url.hostname;
  const alias = DEFAULT_PUBLIC_HOST.slice('www.'.length);
  return `https://${host === alias ? DEFAULT_PUBLIC_HOST : host}`;
}

/** Cookie Domain attribute for shared preview sessions, or null to omit (localhost). */
export function sessionCookieDomain(hostname: string): string | null {
  const h = hostname.toLowerCase().split(':')[0]!;
  if (isLocalHostname(h)) return null;
  const apex = h.replace(/^www\./, '').replace(/^admin\./, '');
  if (!apex || !apex.includes('.')) return null;
  return `.${apex}`;
}

export function isAdminPagePath(path: string): boolean {
  return /^\/admin(?:\/|$)/.test(path);
}

export function isAdminApiPath(path: string): boolean {
  return /^\/api\/admin(?:\/|$)/.test(path);
}

/** Internal Astro path → browser path on the admin host. */
export function toAdminBrowserPath(internalPath: string): string {
  if (internalPath === '/api/admin' || internalPath.startsWith('/api/admin/')) {
    const rest = internalPath.slice('/api/admin'.length);
    return rest ? `/api${rest}` : '/api';
  }
  if (internalPath === '/admin' || internalPath.startsWith('/admin/')) {
    const rest = internalPath.slice('/admin'.length);
    return rest || '/';
  }
  return internalPath;
}

/**
 * Browser path on the admin host → internal Astro path.
 * Returns null for static/public asset paths that must not be rewritten into /admin.
 */
export function toInternalAdminPath(browserPath: string): string | null {
  if (isAdminApiPath(browserPath) || isAdminPagePath(browserPath)) return browserPath;

  // `/media/` (exact) is the CMS library; `/media/<file>` are public R2 assets — do not rewrite those.
  if (
    browserPath.startsWith('/_astro/')
    || (browserPath.startsWith('/media/') && browserPath !== '/media/')
    || browserPath === '/favicon.ico'
    || browserPath === '/robots.txt'
    || browserPath === '/sitemap.xml'
  ) {
    return null;
  }

  if (browserPath === '/api' || browserPath.startsWith('/api/')) {
    const rest = browserPath === '/api' || browserPath === '/api/' ? '/' : browserPath.slice('/api'.length);
    return `/api/admin${rest.startsWith('/') ? rest : `/${rest}`}`;
  }

  if (browserPath === '/' || browserPath === '') return '/admin/';
  return `/admin${browserPath.startsWith('/') ? browserPath : `/${browserPath}`}`;
}

/** Helper for admin UI links: always the stripped browser path. */
export function adminPath(internalOrBrowserPath: string): string {
  if (isAdminPagePath(internalOrBrowserPath) || isAdminApiPath(internalOrBrowserPath)) {
    return toAdminBrowserPath(internalOrBrowserPath);
  }
  // Already a browser path under the admin host (e.g. `/masuk/`).
  return internalOrBrowserPath.startsWith('/') ? internalOrBrowserPath : `/${internalOrBrowserPath}`;
}

/** Public-host /admin or /api/admin URL → Location on the admin origin (prefix stripped). */
export function publicAdminRedirectLocation(url: URL, seoDomain?: string | null): string {
  const stripped = toAdminBrowserPath(url.pathname);
  return `${adminOrigin(url, seoDomain)}${stripped}${url.search}`;
}
