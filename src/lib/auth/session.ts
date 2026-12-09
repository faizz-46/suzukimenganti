// Admin sessions: a random 32-byte token lives only in the `sb_session` cookie; D1 stores its SHA-256.
import { env } from 'cloudflare:workers';
import { sessionCookieDomain } from '../admin-host';

export const SESSION_COOKIE = 'sb_session';
const DAY = 86_400_000;
export const SESSION_DAYS = 7;
/** Extend the session when less than this many days remain (sliding expiry). */
const RENEW_BELOW_DAYS = 6;

export type SessionAdmin = { id: number; email: string; name: string; mustChangePassword: boolean };

const toHex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const base64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export async function hashToken(token: string): Promise<string> {
  return toHex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)));
}

const expiry = (from = Date.now()) => new Date(from + SESSION_DAYS * DAY).toISOString();

/** Creates a session and returns the raw token (only ever sent to the browser). */
export async function createSession(adminId: number): Promise<string> {
  const token = base64url(crypto.getRandomValues(new Uint8Array(32)));
  await env.DB.prepare('INSERT INTO sessions (token_hash, admin_id, expires_at) VALUES (?, ?, ?)')
    .bind(await hashToken(token), adminId, expiry())
    .run();
  return token;
}

/**
 * Returns the session's admin, or null when the token is unknown or expired (expired rows are removed).
 * `renewed` is true when the expiry was just extended, so the caller can refresh the cookie.
 */
export async function readSession(token: string | undefined | null): Promise<(SessionAdmin & { renewed: boolean }) | null> {
  if (!token || token.length > 128) return null;
  const tokenHash = await hashToken(token);
  const row = await env.DB.prepare(
    `SELECT s.expires_at, a.id, a.email, a.name, a.must_change_password
       FROM sessions s JOIN admins a ON a.id = s.admin_id WHERE s.token_hash = ?`,
  ).bind(tokenHash).first<{ expires_at: string; id: number; email: string; name: string; must_change_password: number }>();
  if (!row) return null;
  const now = Date.now();
  const expires = Date.parse(row.expires_at);
  if (!(expires > now)) {
    await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(tokenHash).run();
    return null;
  }
  let renewed = false;
  if (expires - now < RENEW_BELOW_DAYS * DAY) {
    await env.DB.prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ?').bind(expiry(now), tokenHash).run();
    renewed = true;
  }
  return { id: row.id, email: row.email, name: row.name, mustChangePassword: row.must_change_password === 1, renewed };
}

export async function destroySession(token: string | undefined | null): Promise<void> {
  if (!token) return;
  await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await hashToken(token)).run();
}

/** Ends every session of one admin (password change / reset). */
export async function destroyAdminSessions(adminId: number): Promise<void> {
  await env.DB.prepare('DELETE FROM sessions WHERE admin_id = ?').bind(adminId).run();
}

/** Options for `Astro.cookies.set` / middleware `Set-Cookie` (shared Domain rules). */
export function sessionCookieOptions(hostname?: string): {
  path: string;
  httpOnly: boolean;
  secure: boolean;
  sameSite: 'lax';
  maxAge: number;
  domain?: string;
} {
  const domain = hostname ? sessionCookieDomain(hostname) : null;
  return {
    path: '/',
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    maxAge: SESSION_DAYS * DAY / 1000,
    ...(domain ? { domain } : {}),
  };
}

/**
 * `Set-Cookie` value. An empty token clears the cookie.
 * Pass the request hostname so production can set `Domain=.apex` for preview on the public site.
 */
export function sessionCookie(token: string, hostname?: string): string {
  const maxAge = token ? SESSION_DAYS * DAY / 1000 : 0;
  const domain = hostname ? sessionCookieDomain(hostname) : null;
  const domainPart = domain ? `; Domain=${domain}` : '';
  return `${SESSION_COOKIE}=${token}; Max-Age=${maxAge}; Path=/${domainPart}; HttpOnly; Secure; SameSite=Lax`;
}

/** Reads `sb_session` from a Cookie header. */
export function sessionToken(request: Request): string | undefined {
  const header = request.headers.get('Cookie');
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === SESSION_COOKIE) return rest.join('=') || undefined;
  }
  return undefined;
}
