# Dynamic website with admin on Cloudflare: design

Date: 2026-11-30 · Status: draft for owner approval

## Intent and why

Today the Suzuki | Buana Indomobil Trada website is static. Content is edited in Keystatic on one PC, rebuilt and uploaded by hand, and the public copy runs on Vercel (`suzukimenganti.vercel.app`). The owner wants a real dynamic website:

- Three predefined admins log in online and add car categories, models and their details (types, colours, specs, OTR prices), plus SEO articles. Changes go live without a rebuild.
- The catalogue follows Suzuki Indonesia's own structure and naming (suzuki.co.id), so it reads like an official Suzuki dealer site.
- It looks better than the current site.
- It runs at no monthly cost, on Cloudflare: domain DNS, file storage and database.

Success: the three admins can publish a new model with types, colours, specs, prices and photos, and publish an article, from a browser on PC or phone. Visitors see a fast, good-looking site in Indonesian with working WhatsApp inquiries. Google can index it once the domain is live and the owner allows it. Monthly bill: Rp 0. The only purchase is the domain.

## Goals

1. Move the site from static hosting to Cloudflare Workers with an Astro server build. The D1 database holds the content and R2 holds the media.
2. Build an Indonesian admin at `/admin` with login, managing: categories, models, types, colours, spec groups, OTR prices, articles, promotions and site settings (business info, homepage, SEO, Sales Head profile).
3. Lay out public model pages, the catalogue and the price list after suzuki.co.id (detailed below).
4. Redesign the public site visually (see "Visual design").
5. Article SEO: per-article SEO title and description, a canonical URL, Open Graph, JSON-LD (`Article`, `Car`/`Product`, `BreadcrumbList`, `AutoDealer`), a dynamic sitemap and internal links between models and articles.
6. Bring over the existing content (3 vehicles, 3 articles, 1 promotion, settings) and the existing logic: WIB date handling, price effective/expiry rules, credit simulator, WhatsApp message builder.
7. Write an owner-facing setup guide covering the Cloudflare account, GitHub connection, domain purchase and nameservers, first deploy, and handing out admin passwords.

## Non-goals

- No VPS. Everything runs on Cloudflare's free plan.
- No visitor accounts, online booking or payments. Inquiries go to WhatsApp.
- No live stock and no integration with Suzuki's own systems.
- No per-admin permission levels. All three admins have the same rights.
- No Keystatic. It is removed. The concept page Option A (`/concepts/a/`) is not in the recovered source zip. If the owner finds it, it is kept as a static page. Otherwise this is noted in the roadmap.

## Anti-goals (would count as failure even if it "works")

- Unverified or draft prices, promotions, phone numbers or photos appear on the public site.
- Admin pages, admin APIs or drafts are reachable or indexable by the public.
- Passwords or secrets end up in Git.
- The site gets indexed under a temporary address (`*.workers.dev`) or before the owner switches indexing on.
- The free plan's limits get exceeded in normal use, so the site breaks or the owner is pushed into paying.
- The public site stops working without JavaScript (pages must be server-rendered HTML).
- The design copies suzuki.co.id's visuals or copy. Only the *structure and naming* are followed.

## Constraints

- **Cloudflare free plan** (checked 2026-11-30):
  - Workers: 100k requests/day, ~10 ms CPU per request, 3 MB compressed bundle.
  - D1: 5M rows read/day and 100k written/day, 500 MB per database. Queries fail once a daily limit is hit (enforced since 2026-09-01).
  - R2: 10 GB storage. R2 may ask for a payment card to be on file.
- **Project rules (AGENTS.md):**
  - Public copy, admin labels and metadata are in Indonesian.
  - Prices are in IDR with Indonesian formatting, e.g. `Rp 285.000.000`. Dates and deadlines use WIB (Asia/Jakarta).
  - Public HTML is server-rendered and usable without JavaScript. Use semantic landmarks, visible focus and WCAG 2.2 AA.
  - There is one source of truth for specs, prices and promotions.
  - Credentials stay out of Git.
  - Previews and admin are never indexed.
- **Owner approval:** each account step (Cloudflare signup, GitHub connection, domain purchase) is done by the owner. The owner approved this architecture and the move off Vercel in conversation on 2026-11-30. Flipping public indexing on is still a separate, explicit owner action in the admin.
- **Brand:** using the Suzuki emblem and the dealer identity in public needs documented authorization. The admin keeps an "identity authorized" switch, and the public site hides the logo and dealer claims until it is on, as it does today.

## Approaches considered

