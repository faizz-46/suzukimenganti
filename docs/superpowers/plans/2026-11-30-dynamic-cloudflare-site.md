# Dynamic Cloudflare Site with Admin Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the static Suzuki | Buana Indomobil Trada site into a server-rendered Astro site on Cloudflare Workers. Content lives in D1 and media in R2. An Indonesian admin at `/admin` lets three admins log in and manage categories, models (types, colours, specs, features), OTR prices, articles, promotions and settings.

**Architecture:**
- One Worker built with Astro (`output: 'server'`, `@astrojs/cloudflare`) serves the public site, `/admin` and `/api/admin/*`.
- Drizzle ORM over D1. Media is in a private R2 bucket served through `/media/*`.
- Public GET responses are cached at the edge, keyed by a global content version that every admin save bumps.
- Admin forms are plain HTML POST + redirect. JavaScript only powers tabs, the rich-text editor and client-side image resizing.

**Tech Stack:** Astro 7.4.x, @astrojs/cloudflare 14.4.x, wrangler 4.x, drizzle-orm 0.45.x + drizzle-kit 0.31.x, Tailwind 4.3, @tiptap/core + @tiptap/starter-kit 3.x (admin only), vitest 4.1.x + @cloudflare/vitest-pool-workers 0.23.x, @playwright/test 1.65.x, Node ≥ 24.

**Spec:** `docs/superpowers/specs/2026-11-30-dynamic-cloudflare-site-design.md`. Read it. It is the authority for every decision below.

## Global Constraints

- Public copy, admin labels, validation messages and metadata are in **Indonesian**. Code identifiers and commits are in English.
- Money: integer rupiah, displayed with `idr()` from `src/lib/domain.ts` → `Rp 285.000.000`. Dates: `YYYY-MM-DD` strings meaning a calendar day in **WIB (Asia/Jakarta)**. "Today" is always `jakartaDay()`. Start and end dates are **inclusive**.
- Content status values: `draft | review | published` (labels: `Draf`, `Tinjauan`, `Terbit`). Price status values: `draft | verified` (labels: `Draf`, `Terverifikasi`). The public site shows only `published` content and `verified` prices of `published` models.
- Image `rights`: `reference | approved`. The public site renders only `approved` images. Reference images render only in admin preview.
- Source/reference fields are **optional** everywhere.
- The public site must be server-rendered HTML, usable without JavaScript. Use semantic landmarks, visible focus and WCAG 2.2 AA.
- `/admin*`, `/api/admin*`, preview responses and every request whose host is not the canonical domain send `X-Robots-Tag: noindex, nofollow, noarchive`. Indexing is allowed only when the SEO setting `index === true` **and** the request host equals the host of the SEO setting `domain`.
- No secrets or plain passwords in Git. Admin seed input and password output live in `.secrets/` (git-ignored).
- Bindings: D1 binding `DB` (database name `suzuki-db`), R2 binding `MEDIA` (bucket `suzuki-media`), Worker name `suzuki-buana`. In code, access bindings with `import { env } from 'cloudflare:workers'` (check the @astrojs/cloudflare 14 README; do not use `Astro.locals.runtime`).
- Free-plan budget: keep public-page D1 reads to a handful of queries per uncached request. Never process images on the server. Admin JS stays out of public bundles.
- Passwords: PBKDF2-SHA256, **100000** iterations, 16-byte random salt, 32-byte key, stored as base64. Generated passwords are **24** characters from `ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789-_`.
- Sessions: 32-byte random token in cookie `sb_session` (`HttpOnly; Secure; SameSite=Lax; Path=/`). D1 stores only the token's SHA-256 hash. Expiry is 7 days, sliding.
- Login lockout: **5** failures per email within 15 minutes → locked **15 minutes**. Also **20** failures per IP per 15 minutes.
- Media serving: approved → `Cache-Control: public, max-age=31536000, immutable`. Reference → served only to a logged-in admin, with `Cache-Control: private, no-store`.
- Image widths produced by the admin: **480, 960, 1600** (skip widths larger than the source), WebP quality **0.82**. Max input image size **25 MB**. Max PDF size **20 MB**.

## Review Focus

1. **Two admins editing the same record:** the second save must not silently overwrite. Every edit form carries the row's `updated_at`. A mismatch rejects the save with `Data ini sudah diubah oleh admin lain. Muat ulang halaman untuk melihat versi terbaru.` (Task 7, tested in Task 8.)
2. **Changing the slug of a published model or article:** old URLs must keep working. A slug change on a published record inserts a row in `redirects`, and the public `[slug]` routes 301 to the new path. (Task 8, Task 11.)
3. **Uploading a phone photo the browser can't decode (HEIC) or that is over 25 MB:** the admin shows `Format foto tidak didukung. Gunakan JPG, PNG, atau WebP.` / `Ukuran foto melebihi 25 MB.` and uploads nothing. (Task 9.)
4. **Deleting a type that prices or colours still use:** the delete is blocked with `Tipe ini masih dipakai oleh {n} harga OTR. Hapus atau pindahkan harganya terlebih dahulu.` (Task 8.)
5. **WIB day boundary:** at 2026-11-29T17:00:00Z a price with `expires = '2026-11-29'` must disappear and an article with publish date `2026-11-30` must appear. (Task 4.)

---

## File Structure

