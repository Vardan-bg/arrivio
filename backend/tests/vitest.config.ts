import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    root: resolve(__dirname, '..'),
    include: ['tests/**/*.test.ts'],
    pool: 'forks',
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 30_000,
    env: {
      PAYMENT_PROVIDER: 'mock',
      // Keep the amount-verification path active in tests; backend/.env sets
      // AMERIA_TEST_OVERRIDE=true for local sandbox runs, which skips it.
      AMERIA_TEST_OVERRIDE: 'false',
    },
  },
});