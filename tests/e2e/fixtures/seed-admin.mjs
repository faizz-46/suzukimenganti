// E2E fixture: inserts one admin (must_change_password = 0) into the LOCAL D1 and clears login throttling.
// The password is random per run and written to .wrangler/e2e-admin.json (git-ignored) for the specs.
// Hashing mirrors src/lib/auth/password.ts: PBKDF2-SHA256, 100000 iterations, 16-byte salt, 32-byte key, base64.
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const email = 'e2e@contoh.test';
const password = Buffer.from(crypto.getRandomValues(new Uint8Array(18))).toString('base64url');

const salt = crypto.getRandomValues(new Uint8Array(16));
const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100000 }, key, 256);
const b64 = (bytes) => Buffer.from(bytes).toString('base64');

const sql = `DELETE FROM login_attempts;
INSERT INTO admins (email, name, password_hash, password_salt, password_iterations, must_change_password)
VALUES ('${email}', 'Admin E2E', '${b64(new Uint8Array(bits))}', '${b64(salt)}', 100000, 0)
ON CONFLICT(email) DO UPDATE SET password_hash = excluded.password_hash, password_salt = excluded.password_salt,
  password_iterations = excluded.password_iterations, must_change_password = 0;
UPDATE models SET status = 'published' WHERE slug IN ('xl7-hybrid', 'new-carry');
UPDATE articles SET status = 'published', published_on = '2026-01-01' WHERE slug = 'cek-harga-otr';
`;

mkdirSync(join(root, '.wrangler'), { recursive: true });
const sqlFile = join(root, '.wrangler/e2e-admin.sql');
writeFileSync(sqlFile, sql);
const r = spawnSync('npx', ['wrangler', 'd1', 'execute', 'suzuki-db', '--local', `--file="${sqlFile}"`], { cwd: root, stdio: 'inherit', shell: true });
if (r.status !== 0) process.exit(r.status || 1);
writeFileSync(join(root, '.wrangler/e2e-admin.json'), JSON.stringify({ email, password }));
console.log(`E2E admin ${email} ready.`);
