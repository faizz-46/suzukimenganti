import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { generatePassword, hashPassword, PASSWORD_CHARSET, verifyPassword } from '../../src/lib/auth/password';
import { createSession, destroySession, hashToken, readSession, sessionCookie, SESSION_COOKIE } from '../../src/lib/auth/session';
import { clearFailures, loginAllowed, reserveAttempt } from '../../src/lib/auth/limits';
import { adminGuard } from '../../src/lib/auth/guard';

let adminId: number;

beforeEach(async () => {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM sessions'),
    env.DB.prepare('DELETE FROM login_attempts'),
    env.DB.prepare('DELETE FROM admins'),
  ]);
  const row = await env.DB.prepare(
    `INSERT INTO admins (email, name, password_hash, password_salt, password_iterations, must_change_password)
     VALUES ('uji@contoh.test', 'Admin Uji', 'x', 'y', 100000, 0) RETURNING id`,
  ).first<{ id: number }>();
  adminId = row!.id;
});

describe('password', () => {
  it('hashes and verifies', async () => {
    const stored = await hashPassword('rahasia-yang-panjang');
    expect(await verifyPassword('rahasia-yang-panjang', stored)).toBe(true);
    expect(await verifyPassword('rahasia-yang-salah', stored)).toBe(false);
  });

  it('uses PBKDF2 with 100000 iterations, a 16-byte salt and a 32-byte key', async () => {
    const stored = await hashPassword('abc');
    expect(stored.iterations).toBe(100000);
    expect(atob(stored.salt)).toHaveLength(16);
    expect(atob(stored.hash)).toHaveLength(32);
    // Same password, new salt → different hash.
    expect((await hashPassword('abc')).hash).not.toBe(stored.hash);
  });

  it('generates 24-character passwords from the charset, all unique', () => {
    const all = new Set<string>();
    for (let i = 0; i < 50; i++) {
      const pw = generatePassword();
      expect(pw).toHaveLength(24);
      expect(pw).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789\-_]{24}$/);
      all.add(pw);
    }
    expect(all.size).toBe(50);
    expect(PASSWORD_CHARSET).toBe('ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789-_');
  });
});

