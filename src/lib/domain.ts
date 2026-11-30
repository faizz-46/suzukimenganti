export const jakartaDay = (value: Date = new Date()) => {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(value);
  const part = (name: string) => parts.find(item => item.type === name)?.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
};

export function offerState(starts?: string, expires?: string, today = jakartaDay()) {
  if (!starts || !expires || expires < starts) return 'undated';
  if (today < starts) return 'upcoming';
  if (today > expires) return 'expired';
  return 'active';
}

export function calculateInstallment(price: number, down: number, months: number, annualRate: number) {
  if (!Number.isSafeInteger(price) || price < 1 || price > 1e10 ||
      !Number.isSafeInteger(down) || down < 0 || down >= price ||
      !Number.isInteger(months) || months < 1 || months > 120 ||
      !Number.isFinite(annualRate) || annualRate < 0 || annualRate > 100) return null;
  const principal = price - down;
  const rate = annualRate / 1200;
  const monthly = rate === 0 ? principal / months : principal * rate / -Math.expm1(-months * Math.log1p(rate));
  return { principal, monthly: Math.round(monthly), total: Math.round(monthly * months), interest: Math.round(monthly * months - principal) };
}

export const idr = (amount: number) => `Rp ${new Intl.NumberFormat('id-ID').format(amount)}`;
export const dateLabel = (value: string) => new Intl.DateTimeFormat('id-ID', { dateStyle: 'long', timeZone: 'UTC' })
  .format(new Date(`${value}T00:00:00Z`));

export type InquiryIntent = 'general' | 'model' | 'price' | 'finance' | 'promotion' | 'test-drive';

export function inquiryMessage(intent: InquiryIntent, subject = '') {
  const model = subject.trim() || 'mobil Suzuki yang sesuai';
  switch (intent) {
    case 'model': return `Halo, saya ingin mengetahui pilihan tipe dan ketersediaan ${model}.`;
    case 'price': return `Halo, saya ingin menanyakan harga OTR ${model} untuk wilayah registrasi saya.`;
    case 'finance': return `Halo, saya ingin berkonsultasi tentang pembiayaan ${model}.`;
    case 'promotion': return subject.trim()
      ? `Halo, saya ingin menanyakan ketentuan penawaran ${subject.trim()}.`
      : 'Halo, saya ingin menanyakan penawaran Suzuki yang sedang berlaku.';
    case 'test-drive': return `Halo, apakah saya bisa menjadwalkan test drive ${model}? Mohon informasi lokasi dan waktu yang tersedia.`;
    default: return 'Halo, saya ingin berkonsultasi tentang pilihan mobil Suzuki.';
  }
}

export function normalizeSearch(value: string) {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('id-ID').trim();
}

export function matchesPrice(row: { model: string; variant: string; transmission: string; region: string }, filters: { query: string; model: string; transmission: string; region: string }) {
  const lookup = normalizeSearch([row.model, row.variant, row.transmission, row.region].join(' '));
  return (!filters.model || row.model === filters.model)
    && (!filters.transmission || row.transmission === filters.transmission)
    && (!filters.region || row.region === filters.region)
    && normalizeSearch(filters.query).split(/\s+/).every(term => lookup.includes(term));
}
