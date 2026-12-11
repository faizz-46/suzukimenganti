import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { ConflictError, CONFLICT_MESSAGE } from '../../src/lib/forms';
import { getContentVersion, findRedirect } from '../../src/lib/repo/public';
import {
  commitClaimed, deleteVariant, getModelEditor, saveColours, saveFeatures, saveModel, saveSpecRows, saveVariants,
} from '../../src/lib/repo/admin/models';
import { deleteCategory, saveCategory } from '../../src/lib/repo/admin/categories';
import { changeOwnPassword, resetAdminPassword } from '../../src/lib/repo/admin/accounts';
import { hashPassword, verifyPassword } from '../../src/lib/auth/password';
// @ts-expect-error plain ESM script without types
import { ADMIN_COUNT_ERROR, buildAdminsSql, passwordsText, validateAdmins } from '../../scripts/admins-lib.mjs';
import { applySeed } from './fixtures/seed';

const run = (sql: string, ...binds: unknown[]) => env.DB.prepare(sql).bind(...binds).run();
const first = <T>(sql: string, ...binds: unknown[]) => env.DB.prepare(sql).bind(...binds).first<T>();

let categoryId: number;

beforeEach(async () => {
  await applySeed();
  await run('DELETE FROM redirects');
  categoryId = (await first<{ id: number }>('SELECT id FROM categories ORDER BY id LIMIT 1'))!.id;
});

async function newModel(slug = 'ertiga', status: 'draft' | 'review' | 'published' = 'draft') {
  return saveModel({ name: 'Ertiga', slug, categoryId, status }, null);
}

const variant = (code: string, name: string, extra: Record<string, unknown> = {}) => ({
  code, name, grade: name.split(' ')[0], transmission: 'MT' as const, tone: 'single' as const, features: [], sort: 0, remove: false, ...extra,
});

describe('saveModel', () => {
  it('creates a model and returns its id and updated_at', async () => {
    const r = await newModel();
    const row = await first<{ slug: string; status: string; updated_at: string }>('SELECT slug, status, updated_at FROM models WHERE id = ?', r.id);
    expect(row).toMatchObject({ slug: 'ertiga', status: 'draft', updated_at: r.updatedAt });
  });

  it('renaming the slug of a published model creates a redirect', async () => {
    const r = await newModel('ertiga', 'published');
    await saveModel({ id: r.id, slug: 'all-new-ertiga' }, r.updatedAt);
    expect(await findRedirect('/mobil/ertiga/')).toBe('/mobil/all-new-ertiga/');
  });

  it('renaming the slug keeps the car in its homepage slot', async () => {
    const r = await newModel('ertiga', 'published');
    const stamp = '2020-01-01T00:00:00.000Z';
    await run("UPDATE settings SET value = json_set(value, '$.featuredVehicles', json('[\"fronx\",\"ertiga\",\"new-carry\"]')), updated_at = ? WHERE key = 'homepage'", stamp);
    await saveModel({ id: r.id, slug: 'all-new-ertiga' }, r.updatedAt);
    const row = (await first<{ value: string; updated_at: string }>("SELECT value, updated_at FROM settings WHERE key = 'homepage'"))!;
    expect(JSON.parse(row.value).featuredVehicles).toEqual(['fronx', 'all-new-ertiga', 'new-carry']);
    // A Beranda form opened before the rename must not write the old slug back.
    expect(row.updated_at).not.toBe(stamp);
  });

  it('renaming the slug of a draft model does not', async () => {
    const r = await newModel('ertiga', 'draft');
    await saveModel({ id: r.id, slug: 'all-new-ertiga' }, r.updatedAt);
    expect(await findRedirect('/mobil/ertiga/')).toBeNull();
    expect((await first<{ n: number }>('SELECT COUNT(*) AS n FROM redirects'))!.n).toBe(0);
  });

  it('collapses redirect chains and never shadows a live slug', async () => {
    const a = await newModel('ertiga', 'published');
    const b = await saveModel({ id: a.id, slug: 'ertiga-2' }, a.updatedAt);
    const c = await saveModel({ id: a.id, slug: 'ertiga-3' }, b.updatedAt);
    expect(await findRedirect('/mobil/ertiga/')).toBe('/mobil/ertiga-3/');
    expect(await findRedirect('/mobil/ertiga-2/')).toBe('/mobil/ertiga-3/');
    // Back to the first slug: its redirect is removed, so there is no loop.
    await saveModel({ id: a.id, slug: 'ertiga' }, c.updatedAt);
    expect(await findRedirect('/mobil/ertiga/')).toBeNull();
    expect(await findRedirect('/mobil/ertiga-3/')).toBe('/mobil/ertiga/');
    expect(await findRedirect('/mobil/ertiga-2/')).toBe('/mobil/ertiga/');
  });

  it('rejects a stale updatedAt with ConflictError', async () => {
    const r = await newModel();
    await saveModel({ id: r.id, name: 'Ertiga Baru' }, r.updatedAt);
    const stale = saveModel({ id: r.id, name: 'Ertiga Lama' }, r.updatedAt);
    await expect(stale).rejects.toBeInstanceOf(ConflictError);
    await expect(saveModel({ id: r.id, name: 'Ertiga Lama' }, r.updatedAt)).rejects.toThrow(CONFLICT_MESSAGE);
    expect((await first<{ name: string }>('SELECT name FROM models WHERE id = ?', r.id))!.name).toBe('Ertiga Baru');
  });

  it('rejects a duplicate slug', async () => {
    await newModel('ertiga');
    await expect(newModel('ertiga')).rejects.toMatchObject({ errors: { slug: 'Slug sudah dipakai.' } });
  });
});

