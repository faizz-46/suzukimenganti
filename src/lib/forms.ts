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

/** Parses a POSTed form with a zod schema. Errors are keyed by field path (`a.0.b`), first message per field. */
export async function parseForm<S extends z.ZodType>(request: Request, schema: S): Promise<FormResult<z.output<S>>> {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return { ok: false, errors: { _form: 'Formulir tidak dapat dibaca. Coba kirim ulang.' } };
  }
  const result = await schema.safeParseAsync(formObject(form), { error: (issue) => indonesianMessage(issue as Issue) });
  if (result.success) return { ok: true, data: result.data };
  const errors: Record<string, string> = {};
  for (const issue of result.error.issues) {
    const key = issue.path.map(String).join('.') || '_form';
    errors[key] ??= issue.message;
  }
  return { ok: false, errors };
}

/** Post-login target: only same-site `/admin/...` paths (never the login page itself); otherwise `/admin/`. */
export function safeRedirect(target: string | null | undefined, fallback = '/admin/'): string {
  if (!target || !/^\/admin(?:\/|$)/.test(target) || /[\\\s]/.test(target)) return fallback;
  if (/^\/admin\/masuk(?:\/|$|\?)/.test(target)) return fallback;
  return target;
}
