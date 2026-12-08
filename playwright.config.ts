import { defineConfig } from '@playwright/test';

// Request-level smoke tests against `wrangler dev` with a migrated + seeded local D1/R2.
// No browser is needed for these specs (they only use the `request` fixture).
export default defineConfig({
  testDir: './tests/e2e',
  timeout: 30_000,
  fullyParallel: true,
  reporter: [['list']],
  use: { baseURL: 'http://localhost:8787' },
  webServer: {
    command: 'npm run db:migrate:local && npm run seed:local && node tests/e2e/fixtures/seed-admin.mjs && npm run preview',
    url: 'http://localhost:8787/',
    timeout: 300_000,
    reuseExistingServer: !process.env.CI,
    stdout: 'ignore',
    stderr: 'pipe',
  },
});