describe('atomic saves', () => {
  async function publishedWithGallery() {
    const r = await newModel('ertiga', 'published');
    const mediaId = (await first<{ id: number }>("SELECT id FROM media WHERE kind = 'image' ORDER BY id LIMIT 1"))!.id;
    const s = await saveModel({ id: r.id, gallery: [{ mediaId, kind: 'exterior', caption: 'Depan', sort: 0 }] }, r.updatedAt);
    return { id: r.id, updatedAt: s.updatedAt, mediaId };
  }
  const snapshot = async (id: number) => ({
    model: await first('SELECT slug, name, hero_media_id, updated_at FROM models WHERE id = ?', id),
    redirects: (await env.DB.prepare('SELECT from_path, to_path FROM redirects ORDER BY from_path').all()).results,
    gallery: (await env.DB.prepare('SELECT media_id, kind, caption FROM model_media WHERE model_id = ? ORDER BY id').bind(id).all()).results,
  });

  it('a stale save changes nothing (slug, redirects, gallery untouched)', async () => {
    const m = await publishedWithGallery();
    const stale = m.updatedAt;
    const fresh = await saveModel({ id: m.id, name: 'Ertiga Baru' }, stale);
    const before = await snapshot(m.id);
    await expect(saveModel({ id: m.id, slug: 'all-new-ertiga', heroMediaId: m.mediaId, gallery: [] }, stale)).rejects.toBeInstanceOf(ConflictError);
    expect(await snapshot(m.id)).toEqual(before);
    expect((before.model as { updated_at: string }).updated_at).toBe(fresh.updatedAt);
  });

  it('a save that loses the race after the freshness check changes nothing', async () => {
    const m = await publishedWithGallery();
    const before = await snapshot(m.id);
    // Simulates the window between reading updated_at and writing: the claim matches no row.
    const claim = env.DB.prepare("UPDATE models SET slug = 'all-new-ertiga', updated_at = ? WHERE id = ? AND updated_at = ?")
      .bind('2099-01-01T00:00:00.000Z', m.id, '2000-01-01T00:00:00.000Z');
    const { getDb } = await import('../../src/lib/db');
    const { modelMedia, redirects } = await import('../../src/db/schema');
    const { eq } = await import('drizzle-orm');
    const db = getDb();
    await expect(commitClaimed(m.id, '2000-01-01T00:00:00.000Z', '2099-01-01T00:00:00.000Z', claim, [
      db.insert(redirects).values({ fromPath: '/mobil/ertiga/', toPath: '/mobil/all-new-ertiga/' }),
      db.delete(modelMedia).where(eq(modelMedia.modelId, m.id)),
    ])).rejects.toBeInstanceOf(ConflictError);
    expect(await snapshot(m.id)).toEqual(before);
  });

  it('a failing follow-up rolls back the slug change and the redirect', async () => {
    const m = await publishedWithGallery();
    const before = await snapshot(m.id);
    // Media 999999 does not exist: the gallery insert violates the foreign key inside the batch.
    const { getDb } = await import('../../src/lib/db');
    const { modelMedia } = await import('../../src/db/schema');
    const next = '2099-01-01T00:00:00.000Z';
    const old = (before.model as { updated_at: string }).updated_at;
    const claim = env.DB.prepare("UPDATE models SET slug = 'all-new-ertiga', updated_at = ? WHERE id = ? AND updated_at = ?").bind(next, m.id, old);
    await expect(commitClaimed(m.id, old, next, claim, [
      getDb().insert(modelMedia).values({ modelId: m.id, mediaId: 999999, kind: 'exterior', caption: null, sort: 0 }),
    ])).rejects.toThrow();
    expect(await snapshot(m.id)).toEqual(before);
  });
});

