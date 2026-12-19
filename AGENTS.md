# Suzuki | Buana Indomobil Trada · Project instructions

## Scope and approval

- Phase 01 is approved with refinements. Phase 02 covers three local homepage prototypes. Option A is selected and preserved at `/concepts/a/`. Phase 03–05 are approved. Phase 06 Cloudflare deployment via Workers + GitHub Actions is approved; **public indexing** still needs the owner's switch after content verification.
- Languages (approved 2026-12-18): Indonesian is primary. English and Javanese live under `/en/` and `/jv/` (home, contact, article index, articles) with hreflang and `llms.txt`. Model, price, promo, credit and privacy pages stay Indonesian only. Javanese copy needs native review before publishing. Design: `docs/superpowers/specs/2026-12-18-multilingual-seo-geo-design.md`.
- Purchase, account connection and paid services outside the approved Cloudflare path require explicit owner approval.
- Public site copy, navigation, metadata and owner-facing content labels should use clear Indonesian. Use IDR and Indonesian number formatting. Use WIB (Asia/Jakarta) for published dealership hours, offer deadlines and local appointments.
- Use Suzuki | Buana Indomobil Trada as the approved design identity. Obtain authorization for public use. Verify the sales representative, title, branch identity, brand usage and applicant permissions before publishing. Never infer affiliation from a reference website.
- Mark unresolved values `[UNVERIFIED — …]` or `[PLACEHOLDER — …]` in planning material. Exclude unresolved claims, prices, promotions, testimonials, phone numbers and imagery from public output.
- Design direction for the public site: **Serah Terima** (C). Respect research references; create original copy, layouts and assets.

## Approved architecture and responsibilities

- **Astro**, **Tailwind CSS**, **Cloudflare Workers**, **D1**, **R2**, **Git**, deploy via **GitHub Actions** (`wrangler deploy`). Custom admin replaces Keystatic.
- Dedicated model pages, brand-led homepage SEO, WhatsApp links once verified. Verified geography where it helps.
- The owner edits and publishes in `/admin/`. The Sales Head handles WhatsApp Business inquiries. Keep admin routes and write APIs out of shared public caches; never index admin or draft previews.

## Implementation standards

- Keep public HTML pre-rendered and usable with JavaScript disabled. Prefer native controls, semantic landmarks, visible focus and a clear WhatsApp link.
- One source of truth in D1 for model specifications, price rows and promotions. Format confirmed prices in rupiah with OTR area and effective date.
- Protect drafts, CMS routes and previews. Keep credentials outside Git (`.env`, `.secrets/`).
- Fit photos with responsive variants, reserved dimensions and readable text at mobile widths. Target WCAG 2.2 AA on key templates.
- Update the roadmap when an approved decision changes scope, architecture or launch criteria.

## Planning and ops docs

- [Setup Cloudflare](docs/SETUP_CLOUDFLARE.md)
- [Admin guide](docs/ADMIN_GUIDE.md)
- [Development roadmap](docs/DEVELOPMENT_ROADMAP.md)
- [Remaining work](docs/REMAINING_WORK.md)
- [Project brief](PROJECT_BRIEF.md), [SEO strategy](SEO_STRATEGY.md), [Asset requirements](ASSET_REQUIREMENTS.md) — historical planning; prefer the docs above for current ops.
