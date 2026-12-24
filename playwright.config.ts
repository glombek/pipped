import { defineConfig } from '@playwright/test';

const atRoot = 'http://localhost:4173/';
const underRepo = 'http://localhost:4174/pipped/';

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  use: { viewport: { width: 390, height: 720 }, timezoneId: 'Europe/London', locale: 'en-GB' },
  projects: [
    { name: 'root', use: { baseURL: atRoot } },
    { name: 'repo-path', use: { baseURL: underRepo }, grep: /@base/ },
  ],
  webServer: [
    { command: 'npx astro build && node scripts/serve.ts', url: atRoot + 'on-a-roll', reuseExistingServer: false },
    {
      command: 'npx astro build --outDir dist-repo && node scripts/serve.ts',
      url: underRepo + 'on-a-roll',
      env: { BASE_PATH: '/pipped/', PORT: '4174', DIST: 'dist-repo' },
      reuseExistingServer: false,
    },
  ],
});