describe('model children', () => {
  it('rejects a stale updatedAt on every tab', async () => {
    const r = await newModel();
    await saveVariants(r.id, [variant('gl-mt', 'GL MT')], r.updatedAt);
    await expect(saveVariants(r.id, [], r.updatedAt)).rejects.toBeInstanceOf(ConflictError);
    await expect(saveColours(r.id, [], r.updatedAt)).rejects.toBeInstanceOf(ConflictError);
    await expect(saveSpecRows(r.id, [], r.updatedAt)).rejects.toBeInstanceOf(ConflictError);
    await expect(saveFeatures(r.id, 'safety', [], r.updatedAt)).rejects.toBeInstanceOf(ConflictError);
  });

  it('every save increments content_version', async () => {
    let v = await getContentVersion();
    const bumped = async () => {
      const next = await getContentVersion();
      expect(next).toBe(v + 1);
      v = next;
    };
    const r = await newModel();
    await bumped();
    const s1 = await saveModel({ id: r.id, tagline: 'MPV keluarga' }, r.updatedAt);
    await bumped();
    const s2 = await saveVariants(r.id, [variant('gl-mt', 'GL MT'), variant('gx-at', 'GX AT', { transmission: 'AT' })], s1.updatedAt);
    await bumped();
    const s3 = await saveColours(r.id, [{ name: 'Putih', hex1: '#FFFFFF', hex2: null, mediaId: null, variantCodes: ['gx-at'], sort: 0 }], s2.updatedAt);
    await bumped();
    const s4 = await saveSpecRows(r.id, [{ groupName: 'Mesin', label: 'Kapasitas', value: '1.462 cc', perVariant: null, sort: 0 }], s3.updatedAt);
    await bumped();
    const s5 = await saveFeatures(r.id, 'safety', [{ title: 'Dual SRS Airbag', description: '', mediaId: null, variantCodes: null, sort: 0 }], s4.updatedAt);
    await bumped();
    const editor = await getModelEditor(r.id);
    expect(editor!.variants.map(x => x.code)).toEqual(['gl-mt', 'gx-at']);
    expect(editor!.colours[0]).toMatchObject({ name: 'Putih', variantCodes: ['gx-at'] });
    expect(editor!.specRows[0]).toMatchObject({ groupName: 'Mesin', label: 'Kapasitas' });
    expect(editor!.features[0]).toMatchObject({ kind: 'safety', title: 'Dual SRS Airbag' });
    expect(editor!.model.updatedAt).toBe(s5.updatedAt);
  });

  it('rejects a colour for an unknown type code', async () => {
    const r = await newModel();
    await expect(saveColours(r.id, [{ name: 'Merah', hex1: '#FF0000', hex2: null, mediaId: null, variantCodes: ['nope'], sort: 0 }], r.updatedAt))
      .rejects.toMatchObject({ errors: { 'rows.0.variantCodes': expect.any(String) } });
  });
});

