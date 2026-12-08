// Upload limits and messages shared by the admin browser code (src/admin/*) and the server
// (src/lib/repo/admin/media.ts). No server-only imports here: this module ends up in the admin bundle.

/** Widths the admin produces in the browser (never larger than the source photo). */
export const IMAGE_WIDTHS = [480, 960, 1600] as const;
export const WEBP_QUALITY = 0.82;
export const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
export const MAX_PDF_BYTES = 20 * 1024 * 1024;
/** A resized WebP is far smaller than this; anything bigger is not one of our variants. */
export const MAX_VARIANT_BYTES = 15 * 1024 * 1024;
export const ACCEPTED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

export const MSG = {
  imageFormat: 'Format foto tidak didukung. Gunakan JPG, PNG, atau WebP.',
  imageSize: 'Ukuran foto melebihi 25 MB.',
  imageTooSmall: `Lebar foto minimal ${IMAGE_WIDTHS[0]} piksel.`,
  webpUnsupported: 'Peramban ini tidak dapat membuat WebP. Gunakan Chrome, Edge, atau Firefox versi terbaru.',
  altRequired: 'Teks alternatif wajib diisi.',
  pdfType: 'Berkas harus berupa PDF.',
  pdfSize: 'Ukuran PDF melebihi 20 MB.',
  pdfMissing: 'Pilih berkas PDF.',
  variants: 'Ukuran foto hasil olahan tidak valid. Pilih ulang fotonya.',
  inUse: 'Media ini masih dipakai.',
  notFound: 'Media tidak ditemukan.',
  uploadFailed: 'Unggahan gagal. Coba lagi.',
} as const;

export const RIGHTS = ['reference', 'approved'] as const;
export type Rights = (typeof RIGHTS)[number];
export const RIGHTS_LABEL: Record<Rights, string> = {
  reference: 'Referensi (tidak tampil di situs)',
  approved: 'Disetujui (boleh tampil di situs)',
};

/** "Brosur Fronx 2026.PDF" → "brosur-fronx-2026.pdf" (same rules as the admin slugs). */
export function pdfFileName(original: string): string {
  const base = original.replace(/\.pdf$/i, '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80).replace(/-+$/, '');
  return `${base || 'brosur'}.pdf`;
}

/** Width used for a photo inside an article body (src/lib/richtext.ts accepts /media/img/<id>/<w>.webp). */
export const INLINE_IMAGE_WIDTH = 960;

/** The variant to insert into an article body: the largest width ≤ 960 (else the smallest), with its size. */
export function inlineImage(m: { key: string; widths: number[] | null; width: number | null; height: number | null }):
  { src: string; width: number | null; height: number | null } | null {
  const widths = [...(m.widths ?? [])].filter((w) => Number.isInteger(w) && w > 0).sort((a, b) => a - b);
  if (!widths.length || !/^img\/\d+\/$/.test(m.key)) return null;
  const w = [...widths].reverse().find((x) => x <= INLINE_IMAGE_WIDTH) ?? widths[0];
  const largest = widths[widths.length - 1];
  const fullW = m.width ?? largest;
  const height = m.height ? Math.round((m.height * w) / fullW) : null;
  return { src: `/media/${m.key}${w}.webp`, width: w, height };
}
