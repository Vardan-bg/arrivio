import { existsSync, readFileSync } from 'node:fs';
import dotenv from 'dotenv';

// Captured before dotenv so a programmatic value (tests set a unique JOB_SCOPE,
// production hosts inject env from their secret store) always wins.
const envJobScope = process.env.JOB_SCOPE;

// Load exactly the environment intended for this mode. Precedence: process
// environment > files (later files win).
//
// - development/test: `.env` + `.env.local` + an optional `ENV_FILE` overlay
//   (later wins; used by the dev-host profile)
// - production: `.env.production.local` (or `ENV_FILE`) ONLY. `.env` is a
//   developer file and `.env.local` is a per-machine override; neither may
//   leak into a production process. A host that injects env directly simply
//   has no files; the platform values still win.
//
// The previous `dotenv.config({ override: true })` load order made a stale
// `.env.local` silently override production settings. Explicit file selection
// is what keeps the dev workflow and the deployable plane independent.
const nodeEnv = process.env.NODE_ENV;
const explicitEnvFile = process.env.ENV_FILE?.trim();
// The compiled entry is the production container/machine. Never silently load
// developer env files there because NODE_ENV was forgotten.
const compiledEntry = /(?:^|[\\/])dist[\\/]server\.js$/.test(process.argv[1] ?? '');
if (compiledEntry && !nodeEnv) {
  throw new Error('NODE_ENV is not set; start the compiled server with NODE_ENV=production.');
}
const production = nodeEnv === 'production';
const filesToLoad = production
  ? [explicitEnvFile || '.env.production.local']
  : ['.env', '.env.local', explicitEnvFile];
export const envFiles: string[] = [];

for (const file of filesToLoad) {
  if (file && existsSync(file) && !envFiles.includes(file)) envFiles.push(file);
}

const fromFiles: Record<string, string> = {};
for (const file of envFiles) {
  Object.assign(fromFiles, dotenv.parse(readFileSync(file)));
}
for (const [key, value] of Object.entries(fromFiles)) {
  if (process.env[key] === undefined) process.env[key] = value;
}

/**
 * Fastify `trustProxy` accepts a hop count, a boolean or a proxy-addr list.
 * Parsing stays explicit so `TRUST_PROXY=1` means "one trusted hop", not the
 * string "1". `true` (trust every hop) is refused in production by
 * `assertProductionConfig`, because a directly exposed API would then accept a
 * spoofed `X-Forwarded-For` and rate limits would key on attacker input.
 */
function parseTrustProxy(raw: string | undefined): boolean | number | string[] | undefined {
  const value = raw?.trim();
  if (!value) return undefined;
  if (value === 'true') return true;
  if (value === 'false') return false;
  if (/^\d+$/.test(value)) return Number(value);
  return value
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
}

const trustProxyRaw = process.env.TRUST_PROXY;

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

// Read early so the Ameria credential requirement can depend on the mode: a
// free-only (`disabled`) launch must not need fake bank credentials to boot.
const paymentProviderEnv = optional('PAYMENT_PROVIDER', 'ameria').trim().toLowerCase();

// Shared by `publicApiUrl` and the OAuth callback base: providers must see one
// stable, publicly reachable origin (redirect URIs are registered per origin).
const publicApiUrl = optional('PUBLIC_API_URL', 'http://localhost:3000').replace(/\/$/, '');
const appWebUrl = optional('APP_WEB_URL', 'http://localhost:8081').replace(/\/$/, '');

