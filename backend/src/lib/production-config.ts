/**
 * Fail-closed production configuration checks.
 *
 * Pure on purpose: unit tests can exercise it without loading `config` (and
 * therefore without a database). `app.ts` calls it before registering routes,
 * so a host started with a developer overlay (localhost URLs, wildcard CORS,
 * sandbox email redirect, sandbox payment override) refuses to serve traffic.
 */

const LOOPBACK = new Set(['localhost', '0.0.0.0', '::', '::1']);
const PRIVATE_SUFFIXES = ['.local', '.localhost', '.internal', '.ts.net', '.tailscale.net'];

function unbracket(host: string): string {
  return host.toLowerCase().replace(/^\[|\]$/g, '');
}

/**
 * 0/8, 10/8, 100.64/10 (Tailscale CGNAT), 127/8, 169.254/16, 172.16/12,
 * 192.168/16, 198.18/15 and multicast/reserved ranges are never public.
 */
function privateIpv4(host: string): boolean {
  const parts = host.split('.');
  if (parts.length !== 4) return false;
  const octets = parts.map(Number);
  if (octets.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false;
  const [a, b] = octets;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

/** Loopback, unspecified, IPv4-mapped private, ULA (fc00::/7), link-local (fe80::/10). */
function privateIpv6(host: string): boolean {
  if (host === '::' || host === '::1') return true;
  // IPv4-mapped addresses (::ffff:...) are never a real public origin; the URL
  // parser may rewrite the embedded IPv4 as hex, so reject the whole prefix.
  if (host.startsWith('::ffff:')) return true;
  return /^f[cd][0-9a-f]{2}:/.test(host) || /^fe[89ab][0-9a-f]:/.test(host);
}

/** True for localhost, private/reserved IPs and developer-only DNS suffixes. */
export function isPrivateHost(rawHost: string): boolean {
  const host = unbracket(rawHost);
  if (!host) return true;
  if (LOOPBACK.has(host)) return true;
  // A single-label host only resolves through a local search domain.
  if (!host.includes('.') && !host.includes(':')) return true;
  if (privateIpv4(host) || privateIpv6(host)) return true;
  if (PRIVATE_SUFFIXES.some((suffix) => host.endsWith(suffix))) return true;
  if (host === 'host.docker.internal') return true;
  return false;
}

/** True for an HTTPS URL that may be advertised to public clients. */
export function isPublicHttpsUrl(raw: string | undefined | null): boolean {
  if (!raw) return false;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:') return false;
  return !isPrivateHost(url.hostname);
}

export type ProductionConfigInput = {
  nodeEnv?: string;
  publicApiUrl: string;
  appWebUrl: string;
  corsOrigin: string;
  paymentMode: string;
  emailProvider?: string;
  emailSandboxFallback?: boolean;
  ameriaTestOverride?: boolean;
  attendanceEncryptionKey?: string;
  /** The dedicated key, not the auth-secret fallback. */
  attendanceEncryptionKeyDedicated?: boolean;
  databaseUrl?: string;
  supabaseUrl?: string;
  discoveryEnabled?: boolean;
  discoverySiteUrl?: string;
  /** Must be set explicitly: request.ip drives the auth/RSVP rate limits. */
  trustProxyConfigured?: boolean;
  trustProxy?: boolean | number | string[];
  bodyLimitBytes?: number;
  /** Backend Sentry DSN; production must report errors somewhere. */
  sentryDsn?: string;
  envFiles?: string[];
};

/** Human-readable deployment blockers; empty means production-safe. */
export function productionConfigIssues(input: ProductionConfigInput): string[] {
  if (input.nodeEnv !== 'production') return [];
  const issues: string[] = [];

  if (!isPublicHttpsUrl(input.publicApiUrl)) {
    issues.push(
      `PUBLIC_API_URL must be a public HTTPS origin (got "${input.publicApiUrl}"); ` +
        'the bank callback and API clients cannot use localhost/private hosts.',
    );
  }
  if (!isPublicHttpsUrl(input.appWebUrl)) {
    issues.push(
      `APP_WEB_URL must be a public HTTPS origin (got "${input.appWebUrl}"); ` +
        'email links and payment redirects fall back to a dev server otherwise.',
    );
  }

  try {
    const apiHost = new URL(input.publicApiUrl).hostname.replace(/^www\./, '');
    const webHost = new URL(input.appWebUrl).hostname.replace(/^www\./, '');
    if (apiHost === webHost) {
      issues.push(
        `PUBLIC_API_URL and APP_WEB_URL use the same host (${apiHost}); ` +
          'the API needs its own production hostname.',
      );
    }
  } catch {
    /* covered by the URL checks */
  }

  if (input.databaseUrl) {
    try {
      const database = new URL(input.databaseUrl);
      const host = database.hostname.toLowerCase();
      if (
        !['postgres:', 'postgresql:'].includes(database.protocol) ||
        isPrivateHost(host)
      ) {
        issues.push(
          'DATABASE_URL points at a local/private Postgres host; production must use the hosted database.',
        );
      }
    } catch {
      issues.push('DATABASE_URL is not a valid Postgres URL.');
    }
  }
  if (input.attendanceEncryptionKeyDedicated === false) {
    issues.push(
      'ATTENDANCE_ENCRYPTION_KEY must be set explicitly in production; the auth-secret fallback strands ciphertext on rotation.',
    );
  }

  const origins = input.corsOrigin.split(',').map((origin) => origin.trim()).filter(Boolean);
  if (origins.length === 0 || origins.includes('*')) {
    issues.push(
      'CORS_ORIGIN=* is not allowed in production; list the public web origins explicitly.',
    );
  } else {
    for (const origin of origins) {
      if (!isPublicHttpsUrl(origin)) {
        issues.push(`CORS_ORIGIN entry "${origin}" is not a public HTTPS origin.`);
      }
    }
  }

  if (input.paymentMode === 'mock') {
    issues.push(
      'PAYMENT_PROVIDER=mock is a development fake checkout; use disabled (free-only launch) or ameria.',
    );
  }
  if (input.ameriaTestOverride) {
    issues.push('AMERIA_TEST_OVERRIDE=true forces sandbox amounts; it must be false in production.');
  }
  if (
    (input.emailProvider ?? 'none').toLowerCase() === 'resend' &&
    input.emailSandboxFallback !== false
  ) {
    issues.push(
      'EMAIL_SANDBOX_FALLBACK=true redirects every recipient to the Resend owner; ' +
        'set it to false (and verify the sending domain) before production mail.',
    );
  }
  if (!input.attendanceEncryptionKey) {
    issues.push(
      'ATTENDANCE_ENCRYPTION_KEY is empty; set a stable key before storing attendance/editorial secrets.',
    );
  }
  if (input.supabaseUrl && !isPublicHttpsUrl(input.supabaseUrl)) {
    issues.push(
      `SUPABASE_URL must be an HTTPS origin in production (got "${input.supabaseUrl}").`,
    );
  }
  if (input.discoveryEnabled && !isPublicHttpsUrl(input.discoverySiteUrl)) {
    issues.push(
      'DISCOVERY_DEPLOY_ENABLED=true requires DISCOVERY_SITE_URL to be the public HTTPS site origin.',
    );
  }

  // Rate limits key on request.ip. Behind an edge/proxy with trustProxy off
  // every client shares one bucket; trusting every hop lets a direct client
  // spoof X-Forwarded-For. The operator must choose consciously.
  if (!input.trustProxyConfigured) {
    issues.push(
      'TRUST_PROXY is not set; use the proxy hop count (usually 1) or the proxy CIDRs, ' +
        'or false when the API is directly exposed. Auth rate limits key on the client IP.',
    );
  } else if (input.trustProxy === true) {
    issues.push(
      'TRUST_PROXY=true trusts every X-Forwarded-For hop and can be spoofed; ' +
        'set the proxy hop count (usually 1) or the proxy CIDRs instead.',
    );
  }

  const bodyLimit = input.bodyLimitBytes;
  if (bodyLimit !== undefined && (!Number.isInteger(bodyLimit) || bodyLimit < 1024)) {
    issues.push(
      `BODY_LIMIT_BYTES must be a whole number of at least 1024 (got "${bodyLimit}").`,
    );
  }
  if (!input.sentryDsn) {
    issues.push(
      'SENTRY_DSN is empty; production without error reporting cannot detect a broken request path. ' +
        'Create a Sentry project for the API and set its DSN on the backend host.',
    );
  }
  for (const file of input.envFiles ?? []) {
    const name = file.replace(/\\/g, '/').split('/').pop();
    if (name === '.env' || name === '.env.local') {
      issues.push(
        `the production process loaded ${file}; developer env files must never participate in a production run.`,
      );
    }
  }

  return issues;
}

export function assertProductionConfig(input: ProductionConfigInput): void {
  const issues = productionConfigIssues(input);
  if (issues.length) {
    throw new Error(
      ['Production configuration is not deployable:', ...issues.map((issue) => `  - ${issue}`)].join(
        '\n',
      ) +
        '\nSee docs/PRODUCTION_REHEARSAL.md and backend/.env.production.example.',
    );
  }
}
