// Article body editor (admin only, imported by /admin/artikel/<id>/ only, so Tiptap never reaches public pages).
// The editor keeps the hidden `body_json` field up to date; the server validates it and renders the HTML
// itself (src/lib/richtext.ts). Without JavaScript the hidden field stays empty and the stored body is kept.
import { Editor, type JSONContent } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import Link from '@tiptap/extension-link';
import Image from '@tiptap/extension-image';
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table';
import { safeHref } from '../lib/richtext';

type Action = { label: string; run: (e: Editor) => void; active?: (e: Editor) => boolean; group: string };

const ACTIONS: Record<string, Action> = {
  paragraph: { group: 'blok', label: 'Paragraf', run: (e) => e.chain().focus().setParagraph().run(), active: (e) => e.isActive('paragraph') },
  h2: { group: 'blok', label: 'H2', run: (e) => e.chain().focus().toggleHeading({ level: 2 }).run(), active: (e) => e.isActive('heading', { level: 2 }) },
  h3: { group: 'blok', label: 'H3', run: (e) => e.chain().focus().toggleHeading({ level: 3 }).run(), active: (e) => e.isActive('heading', { level: 3 }) },
  h4: { group: 'blok', label: 'H4', run: (e) => e.chain().focus().toggleHeading({ level: 4 }).run(), active: (e) => e.isActive('heading', { level: 4 }) },
  bold: { group: 'teks', label: 'Tebal', run: (e) => e.chain().focus().toggleBold().run(), active: (e) => e.isActive('bold') },
  italic: { group: 'teks', label: 'Miring', run: (e) => e.chain().focus().toggleItalic().run(), active: (e) => e.isActive('italic') },
  link: { group: 'teks', label: 'Tautan', run: setLink, active: (e) => e.isActive('link') },
  bullet: { group: 'daftar', label: 'Daftar poin', run: (e) => e.chain().focus().toggleBulletList().run(), active: (e) => e.isActive('bulletList') },
  ordered: { group: 'daftar', label: 'Daftar nomor', run: (e) => e.chain().focus().toggleOrderedList().run(), active: (e) => e.isActive('orderedList') },
  quote: { group: 'daftar', label: 'Kutipan', run: (e) => e.chain().focus().toggleBlockquote().run(), active: (e) => e.isActive('blockquote') },
  rule: { group: 'daftar', label: 'Garis', run: (e) => e.chain().focus().setHorizontalRule().run() },
  table: { group: 'tabel', label: 'Tabel', run: (e) => e.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
  row: { group: 'tabel', label: '+ Baris', run: (e) => e.chain().focus().addRowAfter().run() },
  col: { group: 'tabel', label: '+ Kolom', run: (e) => e.chain().focus().addColumnAfter().run() },
  delRow: { group: 'tabel', label: '− Baris', run: (e) => e.chain().focus().deleteRow().run() },
  delCol: { group: 'tabel', label: '− Kolom', run: (e) => e.chain().focus().deleteColumn().run() },
  delTable: { group: 'tabel', label: 'Hapus tabel', run: (e) => e.chain().focus().deleteTable().run() },
  undo: { group: 'riwayat', label: 'Urungkan', run: (e) => e.chain().focus().undo().run() },
  redo: { group: 'riwayat', label: 'Ulangi', run: (e) => e.chain().focus().redo().run() },
};
const TABLE_ONLY = new Set(['row', 'col', 'delRow', 'delCol', 'delTable']);

function setLink(e: Editor) {
  const current = (e.getAttributes('link').href as string | undefined) ?? '';
  const value = window.prompt('Alamat tautan (https://… atau /halaman/). Kosongkan untuk menghapus tautan.', current);
  if (value === null) return;
  if (value.trim() === '') { e.chain().focus().extendMarkRange('link').unsetLink().run(); return; }
  const link = safeHref(value);
  if (!link) { window.alert('Gunakan alamat yang diawali https:// atau / (halaman di situs ini).'); return; }
  e.chain().focus().extendMarkRange('link').setLink({ href: link.href }).run();
}

function readInitial(root: HTMLElement): JSONContent | undefined {
  const raw = root.querySelector<HTMLScriptElement>('script[data-rte-initial]')?.textContent ?? '';
  try {
    const doc = JSON.parse(raw);
    return doc && doc.type === 'doc' ? doc : undefined;
  } catch {
    return undefined;
  }
}

function mount(root: HTMLElement) {
  const surface = root.querySelector<HTMLElement>('[data-rte-surface]');
  const input = root.querySelector<HTMLInputElement>('input[data-rte-input]');
  const toolbar = root.querySelector<HTMLElement>('[data-rte-toolbar]');
  if (!surface || !input || !toolbar) return;

  const editor = new Editor({
    element: surface,
    content: readInitial(root) ?? { type: 'doc', content: [{ type: 'paragraph' }] },
    extensions: [
      StarterKit.configure({
        heading: { levels: [2, 3, 4] },
        link: false, code: false, codeBlock: false, strike: false, underline: false,
      }),
      Link.configure({ openOnClick: false, autolink: true, protocols: ['http', 'https'], isAllowedUri: (url) => !!safeHref(url) }),
      Image.configure({ inline: false, allowBase64: false }),
      Table.configure({ resizable: false }), TableRow, TableHeader, TableCell,
    ],
    editorProps: {
      attributes: {
        class: 'rte-content', role: 'textbox', 'aria-multiline': 'true', 'aria-labelledby': root.dataset.labelledby ?? '',
      },
    },
  });

  const sync = () => { input.value = JSON.stringify(editor.getJSON()); };
  const buttons = Object.entries(ACTIONS).map(([key, action]) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'secondary';
    b.textContent = action.label;
    b.dataset.action = key;
    if (action.active) b.setAttribute('aria-pressed', 'false');
    // Keep the caret in the editor when a button is pressed with the mouse or a finger.
    b.addEventListener('mousedown', (event) => event.preventDefault());
    b.addEventListener('click', () => action.run(editor));
    toolbar.append(b);
    return { b, key, action };
  });
  const refresh = () => {
    const inTable = editor.isActive('table');
    for (const { b, key, action } of buttons) {
      if (action.active) b.setAttribute('aria-pressed', String(action.active(editor)));
      if (TABLE_ONLY.has(key)) b.hidden = !inTable;
    }
  };

  // "Sisipkan foto": the photo selected in the article's image picker (a <MediaField>).
  const picker = document.getElementById(root.dataset.imagePicker ?? '') as HTMLSelectElement | null;
  const insert = root.querySelector<HTMLButtonElement>('[data-rte-insert-image]');
  const status = root.querySelector<HTMLElement>('[data-rte-status]');
  if (picker && insert) {
    insert.hidden = false;
    insert.addEventListener('click', () => {
      const o = picker.selectedOptions[0];
      if (!o?.dataset.src) { if (status) status.textContent = 'Pilih atau unggah foto terlebih dahulu.'; picker.focus(); return; }
      const width = Number(o.dataset.width) || undefined;
      const height = Number(o.dataset.height) || undefined;
      editor.chain().focus().setImage({ src: o.dataset.src, alt: o.dataset.alt ?? '', width, height }).run();
      if (status) status.textContent = 'Foto disisipkan.';
    });
  }

  editor.on('update', sync);
  editor.on('selectionUpdate', refresh);
  editor.on('transaction', refresh);
  sync();
  refresh();
  root.classList.add('rte-ready');
}

