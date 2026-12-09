// Admin-only: uploads to POST /api/admin/media and the behaviour of <MediaField> (src/components/admin/MediaField.astro).
// Photos are resized to WebP here (src/admin/resize.ts); nothing is sent when a photo cannot be used.
import type { ImageUploadResult, PdfUploadResult } from '../lib/repo/admin/media';
import { inlineImage, MAX_PDF_BYTES, MSG, type Rights } from '../lib/media-rules';
import { decodeImage, resizeToWebp } from './resize';

export const MEDIA_API = '/api/admin/media';

async function send(form: FormData): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(MEDIA_API, { method: 'POST', body: form, credentials: 'same-origin' });
  } catch {
    throw new Error(MSG.uploadFailed);
  }
  const body = await res.json().catch(() => null) as { error?: string } | null;
  if (!res.ok) throw new Error(body?.error ?? MSG.uploadFailed);
  return body;
}

/** Resizes in the browser, then uploads the WebP widths. Throws an Indonesian message on any problem. */
export async function uploadImage(file: File, { alt, rights }: { alt: string; rights: Rights }): Promise<ImageUploadResult> {
  if (!alt.trim()) throw new Error(MSG.altRequired);
  const sizes = await resizeToWebp(file);
  const form = new FormData();
  form.set('kind', 'image');
  form.set('alt', alt.trim());
  form.set('rights', rights);
  for (const s of sizes) form.set(`w${s.width}`, s.blob, `${s.width}.webp`);
  const largest = sizes[sizes.length - 1];
  form.set('width', String(largest.width));
  form.set('height', String(largest.height));
  return send(form) as Promise<ImageUploadResult>;
}

export function checkPdf(file: File): void {
  if (file.size > MAX_PDF_BYTES) throw new Error(MSG.pdfSize);
  if (file.type ? file.type !== 'application/pdf' : !/\.pdf$/i.test(file.name)) throw new Error(MSG.pdfType);
}

export async function uploadPdf(file: File, { alt, rights }: { alt: string; rights: Rights }): Promise<PdfUploadResult> {
  checkPdf(file);
  const form = new FormData();
  form.set('kind', 'pdf');
  form.set('alt', alt.trim());
  form.set('rights', rights);
  form.set('file', file, file.name);
  return send(form) as Promise<PdfUploadResult>;
}

// ---------------------------------------------------------------- <MediaField>

const q = <T extends Element>(root: Element, sel: string) => root.querySelector<T>(sel);

function setPreview(field: HTMLElement, url: string | null, kind: string) {
  const box = q<HTMLElement>(field, '[data-media-preview]');
  if (!box) return;
  box.replaceChildren();
  if (!url) return;
  if (kind === 'pdf') {
    const a = document.createElement('a');
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener';
    a.textContent = 'Lihat PDF';
    box.append(a);
  } else {
    const img = document.createElement('img');
    img.src = url;
    img.alt = '';
    img.width = 160;
    img.height = 90;
    box.append(img);
  }
}

function message(field: HTMLElement, error: string, status = '') {
  const e = q<HTMLElement>(field, '[data-media-error]');
  const s = q<HTMLElement>(field, '[data-media-status]');
  if (e) e.textContent = error;
  if (s) s.textContent = status;
}

async function onFileChosen(field: HTMLElement, input: HTMLInputElement) {
  const file = input.files?.[0];
  message(field, '');
  if (!file) return;
  const previous = field.dataset.objectUrl;
  if (previous) {
    URL.revokeObjectURL(previous);
    delete field.dataset.objectUrl;
  }
  try {
    if (field.dataset.kind === 'pdf') {
      checkPdf(file);
    } else {
      const bitmap = await decodeImage(file);
      bitmap.close();
      const objectUrl = URL.createObjectURL(file);
      field.dataset.objectUrl = objectUrl;
      setPreview(field, objectUrl, 'image');
    }
  } catch (e) {
    setPreview(field, null, 'image');
    message(field, (e as Error).message);
  }
}

