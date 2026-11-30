// Seed D1 + R2 from Phase 05 content.  Usage: node scripts/seed.mjs --local | --remote --yes
import { spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSeed } from './seed-lib.mjs';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const args = process.argv.slice(2);
const remote = args.includes('--remote');
const local = args.includes('--local');
if (remote === local) {
  console.error('Gunakan tepat satu: --local atau --remote. / Pass exactly one of --local or --remote.');
  process.exit(1);
}
if (remote && !args.includes('--yes')) {
  console.error('Seed ke database produksi akan MENGHAPUS data yang ada. Tambahkan --yes untuk melanjutkan. / Refusing --remote without --yes; nothing was changed.');
  process.exit(1);
}
const target = remote ? '--remote' : '--local';

const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
const readDir = (dir) =>
  Object.fromEntries(
    readdirSync(join(root, 'src/content', dir))
      .filter((f) => f.endsWith('.json'))
      .map((f) => [basename(f, '.json'), readJson(join(root, 'src/content', dir, f))]),
  );

const settingsDir = join(root, 'src/content/settings');
const input = {
  vehicles: readDir('vehicles'),
  articles: readDir('articles'),
  promotions: readDir('promotions'),
  prices: Object.values(readDir('prices')),
  settings: {
    homepage: readJson(join(settingsDir, 'homepage.json')),
    seo: readJson(join(settingsDir, 'seo.json')),
    profile: readJson(join(settingsDir, 'profile.json')),
    site: readJson(join(root, 'src/content/business/site.json')),
  },
  bytes: {},
};
const publicPath = (src) => join(root, 'public', src.replace(/^\//, ''));
const collectSrc = (o, out = new Set()) => {
  if (Array.isArray(o)) o.forEach((x) => collectSrc(x, out));
  else if (o && typeof o === 'object') {
    if (typeof o.src === 'string' && o.src.startsWith('/media/')) out.add(o.src);
    Object.values(o).forEach((x) => collectSrc(x, out));
  }
  return out;
};
for (const src of collectSrc(input)) input.bytes[src] = statSync(publicPath(src)).size;

const seed = buildSeed(input);
mkdirSync(join(root, '.wrangler'), { recursive: true });
const sqlFile = join(root, '.wrangler/seed.sql');
writeFileSync(sqlFile, seed.sql);

const wrangler = (argv) => {
  const r = spawnSync('npx', ['wrangler', ...argv], { cwd: root, stdio: 'inherit', shell: true });
  if (r.status !== 0) {
    console.error(`wrangler ${argv.slice(0, 3).join(' ')} gagal (exit ${r.status}).`);
    process.exit(r.status || 1);
  }
};

console.log(`Seeding D1 (${target.slice(2)})...`);
wrangler(['d1', 'execute', 'suzuki-db', target, `--file="${sqlFile}"`]);

for (const { src, key } of seed.mediaFiles) {
  console.log(`R2 put ${key} <- ${src}`);
  wrangler(['r2', 'object', 'put', `suzuki-media/${key}`, `--file="${publicPath(src)}"`, '--content-type=image/webp', target]);
}
console.log(`Selesai: ${seed.statements.length} pernyataan SQL, ${seed.mediaFiles.length} gambar.`);
