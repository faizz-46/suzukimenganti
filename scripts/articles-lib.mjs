// Pure: article content files -> INSERT-only SQL (one statement per line). No fs, so it runs in the workers test pool.
import { docToHtml, markdownToDoc, slugify } from './seed-lib.mjs';

const LANGS = ['id', 'en', 'jv'];

export function validateArticleFile(name, a) {
  const fail = (why) => { throw new Error(`${name}: ${why}`); };
  for (const key of ['slug', 'lang', 'title', 'category', 'description', 'seoTitle', 'metaDescription', 'richBody']) {
    if (typeof a[key] !== 'string' || !a[key].trim()) fail(`"${key}" is required`);
  }
  if (!LANGS.includes(a.lang)) fail(`unknown lang "${a.lang}"`);
  if (a.lang === 'id' && a.translationOf) fail('an Indonesian original cannot have translationOf');
  if (a.lang !== 'id' && !a.translationOf) fail('translationOf (slug of the Indonesian original) is required');
  if (a.seoTitle.length > 60) fail(`seoTitle is ${a.seoTitle.length} chars (max 60)`);
  if (a.metaDescription.length > 160) fail(`metaDescription is ${a.metaDescription.length} chars (max 160)`);
}

// SQL string literal; newlines become char(10) so every statement stays on one line.
const q = (value) => (value == null ? 'NULL' : `'${String(value).replace(/'/g, "''").replace(/\r?\n/g, "' || char(10) || '")}'`);
const idOf = (table, slug) => `(SELECT id FROM ${table} WHERE slug = ${q(slug)})`;

/** Never deletes or updates: a rerun skips rows that exist (slug is unique), so owner edits are kept. */
export function articleStatements(input) {
  // Originals first: a translation's translation_of subselect needs its original already inserted.
  const files = [...input].sort((a, b) => Number(b.lang === 'id') - Number(a.lang === 'id'));
  const out = [];
  const categories = new Set();
  for (const a of files) {
    const categorySlug = slugify(a.category);
    if (!categories.has(categorySlug)) {
      categories.add(categorySlug);
      out.push(`INSERT OR IGNORE INTO article_categories (slug, name, sort, updated_at) VALUES (${q(categorySlug)}, ${q(a.category)}, (SELECT COALESCE(MAX(sort), 0) + 1 FROM article_categories), strftime('%Y-%m-%dT%H:%M:%fZ','now'));`);
    }
  }
  for (const a of files) {
    const doc = markdownToDoc(a.richBody);
    out.push(`INSERT OR IGNORE INTO articles (slug, category_id, title, summary, body_json, body_html, status, lang, translation_of, seo_title, meta_description) VALUES (${q(a.slug)}, ${idOf('article_categories', slugify(a.category))}, ${q(a.title)}, ${q(a.description)}, ${q(JSON.stringify(doc))}, ${q(docToHtml(doc))}, 'draft', ${q(a.lang)}, ${a.translationOf ? idOf('articles', a.translationOf) : 'NULL'}, ${q(a.seoTitle)}, ${q(a.metaDescription)});`);
  }
  for (const a of files) {
    for (const model of a.relatedVehicles ?? []) {
      out.push(`INSERT OR IGNORE INTO article_models (article_id, model_id) SELECT a.id, m.id FROM articles a, models m WHERE a.slug = ${q(a.slug)} AND m.slug = ${q(model)};`);
    }
    for (const related of a.relatedArticles ?? []) {
      out.push(`INSERT OR IGNORE INTO article_links (article_id, related_id) SELECT a.id, r.id FROM articles a, articles r WHERE a.slug = ${q(a.slug)} AND r.slug = ${q(related)};`);
    }
  }
  return out;
}
