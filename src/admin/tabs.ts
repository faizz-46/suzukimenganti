// Admin-only progressive enhancement. Without JavaScript every tab is a visible, anchored section and
// the tables carry a fixed number of blank rows.
// - [data-tabs]: shows one `section.panel` at a time, driven by the nav links and the URL hash.
// - [data-add-row]: "Tambah baris" clones the <template> of its table with the next row index.
// - [data-slug-from]: suggests a slug from the name field until the slug is edited by hand.

function initTabs(root: HTMLElement) {
  const links = [...root.querySelectorAll<HTMLAnchorElement>('[data-tab-link]')];
  const panels = links.map((a) => document.getElementById(a.hash.slice(1))).filter((p): p is HTMLElement => !!p);
  if (!panels.length) return;
  const show = (id: string, focus = false) => {
    const target = panels.find((p) => p.id === id) ?? panels.find((p) => p.dataset.active === 'true') ?? panels[0];
    for (const p of panels) p.hidden = p !== target;
    for (const a of links) a.setAttribute('aria-current', String(a.hash === `#${target.id}`));
    if (focus) target.querySelector<HTMLElement>('h2')?.focus();
  };
  for (const a of links) {
    a.addEventListener('click', (event) => {
      event.preventDefault();
      history.replaceState(null, '', a.hash);
      show(a.hash.slice(1), true);
    });
  }
  for (const p of panels) p.querySelector('h2')?.setAttribute('tabindex', '-1');
  window.addEventListener('hashchange', () => show(location.hash.slice(1)));
  show(location.hash.slice(1));
}

function initAddRow(button: HTMLButtonElement) {
  const table = document.getElementById(button.dataset.addRow ?? '');
  const body = table?.querySelector('tbody');
  const template = table?.querySelector('template');
  if (!body || !template) return;
  button.hidden = false;
  let next = Number(body.dataset.nextIndex ?? body.rows.length);
  button.addEventListener('click', () => {
    const html = template.innerHTML.replaceAll('__i__', String(next++));
    body.insertAdjacentHTML('beforeend', html);
    body.rows[body.rows.length - 1]?.querySelector<HTMLElement>('input, select, textarea')?.focus();
  });
}

function initSlug(slug: HTMLInputElement) {
  const source = document.getElementById(slug.dataset.slugFrom ?? '') as HTMLInputElement | null;
  if (!source) return;
  let manual = slug.value !== '';
  slug.addEventListener('input', () => { manual = slug.value !== ''; });
  source.addEventListener('input', () => {
    if (manual) return;
    slug.value = source.value.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
  });
}

document.querySelectorAll<HTMLElement>('[data-tabs]').forEach(initTabs);
document.querySelectorAll<HTMLButtonElement>('[data-add-row]').forEach(initAddRow);
document.querySelectorAll<HTMLInputElement>('[data-slug-from]').forEach(initSlug);
