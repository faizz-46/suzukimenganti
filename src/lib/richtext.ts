// Allowlist renderer for the article body (the admin editor's JSON document → HTML).
// The editor's HTML is never trusted: the server stores body_json and renders body_html with this.
// Dependency-free and erasable TypeScript only, so scripts/seed-lib.mjs can import it in Node too.

export type JSONContent = {
  type?: string;
  attrs?: Record<string, unknown>;
  content?: JSONContent[];
  marks?: { type: string; attrs?: Record<string, unknown> }[];
  text?: string;
};
export type TocItem = { id: string; text: string; level: number };
export type RenderOptions = {
  /** Called with the media id of every uploaded image; false drops the image (e.g. not approved). */
  imageAllowed?: (mediaId: number) => boolean;
};

export const MAX_BODY_BYTES = 500 * 1024;
export const MAX_DEPTH = 40;
export const BODY_INVALID = 'Isi artikel tidak valid. Muat ulang halaman lalu coba lagi.';
export const BODY_TOO_LARGE = 'Isi artikel terlalu panjang (maksimal 500 KB).';

/** Inline images must be uploaded media: /media/img/<id>/<width>.webp */
export const IMAGE_SRC_RE = /^\/media\/img\/(\d+)\/(\d+)\.webp$/;

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (c) => ESCAPES[c]);

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isNode = (v: unknown): v is JSONContent => isRecord(v);
const children = (n: JSONContent): JSONContent[] => (Array.isArray(n.content) ? n.content.filter(isNode) : []);
const attr = (n: JSONContent, key: string): unknown => (isRecord(n.attrs) ? n.attrs[key] : undefined);
const smallInt = (v: unknown, min: number, max: number): number | null => {
  const n = typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : v;
  return typeof n === 'number' && Number.isInteger(n) && n >= min && n <= max ? n : null;
};

/** http(s) URLs and site-relative paths (`/…`, but not `//host` or `/\host`). */
export function safeHref(value: unknown): { href: string; external: boolean } | null {
  if (typeof value !== 'string') return null;
  const href = value.trim();
  if (!href || href.length > 2000 || /[\s\u0000-\u001f\u007f\\]/.test(href)) return null;
  if (/^https?:\/\/[^/]/i.test(href)) return { href, external: true };
  if (/^\/(?![/])/.test(href)) return { href, external: false };
  return null;
}

/** "Harga OTR & Pajak" → "harga-otr-pajak" (ASCII). Empty → "bagian". */
export function headingSlug(text: string): string {
  const slug = text.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '');
  return slug || 'bagian';
}

/** Plain text of a node and its descendants (bounded depth). */
function plainText(n: JSONContent, depth = 0): string {
  if (depth > MAX_DEPTH) return '';
  if (n.type === 'text') return typeof n.text === 'string' ? n.text : '';
  if (n.type === 'hardBreak') return ' ';
  return children(n).map((c) => plainText(c, depth + 1)).join('');
}

/** One render pass: HTML, TOC entries and the media ids of the images it reaches (so they can never diverge). */
type Ctx = { used: Set<string>; next: Map<string, number>; toc: TocItem[]; images: number[]; opts: RenderOptions };

function uniqueId(ctx: Ctx, text: string): string {
  // Prefix avoids colliding with page landmarks like `toc-title`, `keselamatan`, `tipe`.
  const base = `bagian-${headingSlug(text)}`;
  let id = base;
  // Resume from the last suffix used for this base, so many equal headings stay linear.
  let n = ctx.next.get(base) ?? 2;
  while (ctx.used.has(id)) id = `${base}-${n++}`;
  ctx.next.set(base, n);
  ctx.used.add(id);
  return id;
}

function renderText(n: JSONContent): string {
  if (typeof n.text !== 'string') return '';
  let html = escapeHtml(n.text);
  const marks = Array.isArray(n.marks) ? n.marks.filter(isRecord) : [];
  // The first mark is the outermost.
  for (const mark of [...marks].reverse()) {
    if (mark.type === 'bold') html = `<strong>${html}</strong>`;
    else if (mark.type === 'italic') html = `<em>${html}</em>`;
    else if (mark.type === 'link') {
      const link = safeHref(isRecord(mark.attrs) ? mark.attrs.href : undefined);
      if (link) html = `<a href="${escapeHtml(link.href)}"${link.external ? ' rel="noopener"' : ''}>${html}</a>`;
    }
  }
  return html;
}

function renderImage(n: JSONContent, ctx: Ctx): string {
  const src = attr(n, 'src');
  const m = typeof src === 'string' ? IMAGE_SRC_RE.exec(src) : null;
  if (!m) return '';
  ctx.images.push(Number(m[1]));
  if (ctx.opts.imageAllowed && !ctx.opts.imageAllowed(Number(m[1]))) return '';
  const alt = attr(n, 'alt');
  const width = smallInt(attr(n, 'width'), 1, 10000);
  const height = smallInt(attr(n, 'height'), 1, 10000);
  const size = width && height ? ` width="${width}" height="${height}"` : '';
  return `<figure><img src="${src}" alt="${escapeHtml(typeof alt === 'string' ? alt : '')}"${size} loading="lazy" decoding="async"></figure>`;
}

function renderInline(nodes: JSONContent[], ctx: Ctx, depth: number): string {
  return nodes.map((n) => {
    if (n.type === 'text') return renderText(n);
    if (n.type === 'hardBreak') return '<br>';
    if (n.type === 'image') return renderImage(n, ctx);
    return escapeHtml(plainText(n, depth + 1));
  }).join('');
}

