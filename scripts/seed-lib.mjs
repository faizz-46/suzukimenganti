// Pure conversion: Phase 05 content JSON -> row objects + SQL statements.
// No fs / child_process so it can run in the workers test pool.

export const slugify = (s) =>
  String(s)
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

const STATUS = { verified: 'published', review: 'review', draft: 'draft' };
const TRANSMISSION = { Manual: 'MT', Otomatis: 'AT' };
const COMMERCIAL_SLUGS = new Set(['new-carry']);

// Phase 05 content has no colour swatches; approximate from the name, neutral grey otherwise.
const COLOUR_HEX = [
  ['black', '#111111'], ['hitam', '#111111'], ['white', '#f5f5f5'], ['putih', '#f5f5f5'],
  ['ivory', '#e8dfc8'], ['grey', '#6b6e73'], ['gray', '#6b6e73'], ['blue', '#7f9db5'],
];
const FALLBACK_HEX = '#9ca3af';
const hexFor = (name) => {
  const n = name.toLowerCase();
  const hit = COLOUR_HEX.find(([k]) => n.includes(k));
  return hit ? hit[1] : FALLBACK_HEX;
};

const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// ---- Markdoc (headings, paragraphs, lists, links) -> ProseMirror / HTML ----
function inline(text) {
  const out = [];
  const re = /\[([^\]]+)\]\(([^)\s]+)\)/g;
  let last = 0;
  let m;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push({ type: 'text', text: text.slice(last, m.index) });
    out.push({ type: 'text', text: m[1], marks: [{ type: 'link', attrs: { href: m[2] } }] });
    last = re.lastIndex;
  }
  if (last < text.length) out.push({ type: 'text', text: text.slice(last) });
  return out;
}

