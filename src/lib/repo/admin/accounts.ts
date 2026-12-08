// Admin accounts: own password change and password reset for another admin.
import { z } from 'astro/zod';
import { asc, eq } from 'drizzle-orm';
import { getDb } from '../../db';
import { admins } from '../../../db/schema';
import { generatePassword, hashPassword, verifyPassword } from '../../auth/password';
import { destroyAdminSessions } from '../../auth/session';
import { nextTimestamp, ValidationError } from './common';

export const MIN_PASSWORD = 12;

export const passwordChangeSchema = z.object({
  current: z.string().min(1).max(1024),
  next: z.string().min(MIN_PASSWORD).max(1024),
  confirm: z.string().min(1).max(1024),
}).refine((v) => v.next === v.confirm, { message: 'Konfirmasi kata sandi tidak sama.', path: ['confirm'] });

export type AdminListItem = { id: number; name: string; email: string; mustChangePassword: boolean; createdAt: string };

export async function listAdmins(): Promise<AdminListItem[]> {
  const rows = await getDb().select({ id: admins.id, name: admins.name, email: admins.email, must: admins.mustChangePassword, createdAt: admins.createdAt })
    .from(admins).orderBy(asc(admins.name));
  return rows.map(({ must, ...r }) => ({ ...r, mustChangePassword: must === 1 }));
}

/**
 * Verifies the current password, stores the new one and clears must_change_password. All sessions
 * of the admin are ended; the caller starts a fresh session for the current browser.
 */
export async function changeOwnPassword(adminId: number, current: string, next: string): Promise<void> {
  const db = getDb();
  const row = await db.select().from(admins).where(eq(admins.id, adminId)).get();
  if (!row) throw new ValidationError({ _form: 'Akun tidak ditemukan.' });
  const ok = await verifyPassword(current, { hash: row.passwordHash, salt: row.passwordSalt, iterations: row.passwordIterations });
  if (!ok) throw new ValidationError({ current: 'Kata sandi saat ini salah.' });
  if (next.length < MIN_PASSWORD) throw new ValidationError({ next: `Minimal ${MIN_PASSWORD} karakter.` });
  if (next === current) throw new ValidationError({ next: 'Kata sandi baru harus berbeda dari kata sandi saat ini.' });
  const p = await hashPassword(next);
  await db.update(admins).set({
    passwordHash: p.hash, passwordSalt: p.salt, passwordIterations: p.iterations, mustChangePassword: 0, updatedAt: nextTimestamp(row.updatedAt),
  }).where(eq(admins.id, adminId)).run();
  await destroyAdminSessions(adminId);
}

/**
 * Gives another admin a new generated password (returned once, never stored in plain text),
 * sets must_change_password = 1 and ends that admin's sessions.
 */
export async function resetAdminPassword(targetId: number, actorId: number): Promise<{ name: string; email: string; password: string }> {
  if (targetId === actorId) throw new ValidationError({ _form: 'Gunakan "Ganti kata sandi" untuk akun Anda sendiri.' });
  const db = getDb();
  const row = await db.select().from(admins).where(eq(admins.id, targetId)).get();
  if (!row) throw new ValidationError({ _form: 'Akun tidak ditemukan.' });
  const password = generatePassword();
  const p = await hashPassword(password);
  await db.update(admins).set({
    passwordHash: p.hash, passwordSalt: p.salt, passwordIterations: p.iterations, mustChangePassword: 1, updatedAt: nextTimestamp(row.updatedAt),
  }).where(eq(admins.id, targetId)).run();
  await destroyAdminSessions(targetId);
  return { name: row.name, email: row.email, password };
}
