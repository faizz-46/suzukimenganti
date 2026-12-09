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

Already created as `suzuki-db`. Confirm `database_id` in `wrangler.jsonc` matches the dashboard.

Local migrate:

```bash
npm run db:migrate:local
```

Remote migrate (also runs in GitHub Actions before deploy):

```bash
npm run db:migrate:remote
```

## 4. GitHub Actions deploy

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

1. Copy the example into `.secrets/admins.json` (gitignored) with three `{ "name", "email" }` objects.
2. Run:

```bash
npm run admins:create -- --remote
```

3. Read passwords once from `.secrets/admin-passwords.txt`, hand them over in person, then **delete** that file.
4. Each admin must change the temporary password at **Akun → Ganti kata sandi** on first login (`/admin/masuk/`).

## 7. Custom domain

1. Add `suzukipusatjatim.id` to Cloudflare DNS (nameservers at the registrar point to Cloudflare).
2. Attach the hostname (and `www` if used) as **Custom Domains** on the Worker (also listed under `routes` / domains in `wrangler.jsonc`).
3. In admin: **Pengaturan → SEO** set the public domain.
4. Leave **index** off until prices, photos, sales profile and claims are verified.
5. Confirm responses still send `X-Robots-Tag: noindex` until you switch indexing on.

## 8. Retire Vercel

Delete the old Vercel project after traffic and DNS point only at Cloudflare. Do not keep two live origins.

## 9. Free-plan watch

In the Cloudflare dashboard, check Workers requests, D1 rows/reads, and R2 Class A/B operations against the free limits.

## Local development

```bash
npm ci
npm run db:migrate:local
npm run seed:local
npm run preview   # Worker at http://localhost:8787
```

Node.js ≥ 22.12. On Windows prefer `cmd` for Vitest workers (Git Bash can break the pool).
