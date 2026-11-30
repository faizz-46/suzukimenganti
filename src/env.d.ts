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

declare namespace App {
  interface Locals {
    /** Logged-in admin. Stub: always undefined until the auth task fills it in. */
    admin?: { id: number; email: string; name: string };
    /** Preview (drafts + reference images). Always false until preview is wired to sessions. */
    preview: boolean;
    /** True only on the canonical domain with indexing switched on. */
    indexable: boolean;
    /** Today in WIB, computed per request. */
    today: string;
    /** Per-request memo of the site settings, see src/lib/site.ts. */
    site?: Promise<import('./lib/site').SiteContext>;
  }
}