| | Approach | Trade-off | Outcome |
|---|---|---|---|
| A | Astro on Cloudflare Workers + D1 + R2, custom-built admin | Free, no server to maintain, admin fits the Suzuki structure and is in Indonesian. Most code to write. Must respect free-plan CPU limits. | **Chosen by owner** |
| B | Keystatic in GitHub mode + static rebuilds on Cloudflare | No database. Every admin needs a GitHub account (conflicts with handing out passwords). 1–2 min rebuild per save. | Rejected |
| C | Payload / Directus / Strapi + Astro front end | Ready-made admin, but Payload needs Workers Paid (~$5/mo) for bundle size. Directus/Strapi need a VPS (card, idle reclaim, security upkeep). Generic English UI. | Rejected |

## Decided by the owner

- Approach A, all on Cloudflare, no VPS, Vercel retired.
- The owner will buy a domain and point its nameservers to Cloudflare. Until then the site runs on `*.workers.dev`, marked noindex.
- Three predefined admins. The owner supplies their names and emails. The builder generates their passwords.
- Media goes in R2. The owner will add a payment card to Cloudflare to enable it, and the site must stay inside the free 10 GB / free operation limits.
- Source/reference links are **optional** on every record (types, colours, specs, prices, articles).
- Follow Suzuki Indonesia's structure and naming as closely as possible.

## Content model (follows suzuki.co.id)

Suzuki's site splits cars into "passenger car" and "commercial car". Model pages run hero → exterior → interior → safety features → engine → accessories → variant chooser, with CTAs for test drive, brochure and credit calculator. The price list is grouped by model, with variant rows under the heading "Harga On The Road Jakarta <bulan tahun>" and the note "Harga tidak mengikat, dapat berubah sewaktu-waktu".

**Category**
- Name, slug, sort order, short description.
- Seeded with "Mobil Penumpang" and "Kendaraan Niaga".

**Model** (`/mobil/<slug>/`)
- Name, slug, category, status, sort order, featured flag.
- Tagline, short summary, long overview.
- Hero photo (desktop + mobile).
- Exterior gallery and interior gallery, each photo with an optional caption.
- Safety features list. Each item: title, description, optional photo, and which types it applies to (rendered like "(SGX & GX Only)").
- Engine highlight: title, description, optional photo, applicable types.
- Accessories list: name, description, optional photo.
- Brochure PDF with an authorized flag, and an optional YouTube video URL.
- SEO title and description, related articles, WhatsApp message override, optional source link.

**Type / varian** (belongs to a model)
- Display name in Suzuki style (e.g. "SGX AT 2TONE"), stable ID.
- Grade (free text: GL, GX, SGX, Beta, Alpha, Kuro…).
- Transmission (MT / AT / CVT).
- Tone (Single Tone / Two Tone).
- Key-features list, sort order.

**Colour** (belongs to a model)
- Name, swatch hex (one, or two for two-tone), optional photo of the car in that colour.
- The types it is available on.

**Specification**
- Grouped rows per model (Mesin, Dimensi, Sasis & Suspensi, Kapasitas, Fitur).
- Each row has a label and either one value for all types or a value per type. The public page shows a compare-by-type table.

**OTR price**
- Model, type, region (seeded "Jakarta"), amount in rupiah, effective date, optional expiry date (both inclusive, WIB), status (draft / verified), optional source, terms.
- Existing rules are kept: for each model + type + region, the active verified price with the latest effective date wins. A duplicate verified combination with the same start date is rejected on save.

**Article** (`/artikel/<slug>/`)
- Title, slug, category, summary, rich-text body (headings H2–H4, lists, tables, links, images, quotes).
- Cover image, social image, author (one of the admins or free text).
- Publish date and updated date. A future date means scheduled publishing, evaluated at request time in WIB.
- Status, SEO title and description, related models, related articles, optional sources.

**Promotion**
- As today: title, description, artwork, models, start and end date (WIB, inclusive), terms, status, WhatsApp message.

**Settings**
- Business info: names, identity-authorized flag, logo, showroom, hours, map, phone, service areas, socials, WhatsApp number + verified flag.
- Homepage: hero text and photos, featured models, promotion and articles, section toggles.
- SEO: site title, description, canonical domain, default share image, **indexing on/off** (default off).
- Sales Head profile.

**Status rules**
- Every model, type, colour, price, article and promotion has a status of draft, review or verified/published. The public site shows only published records.
- Admins can preview drafts at the public URL while logged in. The preview carries a visible "Pratinjau" banner and a `noindex` header.
- **Photos:** each image has alt text and a rights field (reference / approved). Public pages show only approved images. Reference images show only in admin previews.

