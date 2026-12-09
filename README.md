# Suzuki | Buana Indomobil Trada

Situs dealership: **Astro** di **Cloudflare Workers**, konten di **D1**, media di **R2**, admin khusus di `/admin/`.

## Mulai lokal

Node.js ≥ 22.12.

```bash
npm ci
npm run db:migrate:local
npm run seed:local
npm run preview   # http://localhost:8787
```

Tes: `npm test` · e2e: `npm run test:e2e`.

## Produksi

- Domain: `suzukipusatjatim.id`
- Deploy: push ke `main` → GitHub Actions (lihat `docs/SETUP_CLOUDFLARE.md`)
- Rahasia repo: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`
- Indeks pencarian tetap **mati** sampai pemilik mengaktifkannya di **Pengaturan → SEO global**

## Panduan

- [Setup Cloudflare](docs/SETUP_CLOUDFLARE.md)
- [Panduan admin](docs/ADMIN_GUIDE.md) (Bahasa Indonesia)
- [Roadmap](docs/DEVELOPMENT_ROADMAP.md)
- [Sisa pekerjaan](docs/REMAINING_WORK.md)

Harga OTR dan spesifikasi model diedit di admin, bukan di file konten statis.
