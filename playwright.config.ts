import { defineConfig } from '@playwright/test';

const PORT = 4190;

/** Drives the production build: run `npm run build` first. */
export default defineConfig({
  testDir: 'e2e',
  // The machines of GitHub draw without a graphics card and need about twice as long.
  timeout: process.env.CI ? 180_000 : 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: true,
  workers: 2,
  forbidOnly: !!process.env.CI,
  use: {
    baseURL: `http://localhost:${PORT}`,
    viewport: { width: 1100, height: 720 },
    // Drawing without a graphics card takes seconds per frame, and half as many pixels are enough to test.
    deviceScaleFactor: 0.5,
    // Without a graphics card every frame costs a lot, and stillness is a mode of its own.
    contextOptions: { reducedMotion: 'reduce' },
    locale: 'de-DE',
    launchOptions: {
      args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
      // An installed browser instead of the one from `npx playwright install`.
      ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}),
    },
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'node apps/api/src/main.ts',
    env: { PORT: String(PORT), ATLAS_OPERATOR: 'deploy/config/operator.example.json' },
    url: `http://localhost:${PORT}/v1/manifest`,
    reuseExistingServer: false,
  },
});
