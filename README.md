# Suzuki | Buana Indomobil Trada

Source Phase 05 dengan Astro, Tailwind CSS, dan Keystatic lokal. Untuk mulai, baca `docs/CMS_USER_GUIDE.md`. Jalankan `SETUP_CMS.bat` lalu `START_CMS.bat` pada Windows, atau `npm ci` dan `npm run cms` pada sistem lain dengan Node.js 24 LTS.

`npm run build` menghasilkan pratinjau statis tanpa CMS di `dist/`. Build peluncuran membutuhkan izin identitas bisnis dan domain HTTPS yang disetujui. Langkah dan batasannya ada di `docs/PUBLISHING_WORKFLOW.md`.

Harga ada di `src/content/prices/`. Model, tipe, dan transmisi ada di `src/content/vehicles/`. Jangan menyimpan harga di template atau artikel jika seharusnya berasal dari daftar harga terverifikasi.
