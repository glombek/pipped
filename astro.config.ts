import { defineConfig } from 'astro/config';
import { serviceWorker } from './scripts/service-worker.ts';

export default defineConfig({
  // Pages reports http:// until HTTPS is enforced, but links and previews should never use it.
  site: (process.env.SITE_URL || 'https://pipped.joe.gl').replace(/^http:/, 'https:'),
  // The live site is at the root. A project page under /<repo>/ works too.
  base: process.env.BASE_PATH || '/',
  // `on-a-roll.html` is served at /on-a-roll, with no redirect to a trailing slash.
  build: { format: 'file', inlineStylesheets: 'never' },
  trailingSlash: 'never',
  devToolbar: { enabled: false },
  // Nothing inline, so the content security policy can forbid it.
  vite: { build: { assetsInlineLimit: 0 } },
  integrations: [serviceWorker()],
});
