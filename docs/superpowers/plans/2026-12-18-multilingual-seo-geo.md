# Multilingual SEO + GEO Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add `/en/` and `/jv/` pages (home, contact, article index, articles) with correct hreflang/locale/schema, a dynamic multilingual sitemap and `llms.txt`, an admin language field, and 18 draft articles (6 topics × id/en/jv).

**Architecture:** `articles` gains `lang` and `translation_of`; public queries filter by language. A pure `src/lib/i18n.ts` holds language types, path helpers, alternates grouping and UI strings. `Layout.astro` takes `lang` + `alternates`. New `src/pages/[lang]/…` routes (only `en`/`jv`) reuse existing components. Articles are imported as INSERT-only SQL.

**Tech Stack:** Astro (SSR on Cloudflare Workers), Drizzle + D1, Zod, Vitest, Playwright.

**Spec:** [docs/superpowers/specs/2026-12-18-multilingual-seo-geo-design.md](../specs/2026-12-18-multilingual-seo-geo-design.md)

## Global Constraints

- Indonesian URLs and behaviour must not change. `[lang]` only accepts `en` and `jv`; anything else → `Astro.rewrite('/404/')`.
- Public HTML pre-rendered, usable without JavaScript. Indexing stays behind `isIndexable`; non-indexable requests emit no canonical, no hreflang, no JSON-LD (same rule as today).
- No prices, discounts, testimonials, phone numbers or specs that are not already verified in D1/seed data. Unresolved values are `[UNVERIFIED — …]` in planning files only, never in public output.
- All 18 articles are `status: draft`, `author` null, no `published_on`. Javanese is ngoko–krama madya and needs native review before publishing.
- Do **not** commit, push, deploy, or write to production D1/R2 unless the owner asks. The working tree already has unrelated uncommitted edits in `src/components/Layout.astro` (favicon link) and `src/styles/website.css`; keep them.
- Admin-facing labels stay Indonesian. Run `npx vitest run` after every task; run `npx astro check` and compare the error count with the baseline of 28 (pre-existing).

## Review Focus

- `/en/artikel/<indonesian-slug>` and `/artikel/<english-slug>` return 404 (language mismatch) — Task 2, Task 5.
- A **draft** translation never appears as an hreflang/sitemap alternate of a published article — Task 1, Task 2.
- `/fr/`, `/en/unknown/`, and `/en` (no slash → 301 to `/en/`) behave — Task 5.
- Admin rejects: `translationOf` on an `id` article, pointing at itself, at a non-`id` article, or a second translation of the same language — Task 3.
- Non-indexable host (`*.workers.dev`): `/en/` is `noindex`, has no canonical/hreflang; `llms.txt` is empty — Task 4, Task 6.

---

### Task 1: i18n core (pure helpers)

**Files:**
- Create: `src/lib/i18n.ts`
- Test: `tests/unit/i18n.test.ts`

