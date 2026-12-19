# Panduan admin

Untuk tiga admin situs Suzuki | Buana Indomobil Trada. Alamat masuk: `https://admin.suzukipusatjatim.id/masuk/`.

## Masuk dan kata sandi

1. Buka `https://admin.suzukipusatjatim.id/masuk/`, isi email dan kata sandi.
2. Jika kata sandi sementara, sistem memaksa ganti di **Akun** → **Ganti kata sandi** (`/akun/sandi/`) sebelum menu lain.
3. **Keluar** ada di pojok kanan bilah menu.
4. Lupa kata sandi: minta admin lain di **Akun** menekan **Atur ulang kata sandi** (ada konfirmasi; kata sandi baru hanya tampil sekali).

## Menu

| Label | Isi |
|---|---|
| Ringkasan | Item yang perlu perhatian (draf, harga belum terverifikasi, promo hampir berakhir) |
| Mobil | Model, tipe, warna, spesifikasi, fitur, galeri |
| Kategori | Kategori katalog (mis. Mobil Penumpang) |
| Media | Unggah foto/PDF, hak pakai referensi vs disetujui |
| Harga OTR | Harga per tipe dan wilayah; subhalaman **Wilayah** untuk daftar wilayah OTR |
| Artikel | Artikel + kategori artikel + SEO |
| Promo | Kampanye dan model terkait |
| Pengaturan | Bisnis, beranda, profil Sales Head, SEO/domain/index |
| Akun | Daftar admin dan ganti kata sandi |

## Mobil

1. **Mobil →** buat atau buka model.
2. Isi nama, slug, kategori, ringkasan, status (Draf / Tinjauan / Terbit).
3. Tab tipe, warna, spesifikasi, fitur, dan galeri memakai data yang sama; simpan tiap formulir.
4. **Pratinjau** membuka halaman publik dengan `?pratinjau=1` (hanya saat sudah login dan tidak wajib ganti sandi).
5. Foto hero/galeri dipilih dari **Media**. Hanya media **disetujui** yang tampil untuk pengunjung tanpa pratinjau.

## Media

1. Unggah JPEG/PNG/WebP (diperkecil ke WebP di peramban) atau PDF brosur.
2. Isi teks alternatif. Pilih hak: **referensi** (hanya admin/pratinjau) atau **disetujui** (publik).
3. Jangan menandai disetujui tanpa izin foto dan identitas.

## Harga OTR

1. Atur nama wilayah di **Harga OTR → Wilayah** jika perlu.
2. Pilih model di **Harga OTR**.
3. Tambah baris: tipe, wilayah, nominal IDR, tanggal berlaku, status **Draf** atau **Terverifikasi**.
4. Harga terverifikasi yang bentrok periode ditolak.
5. Publik hanya melihat harga terverifikasi yang berlaku (WIB).

## Artikel

1. Tulis judul, ringkasan, isi (editor kaya teks), kategori, tanggal terbit.
2. Panel SEO: judul dan deskripsi meta.
3. Tautkan model terkait bila relevan.
4. Pilih **Bahasa** (Indonesia, English, Basa Jawa). Untuk terjemahan, pilih artikel asli berbahasa Indonesia di **Terjemahan dari**; satu artikel asli hanya punya satu terjemahan per bahasa dan slug harus unik di semua bahasa.
5. Pratinjau sebelum **Terbit**. Terjemahan Basa Jawa sebaiknya dibaca penutur asli sebelum terbit. Isi nama penulis dan tanggal terbit agar data terstruktur artikel aktif.

## Promo

1. Buat promo, masa berlaku, artwork, model terkait, status.
2. Pratinjau lalu terbitkan saat klaim sudah diverifikasi.

## Pengaturan

- **Bisnis:** nama tampilan, alamat, jam, WhatsApp, branding.
- **Beranda:** headline, CTA, foto hero desktop/mobile, model unggulan.
  - **Model pilihan:** paling banyak 3 mobil, hanya yang sudah terbit. Jika dikosongkan, beranda memakai mobil bertanda "unggulan" di editor mobil.
  - **Foto:** hanya foto berstatus "Disetujui" yang tampil. Pilihan bawaan saat mengunggah adalah "Referensi", jadi ubah dulu sebelum mengunggah.
- **Profil:** Sales Head (nama, jabatan, foto, pengantar).
- **SEO global:** domain kanonik HTTPS dan centang **Izinkan Google mengindeks situs**. Jangan menyalakan indeks sebelum konten siap.

## Pratinjau dan terbit

- Pratinjau menampilkan draf dan foto referensi; pengunjung biasa tidak melihatnya.
- Status **Terbit** + tanggal yang sudah lewat (untuk artikel) membuat konten publik.
- Setelah mengubah konten publik, cache tepi diperbarui lewat versi konten otomatis.
