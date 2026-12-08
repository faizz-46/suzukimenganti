# Laporan QA Phase 05

Pengujian dilakukan di lingkungan Codex Linux dengan Node 24.22.3 dan Chromium melalui Playwright. Ini adalah pengujian prapeluncuran pada salinan terisolasi.

| Area | Pemeriksaan dan hasil |
| --- | --- |
| Instalasi | `npm ci` dari lockfile pada salinan bersih berhasil. Keystatic 0.6.10, integrasi Astro 6.0.0 dan Astro 7.4.13 berfungsi bersama. |
| Editor | Dibuat artikel draf, isi Markdoc dan sampul diunggah, kemudian sampul diganti. Berkas unggahan baru diperiksa byte demi byte. Ringkasan artikel lama diubah dan relasi artikel serta kendaraan tetap mengarah ke halaman yang benar. |
| Konten lain | Deskripsi kendaraan diedit, entri harga diedit dua kali, promosi dibuat, label CTA bisnis dan keterangan hero beranda diubah. Hasil tersimpan lewat API Keystatic dan terlihat di pratinjau. |
| Propagasi OTR | Harga dari CMS berubah dari Rp 200.000.000 menjadi Rp 210.000.000. Harga baru muncul pada beranda, detail Fronx, daftar OTR dan simulator dalam pratinjau dan build statis peluncuran sintetis. Harga yang belum efektif atau telah kedaluwarsa dikeluarkan. |
| Penyaringan dan navigasi | Pencarian Fronx GX digabungkan dengan Otomatis dan Wilayah Demo A. Tautan baris meneruskan pilihan dan mengisi harga pada simulator. Wilayah Demo B memuat harga yang berbeda. Tidak ada hasil yang cocok ditangani dengan pesan dan tombol atur ulang. |
| Simulasi | Rp 210.000.000, uang muka Rp 50.000.000, tenor 36 bulan, bunga asumsi 12% menghasilkan Rp 5.314.290/bulan. Pokok Rp 160.000.000, bunga Rp 31.314.425, total angsuran Rp 191.314.425 dan total pembayaran Rp 241.314.425. Bunga 0%, uang muka sama dengan harga, tenor di luar batas, bunga negatif, model tanpa harga dan input manual diperiksa. |
| WhatsApp | Draf pembiayaan memuat model, tipe, wilayah, harga, uang muka, tenor, bunga asumsi dan perkiraan angsuran. Tautan WhatsApp terverifikasi diuji dengan nomor sintetis di fixture terpisah. Pesan tidak dikirim. |
| Status dan SEO | Draf artikel tidak muncul pada build peluncuran maupun sitemap. Promo kedaluwarsa tidak memiliki CTA aktif atau entri sitemap. Build mengecualikan media referensi dan unggahan draf, serta memblokir identitas tanpa bukti izin. Fixture regresi memeriksa schema, canonical, robots, sitemap dan pergantian hari WIB. |
| Server dan browser | Admin menolak penulisan lintas origin. Build statis tidak menghasilkan halaman Keystatic atau API. Suite Phase 04 lulus 17 halaman pada 1440×900, 768×1024 dan 390×844, termasuk 404, navigasi tanpa JavaScript, serta 16 tujuan internal yang memberi HTTP 200. |
| Tampilan | Bukti edit, daftar OTR dan hasil simulator diperiksa secara visual. Demonstrasi statis juga menjalani tes interaksi di ponsel. |

`npm run check` memeriksa 31 berkas dan tidak melaporkan error atau peringatan. `npm test` menjalankan lima tes domain.

## Masalah yang ditemukan dan diperbaiki

Astro dengan trailing slash wajib tidak cocok dengan URL API Keystatic. Mode editor sekarang menerima kedua bentuk URL tanpa mengubah URL website statis. Editor artikel Markdoc menggunakan penyimpanan inline JSON agar satu sumber berkas tetap kompatibel dengan koleksi Astro. Validasi opsional semula menolak nomor WhatsApp kosong saat menyimpan pengaturan bisnis. Nilai kosong sekarang diterima dan nomor yang diisi tetap diperiksa. Pengujian tanpa JavaScript juga memverifikasi pesan penjelasan pada simulator.

## Batas pengujian

Peluncuran dibangun ulang dengan data dan domain sintetis. Build aktual dengan identitas yang belum disetujui sengaja ditolak. Paket berisi build pratinjau statis, tidak berisi fixture peluncuran. Launcher dan lockfile diperiksa, serta perintah Node/npm yang dipanggil berhasil di Linux. Eksekusi langsung file .bat pada Windows belum diuji. Belum ada pengujian perangkat fisik, pengiriman WhatsApp, peluncuran publik atau pengukuran dari pengunjung.

Pemeriksaan tambahan pada fixture peluncuran memverifikasi subjudul, daftar, tabel, tautan HTTPS, penghapusan URL gambar eksternal, serta pemisahan unggahan yang diizinkan dari gambar yang tidak dipakai.