export function markdownToDoc(md) {
  const content = [];
  let para = [];
  let list = null;
  const flushPara = () => {
    if (para.length) content.push({ type: 'paragraph', content: inline(para.join(' ')) });
    para = [];
  };
  const flushList = () => {
    if (list) content.push(list);
    list = null;
  };
  for (const raw of String(md).split(/\r?\n/)) {
    const line = raw.trim();
    let m;
    if (!line) { flushPara(); flushList(); continue; }
    if ((m = line.match(/^(#{1,6})\s+(.*)$/))) {
      flushPara(); flushList();
      content.push({ type: 'heading', attrs: { level: m[1].length }, content: inline(m[2]) });
    } else if ((m = line.match(/^([-*]|\d+\.)\s+(.*)$/))) {
      flushPara();
      const type = /\d/.test(m[1]) ? 'orderedList' : 'bulletList';
      if (list && list.type !== type) flushList();
      if (!list) list = { type, content: [] };
      list.content.push({ type: 'listItem', content: [{ type: 'paragraph', content: inline(m[2]) }] });
    } else {
      flushList();
      para.push(line);
    }
  }
  flushPara(); flushList();
  return { type: 'doc', content };
}

const renderInline = (nodes = []) =>
  nodes
    .map((n) => {
      const link = n.marks && n.marks.find((k) => k.type === 'link');
      return link ? `<a href="${esc(link.attrs.href)}">${esc(n.text)}</a>` : esc(n.text);
    })
    .join('');

// Simple escaped renderer; a later task re-renders body_html with the real renderer.
export function docToHtml(doc) {
  const block = (n) => {
    switch (n.type) {
      case 'heading': return `<h${n.attrs.level}>${renderInline(n.content)}</h${n.attrs.level}>`;
      case 'paragraph': return `<p>${renderInline(n.content)}</p>`;
      case 'bulletList': return `<ul>${n.content.map(block).join('')}</ul>`;
      case 'orderedList': return `<ol>${n.content.map(block).join('')}</ol>`;
      case 'listItem': return `<li>${n.content.map((c) => (c.type === 'paragraph' ? renderInline(c.content) : block(c))).join('')}</li>`;
      default: return '';
    }
  };
  return doc.content.map(block).join('\n');
}

// ---- SQL helpers ----
const lit = (v) => {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number') return String(v);
  if (typeof v === 'boolean') return v ? '1' : '0';
  if (typeof v === 'object') v = JSON.stringify(v);
  return `'${String(v).replace(/'/g, "''")}'`;
};
const insert = (table, row) =>
  `INSERT INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.values(row).map(lit).join(', ')})`;

// children first (FK-safe)
export const CLEAR_TABLES = [
  'prices', 'article_links', 'article_models', 'promotion_models', 'model_media', 'model_features',
  'spec_rows', 'colours', 'variants', 'articles', 'promotions', 'models', 'article_categories',
  'categories', 'regions', 'media', 'settings',
];

const INSERT_ORDER = [
  'media', 'categories', 'regions', 'article_categories', 'models', 'model_media', 'variants', 'colours',
  'spec_rows', 'articles', 'article_links', 'article_models', 'promotions', 'promotion_models', 'prices', 'settings',
];

/**
 * input: { vehicles, articles, promotions } as { slug: parsedJson } maps, prices: array of parsed rows,
 *        settings: { homepage, seo, profile, site }, bytes?: { [src]: fileSize }
 * returns { rows, statements, sql, mediaFiles }
 */
export function buildSeed(input) {
  const { vehicles = {}, articles = {}, promotions = {}, prices = [], settings = {}, bytes = {} } = input;
  const rows = {};
  const add = (t, r) => { (rows[t] = rows[t] || []).push(r); return r; };

  // media, deduplicated by source file
  const mediaBySrc = new Map();
  const mediaRow = (img) => {
    if (!img || !img.src) return null;
    if (mediaBySrc.has(img.src)) return mediaBySrc.get(img.src).row.id;
    const id = mediaBySrc.size + 1;
    const width = img.width ?? null;
    const row = {
      id, key: `img/${id}/`, kind: 'image', alt: img.alt ?? '', width, height: img.height ?? null,
      widths: width ? [width] : [], rights: 'reference', bytes: bytes[img.src] ?? 0,
    };
    mediaBySrc.set(img.src, { src: img.src, row });
    return id;
  };

  [
    { id: 1, slug: 'mobil-penumpang', name: 'Mobil Penumpang', description: '', sort: 1 },
    { id: 2, slug: 'kendaraan-niaga', name: 'Kendaraan Niaga', description: '', sort: 2 },
  ].forEach((c) => add('categories', c));
  add('regions', { id: 1, slug: 'jakarta', name: 'Jakarta', sort: 1 });

  const modelId = {};
  const variantId = {};
  let variantSeq = 0;
  let n = 0;
  for (const [slug, v] of Object.entries(vehicles)) {
    const id = ++n;
    modelId[slug] = id;
    add('models', {
      id, slug, category_id: COMMERCIAL_SLUGS.has(slug) ? 2 : 1, name: v.name,
      status: STATUS[v.status] ?? 'draft', sort: v.priority ?? 0, featured: 0,
      tagline: null, summary: v.description ?? null, overview: v.overview ?? null,
      hero_media_id: mediaRow(v.hero),
      source_url: v.source?.url ?? null, source_label: v.source?.label ?? null, source_checked: v.source?.checked ?? null,
    });
    let s = 0;
    for (const [kind, list] of [['exterior', v.exterior], ['interior', v.interior]]) {
      for (const img of list ?? []) {
        add('model_media', { model_id: id, media_id: mediaRow(img), kind, caption: img.alt ?? null, sort: s++ });
      }
    }
    (v.variants ?? []).forEach((vr, i) => {
      const vid = ++variantSeq;
      variantId[`${slug}/${vr.id}`] = vid;
      add('variants', {
        id: vid, model_id: id, code: vr.id, name: vr.name, grade: vr.name.split(/\s+/)[0],
        transmission: TRANSMISSION[vr.transmission] ?? 'MT', tone: 'single', features: vr.features ?? [], sort: i,
      });
    });
    (v.colours ?? []).forEach((c, i) => {
      add('colours', {
        model_id: id, name: c.name, hex1: hexFor(c.name), hex2: null, media_id: null,
        variant_codes: c.variantIds ?? [], sort: i,
      });
    });
    (v.specifications ?? []).forEach((sp, i) => {
      add('spec_rows', { model_id: id, group_name: 'Dimensi', label: sp.label, value: sp.value, per_variant: null, sort: i });
    });
  }

  const artCat = new Map();
  const articleId = {};
  let a = 0;
  for (const [slug, art] of Object.entries(articles)) {
    const catSlug = slugify(art.category ?? 'umum');
    if (!artCat.has(catSlug)) {
      const c = { id: artCat.size + 1, slug: catSlug, name: art.category ?? 'Umum', sort: artCat.size + 1 };
      artCat.set(catSlug, c);
      add('article_categories', c);
    }
    const doc = markdownToDoc(art.richBody ?? '');
    const id = ++a;
    articleId[slug] = id;
    add('articles', {
      id, slug, category_id: artCat.get(catSlug).id, title: art.title, summary: art.description ?? null,
      body_json: doc, body_html: docToHtml(doc), cover_media_id: mediaRow(art.cover), social_media_id: null,
      author: null, published_on: null, revised_on: null, status: STATUS[art.status] ?? 'draft',
      seo_title: art.seoTitle ?? null, meta_description: art.metaDescription ?? null, sources: [], inquiry: null,
    });
  }
  for (const [slug, art] of Object.entries(articles)) {
    for (const rel of art.relatedArticles ?? []) {
      if (articleId[rel]) add('article_links', { article_id: articleId[slug], related_id: articleId[rel] });
    }
    for (const rel of art.relatedVehicles ?? []) {
      if (modelId[rel]) add('article_models', { article_id: articleId[slug], model_id: modelId[rel] });
    }
  }

  let p = 0;
  for (const [slug, pr] of Object.entries(promotions)) {
    const id = ++p;
    add('promotions', {
      id, slug, title: pr.title, description: pr.description ?? null, artwork_media_id: mediaRow(pr.artwork),
      starts: null, expires: null, terms: [], status: STATUS[pr.status] ?? 'draft',
      source_url: null, source_label: null, inquiry: null,
    });
    for (const vid of pr.vehicleIds ?? []) {
      if (modelId[vid]) add('promotion_models', { promotion_id: id, model_id: modelId[vid] });
    }
  }

  // prices: only complete rows; the empty template entry is skipped
  for (const pr of prices) {
    const vid = variantId[`${pr.vehicleId}/${pr.variantId}`];
    if (!(pr.vehicleId && pr.variantId && pr.region && pr.idr && pr.effective && vid)) continue;
    add('prices', {
      model_id: modelId[pr.vehicleId], variant_id: vid, region_id: 1, idr: pr.idr, effective: pr.effective,
      expires: pr.expires ?? null, status: STATUS[pr.status] ?? 'draft',
      source_url: pr.source?.url ?? null, source_label: pr.source?.label ?? null, terms: pr.terms ?? null,
    });
  }

  rows.media = [...mediaBySrc.values()].map((m) => m.row);

  const setting = (key, value) => add('settings', { key, value });
  if (settings.homepage) setting('homepage', settings.homepage);
  if (settings.seo) setting('seo', { ...settings.seo, index: false });
  if (settings.profile) setting('profile', settings.profile);
  if (settings.site) setting('business', settings.site);
  setting('content_version', 1);

  const statements = [
    ...CLEAR_TABLES.map((t) => `DELETE FROM ${t}`),
    ...INSERT_ORDER.flatMap((t) => (rows[t] ?? []).map((r) => insert(t, r))),
  ];
  const mediaFiles = [...mediaBySrc.values()].map((m) => ({ src: m.src, key: `${m.row.key}${m.row.width}.webp` }));
  return { rows, statements, sql: statements.join(';\n') + ';\n', mediaFiles };
}
