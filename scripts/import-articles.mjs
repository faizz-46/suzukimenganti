// Usage: node scripts/import-articles.mjs [--out file.sql]
// Reads scripts/seed-data/articles-i18n/*.json and writes INSERT-only SQL (drafts). Apply with
//   wrangler d1 execute suzuki-db --local|--remote --file <file.sql>
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { articleStatements, validateArticleFile } from './articles-lib.mjs';

const dir = resolve(fileURLToPath(new URL('..', import.meta.url)), 'scripts/seed-data/articles-i18n');
const files = readdirSync(dir).filter((f) => f.endsWith('.json')).sort().map((f) => {
  const data = JSON.parse(readFileSync(join(dir, f), 'utf8'));
  validateArticleFile(f, data);
  return data;
});
const sql = articleStatements(files).join('\n') + '\n';
const out = process.argv.indexOf('--out');
if (out > 0) writeFileSync(process.argv[out + 1], sql);
else process.stdout.write(sql);
console.error(`${files.length} article files -> ${sql.split('\n').length - 1} statements`);
