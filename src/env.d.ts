/// <reference types="@cloudflare/vitest-pool-workers/types" />

declare namespace Cloudflare {
  interface Env {
    DB: D1Database;
    MEDIA: R2Bucket;
    ASSETS: Fetcher;
    /** Injected by vitest.config.ts for the workers test pool only. */
    TEST_MIGRATIONS: import('cloudflare:test').D1Migration[];
  }
}
