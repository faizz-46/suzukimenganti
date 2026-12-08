# Model konten Phase 05

Keystatic mengedit berkas JSON. Astro memvalidasi berkas yang sama melalui koleksi konten dan menyajikannya melalui template Phase 04. Slug berasal dari nama berkas dan dipakai oleh relasi dan URL.

| Koleksi atau pengaturan | Berkas dan tanggung jawab |
| --- | --- |
| Kendaraan | `src/content/vehicles/*.json`. Status, spesifikasi, foto, sumber, tipe dengan ID stabil, transmisi, warna, brosur, ketersediaan, model pilihan, relasi artikel, SEO dan pesan WhatsApp. |
| Harga OTR | `src/content/prices/*.json`. Relasi model, ID tipe, wilayah registrasi, rupiah bulat, tanggal berlaku/akhir, status, sumber dan ketentuan. |
| Artikel | `src/content/articles/*.json`. Judul, ringkasan, status, tanggal, penulis, sumber, Markdoc, sampul dan gambar berbagi, relasi, SEO serta pesan WhatsApp. |
| Promosi | `src/content/promotions/*.json`. Judul, isi, gambar, model terkait, status, masa berlaku, syarat, sumber dan pesan WhatsApp. |
| Profil | `src/content/settings/profile.json`. Visibilitas, identitas, biografi, pengalaman, kontak profesional, potret dan persetujuan. |
| Bisnis | `src/content/business/site.json`. Identitas, izin, logo, showroom, jam, telepon, peta, wilayah, akun sosial dan WhatsApp Business. |
| Beranda | `src/content/settings/homepage.json`. Judul hero, foto desktop dan seluler, teks tombol, pilihan konten dan visibilitas bagian. |
| SEO | `src/content/settings/seo.json`. Judul, deskripsi, domain kanonis, gambar berbagi, izin indeks dan data konfigurasi analitik. Bidang analitik tidak menjalankan skrip atau mengirim data. |

## Harga dan tanggal

Transmisi diturunkan dari tipe kendaraan. Untuk data lama, nilai transmisi yang tersimpan harus cocok dengan tipe jika masih ada. Harga terverifikasi memerlukan model terverifikasi, tipe nyata, nominal, wilayah, periode yang sah, dan bukti. Untuk setiap model, tipe dan wilayah, harga pada tanggal efektif terbaru yang sedang berlaku digunakan. Tanggal awal dan akhir bersifat inklusif. Dua entri terverifikasi dengan kombinasi dan tanggal mulai sama akan menghentikan build. Simpan data yang belum lengkap sebagai draf.

Beranda, detail model, daftar harga, dan simulator memakai kumpulan harga yang sama. Beranda menampilkan harga awal dan menyebut wilayah serta tanggal. Simulator mengisi harga untuk kombinasi model, tipe, serta wilayah yang dipilih, lalu membolehkan asumsi manual. Simulator meneruskan skenario ke draf WhatsApp tanpa mengirimnya.

## Media dan status

Unggahan masuk ke `public/media/editor/`. Berkas referensi desain tetap terpisah di `public/media/review/`. Versi peluncuran menghapus folder referensi dan unggahan yang tidak dirujuk oleh halaman publik yang lolos validasi. Foto publik memerlukan izin dan teks alternatif. Markdoc dirender tanpa komponen eksekutabel dan membatasi alamat tautan serta gambar. Draf, promosi mendatang, dan harga di luar periode tidak aktif di website publik.

Admin menggunakan pilihan relasi Keystatic untuk model. Tipe adalah ID di dalam model, sehingga ditulis sebagai ID teks dan dicocokkan saat memuat situs. Gunakan tombol pratinjau setelah menyimpan untuk menangkap ketidaksesuaian sebelum build.
