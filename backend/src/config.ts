import dotenv from 'dotenv';

// Base config, then an optional per-machine override (gitignored). `.env.local`
// is how a developer points the backend/tests at the local Docker DB without
// touching the committed `.env`.
dotenv.config();
dotenv.config({ path: '.env.local', override: true });

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function optional(name: string, fallback: string): string {
  return process.env[name] || fallback;
}

export const config = {
  port: Number(optional('PORT', '3000')),
  host: optional('HOST', '0.0.0.0'),
  publicApiUrl: optional('PUBLIC_API_URL', 'http://localhost:3000').replace(/\/$/, ''),
  corsOrigin: optional('CORS_ORIGIN', '*'),

  appWebUrl: optional('APP_WEB_URL', 'http://localhost:8081').replace(/\/$/, ''),
  appDeepLinkScheme: optional('APP_DEEP_LINK_SCHEME', 'arrivio'),

  databaseUrl: required('DATABASE_URL'),
  /** HS256 fallback for legacy tokens; primary verification is ES256 via JWKS. */
  supabaseJwtSecret: required('SUPABASE_JWT_SECRET'),
  /** Secret used to sign app-issued tokens (phase 6: auth off Supabase).
   *  Defaults to SUPABASE_JWT_SECRET so PostgREST accepts the same token. */
  authJwtSecret: optional('AUTH_JWT_SECRET', process.env.SUPABASE_JWT_SECRET ?? ''),
  /** GoTrue JWKS endpoint; when set, ES256 tokens are verified against it. */
  supabaseJwksUrl: optional('SUPABASE_JWKS_URL', ''),

  /** GoTrue admin API (monitor management). Both required for monitor routes. */
  supabaseUrl: optional('SUPABASE_URL', ''),
  supabaseServiceRoleKey: optional('SUPABASE_SERVICE_ROLE_KEY', ''),

  email: {
    provider: optional('EMAIL_PROVIDER', 'none'),
    resendApiKey: optional('RESEND_API_KEY', ''),
    from: optional('EMAIL_FROM', 'Arrivio <noreply@arrivio.app>'),
  },
  /** Push reminders (J1). 'expo' sends via the Expo Push API (works in Expo Go);
   *  'noop' logs and marks sent (dev without a device). */
  push: {
    provider: optional('PUSH_PROVIDER', 'noop'),
  },
  /** SMS/WhatsApp fallback for premium when the app is closed. Not wired yet:
   *  'noop' never sends. Switch to a real provider when one is chosen. */
  sms: {
    provider: optional('SMS_PROVIDER', 'noop'),
  },
  /** K1: AI translation of the UI locale files. 'noop' returns the source
   *  unchanged (dev/tests); 'openai' calls an OpenAI-compatible chat endpoint.
   *  The API key is backend-only. */
  translate: {
    provider: optional('TRANSLATE_PROVIDER', 'noop'),
    apiKey: optional('TRANSLATE_API_KEY', ''),
    baseUrl: optional('TRANSLATE_BASE_URL', 'https://api.openai.com/v1').replace(/\/$/, ''),
    model: optional('TRANSLATE_MODEL', 'gpt-4o-mini'),
  },
  /** Minutes before a booking slot to send each reminder tier. */
  reminderOffsetsMinutes: optional('REMINDER_OFFSETS_MINUTES', '60,30,10')
    .split(',')
    .map((value) => Number(value.trim()))
    .filter((value) => Number.isFinite(value) && value > 0)
    .sort((a, b) => b - a),
  /** How long a freed-slot offer is held for the chosen subscriber before it
   *  cascades to the next one (J3). */
  freedSlotClaimMinutes: Number(optional('FREED_SLOT_CLAIM_MINUTES', '10')),
  /** Freed-slot Android channel id (created client-side, high importance) and
   *  the repeating re-push cadence (minutes) while an offer is pending. The
   *  system default notification sound is used. */
  freedSlotChannel: optional('FREED_SLOT_CHANNEL_ID', 'freed-slots'),
  freedSlotRepushMinutes: Number(optional('FREED_SLOT_REPUSH_MINUTES', '1')),
  attendanceEncryptionKey: optional(
    'ATTENDANCE_ENCRYPTION_KEY',
    process.env.AUTH_JWT_SECRET ?? process.env.SUPABASE_JWT_SECRET ?? '',
  ),

  /** 'ameria' (default, production) or 'mock' (dev; enables /api/payments/mock-pay). */
  paymentProvider: optional('PAYMENT_PROVIDER', 'ameria'),

  ameria: {
    clientId: required('AMERIA_VPOS_CLIENT_ID'),
    username: required('AMERIA_VPOS_USERNAME'),
    password: required('AMERIA_VPOS_PASSWORD'),
    baseUrl: optional('AMERIA_VPOS_BASE_URL', 'https://servicestest.ameriabank.am/VPOS').replace(
      /\/$/,
      '',
    ),
    payPageBaseUrl: optional(
      'AMERIA_VPOS_PAY_PAGE_BASE_URL',
      'https://servicestest.ameriabank.am/VPOS',
    ).replace(/\/$/, ''),
    lang: optional('AMERIA_VPOS_LANG', 'en'),
    /** Sandbox: force amount 10 AMD on InitPayment and skip amount verification. */
    testOverride: optional('AMERIA_TEST_OVERRIDE', 'false') === 'true',
  },
} as const;
