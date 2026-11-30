import { defineConfig } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';
import tailwind from '@tailwindcss/vite';

// Pages render on request inside the Cloudflare Worker (bindings: D1 `DB`, R2 `MEDIA`).
// Launch gating and indexing move to D1 settings in a later task.
export default defineConfig({
  output: 'server',
  adapter: cloudflare({ imageService: 'passthrough' }),
  // Sessions are not used; admin authentication is stored in D1, so no KV namespace is provisioned.
  session: false,
  trailingSlash: 'always',
  vite: { plugins: [tailwind()] },
  devToolbar: { enabled: false },
});
