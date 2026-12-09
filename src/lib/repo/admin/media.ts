// Media library: uploads (already resized to WebP in the admin's browser; the server only checks and
// stores them), edits of alt/caption/credit/rights, and deleting media nothing refers to.
// R2 objects: images `img/<id>/<width>.webp`, PDFs `pdf/<id>/<file_name>`.
import { env } from 'cloudflare:workers';
import { z } from 'astro/zod';
import { desc, eq } from 'drizzle-orm';
import { media } from '../../../db/schema';
import { getDb } from '../../db';
import { ConflictError } from '../../forms';
import {
  IMAGE_WIDTHS, MAX_PDF_BYTES, MAX_VARIANT_BYTES, MSG, pdfFileName, RIGHTS, type Rights,
} from '../../media-rules';
import { bumpContentVersion, mediaUrl } from '../public';
import { nextTimestamp, optText, ValidationError } from './common';

/** 404 (unknown media) or 409 (still in use). */
export class MediaError extends Error {
  constructor(message: string, public status: 404 | 409) {
    super(message);
    this.name = 'MediaError';
  }
}

export type MediaAdminItem = {
  id: number; key: string; kind: 'image' | 'pdf'; alt: string; rights: Rights; width: number | null; height: number | null;
  widths: number[]; caption: string | null; credit: string | null; bytes: number; fileName: string | null;
  createdAt: string; updatedAt: string; uses: number;
  /** Admin preview: smallest image variant, or the PDF itself. */
  previewUrl: string | null;
};

/** Every column that points at a media row. Keep in sync with src/db/schema.ts. */
const USAGE_COLUMNS: [table: string, column: string][] = [
  ['models', 'hero_media_id'], ['models', 'hero_mobile_media_id'], ['models', 'brochure_media_id'],
  ['model_media', 'media_id'], ['colours', 'media_id'], ['model_features', 'media_id'],
  ['articles', 'cover_media_id'], ['articles', 'social_media_id'], ['promotions', 'artwork_media_id'],
];

/** One batch (D1 limits compound SELECTs, so no big UNION ALL): media id → number of references. */
async function usage(id?: number): Promise<Map<number, number>> {
  const stmts = USAGE_COLUMNS.map(([table, column]) => {
    const where = `${column} IS NOT NULL${id == null ? '' : ` AND ${column} = ?`}`;
    const stmt = env.DB.prepare(`SELECT ${column} AS id, COUNT(*) AS n FROM ${table} WHERE ${where} GROUP BY ${column}`);
    return id == null ? stmt : stmt.bind(id);
  });
  // Images inside article bodies (src "/media/img/<id>/<width>.webp", see src/lib/richtext.ts).
  const inline = env.DB.prepare(
    `SELECT mid AS id, COUNT(DISTINCT aid) AS n FROM (
       SELECT a.id AS aid, CAST(substr(t.value, 12, instr(substr(t.value, 12), '/') - 1) AS INTEGER) AS mid
       FROM articles a, json_tree(a.body_json) t
       WHERE a.body_json IS NOT NULL AND json_valid(a.body_json) AND t.key = 'src' AND t.type = 'text' AND t.value LIKE '/media/img/%'
     )${id == null ? '' : ' WHERE mid = ?'} GROUP BY mid`,
  );
  stmts.push(id == null ? inline : inline.bind(id));
  // Settings image slots stored as media ids (homepage/seo/profile/business).
  const settingsIds = env.DB.prepare(
    `SELECT mid AS id, COUNT(*) AS n FROM (
       SELECT CAST(t.value AS INTEGER) AS mid
       FROM settings s, json_tree(s.value) t
       WHERE json_valid(s.value) AND t.type = 'integer'
         AND t.key IN ('desktopMediaId','mobileMediaId','socialMediaId','portraitMediaId','emblemMediaId','dealershipMarkMediaId')
         AND CAST(t.value AS INTEGER) > 0
     )${id == null ? '' : ' WHERE mid = ?'} GROUP BY mid`,
  );
  stmts.push(id == null ? settingsIds : settingsIds.bind(id));
  const out = new Map<number, number>();
  for (const res of await env.DB.batch<{ id: number; n: number }>(stmts)) {
    for (const r of res.results) out.set(r.id, (out.get(r.id) ?? 0) + r.n);
  }
  return out;
}

/** How many places (model hero/brochure/gallery, colours, features, article covers and bodies, promotions) use this media. */
export async function mediaUses(id: number): Promise<number> {
  return (await usage(id)).get(id) ?? 0;
}