describe('deleteVariant', () => {
  async function modelWithVariant() {
    const r = await newModel();
    const s = await saveVariants(r.id, [variant('gl-mt', 'GL MT')], r.updatedAt);
    const v = (await first<{ id: number }>("SELECT id FROM variants WHERE model_id = ? AND code = 'gl-mt'", r.id))!;
    return { modelId: r.id, updatedAt: s.updatedAt, variantId: v.id };
  }

  it('is blocked with the Review Focus 4 message while prices use the type', async () => {
    const { modelId, variantId } = await modelWithVariant();
    await run("INSERT OR IGNORE INTO regions (slug, name) VALUES ('jakarta', 'Jakarta')");
    const region = (await first<{ id: number }>("SELECT id FROM regions WHERE slug = 'jakarta'"))!.id;
    for (const effective of ['2026-11-01', '2026-12-01']) {
      await run('INSERT INTO prices (model_id, variant_id, region_id, idr, effective) VALUES (?, ?, ?, 250000000, ?)', modelId, variantId, region, effective);
    }
    await expect(deleteVariant(variantId)).rejects.toThrow(
      'Tipe ini masih dipakai oleh 2 harga OTR. Hapus atau pindahkan harganya terlebih dahulu.',
    );
    expect(await first('SELECT id FROM variants WHERE id = ?', variantId)).not.toBeNull();
  });

  it('is blocked while colours use the type code', async () => {
    const { modelId, variantId, updatedAt } = await modelWithVariant();
    await saveColours(modelId, [{ name: 'Putih', hex1: '#FFFFFF', hex2: null, mediaId: null, variantCodes: ['gl-mt'], sort: 0 }], updatedAt);
    await expect(deleteVariant(variantId)).rejects.toThrow('Tipe ini masih dipakai oleh 1 warna. Ubah pilihan warnanya terlebih dahulu.');
  });

  it('deletes an unused type and bumps the model', async () => {
    const { modelId, variantId, updatedAt } = await modelWithVariant();
    await deleteVariant(variantId, updatedAt);
    expect(await first('SELECT id FROM variants WHERE id = ?', variantId)).toBeNull();
    const now = (await first<{ updated_at: string }>('SELECT updated_at FROM models WHERE id = ?', modelId))!.updated_at;
    expect(now).not.toBe(updatedAt);
  });

  it('saveVariants with a removed row applies the same check', async () => {
    const { modelId, updatedAt } = await modelWithVariant();
    const s = await saveColours(modelId, [{ name: 'Putih', hex1: '#FFFFFF', hex2: null, mediaId: null, variantCodes: ['gl-mt'], sort: 0 }], updatedAt);
    const id = (await first<{ id: number }>('SELECT id FROM variants WHERE model_id = ?', modelId))!.id;
    await expect(saveVariants(modelId, [variant('gl-mt', 'GL MT', { id, remove: true })], s.updatedAt))
      .rejects.toThrow('Tipe ini masih dipakai oleh 1 warna. Ubah pilihan warnanya terlebih dahulu.');
  });
});

describe('categories', () => {
  it('creates, conflicts on stale saves and refuses to delete a used category', async () => {
    const c = await saveCategory({ name: 'Uji', slug: '', description: '', sort: 0 }, null);
    expect((await first<{ slug: string }>('SELECT slug FROM categories WHERE id = ?', c.id))!.slug).toBe('uji');
    const c2 = await saveCategory({ id: c.id, name: 'Uji 2', slug: 'uji', description: '', sort: 1 }, c.updatedAt);
    await expect(saveCategory({ id: c.id, name: 'Uji 3', slug: 'uji', description: '', sort: 1 }, c.updatedAt)).rejects.toBeInstanceOf(ConflictError);
    await expect(saveCategory({ name: 'Lain', slug: 'uji', description: '', sort: 0 }, null)).rejects.toMatchObject({ errors: { slug: 'Slug sudah dipakai.' } });
    await saveModel({ name: 'Ertiga', slug: 'ertiga', categoryId: c.id }, null);
    await expect(deleteCategory(c.id, c2.updatedAt)).rejects.toThrow('Kategori ini masih dipakai oleh 1 mobil. Pindahkan mobilnya terlebih dahulu.');
  });
});

