// Guarded saves and slug redirects shared by the admin repositories (models, articles, article categories).
import { env } from 'cloudflare:workers';
import { and, eq, inArray } from 'drizzle-orm';
import { getDb } from '../../db';
import { media, redirects } from '../../../db/schema';
import { ConflictError } from '../../forms';
import { ValidationError } from './common';

/** A drizzle query that can be turned into a D1 statement. */
export type Query = { toSQL(): { sql: string; params: unknown[] } };

export const toStmt = (q: Query) => {
  const { sql: text, params } = q.toSQL();
  return env.DB.prepare(text).bind(...params);
};

/** Tables with an `id` and `updated_at` that can be claimed (the name goes into SQL, so it is allowlisted). */
const GUARDED = new Set(['models', 'articles', 'article_categories', 'promotions']);
export type GuardedTable = 'models' | 'articles' | 'article_categories' | 'promotions';

/**
 * Runs `claim` (a guarded UPDATE that moves `<table>.updated_at` from `old` to `next`) and the
 * follow-up statements in ONE D1 batch, i.e. one transaction. The second statement aborts the batch
 * (json() of an invalid string raises an error) unless the claim really happened, so a save that lost
 * the race changes nothing; a failing follow-up also rolls the claim back.
 */
export async function commitGuarded(
  table: GuardedTable, id: number, old: string, next: string, claim: D1PreparedStatement, follow: Query[],
): Promise<void> {
  if (!GUARDED.has(table)) throw new Error(`Unknown table ${table}`);
  const guard = env.DB.prepare(
    `SELECT json(CASE WHEN EXISTS (SELECT 1 FROM ${table} WHERE id = ? AND updated_at = ?) THEN '1' ELSE 'konflik' END) AS ok`,
  ).bind(id, next);
  try {
    await env.DB.batch([claim, guard, ...follow.map(toStmt)]);
  } catch (e) {
    const now = await env.DB.prepare(`SELECT updated_at AS u FROM ${table} WHERE id = ?`).bind(id).first<{ u: string }>();
    if (now?.u !== old) throw new ConflictError();
    throw e;
  }
}

const slashed = (p: string) => (p.endsWith('/') ? p : `${p}/`);

/**
 * Redirect bookkeeping when a public path changes (or a new path goes live):
 * - a redirect from the new path is removed (a live page is never shadowed by, or loops through, one);
 * - when `addRedirect` (the old path was public) and the path changed, redirects pointing to the old
 *   path are repointed (chain collapse) and `old → new` is upserted.
 */
export function redirectStatements(oldPath: string | null, newPath: string, addRedirect: boolean): Query[] {
  const db = getDb();
  const to = slashed(newPath);
  const stmts: Query[] = [db.delete(redirects).where(eq(redirects.fromPath, to))];
  if (oldPath && slashed(oldPath) !== to && addRedirect) {
    const from = slashed(oldPath);
    stmts.push(
      db.update(redirects).set({ toPath: to }).where(eq(redirects.toPath, from)),
      db.insert(redirects).values({ fromPath: from, toPath: to }).onConflictDoUpdate({ target: redirects.fromPath, set: { toPath: to } }),
    );
  }
  return stmts;
}

export const MEDIA_MISSING = 'Pilih file yang tersedia.';

/** Every given media id (keyed by form field) must exist with the given kind. */
export async function checkMedia(fields: Record<string, number | null | undefined>, kind: 'image' | 'pdf'): Promise<void> {
  const ids = [...new Set(Object.values(fields).filter((v): v is number => typeof v === 'number'))];
  if (!ids.length) return;
  const found = new Set((await getDb().select({ id: media.id }).from(media).where(and(inArray(media.id, ids), eq(media.kind, kind)))).map((r) => r.id));
  const errors: Record<string, string> = {};
  for (const [field, id] of Object.entries(fields)) if (typeof id === 'number' && !found.has(id)) errors[field] = MEDIA_MISSING;
  if (Object.keys(errors).length) throw new ValidationError(errors);
}
