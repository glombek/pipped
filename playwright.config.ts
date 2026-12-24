import { defineConfig } from '@playwright/test';

/** Another number lets two copies of the project run their tests at once. */
const port = Number(process.env.E2E_PORT ?? 4173);
const atRoot = `http://localhost:${port}/`;
const underRepo = `http://localhost:${port + 1}/pipped/`;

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
    { command: 'npx astro build && node scripts/serve.ts', url: atRoot + 'on-a-roll', env: { PORT: String(port) }, reuseExistingServer: false },
    {
      command: 'npx astro build --outDir dist-repo && node scripts/serve.ts',
      url: underRepo + 'on-a-roll',
      env: { BASE_PATH: '/pipped/', PORT: String(port + 1), DIST: 'dist-repo' },
      reuseExistingServer: false,
    },
  ],
});
