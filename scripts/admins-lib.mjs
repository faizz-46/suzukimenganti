// Pure logic of scripts/create-admins.mjs (no Node I/O, so unit tests can import it).
// Hashing is the app's own src/lib/auth/password.ts (Node 24+ strips its types on import).
import { generatePassword, hashPassword } from '../src/lib/auth/password.ts';

export const ADMIN_COUNT_ERROR = 'Isi tepat 3 admin di .secrets/admins.json.';
export const ADMIN_FIELD_ERROR = 'Setiap admin perlu "name" dan "email" yang valid di .secrets/admins.json.';
export const ADMIN_DUPLICATE_ERROR = 'Email admin di .secrets/admins.json tidak boleh sama.';

/** Checks `[{ name, email }]` × exactly 3; returns trimmed entries with lowercased emails. */
export function validateAdmins(list) {
  if (!Array.isArray(list) || list.length !== 3) throw new Error(ADMIN_COUNT_ERROR);
  const out = list.map((a) => {
    const name = typeof a?.name === 'string' ? a.name.trim() : '';
    const email = typeof a?.email === 'string' ? a.email.trim().toLowerCase() : '';
    if (!name || name.length > 80 || /[\u0000-\u001f\u007f]/.test(name) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) throw new Error(ADMIN_FIELD_ERROR);
    return { name, email };
  });
  if (new Set(out.map((a) => a.email)).size !== out.length) throw new Error(ADMIN_DUPLICATE_ERROR);
  return out;
}

const q = (s) => `'${String(s).replace(/'/g, "''")}'`;

/**
 * Upsert SQL for the admins (new generated passwords, must_change_password = 1, sessions ended)
 * plus the plain passwords for the one-time output file. Statements are separated by ";\n".
 */
export async function buildAdminsSql(admins, { generate = generatePassword, hash = hashPassword } = {}) {
  const passwords = [];
  const statements = [];
  for (const a of admins) {
    const password = generate();
    const p = await hash(password);
    passwords.push({ ...a, password });
    statements.push(
      `INSERT INTO admins (email, name, password_hash, password_salt, password_iterations, must_change_password) ` +
      `VALUES (${q(a.email)}, ${q(a.name)}, ${q(p.hash)}, ${q(p.salt)}, ${Number(p.iterations)}, 1) ` +
      `ON CONFLICT(email) DO UPDATE SET name = excluded.name, password_hash = excluded.password_hash, ` +
      `password_salt = excluded.password_salt, password_iterations = excluded.password_iterations, must_change_password = 1, ` +
      `updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')`,
      `DELETE FROM sessions WHERE admin_id IN (SELECT id FROM admins WHERE email = ${q(a.email)})`,
    );
  }
  return { sql: statements.join(';\n') + ';\n', passwords };
}

/** `name <email>: password` per line. */
export const passwordsText = (passwords) => passwords.map((p) => `${p.name} <${p.email}>: ${p.password}`).join('\n') + '\n';
