import { readFile, writeFile, rename, mkdir, statfs } from 'node:fs/promises';
import { parseEnv } from 'node:util';
import { dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import os from 'node:os';

// Provider replies and exceptions never enter the public snapshot.
export async function collectServices(env, fetchImpl = fetch, now = new Date()) {
  const services = [];
  async function probe(id, name, token, url, summarize = () => ({}), options = {}) {
    if (!token) {
      services.push({ id, name, status: 'unconfigured' });
      return;
    }
    try {
      const response = await fetchImpl(url, {
        ...options,
        headers: { Authorization: `Bearer ${token}`, ...options.headers },
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) {
        services.push({ id, name, status: 'error', code: `http_${response.status}` });
        return;
      }
      const summary = summarize(await response.json());
      services.push({ id, name, status: 'connected', ...summary });
    } catch {
      services.push({ id, name, status: 'error', code: 'request_failed' });
    }
  }
  const cf = env.CLOUDFLARE_MONITORING_API_TOKEN;
  const account = 'c089aa438bc9caef8a3da1ee224bb5de';
  await Promise.all([
    probe(
      'healthchecks',
      'Healthchecks',
      env.HEALTHCHECKS_READONLY_API_KEY,
      'https://healthchecks.io/api/v3/checks/',
      (d) => {
        if (!Array.isArray(d.checks)) throw Error();
        const checks = d.checks.map((c) => ({
          name: String(c.name).slice(0, 100),
          status: ['up', 'down', 'grace', 'new', 'paused'].includes(c.status)
            ? c.status
            : 'unknown',
          lastPing: c.last_ping || null,
        }));
        return {
          status: checks.some((c) => c.status === 'down') ? 'attention' : 'connected',
          checks,
        };
      },
      { headers: { 'X-Api-Key': env.HEALTHCHECKS_READONLY_API_KEY } },
    ),
    probe(
      'uptimerobot',
      'UptimeRobot',
      env.UPTIMEROBOT_READONLY_API_KEY,
      'https://api.uptimerobot.com/v2/getMonitors',
      (d) => {
        if (d.stat !== 'ok') throw Error();
        const checks = d.monitors.map((c) => ({
          name: String(c.friendly_name).slice(0, 100),
          status: { 0: 'paused', 1: 'new', 2: 'up', 8: 'grace', 9: 'down' }[c.status] || 'unknown',
        }));
        return {
          status: checks.some((c) => c.status === 'down') ? 'attention' : 'connected',
          checks,
        };
      },
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          api_key: env.UPTIMEROBOT_READONLY_API_KEY || '',
          format: 'json',
        }),
      },
    ),
    probe(
      'sentry',
      'Sentry',
      env.SENTRY_MONITORING_AUTH_TOKEN,
      'https://de.sentry.io/api/0/organizations/attndio/issues/?query=is%3Aunresolved%20environment%3Aproduction&limit=100',
      (d) => {
        if (!Array.isArray(d)) throw Error();
        return {
          status: d.length ? 'attention' : 'connected',
          unresolvedReturned: d.length,
          limit: 100,
        };
      },
    ),
    probe(
      'cloudflare-dns',
      'Cloudflare DNS',
      cf,
      'https://api.cloudflare.com/client/v4/zones?name=attnd.io',
      (d) => {
        if (!d.success || !d.result.length) throw Error();
        return { status: d.result.every((z) => z.status === 'active') ? 'connected' : 'attention' };
      },
    ),
    probe(
      'cloudflare-pages',
      'Cloudflare Pages',
      cf,
      `https://api.cloudflare.com/client/v4/accounts/${account}/pages/projects/attndio`,
      (d) => {
        if (!d.success) throw Error();
        return {
          status: ['failure', 'canceled'].includes(
            d.result?.canonical_deployment?.latest_stage?.status,
          )
            ? 'attention'
            : 'connected',
          checks: [
            {
              name: 'Latest production deployment',
              status: d.result?.canonical_deployment?.latest_stage?.status || 'unknown',
            },
          ],
        };
      },
    ),
    probe(
      'r2',
      'Cloudflare R2',
      cf,
      `https://api.cloudflare.com/client/v4/accounts/${account}/r2/buckets`,
      (d) => {
        if (!d.success || !d.result?.buckets?.some((b) => b.name === 'attndio-backups'))
          throw Error();
        return { bucketVisible: true };
      },
    ),
    probe(
      'supabase',
      'Supabase production',
      env.SUPABASE_MONITORING_ACCESS_TOKEN,
      'https://api.supabase.com/v1/projects/fyzchsflflierppheiix',
      (d) => ({
        status: d.status === 'ACTIVE_HEALTHY' ? 'connected' : 'attention',
        projectStatus: d.status,
      }),
    ),
    probe(
      'servitro',
      'Servitro account',
      env.SERVITRO_API_TOKEN,
      'https://platform.servitro.com/api/account',
      (d) => {
        if (!d.data) throw Error();
        return { accountAccessible: true };
      },
      { headers: { Accept: 'application/json' } },
    ),
    probe(
      'resend',
      'Resend',
      env.RESEND_MONITORING_API_KEY || env.RESEND_API_KEY,
      'https://api.resend.com/domains',
      (d) => {
        if (!Array.isArray(d.data)) throw Error();
        const sender = d.data.find((x) => x.name === 'attnd.io');
        return {
          status: sender?.status === 'verified' ? 'connected' : 'attention',
          domainStatus: sender?.status || 'missing',
        };
      },
    ),
    probe(
      'crisp',
      'Crisp',
      env.CRISP_TOKEN_KEY && env.CRISP_TOKEN_IDENTIFIER,
      `https://api.crisp.chat/v1/website/${env.CRISP_WEBSITE_ID}`,
      (d) => {
        if (d.error !== false) throw Error();
        return { workspaceAccessible: true };
      },
      {
        headers: {
          Authorization:
            'Basic ' +
            Buffer.from(`${env.CRISP_TOKEN_IDENTIFIER}:${env.CRISP_TOKEN_KEY}`).toString('base64'),
          'X-Crisp-Tier': 'website',
        },
      },
    ),
    probe(
      'github',
      'GitHub Actions',
      env.GITHUB_MONITORING_TOKEN,
      'https://api.github.com/repos/Vardan-bg/arrivio/actions/runs?per_page=5',
      (d) => {
        if (!Array.isArray(d.workflow_runs)) throw Error();
        return {
          status: d.workflow_runs.some((r) => r.conclusion === 'failure')
            ? 'attention'
            : 'connected',
          checks: d.workflow_runs.map((r) => ({ name: r.name, status: r.conclusion || r.status })),
          expiresAt: env.GITHUB_MONITORING_TOKEN_EXPIRES_AT || null,
        };
      },
      { headers: { Accept: 'application/vnd.github+json' } },
    ),
    probe(
      'expo',
      'Expo / EAS',
      env.EXPO_MONITORING_TOKEN,
      'https://api.expo.dev/graphql',
      (d) => {
        if (d.errors || !d.data?.app?.byId) throw Error();
        return { projectAccessible: true };
      },
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: 'query { app { byId(appId: "df0a99cb-dcc5-4a7a-9ac9-04b16ed5249c") { id } } }',
        }),
      },
    ),
  ]);
  return {
    generatedAt: now.toISOString(),
    services: services.sort((a, b) => a.id.localeCompare(b.id)),
  };
}

