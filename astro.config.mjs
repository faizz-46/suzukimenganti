import { defineConfig } from 'astro/config';
import tailwind from '@tailwindcss/vite';
import { readFile, readdir, rm, writeFile } from 'node:fs/promises';

const publicBuild = process.env.SITE_STAGE === 'launch';
if (publicBuild && process.env.SITE_PRICING_DEMO === '1') throw new Error('Build demonstrasi dilarang untuk peluncuran.');
const cms = process.env.CMS_MODE === 'local';
if (cms && (process.argv[2] !== 'dev' || publicBuild)) throw new Error('Keystatic hanya dapat dijalankan dengan npm run cms.');
const seo = JSON.parse(await readFile(new URL('./src/content/settings/seo.json', import.meta.url), 'utf8'));
const origin = cms ? undefined : process.env.SITE_ORIGIN || (publicBuild ? seo.domain : undefined);
const editorIntegrations = cms ? [
  (await import('@astrojs/react')).default(),
  (await import('@keystatic/astro')).default(),
] : [];
if (origin) {
  const url = new URL(origin);
  if (url.protocol !== 'https:' || url.origin !== origin || /^(localhost|127\.|0\.0\.)/.test(url.hostname)) {
    throw new Error('SITE_ORIGIN must be the approved HTTPS origin, without a path or trailing slash.');
  }
}
if (publicBuild && (!origin || process.env.SITE_BASE)) {
  throw new Error('A launch build requires an approved SITE_ORIGIN and root routing.');
}

async function generatedFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  return (await Promise.all(entries.map(entry => entry.isDirectory()
    ? generatedFiles(new URL(entry.name + '/', directory))
    : new URL(entry.name, directory)))).flat();
}

export default defineConfig({
  output: 'static',
  site: origin,
  ...(cms ? { server: { host: '127.0.0.1' }, adapter: (await import('@astrojs/node')).default({ mode: 'standalone' }) } : {}),
  base: process.env.SITE_BASE || '/',
  outDir: process.env.SITE_OUTPUT || './dist',
  trailingSlash: cms ? 'ignore' : 'always',
  vite: {
    plugins: [tailwind(), ...(cms ? [{
      name: 'suzuki-loopback-cms',
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          if (!/^\/(?:api\/)?keystatic(?:\/|\?|$)/.test(req.url ?? '')) return next();
          const host = req.headers.host ?? '';
          const local = /^(?:127\.0\.0\.1|localhost):\d+$/.test(host);
          const safeMethod = req.method === 'GET' || req.method === 'HEAD';
          if (!local || (!safeMethod && req.headers.origin !== `http://${host}`)) {
            res.writeHead(403).end('Keystatic hanya untuk penggunaan lokal.');
            return;
          }
          res.setHeader('Cache-Control', 'private, no-store');
          next();
        });
      },
    }] : [])],
    ...(cms ? { server: { strictPort: true } } : {}),
  },
  devToolbar: { enabled: false },
  integrations: [...editorIntegrations, {
    name: 'suzuki-release-output',
    hooks: {
      'astro:build:done': async ({ dir }) => {
        if (publicBuild) {
          const files = await generatedFiles(dir);
          const allowed = new Set();
          const approvedReference = /<(?:img|source)\b[^>]*?\b(?:src|srcset)="([^"]+)"|<a\b[^>]*?\bhref="([^"]+)"(?=[^>]*\bdownload(?:\s|>))|<meta property="og:image" content="([^"]+)"/g;
          for (const file of files.filter(file => file.pathname.endsWith('.html'))) {
            const html = await readFile(file, 'utf8');
            for (const match of html.matchAll(approvedReference)) {
              const reference = match[1] ?? match[2] ?? match[3];
              const path = reference.startsWith(origin + '/media/editor/') ? reference.slice(origin.length) : reference;
              if (path.startsWith('/media/editor/')) allowed.add(path);
            }
          }
          for (const file of files.filter(file => file.pathname.startsWith(new URL('media/editor/', dir).pathname))) {
            const path = '/' + file.pathname.slice(dir.pathname.length);
            if (!allowed.delete(path)) await rm(file);
          }
          if (allowed.size) throw new Error('Berkas media untuk publikasi tidak ditemukan: ' + [...allowed].join(', '));
          await rm(new URL('media/review/', dir), { recursive: true, force: true });
        }
        if (!publicBuild || seo.index === false) await writeFile(new URL('_headers', dir), '/*\n  X-Robots-Tag: noindex, nofollow, noarchive\n');
      },
    },
  }],
});
