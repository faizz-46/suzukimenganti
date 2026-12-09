# Cloudflare setup (owner)

English steps. Admin screen names stay Indonesian.

Domain chosen: **suzukipusatjatim.id**. Indexing stays **off** until content is verified.

## 1. Account and R2

1. Create or open a Cloudflare account.
2. Add a payment method if Cloudflare asks (R2 needs the free-plan card on file).
3. In **R2**, create bucket `suzuki-media` (or confirm it already exists).

## 2. Local Wrangler login (optional after CI works)

```bash
npx wrangler login
```

## 3. D1 database

This project already has D1 `suzuki-db` (`database_id` in `wrangler.jsonc`). Confirm the id matches **Workers & Pages → D1** in the dashboard.

If you are bootstrapping a **new** Cloudflare account from scratch:

```bash
npx wrangler d1 create suzuki-db
```

Copy the returned `database_id` into `wrangler.jsonc` under `d1_databases`, then create the media bucket (section 1) if needed:

```bash
npx wrangler r2 bucket create suzuki-media
```

Local migrate:

```bash
npm run db:migrate:local
```

Remote migrate (also runs in GitHub Actions before deploy):

```bash
npm run db:migrate:remote
```

## 4. GitHub Actions deploy

Push the repo to GitHub. Deploy is **GitHub Actions**, not the Workers “Import repository” build UI (the workflow applies migrations and runs `wrangler deploy` for you).

Workflow: [`.github/workflows/deploy.yml`](../.github/workflows/deploy.yml)

Triggers on push to `main` (and on PRs for tests only).

**Repository secrets** (Settings → Secrets and variables → Actions):

| Secret | Purpose |
|---|---|
| `CLOUDFLARE_API_TOKEN` | Token with Workers Scripts Edit, D1 Edit, Account Read |
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare account id |

On each `main` push the workflow:

1. `npm ci` → `npm test` → `npm run test:e2e`
2. `npx wrangler d1 migrations apply suzuki-db --remote`
3. `npm run build && npx wrangler deploy`

Manual deploy from a trusted machine (same outcome):

```bash
npm run deploy
```

## 5. Seed content (destructive on remote)

Wipes existing D1 rows for seeded tables, then uploads reference media to R2:

```bash
npm run seed:remote -- --yes
```

Local:

```bash
npm run seed:local
```

## 6. Create the three admins

1. Create `.secrets/admins.json` (gitignored) as a JSON **array of exactly three** objects: `{ "name": "...", "email": "..." }` each. Emails must be unique.
2. Run:

```bash
npm run admins:create -- --remote --yes
```

(`--yes` is required for `--remote`; without it the script exits and changes nothing.)

3. Read passwords once from `.secrets/admin-passwords.txt`, hand them over in person, then **delete** that file.
4. Each admin must change the temporary password at **Akun → Ganti kata sandi** on first login (`https://admin.suzukipusatjatim.id/masuk/`).

## 7. Custom domain

1. Add `suzukipusatjatim.id` to Cloudflare DNS (nameservers at the registrar point to Cloudflare).
2. Attach the hostname, `www`, and `admin` as **Custom Domains** on the Worker (listed under `routes` in `wrangler.jsonc`). Wrangler creates the DNS records on deploy for the same Cloudflare account.
3. In admin: open **Pengaturan → SEO global** (`https://admin.suzukipusatjatim.id/pengaturan/seo/`) and set the canonical HTTPS domain (e.g. `https://suzukipusatjatim.id`).
4. Leave **Izinkan Google mengindeks situs** unchecked until prices, photos, sales profile and claims are verified.
5. Confirm public responses still send `X-Robots-Tag: noindex` until you switch indexing on. The admin host is always noindex.

## 8. Retire Vercel

Delete the old Vercel project after traffic and DNS point only at Cloudflare. Do not keep two live origins.

## 9. Free-plan watch

In the Cloudflare dashboard, check Workers requests, D1 rows/reads, and R2 Class A/B operations against the free limits.

## Local development

```bash
npm ci
npm run db:migrate:local
npm run seed:local
npm run preview   # Public site: http://localhost:8787 — Admin CMS: http://admin.localhost:8787
# preview disables wrangler’s route-host rewrite so admin.localhost stays the CMS host
```

Open the CMS at `http://admin.localhost:8787/masuk/` (paths have no `/admin` prefix). Public `http://localhost:8787/admin/…` redirects there. Optional: set `ADMIN_HOST` if you use a different local hostname.

Node.js ≥ 22.12. On Windows prefer `cmd` for Vitest workers (Git Bash can break the pool).
