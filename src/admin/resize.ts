// Admin-only: photos are resized in the browser (the server never processes images).
// Only imported from admin page scripts, so it never reaches the public bundles.
import { ACCEPTED_IMAGE_TYPES, IMAGE_WIDTHS, MAX_IMAGE_BYTES, MSG, WEBP_QUALITY } from '../lib/media-rules';

export type ResizedImage = { width: number; height: number; blob: Blob };

const ACCEPTED_EXTENSIONS = /\.(?:jpe?g|png|webp)$/i;

/** JPG, PNG or WebP by MIME type (or by extension when the browser gives no type). */
export function acceptedImage(file: File): boolean {
  return file.type ? (ACCEPTED_IMAGE_TYPES as readonly string[]).includes(file.type) : ACCEPTED_EXTENSIONS.test(file.name);
}

/** Decodes the photo, or throws the "format not supported" message (HEIC, broken files, other types). */
export async function decodeImage(file: File): Promise<ImageBitmap> {
  if (file.size > MAX_IMAGE_BYTES) throw new Error(MSG.imageSize);
  if (!acceptedImage(file)) throw new Error(MSG.imageFormat);
  try {
    return await createImageBitmap(file);
  } catch {
    throw new Error(MSG.imageFormat);
  }
}

function toWebp(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      // Browsers without a WebP encoder silently return PNG.
      if (blob && blob.type === 'image/webp') resolve(blob);
      else reject(new Error(MSG.webpUnsupported));
    }, 'image/webp', WEBP_QUALITY);
  });
}

/**
 * Produces WebP versions at the given widths (default 480, 960, 1600), skipping widths larger than
 * the photo. Throws `Ukuran foto melebihi 25 MB.` for files over 25 MB and
 * `Format foto tidak didukung. Gunakan JPG, PNG, atau WebP.` when the photo cannot be decoded.
 */
export async function resizeToWebp(file: File, widths: readonly number[] = IMAGE_WIDTHS): Promise<ResizedImage[]> {
  const bitmap = await decodeImage(file);
  try {
    let fitting = [...widths].sort((a, b) => a - b).filter((w) => w <= bitmap.width);
    // Photos narrower than the smallest preset upload as a single variant at their own width.
    if (!fitting.length) fitting = [bitmap.width];
    const out: ResizedImage[] = [];
    for (const width of fitting) {
      const height = Math.max(1, Math.round((bitmap.height * width) / bitmap.width));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error(MSG.webpUnsupported);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bitmap, 0, 0, width, height);
      out.push({ width, height, blob: await toWebp(canvas) });
      canvas.width = canvas.height = 0; // free the pixels early
    }
    return out;
  } finally {
    bitmap.close();
  }
}
