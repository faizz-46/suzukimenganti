import { describe, expect, it } from 'vitest';
import { extractToc, parseRichTextDoc, renderRichText, richTextImageIds, type JSONContent } from '../../src/lib/richtext';

const doc = (...content: JSONContent[]): JSONContent => ({ type: 'doc', content });
const p = (...content: JSONContent[]): JSONContent => ({ type: 'paragraph', content });
const t = (text: string, marks?: JSONContent['marks']): JSONContent => ({ type: 'text', text, ...(marks ? { marks } : {}) });
const h = (level: number, text: string): JSONContent => ({ type: 'heading', attrs: { level }, content: [t(text)] });
const link = (href: string) => [{ type: 'link', attrs: { href } }];

describe('renderRichText', () => {
  it('escapes a <script>-bearing text node', () => {
    const html = renderRichText(doc(p(t('<script>alert("x")</script> & \'y\''))));
    expect(html).not.toContain('<script');
    expect(html).toContain('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;y&#39;');
  });

  it('renders a javascript: link as plain text', () => {
    const html = renderRichText(doc(p(t('klik', link('javascript:alert(1)')))));
    expect(html).toBe('<p>klik</p>');
  });

  it('drops protocol-relative and backslash links, keeps http(s) and site-relative ones', () => {
    expect(renderRichText(doc(p(t('a', link('//evil.example/x')))))).toBe('<p>a</p>');
    expect(renderRichText(doc(p(t('a', link('/\\evil.example')))))).toBe('<p>a</p>');
    expect(renderRichText(doc(p(t('a', link('data:text/html,x')))))).toBe('<p>a</p>');
    expect(renderRichText(doc(p(t('harga', link('/harga/')))))).toBe('<p><a href="/harga/">harga</a></p>');
    expect(renderRichText(doc(p(t('x', link('https://example.com/?a=1&b="2"'))))))
      .toBe('<p><a href="https://example.com/?a=1&amp;b=&quot;2&quot;" rel="noopener">x</a></p>');
  });

  it('renders bold and italic, ignores unknown marks', () => {
    const html = renderRichText(doc(p(t('a', [{ type: 'bold' }, { type: 'italic' }]), t('b', [{ type: 'code' }]))));
    expect(html).toBe('<p><strong><em>a</em></strong>b</p>');
  });

  it('renders an H1 node as <h2 with an id, clamps H6 to H4', () => {
    const html = renderRichText(doc(h(1, 'Judul Utama'), h(6, 'Kecil')));
    expect(html).toContain('<h2 id="bagian-judul-utama">Judul Utama</h2>');
    expect(html).toContain('<h4 id="bagian-kecil">Kecil</h4>');
    expect(html).not.toContain('<h1');
  });

  it('gives duplicate headings unique ids', () => {
    const html = renderRichText(doc(h(2, 'Harga'), h(2, 'Harga'), h(3, '')));
    expect(html).toContain('id="bagian-harga"');
    expect(html).toContain('id="bagian-harga-2"');
    expect(html).toContain('id="bagian-bagian"');
  });

  it('keeps heading ids unique and linear for many equal headings', () => {
    const html = renderRichText(doc(h(2, 'A'), h(2, 'A-2'), h(2, 'A'), h(2, 'A')));
    expect([...html.matchAll(/id="([^"]+)"/g)].map((m) => m[1])).toEqual(['bagian-a', 'bagian-a-2', 'bagian-a-3', 'bagian-a-4']);
    const many = doc(...Array.from({ length: 5000 }, () => h(2, 'a')));
    const t0 = Date.now();
    const toc = extractToc(many);
    expect(new Set(toc.map((x) => x.id)).size).toBe(5000);
    expect(Date.now() - t0).toBeLessThan(500);
  });

  it('drops an image with an external src, keeps an uploaded one', () => {
    const ext = renderRichText(doc({ type: 'image', attrs: { src: 'https://evil.example/a.webp', alt: 'x' } }));
    expect(ext).not.toContain('<img');
    const tricky = renderRichText(doc({ type: 'image', attrs: { src: '/media/img/1/960.webp" onerror="x', alt: 'x' } }));
    expect(tricky).not.toContain('<img');
    const ok = renderRichText(doc({ type: 'image', attrs: { src: '/media/img/12/960.webp', alt: 'Fronx "GX"', width: 960, height: 540 } }));
    expect(ok).toBe('<figure><img src="/media/img/12/960.webp" alt="Fronx &quot;GX&quot;" width="960" height="540" loading="lazy" decoding="async"></figure>');
  });

  it('can filter images (e.g. only approved media)', () => {
    const d = doc({ type: 'image', attrs: { src: '/media/img/3/480.webp', alt: '' } }, { type: 'image', attrs: { src: '/media/img/4/480.webp', alt: '' } });
    expect(richTextImageIds(d)).toEqual([3, 4]);
    const html = renderRichText(d, { imageAllowed: (id) => id === 4 });
    expect(html).not.toContain('/media/img/3/');
    expect(html).toContain('/media/img/4/');
  });

  it('lists every image it renders, even deep inside nested tables', () => {
    let inner: JSONContent = p({ type: 'image', attrs: { src: '/media/img/7/960.webp', alt: 'x' } });
    for (let i = 0; i < 13; i++) inner = { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [inner] }] }] };
    const d = doc(inner);
    expect(parseRichTextDoc(JSON.stringify(d)).ok).toBe(true);
    expect(renderRichText(d)).toContain('/media/img/7/960.webp');
    expect(richTextImageIds(d)).toEqual([7]);
    expect(renderRichText(d, { imageAllowed: () => false })).not.toContain('<img');
    // Too deep to render → not listed either.
    let deeper: JSONContent = { type: 'image', attrs: { src: '/media/img/8/960.webp', alt: '' } };
    for (let i = 0; i < 60; i++) deeper = { type: 'blockquote', content: [deeper] };
    expect(renderRichText(doc(deeper))).not.toContain('<img');
    expect(richTextImageIds(doc(deeper))).toEqual([]);
  });

  it('renders a table with header cells', () => {
    const cell = (type: string, text: string): JSONContent => ({ type, content: [p(t(text))] });
    const html = renderRichText(doc({
      type: 'table', content: [
        { type: 'tableRow', content: [cell('tableHeader', 'Tipe'), cell('tableHeader', 'Harga')] },
        { type: 'tableRow', content: [cell('tableCell', 'GL'), { type: 'tableCell', attrs: { colspan: 2 }, content: [p(t('Rp1'))] }] },
      ],
    }));
    expect(html).toContain('<table>');
    expect(html).toContain('<th scope="col"><p>Tipe</p></th>');
    expect(html).toContain('<td colspan="2"><p>Rp1</p></td>');
  });

  it('renders lists, quotes, breaks and rules', () => {
    const html = renderRichText(doc(
      { type: 'bulletList', content: [{ type: 'listItem', content: [p(t('satu'))] }] },
      { type: 'orderedList', content: [{ type: 'listItem', content: [p(t('dua'))] }] },
      { type: 'blockquote', content: [p(t('kutip'), { type: 'hardBreak' }, t('lagi'))] },
      { type: 'horizontalRule' },
    ));
    expect(html).toBe('<ul><li><p>satu</p></li></ul><ol><li><p>dua</p></li></ol><blockquote><p>kutip<br>lagi</p></blockquote><hr>');
  });

  it('renders only the text of unknown nodes', () => {
    const html = renderRichText(doc({ type: 'codeBlock', attrs: { language: 'x' }, content: [t('<b>kode</b>')] }, { type: 'iframe', attrs: { src: 'https://x' } }));
    expect(html).toBe('<p>&lt;b&gt;kode&lt;/b&gt;</p>');
  });

  it('survives junk input', () => {
    expect(renderRichText(null as unknown as JSONContent)).toBe('');
    expect(renderRichText({ type: 'doc', content: 'x' } as unknown as JSONContent)).toBe('');
    expect(renderRichText(doc(p({ type: 'text', text: 5 } as unknown as JSONContent)))).toBe('');
  });
});