**Interfaces:**
- Produces:
  - `export const LANGS = ['id','en','jv'] as const; export type Lang = typeof LANGS[number]; export type AltLang = 'en' | 'jv'`
  - `export const isLang = (v: unknown): v is Lang`, `export const isAltLang = (v: unknown): v is AltLang`
  - `export const OG_LOCALE: Record<Lang,string>` = `{ id:'id_ID', en:'en_US', jv:'jv_ID' }`
  - `export const langPath = (lang: Lang, path: string): string` — `id` returns `path` unchanged; else prefixes `/${lang}` (`langPath('en','/')` → `/en/`, `langPath('jv','/artikel/x/')` → `/jv/artikel/x/`)
  - `export type Alt = { lang: Lang; path: string }`
  - `export function alternatesFor(items: { id: number; slug: string; lang: Lang; translationOf: number | null; status: string; live: boolean }[]): Map<number, Alt[]>` — groups by `translationOf ?? id`; each member maps to the **live** members of its group (including itself, path `langPath(lang, '/artikel/<slug>/')`), ordered id, en, jv. A non-live item gets an empty array.
  - `export interface Ui` and `export const UI: Record<Lang, Ui>` with exactly these string keys: `skip, menu, mainNav, footerNav, breadcrumbs, home, cars, articles, contact, privacy, chat, switchLabel, langName, tocTitle, sources, relatedModels, relatedArticles, updated, readMore, draftNote, dialogTitle, dialogHint, dialogCopy, dialogOpen, dialogClose, ctaTitle, ctaText, noArticles`
  - `export const HOME: Record<AltLang, { title; description; headline; intro; stepsTitle; steps: {title;text;href;cta}[]; faqTitle; faqs: [string,string][]; articlesTitle; carsTitle; carsNote }>` and `export const CONTACT: Record<AltLang, { title; description; heading; intro; visitTitle; hoursTitle; mapCta; areasTitle; askTitle; askText; testDrive; price }>` (copy for Tasks 4–5; steps/FAQ content mirrors `src/pages/index.astro`).
  - `export const ARTICLES_PAGE: Record<AltLang, { title; description; eyebrow; heading; intro }>`

- [ ] **Step 1: Write failing tests** in `tests/unit/i18n.test.ts`: `langPath` cases above; `isAltLang('id')===false`; `OG_LOCALE.jv==='jv_ID'`; `alternatesFor` — group {1:id,2:en(translationOf 1),3:jv(translationOf 1, live:false)} → entry for 1 is `[id, en]` only, entry for 3 is `[]`; ordering id,en,jv; a lone id article returns just itself; `UI` has identical key sets for the three languages (`Object.keys` equal) and no empty strings in any language.
- [ ] **Step 2:** Run `npx vitest run tests/unit/i18n.test.ts` → FAIL (module missing).
- [ ] **Step 3:** Implement `src/lib/i18n.ts` to the interfaces above. `UI.id` mirrors the strings currently hardcoded in `Layout.astro`; English and Javanese written naturally (Javanese ngoko–krama madya). `HOME`/`CONTACT`/`ARTICLES_PAGE` copy must contain no prices, promos, claims or phone numbers.
- [ ] **Step 4:** Run the test → PASS.

---

### Task 2: Schema, migration, language-aware public repo

**Files:**
- Modify: `src/db/schema.ts` (articles table, ~line 183), `src/lib/repo/public.ts` (`ArticleSummary`, `articleSummaries`, `listArticles`, `getArticle`)
- Create: `migrations/0003_*.sql` (+ `migrations/meta` snapshot via drizzle-kit)
- Test: `tests/unit/public-repo.test.ts`, `tests/unit/schema.test.ts`

**Interfaces:**
- Consumes: `Lang` from Task 1.
- Produces:
  - `articles.lang` (`text NOT NULL DEFAULT 'id'`) and `articles.translationOf` (`integer`, nullable, `REFERENCES articles(id) ON DELETE SET NULL`).
  - `ArticleSummary` gains `lang: Lang; translationOf: number | null`.
  - `listArticles({ today, preview, categorySlug?, lang? }: …)` where `lang?: Lang | 'all'` defaults to `'id'`.
  - `getArticle(slug, { today, preview, lang? })` — `lang` defaults to `'id'`; returns `null` when the article's language differs.