export const config = {
  port: Number(optional('PORT', '3000')),
  host: optional('HOST', '0.0.0.0'),
  publicApiUrl,
  corsOrigin: optional('CORS_ORIGIN', '*'),
  /** Behind Cloudflare/nginx set the hop count (usually `1`) or proxy CIDRs;
   *  `false` means the API is directly exposed. Required explicitly in
   *  production: request.ip feeds the auth/RSVP rate limits. */
  trustProxy: parseTrustProxy(trustProxyRaw),
  trustProxyConfigured: trustProxyRaw !== undefined,
  /** Max JSON body; the Fastify default is 1 MiB, which is too small for a
   *  bulk editorial import on some deployments. Keep the default unless a
   *  trusted admin flow needs more. */
  bodyLimitBytes: Number(optional('BODY_LIMIT_BYTES', String(1024 * 1024))),

  appWebUrl,
  appDeepLinkScheme: optional('APP_DEEP_LINK_SCHEME', 'attndio'),

  /**
   * Social sign-in. Every provider is optional: `GET /api/auth/oauth/providers`
   * advertises only the ones whose credentials are present, and the app hides
   * the rest. All secrets are BACKEND ONLY (the client never sees them — it is
   * redirected to the provider by this API).
   */
  oauth: {
    /** Base for `…/api/auth/oauth/<provider>/callback`. Must match the redirect
     *  URI registered in each provider's dashboard exactly. */
    callbackBaseUrl: optional('OAUTH_CALLBACK_BASE_URL', publicApiUrl).replace(/\/$/, ''),
    /** How long a started sign-in may take before the state is refused. */
    stateTtlSeconds: Number(optional('OAUTH_STATE_TTL_SECONDS', String(10 * 60))),
    /** How long the one-time code returned to the app stays exchangeable. */
    loginCodeTtlSeconds: Number(optional('OAUTH_LOGIN_CODE_TTL_SECONDS', '120')),
    google: {
      clientId: optional('OAUTH_GOOGLE_CLIENT_ID', ''),
      clientSecret: optional('OAUTH_GOOGLE_CLIENT_SECRET', ''),
    },
    apple: {
      /** Services ID (web) — becomes the `aud` claim and the token `sub`. */
      clientId: optional('OAUTH_APPLE_CLIENT_ID', ''),
      teamId: optional('OAUTH_APPLE_TEAM_ID', ''),
      keyId: optional('OAUTH_APPLE_KEY_ID', ''),
      /** Contents of the `.p8` key. Literal `\n` escapes are accepted. */
      privateKey: optional('OAUTH_APPLE_PRIVATE_KEY', ''),
    },
    telegram: {
      /** Telegram Login uses OpenID Connect: the Client ID is the bot id and
       *  the Client Secret comes from BotFather → Login Widget. */
      clientId: optional('OAUTH_TELEGRAM_CLIENT_ID', ''),
      clientSecret: optional('OAUTH_TELEGRAM_CLIENT_SECRET', ''),
    },
    linkedin: {
      clientId: optional('OAUTH_LINKEDIN_CLIENT_ID', ''),
      clientSecret: optional('OAUTH_LINKEDIN_CLIENT_SECRET', ''),
    },
  },

  crispBot: {
    mode: optional('CRISP_BOT_MODE', 'off'),
    websiteId: optional('CRISP_WEBSITE_ID', ''),
    identifier: optional('CRISP_TOKEN_IDENTIFIER', ''),
    key: optional('CRISP_TOKEN_KEY', ''),
    webhookKey: optional('CRISP_WEBHOOK_KEY', ''),
    encryptionKey: optional('CRISP_BOT_ENCRYPTION_KEY', ''),
    sessionAllowlist: optional('CRISP_BOT_SESSION_ALLOWLIST', '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  },
  discovery: {
    enabled: optional('DISCOVERY_DEPLOY_ENABLED', 'false') === 'true',
    siteUrl: optional('DISCOVERY_SITE_URL', '').replace(/\/$/, ''),
    workerToken: optional('DISCOVERY_WORKER_TOKEN', ''),
    indexNowKey: optional('INDEXNOW_KEY', ''),
  },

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
    from: optional('EMAIL_FROM', 'attnd.io <noreply@attnd.io>'),
    /** Max transactional emails per recipient per rolling 24h (0 = off).
     *  Every attempt (success or provider failure) is recorded in `email_log`
     *  and counts — a guard against erroneous loops and bulk fan-out, not a
     *  business limit. */
    dailyLimit: Number(optional('EMAIL_DAILY_LIMIT', '20')),
    /** Quiet hours in UTC — no mail is sent inside the window; "22-8" wraps
     *  midnight. Empty = off. */
    quietHours: optional('EMAIL_QUIET_HOURS', ''),
    /** Account owner of the Resend project: the only address the unverified
     *  sandbox sender (`@resend.dev`) can reach. */
    ownerAddress: optional('EMAIL_OWNER_ADDRESS', ''),
    /** Sandbox mode (`EMAIL_FROM` on resend.dev) redirects every recipient to
     *  `ownerAddress` instead of failing with a provider 403. */
    sandboxFallback: optional('EMAIL_SANDBOX_FALLBACK', 'true') === 'true',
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

  /** Error tracking (Sentry). All values are BACKEND ONLY: the DSN is a write
   *  key, not a public client key, and event content is scrubbed before send. */
  sentry: {
    dsn: optional('SENTRY_DSN', ''),
    environment: optional('SENTRY_ENVIRONMENT', nodeEnv || 'development'),
    release: optional('SENTRY_RELEASE', ''),
    /** Fraction of transactions sampled; errors are always captured. */
    tracesSampleRate: Number(optional('SENTRY_TRACES_SAMPLE_RATE', '0')),
  },

  /** Uptime/cron monitor URLs (Better Stack or UptimeRobot heartbeats). One URL
   *  per scheduler; empty disables reporting for that worker. */
  heartbeats: {
    minIntervalMs: Number(optional('HEARTBEAT_MIN_INTERVAL_MS', '60000')),
    urls: {
      reminders: optional('HEARTBEAT_URL_REMINDERS', ''),
      freedSlots: optional('HEARTBEAT_URL_FREED_SLOTS', ''),
      subscriptionPayments: optional('HEARTBEAT_URL_SUBSCRIPTION_PAYMENTS', ''),
      aiJobs: optional('HEARTBEAT_URL_AI_JOBS', ''),
      editorial: optional('HEARTBEAT_URL_EDITORIAL', ''),
      webhooks: optional('HEARTBEAT_URL_WEBHOOKS', ''),
    },
  },
  /** Shared AI layer (translation today; chat and other purposes later).
   *  Providers are OpenAI-compatible chat endpoints; only providers with an
   *  API key are used, in `AI_PROVIDER_ORDER` order (default: registry order)
   *  with fallback to the next one. All keys are BACKEND ONLY. */
  ai: {
    providerOrder: optional('AI_PROVIDER_ORDER', '')
      .split(',')
      .map((value) => value.trim().toLowerCase())
      .filter(Boolean),
    /** Optional separate chain for chat purposes (falls back to providerOrder). */
    chatProviderOrder: optional('AI_CHAT_PROVIDER_ORDER', '')
      .split(',')
      .map((value) => value.trim().toLowerCase())
      .filter(Boolean),
    // A stalled provider must fall through quickly; the fast models answer a
    // 6KB translation chunk in 2-30s, so 60s is already generous.
    timeoutMs: Number(optional('AI_TIMEOUT_MS', '60000')),
    /** Serialized UI-text batch size; pinned in each saved checkpoint. */
    localeChunkMaxChars: Number(optional('AI_LOCALE_CHUNK_MAX_CHARS', '6000')),
    localeCache: optional('AI_LOCALE_CACHE', 'true') !== 'false',
    groqTranslationMaxTokens: Number(optional('AI_GROQ_TRANSLATE_MAX_TOKENS', '2048')),
    providers: {
      gemini: {
        apiKey: optional('AI_GEMINI_API_KEY', ''),
        // 3.1 Flash-Lite measured ~2x faster than 3.5 Flash-Lite on the same
        // 6KB chunk (2026-10-20) with the same translation quality.
        model: optional('AI_GEMINI_MODEL', 'gemini-3.1-flash-lite'),
        chatModel: optional('AI_GEMINI_CHAT_MODEL', ''),
        baseUrl: optional('AI_GEMINI_BASE_URL', ''),
      },
      groq: {
        apiKey: optional('AI_GROQ_API_KEY', ''),
        // gpt-oss-20b measured ~2x faster than qwen3.8-27b on a 6KB chunk
        // (2026-10-20) and its "low" reasoning costs ~16 tokens. Qwen can
        // disable reasoning with reasoning_effort=none; gpt-oss cannot.
        model: optional('AI_GROQ_MODEL', 'openai/gpt-oss-20b'),
        chatModel: optional('AI_GROQ_CHAT_MODEL', ''),
        baseUrl: optional('AI_GROQ_BASE_URL', ''),
      },
      openrouter: {
        apiKey: optional('AI_OPENROUTER_API_KEY', ''),
        // Legacy single pin, used only when every tier below is empty. Do not
        // pin one model in production: free ids disappear or 404 upstream and
        // one dead pin takes the whole fallback out. Tiers are the main path.
        model: optional('AI_OPENROUTER_MODEL', ''),
        chatModel: optional('AI_OPENROUTER_CHAT_MODEL', ''),
        baseUrl: optional('AI_OPENROUTER_BASE_URL', ''),
        // Ordered free models, tried tier by tier (non-reasoning first, then
        // light reasoning, then heavy). Each model is its own chain entry, so
        // a dead/rate-limited one just falls through to the next (probed
        // 2026-10 against the live API). Free-only guard: "openrouter/free"
        // or an id ending in ":free".
        tiers: {
          nonReasoning: optional(
            'AI_OPENROUTER_NON_REASONING_MODELS',
            'nvidia/nemotron-3.5-lightning:free,dots-studio/dots-3-note-preview:free',
          )
            .split(',')
            .map((value) => value.trim())
            .filter(Boolean),
          light: optional('AI_OPENROUTER_LIGHT_REASONING_MODELS', 'liquid/lfm-2.5-2.6b:free')
            .split(',')
            .map((value) => value.trim())
            .filter(Boolean),
          heavy: optional(
            'AI_OPENROUTER_HEAVY_REASONING_MODELS',
            'nvidia/nemotron-3-ultra-550b-a55b:free,openrouter/free',
          )
            .split(',')
            .map((value) => value.trim())
            .filter(Boolean),
        },
      },
      cloudflare: {
        apiKey: optional('AI_CLOUDFLARE_API_KEY', ''),
        accountId: optional('AI_CLOUDFLARE_ACCOUNT_ID', ''),
        // Non-reasoning Llama 3.3: Workers AI's OpenAI-compat endpoint ignores
        // thinking-off knobs for Qwen3 (probed), so avoid reasoning models here.
        model: optional('AI_CLOUDFLARE_MODEL', '@cf/meta/llama-3.3-70b-instruct-fp8-fast'),
        chatModel: optional('AI_CLOUDFLARE_CHAT_MODEL', ''),
        baseUrl: optional('AI_CLOUDFLARE_BASE_URL', ''),
      },
      mistral: {
        apiKey: optional('AI_MISTRAL_API_KEY', ''),
        model: optional('AI_MISTRAL_MODEL', 'ministral-8b-latest'),
        chatModel: optional('AI_MISTRAL_CHAT_MODEL', ''),
        baseUrl: optional('AI_MISTRAL_BASE_URL', ''),
      },
      cohere: {
        apiKey: optional('AI_COHERE_API_KEY', ''),
        model: optional('AI_COHERE_MODEL', 'command-a-03-2025'),
        chatModel: optional('AI_COHERE_CHAT_MODEL', ''),
        baseUrl: optional('AI_COHERE_BASE_URL', ''),
      },
      nvidia: {
        apiKey: optional('AI_NVIDIA_API_KEY', ''),
        model: optional('AI_NVIDIA_MODEL', 'nvidia/nemotron-3-super-120b-a12b'),
        chatModel: optional('AI_NVIDIA_CHAT_MODEL', ''),
        baseUrl: optional('AI_NVIDIA_BASE_URL', ''),
      },
      zai: {
        apiKey: optional('AI_ZAI_API_KEY', ''),
        model: optional('AI_ZAI_MODEL', 'glm-4.7-flash'),
        chatModel: optional('AI_ZAI_CHAT_MODEL', ''),
        baseUrl: optional('AI_ZAI_BASE_URL', ''),
      },
      opencode: {
        apiKey: optional('AI_OPENCODE_API_KEY', ''),
        model: optional('AI_OPENCODE_MODEL', 'deepseek-v4.1-flash'),
        chatModel: optional('AI_OPENCODE_CHAT_MODEL', ''),
        baseUrl: optional('AI_OPENCODE_BASE_URL', ''),
      },
    },
    /** Any other OpenAI-compatible endpoint. */
    custom: {
      apiKey: optional('AI_API_KEY', ''),
      baseUrl: optional('AI_BASE_URL', '').replace(/\/$/, ''),
      model: optional('AI_MODEL', ''),
    },
    limits: {
      /** Off outside production by default: dev has no restrictions. */
      enforce:
        optional('AI_ENFORCE_LIMITS', process.env.NODE_ENV === 'production' ? 'true' : 'false') ===
        'true',
      /** Entity AI-translate jobs per account per rolling 7 days (0 = unlimited). */
      entityTranslatePerWeek: Number(optional('AI_ENTITY_TRANSLATE_WEEKLY_LIMIT', '1')),
    },
  },
  /** Dedicated text-translation APIs (no token spend; character-based free
   *  tiers). Used for the UI locale file before the AI chain; the AI chain
   *  stays as automatic fallback. Both keys are BACKEND ONLY.
   *  - Google Cloud Translation v2: 500k chars/month free (billing account).
   *  - Azure Translator F0: 2M chars/month free. */
  textTranslate: {
    googleApiKey: optional('GOOGLE_TRANSLATE_API_KEY', ''),
    azureKey: optional('AZURE_TRANSLATOR_KEY', ''),
    azureRegion: optional('AZURE_TRANSLATOR_REGION', ''),
  },
  /** Isolates AI jobs and editorial settings/cycles/providers between workers.
   *  Published editorial articles remain public across scopes; this is not tenancy.
   *  A worker only
   *  claims and requeues jobs with its own scope. Dev defaults to 'dev', tests
   *  set a unique value, production defaults to 'default' (all replicas share
   *  it; the atomic claim still guarantees one worker per job). */
  jobScope:
    envJobScope || optional('JOB_SCOPE', process.env.NODE_ENV === 'production' ? 'default' : 'dev'),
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

  /** 'ameria' (live bank), 'mock' (dev/tests only; refused in production) or
   *  'disabled' (free-only launch; paid checkout returns payments_unavailable). */
  paymentProvider: paymentProviderEnv,

  ameria: {
    // Only the live bank mode needs merchant credentials; mock/disabled must
    // boot without them (never copy sandbox credentials into production just
    // to satisfy a startup check).
    clientId:
      paymentProviderEnv === 'ameria'
        ? required('AMERIA_VPOS_CLIENT_ID')
        : optional('AMERIA_VPOS_CLIENT_ID', ''),
    username:
      paymentProviderEnv === 'ameria'
        ? required('AMERIA_VPOS_USERNAME')
        : optional('AMERIA_VPOS_USERNAME', ''),
    password:
      paymentProviderEnv === 'ameria'
        ? required('AMERIA_VPOS_PASSWORD')
        : optional('AMERIA_VPOS_PASSWORD', ''),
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
