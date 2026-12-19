/** Languages: Indonesian is primary and unprefixed; English and Javanese live under /en/ and /jv/. */
export const LANGS = ['id', 'en', 'jv'] as const;
export type Lang = (typeof LANGS)[number];
export type AltLang = 'en' | 'jv';

export const isLang = (v: unknown): v is Lang => LANGS.includes(v as Lang);
export const isAltLang = (v: unknown): v is AltLang => v === 'en' || v === 'jv';

/** BCP 47 tags for Intl date formatting. */
export const DATE_LOCALE: Record<Lang, string> = { id: 'id-ID', en: 'en-GB', jv: 'jv-ID' };

export const OG_LOCALE: Record<Lang, string> = { id: 'id_ID', en: 'en_US', jv: 'jv_ID' };

export const langPath = (lang: Lang, path: string): string => (lang === 'id' ? path : `/${lang}${path}`);

export type Alt = { lang: Lang; path: string };

type GroupItem = { id: number; slug: string; lang: Lang; translationOf: number | null; status: string; live: boolean };

/** For each article, its live translation group (itself included) as hreflang alternates; non-live items get none. */
export function alternatesFor(items: GroupItem[]): Map<number, Alt[]> {
  const groups = new Map<number, GroupItem[]>();
  for (const item of items) {
    const root = item.translationOf ?? item.id;
    groups.set(root, [...(groups.get(root) ?? []), item]);
  }
  const out = new Map<number, Alt[]>();
  for (const members of groups.values()) {
    const alts = members.filter(m => m.live)
      .sort((a, b) => LANGS.indexOf(a.lang) - LANGS.indexOf(b.lang))
      .map(m => ({ lang: m.lang, path: langPath(m.lang, `/artikel/${m.slug}/`) }));
    for (const m of members) out.set(m.id, m.live ? alts : []);
  }
  return out;
}

export interface Ui {
  skip: string; menu: string; mainNav: string; footerNav: string; breadcrumbs: string;
  home: string; cars: string; articles: string; contact: string; privacy: string; chat: string;
  switchLabel: string; langName: string; tocTitle: string; sources: string; relatedModels: string;
  relatedArticles: string; updated: string; readMore: string; draftNote: string;
  dialogTitle: string; dialogHint: string; dialogNoWa: string; dialogMessage: string; dialogCopy: string;
  dialogOpen: string; dialogClose: string; copied: string; copyFallback: string; ctaTitle: string; ctaText: string; noArticles: string;
}

