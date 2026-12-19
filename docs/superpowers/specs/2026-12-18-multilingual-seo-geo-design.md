# Multilingual SEO + GEO (Indonesian, Javanese, English) — design

Status: **awaiting owner approval.** Option A (language column + real `/en/` and `/jv/` routes) was chosen in conversation on 2026-12-18.

## Intent

Rank for dealer and model searches around Menganti, Gresik and Surabaya, and be quotable by AI answer engines (GEO). Indonesian stays the primary language. English and Javanese live under `/en/` and `/jv/` and carry keyword-related articles.

## Goals

- `/en/` and `/jv/` home, contact and article index, plus articles written per language and linked as translations.
- Correct `<html lang>`, `og:locale`, reciprocal `hreflang` (with `x-default` → Indonesian), localized canonical, `inLanguage` in Article JSON-LD.
- Sitemap with `xhtml:link` alternates; dynamic `llms.txt` listing key pages and published articles per language.
- 6 article topics × 3 languages = 18 articles, entered as **drafts**, editable in `/admin/` with a language field.
- GEO writing pattern: question-style headings, a direct 1–2 sentence answer first, short lists, a visible sources and "last updated" line, local facts only from verified settings.

## Non-goals

- No translated model detail, price, promo or credit-simulator pages. `/en/` and `/jv/` link to the Indonesian ones.
- No admin UI translation, no per-language model/spec/price fields in D1.
- No `FAQPage` JSON-LD (Google limits FAQ rich results to government and health sites); FAQ-style headings in the body serve GEO instead.
- No auto-publish, no indexing switch, no prices, discounts or unverified claims.

## Constraints

- [AGENTS.md](../../../AGENTS.md) says public copy is clear Indonesian. This design extends scope; update AGENTS.md and `docs/DEVELOPMENT_ROADMAP.md` when approved.
- Public HTML stays pre-rendered, usable without JavaScript. Indexing stays behind the owner's switch (`isIndexable`).
- D1 stays the source of truth for dealer facts (address, hours, WhatsApp). Unresolved values are excluded from public output.

## Approaches considered

- **A (chosen):** `lang` + `translation_of` on `articles`, `[lang]` routes, small UI dictionary. Editable in admin, one migration.
- B: static pages and markdown files. Rejected: not admin-editable, breaks D1-as-source-of-truth.
- C: full i18n of every page and field. Rejected: far larger, needs translated prices/specs.

## Design

**Data.** Migration `0003`: `articles.lang TEXT NOT NULL DEFAULT 'id'` and `articles.translation_of INTEGER NULL` (points at the Indonesian original). Slugs stay globally unique; translated slugs are distinct. Public queries filter by `lang`. Admin article form gets a language select and a "terjemahan dari" select; the list shows language.

**Routes.** `src/pages/[lang]/` (`en`, `jv` only, anything else → 404): `index`, `kontak`, `artikel/index`, `artikel/[slug]`. Existing static routes win over `[lang]`, so Indonesian URLs are unchanged.

**Layout.** Props `lang` and `alternates`. Emits `html lang`, `og:locale` (`id_ID`, `en_US`, `jv_ID`), hreflang self + alternates + `x-default`, Twitter card tags, localized nav/footer/CTA from `src/lib/i18n.ts`, and a language switcher.

**Static landing copy** for `/en/` and `/jv/` home and contact lives in `src/lib/i18n.ts` (in git, not admin-editable); dealer facts come from D1. My call: this keeps the scope small; only articles are translated in the admin.

**SEO plumbing.** `sitemapXml` entries accept `alternates`; articles with translations and the home/contact/index pages emit them. New `WebSite` JSON-LD on home; `AutoDealer` gains opening hours and geo only when verified fields exist. `llms.txt` is a dynamic route, same indexing rule as `robots.txt`.

**Content.** Topics (my proposal; the first three already exist as Indonesian drafts in `scripts/seed-data/articles/`):
1. Cek harga OTR · 2. Membandingkan kredit · 3. Persiapan test drive · 4. Dealer Suzuki Menganti Gresik: rute dan jam kunjungan (verified facts only) · 5. Ertiga atau APV: memilih MPV keluarga (specs from site data) · 6. New Carry untuk usaha.
Keywords per article: Indonesian head terms ("harga OTR Suzuki Gresik", "test drive Suzuki Menganti"); English and Javanese are written naturally, not literal translations. Javanese uses ngoko–krama madya.

## Left to the builder / my calls

- Author name is unresolved (`[UNVERIFIED]`); articles stay draft, which also keeps Article JSON-LD off until it is set.
- Javanese is written by me and needs review by a native speaker before publishing. Javanese search volume is low; expect brand and community value more than traffic.
- Reuse the existing seed format and importer for the 18 articles.
- Tests: unit tests for `sitemapXml` alternates, hreflang, `[lang]` guard; one e2e per language home.
