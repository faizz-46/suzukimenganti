// Pure access decision for /admin and /api/admin, used by src/middleware.ts.
import type { SessionAdmin } from './session';

export const LOGIN_PATH = '/admin/masuk/';
export const LOGOUT_PATH = '/admin/keluar/';
export const CHANGE_PASSWORD_PATH = '/admin/akun/sandi/';

export const isAdminPage = (path: string) => /^\/admin(?:\/|$)/.test(path);
export const isAdminApi = (path: string) => /^\/api\/admin(?:\/|$)/.test(path);
export const isApi = (path: string) => /^\/api(?:\/|$)/.test(path);

const withSlash = (path: string) => (path.endsWith('/') ? path : `${path}/`);

export type GuardResult = { redirect: string } | { status: 401 | 403 } | null;

/** null = let the request through. */
export function adminGuard(url: URL, admin: SessionAdmin | undefined): GuardResult {
  const path = url.pathname;
  const page = isAdminPage(path);
  const api = isAdminApi(path);
  if (!page && !api) return null;
  const normal = withSlash(path);
  if (!admin) {
    if (api) return { status: 401 };
    if (normal === LOGIN_PATH) return null;
    return { redirect: `${LOGIN_PATH}?lanjut=${encodeURIComponent(path + url.search)}` };
  }
  if (admin.mustChangePassword && ![CHANGE_PASSWORD_PATH, LOGOUT_PATH, LOGIN_PATH].includes(normal)) {
    return api ? { status: 403 } : { redirect: CHANGE_PASSWORD_PATH };
  }
  return null;
}
