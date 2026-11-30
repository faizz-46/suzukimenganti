import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const entry = fileURLToPath(new URL('node_modules/astro/bin/astro.mjs', root));
const preload = fileURLToPath(new URL('scripts/local-env.mjs', root));
const port = process.argv[2] ?? '4321';
if (!/^\d{4,5}$/.test(port) || Number(port) < 1000 || Number(port) > 65535) throw new Error('Gunakan nomor port antara 1000 dan 65535.');

const env = { ...process.env, CMS_MODE: 'local' };
for (const name of ['SITE_STAGE', 'SITE_BASE', 'SITE_ORIGIN', 'SITE_OUTPUT', 'SITE_PRICING_DEMO']) delete env[name];
console.log(`Buka CMS: http://127.0.0.1:${port}/keystatic/`);
console.log(`Pratinjau konten: http://127.0.0.1:${port}/`);
const child = spawn(process.execPath, ['--import', preload, entry, 'dev', '--host', '127.0.0.1', '--port', port, '--ignore-lock'], {
  cwd: fileURLToPath(root), env, stdio: 'inherit',
});
child.on('error', error => { console.error(error.message); process.exitCode = 1; });
child.on('exit', (code, signal) => { process.exitCode = signal === 'SIGINT' ? 0 : code ?? 1; });