document.querySelectorAll<HTMLElement>('[data-rte]').forEach(mount);

// Character counters for the SEO panel and a live search-snippet preview.
function initCounters() {
  for (const out of document.querySelectorAll<HTMLElement>('[data-count-for]')) {
    const field = document.getElementById(out.dataset.countFor ?? '') as HTMLInputElement | HTMLTextAreaElement | null;
    const limit = Number(out.dataset.limit);
    if (!field || !limit) continue;
    const update = () => {
      const n = [...field.value.trim()].length;
      out.textContent = n > limit ? `${n} karakter. Lebih dari ${limit}, bisa terpotong di hasil pencarian.` : `${n}/${limit} karakter.`;
      out.classList.toggle('warn', n > limit);
    };
    field.addEventListener('input', update);
    update();
  }
  const snippet = document.querySelector<HTMLElement>('[data-snippet]');
  if (!snippet) return;
  const get = (id: string) => (document.getElementById(id) as HTMLInputElement | HTMLTextAreaElement | null)?.value.trim() ?? '';
  const titleOut = snippet.querySelector<HTMLElement>('[data-snippet-title]');
  const urlOut = snippet.querySelector<HTMLElement>('[data-snippet-url]');
  const descOut = snippet.querySelector<HTMLElement>('[data-snippet-desc]');
  const update = () => {
    const title = get('f-seoTitle') || get('f-title') || 'Judul artikel';
    if (titleOut) titleOut.textContent = `${title} | ${snippet.dataset.site ?? ''}`;
    if (urlOut) urlOut.textContent = `${snippet.dataset.host ?? ''}/artikel/${get('f-slug') || '…'}/`;
    if (descOut) descOut.textContent = get('f-metaDescription') || get('f-summary') || 'Deskripsi SEO belum diisi.';
  };
  for (const id of ['f-seoTitle', 'f-title', 'f-slug', 'f-metaDescription', 'f-summary']) document.getElementById(id)?.addEventListener('input', update);
  update();
}
initCounters();
