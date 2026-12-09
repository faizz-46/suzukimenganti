// Admin form helpers: FormData → zod with Indonesian messages, optimistic-concurrency check, safe redirects.
import type { z } from 'astro/zod';

export const CONFLICT_MESSAGE = 'Data ini sudah diubah oleh admin lain. Muat ulang halaman untuk melihat versi terbaru.';

export class ConflictError extends Error {
  constructor(message = CONFLICT_MESSAGE) {
    super(message);
    this.name = 'ConflictError';
  }
}

/**
 * Every edit form carries the row's `updated_at` (hidden field). If the row changed since the form
 * was loaded, the save is rejected instead of silently overwriting another admin's work.
 */
export function assertFresh(currentUpdatedAt: string, submitted: string): void {
  if (currentUpdatedAt !== submitted) throw new ConflictError();
}

type Issue = { code: string; input?: unknown; origin?: string; minimum?: unknown; maximum?: unknown; format?: string; expected?: string };

/** Indonesian messages for zod issues. A message given in the schema itself takes precedence. */
export function indonesianMessage(issue: Issue): string {
  const { code } = issue;
  if (code === 'invalid_type') {
    if (issue.input === undefined || issue.input === null || issue.input === '') return 'Wajib diisi.';
    if (issue.expected === 'number' || issue.expected === 'int') return 'Harus berupa angka.';
    return 'Isian tidak valid.';
  }
  if (code === 'too_small') {
    const min = Number(issue.minimum);
    if (issue.origin === 'string') return min <= 1 ? 'Wajib diisi.' : `Minimal ${min} karakter.`;
    if (issue.origin === 'array' || issue.origin === 'set') return min <= 1 ? 'Pilih minimal satu.' : `Pilih minimal ${min}.`;
    return `Minimal ${min.toLocaleString('id-ID')}.`;
  }
  if (code === 'too_big') {
    const max = Number(issue.maximum);
    if (issue.origin === 'string') return `Maksimal ${max} karakter.`;
    if (issue.origin === 'array' || issue.origin === 'set') return `Maksimal ${max} pilihan.`;
    return `Maksimal ${max.toLocaleString('id-ID')}.`;
  }
  if (code === 'invalid_format') {
    if (issue.format === 'email') return 'Format email tidak valid.';
    if (issue.format === 'url') return 'Format URL tidak valid.';
    if (issue.format === 'date' || issue.format === 'datetime') return 'Format tanggal tidak valid.';
    return 'Format tidak valid.';
  }
  if (code === 'invalid_value') return 'Pilihan tidak valid.';
  if (code === 'not_multiple_of') return 'Angka tidak valid.';
  return 'Isian tidak valid.';
}

/**
 * Converts form data to a plain object: a field sent once is a string (or File), a field sent
 * several times (e.g. checkboxes) is an array. Schemas that expect an array from a field that may
 * be sent once should accept both (e.g. `z.preprocess(toArray, …)`).
 */
export function formObject(form: FormData): Record<string, FormDataEntryValue | FormDataEntryValue[]> {
  const out: Record<string, FormDataEntryValue | FormDataEntryValue[]> = {};
  for (const key of new Set(form.keys())) {
    const values = form.getAll(key);
    out[key] = values.length === 1 ? values[0] : values;
  }
  return out;
}

export const toArray = (v: unknown) => (v === undefined || v === null || v === '' ? [] : Array.isArray(v) ? v : [v]);

export type FormResult<T> = { ok: true; data: T } | { ok: false; errors: Record<string, string> };

const UNREADABLE = 'Formulir tidak dapat dibaca. Coba kirim ulang.';
const UNSAFE_KEYS = new Set(['__proto__', 'prototype', 'constructor']);

/**
 * Turns dotted field names into nested objects: `rows.0.name` → `{ rows: { '0': { name } } }`.
 * Numeric segments stay object keys (not arrays), so error paths keep matching the field names
 * even after blank rows are dropped. Repeated fields (checkboxes) stay arrays.
 */
export function nestFields(flat: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(flat)) {
    const parts = name.split('.');
    if (parts.some((p) => !p || UNSAFE_KEYS.has(p))) continue;
    let node = out;
    for (const part of parts.slice(0, -1)) {
      const next = node[part];
      if (!next || typeof next !== 'object' || Array.isArray(next)) node[part] = {};
      node = node[part] as Record<string, unknown>;
    }
    node[parts[parts.length - 1]] = value;
  }
  return out;
}

/** Reads a POSTed form as a nested object (see nestFields), or null when the body cannot be read. */
export async function readNestedForm(request: Request): Promise<Record<string, unknown> | null> {
  try {
    return nestFields(formObject(await request.formData()));
  } catch {
    return null;
  }
}

/** Validates an already-read form object. Errors are keyed by field path (`rows.0.name`), first message per field. */
export async function validate<S extends z.ZodType>(input: unknown, schema: S): Promise<FormResult<z.output<S>>> {
  if (input === null) return { ok: false, errors: { _form: UNREADABLE } };
  const result = await schema.safeParseAsync(input, { error: (issue) => indonesianMessage(issue as Issue) });
  if (result.success) return { ok: true, data: result.data };
  const errors: Record<string, string> = {};
  for (const issue of result.error.issues) {
    const key = issue.path.map(String).join('.') || '_form';
    errors[key] ??= issue.message;
  }
  return { ok: false, errors };
}

/** Parses a POSTed form with a zod schema. Errors are keyed by field path (`a.0.b`), first message per field. */
export async function parseForm<S extends z.ZodType>(request: Request, schema: S): Promise<FormResult<z.output<S>>> {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return { ok: false, errors: { _form: UNREADABLE } };
  }
  return validate(formObject(form), schema);
}

/**
 * Post-login target: internal `/admin/...` or stripped admin-host paths (never login itself).
 * Returns an internal path; middleware strips the prefix in Location on the admin host.
 */
export function safeRedirect(target: string | null | undefined, fallback = '/admin/'): string {
  if (!target || /[\\\s]/.test(target)) return fallback;
  let path = target;
  if (!/^\/admin(?:\/|$)/.test(path)) {
    // Browser path on admin host (e.g. `/mobil/` from a bookmarked lanjut).
    // Reject anything that looks like a broken `/admin…` prefix or absolute URL shape.
    if (!path.startsWith('/') || path.startsWith('//') || path.startsWith('/api') || path.startsWith('/admin')) {
      return fallback;
    }
    if (path === '/masuk' || path.startsWith('/masuk/') || path.startsWith('/masuk?')) return fallback;
    path = path === '/' ? '/admin/' : `/admin${path}`;
  }
  if (/^\/admin\/masuk(?:\/|$|\?)/.test(path)) return fallback;
  return path;
}
