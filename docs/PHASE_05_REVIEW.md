# Tinjauan Phase 05

Keystatic lokal mengelola konten website Astro tanpa mengubah tata letak utama yang telah disetujui. Koleksi harga OTR memasok beranda, detail kendaraan, daftar harga terfilter, dan simulator. Pembaruan CMS terlihat saat pratinjau dimuat ulang. Setelah perubahan disetujui, buat build baru untuk memperbarui keempat halaman sekaligus.

## Lihat dan uji

- **Open Full Website** membuka website dengan konten utama. Ketika belum ada harga terverifikasi, simulator menerima harga asumsi. Draf WhatsApp dapat dilihat dan disalin sebelum nomor resmi tersedia.
- **Coba daftar harga OTR** membuka data demonstrasi terpisah. Masukkan Fronx GX, pilih Otomatis dan Wilayah Demo A, lalu klik Simulasikan. Harga contoh Rp 210.000.000 terisi otomatis.
- Isi uang muka Rp 50.000.000, tenor 36 bulan dan bunga asumsi 12%. Periksa Rp 5.314.290 per bulan, pokok Rp 160.000.000, bunga Rp 31.314.425, serta total pembayaran Rp 241.314.425. Buka draf WhatsApp untuk melihat rincian skenario. Contoh ini tidak memakai bunga resmi.
- Bukti pengeditan menunjukkan perubahan harga contoh dari Rp 200.000.000 menjadi Rp 210.000.000, unggah dan ganti gambar, promosi, artikel, serta pengaturan bisnis.
- Unduh ZIP untuk menjalankan CMS di Windows. Build di dalam ZIP adalah pratinjau statis. Contoh sintetis hanya muncul di galeri dan fixture pengujian.

CMS dan API tulis hanya berjalan pada loopback. Galeri tidak menjalankan editor. Peluncuran publik masih menunggu verifikasi bisnis, materi, dan domain. Phase 06 menunggu tinjauan.
