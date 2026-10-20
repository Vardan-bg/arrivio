import { resolve } from 'node:path';
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: '.',
  testMatch: 'discovery-export.spec.ts',
  reporter: 'list',
  workers: 1,
  timeout: 60_000,
  outputDir: '../.tmp/discovery-playwright',
  webServer: process.env.DISCOVERY_EXPORT_URL
    ? undefined
    : {
        command: 'node e2e/serve-export.mjs',
        cwd: resolve(__dirname, '..'),
        url: 'http://127.0.0.1:8092',
        reuseExistingServer: !process.env.CI,
      },
  use: {
    baseURL: process.env.DISCOVERY_EXPORT_URL ?? 'http://127.0.0.1:8092',
    channel: process.env.PLAYWRIGHT_CHANNEL ?? 'chrome',
  },
});
