# Alur publikasi dan pratinjau

## Periksa secara lokal

1. Simpan perubahan melalui Keystatic. Buka **Preview** untuk halaman terkait, lalu periksa tampilan pada ponsel dan desktop.
2. Jalankan `npm run check`, `npm test`, dan `BUILD_WEBSITE.bat`. Pratinjau ini menyertakan draf, tanpa CMS, dengan aturan noindex dan sitemap kosong.
3. Periksa tanggal berlaku WIB, kecocokan tipe, wilayah, harga, materi, klaim penjualan, dan teks pesan. Jangan menandai contoh sebagai terverifikasi pada salinan utama.

## Build untuk peluncuran yang disetujui

Masukkan domain HTTPS yang disetujui di **SEO global**. Catat persetujuan identitas bisnis dan sumbernya di **Informasi bisnis**. Konfirmasi izin media, data pribadi, harga, promo, dan kontak. Jalankan `BUILD_WEBSITE.bat launch` dari Command Prompt. Build masuk ke `dist-launch/` dan hanya menyertakan catatan yang sesuai dengan syarat publikasi. Periksa halaman, robots.txt, sitemap, canonical, file media, dan tautan. Jalur `/keystatic/` dan `/api/keystatic/` hanya tersedia dari launcher CMS loopback.

Pada macOS/Linux, ekuivalennya `SITE_STAGE=launch SITE_OUTPUT=./dist-launch npm run build`. `SITE_ORIGIN` dapat mengganti domain CMS dalam CI jika proyek membutuhkannya. Situs menolak build peluncuran tanpa dokumen persetujuan, domain HTTPS yang valid, atau record aktif yang tidak konsisten.

## Penggunaan Git dan jadwal

Untuk kerja berikutnya, commit perubahan yang sudah diperiksa, termasuk JSON dan gambar yang terkait, pada branch terpisah. Jalankan CI dengan `npm ci`, pemeriksaan, dan build dari commit yang sama. Tinjau diff bersama pemilik sebelum menggabungkan perubahan. Setelah hosting disetujui, unggah hanya hasil `dist-launch/`; simpan commit terakhir yang baik untuk memulihkan versi sebelumnya. Akun Git atau hosting eksternal belum diperlukan untuk CMS lokal.

Saat build, harga dipilih berdasarkan hari kalender WIB. Publikasi artikel bertanggal mendatang, perubahan periode harga, serta promo yang mulai hari berikutnya memerlukan build baru. Promo aktif juga memiliki pemeriksaan saat halaman dibuka dan setelah tanggal berganti di WIB, sehingga CTA kedaluwarsa tidak tetap tampil pada browser yang menjalankan JavaScript. Untuk ketepatan HTML tanpa JavaScript maupun sitemap, jadwalkan build harian setelah 00.00 WIB dan tiap kali perubahan disetujui. Jika CI mendukung cron UTC, contoh jadwalnya `5 17 * * *` (00.05 WIB), kemudian pantau jika ada build gagal. Penjadwalan eksternal belum dipasang.
