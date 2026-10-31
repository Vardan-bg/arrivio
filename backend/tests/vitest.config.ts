import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    root: resolve(__dirname, '..'),
    include: ['tests/**/*.test.ts'],
    pool: 'forks',
    fileParallelism: false,
    setupFiles: [resolve(__dirname, 'setup.ts')],
    testTimeout: 30_000,
    hookTimeout: 30_000,
    env: {
      PAYMENT_PROVIDER: 'mock',
      // Support tests use an isolated workspace and never need real Crisp credentials.
      CRISP_BOT_MODE: 'pilot',
      CRISP_WEBSITE_ID: '00000000-0000-4000-8000-000000000001',
      CRISP_TOKEN_IDENTIFIER: 'test-identifier',
      CRISP_TOKEN_KEY: 'test-key',
      CRISP_WEBHOOK_KEY: 'test-webhook-key-with-at-least-32-characters',
      CRISP_BOT_ENCRYPTION_KEY: 'test-encryption-key-with-at-least-32-characters',
      CRISP_BOT_SESSION_ALLOWLIST: '',
      // Keep the amount-verification path active in tests; backend/.env sets
      // AMERIA_TEST_OVERRIDE=true for local sandbox runs, which skips it.
      AMERIA_TEST_OVERRIDE: 'false',
      // Never let a real Google/Azure key in backend/.env turn the integration
      // tests into live network calls: with these empty, translateTexts()
      // returns null and the AI chain (mocked) runs. dotenv does not override
      // values already present in process.env.
      GOOGLE_TRANSLATE_API_KEY: '',
      AZURE_TRANSLATOR_KEY: '',
      // backend/.env sets EMAIL_PROVIDER=resend for local dev; tests must never
      // call Resend (the email channel would fall back for token-less users and
      // turn the reminder test's `skipped` into a network attempt).
      EMAIL_PROVIDER: 'none',
      RESEND_API_KEY: '',
      // backend/.env uses the unverified @resend.dev sandbox sender and sets
      // EMAIL_OWNER_ADDRESS; without this, every test recipient would be
      // redirected to the owner and the send-log assertions would look at the
      // wrong address. The redirect has its own explicit test.
      EMAIL_SANDBOX_FALLBACK: 'false',
      // Never send test errors to a real Sentry project or ping live monitors,
      // even when the developer/CI shell exports production values.
      SENTRY_DSN: '',
      HEARTBEAT_URL_REMINDERS: '',
      HEARTBEAT_URL_FREED_SLOTS: '',
      HEARTBEAT_URL_SUBSCRIPTION_PAYMENTS: '',
      HEARTBEAT_URL_AI_JOBS: '',
      HEARTBEAT_URL_EDITORIAL: '',
    },
  },
});
