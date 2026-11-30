import { collection, config, fields, singleton } from '@keystatic/core';

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const text = (label: string, isRequired = false, multiline = false, description?: string) =>
  fields.text({ label, validation: { isRequired }, multiline, description });
const id = (label: string, isRequired = false, description?: string) => fields.text({
  label, description, validation: { isRequired, pattern: { regex: isRequired ? slugPattern : /^(?:[a-z0-9]+(?:-[a-z0-9]+)*)?$/, message: 'Gunakan huruf kecil, angka, dan tanda hubung.' } },
});
const date = (label: string) => fields.date({ label });
const money = fields.number({ label: 'Harga OTR (Rp)', step: 1, validation: { min: 1, max: 10_000_000_000, step: true } });
const yes = (label: string, defaultValue = false) => fields.checkbox({ label, defaultValue });
const statuses = [
  { label: 'Draf · hanya pratinjau', value: 'draft' },
  { label: 'Tinjauan internal', value: 'review' },
  { label: 'Terverifikasi · siap terbit', value: 'verified' },
] as const;
const state = (price = false) => fields.select({
  label: 'Status publikasi dan verifikasi', options: price ? [statuses[0], statuses[2]] : statuses, defaultValue: 'draft',
  description: 'Pilih Terverifikasi setelah mengecek data, sumber, dan izin publikasi. Simpan dan buka pratinjau sebelum membuat build publik.',
});
const source = (label: string, required = false) => fields.object({
  url: fields.url({ label: 'URL referensi', validation: { isRequired: required } }),
  checked: fields.date({ label: 'Tanggal pemeriksaan', validation: { isRequired: required } }),
  label: text('Nama referensi', required),
}, { label });
const media = (group: string, label: string) => fields.object({
  upload: fields.image({
    label: 'Unggah atau ganti gambar', directory: `public/media/editor/${group}`, publicPath: `/media/editor/${group}/`,
    description: 'Gunakan WebP, JPEG, PNG atau AVIF. Gambar baru menggantikan referensi lama.',
  }),
  src: text('Jalur gambar lama', false, false, 'Dipertahankan untuk foto yang belum diganti. Kosongkan bila tidak diperlukan.'),
  mobileSrc: text('Jalur alternatif untuk ponsel', false, false, 'Opsional. Jika diganti lewat unggahan, versi baru dipakai pada semua ukuran.'),
  alt: text('Teks alternatif'), caption: text('Keterangan gambar'), credit: text('Sumber atau kredit gambar'),
  width: fields.number({ label: 'Lebar asli (piksel)', validation: { min: 1, max: 10000, step: true }, step: 1 }),
  height: fields.number({ label: 'Tinggi asli (piksel)', validation: { min: 1, max: 10000, step: true }, step: 1 }),
  rights: fields.select({
    label: 'Izin publikasi', defaultValue: 'reference',
    options: [{ label: 'Referensi · hanya pratinjau', value: 'reference' }, { label: 'Izin dikonfirmasi', value: 'approved' }],
  }),
}, { label, description: 'Isi teks alternatif, lebar, dan tinggi saat memilih gambar. Konfirmasi hak penggunaan sebelum membangun situs publik.' });
const relate = (label: string, collection: 'vehicles' | 'articles' | 'promotions', isRequired = false) =>
  fields.relationship({ label, collection, validation: { isRequired } });
const related = (label: string, collection: 'vehicles' | 'articles' | 'promotions') => fields.array(relate('Pilih', collection, true), { label, itemLabel: props => props.value ?? 'Pilih' });
const strings = (label: string) => fields.array(text('Isi', true), { label, itemLabel: props => props.value });
const facts = (label: string) => fields.array(fields.object({ label: text('Nama', true), value: text('Nilai', true) }), { label, itemLabel: props => props.fields.label.value });
const message = text('Pesan awal WhatsApp', false, true, 'Opsional. Pengunjung dapat mengubah pesan sebelum membuka WhatsApp.');
const seoFields = { seoTitle: text('Judul SEO'), metaDescription: text('Deskripsi meta', false, true) };
const home = '/';