- [ ] **Step 1: Write failing tests** in `public-repo.test.ts` (follow the file's fixture style): seed one `id` article, one `en` translation (published) and one `jv` translation (draft). Assert: default `listArticles` returns only `id`; `lang:'en'` returns only the English one; `lang:'all'` returns all published ones (and drafts only with `preview:true`); `getArticle(enSlug, {lang:'id'})` → `null`; `getArticle(idSlug, {lang:'en'})` → `null`; `getArticle(enSlug, {lang:'en'})` returns it with `lang:'en'`, `translationOf` = the id article's id. Add to `schema.test.ts` that the migrated DB has both columns.
- [ ] **Step 2:** Run `npx vitest run tests/unit/public-repo.test.ts tests/unit/schema.test.ts` → FAIL.
- [ ] **Step 3:** Edit `schema.ts`, run `npm run db:generate`, open the generated SQL and confirm it is two `ALTER TABLE articles ADD …` statements (no table rebuild); if drizzle rebuilds the table, hand-write the two `ALTER`s like `0002` and fix the snapshot. Thread `lang` through `articleSummaries` (extra `where` clause) and `getArticle`.
- [ ] **Step 4:** Grep callers (`listArticles`, `getArticle`: `src/pages/index.astro`, `sitemap.xml.ts`, `artikel/*`) — default `'id'` keeps them correct; confirm none needs editing now.
- [ ] **Step 5:** Run `npx vitest run` → all PASS. Apply `npm run db:migrate:local` and confirm it succeeds.

---

### Task 3: Admin language fields

**Files:**
- Modify: `src/lib/repo/admin/articles.ts` (`articleSchema`, `ArticleInput`, `saveArticle`, `listArticleOptions`, `ArticleListItem`/`listArticlesAdmin`), `src/pages/admin/artikel/[id].astro`, `src/pages/admin/artikel/index.astro`
- Test: `tests/unit/admin-articles.test.ts`

**Interfaces:**
- Consumes: `LANGS`, `Lang` (Task 1); `articles.lang`/`translationOf` (Task 2).
- Produces: `ArticleInput` gains `lang?: Lang; translationOf?: number | null`; `listArticleOptions()` rows gain `lang: Lang`; `ArticleListItem` gains `lang`.

- [ ] **Step 1: Write failing tests** (existing file style): saving with `lang:'en', translationOf:<id article>` succeeds and persists; each rejection throws `ValidationError` keyed `translationOf`/`lang` with an Indonesian message: `id` + `translationOf` set; `translationOf` = own id; target not `lang:'id'`; target missing; a second `en` translation of the same original (the first is excluded when re-saving itself); invalid `lang` value.
- [ ] **Step 2:** Run `npx vitest run tests/unit/admin-articles.test.ts` → FAIL.
- [ ] **Step 3:** Add `lang: z.enum(LANGS).default('id')` and `translationOf: optId` to `articleSchema`; validate the rules above in `saveArticle` next to the existing `errors` block and persist both fields. Messages in Indonesian (define as exported constants like `SLUG_TAKEN`).
- [ ] **Step 4:** Form: add a `Bahasa` `<select name="lang">` and a `Terjemahan dari` `<select name="translationOf">` (options: `lang==='id'` articles, plus "Bukan terjemahan") in the "Konten" card after the slug field, with a hint explaining slug must be unique across languages. List page: add a "Bahasa" column.
- [ ] **Step 5:** `npx vitest run` → PASS.

---

### Task 4: Seo plumbing — sitemap alternates, hreflang, llms.txt, schema

**Files:**
- Modify: `src/lib/seo.ts`, `src/pages/sitemap.xml.ts`
- Create: `src/pages/llms.txt.ts`
- Test: `tests/unit/seo.test.ts`

**Interfaces:**
- Consumes: `Alt`, `Lang`, `OG_LOCALE`, `alternatesFor` (Task 1).
- Produces:
  - `sitemapXml(entries: (string | { path: string; lastmod?: string | null; alternates?: Alt[] })[], seo)` — when any entry has `alternates`, root gets `xmlns:xhtml="http://www.w3.org/1999/xhtml"`; each such entry emits `<xhtml:link rel="alternate" hreflang="id|en|jv" href="…"/>` for every alternate, plus `hreflang="x-default"` pointing at the `id` alternate when present. Alternates with no canonical domain are dropped.
  - `hreflangLinks(alternates: Alt[], seo: SeoIndexing): { hreflang: string; href: string }[]` — same rule as above (`x-default` → id), `[]` when fewer than 2 alternates or no domain.
  - `llmsTxt(url: URL, seo: SeoIndexing, input: { name: string; pages: { title: string; path: string; lang: Lang }[] }): string` — `''` when `!isIndexable(url, seo)`; otherwise markdown: `# <name>`, a one-line description, then `## Bahasa Indonesia`, `## English`, `## Basa Jawa` lists of `- [title](absolute url)`.
  - `jsonLdForArticle(article, site)` gains optional `lang?: Lang` → adds `inLanguage`; `jsonLdWebSite(site: { seo: SeoIndexing; name: string }): JsonLd | null` (`@type: WebSite`, `url`, `name`; `null` without domain).

- [ ] **Step 1: Write failing tests** in `seo.test.ts`: sitemap with alternates contains the xhtml namespace, three `xhtml:link` + x-default, hrefs on the canonical domain; no alternates → output unchanged from today (existing tests still pass); `hreflangLinks` single alternate → `[]`; `llmsTxt` non-indexable (`*.workers.dev`) → `''`; indexable → contains `## English` and an absolute `/en/artikel/…` link; `jsonLdForArticle(..., lang:'jv')` has `inLanguage:'jv'`; `jsonLdWebSite` null without domain.
- [ ] **Step 2:** Run `npx vitest run tests/unit/seo.test.ts` → FAIL.
- [ ] **Step 3:** Implement the above in `seo.ts`.
- [ ] **Step 4:** `sitemap.xml.ts`: fetch `listArticles({ today, preview:false, lang:'all' })` and group with `alternatesFor` (`live:true` for every row since the query is public-only; `status` pass-through). Category pages keep using only `id` articles. Add static language entries with alternates: `/` ↔ `/en/` ↔ `/jv/`, `/kontak/` ↔ `/en/kontak/` ↔ `/jv/kontak/`, `/artikel/` ↔ `/en/artikel/` ↔ `/jv/artikel/`; remove those three from the plain `STATIC` list.
- [ ] **Step 5:** `src/pages/llms.txt.ts` — mirror `robots.txt.ts`: `getSiteSettings`, `isIndexable`, the static pages plus published articles in all languages; `Content-Type: text/plain; charset=utf-8`.
- [ ] **Step 6:** `npx vitest run` → PASS.

---

### Task 5: Layout i18n

**Files:**
- Modify: `src/components/Layout.astro`, `src/components/ArticleCard.astro` (accept optional `lang` to prefix its link via `langPath`)
- Test: covered by `tests/e2e/public.spec.ts` in Task 6 (Astro component, no unit test)

**Interfaces:**
- Consumes: `Lang`, `Alt`, `OG_LOCALE`, `UI`, `langPath` (Task 1); `hreflangLinks` (Task 4).
- Produces: `Layout` props `lang?: Lang` (default `'id'`), `alternates?: Alt[]` (default `[]`).

- [ ] **Step 1:** Edit `Layout.astro`: `<html lang={lang}>`; `og:locale` from `OG_LOCALE`; `og:locale:alternate` for each alternate language; `hreflangLinks(alternates, seo)` rendered as `<link rel="alternate" hreflang href>` only when `launch && !excluded`; add `twitter:card` (`summary_large_image` when `ogImage` else `summary`), `twitter:title`, `twitter:description`, `twitter:image`. Canonical/`og:url` already derive from `path`, which callers pass as the localized path.
- [ ] **Step 2:** Localize chrome from `UI[lang]`: skip link, menu button, nav aria-labels, breadcrumb root label and nav, footer links, the CTA label (`lang==='id' ? business.contactLabel : UI[lang].chat`), and the inquiry dialog strings. For `en`/`jv` the nav is: Home → `/${lang}/`, Cars → `/mobil/` (link gets `hreflang="id"` `lang="id"`), Articles → `/${lang}/artikel/`, Contact → `/${lang}/kontak/`; footer privacy → `/privasi/`. Header logo link → `langPath(lang,'/')`. Prefilled WhatsApp text stays Indonesian (sales rep conversation) — add a code comment.
- [ ] **Step 3:** Language switcher: a `<nav aria-label={UI[lang].switchLabel}>` in the header listing each alternate (`<a href lang hreflang>` with `UI[alt.lang].langName`, current marked `aria-current="true"`); render nothing when `alternates.length < 2`. Style minimally in `src/styles/refinement.css` (reuse nav link look; visible focus).
- [ ] **Step 4:** Verify Indonesian pages are unchanged: `npx playwright test tests/e2e/public.spec.ts` → PASS (no new alternates passed yet except where Task 6 adds them).
- [ ] **Step 5:** Run `npx astro check` and confirm the error count is still 28.

---

### Task 6: `[lang]` routes

**Files:**
- Create: `src/pages/[lang]/index.astro`, `src/pages/[lang]/kontak.astro`, `src/pages/[lang]/artikel/index.astro`, `src/pages/[lang]/artikel/[slug].astro`
- Modify: `src/pages/index.astro`, `src/pages/kontak.astro`, `src/pages/artikel/index.astro`, `src/pages/artikel/[slug].astro` (pass `alternates`/`lang`)
- Test: `tests/e2e/public.spec.ts`

**Interfaces:**
- Consumes: Tasks 1–5.
- Produces: URLs `/en/`, `/jv/`, `/{lang}/kontak/`, `/{lang}/artikel/`, `/{lang}/artikel/<slug>/`.

- [ ] **Step 1: Write failing e2e tests** (existing spec style, seeded DB): `/en/` has `html[lang=en]`, an `hreflang` link set (when indexable fixtures apply — otherwise assert switcher links exist and `noindex` on the non-indexable host); `/jv/` has `html[lang=jv]`; `/fr/` and `/en/nope/` → 404; `/en` → 301 `/en/`; an English article page shows `html[lang=en]`, and requesting it under `/jv/artikel/<en-slug>/` or `/artikel/<en-slug>/` → 404; `/en/` contains no `[UNVERIFIED` / `[PLACEHOLDER` text.
- [ ] **Step 2:** Run `npx playwright test tests/e2e/public.spec.ts -g "multilingual"` → FAIL.
- [ ] **Step 3:** Each `[lang]` page starts with `const lang = Astro.params.lang; if (!isAltLang(lang)) return Astro.rewrite('/404/');`. Home: copy the structure of `src/pages/index.astro` but text from `HOME[lang]`; vehicles grid wrapped in `<div lang="id">` using the existing `VehicleCard`; articles use `listArticles({ lang })`; `schema` = `jsonLdDealer` + `jsonLdWebSite`; `alternates` = `/`, `/en/`, `/jv/`. Contact: same data as `kontak.astro` with `CONTACT[lang]` text; address/hours/map from D1. Article index: `listArticles({ lang, … })`, no category tabs. Article page: copy `artikel/[slug].astro` with `getArticle(slug, { lang })`, localized headings from `UI[lang]`, no category link (category names are Indonesian), `jsonLdForArticle(…, { lang })`, `alternates` from `alternatesFor` over `listArticles({ lang:'all', today, preview })` (`live` = status `'published'`), `path = langPath(lang, articlePath(slug))`.
- [ ] **Step 4:** Indonesian pages pass `alternates`: home/kontak/artikel index the three static alternates; Indonesian article page passes `alternatesFor` result for itself (it will only list itself until translations are published, so the switcher stays hidden).
- [ ] **Step 5:** Run the e2e file and `npx vitest run` → PASS. Open `/en/` and `/jv/` in the dev preview at 390 px and 1280 px, check no horizontal overflow and the switcher is reachable by keyboard. Run the existing axe spec: `npx playwright test tests/e2e/a11y.spec.ts` (add `/en/` and `/jv/` to its route list) → PASS.

---

### Task 7: Article import script

**Files:**
- Create: `scripts/import-articles.mjs`, `scripts/seed-data/articles-i18n/` (content in Tasks 8–9)
- Test: `tests/unit/import-articles.test.ts`

**Interfaces:**
- Consumes: `markdownToDoc`, `docToHtml`, `slugify` from `scripts/seed-lib.mjs`.
- Produces: `export function articleSql(files: ArticleFile[]): string` and a CLI `node scripts/import-articles.mjs [--out <file.sql>]` that reads `scripts/seed-data/articles-i18n/*.json` and writes INSERT-only SQL. `ArticleFile` = `{ slug: string; lang: 'id'|'en'|'jv'; translationOf?: string /* slug of id original */; title; category; description; seoTitle; metaDescription; richBody; relatedVehicles?: string[]; relatedArticles?: string[] }`.

- [ ] **Step 1: Write failing tests**: output has one `INSERT OR IGNORE INTO articles` per file with `status 'draft'`, `lang`, `author NULL`, `published_on NULL`; `translation_of` is `(SELECT id FROM articles WHERE slug = '<original>')`; category resolved by `(SELECT id FROM article_categories WHERE slug = …)` inserted `OR IGNORE` first; model/article links via slug sub-selects and `INSERT OR IGNORE`; output contains no `DELETE`/`DROP`/`UPDATE`; single quotes in text are escaped; rerunning the SQL twice is a no-op (assert by applying to the in-memory test DB like `apply-migrations.ts` does).
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement. Validate each file at load: required fields present, `metaDescription` ≤ 160 chars, `seoTitle` ≤ 60, `translationOf` set iff `lang !== 'id'`; throw with the file name otherwise.
- [ ] **Step 4:** `npx vitest run tests/unit/import-articles.test.ts` → PASS.

---

### Task 8: Content — Indonesian originals for topics 4–6, plus English for all six

**Files:**
- Create: `scripts/seed-data/articles-i18n/<slug>.json` (9 files: 3 `id` + 6 `en`; the other 3 Indonesian originals already exist)

**Interfaces:** Consumes the `ArticleFile` shape (Task 7). Topics 1–3 originals already exist in `scripts/seed-data/articles/` (`cek-harga-otr`, `membandingkan-kredit`, `persiapan-test-drive`) and are referenced via `translationOf`.

Topic table (slugs are globally unique; one translation per language):

| # | Indonesian (original) | Target keyword (id) | English slug / keyword | Javanese slug / keyword |
|---|---|---|---|---|
| 1 | `cek-harga-otr` (exists) | harga OTR Suzuki Gresik | `suzuki-otr-price-checklist` / Suzuki OTR price checklist Gresik | `cek-regane-otr-suzuki` / regane mobil Suzuki OTR Gresik |
| 2 | `membandingkan-kredit` (exists) | simulasi kredit mobil Suzuki | `compare-suzuki-car-loans` / Suzuki car loan comparison | `mbandhingake-kredit-mobil-suzuki` / kredit mobil Suzuki |
| 3 | `persiapan-test-drive` (exists) | test drive Suzuki Menganti | `suzuki-test-drive-checklist` / Suzuki test drive Menganti | `persiapan-test-drive-suzuki` / test drive Suzuki Menganti |
| 4 | `dealer-suzuki-menganti-gresik` (new) | dealer Suzuki Menganti Gresik | `suzuki-dealer-menganti-gresik` / Suzuki dealer Menganti Gresik | `dealer-suzuki-ing-menganti-gresik` / dealer Suzuki Menganti Gresik |
| 5 | `ertiga-atau-apv-mpv-keluarga` (new) | Ertiga atau APV | `suzuki-ertiga-vs-apv-family-mpv` / Ertiga vs APV | `ertiga-utawa-apv-mpv-kulawarga` / Ertiga utawa APV |
| 6 | `new-carry-untuk-usaha` (new) | New Carry untuk usaha | `suzuki-new-carry-for-business` / Suzuki New Carry for business | `new-carry-kanggo-usaha` / New Carry kanggo usaha |

Writing rules for every article (GEO pattern): H2 headings phrased as the questions people ask; first sentence under each H2 is a direct answer in ≤ 2 sentences; short lists; a closing "what to ask the sales team" list; ≥ 3 internal markdown links (to `/kontak/` or `/en/kontak/`, `/jv/kontak/`, `/mobil/…`, and sibling articles in the same language); written naturally in the target language (not literal); 450–700 words; `metaDescription` ≤ 160 chars containing the keyword; `seoTitle` ≤ 60 chars; **no prices, discounts, financing rates, or specs** except values already present in `scripts/seed-data/vehicles/*.json` (copy exactly or omit); article 4 states the showroom address only as in D1 settings and points to the contact page for hours (hours are editable, so do not hard-code them); `relatedVehicles` only slugs that exist in `scripts/seed-data/vehicles/`.

- [ ] **Step 1:** Write the 3 Indonesian originals (topics 4–6).
- [ ] **Step 2:** Write the 6 English articles (topics 1–6), reading the Indonesian originals first so the facts match.
- [ ] **Step 3:** Run `node scripts/import-articles.mjs --out $TMPDIR/articles.sql` → exits 0 (validation passes: lengths, `translationOf` rules).
- [ ] **Step 4:** Word-check: `grep -rniE "rp ?[0-9]|[0-9]+ ?(juta|million)|diskon|discount|cicilan [0-9]" scripts/seed-data/articles-i18n` → no matches.

---

### Task 9: Content — Javanese (6 articles)

**Files:** Create 6 `jv` files under `scripts/seed-data/articles-i18n/` per the table in Task 8.

- [ ] **Step 1:** Write the six Javanese articles from the Indonesian originals, following the Task 8 writing rules. Use ngoko–krama madya; keep brand/model names and "OTR", "test drive" as-is; no machine-literal calques.
- [ ] **Step 2:** Re-run Task 8 steps 3–4 over all 15 files → exit 0, no matches.
- [ ] **Step 3:** Load into a **local** DB only: reset local D1 state per `README.md`/`docs/SETUP_CLOUDFLARE.md`, `npm run db:migrate:local`, seed, apply the generated SQL with `wrangler d1 execute suzuki-db --local --file …`, run it a second time (idempotent), open `/admin/artikel/` and confirm 15 new drafts show the right language and linked originals, and `/en/artikel/?preview` (owner preview mode) lists the English drafts.

---

### Task 10: Docs, final verification

**Files:**
- Modify: `AGENTS.md` (scope + language rule), `docs/DEVELOPMENT_ROADMAP.md`, `docs/ADMIN_GUIDE.md` (language fields; native-review requirement for Javanese), `docs/REMAINING_WORK.md`

- [ ] **Step 1:** Update AGENTS.md "Scope" and language bullet: Indonesian primary; English/Javanese under `/en/`, `/jv/`; model, price and promo pages remain Indonesian only. Add the roadmap entry and the remaining-work items below.
- [ ] **Step 2:** Remaining work to record: native review of the Javanese articles and `en` copy; set a verified author name and `published_on` before publishing any article; structured opening hours and geo for `AutoDealer` JSON-LD need new verified settings fields (hours are free text today); `FAQPage` deliberately not added; production steps (below) await owner approval.
- [ ] **Step 3:** Run `npx vitest run`, `npx playwright test`, `npx astro check` (still 28 errors), `npm run build`. All must pass/equal baseline.
- [ ] **Step 4:** Report to the owner, who decides: apply `migrations/0003` to production (`npm run db:migrate:remote`), back up production D1 to `.secrets/` first (as done before), apply the generated article SQL to production, deploy via the normal push. Nothing here is done without that approval.
