// Login throttling counted in D1 (`login_attempts`): 5 failures per email or 20 per IP within a
// 15-minute window lock that key for 15 minutes (the window restarts when the limit is reached).
import { env } from 'cloudflare:workers';

export const WINDOW_MS = 15 * 60_000;
export const EMAIL_LIMIT = 5;
export const IP_LIMIT = 20;

const emailKey = (email: string) => `email:${email.trim().toLowerCase()}`;
const ipKey = (ip: string) => `ip:${ip}`;

export async function loginAllowed(email: string, ip: string): Promise<boolean> {
  const cutoff = new Date(Date.now() - WINDOW_MS).toISOString();
  type Row = { key: string; count: number; window_start: string };
  const { results } = await env.DB.prepare('SELECT key, count, window_start FROM login_attempts WHERE key IN (?, ?)')
    .bind(emailKey(email), ipKey(ip))
    .all<Row>();
  return !results.some((r: Row) => r.window_start > cutoff && r.count >= (r.key.startsWith('ip:') ? IP_LIMIT : EMAIL_LIMIT));
}

/** One atomic upsert per key: a stale window restarts at 1; reaching the limit restarts the window (lock start). */
const upsert = (key: string, limit: number, now: string, cutoff: string) =>
  env.DB.prepare(
    `INSERT INTO login_attempts (key, count, window_start) VALUES (?1, 1, ?2)
     ON CONFLICT(key) DO UPDATE SET
       count = CASE WHEN window_start <= ?3 THEN 1 ELSE count + 1 END,
       window_start = CASE WHEN window_start <= ?3 THEN ?2 WHEN count + 1 >= ?4 THEN ?2 ELSE window_start END`,
  ).bind(key, now, cutoff, limit);

export async function recordFailure(email: string, ip: string): Promise<void> {
  const now = new Date();
  const cutoff = new Date(now.getTime() - WINDOW_MS).toISOString();
  await env.DB.batch([
    upsert(emailKey(email), EMAIL_LIMIT, now.toISOString(), cutoff),
    upsert(ipKey(ip), IP_LIMIT, now.toISOString(), cutoff),
  ]);
}

export async function clearFailures(email: string): Promise<void> {
  await env.DB.prepare('DELETE FROM login_attempts WHERE key = ?').bind(emailKey(email)).run();
}