export const UI: Record<Lang, Ui> = {
  id: {
    skip: 'Lewati ke konten', menu: 'Menu', mainNav: 'Navigasi utama', footerNav: 'Navigasi kaki halaman',
    breadcrumbs: 'Jejak navigasi', home: 'Beranda', cars: 'Mobil', articles: 'Artikel', contact: 'Kontak',
    privacy: 'Privasi', chat: 'Konsultasi WhatsApp', switchLabel: 'Pilih bahasa', langName: 'Indonesia',
    tocTitle: 'Daftar isi', sources: 'Sumber', relatedModels: 'Model yang bisa dipertimbangkan',
    relatedArticles: 'Artikel terkait', updated: 'Diperbarui', readMore: 'Baca artikel',
    draftNote: 'Draf tinjauan. Penulis dan tanggal publikasi menunggu persetujuan.',
    dialogTitle: 'Siapkan pesan Anda', dialogHint: 'Periksa atau ubah pesan sebelum membuka WhatsApp.',
    dialogNoWa: 'Nomor WhatsApp Business menunggu verifikasi. Anda dapat mengubah dan menyalin draf ini.',
    dialogMessage: 'Pesan', dialogCopy: 'Salin pesan', dialogOpen: 'Buka WhatsApp', dialogClose: 'Tutup',
    copied: 'Pesan disalin.', copyFallback: 'Pesan dipilih. Gunakan perintah salin di perangkat Anda.',
    ctaTitle: 'Bahas pilihan Anda.', ctaText: 'Siapkan pertanyaan tentang tipe, harga OTR, atau pembiayaan.',
    noArticles: 'Artikel sedang disiapkan.',
  },
  en: {
    skip: 'Skip to content', menu: 'Menu', mainNav: 'Main navigation', footerNav: 'Footer navigation',
    breadcrumbs: 'Breadcrumb', home: 'Home', cars: 'Cars', articles: 'Articles', contact: 'Contact',
    privacy: 'Privacy', chat: 'Chat on WhatsApp', switchLabel: 'Choose language', langName: 'English',
    tocTitle: 'Contents', sources: 'Sources', relatedModels: 'Models worth considering',
    relatedArticles: 'Related articles', updated: 'Updated', readMore: 'Read article',
    draftNote: 'Review draft. Author and publication date are awaiting approval.',
    dialogTitle: 'Prepare your message', dialogHint: 'Check or edit the message before opening WhatsApp.',
    dialogNoWa: 'The WhatsApp Business number is awaiting verification. You can edit and copy this draft.',
    dialogMessage: 'Message', dialogCopy: 'Copy message', dialogOpen: 'Open WhatsApp', dialogClose: 'Close',
    copied: 'Message copied.', copyFallback: 'Message selected. Use your device\'s copy command.',
    ctaTitle: 'Talk through your options.', ctaText: 'Prepare your questions about trims, on-the-road prices or financing.',
    noArticles: 'Articles are being prepared.',
  },
  jv: {
    skip: 'Langsung menyang isi', menu: 'Menu', mainNav: 'Navigasi utama', footerNav: 'Navigasi footer',
    breadcrumbs: 'Jejak kaca', home: 'Ngarep', cars: 'Mobil', articles: 'Artikel', contact: 'Kontak',
    privacy: 'Privasi', chat: 'Konsultasi WhatsApp', switchLabel: 'Pilih basa', langName: 'Basa Jawa',
    tocTitle: 'Isi artikel', sources: 'Sumber', relatedModels: 'Model sing bisa dipertimbangake',
    relatedArticles: 'Artikel sing gegandhengan', updated: 'Dianyari', readMore: 'Waca artikel',
    draftNote: 'Draf tinjauan. Penulis lan tanggal terbit isih ngenteni persetujuan.',
    dialogTitle: 'Cepakake pesen panjenengan', dialogHint: 'Priksa utawa owahi pesen sadurunge mbukak WhatsApp.',
    dialogNoWa: 'Nomer WhatsApp Business isih ngenteni verifikasi. Panjenengan bisa ngowahi lan nyalin draf iki.',
    dialogMessage: 'Pesen', dialogCopy: 'Salin pesen', dialogOpen: 'Buka WhatsApp', dialogClose: 'Tutup',
    copied: 'Pesen wis disalin.', copyFallback: 'Pesen wis dipilih. Gunakna perintah salin ing piranti panjenengan.',
    ctaTitle: 'Rembugan pilihan panjenengan.', ctaText: 'Cepakake pitakon babagan tipe, rega OTR, utawa pembiayaan.',
    noArticles: 'Artikel lagi disiapake.',
  },
};

type Step = { title: string; text: string; href: '/kontak/' | '/simulasi-kredit/'; cta: string };