describe('accounts', () => {
  async function insertAdmin(email: string, password: string) {
    const p = await hashPassword(password);
    await run('INSERT INTO admins (email, name, password_hash, password_salt, password_iterations, must_change_password) VALUES (?, ?, ?, ?, ?, 1)',
      email, email.split('@')[0], p.hash, p.salt, p.iterations);
    return (await first<{ id: number }>('SELECT id FROM admins WHERE email = ?', email))!.id;
  }

  it('changes the own password and clears must_change_password', async () => {
    await run('DELETE FROM admins');
    const id = await insertAdmin('a@contoh.test', 'sementara-123456789');
    await expect(changeOwnPassword(id, 'salah', 'baru-yang-panjang-sekali')).rejects.toMatchObject({ errors: { current: 'Kata sandi saat ini salah.' } });
    await changeOwnPassword(id, 'sementara-123456789', 'baru-yang-panjang-sekali');
    const row = (await first<{ password_hash: string; password_salt: string; password_iterations: number; must_change_password: number }>('SELECT * FROM admins WHERE id = ?', id))!;
    expect(row.must_change_password).toBe(0);
    expect(await verifyPassword('baru-yang-panjang-sekali', { hash: row.password_hash, salt: row.password_salt, iterations: row.password_iterations })).toBe(true);
  });

  it('resets another admin with a one-time password and must_change_password = 1', async () => {
    await run('DELETE FROM admins');
    const actor = await insertAdmin('a@contoh.test', 'x'.repeat(16));
    const target = await insertAdmin('b@contoh.test', 'y'.repeat(16));
    await run('UPDATE admins SET must_change_password = 0 WHERE id = ?', target);
    await expect(resetAdminPassword(actor, actor)).rejects.toThrow();
    const r = await resetAdminPassword(target, actor);
    expect(r.password).toHaveLength(24);
    const row = (await first<{ password_hash: string; password_salt: string; password_iterations: number; must_change_password: number }>('SELECT * FROM admins WHERE id = ?', target))!;
    expect(row.must_change_password).toBe(1);
    expect(await verifyPassword(r.password, { hash: row.password_hash, salt: row.password_salt, iterations: row.password_iterations })).toBe(true);
  });
});

describe('create-admins logic', () => {
  it('requires exactly 3 admins', () => {
    expect(ADMIN_COUNT_ERROR).toBe('Isi tepat 3 admin di .secrets/admins.json.');
    expect(() => validateAdmins([{ name: 'A', email: 'a@contoh.test' }, { name: 'B', email: 'b@contoh.test' }]))
      .toThrow('Isi tepat 3 admin di .secrets/admins.json.');
    expect(() => validateAdmins({})).toThrow('Isi tepat 3 admin di .secrets/admins.json.');
  });

  it('builds upsert SQL with PBKDF2 hashes that verify, and the password file text', async () => {
    const admins = validateAdmins([
      { name: 'Ani', email: 'Ani@Contoh.test' }, { name: "O'Brien", email: 'o@contoh.test' }, { name: 'Citra', email: 'c@contoh.test' },
    ]);
    const { sql, passwords } = await buildAdminsSql(admins);
    expect(passwords).toHaveLength(3);
    expect(sql).toContain("'ani@contoh.test'");
    expect(sql).toContain("'O''Brien'");
    expect(sql).toContain('must_change_password = 1');
    await env.DB.exec('DELETE FROM admins');
    await env.DB.batch(sql.split(';\n').map((s: string) => s.trim()).filter(Boolean).map((s: string) => env.DB.prepare(s)));
    const row = (await first<{ password_hash: string; password_salt: string; password_iterations: number; must_change_password: number }>("SELECT * FROM admins WHERE email = 'ani@contoh.test'"))!;
    expect(row.must_change_password).toBe(1);
    expect(row.password_iterations).toBe(100000);
    expect(await verifyPassword(passwords[0].password, { hash: row.password_hash, salt: row.password_salt, iterations: 100000 })).toBe(true);
    expect(passwordsText(passwords)).toContain(`Ani <ani@contoh.test>: ${passwords[0].password}`);
  });
});
