import { resolve } from 'node:path';
import { defineConfig } from '@playwright/test';

// Runs against a real static export served separately, never the Metro dev server.
export default defineConfig({
  testDir: '.',
  testMatch: ['hydration-export.spec.ts', 'guided-launch-export.spec.ts'],
  reporter: 'list',
  workers: 1,
  timeout: 60_000,
  outputDir: '../.tmp/hydration-playwright',
  webServer: process.env.HYDRATION_EXPORT_URL
    ? undefined
    : {
        command: 'node e2e/serve-export.mjs',
        cwd: resolve(__dirname, '..'),
        url: 'http://127.0.0.1:8092',
        reuseExistingServer: !process.env.CI,
      },
  use: {
    baseURL: process.env.HYDRATION_EXPORT_URL ?? 'http://127.0.0.1:8092',
  },
});