function cell(n: JSONContent, tag: 'th' | 'td', scope: string, ctx: Ctx, depth: number): string {
  const colspan = smallInt(attr(n, 'colspan'), 2, 50);
  const rowspan = smallInt(attr(n, 'rowspan'), 2, 50);
  const attrs = `${scope}${colspan ? ` colspan="${colspan}"` : ''}${rowspan ? ` rowspan="${rowspan}"` : ''}`;
  return `<${tag}${attrs}>${renderBlocks(children(n), ctx, depth + 1)}</${tag}>`;
}

function renderTable(n: JSONContent, ctx: Ctx, depth: number): string {
  const rows = children(n).filter((r) => r.type === 'tableRow').map((row, i) => {
    const cells = children(row).map((c) => {
      if (c.type === 'tableHeader') return cell(c, 'th', i === 0 ? ' scope="col"' : ' scope="row"', ctx, depth + 1);
      if (c.type === 'tableCell') return cell(c, 'td', '', ctx, depth + 1);
      return '';
    }).join('');
    return cells ? `<tr>${cells}</tr>` : '';
  }).join('');
  return rows ? `<div class="rich-table"><table><tbody>${rows}</tbody></table></div>` : '';
}

function renderBlock(n: JSONContent, ctx: Ctx, depth: number): string {
  if (depth > MAX_DEPTH) return '';
  switch (n.type) {
    case 'paragraph': {
      const inner = renderInline(children(n), ctx, depth);
      return inner ? `<p>${inner}</p>` : '';
    }
    case 'heading': {
      const level = Math.min(4, Math.max(2, smallInt(attr(n, 'level'), 0, 99) ?? 2));
      const text = plainText(n).trim();
      const id = uniqueId(ctx, text);
      if (level <= 3 && text) ctx.toc.push({ id, text, level });
      return `<h${level} id="${id}">${renderInline(children(n), ctx, depth)}</h${level}>`;
    }
    case 'bulletList':
    case 'orderedList': {
      const tag = n.type === 'bulletList' ? 'ul' : 'ol';
      const start = tag === 'ol' ? smallInt(attr(n, 'start'), 2, 100000) : null;
      const items = children(n).filter((c) => c.type === 'listItem')
        .map((li) => `<li>${renderBlocks(children(li), ctx, depth + 2)}</li>`).join('');
      return items ? `<${tag}${start ? ` start="${start}"` : ''}>${items}</${tag}>` : '';
    }
    case 'blockquote': {
      const inner = renderBlocks(children(n), ctx, depth + 1);
      return inner ? `<blockquote>${inner}</blockquote>` : '';
    }
    case 'table': return renderTable(n, ctx, depth);
    case 'horizontalRule': return '<hr>';
    case 'image': return renderImage(n, ctx);
    case 'text':
    case 'hardBreak':
      return renderInline([n], ctx, depth);
    default: {
      // Unknown nodes: their text only.
      const text = plainText(n, depth);
      return text ? `<p>${escapeHtml(text)}</p>` : '';
    }
  }
}

function renderBlocks(nodes: JSONContent[], ctx: Ctx, depth: number): string {
  return nodes.map((n) => renderBlock(n, ctx, depth)).join('');
}

function render(doc: JSONContent, opts: RenderOptions): { html: string; toc: TocItem[]; images: number[] } {
  const ctx: Ctx = { used: new Set(), next: new Map(), toc: [], images: [], opts };
  if (!isNode(doc)) return { html: '', toc: [], images: [] };
  return { html: renderBlocks(children(doc), ctx, 0), toc: ctx.toc, images: ctx.images };
}

/** Allowlisted HTML for an editor document. All text is escaped; headings H2–H4 get unique ids. */
export function renderRichText(doc: JSONContent, opts: RenderOptions = {}): string {
  return render(doc, opts).html;
}

/** Table of contents (H2/H3) with the same ids as renderRichText. */
export function extractToc(doc: JSONContent): TocItem[] {
  return render(doc, {}).toc;
}

/**
 * Media ids of every uploaded image the renderer reaches, in order (before any `imageAllowed` filter).
 * Collected in the same pass as renderRichText, so an image that can be rendered is always listed.
 */
export function richTextImageIds(doc: JSONContent): number[] {
  return render(doc, {}).images;
}

function depthOk(v: unknown, depth: number): boolean {
  if (depth > MAX_DEPTH * 2 + 4) return false;
  if (Array.isArray(v)) return v.every((x) => depthOk(x, depth + 1));
  if (v && typeof v === 'object') return Object.values(v).every((x) => depthOk(x, depth + 1));
  return true;
}

/** Parses a submitted body_json: a `{ type: 'doc', content?: [] }` object, at most 500 KB, bounded nesting. */
export function parseRichTextDoc(json: string): { ok: true; doc: JSONContent } | { ok: false; error: string } {
  if (new TextEncoder().encode(json).length > MAX_BODY_BYTES) return { ok: false, error: BODY_TOO_LARGE };
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return { ok: false, error: BODY_INVALID };
  }
  if (!isNode(value) || value.type !== 'doc' || (value.content !== undefined && !Array.isArray(value.content)) || !depthOk(value, 0)) {
    return { ok: false, error: BODY_INVALID };
  }
  return { ok: true, doc: value };
}