export default config({
  storage: { kind: 'local' },
  ui: {
    brand: { name: 'Suzuki · Buana Indomobil Trada' },
    navigation: {
      'Katalog dan penjualan': ['vehicles', 'prices', 'promotions'],
      'Redaksi': ['articles'],
      'Identitas dan situs': ['profile', 'business', 'homepage', 'seo'],
    },
  },
  collections: {
    vehicles: collection({
      label: 'Kendaraan', path: 'src/content/vehicles/*', slugField: 'name', format: 'json',
      previewUrl: '/mobil/{slug}/', columns: ['name', 'status', 'category'],
      schema: {
        name: fields.slug({ name: { label: 'Nama model', validation: { isRequired: true } }, slug: { label: 'Slug URL' } }),
        status: state(), category: text('Kategori', true), description: text('Ringkasan', true, true), overview: text('Deskripsi lengkap', true, true),
        featured: yes('Tampilkan sebagai model pilihan'),
        priority: fields.number({ label: 'Urutan katalog', validation: { min: 0, step: true }, step: 1 }),
        availability: text('Keterangan ketersediaan', false, true),
        source: source('Sumber model', true), specSource: source('Sumber spesifikasi'),
        hero: media('vehicles', 'Foto utama'),
        exterior: fields.array(media('vehicles', 'Foto'), { label: 'Foto eksterior' }),
        interior: fields.array(media('vehicles', 'Foto'), { label: 'Foto interior' }),
        specifications: facts('Spesifikasi'),
        variants: fields.array(fields.object({
          id: id('ID tipe', true, 'Digunakan dalam harga OTR. Jangan ganti ID yang sudah dipakai.'), name: text('Nama tipe', true),
          transmission: text('Transmisi', true, false, 'Gunakan contoh penamaan konsisten: Manual atau Otomatis.'),
          features: facts('Fitur tipe'), source: source('Sumber tipe', true),
        }), { label: 'Tipe dan transmisi', slugField: 'id', itemLabel: props => props.fields.name.value }),
        colours: fields.array(fields.object({ name: text('Warna', true), variantIds: strings('ID tipe yang tersedia'), source: source('Sumber warna', true) }),
          { label: 'Pilihan warna', itemLabel: props => props.fields.name.value }),
        brochure: fields.object({
          label: text('Judul brosur'), url: text('Jalur brosur lama'),
          upload: fields.file({ label: 'Unggah brosur PDF', directory: 'public/media/editor/brochures', publicPath: '/media/editor/brochures/' }),
          authorized: yes('Izin publikasi brosur dikonfirmasi'), source: source('Sumber brosur'),
        }, { label: 'Brosur' }),
        relatedArticles: related('Artikel terkait', 'articles'), ...seoFields, inquiry: message,
      },
    }),
    prices: collection({
      label: 'Harga OTR', path: 'src/content/prices/*', slugField: 'label', previewUrl: '/harga/', format: 'json',
      columns: ['label', 'vehicleId', 'region', 'status', 'idr'],
      schema: {
        label: fields.slug({ name: { label: 'Nama entri', validation: { isRequired: true } }, slug: { label: 'ID entri' } }),
        status: state(true), vehicleId: relate('Model', 'vehicles', true),
        variantId: id('ID tipe kendaraan', false, 'Salin ID dari Kendaraan → Tipe dan transmisi. Transmisi diambil otomatis dari tipe.'),
        region: text('Wilayah registrasi OTR'), idr: money, effective: date('Berlaku sejak (WIB)'), expires: date('Berlaku sampai (WIB, opsional)'),
        source: source('Sumber harga'), terms: text('Catatan dan ketentuan', false, true),
      },
    }),
    promotions: collection({
      label: 'Promosi', path: 'src/content/promotions/*', slugField: 'title', format: 'json', previewUrl: '/promo/{slug}/', columns: ['title', 'status', 'expires'],
      schema: {
        title: fields.slug({ name: { label: 'Judul kampanye', validation: { isRequired: true } }, slug: { label: 'Slug URL' } }),
        status: state(), description: text('Deskripsi', true, true), artwork: media('promotions', 'Gambar kampanye'),
        vehicleIds: related('Model dalam promosi', 'vehicles'), starts: date('Mulai (WIB)'), expires: date('Berakhir (WIB, inklusif)'),
        terms: strings('Syarat dan ketentuan'), source: source('Sumber kampanye dan tanggal verifikasi'), inquiry: message,
      },
    }),
    articles: collection({
      label: 'Artikel', path: 'src/content/articles/*', slugField: 'title', format: 'json',
      previewUrl: '/artikel/{slug}/', columns: ['title', 'status', 'published'], entryLayout: 'content',
      schema: {
        title: fields.slug({ name: { label: 'Judul artikel', validation: { isRequired: true } }, slug: { label: 'Slug URL' } }),
        status: state(), category: text('Kategori', true), description: text('Ringkasan', true, true), author: text('Penulis'),
        published: date('Tanggal terbit (WIB)'), updated: date('Tanggal revisi (WIB)'),
        richBody: fields.markdoc.inline({
          label: 'Isi artikel', description: 'Gunakan H2 atau H3 untuk subjudul. Tambahkan daftar, tabel, tautan atau foto melalui editor.',
          options: { heading: [2, 3, 4], table: true, image: {
            directory: 'public/media/editor/article-inline', publicPath: '/media/editor/article-inline/',
            schema: { alt: text('Teks alternatif', true), title: text('Keterangan') },
            transformFilename: name => name.toLowerCase().replace(/[^a-z0-9.-]+/g, '-'),
          } },
        }),
        inlineApproved: yes('Izin semua gambar di dalam isi dikonfirmasi'),
        cover: media('articles', 'Foto sampul'), social: media('articles', 'Gambar berbagi'),
        ...seoFields, relatedVehicles: related('Model terkait', 'vehicles'), relatedArticles: related('Artikel terkait', 'articles'),
        sources: fields.array(source('Referensi', true), { label: 'Sumber artikel' }), inquiry: message,
      },
    }),
  },
  singletons: {
    profile: singleton({
      label: 'Profil Sales Head', path: 'src/content/settings/profile', format: 'json', previewUrl: '/tentang/',
      schema: {
        visible: yes('Tampilkan profil'), name: text('Nama profesional'), title: text('Jabatan'),
        introduction: text('Biografi', false, true), experience: text('Pengalaman terverifikasi', false, true),
        contact: text('Informasi kontak profesional'), portrait: media('profile', 'Potret profesional'),
        source: source('Sumber, persetujuan dan izin penggunaan'),
      },
    }),
    business: singleton({
      label: 'Informasi bisnis', path: 'src/content/business/site', format: 'json', previewUrl: '/kontak/',
      schema: {
        displayName: text('Nama bisnis untuk publik', true), dealerName: text('Nama singkat dalam navigasi', true),
        contactLabel: text('Label tombol WhatsApp', true),
        publicationAuthorized: yes('Izin identitas bisnis dikonfirmasi'), authorizationSource: source('Bukti izin identitas'),
        branding: fields.object({ emblem: media('business', 'Emblem Suzuki'), dealershipMark: media('business', 'Logo dealer') }, { label: 'Identitas visual' }),
        showroom: fields.object({
          name: text('Nama showroom'), address: text('Alamat', false, true), hours: strings('Jam buka (WIB)'),
          mapUrl: fields.url({ label: 'Tautan Google Maps' }), phone: text('Telepon showroom'), source: source('Verifikasi showroom'),
        }, { label: 'Showroom' }),
        serviceAreas: fields.array(fields.object({ name: text('Wilayah penjualan', true), source: source('Sumber cakupan', true) }),
          { label: 'Cakupan penjualan terverifikasi', itemLabel: props => props.fields.name.value }),
        socials: fields.array(fields.object({ label: text('Nama akun', true), url: fields.url({ label: 'Tautan', validation: { isRequired: true } }), source: source('Sumber akun', true) }),
          { label: 'Media sosial terverifikasi', itemLabel: props => props.fields.label.value }),
        whatsapp: fields.object({
          number: fields.text({ label: 'Nomor WhatsApp Business', description: 'Gunakan format internasional tanpa tanda tambah atau spasi.',
            validation: { pattern: { regex: /^(?:[1-9]\d{7,14})?$/, message: 'Gunakan 8–15 digit tanpa tanda tambah.' } } }),
          verified: yes('Nomor telah diverifikasi'), source: source('Sumber verifikasi nomor'),
        }, { label: 'Kontak WhatsApp' }),
      },
    }),
    homepage: singleton({
      label: 'Beranda', path: 'src/content/settings/homepage', format: 'json', previewUrl: home,
      schema: {
        headline: text('Judul utama', true), description: text('Kalimat pendukung', true, true), caption: text('Keterangan foto'),
        primaryCta: text('Label tombol katalog', true), secondaryCta: text('Label tautan harga', true), contactCta: text('Label konsultasi', true),
        desktop: media('homepage', 'Foto desktop'), mobile: media('homepage', 'Foto ponsel'),
        featuredVehicles: related('Model pilihan', 'vehicles'), featuredPromotion: relate('Promo pilihan', 'promotions'),
        featuredArticles: related('Artikel pilihan', 'articles'),
        sections: fields.object({
          catalogue: yes('Katalog', true), funding: yes('Harga dan pembiayaan', true), promotions: yes('Promosi', true),
          profile: yes('Profil', true), process: yes('Proses pembelian', true), articles: yes('Artikel', true),
          faq: yes('Tanya jawab', true), contact: yes('Kontak', true),
        }, { label: 'Bagian yang ditampilkan' }),
      },
    }),
    seo: singleton({
      label: 'SEO global', path: 'src/content/settings/seo', format: 'json', previewUrl: home,
      schema: {
        title: text('Judul situs'), description: text('Deskripsi situs', false, true), domain: fields.url({ label: 'Domain kanonis HTTPS' }),
        social: media('seo', 'Gambar berbagi default'), index: yes('Izinkan pengindeksan pada build peluncuran', true),
        analytics: fields.object({ provider: text('Nama penyedia'), measurementId: text('ID pengukuran') },
          { label: 'Analitik (disimpan untuk konfigurasi kelak)', description: 'Bidang ini tidak memuat skrip eksternal.' }),
      },
    }),
  },
});
