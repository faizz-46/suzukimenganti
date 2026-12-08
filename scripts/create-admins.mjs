// Creates or resets the three admin accounts.  Usage: node scripts/create-admins.mjs --local | --remote --yes
// Input:  .secrets/admins.json  [{ "name": "...", "email": "..." }] × 3
// Output: .secrets/admin-passwords.txt  (`name <email>: password`). Both live in the git-ignored .secrets/ folder.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildAdminsSql, passwordsText, validateAdmins } from './admins-lib.mjs';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const args = process.argv.slice(2);
const remote = args.includes('--remote');
const local = args.includes('--local');

function fail(message) {
  console.error(message);
  process.exit(1);
}

if (remote === local) fail('Gunakan tepat satu: --local atau --remote.');
if (remote && !args.includes('--yes')) fail('Mengatur ulang admin di database produksi. Tambahkan --yes untuk melanjutkan; tidak ada yang diubah.');

const secrets = join(root, '.secrets');
const gitignore = readFileSync(join(root, '.gitignore'), 'utf8');
if (!/^\.secrets\/?$/m.test(gitignore)) fail('.secrets/ belum ada di .gitignore; dibatalkan.');

const input = join(secrets, 'admins.json');
if (!existsSync(input)) fail('File .secrets/admins.json tidak ditemukan.');
let admins;
try {
  admins = validateAdmins(JSON.parse(readFileSync(input, 'utf8').replace(/^﻿/, '')));
} catch (e) {
  fail(e instanceof SyntaxError ? 'File .secrets/admins.json bukan JSON yang valid.' : e.message);
}

const { sql, passwords } = await buildAdminsSql(admins);
mkdirSync(secrets, { recursive: true });
const sqlFile = join(secrets, `admins-${Date.now()}.sql`);
writeFileSync(sqlFile, sql, { mode: 0o600 });
let status;
try {
  const r = spawnSync('npx', ['wrangler', 'd1', 'execute', 'suzuki-db', remote ? '--remote' : '--local', `--file="${sqlFile}"`], {
    cwd: root, stdio: ['inherit', 'ignore', 'inherit'], shell: true,
  });
  status = r.status;
} finally {
  // The SQL contains password hashes: never leave it behind.
  rmSync(sqlFile, { force: true });
}
if (status !== 0) fail('wrangler d1 execute gagal; kata sandi tidak disimpan.');

const output = join(secrets, 'admin-passwords.txt');
writeFileSync(output, passwordsText(passwords), { mode: 0o600 });
console.log(output);
