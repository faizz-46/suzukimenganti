import type { APIRoute } from 'astro';
import { destroySession, sessionCookie, sessionToken } from '../../lib/auth/session';

// Logout is POST only (the middleware has already checked Origin); a GET just goes back to the admin.
export const POST: APIRoute = async ({ request, url }) => {
  await destroySession(sessionToken(request));
  return new Response(null, {
    status: 303,
    headers: { Location: '/masuk/', 'Set-Cookie': sessionCookie('', url.hostname) },
  });
};

export const GET: APIRoute = () => new Response(null, { status: 302, headers: { Location: '/' } });
