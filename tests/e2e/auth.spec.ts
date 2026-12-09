import { readFileSync } from 'node:fs';
import { expect, test, type APIRequestContext } from '@playwright/test';

// Written by tests/e2e/fixtures/seed-admin.mjs (run by the webServer command before `npm run preview`).
// Read lazily: test files are collected before the webServer command runs.
let cached: { email: string; password: string } | undefined;
const admin = {
  get email() { return fixture().email; },
  get password() { return fixture().password; },
};
function fixture() {
  return (cached ??= JSON.parse(readFileSync(new URL('../../.wrangler/e2e-admin.json', import.meta.url), 'utf8')));
}

const PUBLIC = 'http://localhost:8787';
const ADMIN = 'http://admin.localhost:8787';

const login = (request: APIRequestContext, password: string, headers: Record<string, string> = {}) =>
  request.post(`${ADMIN}/masuk/`, {
    form: { email: admin.email, password, lanjut: '/admin/' },
    headers: { Origin: ADMIN, ...headers },
    maxRedirects: 0,
  });

/** The `sb_session=<token>` pair from a Set-Cookie header (sent back by hand, see the report on Secure cookies). */
const sessionPair = (setCookie: string | undefined) => setCookie?.split(/\n|,(?=\s*\w+=)/).map((c) => c.trim()).find((c) => c.startsWith('sb_session='))?.split(';')[0];

test('public /admin/ redirects to the admin host with the prefix stripped', async ({ request }) => {
  const res = await request.get(`${PUBLIC}/admin/masuk/?x=1`, { maxRedirects: 0 });
  expect(res.status()).toBe(301);
  expect(res.headers()['location']).toBe(`${ADMIN}/masuk/?x=1`);
});

test('GET / without a session redirects to the login page', async ({ request }) => {
  const res = await request.get(`${ADMIN}/`, { maxRedirects: 0 });
  expect(res.status()).toBe(302);
  expect(res.headers()['location']).toBe('/masuk/?lanjut=%2Fadmin%2F');
  expect(res.headers()['x-robots-tag']).toContain('noindex');

  const page = await request.get(`${ADMIN}/masuk/`);
  expect(page.status()).toBe(200);
  const html = await page.text();
  for (const text of ['Masuk admin', 'Email', 'Kata sandi', 'Masuk', 'Lupa kata sandi? Minta admin lain untuk mengatur ulang.']) expect(html).toContain(text);
});

test('anonymous admin API calls get 401 JSON', async ({ request }) => {
  const res = await request.get(`${ADMIN}/api/tidak-ada`, { maxRedirects: 0 });
  expect(res.status()).toBe(401);
  expect(res.headers()['content-type']).toContain('application/json');
  expect(res.headers()['x-robots-tag']).toContain('noindex');
});

test('a wrong password shows the error', async ({ request }) => {
  const res = await login(request, 'salah-total', { 'CF-Connecting-IP': '203.0.113.7' });
  expect(res.status()).toBe(401);
  expect(await res.text()).toContain('Email atau kata sandi salah.');
  expect(res.headers()['set-cookie'] ?? '').not.toContain('sb_session=');
});

test('an unknown email shows the same error', async ({ request }) => {
  const res = await request.post(`${ADMIN}/masuk/`, {
    form: { email: 'tidak-ada@contoh.test', password: 'apa-saja' },
    headers: { Origin: ADMIN, 'CF-Connecting-IP': '203.0.113.8' },
    maxRedirects: 0,
  });
  expect(res.status()).toBe(401);
  expect(await res.text()).toContain('Email atau kata sandi salah.');
});

test('the correct password sets an HttpOnly sb_session cookie and lands on /', async ({ request }) => {
  const res = await login(request, admin.password);
  expect(res.status()).toBe(303);
  expect(res.headers()['location']).toBe('/');
  const setCookie = res.headers()['set-cookie'];
  expect(setCookie).toMatch(/sb_session=[A-Za-z0-9_-]{43}/);
  for (const part of ['HttpOnly', 'Secure', 'SameSite=Lax', 'Path=/']) expect(setCookie).toContain(part);
  expect(setCookie).not.toContain('Domain=');

  const cookie = sessionPair(setCookie)!;
  const home = await request.get(`${ADMIN}/`, { headers: { Cookie: cookie }, maxRedirects: 0 });
  expect(home.status()).toBe(200);
  expect(await home.text()).toContain('Admin E2E');
  expect(home.headers()['x-robots-tag']).toContain('noindex');
  expect(home.headers()['cache-control']).toContain('private');
  expect(home.headers()['cache-control']).toContain('no-store');

  // Logged in, the login page sends the admin on; logout ends the session.
  const again = await request.get(`${ADMIN}/masuk/`, { headers: { Cookie: cookie }, maxRedirects: 0 });
  expect(again.status()).toBe(302);
  const out = await request.post(`${ADMIN}/keluar/`, { headers: { Cookie: cookie, Origin: ADMIN }, maxRedirects: 0 });
  expect(out.status()).toBe(303);
  expect(out.headers()['set-cookie']).toContain('Max-Age=0');
  const after = await request.get(`${ADMIN}/`, { headers: { Cookie: cookie }, maxRedirects: 0 });
  expect(after.status()).toBe(302);
});

test('a POST with a foreign Origin is rejected with 403', async ({ request }) => {
  const res = await login(request, admin.password, { Origin: 'https://evil.example' });
  expect(res.status()).toBe(403);
  expect(res.headers()['set-cookie'] ?? '').not.toContain('sb_session=');
  const api = await request.post(`${ADMIN}/api/apa-saja`, { data: {}, headers: { Origin: 'https://evil.example' }, maxRedirects: 0 });
  expect(api.status()).toBe(403);
});

test('admin host responses carry noindex and private cache headers', async ({ request }) => {
  for (const path of ['/', '/masuk/']) {
    const res = await request.get(`${ADMIN}${path}`, { maxRedirects: 0 });
    expect(res.headers()['x-robots-tag']).toBe('noindex, nofollow, noarchive');
    expect(res.headers()['cache-control']).toContain('private');
  }
});

test('/api paths are not trailing-slash redirected', async ({ request }) => {
  const res = await request.get(`${ADMIN}/api/x`, { maxRedirects: 0 });
  expect(res.status()).toBe(401);
});