## Architecture

- **Runtime:** Astro with the `@astrojs/cloudflare` adapter, `output: 'server'`. Deployed as a single Worker serving the public site, `/admin` and `/api/admin/*`.
- **Database:** D1, accessed through Drizzle ORM. Schema migrations are tracked in the repo (`migrations/`). Local development uses wrangler's local D1.
- **Media:**
  - Stored in an R2 bucket bound to the Worker (not a public bucket) and served at `/media/<key>` with long immutable cache headers.
  - The admin resizes images in the browser before upload, into WebP at a few widths (e.g. 480 / 960 / 1600). It also records width and height, so the server never processes images. This avoids Cloudflare Images costs and Worker CPU limits.
  - PDFs are uploaded as-is, with a size cap.
- **Caching:** public pages are rendered on the server and cached at Cloudflare's edge (Cache API) with a short TTL. They are purged by path when an admin saves. This keeps D1 reads and Worker CPU low.
- **Authentication:**
  - Email + password. Passwords are hashed with PBKDF2-SHA256 through WebCrypto, using the highest iteration count the Workers runtime supports (≤100k), with a per-user salt.
  - Sessions are stored in D1 behind a random token in an `HttpOnly; Secure; SameSite=Lax` cookie, with a 7-day sliding expiry.
  - Requests that change data must have a matching `Origin`.
  - Login is rate-limited per email and IP (counted in D1). After repeated failures the account is locked for a short time.
  - Each admin can change their own password. The setup script can reset any admin's password.
- **Admin creation:** a local script reads the three admins' names and emails from a git-ignored file. It generates strong random passwords, writes the hashed users into D1 (local or remote), and prints the plain passwords **once** to a git-ignored output file for the owner to hand out.
- **Security headers and indexing:**
  - `/admin`, `/api/admin`, previews and every `*.workers.dev` request send `X-Robots-Tag: noindex`.
  - `robots.txt` and the sitemap are generated from the SEO settings and only allow indexing when the indexing switch is on *and* the request is on the canonical domain.
  - A content security policy is applied.
- **Rich text:** the article editor (e.g. Tiptap) stores structured JSON. The server renders it to HTML using an allowlist, so no raw HTML is accepted from the editor.
- **Deploy:** the GitHub repo is connected to Cloudflare Workers Builds, so a push to `main` deploys. Secrets go in Worker secrets, not in Git. Migrations run during deploy.
- **Repo:**
  - The recovered Phase 05 source (from `SUZUKI_BUANA_PHASE_05_PROJECT.zip`) becomes the base.
  - The built output currently committed at the repo root (HTML, `_astro/`, `media/`) is removed.
  - Work happens on a feature branch.
- **Existing logic reused:** `domain.ts` (WIB day, offer state, installment, IDR format, inquiry messages, search) and `credit-form.ts` (simulator). Content-loading logic moves from Astro content collections to D1 queries with the same rules.
- **Seed/import:** a script imports the current JSON content into D1 and uploads the current media into R2 as reference images. It also seeds the categories and the "Jakarta" region.

## Public site structure

| Page | Notes |
|---|---|
| `/` | Hero, models by category, starting price per model (with region and date), promotion, Sales Head, buying steps, articles, FAQ, contact. Homepage settings control which sections show. |
| `/mobil/` | Catalogue with category tabs (Semua / Mobil Penumpang / Kendaraan Niaga) that work without JS. |
| `/mobil/<slug>/` | Suzuki order: hero + CTAs (Test Drive, Brosur, Simulasi Kredit, WhatsApp) → Eksterior → Interior → Fitur Keselamatan → Mesin → Aksesori → Pilih Tipe (compare by type, colours) → Spesifikasi → Harga OTR → related articles. |
| `/harga/` | "Harga OTR <region> <bulan tahun>", grouped by model with type rows, search and filter, and Suzuki's "tidak mengikat" note. |
| `/simulasi-kredit/` | Existing simulator, prefilled from prices. |
| `/promo/`, `/promo/<slug>/` | As today. |
| `/artikel/`, `/artikel/kategori/<slug>/`, `/artikel/<slug>/` | Article list, category pages, article page with table of contents, related models and related articles. |
| `/tentang/`, `/kontak/`, `/privasi/`, 404 | As today. |

## Admin structure (`/admin`, Indonesian)

- **Login:** "Masuk", plus "Lupa kata sandi? Hubungi pemilik."
- **Dashboard (Ringkasan):**
  - Counts of drafts.
  - Prices expiring within 14 days.
  - Promotions ending soon.
  - The latest articles.
