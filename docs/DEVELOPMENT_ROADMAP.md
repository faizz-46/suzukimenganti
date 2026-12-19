# Development roadmap

Updated 2026-12-09.

## Architecture (current)

- **Astro 7** on **Cloudflare Workers** (not static Pages-only, not Keystatic).
- **D1** for content, sessions, login throttling, settings.
- **R2** for media (`suzuki-media`).
- **Custom admin** under `/admin/` (PBKDF2 passwords, hashed sessions).
- **GitHub Actions** on `main`: test → D1 migrate → build → `wrangler deploy`.
- Public HTML stays usable without JavaScript for core reading and WhatsApp links.

Keystatic and the Phase 05 local CMS docs are retired. See `docs/SETUP_CLOUDFLARE.md` and `docs/ADMIN_GUIDE.md`.

## Design

- Owner chose **Serah Terima** (direction C) for the public restyle.
- Phase 02 Option A remains at `/concepts/a/` as historical reference.

## Domain and indexing

- Domain: **suzukipusatjatim.id** (attached to the Worker).
- SEO domain is set in **Pengaturan → SEO global**.
- **Indexing stays off** until the owner verifies prices, promotions, sales identity, photos and claims. Responses keep `X-Robots-Tag: noindex` until the switch is on.

## Free-plan limits (watch)

- Workers requests and CPU time.
- D1 storage and row reads/writes.
- R2 Class A (writes) and Class B (reads).
- Check usage in the Cloudflare dashboard after seed and early traffic.

## Pending owner actions

1. Confirm three admin names/emails and run `npm run admins:create -- --remote --yes` if not done.
2. Authorize vehicle photos, location imagery and Sales Head portrait; mark media **disetujui**.
3. Verify OTR prices and promotions (IDR, wilayah, tanggal efektif WIB).
4. Set domain in **Pengaturan → SEO global** if empty; turn on **Izinkan Google mengindeks situs** only when ready.
5. Retire any remaining Vercel project.
6. Phase 06 public marketing launch remains gated on that indexing decision.

## Multilingual SEO/GEO (approved 2026-12-18)

- `/en/` and `/jv/` routes, `articles.lang` + `translation_of` (migration 0003), hreflang, multilingual sitemap, `llms.txt`, 6 topics x 3 languages as drafts. Spec and plan under `docs/superpowers/`. Details in [Remaining work](REMAINING_WORK.md).

## Dropped / not in recovered source

- Concept page A beyond the preserved `/concepts/a/` snapshot is not rebuilt as a live route.

## Local commands

```bash
npm ci
npm test
npm run test:e2e
npm run preview
```
