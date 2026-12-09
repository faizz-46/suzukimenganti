import { describe, expect, it } from 'vitest';
import { z } from 'astro/zod';
import { assertFresh, CONFLICT_MESSAGE, ConflictError, parseForm, safeRedirect } from '../../src/lib/forms';

const post = (fields: [string, string][]) => {
  const body = new URLSearchParams(fields);
  return new Request('https://situs.test/admin/x/', { method: 'POST', body, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
};

describe('assertFresh', () => {
  it('throws ConflictError with the Review Focus 1 message when updated_at differs', () => {
    expect(CONFLICT_MESSAGE).toBe('Data ini sudah diubah oleh admin lain. Muat ulang halaman untuk melihat versi terbaru.');
    let error: unknown;
    try {
      assertFresh('2026-11-30T01:00:00Z', '2026-11-30T00:00:00Z');
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(ConflictError);
    expect((error as Error).message).toBe('Data ini sudah diubah oleh admin lain. Muat ulang halaman untuk melihat versi terbaru.');
  });

  it('passes when the timestamps match', () => {
    expect(() => assertFresh('2026-11-30T00:00:00Z', '2026-11-30T00:00:00Z')).not.toThrow();
  });
});

describe('parseForm', () => {
  const schema = z.object({
    email: z.email(),
    name: z.string().trim().min(1),
    code: z.string().max(3),
    status: z.enum(['draft', 'published']),
    tags: z.array(z.string()),
  });

  it('returns typed data for a valid form', async () => {
    const r = await parseForm(post([['email', 'a@b.co'], ['name', ' Budi '], ['code', 'GX'], ['status', 'draft'], ['tags', 'x'], ['tags', 'y']]), schema);
    expect(r).toEqual({ ok: true, data: { email: 'a@b.co', name: 'Budi', code: 'GX', status: 'draft', tags: ['x', 'y'] } });
  });

  it('returns Indonesian messages keyed by field', async () => {
    const r = await parseForm(post([['email', 'bukan-email'], ['name', '  '], ['code', 'ABCD'], ['status', 'x'], ['tags', 'a'], ['tags', 'b']]), schema);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors).toEqual({
      email: 'Format email tidak valid.',
      name: 'Wajib diisi.',
      code: 'Maksimal 3 karakter.',
      status: 'Pilihan tidak valid.',
    });
  });

  it('reports missing fields as required', async () => {
    const r = await parseForm(post([]), z.object({ name: z.string() }));
    expect(r).toEqual({ ok: false, errors: { name: 'Wajib diisi.' } });
  });

  it('keeps a schema-specific message', async () => {
    const r = await parseForm(post([['n', '1']]), z.object({ n: z.string().min(5, 'Terlalu pendek.') }));
    expect(r).toEqual({ ok: false, errors: { n: 'Terlalu pendek.' } });
  });
});

describe('safeRedirect', () => {
  it('allows internal /admin paths and stripped admin-host paths', () => {
    expect(safeRedirect('/admin/harga/?m=1')).toBe('/admin/harga/?m=1');
    expect(safeRedirect('/mobil/')).toBe('/admin/mobil/');
    expect(safeRedirect('/')).toBe('/admin/');
    expect(safeRedirect(null)).toBe('/admin/');
    for (const bad of ['https://evil.example/', '//evil.example/admin/', '/\\evil.example', '/admin/masuk/', '/masuk/', 'javascript:alert(1)', '/adminx'])
      expect(safeRedirect(bad)).toBe('/admin/');
  });
});