export const previewUrl = (m: { key: string; kind: string; widths: number[] | null; fileName: string | null }): string | null => {
  if (m.kind === 'pdf') return m.fileName ? mediaUrl(`${m.key}${m.fileName}`) : null;
  const widths = [...(m.widths ?? [])].sort((a, b) => a - b);
  return widths.length ? mediaUrl(m.key, widths[0]) : null;
};

/** Uploaded media only (rows whose key is still a temporary placeholder are skipped), newest first. */
export async function listMediaAdmin(): Promise<MediaAdminItem[]> {
  const [rows, uses] = await Promise.all([getDb().select().from(media).orderBy(desc(media.id)), usage()]);
  return rows.filter((r) => /^(?:img|pdf)\/\d+\/$/.test(r.key)).map((r) => ({
    id: r.id, key: r.key, kind: r.kind, alt: r.alt, rights: r.rights, width: r.width, height: r.height, widths: r.widths ?? [],
    caption: r.caption, credit: r.credit, bytes: r.bytes, fileName: r.fileName, createdAt: r.createdAt, updatedAt: r.updatedAt,
    uses: uses.get(r.id) ?? 0, previewUrl: previewUrl(r),
  }));
}

// ---------------------------------------------------------------- uploads

const rightsOf = (v: FormDataEntryValue | null): Rights => (RIGHTS.includes(v as Rights) ? (v as Rights) : 'reference');
const text = (v: FormDataEntryValue | null, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const positiveInt = (v: FormDataEntryValue | null) => {
  const n = typeof v === 'string' && /^\d{1,5}$/.test(v) ? Number(v) : NaN;
  return n > 0 ? n : null;
};
const isBlob = (v: unknown): v is Blob => typeof v === 'object' && v !== null && typeof (v as Blob).arrayBuffer === 'function';

async function startsWith(blob: Blob, ...parts: [number, number[]][]): Promise<boolean> {
  const head = new Uint8Array(await blob.slice(0, 16).arrayBuffer());
  return parts.every(([offset, bytes]) => bytes.every((b, i) => head[offset + i] === b));
}
const isWebp = (b: Blob) => startsWith(b, [0, [0x52, 0x49, 0x46, 0x46]], [8, [0x57, 0x45, 0x42, 0x50]]); // RIFF....WEBP
const isPdf = (b: Blob) => startsWith(b, [0, [0x25, 0x50, 0x44, 0x46]]); // %PDF

/**
 * Reserves a media id with a placeholder key (the final key contains the id), stores the R2 objects,
 * then sets the real key. If storing fails, the objects and the row are removed again.
 */
async function createWithObjects(
  row: Omit<typeof media.$inferInsert, 'key'>, prefix: 'img' | 'pdf', objects: (id: number) => { name: string; body: Blob; type: string }[],
): Promise<{ id: number; key: string }> {
  const db = getDb();
  const [{ id }] = await db.insert(media).values({ ...row, key: `tmp/${crypto.randomUUID()}/` }).returning({ id: media.id });
  const key = `${prefix}/${id}/`;
  const stored: string[] = [];
  try {
    for (const o of objects(id)) {
      // Stream the blob into R2 instead of buffering the whole file in Worker memory.
      await env.MEDIA.put(`${key}${o.name}`, o.body.stream(), { httpMetadata: { contentType: o.type } });
      stored.push(`${key}${o.name}`);
    }
    await db.update(media).set({ key }).where(eq(media.id, id));
  } catch (e) {
    if (stored.length) await env.MEDIA.delete(stored).catch(() => {});
    await db.delete(media).where(eq(media.id, id)).catch(() => {});
    throw e;
  }
  return { id, key };
}

export type ImageUploadResult = { id: number; key: string; widths: number[]; width: number; height: number };

/**
 * `kind=image`: `alt` (required), `rights`, `w480`/`w960`/`w1600` WebP blobs for the widths the browser
 * produced, `width`/`height` of the largest blob.
 */
export async function createImage(form: FormData): Promise<ImageUploadResult> {
  const alt = text(form.get('alt'), 200);
  if (!alt) throw new ValidationError({ alt: MSG.altRequired });
  const width = positiveInt(form.get('width'));
  const height = positiveInt(form.get('height'));
  // Prefer the standard widths; for photos narrower than 480 px accept a single `w{ownWidth}` field.
  let blobs = IMAGE_WIDTHS.flatMap((w) => {
    const v = form.get(`w${w}`);
    return isBlob(v) ? [{ w, blob: v }] : [];
  });
  if (!blobs.length && width && width < IMAGE_WIDTHS[0]) {
    const v = form.get(`w${width}`);
    if (isBlob(v)) blobs = [{ w: width, blob: v }];
  }
  if (!width || !height || !blobs.length || blobs[blobs.length - 1].w !== width) throw new ValidationError({ _form: MSG.variants });
  for (const { blob } of blobs) {
    if (blob.size === 0 || blob.size > MAX_VARIANT_BYTES || !(await isWebp(blob))) throw new ValidationError({ _form: MSG.variants });
  }
  const widths = blobs.map((b) => b.w);
  const { id, key } = await createWithObjects(
    { kind: 'image', alt, rights: rightsOf(form.get('rights')), width, height, widths, bytes: blobs.reduce((n, b) => n + b.blob.size, 0) },
    'img',
    () => blobs.map(({ w, blob }) => ({ name: `${w}.webp`, body: blob, type: 'image/webp' })),
  );
  return { id, key, widths, width, height };
}

export type PdfUploadResult = { id: number; key: string; file: string; url: string };

/** `kind=pdf`: `file` (≤ 20 MB, application/pdf, starts with %PDF), optional `alt` (title) and `rights`. */
export async function createPdf(form: FormData): Promise<PdfUploadResult> {
  const file = form.get('file');
  if (!isBlob(file) || file.size === 0) throw new ValidationError({ file: MSG.pdfMissing });
  if (file.size > MAX_PDF_BYTES) throw new ValidationError({ file: MSG.pdfSize });
  if (file.type !== 'application/pdf' || !(await isPdf(file))) throw new ValidationError({ file: MSG.pdfType });
  const name = pdfFileName((file as File).name ?? '');
  const { id, key } = await createWithObjects(
    { kind: 'pdf', alt: text(form.get('alt'), 200), rights: rightsOf(form.get('rights')), widths: [], bytes: file.size, fileName: name },
    'pdf',
    () => [{ name, body: file, type: 'application/pdf' }],
  );
  return { id, key, file: name, url: mediaUrl(`${key}${name}`) };
}

// ---------------------------------------------------------------- edits and deletion

export const mediaEditSchema = z.object({
  alt: z.preprocess((v) => (typeof v === 'string' ? v : ''), z.string().trim().max(200)),
  caption: optText(300),
  credit: optText(200),
  rights: z.enum(RIGHTS),
});
export type MediaEdit = { alt: string; caption: string | null; credit: string | null; rights: Rights };

/** Guarded on updated_at. Media may be on public pages, so the content version is bumped. */
export async function updateMedia(id: number, input: MediaEdit, updatedAt: string): Promise<{ updatedAt: string }> {
  const [row] = await getDb().select({ kind: media.kind, updatedAt: media.updatedAt }).from(media).where(eq(media.id, id)).limit(1);
  if (!row) throw new MediaError(MSG.notFound, 404);
  if (row.kind === 'image' && !input.alt) throw new ValidationError({ alt: MSG.altRequired });
  const next = nextTimestamp(row.updatedAt);
  const res = await env.DB.prepare(
    'UPDATE media SET alt = ?, caption = ?, credit = ?, rights = ?, updated_at = ? WHERE id = ? AND updated_at = ?',
  ).bind(input.alt, input.caption, input.credit, input.rights, next, id, updatedAt).run();
  if (!res.meta.changes) throw new ConflictError();
  await bumpContentVersion();
  return { updatedAt: next };
}

/** Deletes unused media and its R2 objects. Media referenced anywhere → MediaError 409 `Media ini masih dipakai.` */
export async function deleteMedia(id: number): Promise<void> {
  const [row] = await getDb().select({ key: media.key }).from(media).where(eq(media.id, id)).limit(1);
  if (!row) throw new MediaError(MSG.notFound, 404);
  if (await mediaUses(id)) throw new MediaError(MSG.inUse, 409);
  try {
    await getDb().delete(media).where(eq(media.id, id));
  } catch (e) {
    // A reference added after the check: the foreign keys refuse the delete.
    if (/FOREIGN KEY/i.test(String((e as Error)?.message ?? e)) || await mediaUses(id)) throw new MediaError(MSG.inUse, 409);
    throw e;
  }
  if (/^(?:img|pdf)\/\d+\/$/.test(row.key)) {
    const keys = (await env.MEDIA.list({ prefix: row.key })).objects.map((o: { key: string }) => o.key);
    if (keys.length) await env.MEDIA.delete(keys);
  }
}