```
astro.config.mjs              rewritten: server output, cloudflare adapter, tailwind
wrangler.jsonc                Worker, D1, R2 bindings, compatibility date
drizzle.config.ts             drizzle-kit → migrations/
vitest.config.ts              workers pool, D1 migrations applied in tests
migrations/                   generated SQL (committed)
src/db/schema.ts              all tables
src/lib/db.ts                 getDb()
src/lib/domain.ts             kept from Phase 05 (WIB, offerState, installment, idr, inquiry, search)
src/lib/pricing.ts            selectActivePrices(), startingPrice()
src/lib/publish.ts            isPublic(), isArticleLive(), imageVisible()
src/lib/repo/public.ts        read queries for public pages
src/lib/repo/admin/*.ts       write/read queries per admin section
src/lib/richtext.ts           Tiptap JSON → safe HTML, TOC
src/lib/seo.ts                isIndexable(), jsonLd builders
src/lib/cache.ts              content version, cached public GET
src/lib/auth/password.ts      hash/verify/generate
src/lib/auth/session.ts       create/read/destroy
src/lib/auth/limits.ts        login throttling
src/lib/forms.ts              parseForm(), conflict check, Indonesian errors
src/middleware.ts             noindex headers, auth guard, origin check, cache wrapper
src/pages/...                 public pages (existing, moved to repo data)
src/pages/admin/...           admin pages
src/pages/api/admin/...       upload + JSON endpoints used by admin JS
src/pages/media/[...key].ts   R2 media serving
src/admin/*.ts                admin browser scripts (resize, editor, tabs)
src/components/admin/*.astro  admin UI parts
scripts/seed.mjs              Phase 05 JSON → SQL + R2 upload (local/remote)
scripts/create-admins.mjs     .secrets/admins.json → hashed users, prints passwords
tests/unit/*.test.ts          vitest (workers pool)
tests/domain.test.mjs         kept (node --test)
tests/e2e/*.spec.ts           Playwright against `npm run preview`
design/mockups/<dir>/         visual direction mockups (static HTML)
docs/SETUP_CLOUDFLARE.md      owner setup guide
docs/DEVELOPMENT_ROADMAP.md   architecture change recorded
```

---

### Task 1: Restore the Phase 05 source as the repo baseline

**Files:**
- Restore from `~/Downloads/SUZUKI_BUANA_PHASE_05_PROJECT.zip` (MD5 `4beabcc7d3dd22e3e9d15cbd860cb944`): `src/`, `public/`, `scripts/`, `tests/`, `docs/` (keep the existing `docs/superpowers/`), `font-licenses/`
- Delete (tracked build output at repo root): `404.html`, `_astro/`, `_headers`, `artikel/`, `harga/`, `index.html`, `kontak/`, `media/`, `mobil/`, `privasi/`, `promo/`, `robots.txt`, `simulasi-kredit/`, `sitemap.xml`, `tentang/`
- Modify: `package.json` (`engines.node` → `">=24"`)
- Commit the currently untracked config files as part of this baseline.

**Interfaces:**
- Produces: a buildable Phase 05 baseline. `npm test` (node domain tests) passes.

- [ ] **Step 1:** Extract the zip into a temp dir and confirm the zip's root files (`package.json`, `astro.config.mjs`, `keystatic.config.ts`, `AGENTS.md`, `README.md`) are byte-identical to the repo's (`git diff --no-index`). Stop and report if they differ.
- [ ] **Step 2:** Copy the listed folders into the repo. Do not copy `dist/`. `git rm -r` the root build output.
- [ ] **Step 3:** Run `npm ci && npm test`. Expected: 5 domain tests pass. (If `npm ci` refuses because of `engines`, apply the `engines` change first.)
- [ ] **Step 4:** Run `npm run build`. Expected: succeeds and writes `dist/` (git-ignored).
- [ ] **Step 5:** Commit: `chore: restore Phase 05 source and remove committed build output`.

---

### Task 2: Cloudflare runtime and test harness

**Files:**
- Rewrite: `astro.config.mjs` (server output, `@astrojs/cloudflare` adapter, tailwind vite plugin, `trailingSlash: 'always'`; drop all Keystatic/launch-build logic)
- Create: `wrangler.jsonc`, `vitest.config.ts`, `src/env.d.ts` (binding types), `tests/unit/smoke.test.ts`
- Modify: `package.json` scripts and dependencies, `.gitignore` (add `.wrangler/`, `.secrets/`, `test-results/`, `playwright-report/`)
- Delete: `keystatic.config.ts`, `scripts/start-cms.mjs`, `scripts/local-env.mjs`, `SETUP_CMS.bat`, `START_CMS.bat`, `BUILD_WEBSITE.bat`, Keystatic/Markdoc/React/node-adapter deps, Phase 05 tests tied to Keystatic or static output (`tests/cms.cjs`, `tests/release-fixture.cjs`, `tests/website.cjs`, `tests/performance.cjs`)

