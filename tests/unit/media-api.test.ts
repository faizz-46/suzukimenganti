import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { DELETE, POST } from '../../src/pages/api/admin/media';
import { GET as getMedia } from '../../src/pages/media/[...key]';
import { deleteMedia, listMediaAdmin, updateMedia } from '../../src/lib/repo/admin/media';
import { applySeed } from './fixtures/seed';

const ADMIN = { id: 1, email: 'uji@contoh.test', name: 'Admin Uji', mustChangePassword: false };
const ORIGIN = 'http://localhost';

/** Minimal APIContext for the endpoint handlers. */
const ctx = (request: Request, admin: typeof ADMIN | null = ADMIN, params: Record<string, string> = {}) =>
  ({ request, url: new URL(request.url), locals: { admin: admin ?? undefined, preview: false, indexable: false, today: '2026-12-01' }, params }) as any;

/** Bytes that look like a WebP file (RIFF....WEBP). */
const webp = (size = 64) => {
  const bytes = new Uint8Array(size);
  bytes.set([0x52, 0x49, 0x46, 0x46], 0);
  bytes.set([0x57, 0x45, 0x42, 0x50], 8);
  return new Blob([bytes], { type: 'image/webp' });
};

function imageForm(fields: Record<string, string>, widths: number[]) {
  const form = new FormData();
  form.set('kind', 'image');
  for (const [k, v] of Object.entries(fields)) form.set(k, v);
  for (const w of widths) form.set(`w${w}`, webp(), `${w}.webp`);
  return form;
}
const post = (form: FormData, admin: typeof ADMIN | null = ADMIN) =>
  POST(ctx(new Request(`${ORIGIN}/api/admin/media`, { method: 'POST', body: form }), admin));

async function r2Keys(prefix: string) {
  return (await env.MEDIA.list({ prefix })).objects.map((o) => o.key).sort();
}

beforeEach(async () => {
  await applySeed();
  for (const o of (await env.MEDIA.list()).objects) await env.MEDIA.delete(o.key);
});

describe('POST /api/admin/media (image)', () => {
  it('stores only the widths that were sent and records them on the row', async () => {
    const res = await post(imageForm({ alt: 'Fronx tampak depan', rights: 'approved', width: '960', height: '576' }, [480, 960]));
    expect(res.status).toBe(200);
    const body = await res.json() as { id: number; key: string; widths: number[]; width: number; height: number };
    expect(body.key).toBe(`img/${body.id}/`);
    expect(body.widths).toEqual([480, 960]);
    expect(body).toMatchObject({ width: 960, height: 576 });
    expect(await r2Keys(body.key)).toEqual([`img/${body.id}/480.webp`, `img/${body.id}/960.webp`]);
    const row = await env.DB.prepare('SELECT key, kind, alt, rights, widths, width, height, bytes FROM media WHERE id = ?').bind(body.id).first<any>();
    expect(row).toMatchObject({ key: `img/${body.id}/`, kind: 'image', alt: 'Fronx tampak depan', rights: 'approved', width: 960, height: 576, bytes: 128 });
    expect(JSON.parse(row.widths)).toEqual([480, 960]);
  });

  it('rejects a missing alt text with 400 and stores nothing', async () => {
    const before = await env.DB.prepare('SELECT COUNT(*) AS n FROM media').first<{ n: number }>();
    const res = await post(imageForm({ alt: '  ', rights: 'reference', width: '480', height: '288' }, [480]));
    expect(res.status).toBe(400);
    const body = await res.json() as { error: string; errors: Record<string, string> };
    expect(body.error).toBe('Teks alternatif wajib diisi.');
    expect(body.errors.alt).toBe('Teks alternatif wajib diisi.');
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM media').first<{ n: number }>())!.n).toBe(before!.n);
    expect(await r2Keys('img/')).toEqual([]);
  });

  it('rejects uploads without any width, with a width wider than the photo, or with non-WebP bytes', async () => {
    expect((await post(imageForm({ alt: 'a', width: '960', height: '576' }, []))).status).toBe(400);
    expect((await post(imageForm({ alt: 'a', width: '960', height: '576' }, [480, 960, 1600]))).status).toBe(400);
    const form = imageForm({ alt: 'a', width: '480', height: '288' }, []);
    form.set('w480', new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 0, 0, 0, 0])], { type: 'image/webp' }), '480.webp');
    expect((await post(form)).status).toBe(400);
    expect(await r2Keys('img/')).toEqual([]);
  });

  it('is refused without a logged-in admin', async () => {
    const res = await post(imageForm({ alt: 'a', width: '480', height: '288' }, [480]), null);
    expect(res.status).toBe(401);
  });
});

describe('POST /api/admin/media (pdf)', () => {
  const pdfForm = (bytes: Uint8Array, name = 'Brosur Fronx 2026.pdf', type = 'application/pdf') => {
    const form = new FormData();
    form.set('kind', 'pdf');
    form.set('rights', 'approved');
    form.set('file', new File([bytes], name, { type }));
    return form;
  };

  it('stores a PDF under pdf/<id>/<slugified-name>.pdf', async () => {
    const res = await post(pdfForm(new TextEncoder().encode('%PDF-1.7\n%…')));
    expect(res.status).toBe(200);
    const body = await res.json() as { id: number; key: string; file: string; url: string };
    expect(body.key).toBe(`pdf/${body.id}/`);
    expect(body.file).toBe('brosur-fronx-2026.pdf');
    expect(body.url).toBe(`/media/pdf/${body.id}/brosur-fronx-2026.pdf`);
    expect(await r2Keys(body.key)).toEqual([`pdf/${body.id}/brosur-fronx-2026.pdf`]);
    const served = await getMedia(ctx(new Request(`${ORIGIN}${body.url}`), null, { key: body.url.slice(7) }));
    expect(served.status).toBe(200);
    expect(served.headers.get('Content-Type')).toBe('application/pdf');
  });

  it('rejects a file with the wrong magic bytes', async () => {
    const res = await post(pdfForm(new TextEncoder().encode('<html>not a pdf</html>')));
    expect(res.status).toBe(400);
    expect((await res.json() as { error: string }).error).toBe('Berkas harus berupa PDF.');
    expect(await r2Keys('pdf/')).toEqual([]);
  });
});

