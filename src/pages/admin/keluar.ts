import type { APIRoute } from 'astro';
import { destroySession, SESSION_COOKIE, sessionCookieOptions, sessionToken } from '../../lib/auth/session';

// Logout is POST only (the middleware has already checked Origin); a GET just goes back to the admin.
export const POST: APIRoute = async ({ request, cookies, url }) => {
  await destroySession(sessionToken(request));
  const opts = sessionCookieOptions(url.hostname);
  cookies.delete(SESSION_COOKIE, { path: opts.path, ...(opts.domain ? { domain: opts.domain } : {}) });
  return new Response(null, { status: 303, headers: { Location: '/masuk/' } });
};

export const GET: APIRoute = () => new Response(null, { status: 302, headers: { Location: '/' } });
