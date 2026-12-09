// Login throttling counted in D1 (`login_attempts`): 5 attempts per email or 20 per IP within a
// 15-minute window; the next attempt is refused and the key stays locked for 15 minutes from the
// attempt that reached the limit.
//
// The attempt is *reserved* atomically (upsert … RETURNING) before the password is checked, so a
// burst of parallel guesses cannot all pass a read-then-write check. A successful login gives its
// reservation back (`clearFailures`).
import { env } from 'cloudflare:workers';

export const WINDOW_MS = 15 * 60_000;
export const EMAIL_LIMIT = 5;
export const IP_LIMIT = 20;

const emailKey = (email: string) => `email:${email.trim().toLowerCase()}`;
const ipKey = (ip: string) => `ip:${ip}`;

type Row = { key: string; count: number; window_start: string };

/** Read-only check (no reservation): false while either key is locked. Used by tests. */
export async function loginAllowed(email: string, ip: string): Promise<boolean> {
  const cutoff = new Date(Date.now() - WINDOW_MS).toISOString();
  const [a, b] = await Promise.all([readCount(emailKey(email), cutoff), readCount(ipKey(ip), cutoff)]);
  return !a.locked && !b.locked;
}

/**
 * One atomic upsert per key. A stale window restarts at 1. The attempt that reaches the limit
 * restarts the window (the lock lasts 15 minutes from it); refused attempts beyond the limit are
 * counted but do not extend the lock.
 */
const reserve = (key: string, limit: number, now: string, cutoff: string) =>
  env.DB.prepare(
    `INSERT INTO login_attempts (key, count, window_start) VALUES (?1, 1, ?2)
     ON CONFLICT(key) DO UPDATE SET
       count = CASE WHEN window_start <= ?3 THEN 1 ELSE count + 1 END,
       window_start = CASE WHEN window_start <= ?3 THEN ?2 WHEN count + 1 = ?4 THEN ?2 ELSE window_start END
     RETURNING count`,
  ).bind(key, now, cutoff, limit);

const readCount = async (key: string, cutoff: string): Promise<{ count: number; locked: boolean; limit: number }> => {
  const limit = key.startsWith('ip:') ? IP_LIMIT : EMAIL_LIMIT;
  const row = await env.DB.prepare('SELECT count, window_start FROM login_attempts WHERE key = ?')
    .bind(key).first<{ count: number; window_start: string }>();
  if (!row || row.window_start <= cutoff) return { count: 0, locked: false, limit };
  return { count: row.count, locked: row.count >= limit, limit };
};

/**
 * Reserves one login attempt. If either dimension is already locked, only that dimension is
 * touched (so a locked email does not burn the IP budget, and vice versa). Returns false when
 * either is over its limit. Every reservation counts as a failure until `clearFailures`.
 */
export async function reserveAttempt(email: string, ip: string): Promise<boolean> {
  const now = new Date();
  const nowIso = now.toISOString();
  const cutoff = new Date(now.getTime() - WINDOW_MS).toISOString();
  const emailK = emailKey(email);
  const ipK = ipKey(ip);
  const [emailState, ipState] = await Promise.all([readCount(emailK, cutoff), readCount(ipK, cutoff)]);
  if (emailState.locked || ipState.locked) {
    // Bump only the locked key(s) so the open window is not wasted.
    const stmts = [];
    if (emailState.locked) stmts.push(reserve(emailK, EMAIL_LIMIT, nowIso, cutoff));
    if (ipState.locked) stmts.push(reserve(ipK, IP_LIMIT, nowIso, cutoff));
    if (stmts.length) await env.DB.batch(stmts);
    return false;
  }
  const [byEmail, byIp] = await env.DB.batch<{ count: number }>([
    reserve(emailK, EMAIL_LIMIT, nowIso, cutoff),
    reserve(ipK, IP_LIMIT, nowIso, cutoff),
  ]);
  const emailCount = byEmail.results[0]?.count ?? Infinity;
  const ipCount = byIp.results[0]?.count ?? Infinity;
  return emailCount <= EMAIL_LIMIT && ipCount <= IP_LIMIT;
}

/** After a successful login: reset the email counter and give the IP reservation back. */
export async function clearFailures(email: string, ip?: string): Promise<void> {
  const statements = [env.DB.prepare('DELETE FROM login_attempts WHERE key = ?').bind(emailKey(email))];
  if (ip !== undefined) {
    statements.push(env.DB.prepare('UPDATE login_attempts SET count = MAX(count - 1, 0) WHERE key = ?').bind(ipKey(ip)));
  }
  await env.DB.batch(statements);
}

/** Drop stale login_attempts windows and expired sessions (called on login). */
export async function pruneAuthState(): Promise<void> {
  const cutoff = new Date(Date.now() - WINDOW_MS).toISOString();
  const now = new Date().toISOString();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM login_attempts WHERE window_start <= ?').bind(cutoff),
    env.DB.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(now),
  ]);
}
