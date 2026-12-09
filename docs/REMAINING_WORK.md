# Remaining work: dynamic Cloudflare site

Status as of 2026-12-09. Branch: `main`. Live Worker: `suzukipusatjatim.id` (noindex until SEO switch).

Spec: [docs/superpowers/specs/2026-11-30-dynamic-cloudflare-site-design.md](superpowers/specs/2026-11-30-dynamic-cloudflare-site-design.md)
Plan: [docs/superpowers/plans/2026-11-30-dynamic-cloudflare-site.md](superpowers/plans/2026-11-30-dynamic-cloudflare-site.md)

## Done

| Area | Notes |
|---|---|
| Tasks 1–13 | Workers, D1/R2, public pages, admin, promotions, settings, dashboard, JSON-LD/sitemap |
| CI | `.github/workflows/deploy.yml` — test then migrate + deploy on `main` |
| Review pass | Auth/session, media upload/CSP/limits, prices/regions, seed hero-800, heading ids, `_headers` for `/_astro` |
| Task 15 | Serah Terima tokens, Plus Jakarta Sans, key tag, CSS type switcher, category pills |
| Task 16 | `SETUP_CLOUDFLARE.md`, `ADMIN_GUIDE.md`, `DEVELOPMENT_ROADMAP.md`, README/AGENTS updated; Keystatic guides removed |

## Owner-only (go-live)

1. Confirm three admin accounts (`npm run admins:create -- --remote --yes` if not done) and hand over passwords once.
2. Set domain in **Pengaturan → SEO global** if needed; keep **Izinkan Google mengindeks situs** off until prices, photos and Sales Head details are verified.
3. Mark authorized media **disetujui**; verify OTR rows and promos.
4. Retire Vercel if still present.
5. Turn indexing on only when ready; confirm `X-Robots-Tag` drops noindex.

## How deploy works

Push to `main` → Actions run **Test and deploy** → after tests pass, D1 migrate + `wrangler deploy`. Secrets: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`. See [SETUP_CLOUDFLARE.md](SETUP_CLOUDFLARE.md).