- **Sections:** Mobil (Kategori, Model), Harga OTR, Artikel, Promo, Pengaturan (Bisnis, Beranda, SEO, Profil), Akun (ganti kata sandi).
- **Model editor:** one page with tabs: Info, Foto, Tipe, Warna, Spesifikasi, Fitur & Aksesori, SEO. It has "Simpan draf", "Pratinjau" and "Terbitkan" buttons.
- **Price editor:** a table per model with types as rows and regions as columns, edited inline, plus a "Salin ke bulan baru" action that duplicates the current verified prices with a new effective date.
- **Article editor:** rich text, an SEO panel with a search-snippet preview and character counters, and scheduled publishing.
- **Works on a phone:** at minimum, writing an article and editing a price.
- **Validation:** errors are shown in plain Indonesian next to the field.

## Visual design

The owner asked for the site to "look better". The builder follows the frontend-design guidance:

- Write a compact token system (colour, type, layout, principles) grounded in the subject: a Suzuki dealership in Indonesia, buyers comparing family and commercial vehicles, conversion through WhatsApp.
- Avoid generic AI-template looks.
- Do not copy suzuki.co.id visuals.

The first build step produces 2–3 visual directions (homepage + model page, as clickable static mockups) for the owner to pick from before the full restyle. Admin styling stays plain, clean and functional.

## Left to the builder

- Exact Drizzle schema, table names and indexes.
- Choice of rich-text editor library, as long as it fits the Worker bundle limit (it only ships to admin pages).
- Exact cache TTLs and purge strategy.
- Test tooling: Vitest with the Cloudflare Workers pool for server and database code, the existing Node tests for `domain.ts`, and a Playwright smoke test for key pages.
- How visual directions are presented.
- Owner guide language: English, with Indonesian names for the admin screens. *(Builder's call; the owner chats in English.)*
- Updating the roadmap (`docs/DEVELOPMENT_ROADMAP.md`, recreated if missing) to record the architecture change.

## Builder's calls made after the design review

These were settled by the builder, not the owner. The owner can override any of them.

- **Source of existing code and content.** The full Phase 05 source is in `~/Downloads/SUZUKI_BUANA_PHASE_05_PROJECT.zip`. Three identical copies exist, MD5 `4beabcc7…`. It contains:
  - `src/` (components, `lib/domain.ts`, `lib/credit-form.ts`, `lib/content.ts`, pages, styles, and the JSON content for 3 vehicles, 3 articles, 1 promotion, 1 draft price and the settings)
  - `public/media/review/*.webp`
  - `tests/`
  - `docs/`

  The first plan task copies this into the repo and removes the built output from the repo root.
- **CPU limits.** Edge caching of public pages is **mandatory**, not optional. If profiling shows server rendering of public pages still goes over the free CPU budget, fall back to rendering pages at save time and storing the HTML (in R2/KV). Workers Paid is not used without a new owner decision.
- **Password hashing.** Use PBKDF2-SHA256 at 100,000 iterations, the Workers runtime maximum. This is below OWASP's 600k. It is accepted for three admins, together with:
  - 20+ character random generated passwords
  - a login lockout (5 failures → 15 minutes)
  - per-IP rate limiting
- **Password reset.** There is no email service. Any admin can reset another admin's password from **Akun → Admin** inside the admin. That generates a new random password, shown once. Nobody has to run a script for this.
- **First admin setup.** The builder runs the admin-creation script with the owner during the guided Cloudflare setup on the owner's PC. The owner logs in to wrangler there, as part of the setup guide. No public first-run setup page.
- **Visual directions.**
  - Mockups use the existing reference photos and a neutral placeholder in place of logos.
  - The restyle task waits for the owner's pick, but the database and admin work goes ahead in parallel.
- **Option A concept and Vercel.** The concept page isn't in the recovered source, so it is dropped and this is recorded in the roadmap. Once the Cloudflare site is live, the owner deletes the Vercel project. The setup guide covers this, and `vercel.app` simply stops serving.
- **Identity gate and missing photos.** "Identity authorized" off hides the dealer logo, the Suzuki emblem and the claim to be a named dealership, as it does today. Model names stay. A model with no approved photo shows a designed placeholder: model name and category on a tinted panel. The site stays presentable before authorized photos arrive.
- **Free-tier monitoring.** The admin dashboard shows R2/storage usage and D1 size, with a warning at 80%.

## Owner inputs needed during the build

- Names and emails of the three admins.
- Domain name, once bought.
- A Cloudflare account, created by the owner and guided by the setup document.
- A choice of visual direction.
