import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { generatePassword, hashPassword, PASSWORD_CHARSET, verifyPassword } from '../../src/lib/auth/password';
import { createSession, destroySession, hashToken, readSession, sessionCookie, SESSION_COOKIE } from '../../src/lib/auth/session';
import { clearFailures, loginAllowed, recordFailure } from '../../src/lib/auth/limits';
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
    expect(sessionCookie('')).toContain('Max-Age=0');
  });
});

describe('login limits', () => {
  it('locks an email after 5 failures until the window passes', async () => {
    for (let i = 0; i < 4; i++) await recordFailure('Uji@Contoh.test', '1.1.1.1');
    expect(await loginAllowed('uji@contoh.test', '1.1.1.1')).toBe(true);
    await recordFailure('uji@contoh.test', '1.1.1.1');
    expect(await loginAllowed('uji@contoh.test', '1.1.1.1')).toBe(false);
    expect(await loginAllowed('uji@contoh.test', '2.2.2.2')).toBe(false);
    expect(await loginAllowed('lain@contoh.test', '2.2.2.2')).toBe(true);
    const past = new Date(Date.now() - 15 * 60_000 - 1000).toISOString();
    await env.DB.prepare("UPDATE login_attempts SET window_start = ? WHERE key = 'email:uji@contoh.test'").bind(past).run();
    expect(await loginAllowed('uji@contoh.test', '2.2.2.2')).toBe(true);
    // A failure after the window starts a new count.
    await recordFailure('uji@contoh.test', '2.2.2.2');
    expect(await loginAllowed('uji@contoh.test', '2.2.2.2')).toBe(true);
  });

  it('locks an IP after 20 failures across emails', async () => {
    for (let i = 0; i < 19; i++) await recordFailure(`a${i}@contoh.test`, '9.9.9.9');
    expect(await loginAllowed('baru@contoh.test', '9.9.9.9')).toBe(true);
    await recordFailure('a19@contoh.test', '9.9.9.9');
    expect(await loginAllowed('baru@contoh.test', '9.9.9.9')).toBe(false);
    expect(await loginAllowed('baru@contoh.test', '8.8.8.8')).toBe(true);
  });

  it('clears the email counter on success', async () => {
    for (let i = 0; i < 5; i++) await recordFailure('uji@contoh.test', '1.1.1.1');
    await clearFailures('uji@contoh.test');
    expect(await loginAllowed('uji@contoh.test', '3.3.3.3')).toBe(true);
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