async function main() {
  const envFile = process.argv[2] || 'backend/.env.production.local';
  const destination = process.argv[3] || '.tmp/service-monitoring.json';
  const env = parseEnv(await readFile(envFile, 'utf8'));
  const snapshot = await collectServices(env);
  if (process.platform === 'linux') {
    const disk = await statfs('/');
    const diskFree = disk.bavail * disk.bsize;
    snapshot.services.push({
      id: 'vps',
      name: 'VPS resources',
      status: disk.bavail / disk.blocks < 0.1 ? 'attention' : 'connected',
      checks: [
        { name: 'Disk available (GiB)', status: (diskFree / 1073741824).toFixed(1) },
        { name: 'Memory available (GiB)', status: (os.freemem() / 1073741824).toFixed(1) },
        { name: 'CPU load (1 minute)', status: os.loadavg()[0].toFixed(2) },
      ],
    });
    snapshot.host = {
      load1: os.loadavg()[0],
      cpus: os.cpus().length,
      memoryFreeBytes: os.freemem(),
      memoryTotalBytes: os.totalmem(),
      uptimeSeconds: os.uptime(),
    };
    try {
      const backup = JSON.parse(await readFile('/var/lib/attndio-backup/status.json', 'utf8'));
      snapshot.backup = {
        ok: backup.ok === true,
        lastSuccessAt: backup.lastSuccessAt || null,
        repositoryBytes: backup.repositoryBytes || null,
      };
    } catch {
      snapshot.backup = { ok: false, lastSuccessAt: null };
    }
  }
  if (snapshot.backup)
    snapshot.services.push({
      id: 'backup',
      name: 'Verified backup freshness',
      status:
        snapshot.backup.ok &&
        Number.isFinite(Date.parse(snapshot.backup.lastSuccessAt)) &&
        Date.now() - Date.parse(snapshot.backup.lastSuccessAt) < 30 * 3600000
          ? 'connected'
          : 'attention',
      checks: [
        {
          name: 'Last successful backup (UTC)',
          status: snapshot.backup.lastSuccessAt || 'unknown',
        },
      ],
    });
  snapshot.services.sort((a, b) => a.id.localeCompare(b.id));
  await mkdir(dirname(destination), { recursive: true });
  await writeFile(destination + '.tmp', JSON.stringify(snapshot) + '\n', { mode: 0o644 });
  await rename(destination + '.tmp', destination);
  console.log(
    JSON.stringify({
      saved: true,
      services: snapshot.services.length,
      attention: snapshot.services.filter((s) => s.status === 'attention').map((s) => s.id),
      errors: snapshot.services.filter((s) => s.status === 'error').map((s) => s.id),
    }),
  );
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main().catch(() => {
    console.error('Service monitoring collection failed');
    process.exitCode = 1;
  });
