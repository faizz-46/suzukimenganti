# Panduan CMS Suzuki

## Mulai di Windows

1. Instal [Node.js 24 LTS](https://nodejs.org/en/download) beserta npm. Tutup dan buka kembali terminal jika perintah belum dikenali.
2. Ekstrak ZIP ke folder yang dapat Anda edit, misalnya `Documents\Suzuki`. Buka folder hasil ekstraksi.
3. Klik dua kali `SETUP_CMS.bat`. Instalasi pertama mengunduh dependensi yang tercatat di `package-lock.json`.
4. Jalankan `START_CMS.bat` dan buka [Keystatic](http://127.0.0.1:4321/keystatic/). Jika tab terbuka sebelum server siap, muat ulang halaman. Biarkan terminal berjalan.
5. Buka [pratinjau lokal](http://127.0.0.1:4321/). Keluar dengan Ctrl+C di terminal. Untuk mengganti port, gunakan `npm run cms -- 4323` dan buka port yang tercetak.

Pada macOS dan Linux jalankan `npm ci`, lalu `npm run cms`. Keystatic menyimpan perubahan ke folder proyek ini. Tidak perlu akun, server jarak jauh, atau database. Antarmuka bawaan menggunakan bahasa Inggris untuk navigasi dan perintah seperti **Create**, **Save**, dan **Preview**. Nama dan petunjuk kolom menggunakan bahasa Indonesia.

## Alur sehari-hari

- **Artikel.** Buat artikel, simpan sebagai draf, lalu buka **Preview**. Isi judul, ringkasan, kategori, dan isi. Gunakan H2–H4, daftar, tabel, tautan, dan gambar. Pilih model atau artikel terkait. Sebelum menandai terverifikasi, isi penulis, tanggal, dan sumber yang dapat diperiksa.
- **Foto dan brosur.** Pilih **Unggah atau ganti gambar**. Isi teks alternatif dan ukuran piksel asli. Jika ukuran berubah saat mengganti foto, perbarui kolom lebar dan tinggi. Isi kredit atau keterangan kalau relevan. Simpan sebagai referensi hingga izin didokumentasikan. Untuk gambar di dalam naskah, gunakan menu **Image** dan isi teks alternatif. Konfirmasi izin semua gambar isi dengan kotak khusus. PDF memerlukan sumber dan izin.
- **Kendaraan.** Verifikasi model, tipe, transmisi, warna dan sumber. ID tipe seperti `gx-at` dipakai oleh harga. Pertahankan ID dan slug yang sudah dirujuk. Keterangan ketersediaan adalah teks editorial, bukan stok langsung.
- **Harga OTR.** Mulai dari entri draf atau buat entri baru. Pilih model, salin ID tipe dari koleksi kendaraan, lalu isi wilayah registrasi dan harga rupiah bulat. Masukkan tanggal efektif, tanggal akhir opsional, sumber, tanggal pemeriksaan, dan catatan. Untuk satu tipe di dua wilayah, buat dua entri. Variasi penulisan wilayah bisa membuat filter tampak ganda. Pastikan ejaannya sama.
- **Promo.** Isi tanggal mulai, akhir, model, syarat dan sumber. Simpan draf hingga informasi dan materi disetujui. Batas tanggal dihitung dalam WIB (Asia/Jakarta).
- **Identitas dan situs.** Kelola profil, bisnis, beranda, dan SEO secara terpisah. Isi WhatsApp Business dengan kode negara dan tanpa tanda tambah. Nomor hanya dipakai ketika ditandai terverifikasi dan memiliki sumber. Cek kontak, cakupan, logo dan izin potret sebelum menandainya siap.
- **Pratinjau.** Simpan terlebih dahulu lalu klik **Preview** atau muat ulang halaman terkait. Jika validasi situs menampilkan masalah, perbaiki kolom yang disebutkan. Hindari mengganti slug atau menghapus model yang sudah digunakan sebelum mengubah relasi.

## Periksa dua fitur harga

Di daftar harga, coba cari nama model atau tipe lalu kombinasikan filter transmisi dan wilayah. Pada baris yang cocok, pilih **Simulasikan**. Periksa model, tipe, wilayah, dan harga yang diisi otomatis. Masukkan uang muka, tenor dan bunga sesuai asumsi. Total angsuran mencakup pokok dan bunga. Total pembayaran menambahkan uang muka. Jika belum ada harga OTR, isi asumsi manual. Klik **Tanya pembiayaan** dan periksa draf pesan sebelum membuka WhatsApp.

`BUILD_WEBSITE.bat` membangun pratinjau statis di `dist/`. Gunakan perintah peluncuran pada panduan publikasi setelah data lengkap. Perintah membangun berkas di komputer Anda.