describe('sessions', () => {
  it('stores only the SHA-256 hash of the token', async () => {
    const token = await createSession(adminId);
    expect(token.length).toBeGreaterThanOrEqual(43); // 32 bytes, base64url
    const rows = await env.DB.prepare('SELECT token_hash, expires_at FROM sessions').all<{ token_hash: string; expires_at: string }>();
    expect(rows.results).toHaveLength(1);
    expect(rows.results[0].token_hash).not.toBe(token);
    expect(rows.results[0].token_hash).toBe(await hashToken(token));
    expect(rows.results[0].token_hash).toMatch(/^[0-9a-f]{64}$/);
    const days = (Date.parse(rows.results[0].expires_at) - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(6.99);
    expect(days).toBeLessThanOrEqual(7);
  });

  it('reads a live session and returns the admin', async () => {
    const token = await createSession(adminId);
    expect(await readSession(token)).toEqual({ id: adminId, email: 'uji@contoh.test', name: 'Admin Uji', mustChangePassword: false, renewed: false });
    expect(await readSession('bukan-token')).toBeNull();
    expect(await readSession('')).toBeNull();
  });

  it('returns null for an expired session and removes it', async () => {
    const token = await createSession(adminId);
    await env.DB.prepare('UPDATE sessions SET expires_at = ?').bind(new Date(Date.now() - 1000).toISOString()).run();
    expect(await readSession(token)).toBeNull();
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM sessions').first<{ n: number }>();
    expect(n!.n).toBe(0);
  });

  it('slides the expiry when less than 6 days remain', async () => {
    const token = await createSession(adminId);
    const soon = new Date(Date.now() + 2 * 86_400_000).toISOString();
    await env.DB.prepare('UPDATE sessions SET expires_at = ?').bind(soon).run();
    const s = await readSession(token);
    expect(s?.renewed).toBe(true);
    const row = await env.DB.prepare('SELECT expires_at FROM sessions').first<{ expires_at: string }>();
    expect(Date.parse(row!.expires_at) - Date.now()).toBeGreaterThan(6.99 * 86_400_000);
  });

  it('destroys a session', async () => {
    const token = await createSession(adminId);
    await destroySession(token);
    expect(await readSession(token)).toBeNull();
  });

  it('builds the session cookie', () => {
    expect(SESSION_COOKIE).toBe('sb_session');
    const c = sessionCookie('abc');
    expect(c).toMatch(/^sb_session=abc; /);
    for (const part of ['HttpOnly', 'Secure', 'SameSite=Lax', 'Path=/', 'Max-Age=604800']) expect(c).toContain(part);
    expect(c).not.toContain('Domain=');
    expect(sessionCookie('')).toContain('Max-Age=0');
    expect(sessionCookie('tok', 'admin.suzukipusatjatim.id')).toContain('Domain=.suzukipusatjatim.id');
    expect(sessionCookie('tok', 'admin.localhost')).not.toContain('Domain=');
  });
});

describe('login limits', () => {
  const reserveN = async (n: number, email: string, ip: string) => {
    const out: boolean[] = [];
    for (let i = 0; i < n; i++) out.push(await reserveAttempt(email, ip));
    return out;
  };

  it('admits 5 attempts per email, then refuses until the window passes', async () => {
    expect(await reserveN(5, 'Uji@Contoh.test', '1.1.1.1')).toEqual([true, true, true, true, true]);
    expect(await loginAllowed('uji@contoh.test', '1.1.1.1')).toBe(false);
    // The 6th attempt is refused before any password check, from any IP.
    expect(await reserveAttempt('uji@contoh.test', '2.2.2.2')).toBe(false);
    expect(await reserveAttempt('lain@contoh.test', '2.2.2.2')).toBe(true);
    // Refused attempts do not extend the lock: once the window has passed it opens again.
    const past = new Date(Date.now() - 15 * 60_000 - 1000).toISOString();
    await env.DB.prepare("UPDATE login_attempts SET window_start = ? WHERE key = 'email:uji@contoh.test'").bind(past).run();
    expect(await loginAllowed('uji@contoh.test', '2.2.2.2')).toBe(true);
    // An attempt after the window starts a new count at 1.
    expect(await reserveAttempt('uji@contoh.test', '2.2.2.2')).toBe(true);
    const row = await env.DB.prepare("SELECT count FROM login_attempts WHERE key = 'email:uji@contoh.test'").first<{ count: number }>();
    expect(row!.count).toBe(1);
  });

  it('admits at most 5 of 10 concurrent attempts for one email', async () => {
    const results = await Promise.all(Array.from({ length: 10 }, (_, i) => reserveAttempt('uji@contoh.test', `10.0.0.${i}`)));
    expect(results.filter(Boolean)).toHaveLength(5);
    expect(await loginAllowed('uji@contoh.test', '10.0.0.99')).toBe(false);
  });

  it('admits at most 20 of 30 concurrent attempts from one IP', async () => {
    const results = await Promise.all(Array.from({ length: 30 }, (_, i) => reserveAttempt(`a${i}@contoh.test`, '9.9.9.9')));
    expect(results.filter(Boolean)).toHaveLength(20);
    expect(await reserveAttempt('baru@contoh.test', '9.9.9.9')).toBe(false);
    expect(await reserveAttempt('baru@contoh.test', '8.8.8.8')).toBe(true);
  });

  it('clears the email counter and returns the IP reservation on success', async () => {
    await reserveN(4, 'uji@contoh.test', '1.1.1.1');
    await clearFailures('uji@contoh.test', '1.1.1.1');
    expect(await reserveN(5, 'uji@contoh.test', '3.3.3.3')).toEqual([true, true, true, true, true]);
    const ip = await env.DB.prepare("SELECT count FROM login_attempts WHERE key = 'ip:1.1.1.1'").first<{ count: number }>();
    expect(ip!.count).toBe(3);
  });
});

describe('admin guard', () => {
  const admin = { id: 1, email: 'a@b.c', name: 'A', mustChangePassword: false };
  const url = (p: string) => new URL(`https://situs.test${p}`);

  it('sends anonymous admin pages to the login page with lanjut', () => {
    expect(adminGuard(url('/admin/'), undefined)).toEqual({ redirect: '/admin/masuk/?lanjut=%2Fadmin%2F' });
    expect(adminGuard(url('/admin/harga/?model=3'), undefined)).toEqual({ redirect: '/admin/masuk/?lanjut=%2Fadmin%2Fharga%2F%3Fmodel%3D3' });
    expect(adminGuard(url('/admin/masuk/'), undefined)).toBeNull();
    expect(adminGuard(url('/mobil/'), undefined)).toBeNull();
    expect(adminGuard(url('/administrasi/'), undefined)).toBeNull();
  });

  it('answers anonymous admin API calls with 401', () => {
    expect(adminGuard(url('/api/admin/upload'), undefined)).toEqual({ status: 401 });
    expect(adminGuard(url('/api/admin/upload'), admin)).toBeNull();
  });

  it('lets a logged-in admin through', () => {
    expect(adminGuard(url('/admin/'), admin)).toBeNull();
  });

  it('sends admins who must change their password to /admin/akun/sandi/', () => {
    const must = { ...admin, mustChangePassword: true };
    expect(adminGuard(url('/admin/'), must)).toEqual({ redirect: '/admin/akun/sandi/' });
    expect(adminGuard(url('/admin/mobil/'), must)).toEqual({ redirect: '/admin/akun/sandi/' });
    expect(adminGuard(url('/admin/akun/sandi/'), must)).toBeNull();
    expect(adminGuard(url('/admin/keluar/'), must)).toBeNull();
    expect(adminGuard(url('/api/admin/upload'), must)).toEqual({ status: 403 });
  });
});