describe('extractToc', () => {
  it('returns H2/H3 only, with the ids used in the HTML', () => {
    const d = doc(h(1, 'Satu'), p(t('x')), h(3, 'Dua'), h(4, 'Tiga'), h(2, 'Satu'));
    expect(extractToc(d)).toEqual([
      { id: 'bagian-satu', text: 'Satu', level: 2 },
      { id: 'bagian-dua', text: 'Dua', level: 3 },
      { id: 'bagian-satu-2', text: 'Satu', level: 2 },
    ]);
    const html = renderRichText(d);
    for (const item of extractToc(d)) expect(html).toContain(`id="${item.id}"`);
  });
});

describe('parseRichTextDoc', () => {
  it('accepts a doc object', () => {
    expect(parseRichTextDoc(JSON.stringify(doc(p(t('a')))))).toEqual({ ok: true, doc: doc(p(t('a'))) });
  });
  it('rejects non-doc JSON, invalid JSON, oversize and deep input with Indonesian errors', () => {
    for (const bad of ['', 'nope', '[]', '{"type":"paragraph"}', '{"type":"doc","content":{}}']) {
      const r = parseRichTextDoc(bad);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toBe('Isi artikel tidak valid. Muat ulang halaman lalu coba lagi.');
    }
    const big = parseRichTextDoc(JSON.stringify(doc(p(t('a'.repeat(600_000))))));
    expect(big).toEqual({ ok: false, error: 'Isi artikel terlalu panjang (maksimal 500 KB).' });
    let deep: JSONContent = t('x');
    for (let i = 0; i < 200; i++) deep = { type: 'blockquote', content: [deep] };
    expect(parseRichTextDoc(JSON.stringify(doc(deep))).ok).toBe(false);
  });
});