/** Adds the new media to every picker of the same kind, selects it in this field. */
function addOption(field: HTMLElement, id: number, label: string, preview: string, data: Record<string, string> = {}) {
  for (const select of document.querySelectorAll<HTMLSelectElement>(`[data-media-field][data-kind="${field.dataset.kind}"] select[data-media-select]`)) {
    if ([...select.options].some((o) => o.value === String(id))) continue;
    const option = new Option(label, String(id));
    option.dataset.preview = preview;
    Object.assign(option.dataset, data);
    select.add(option);
  }
  const own = q<HTMLSelectElement>(field, 'select[data-media-select]');
  if (own) own.value = String(id);
}

async function upload(field: HTMLElement, button: HTMLButtonElement) {
  if (button.disabled) return;
  const fileInput = q<HTMLInputElement>(field, '[data-media-file]');
  const altInput = q<HTMLInputElement>(field, '[data-media-alt]');
  const rights = (q<HTMLSelectElement>(field, '[data-media-rights]')?.value ?? 'reference') as Rights;
  const file = fileInput?.files?.[0];
  const pdf = field.dataset.kind === 'pdf';
  if (!file) { message(field, pdf ? MSG.pdfMissing : 'Pilih foto terlebih dahulu.'); fileInput?.focus(); return; }
  const alt = altInput?.value.trim() ?? '';
  button.disabled = true;
  message(field, '', pdf ? 'Mengunggah…' : 'Memproses dan mengunggah foto…');
  try {
    let id: number, preview: string;
    const data: Record<string, string> = {};
    if (pdf) {
      const r = await uploadPdf(file, { alt, rights });
      id = r.id; preview = r.url;
    } else {
      const r = await uploadImage(file, { alt, rights });
      id = r.id; preview = `/media/${r.key}${r.widths[0]}.webp`;
      const img = inlineImage({ key: r.key, widths: r.widths, width: r.width, height: r.height });
      if (img) Object.assign(data, { src: img.src, alt, ...(img.width && img.height ? { width: String(img.width), height: String(img.height) } : {}) });
    }
    if (field.dataset.afterUpload === 'reload') {
      location.assign(`${location.pathname}?diunggah=${id}#media-${id}`);
      return;
    }
    const label = `#${id} ${alt || file.name} (${rights === 'approved' ? 'disetujui' : 'referensi'})`;
    addOption(field, id, label, preview, data);
    setPreview(field, preview, pdf ? 'pdf' : 'image');
    if (fileInput) fileInput.value = '';
    if (altInput) altInput.value = '';
    message(field, '', `${pdf ? 'Brosur' : 'Foto'} diunggah (#${id}). Simpan formulir untuk memakainya.`);
  } catch (e) {
    message(field, (e as Error).message);
    if ((e as Error).message === MSG.altRequired) altInput?.focus();
  } finally {
    button.disabled = false;
  }
}

/** Event delegation, so rows added later by "Tambah baris" work too. */
export function initMediaFields(root: Document = document) {
  root.documentElement.classList.add('media-js');
  root.addEventListener('change', (event) => {
    const target = event.target as HTMLElement;
    const field = target.closest<HTMLElement>('[data-media-field]');
    if (!field) return;
    if (target.matches('[data-media-file]')) void onFileChosen(field, target as HTMLInputElement);
    if (target.matches('select[data-media-select]')) {
      const option = (target as HTMLSelectElement).selectedOptions[0];
      setPreview(field, option?.dataset.preview ?? null, field.dataset.kind ?? 'image');
    }
  });
  root.addEventListener('click', (event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-media-upload]');
    const field = button?.closest<HTMLElement>('[data-media-field]');
    if (button && field) void upload(field, button);
  });
  // Enter in the alt text uploads instead of submitting the surrounding form.
  root.addEventListener('keydown', (event) => {
    const target = event.target as HTMLElement;
    if ((event as KeyboardEvent).key !== 'Enter' || !target.matches('[data-media-alt]')) return;
    event.preventDefault();
    const field = target.closest<HTMLElement>('[data-media-field]');
    const button = field && q<HTMLButtonElement>(field, '[data-media-upload]');
    if (field && button) void upload(field, button);
  });
}

initMediaFields();
