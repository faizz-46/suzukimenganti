import { calculateInstallment, dateLabel, idr, inquiryMessage } from './domain';

type Price = { vehicleId: string; variantId: string; region: string; idr: number; effective: string };
type Variant = { id: string; name: string };
type Models = { id: string; variants: Variant[] }[];

const form = document.querySelector<HTMLFormElement>('#credit-form');
const data = document.querySelector('#credit-data');
if (form && data) setupCredit(form, JSON.parse(data.textContent ?? '{}'));

function setupCredit(form: HTMLFormElement, data: { prices: Price[]; models: Models }) {
  const fields = form.querySelector('fieldset')!;
  const model = form.elements.namedItem('model') as HTMLSelectElement;
  const variant = form.elements.namedItem('variant') as HTMLSelectElement;
  const region = form.elements.namedItem('region') as HTMLSelectElement;
  const price = form.elements.namedItem('price') as HTMLInputElement;
  const down = form.elements.namedItem('down') as HTMLInputElement;
  const months = form.elements.namedItem('months') as HTMLInputElement;
  const rate = form.elements.namedItem('rate') as HTMLInputElement;
  const placeholder = document.querySelector<HTMLElement>('[data-credit-placeholder]')!;
  const summary = document.querySelector<HTMLElement>('[data-credit-calculated]')!;
  const hint = document.querySelector<HTMLElement>('#price-hint')!;
  const error = document.querySelector<HTMLElement>('#credit-error')!;
  const inquiry = document.querySelector<HTMLAnchorElement>('.finance-result [data-inquiry]')!;
  let selectedPrice: Price | undefined;
  let priceIsManual = false;

  function populate(select: HTMLSelectElement, first: string, options: { value: string; label: string }[], value = '') {
    select.replaceChildren(new Option(first, ''), ...options.map(option => new Option(option.label, option.value)));
    select.disabled = options.length === 0;
    select.value = options.some(option => option.value === value) ? value : '';
  }

  function syncVariants(value = '') {
    const variants = data.models.find(item => item.id === model.value)?.variants ?? [];
    populate(variant, model.value ? 'Pilih tipe' : 'Pilih model dahulu',
      variants.map(item => ({ value: item.id, label: item.name })), value);
  }

  function syncRegions(value = '') {
    const found = data.prices.filter(row => row.vehicleId === model.value && row.variantId === variant.value);
    const options = found.map(row => ({ value: row.region, label: row.region }))
      .sort((a, b) => a.label.localeCompare(b.label, 'id'));
    populate(region, !variant.value ? 'Pilih tipe dahulu' : options.length ? 'Pilih wilayah terdaftar' : 'Harga OTR belum tersedia',
      options, value || (options.length === 1 ? options[0].value : ''));
    syncPrice();
  }

  function syncPrice() {
    selectedPrice = data.prices.find(row => row.vehicleId === model.value && row.variantId === variant.value && row.region === region.value);
    price.value = selectedPrice ? String(selectedPrice.idr) : '';
    priceIsManual = false;
    renderHint();
  }

  function renderHint() {
    if (priceIsManual && price.value) hint.textContent = 'Harga diisi manual sebagai asumsi.';
    else if (selectedPrice && !priceIsManual) hint.textContent = `OTR ${selectedPrice.region} · berlaku sejak ${dateLabel(selectedPrice.effective)}. Anda dapat mengubah angka untuk simulasi.`;
    else if (variant.value && region.disabled) hint.textContent = 'Harga OTR terverifikasi belum tersedia. Isi asumsi harga atau tanyakan penawaran.';
    else hint.textContent = 'Pilih tipe dan wilayah untuk mengisi harga OTR, atau masukkan asumsi harga sendiri.';
  }

  function setInquiry(message: string) {
    inquiry.dataset.message = message;
    const number = document.body.dataset.wa;
    if (number) inquiry.href = `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
  }

  function render() {
    const known = model.value ? model.selectedOptions[0].textContent ?? '' : '';
    const kind = variant.value ? variant.selectedOptions[0].textContent ?? '' : '';
    const subject = [known, kind].filter(Boolean).join(' ');
    const base = inquiryMessage('finance', subject);
    const invalidDown = !!price.value && !!down.value && down.valueAsNumber >= price.valueAsNumber;
    const numbers = [price, down, months, rate] as const;
    const complete = numbers.every(input => input.validity.valid);
    const result = complete ? calculateInstallment(price.valueAsNumber, down.valueAsNumber, months.valueAsNumber, rate.valueAsNumber) : null;
    const items = [
      region.value ? `wilayah registrasi ${region.value}` : '',
      price.value && price.validity.valid ? `${selectedPrice && !priceIsManual ? 'harga OTR' : 'asumsi harga'} ${idr(price.valueAsNumber)}` : '',
      down.value && down.validity.valid && !invalidDown ? `uang muka ${idr(down.valueAsNumber)}` : '',
      months.value && months.validity.valid ? `tenor ${months.valueAsNumber} bulan` : '',
      rate.value && rate.validity.valid ? `bunga asumsi ${rate.valueAsNumber.toLocaleString('id-ID')}% per tahun` : '',
    ].filter(Boolean);
    const scenario = items.length ? ` Skenario ilustrasi saya: ${items.join(', ')}.` : '';
    setInquiry(base + scenario + (result ? ` Estimasi angsuran ${idr(result.monthly)} per bulan. Mohon informasi penawaran dan biaya yang berlaku.` : ''));
    error.hidden = !invalidDown;
    if (invalidDown) down.setAttribute('aria-invalid', 'true');
    else down.removeAttribute('aria-invalid');
    down.setAttribute('aria-describedby', invalidDown ? 'credit-error' : '');
    placeholder.hidden = Boolean(result);
    summary.hidden = !result;
    if (!result) return;
    for (const [id, amount] of Object.entries({ ...result, 'down-payment': down.valueAsNumber, 'total-paid': down.valueAsNumber + result.total })) {
      const output = document.getElementById(id);
      if (output) output.textContent = idr(amount);
    }
  }

  document.querySelector<HTMLElement>('#credit-script-note')?.setAttribute('hidden', '');
  fields.disabled = false;
  const query = new URLSearchParams(location.search);
  const selectedModel = query.get('mobil') ?? '';
  if ([...model.options].some(option => option.value === selectedModel)) model.value = selectedModel;
  syncVariants(query.get('tipe') ?? '');
  syncRegions(query.get('wilayah') ?? '');
  render();

  form.addEventListener('input', event => {
    if (event.target === model) { syncVariants(); syncRegions(); }
    if (event.target === variant) syncRegions();
    if (event.target === region) syncPrice();
    if (event.target === price) { priceIsManual = true; renderHint(); }
    render();
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    render();
    if (!error.hidden) down.focus();
  });
}