export const HOME: Record<AltLang, {
  title: string; description: string; headline: string; intro: string; stepsTitle: string; steps: Step[];
  faqTitle: string; faqs: [string, string][]; articlesTitle: string; carsTitle: string; carsNote: string;
}> = {
  en: {
    title: 'Suzuki cars and buying consultation in Menganti, Gresik',
    description: 'Explore Suzuki cars, price guidance and financing tips, and talk to the sales team at Buana Indomobil Trada in Menganti, Gresik.',
    headline: 'Find the right Suzuki, with a clear conversation first.',
    intro: 'Compare models, ask about on-the-road (OTR) prices for your registration area and plan a showroom visit in Menganti, Gresik.',
    stepsTitle: 'How buying works here',
    steps: [
      { title: 'Tell us what you need', text: 'Share how you will use the car, your registration area and the models you are considering.', href: '/kontak/', cta: 'Contact us' },
      { title: 'Compare trims and costs', text: 'Review the options, OTR prices and financing components before you choose.', href: '/simulasi-kredit/', cta: 'Credit simulation (Indonesian)' },
      { title: 'Decide the next step', text: 'Confirm availability and ask about a test drive before you visit.', href: '/kontak/', cta: 'Visit information' },
    ],
    faqTitle: 'Common questions',
    faqs: [
      ['What should I prepare to ask about a price?', 'Name the model, trim and registration area so the right OTR price can be checked.'],
      ['How do I ask about monthly instalments?', 'Prepare a down payment range and loan term. Ask for a breakdown of instalments, insurance and other fees before deciding.'],
      ['Can I ask for a test drive?', 'Tell us the model and the time you prefer. The schedule, location and unit need to be confirmed first.'],
      ['How do I check whether a unit is available?', 'Mention the model, trim and colour when you consult, so availability can be checked.'],
    ],
    articlesTitle: 'Buying guides', carsTitle: 'Models to consider',
    carsNote: 'Model pages are in Indonesian.',
  },
  jv: {
    title: 'Mobil Suzuki lan konsultasi tuku ing Menganti, Gresik',
    description: 'Deleng mobil Suzuki, pandhuan rega lan pembiayaan, lan rembugan karo tim penjualan Buana Indomobil Trada ing Menganti, Gresik.',
    headline: 'Golek Suzuki sing cocog, diwiwiti saka rembugan sing cetha.',
    intro: 'Bandhingna model, takon rega OTR kanggo wilayah registrasi panjenengan, lan rencanakna rawuh menyang showroom ing Menganti, Gresik.',
    stepsTitle: 'Carane tuku ing kene',
    steps: [
      { title: 'Critakna kabutuhan panjenengan', text: 'Aturna kanggo apa mobile dienggo, wilayah registrasi, lan model sing lagi dipikirake.', href: '/kontak/', cta: 'Hubungi kami' },
      { title: 'Bandhingna tipe lan biaya', text: 'Priksa pilihan tipe, rega OTR, lan komponen pembiayaan sadurunge milih.', href: '/simulasi-kredit/', cta: 'Simulasi kredit (basa Indonesia)' },
      { title: 'Temtokna langkah candhake', text: 'Pesthekake stok unit lan takon jadwal test drive sadurunge rawuh.', href: '/kontak/', cta: 'Informasi kunjungan' },
    ],
    faqTitle: 'Pitakon sing kerep diajokake',
    faqs: [
      ['Apa sing kudu disiapake kanggo takon rega?', 'Sebutna model, tipe, lan wilayah registrasi supaya rega OTR sing cocog bisa dipriksa.'],
      ['Piye carane takon cicilan?', 'Cepakna kira-kira DP lan tenor. Njaluk rincian angsuran, asuransi, lan biaya liyane sadurunge mutusake.'],
      ['Apa kula bisa njaluk test drive?', 'Sebutna model lan wektu sing dikarepake. Jadwal, panggonan, lan unit kudu dikonfirmasi disik.'],
      ['Piye carane ngerti unit isih ana?', 'Sebutna model, tipe, lan warna nalika konsultasi supaya stok bisa dipriksa.'],
    ],
    articlesTitle: 'Pandhuan tuku', carsTitle: 'Model sing bisa dipertimbangake',
    carsNote: 'Kaca model nganggo basa Indonesia.',
  },
};

export const CONTACT: Record<AltLang, {
  title: string; description: string; heading: string; intro: string; visitTitle: string; hoursTitle: string;
  mapCta: string; areasTitle: string; askTitle: string; askText: string; testDrive: string; price: string;
}> = {
  en: {
    title: 'Contact and showroom location', description: 'Ask about models, OTR prices and plan your Suzuki showroom visit in Menganti, Gresik.',
    heading: 'Get in touch', intro: 'Have the model, registration area or preferred time ready before you contact the sales team.',
    visitTitle: 'Plan your visit', hoursTitle: 'Visiting hours', mapCta: 'View map and directions',
    areasTitle: 'Sales areas', askTitle: 'What would you like to ask?',
    askText: 'You can review the message before opening it in WhatsApp.',
    testDrive: 'Ask about a test drive', price: 'Ask for the OTR price',
  },
  jv: {
    title: 'Kontak lan lokasi showroom', description: 'Takon model, rega OTR, lan rencanakna rawuh menyang showroom Suzuki ing Menganti, Gresik.',
    heading: 'Hubungi kami', intro: 'Cepakna model, wilayah registrasi, utawa wektu sing dikarepake sadurunge ngubungi tim penjualan.',
    visitTitle: 'Rencana rawuh', hoursTitle: 'Jam kunjungan', mapCta: 'Deleng peta lan dalan',
    areasTitle: 'Wilayah penjualan', askTitle: 'Panjenengan arep takon apa?',
    askText: 'Panjenengan bisa mriksa pesen sadurunge dibukak ing WhatsApp.',
    testDrive: 'Takon jadwal test drive', price: 'Takon rega OTR',
  },
};

export const ARTICLES_PAGE: Record<AltLang, { title: string; description: string; eyebrow: string; heading: string; intro: string }> = {
  en: {
    title: 'Articles and buying guides', description: 'Learn how to check OTR prices, compare car loans and prepare for a test drive.',
    eyebrow: 'Buying guides', heading: 'Car buying articles',
    intro: 'Reading to help you prepare questions and compare vehicle options.',
  },
  jv: {
    title: 'Artikel lan pandhuan tuku', description: 'Sinau carane mriksa rega OTR, mbandhingake kredit, lan nyepakake test drive.',
    eyebrow: 'Pandhuan tuku', heading: 'Artikel otomotif',
    intro: 'Bacaan kanggo mbiyantu panjenengan nyepakake pitakon lan mbandhingake pilihan kendaraan.',
  },
};