**Interfaces:**
- Produces:
  - package scripts: `dev`, `build`, `preview` (`astro build && wrangler dev`), `test` (`vitest run && node --test tests/domain.test.mjs`), `test:e2e`, `db:generate`, `db:migrate:local`, `db:migrate:remote`, `seed:local`, `seed:remote`, `admins:create`, `deploy` (`npm run db:migrate:remote && astro build && wrangler deploy`).
  - `wrangler.jsonc` with `name: "suzuki-buana"`, D1 `{ binding: "DB", database_name: "suzuki-db", database_id: "REPLACE_WITH_D1_ID", migrations_dir: "migrations" }`, R2 `{ binding: "MEDIA", bucket_name: "suzuki-media" }`.
  - Vitest workers pool configured to read `wrangler.jsonc` and apply `migrations/` before each test file (use `readD1Migrations` + `applyD1Migrations` per the pool's docs).

- [ ] **Step 1:** Write `tests/unit/smoke.test.ts`: `it('has D1 and R2 bindings')` asserts `env.DB` and `env.MEDIA` are defined, `await env.DB.prepare('select 1 as x').first()` equals `{ x: 1 }`, and an R2 put/get round-trip returns the same text.
- [ ] **Step 2:** Run `npx vitest run tests/unit/smoke.test.ts`. Expected: FAIL (no config).
- [ ] **Step 3:** Add the config, dependencies and scripts listed above. Public pages that still import `astro:content` stay as they are for now. Keep the content collections config until Task 6 removes it, so `astro build` still works.
- [ ] **Step 4:** Run `npm test` and `npm run build`. Expected: smoke + domain tests pass, and the build emits a Worker (`dist/_worker.js` or the adapter's equivalent).
- [ ] **Step 5:** Run `npm run preview`, `curl -s http://localhost:8787/ | grep -c "<h1"`. Expected: `1`.
- [ ] **Step 6:** Commit: `feat: run on Cloudflare Workers with D1/R2 bindings and workers test pool`.

---

### Task 3: Database schema and migrations

**Files:**
- Create: `src/db/schema.ts`, `drizzle.config.ts`, `src/lib/db.ts`, `migrations/0000_*.sql` (generated), `tests/unit/schema.test.ts`

**Interfaces:**
- Produces `getDb()` returning `DrizzleD1Database<typeof schema>`, and these tables (snake_case columns; integer `id` primary keys; `created_at`/`updated_at` ISO text defaulting to now unless noted):
  - `admins(email unique, name, password_hash, password_salt, password_iterations, must_change_password int default 1)`
  - `sessions(token_hash text pk, admin_id fk cascade, expires_at)`
  - `login_attempts(key text pk, count, window_start)`; key is `email:<lowercased email>` or `ip:<ip>`
  - `media(key unique, kind 'image'|'pdf', alt, width, height, widths text json number[], rights 'reference'|'approved' default 'reference', caption, credit, bytes)`
  - `categories(slug unique, name, description, sort)`
  - `models(slug unique, category_id fk restrict, name, status, sort, featured, tagline, summary, overview, hero_media_id, hero_mobile_media_id, brochure_media_id, brochure_authorized, video_url, seo_title, meta_description, inquiry, availability, source_url, source_label, source_checked)`
  - `model_media(model_id fk cascade, media_id fk, kind 'exterior'|'interior', caption, sort)`
  - `variants(model_id fk cascade, code, name, grade, transmission 'MT'|'AT'|'CVT', tone 'single'|'two', features text json {label,value}[], sort)`, unique `(model_id, code)`
  - `colours(model_id fk cascade, name, hex1, hex2 null, media_id null, variant_codes text json string[], sort)`
  - `spec_rows(model_id fk cascade, group_name, label, value, per_variant text json Record<code,string> null, sort)`
  - `model_features(model_id fk cascade, kind 'safety'|'engine'|'accessory', title, description, media_id null, variant_codes text json string[] null, sort)`
  - `regions(slug unique, name, sort)`
  - `prices(model_id fk, variant_id fk restrict, region_id fk restrict, idr int, effective, expires null, status, source_url, source_label, terms)`
  - `article_categories(slug unique, name, sort)`
  - `articles(slug unique, category_id fk, title, summary, body_json text, body_html text, cover_media_id, social_media_id, author, published_on, revised_on, status, seo_title, meta_description, sources text json {url,label}[], inquiry)`
  - `article_models(article_id, model_id)` pk both
  - `article_links(article_id, related_id)` pk both
  - `promotions(slug unique, title, description, artwork_media_id, starts, expires, terms text json string[], status, source_url, source_label, inquiry)`
  - `promotion_models(promotion_id, model_id)` pk both
  - `settings(key text pk, value text json, updated_at)`; keys `business`, `homepage`, `seo`, `profile`, `content_version`
  - `redirects(from_path text pk, to_path, created_at)`

- [ ] **Step 1:** Write `tests/unit/schema.test.ts`:
  - `it('rejects duplicate variant codes within a model')`: insert a model with two variants of code `gx-at` → the second insert throws.
  - `it('blocks deleting a variant referenced by a price')`: delete → throws (FK restrict). D1 enforces foreign keys by default; assert it.
  - `it('cascades model delete to variants, colours, spec rows, features')`.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Write the schema, then `npm run db:generate` and commit the generated SQL.
- [ ] **Step 4:** Run `npm test`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat: D1 schema and migrations`.

---

### Task 4: Publishing rules (pure functions)

**Files:**
- Create: `src/lib/pricing.ts`, `src/lib/publish.ts`, `tests/unit/pricing.test.ts`, `tests/unit/publish.test.ts`

**Interfaces:**
- Produces:
  - `type PriceRecord = { id: number; modelId: number; variantId: number; regionId: number; idr: number; effective: string; expires: string | null; status: 'draft'|'verified' }`
  - `selectActivePrices(rows: PriceRecord[], today: string): PriceRecord[]` keeps verified rows where `effective <= today && (!expires || expires >= today)`. Per `(modelId, variantId, regionId)` it keeps the latest `effective`.
  - `findPriceConflict(rows: PriceRecord[], candidate: PriceRecord): PriceRecord | undefined` returns another verified row with the same model/variant/region/effective.
  - `startingPrice(rows: PriceRecord[], modelId: number): PriceRecord | undefined` returns the lowest `idr`.
  - `isPublic(status: string): boolean` is true only for `'published'`.
  - `isArticleLive(a: { status: string; publishedOn: string | null }, today: string): boolean` requires published status and `publishedOn <= today`.
  - `imageVisible(m: { rights: string } | null | undefined, preview: boolean): boolean`.

- [ ] **Step 1:** Write the tests, including:
  - Expired yesterday is excluded and expiring today is included.
  - Two verified rows for the same key → the later effective date wins.
  - A future effective date is excluded.
  - Draft is excluded.
  - Conflict detected only for an identical key + effective date.
  - `isArticleLive({status:'published', publishedOn:'2026-11-30'}, jakartaDay(new Date('2026-11-29T17:00:00Z')))` is `true`, and is `false` at `16:59:59Z` (Review Focus 5).
  - `selectActivePrices` with `expires:'2026-11-29'` at `17:00:00Z` → excluded.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit: `feat: price selection and publishing rules`.

---

### Task 5: Seed/import script

**Files:**
- Create: `scripts/seed.mjs`, `scripts/seed-lib.mjs` (pure conversion: Phase 05 JSON → row objects + SQL), `tests/unit/seed.test.ts`

**Interfaces:**
- Consumes: Phase 05 JSON in `src/content/**` (restored in Task 1), schema from Task 3.
- Produces:
  - `node scripts/seed.mjs --local|--remote` writes `.wrangler/seed.sql` and runs `wrangler d1 execute suzuki-db --file`. It uploads `public/media/review/*.webp` to R2 under `img/review/<name>/<width>.webp` with `rights='reference'` (`wrangler r2 object put --local|--remote`).
  - Seeded data:
    - categories `mobil-penumpang` "Mobil Penumpang" (sort 1) and `kendaraan-niaga` "Kendaraan Niaga" (sort 2)
    - region `jakarta` "Jakarta"
    - article category from each article's `category` text (slugified)
    - 3 models with Phase 05 status mapped `verified→published`, `review→review`, `draft→draft`
    - variants with `transmission` mapped `Manual→MT`, `Otomatis→AT`, and `grade` parsed from the leading token of the name
    - colours, specs as group `Dimensi`
    - 3 articles with `body_json` converted from the Markdoc markdown, `body_html` rendered by Task 11's `renderRichText`. Until Task 11 exists, store `body_html` from a simple converter and re-render in Task 11.
    - 1 promotion
    - settings rows from `homepage.json`, `seo.json` (with `index:false` forced), `profile.json`, `site.json`
    - `content_version = 1`
  - Category mapping: New Carry → `kendaraan-niaga`, others → `mobil-penumpang`.
  - Idempotent: deletes existing rows first, and refuses `--remote` unless `--yes` is also passed.

- [ ] **Step 1:** Write `tests/unit/seed.test.ts` against `seed-lib.mjs`:
  - Fronx converts to 5 variants with codes `gl-mt, gl-at, gx-mt, gx-at, sgx-at` and transmissions `MT, AT, MT, AT, AT`.
  - Colour "Savana Ivory" has `variant_codes ['gx-mt','gx-at']`.
  - `seo.index` is `false` in output.
  - Applying the generated SQL to the test D1 succeeds and gives 3 models and 2 categories.
- [ ] **Step 2–4:** FAIL → implement → PASS. Then run `npm run db:migrate:local && npm run seed:local`. Expected: no errors.
- [ ] **Step 5:** Commit: `feat: seed D1/R2 from Phase 05 content`.

---

### Task 6: Public pages read from D1, with edge cache and indexing rules

**Files:**
- Create: `src/lib/repo/public.ts`, `src/lib/seo.ts`, `src/lib/cache.ts`, `src/middleware.ts`, `src/pages/media/[...key].ts`, `tests/unit/public-repo.test.ts`, `tests/unit/seo.test.ts`, `tests/e2e/public.spec.ts`, `playwright.config.ts`
- Modify: every page in `src/pages/` and components that import `../lib/content` or `astro:content`; replace `src/pages/robots.txt.ts` and `src/pages/sitemap.xml.ts`
- Delete: `src/content.config.ts`, `src/lib/content.ts`, `src/lib/article-body.ts`, `src/content/` (now seeded into D1; the seed script reads a frozen copy, so first move `src/content/` → `scripts/seed-data/` and update `seed.mjs`)

**Interfaces:**
- Consumes: Task 3 `getDb`, Task 4 functions, `domain.ts`.
- Produces (all take `preview: boolean`; preview includes draft/review records and reference images):
  - `getSiteSettings(): Promise<{ business; homepage; seo; profile }>`, with field shapes kept from the Phase 05 JSON
  - `listCategories()`
  - `listModels({ categorySlug?, preview })`
  - `getModelPage(slug, { preview }): Promise<ModelPage | null>`, where `ModelPage` includes category, variants, colours, specGroups `{ group; rows: { label; value; perVariant? }[] }[]`, features by kind, media resolved to `{ src: '/media/<key>', srcset, width, height, alt }`, `prices` (active, with variant and region names), `startingPrice`, related articles
  - `listPriceRows({ today, preview })`
  - `listArticles({ today, preview, categorySlug? })`, `getArticle(slug, { today, preview })`
  - `listActivePromotions(today)`, `getPromotion(slug, { preview })`
  - `findRedirect(path): Promise<string | null>`
  - `mediaUrl(key, width?)`
  - `isIndexable(url: URL, seo: { index: boolean; domain?: string }): boolean`
  - `getContentVersion(): Promise<number>`, `bumpContentVersion(): Promise<void>`
  - `cachedResponse(request, render: () => Promise<Response>): Promise<Response>`, which uses `caches.default` with the cache key `<url>?__v=<version>` and `s-maxage=300`, only for anonymous GET of public paths with status 200. The Cache API is a no-op on `*.workers.dev`; that is acceptable.
- Middleware order:
  1. Set noindex unless indexable.
  2. Authenticate (Task 7 fills this in; stub now).
  3. Wrap public GETs in `cachedResponse`.
- `/media/[...key]`: reads R2. Looks up `media.rights` by key prefix `img/<id>/` or `pdf/<id>/`. Applies the Global Constraints cache rules. Unknown → 404.

- [ ] **Step 1:** Write `tests/unit/public-repo.test.ts` (seed via `seed-lib` SQL):
  - `listModels({preview:false})` excludes the `review`-status Fronx.
  - `listModels({preview:true})` includes it.
  - `getModelPage('fronx',{preview:false})` is `null`.
  - Inserting a verified Jakarta price for a published model's variant makes it appear in `listPriceRows`.
  - An `approved` hero image appears in `ModelPage.hero`, and a `reference` image is `undefined` unless preview.
- [ ] **Step 2:** Write `tests/unit/seo.test.ts`:
  - `isIndexable(new URL('https://suzuki-buana.example.workers.dev/'), {index:true, domain:'https://suzukibuana.co.id'})` → `false`
  - Same domain with `index:false` → `false`
  - Matching host with `index:true` → `true`
- [ ] **Step 3:** FAIL → implement repo, seo, cache, media route and middleware → PASS.
- [ ] **Step 4:** Move every page to the repo functions. Keep the Phase 05 markup and styles unchanged in this task. Add the new model-page sections (safety, engine, accessories, type comparison, spec groups) with plain markup in the existing style. A model page with no visible hero renders the placeholder panel (model name + category on a tinted block).
- [ ] **Step 5:** Write `tests/e2e/public.spec.ts` (Playwright `request` fixture, base URL `http://localhost:8787`, `webServer: npm run preview` after migrate + seed):
  - Every route in the sitemap table returns 200.
  - `/mobil/fronx/` returns 404 (review status).
  - Every response has `x-robots-tag` containing `noindex`.
  - `/robots.txt` contains `Disallow: /`.
  - `/` contains no `<script` from admin bundles.
- [ ] **Step 6:** Run `npm test && npm run test:e2e`. Expected: PASS.
- [ ] **Step 7:** Commit: `feat: serve public pages from D1 with edge cache and indexing rules`.

---

### Task 7: Authentication

**Files:**
- Create: `src/lib/auth/password.ts`, `src/lib/auth/session.ts`, `src/lib/auth/limits.ts`, `src/lib/forms.ts`, `src/pages/admin/masuk.astro`, `src/pages/admin/keluar.ts`, `src/components/admin/AdminLayout.astro`, `src/pages/admin/index.astro` (placeholder), `tests/unit/auth.test.ts`, `tests/unit/forms.test.ts`, `tests/e2e/auth.spec.ts`
- Modify: `src/middleware.ts`

**Interfaces:**
- Produces:
  - `hashPassword(pw): Promise<{ hash: string; salt: string; iterations: number }>`
  - `verifyPassword(pw, stored): Promise<boolean>` (constant-time compare)
  - `generatePassword(): string`
  - `createSession(adminId): Promise<string>` returns the raw token
  - `readSession(token): Promise<{ id; email; name; mustChangePassword } | null>` extends `expires_at` when less than 6 days remain
  - `destroySession(token)`
  - `loginAllowed(email, ip): Promise<boolean>`, `recordFailure(email, ip)`, `clearFailures(email)`
  - `Astro.locals.admin` holds the session admin or `undefined`
  - `parseForm<T>(request, zodSchema): Promise<{ ok: true; data: T } | { ok: false; errors: Record<string, string> }>` with Indonesian messages
  - `assertFresh(currentUpdatedAt: string, submitted: string): void` throws `ConflictError` with the Review Focus 1 message
- Middleware:
  - `/admin/*` except `/admin/masuk/` with no session → 302 `/admin/masuk/?lanjut=<path>`.
  - `/api/admin/*` with no session → 401 JSON.
  - Non-GET `/admin*` or `/api/admin*` whose `Origin` header ≠ the request origin → 403.
  - Admin responses get `Cache-Control: private, no-store`.
  - Admins with `must_change_password` are redirected to `/admin/akun/sandi/` (built in Task 8).
- Login page copy:
  - Title "Masuk admin", fields "Email" and "Kata sandi", button "Masuk"
  - Error: "Email atau kata sandi salah."
  - Locked: "Terlalu banyak percobaan. Coba lagi dalam 15 menit."
  - Footer: "Lupa kata sandi? Minta admin lain untuk mengatur ulang."

- [ ] **Step 1:** Write `tests/unit/auth.test.ts`:
  - Hash then verify true, and wrong password false.
  - `iterations === 100000`.
  - `generatePassword()` length 24, matches the charset, 50 calls are all unique.
  - The session token's hash is stored, not the raw token.
  - An expired session → `readSession` null.
  - 5 failures → `loginAllowed` false, then true after the window (manipulate `window_start`).
- [ ] **Step 2:** Write `tests/unit/forms.test.ts`: `assertFresh('2026-11-30T01:00:00Z','2026-11-30T00:00:00Z')` throws `ConflictError` with the exact Review Focus 1 message.
- [ ] **Step 3:** FAIL → implement → PASS.
- [ ] **Step 4:** Write `tests/e2e/auth.spec.ts` (seed one admin via SQL fixture):
  - GET `/admin/` → redirect to `/admin/masuk/`.
  - Wrong password shows the error.
  - Correct login sets `sb_session` HttpOnly and lands on `/admin/`.
  - POST with `Origin: https://evil.example` → 403.
  - `/admin/` response has `x-robots-tag` noindex and `cache-control` private.
- [ ] **Step 5:** Run all tests → PASS. Commit: `feat: admin login, sessions and lockout`.

---

### Task 8: Admin shell, accounts, categories and the model editor

**Files:**
- Create:
  - `scripts/create-admins.mjs`, `src/pages/admin/akun/sandi.astro`, `src/pages/admin/akun/admin.astro`
  - `src/pages/admin/kategori/index.astro`, `src/pages/admin/kategori/[id].astro`
  - `src/pages/admin/mobil/index.astro`, `src/pages/admin/mobil/[id].astro` with tabs Info, Foto, Tipe, Warna, Spesifikasi, Fitur & Aksesori, SEO
  - `src/lib/repo/admin/models.ts`, `src/lib/repo/admin/categories.ts`, `src/lib/repo/admin/accounts.ts`, `src/admin/tabs.ts`
  - `tests/unit/admin-models.test.ts`, `tests/e2e/admin-models.spec.ts`
- Modify: `src/components/admin/AdminLayout.astro` (sidebar: Ringkasan, Mobil, Kategori, Harga OTR, Artikel, Promo, Pengaturan, Akun)

**Interfaces:**
- Consumes: Task 7 auth/forms, Task 6 `bumpContentVersion`, `findRedirect` table.
- Produces:
  - `saveModel(input, updatedAt): Promise<{ id }>`. If the slug changed while the model is `published`, it inserts `redirects(/mobil/<old>/ → /mobil/<new>/)`. It calls `bumpContentVersion()`.
  - `saveVariants(modelId, rows)`, `deleteVariant(id)`. Delete is blocked with the Review Focus 4 message when prices reference it. When colours reference the code, the message is `Tipe ini masih dipakai oleh {n} warna. Ubah pilihan warnanya terlebih dahulu.`
  - `saveColours`, `saveSpecRows`, `saveFeatures(modelId, kind, rows)`.
  - `create-admins.mjs --local|--remote` reads `.secrets/admins.json` (`[{ "name": "...", "email": "..." }]`, exactly 3 entries, else error). It generates passwords, upserts admins with `must_change_password=1` and writes `.secrets/admin-passwords.txt` (`name <email>: password`). It prints only the file path.
  - Akun → Admin: "Atur ulang kata sandi" for another admin generates a new password, shows it once on the page and sets `must_change_password=1`.
  - Each repeatable row (types, colours, spec rows, features) is edited in an HTML table form with "Tambah baris" (works with no JS via a fixed number of blank rows). Each row has a sort input.
  - Buttons: "Simpan draf", "Kirim ke tinjauan", "Terbitkan", "Pratinjau" (opens the public URL with `?pratinjau=1`).

- [ ] **Step 1:** Write `tests/unit/admin-models.test.ts`:
  - Renaming the slug of a published model creates a redirect, and renaming a draft does not.
  - `deleteVariant` with a price → throws the exact Review Focus 4 text with `{n}` filled.
  - `saveModel` with a stale `updatedAt` → `ConflictError`.
  - Every save increments `content_version`.
  - `create-admins` logic (exported function) with 2 entries → error `Isi tepat 3 admin di .secrets/admins.json.`
- [ ] **Step 2:** FAIL → implement → PASS.
- [ ] **Step 3:** Write `tests/e2e/admin-models.spec.ts` (browser):
  - Log in, create category "Uji".
  - Create model "Ertiga" with 2 types, 1 colour on one type, and 2 spec rows in group "Mesin".
  - Publish. `/mobil/ertiga/` shows both type names and the spec group heading "Mesin".
  - Change the slug to `all-new-ertiga` → `/mobil/ertiga/` responds 301 to `/mobil/all-new-ertiga/`.
- [ ] **Step 4:** Run all tests → PASS. Commit: `feat: admin accounts, categories and model editor`.

---

### Task 9: Media upload (images and brochures)

**Files:**
- Create: `src/admin/resize.ts`, `src/admin/upload.ts`, `src/pages/api/admin/media.ts`, `src/components/admin/MediaField.astro`, `src/pages/admin/media/index.astro` (library: list, edit alt/caption/credit/rights, delete unused), `tests/unit/media-api.test.ts`, `tests/e2e/media.spec.ts`
- Modify: model editor "Foto" tab and hero/brochure fields to use `MediaField`

**Interfaces:**
- Produces:
  - `resizeToWebp(file: File, widths = [480, 960, 1600]): Promise<{ width: number; height: number; blob: Blob }[]>` (createImageBitmap + canvas `toBlob('image/webp', 0.82)`). Throws `Format foto tidak didukung. Gunakan JPG, PNG, atau WebP.` when decoding fails and `Ukuran foto melebihi 25 MB.` when `file.size > 25 * 1024 * 1024`.
  - `POST /api/admin/media`, multipart:
    - Image: fields `kind=image`, `alt` (required: `Teks alternatif wajib diisi.`), `rights`, `w480`/`w960`/`w1600` blobs present for the produced widths, `width`, `height`. It stores `img/<id>/<width>.webp` and returns `{ id, key: 'img/<id>/', widths, width, height }`.
    - PDF: `kind=pdf` with `file` ≤ 20 MB and `application/pdf` (checks the `%PDF` magic bytes), stored as `pdf/<id>/<slugified-name>.pdf`.
  - `DELETE /api/admin/media?id=` is refused with `Media ini masih dipakai.` when referenced anywhere.
  - `MediaField` renders a file input, preview, alt text and rights select. Without JS it shows "Unggah foto memerlukan JavaScript." (admin-only).

- [ ] **Step 1:** Write `tests/unit/media-api.test.ts` (call the endpoint handler with a Request and an authenticated locals stub):
  - Image upload stores 2 objects when only w480 and w960 are sent, and the media row has `widths [480,960]`.
  - Missing alt → 400 with the message.
  - A PDF with the wrong magic bytes → 400 `Berkas harus berupa PDF.`
  - Deleting media used as a model hero → 409 with the message.
  - Reference media fetched anonymously via `/media/...` → 404, and approved → 200 with an immutable cache header.
- [ ] **Step 2:** Write `tests/e2e/media.spec.ts`:
  - Upload a 2000×1200 PNG fixture → three widths are created.
  - Upload a `.heic` fixture (any bytes the browser can't decode) → the HEIC message is visible and no request is sent.
- [ ] **Step 3:** FAIL → implement → PASS. Commit: `feat: client-resized media uploads to R2`.

---

### Task 10: OTR price editor

**Files:**
- Create: `src/pages/admin/harga/index.astro`, `src/pages/admin/harga/[modelId].astro`, `src/pages/admin/harga/wilayah.astro`, `src/lib/repo/admin/prices.ts`, `tests/unit/admin-prices.test.ts`, `tests/e2e/admin-prices.spec.ts`

**Interfaces:**
- Consumes: Task 4 `findPriceConflict`.
- Produces:
  - Per-model grid: rows are the model's variants, columns are regions. Each cell has amount (rupiah, digits only, displayed with thousands separators), effective date, optional expiry, status and terms in an expandable row.
  - `savePrice(input, updatedAt?)` rejects a conflict with `Sudah ada harga terverifikasi untuk tipe dan wilayah ini dengan tanggal berlaku yang sama.` and `expires < effective` with `Tanggal berakhir harus sama atau setelah tanggal berlaku.`
  - `copyPricesToNewPeriod(modelId | 'all', effective: string): Promise<number>` duplicates the currently active verified prices as **draft** rows with the new effective date. Button label: "Salin ke periode baru". The page heading shows "Harga OTR {region} {bulan tahun}" using the latest effective date.
  - Region management at `wilayah.astro`; deleting a region used by prices is blocked.
- [ ] **Step 1:** Write unit tests for the two validation messages, the copy count and copied rows being `draft`. E2E: enter `285000000` → the public `/harga/` shows `Rp 285.000.000` after verifying.
- [ ] **Step 2:** FAIL → implement → PASS. Commit: `feat: OTR price editor`.

---

### Task 11: Articles with rich text and SEO panel

**Files:**
- Create: `src/lib/richtext.ts`, `src/admin/editor.ts` (Tiptap: StarterKit + Link + Image + Table extensions), `src/pages/admin/artikel/index.astro`, `src/pages/admin/artikel/[id].astro`, `src/pages/admin/artikel/kategori.astro`, `src/lib/repo/admin/articles.ts`, `src/pages/artikel/kategori/[slug].astro`, `tests/unit/richtext.test.ts`, `tests/unit/admin-articles.test.ts`
- Modify: `scripts/seed-lib.mjs` (render `body_html` with `renderRichText`), `src/pages/artikel/[slug].astro` (TOC from `extractToc`)

**Interfaces:**
- Produces:
  - `renderRichText(doc: JSONContent): string` allows only: paragraph, heading (levels clamped to 2–4), bulletList, orderedList, listItem, blockquote, table/tableRow/tableHeader/tableCell, hardBreak, horizontalRule, image (src must match `^/media/img/\d+/\d+\.webp$`), and the marks bold, italic, link (href `https?://` or a site-relative `/…`; external links get `rel="noopener"`). Unknown nodes render their text children only. All text is HTML-escaped. Headings get `id` slugs.
  - `extractToc(doc): { id; text; level }[]` for H2/H3.
  - The editor posts `body_json` as a hidden field. The server re-renders `body_html` on save; client HTML is never trusted.
  - SEO panel: SEO title (counter, warning above 60), meta description (counter, warning above 160), and a Google-style snippet preview using `<SEO title or title> | <site title>`.
  - Schedule: publish date in the future + status `published` → the list shows "Terjadwal".
  - The article slug change rule is the same as for models (redirect `/artikel/<old>/`).
  - Related models and related articles are multi-selects.
- [ ] **Step 1:** Write `tests/unit/richtext.test.ts`:
  - A `<script>`-bearing text node is escaped.
  - `javascript:` link → rendered as plain text.
  - An H1 node renders as `<h2`.
  - An image with an external src is dropped.
  - A table renders `<table>`.
  - The TOC returns H2/H3 only.

  `tests/unit/admin-articles.test.ts`: a published article dated tomorrow is excluded from `listArticles` today and included tomorrow; a slug change on a published article creates a redirect.
- [ ] **Step 2:** FAIL → implement → PASS. Check that the Tiptap bundle is only referenced by `/admin/artikel/*` pages (`grep` the built public HTML for `tiptap` → no matches).
- [ ] **Step 3:** Commit: `feat: article editor with safe rich text, scheduling and SEO panel`.

---

### Task 12: Promotions, settings, dashboard and preview mode

**Files:**
- Create: `src/pages/admin/promo/index.astro`, `src/pages/admin/promo/[id].astro`, `src/pages/admin/pengaturan/{bisnis,beranda,seo,profil}.astro`, `src/lib/repo/admin/settings.ts`, `src/lib/repo/admin/promotions.ts`, `tests/unit/admin-settings.test.ts`, `tests/e2e/preview.spec.ts`
- Modify: `src/pages/admin/index.astro` (dashboard), `src/middleware.ts` and public pages (preview mode)

**Interfaces:**
- Produces:
  - Settings forms mirror the Phase 05 Keystatic singletons' fields (business, homepage, seo, profile), with Indonesian labels taken from the old `keystatic.config.ts` (in git history at Task 1's commit).
  - SEO page: field "Izinkan Google mengindeks situs". Turning it on requires `domain` to be set to an `https://` origin; otherwise the error is `Isi domain kanonis HTTPS terlebih dahulu.`
  - The WhatsApp number is used only when `verified` is ticked (Phase 05 rule).
  - Preview: `?pratinjau=1` with an admin session → `preview=true` for repo calls. The page shows a fixed banner `Pratinjau: halaman ini dapat berisi draf dan foto referensi.`, bypasses the cache and sends noindex.
  - Dashboard ("Ringkasan"):
    - drafts count per type
    - prices expiring within 14 days
    - promotions ending within 7 days
    - 5 latest articles
    - storage: total `media.bytes` vs 10 GB and D1 size (`PRAGMA page_count * page_size`) vs 500 MB, with a warning at 80%
- [ ] **Step 1:** Write tests:
  - Enabling indexing without a domain → the exact error.
  - Preview with no session → `?pratinjau=1` is ignored (draft model 404).
  - Preview with a session → 200, and the banner is present.
  - At a 390×844 viewport, an admin can log in, write and publish a short article, and change one OTR price without horizontal scrolling (spec: "Works on a phone").
- [ ] **Step 2:** FAIL → implement → PASS. Commit: `feat: promotions, settings, dashboard and draft preview`.

---

### Task 13: SEO structured data and sitemap

**Files:**
- Modify: `src/lib/seo.ts`, `src/components/Layout.astro`, `src/pages/sitemap.xml.ts`, `src/pages/robots.txt.ts`
- Test: `tests/unit/seo.test.ts` (extend), `tests/e2e/seo.spec.ts`

**Interfaces:**
- Produces:
  - `jsonLdForModel(page, site)` → `Product` (name "Suzuki <model>", brand Suzuki, category, image if approved, offers `AggregateOffer` with lowPrice/highPrice in IDR from active prices, only when prices exist)
  - `jsonLdForArticle(article, site)` → `Article` (headline, datePublished, dateModified, author, image)
  - `jsonLdBreadcrumbs(items)`
  - `jsonLdDealer(site)` → `AutoDealer`, only when identity is authorized and the showroom address is set
  - Canonical and `og:url` use the SEO `domain` when set, otherwise the request origin.
  - The sitemap lists published models, live articles, article category pages, active promotions and static pages, with `lastmod` from `updated_at`. When not indexable, it returns an empty `urlset`.
  - `robots.txt` is `Disallow: /` when not indexable. Otherwise it allows all, disallows `/admin/` and `/api/`, and includes a `Sitemap:` line.
- [ ] **Step 1:** Write tests:
  - Model JSON-LD has `lowPrice` equal to the cheapest active price.
  - No `offers` when there are no prices.
  - An indexable host's robots contains `Disallow: /admin/` and the sitemap line.
  - Articles dated in the future are absent from the sitemap.
- [ ] **Step 2:** FAIL → implement → PASS. Commit: `feat: structured data, canonical URLs and dynamic sitemap`.

---

### Task 14: Visual directions (owner choice)

**Files:**
- Create: `design/mockups/<direction-slug>/index.html` (homepage) and `design/mockups/<direction-slug>/model.html` (Fronx model page) for **3** directions, plus `design/mockups/index.html` linking them

**Interfaces:**
- Produces: static, self-contained HTML/CSS mockups using real seeded content (Indonesian copy, real model names, `/media/review/*.webp` images copied alongside) and the Suzuki section order from the spec. Each direction's `index.html` starts with its token system (4–6 named colours, type families and roles, layout concept, principles) in a comment.
- Constraints:
  - Follow the frontend-design skill (load it).
  - Each direction must differ in palette, type and layout.
  - None may reuse the calibration defaults that skill lists (cream + serif + terracotta, black + acid accent, broadsheet hairlines, SaaS card kit, all-caps eyebrows).
  - None may imitate suzuki.co.id visuals.
  - Logos are neutral placeholders.
  - Mobile 390px and desktop 1440px both work.
- [ ] **Step 1:** Build the three directions. Screenshot each at 390 and 1440 (Playwright) into `design/mockups/<dir>/shots/`, and self-critique against the brief.
- [ ] **Step 2:** Commit: `design: three visual directions for owner review`. The controller presents them to the owner and records the choice in the ledger. Task 15 does not start until the owner has picked.

---

### Task 15: Public restyle in the chosen direction

**Files:**
- Modify: `src/styles/*` (replace with tokens of the chosen direction), `src/components/*.astro`, all public pages
- Test: `tests/e2e/public.spec.ts` (extend), `tests/e2e/a11y.spec.ts` (with `@axe-core/playwright`)

**Interfaces:**
- Consumes: the chosen mockup in `design/mockups/<chosen>/`, repo functions from Task 6.
- Produces:
  - The public site matches the mockup.
  - `/mobil/` has category tabs as links (`?kategori=<slug>`) that work without JS.
  - The model page follows the spec order.
  - `/harga/` is grouped by model with the heading "Harga OTR {region} {bulan tahun}" and the note "Harga tidak mengikat, dapat berubah sewaktu-waktu."
  - Images use `srcset` from media widths with explicit width/height.
- [ ] **Step 1:** Write tests:
  - Axe finds no serious/critical violations on `/`, `/mobil/`, a model page, `/harga/` and an article.
  - `/mobil/?kategori=kendaraan-niaga` lists only commercial models.
  - With JS disabled, the model page and the price filter form render their content.
- [ ] **Step 2:** FAIL → implement → PASS (screenshots at 390 and 1440 compared against the mockup by eye). Commit: `feat: restyle public site`.

---

### Task 16: Owner setup guide, roadmap and README

**Files:**
- Create: `docs/SETUP_CLOUDFLARE.md`, `docs/DEVELOPMENT_ROADMAP.md`, `docs/ADMIN_GUIDE.md`
- Modify: `README.md`, `AGENTS.md` (architecture section: Workers + D1 + R2 + custom admin replaces local Keystatic; Phase 06 approved by owner on 2026-11-30 for Cloudflare deployment; indexing still needs the owner's switch)
- Delete: obsolete Phase 05 docs about Keystatic (`docs/CMS_USER_GUIDE.md`, `docs/PUBLISHING_WORKFLOW.md`), after folding any still-valid rules into the new docs

**Interfaces:**
- `SETUP_CLOUDFLARE.md` (English, admin screen names in Indonesian) has numbered steps the owner can follow:
  1. Create a Cloudflare account.
  2. Add a payment card and enable R2.
  3. `npx wrangler login`.
  4. `npx wrangler d1 create suzuki-db` → paste the ID into `wrangler.jsonc`.
  5. `npx wrangler r2 bucket create suzuki-media`.
  6. Push the repo to GitHub and connect it in **Workers & Pages → Create → Import a repository** (build command `npm run build`, deploy command `npx wrangler d1 migrations apply suzuki-db --remote && npx wrangler deploy`).
  7. `npm run seed:remote -- --yes`.
  8. Fill `.secrets/admins.json` → `npm run admins:create -- --remote` → hand out passwords from `.secrets/admin-passwords.txt`, then delete that file.
  9. Buy the domain → add it to Cloudflare → change nameservers at the registrar → add a Custom Domain on the Worker.
  10. Set the domain in **Pengaturan → SEO**, then turn on indexing only when the content is ready.
  11. Delete the Vercel project.
  12. Check free-plan usage in the Cloudflare dashboard.
- `DEVELOPMENT_ROADMAP.md` records:
  - the architecture change
  - the free-plan limits
  - the dropped concept page A (not in the recovered source)
  - the pending owner actions: domain, authorized photos and identity, indexing
- `ADMIN_GUIDE.md` (Indonesian, for the three admins): masuk, ganti kata sandi, tambah mobil, tipe/warna/spesifikasi, foto, harga OTR, artikel and SEO, promo, pratinjau and terbit.
- [ ] **Step 1:** Write the docs. Verify every command in `SETUP_CLOUDFLARE.md` exists in `package.json` or the wrangler CLI (`npx wrangler --help` sub-commands), and that the guide's screen names match the admin sidebar labels.
- [ ] **Step 2:** Commit: `docs: Cloudflare setup guide, admin guide and roadmap`.
