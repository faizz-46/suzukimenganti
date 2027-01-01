# SEO administration guide

For the site owner. Labels in **bold** are shown exactly as they appear in the admin (`https://admin.suzukipusatjatim.id`) or the Cloudflare and Google dashboards.

Everything here is free. The steps are in three stages:

- **A. Now:** safe before the next deployment.
- **B. After deployment:** needs the Phase 02A release to be live.
- **C. After content approval:** only once the Sales Head has verified prices, promotions, photos and contact details.

---

## A. Now

### A1. Create the Cloudflare Web Analytics site

This only creates the site and its token. Nothing is measured until step B3.

1. Go to Cloudflare dashboard → **Analytics & Logs** → **Web Analytics** → **Add a site**.
2. Enter the hostname `www.suzukipusatjatim.id`.
3. If Cloudflare offers automatic setup, **decline it** and choose the **JavaScript snippet** option instead. The website adds the snippet itself, and automatic setup would count visits twice.
4. Copy the token from the snippet. It's the 32-character value in `data-cf-beacon='{"token": "…"}'`. Keep it for step B3.

### A2. Prepare the homepage title and description

Write them down now and enter them in step B2. Suggested wording:

- **Judul situs** (max. 60 characters shows fully in Google):
  `Dealer Suzuki Menganti Gresik | Buana Indomobil Trada`
- **Deskripsi situs** (about 150 characters):
  `Showroom Suzuki di Jl. Raya Menganti, Gresik. Cek harga OTR Jawa Timur, simulasi kredit, dan konsultasi lewat WhatsApp dengan Sales Head.`

Only use words you can back up. For example, don't write "resmi" or "termurah" unless that's documented.

### A3. Google Search Console (optional now)

1. Go to https://search.google.com/search-console → **Add property** → **Domain** → `suzukipusatjatim.id`.
2. Google asks you to add a DNS TXT record. Because the domain is on Cloudflare, Google may offer an automatic **Verify with Cloudflare** flow. Otherwise add the TXT record yourself in Cloudflare DNS.
3. This is a DNS change, but it doesn't affect the website. Do it whenever you're comfortable. Don't submit the sitemap yet (see C2).

---

## B. After deployment

Open **Pengaturan** → **SEO global** in the admin.

### B1. Domain kanonis

1. In **Domain kanonis HTTPS**, enter `https://www.suzukipusatjatim.id`, with https, with www, and with no slash or path at the end.
2. Leave **Izinkan Google mengindeks situs** **unticked**.
3. Click **Simpan**.

**Result:** pages carry a canonical link and share links pointing to `www`. `suzukipusatjatim.id` without www already redirects to www once the release is live, even before this setting is saved.

**Check:** open any page, view the source, and search for `rel="canonical"`. It should start with `https://www.suzukipusatjatim.id/`.

### B2. Homepage title and description

In the same form, fill in **Judul situs** and **Deskripsi situs** from step A2, then click **Simpan**. Only the Indonesian homepage uses them. Other pages build their own titles.

### B3. Cloudflare Web Analytics

1. In **Nama penyedia analitik**, enter `Cloudflare`.
2. In **ID pengukuran**, paste the token from A1.
3. Click **Simpan**.

**Check:** open the site in a private window (not signed in), then look at the Web Analytics dashboard after a few minutes. Visits by signed-in admins and previews are deliberately not counted.

### B4. Language indexing options

Under **Bahasa lain yang boleh diindeks**, leave **English** and **Basa Jawa** **unticked**.

- While unticked, `/en/` and `/jv/` pages stay visible to visitors. They are `noindex`, left out of the sitemap, and not linked through hreflang.
- Tick a language only after a native speaker has reviewed every page in it. For Javanese, the reviewer should be someone from Gresik or Surabaya.

---

## C. After content approval

### C1. Before switching indexing on

Confirm all of these:

- [ ] The Sales Head has verified every price row, with its effective date. Rows that are expired, or carry expired bonuses, are removed or corrected.
- [ ] Promotions are verified, with start and end dates in WIB, or none are shown.
- [ ] Sales Head name, title, WhatsApp number, address and hours are verified, and identical to Google Business Profile.
- [ ] Photos are authorized (rights set to **disetujui**).
- [ ] No draft articles are published without an author, date and review.
- [ ] B1 is done (canonical domain set).

### C2. Final indexing activation

1. In **Pengaturan** → **SEO global**, tick **Izinkan Google mengindeks situs**, then click **Simpan**.
2. Check in a private window:
   - `https://www.suzukipusatjatim.id/robots.txt` shows `Allow: /` and a `Sitemap:` line.
   - `https://www.suzukipusatjatim.id/sitemap.xml` lists Indonesian pages only (unless B4 languages were approved).
   - The page source shows `<meta name="robots" content="index,follow">` on Indonesian pages.
   - `/jv/` and `/en/` pages still show `noindex`.
3. In Search Console, go to **Sitemaps**, enter `https://www.suzukipusatjatim.id/sitemap.xml`, and click **Submit**.
4. Optional: in Bing Webmaster Tools (https://www.bing.com/webmasters), use **Import from Google Search Console**.

**To undo:** untick **Izinkan Google mengindeks situs** and save. The `noindex` header returns on every page at once, because saving a setting refreshes the page cache.