describe('DELETE /api/admin/media', () => {
  const del = (id: number) => DELETE(ctx(new Request(`${ORIGIN}/api/admin/media?id=${id}`, { method: 'DELETE' })));

  it('refuses media used as a model hero with 409', async () => {
    const { hero } = (await env.DB.prepare('SELECT hero_media_id AS hero FROM models WHERE hero_media_id IS NOT NULL LIMIT 1').first<{ hero: number }>())!;
    const res = await del(hero);
    expect(res.status).toBe(409);
    expect((await res.json() as { error: string }).error).toBe('Media ini masih dipakai.');
    expect(await env.DB.prepare('SELECT id FROM media WHERE id = ?').bind(hero).first()).not.toBeNull();
  });

  it('refuses media used by a promotion artwork, an article cover, a colour or a feature', async () => {
    const [a, b, c] = (await env.DB.prepare(
      "INSERT INTO media (key, kind, alt) VALUES ('img/901/', 'image', 'a'), ('img/902/', 'image', 'b'), ('img/903/', 'image', 'c') RETURNING id",
    ).all<{ id: number }>()).results.map((r) => r.id);
    const model = (await env.DB.prepare('SELECT id FROM models LIMIT 1').first<{ id: number }>())!.id;
    await env.DB.batch([
      env.DB.prepare('UPDATE promotions SET artwork_media_id = ?').bind(a),
      env.DB.prepare("INSERT INTO colours (model_id, name, hex1, media_id) VALUES (?, 'Merah', '#FF0000', ?)").bind(model, b),
      env.DB.prepare("INSERT INTO model_features (model_id, kind, title, media_id) VALUES (?, 'safety', 'ABS', ?)").bind(model, c),
    ]);
    for (const id of [a, b, c]) expect((await del(id)).status, String(id)).toBe(409);
  });

  it('deletes unused media and its R2 objects', async () => {
    const res = await post(imageForm({ alt: 'Tidak dipakai', width: '960', height: '540' }, [480, 960]));
    const { id, key } = await res.json() as { id: number; key: string };
    expect((await del(id)).status).toBe(200);
    expect(await env.DB.prepare('SELECT id FROM media WHERE id = ?').bind(id).first()).toBeNull();
    expect(await r2Keys(key)).toEqual([]);
  });
});

describe('/media/... rights', () => {
  async function upload(rights: string) {
    const res = await post(imageForm({ alt: 'x', rights, width: '480', height: '270' }, [480]));
    return (await res.json() as { key: string }).key;
  }
  const fetchMedia = (key: string, admin: typeof ADMIN | null = null) =>
    getMedia(ctx(new Request(`${ORIGIN}/media/${key}`), admin, { key }));

  it('404s reference media anonymously, serves it privately to an admin', async () => {
    const key = `${await upload('reference')}480.webp`;
    const anon = await fetchMedia(key);
    expect(anon.status).toBe(404);
    const admin = await fetchMedia(key, ADMIN);
    expect(admin.status).toBe(200);
    expect(admin.headers.get('Cache-Control')).toBe('private, no-store');
  });

  it('serves approved media to everyone with an immutable cache header', async () => {
    const key = `${await upload('approved')}480.webp`;
    const res = await fetchMedia(key);
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('image/webp');
    expect(res.headers.get('Cache-Control')).toBe('public, max-age=31536000, immutable');
  });

  it('404s PDF names with unsafe characters', async () => {
    for (const key of ['pdf/1/../x.pdf', 'pdf/1/a b.pdf', 'pdf/1/.pdf', 'pdf/1/x.exe']) {
      expect((await fetchMedia(key, ADMIN)).status, key).toBe(404);
    }
  });
});

describe('media library repository', () => {
  it('counts usage and edits alt, caption, credit and rights with a freshness check', async () => {
    const list = await listMediaAdmin();
    const used = list.find((m) => m.uses > 0)!;
    expect(used).toBeDefined();
    const version = async () => Number((await env.DB.prepare("SELECT value FROM settings WHERE key = 'content_version'").first<{ value: unknown }>())?.value ?? 0);
    const v0 = await version();
    await updateMedia(used.id, { alt: 'Baru', caption: 'Keterangan', credit: 'Suzuki', rights: 'approved' }, used.updatedAt);
    expect(await version()).toBe(v0 + 1);
    const row = await env.DB.prepare('SELECT alt, caption, credit, rights FROM media WHERE id = ?').bind(used.id).first();
    expect(row).toEqual({ alt: 'Baru', caption: 'Keterangan', credit: 'Suzuki', rights: 'approved' });
    await expect(updateMedia(used.id, { alt: 'Lagi', caption: null, credit: null, rights: 'reference' }, used.updatedAt)).rejects.toThrow(/sudah diubah/);
    await expect(deleteMedia(used.id)).rejects.toThrow('Media ini masih dipakai.');
  });
});
