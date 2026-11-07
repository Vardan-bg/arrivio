import { readFile, writeFile, rename, mkdir, statfs } from 'node:fs/promises';
import { parseEnv } from 'node:util';
import { dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import os from 'node:os';

// Provider replies and exceptions never enter the public snapshot.
const HISTORY_WINDOW_MS = 24 * 60 * 60 * 1000;
const HISTORY_LIMIT = 720;
const HISTORY_USAGE_METRICS = [
  'r2Storage',
  'r2ClassA',
  'r2ClassB',
  'pagesBuilds',
  'resendMonthlyEmails',
  'resendDailyEmails',
  'sentryLogBytes',
  'healthchecksChecks',
  'uptimeRobotMonitors',
];
const FREE = {
  r2StorageBytes: 10_000_000_000,
  r2ClassA: 1_000_000,
  r2ClassB: 10_000_000,
  pagesBuilds: 500,
  resendMonthlyEmails: 3_000,
  resendDailyEmails: 100,
  sentryLogBytes: 5_000_000_000,
  healthchecksChecks: 20,
  uptimeRobotMonitors: 50,
};
const R2_CLASS_A = new Set([
  'CompleteMultipartUpload',
  'CopyObject',
  'CreateBucket',
  'CreateMultipartUpload',
  'InitiateMultipartUpload',
  'ListBuckets',
  'ListMultipartUploads',
  'ListObjects',
  'ListParts',
  'PutBucketCors',
  'PutBucketLifecycleConfiguration',
  'PutBucketVersioning',
  'PutObject',
  'UploadPart',
]);
const R2_CLASS_B = new Set([
  'GetBucketCors',
  'GetBucketEncryption',
  'GetBucketLifecycleConfiguration',
  'GetBucketLocation',
  'GetBucketVersioning',
  'GetObject',
  'GetObjectAttributes',
  'HeadBucket',
  'HeadObject',
  'ListObjectVersions',
]);

export function appendResourceHistory(previous, point, now = Date.parse(point.at)) {
  const keys = [
    'diskFreeBytes',
    'diskTotalBytes',
    'memoryFreeBytes',
    'memoryTotalBytes',
    'cpuLoad1',
    'repositoryBytes',
    'r2StorageBytes',
  ];
  const validUsage = (usage) =>
    usage == null ||
    (typeof usage === 'object' &&
      !Array.isArray(usage) &&
      Object.entries(usage).every(
        ([metric, value]) =>
          HISTORY_USAGE_METRICS.includes(metric) && Number.isFinite(value) && value >= 0,
      ));
  const history = Array.isArray(previous)
    ? previous.filter((entry) => {
        const time = Date.parse(entry?.at);
        return (
          Number.isFinite(time) &&
          time >= now - HISTORY_WINDOW_MS &&
          time <= now + 60_000 &&
          keys.every(
            (key) => entry[key] == null || (Number.isFinite(entry[key]) && entry[key] >= 0),
          ) &&
          validUsage(entry.usage)
        );
      })
    : [];
  if (history.at(-1)?.at !== point.at) history.push(point);
  return history.slice(-HISTORY_LIMIT);
}

export async function collectServices(env, fetchImpl = fetch, now = new Date(), previous = null) {
  const services = [];
  const cachedServices = new Map(
    (previous?.services || []).map((service) => [service.id, service]),
  );
  const cached = (id, maxAgeMs) => {
    const service = cachedServices.get(id);
    const checkedAt = Date.parse(service?.usageCheckedAt);
    const age = now.getTime() - checkedAt;
    const ttl = service?.status === 'error' ? 2 * 60_000 : maxAgeMs;
    return service && Number.isFinite(checkedAt) && age >= 0 && age < ttl ? service : null;
  };
  const requestJson = async (url, options = {}) => {
    const response = await fetchImpl(url, {
      ...options,
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) {
      const error = new Error();
      error.code = `http_${response.status}`;
      throw error;
    }
    return response.json();
  };
  const usageProbe = async (id, name, token, maxAgeMs, collect) => {
    if (!token) {
      services.push({ id, name, status: 'unconfigured' });
      return;
    }
    const cachedService = cached(id, maxAgeMs);
    if (cachedService) {
      services.push(cachedService);
      return;
    }
    try {
      const summary = await collect(requestJson);
      services.push({
        id,
        name,
        status: 'connected',
        usageCheckedAt: now.toISOString(),
        ...summary,
      });
    } catch (error) {
      services.push({
        id,
        name,
        status: 'error',
        code: error?.code && /^http_\d{3}$/.test(error.code) ? error.code : 'request_failed',
        usageCheckedAt: now.toISOString(),
      });
    }
  };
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
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
  const monthEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString();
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
          status:
            checks.length === 0 || checks.some((c) => c.status === 'down')
              ? 'attention'
              : 'connected',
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
          lastCheckAt:
            Number.isFinite(Number(c.last_check_time)) && Number(c.last_check_time) > 0
              ? new Date(Number(c.last_check_time) * 1000).toISOString()
              : null,
        }));
        return {
          status:
            checks.length === 0 || checks.some((c) => c.status === 'down')
              ? 'attention'
              : 'connected',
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
          unresolvedLimitReached: d.length >= 100,
        };
      },
    ),
    probe(
      'cloudflare-pages',
      'Cloudflare Pages',
      cf,
      `https://api.cloudflare.com/client/v4/accounts/${account}/pages/projects/attndio`,
      (d) => {
        if (!d.success) throw Error();
        const deployment = d.result?.canonical_deployment;
        const stage = deployment?.latest_stage;
        return {
          status: ['failure', 'canceled'].includes(stage?.status) ? 'attention' : 'connected',
          latestDeploymentStatus: stage?.status || 'unknown',
          latestDeploymentAt: stage?.ended_on || deployment?.created_on || null,
        };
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
          checks: d.workflow_runs.map((r) => ({
            name: String(r.name).slice(0, 100),
            status: String(r.conclusion || r.status).slice(0, 40),
            updatedAt: r.updated_at || null,
          })),
          expiresAt: env.GITHUB_MONITORING_TOKEN_EXPIRES_AT || null,
        };
      },
      { headers: { Accept: 'application/vnd.github+json' } },
    ),
  ]);
  const checkService = (id, metric, limit, unit) => {
    const service = services.find((row) => row.id === id);
    if (service?.status === 'connected') {
      service.usageCheckedAt = now.toISOString();
      service.usage = [
        {
          metric,
          used: service.checks.length,
          limit,
          unit,
          period: 'current',
          estimated: false,
        },
      ];
    }
  };
  checkService('healthchecks', 'healthchecksChecks', FREE.healthchecksChecks, 'checks');
  checkService('uptimerobot', 'uptimeRobotMonitors', FREE.uptimeRobotMonitors, 'monitors');

  await Promise.all([
    usageProbe(
      'cloudflare-pages-usage',
      'Cloudflare Pages usage',
      cf,
      15 * 60_000,
      async (getJson) => {
        const base = `https://api.cloudflare.com/client/v4/accounts/${account}/pages/projects/attndio/deployments`;
        const firstPage = await getJson(`${base}?per_page=25&page=1`, {
          headers: { Authorization: `Bearer ${cf}` },
        });
        if (!firstPage.success || !Array.isArray(firstPage.result)) throw Error();
        const totalPages = Math.max(1, Number(firstPage.result_info?.total_pages) || 1);
        if (!Number.isInteger(totalPages)) throw Error();
        const pages = Math.min(totalPages, 20);
        const deployments = [...firstPage.result];
        for (let page = 2; page <= pages; page++) {
          const next = await getJson(`${base}?per_page=25&page=${page}`, {
            headers: { Authorization: `Bearer ${cf}` },
          });
          if (!next.success || !Array.isArray(next.result)) throw Error();
          deployments.push(...next.result);
        }
        const monthBuilds = deployments.filter((deployment) => {
          const created = Date.parse(deployment.created_on);
          return (
            Number.isFinite(created) && created >= Date.parse(monthStart) && created < now.getTime()
          );
        }).length;
        return {
          usage: [
            {
              metric: 'pagesBuilds',
              used: monthBuilds,
              limit: FREE.pagesBuilds,
              unit: 'builds',
              period: 'monthToDate',
              estimated: totalPages > pages,
            },
          ],
        };
      },
    ),

    usageProbe(
      'resend-usage',
      'Resend usage',
      env.RESEND_MONITORING_API_KEY || env.RESEND_API_KEY,
      15 * 60_000,
      async (getJson) => {
        const token = env.RESEND_MONITORING_API_KEY || env.RESEND_API_KEY;
        let page = await getJson('https://api.resend.com/emails?limit=100', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!Array.isArray(page.data) || typeof page.has_more !== 'boolean') throw Error();
        const messages = [...page.data];
        let cursor = messages.at(-1)?.id;
        for (let index = 0; page.has_more && index < 30; index++) {
          if (!cursor) throw Error();
          page = await getJson(
            `https://api.resend.com/emails?limit=100&after=${encodeURIComponent(cursor)}`,
            { headers: { Authorization: `Bearer ${token}` } },
          );
          if (!Array.isArray(page.data) || typeof page.has_more !== 'boolean') throw Error();
          messages.push(...page.data);
          cursor = page.data.at(-1)?.id;
        }
        if (page.has_more) throw Error();
        const timestamps = messages.map((message) => Date.parse(message.created_at));
        if (timestamps.some((stamp) => !Number.isFinite(stamp))) throw Error();
        const start = Date.parse(monthStart);
        const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
        return {
          usage: [
            {
              metric: 'resendMonthlyEmails',
              used: timestamps.filter((stamp) => stamp >= start && stamp <= now.getTime()).length,
              limit: FREE.resendMonthlyEmails,
              unit: 'emails',
              period: 'monthToDate',
              estimated: true,
            },
            {
              metric: 'resendDailyEmails',
              used: timestamps.filter((stamp) => stamp >= today && stamp <= now.getTime()).length,
              limit: FREE.resendDailyEmails,
              unit: 'emails',
              period: 'today',
              estimated: true,
            },
          ],
        };
      },
    ),

    usageProbe('r2', 'Cloudflare R2', cf, 15 * 60_000, async (getJson) => {
      const query = `query { viewer { accounts(filter: { accountTag: "${account}" }) { r2StorageAdaptiveGroups(limit: 10000, filter: { bucketName: "attndio-backups", datetime_geq: "${monthStart}", datetime_lt: "${monthEnd}" }) { dimensions { datetime bucketName } max { payloadSize metadataSize objectCount } } r2OperationsAdaptiveGroups(limit: 10000, filter: { bucketName: "attndio-backups", datetime_geq: "${monthStart}", datetime_lt: "${monthEnd}" }) { dimensions { actionType bucketName datetime } sum { requests } } } } }`;
      const response = await getJson('https://api.cloudflare.com/client/v4/graphql', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cf}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ query }),
      });
      if (response.errors?.length) throw Error();
      const accountData = response.data?.viewer?.accounts?.[0];
      const storage = accountData?.r2StorageAdaptiveGroups;
      const operations = accountData?.r2OperationsAdaptiveGroups;
      if (!Array.isArray(storage) || !Array.isArray(operations)) throw Error();
      const storageBytes = storage.reduce(
        (max, row) =>
          Math.max(max, Number(row.max?.payloadSize || 0) + Number(row.max?.metadataSize || 0)),
        0,
      );
      if (!Number.isFinite(storageBytes)) throw Error();
      const totals = { classA: 0, classB: 0, unclassified: 0 };
      for (const row of operations) {
        const count = Number(row.sum?.requests);
        if (!Number.isFinite(count) || count < 0) throw Error();
        if (R2_CLASS_A.has(row.dimensions?.actionType)) totals.classA += count;
        else if (R2_CLASS_B.has(row.dimensions?.actionType)) totals.classB += count;
        else totals.unclassified += count;
      }
      const truncated = storage.length >= 10_000 || operations.length >= 10_000;
      return {
        status: storage.length && !truncated ? 'connected' : 'attention',
        usage: [
          {
            metric: 'r2Storage',
            used: storageBytes,
            limit: FREE.r2StorageBytes,
            unit: 'bytes',
            period: 'observedPeak',
            estimated: true,
          },
          {
            metric: 'r2ClassA',
            used: totals.classA,
            limit: FREE.r2ClassA,
            unit: 'requests',
            period: 'monthToDate',
            estimated: truncated || totals.unclassified > 0,
          },
          {
            metric: 'r2ClassB',
            used: totals.classB,
            limit: FREE.r2ClassB,
            unit: 'requests',
            period: 'monthToDate',
            estimated: truncated || totals.unclassified > 0,
          },
        ],
        details: [
          {
            metric: 'r2Objects',
            value: Math.max(0, ...storage.map((row) => Number(row.max?.objectCount || 0))),
            unit: 'objects',
          },
          { metric: 'r2UnclassifiedRequests', value: totals.unclassified, unit: 'requests' },
        ],
      };
    }),

    usageProbe(
      'sentry-usage',
      'Sentry usage',
      env.SENTRY_MONITORING_AUTH_TOKEN,
      15 * 60_000,
      async (getJson) => {
        const stats = await getJson(
          'https://de.sentry.io/api/0/organizations/attndio/stats_v2/?statsPeriod=30d&field=sum(quantity)&groupBy=category',
          { headers: { Authorization: `Bearer ${env.SENTRY_MONITORING_AUTH_TOKEN}` } },
        );
        if (!Array.isArray(stats.groups)) throw Error();
        const totals = Object.fromEntries(
          stats.groups
            .filter((group) =>
              ['error', 'span', 'log_byte', 'log_item'].includes(group.by?.category),
            )
            .map((group) => [group.by.category, Number(group.totals?.['sum(quantity)'])]),
        );
        if (Object.values(totals).some((value) => !Number.isFinite(value) || value < 0))
          throw Error();
        return {
          usage: [
            {
              metric: 'sentryLogBytes',
              used: totals.log_byte || 0,
              limit: FREE.sentryLogBytes,
              unit: 'bytes',
              period: 'rolling30d',
              estimated: true,
            },
          ],
          details: [
            { metric: 'sentryErrors', value: totals.error || 0, unit: 'events' },
            { metric: 'sentrySpans', value: totals.span || 0, unit: 'events' },
            { metric: 'sentryLogItems', value: totals.log_item || 0, unit: 'events' },
          ],
        };
      },
    ),

    usageProbe(
      'servitro',
      'Servitro VPS capacity',
      env.SERVITRO_API_TOKEN,
      6 * 60 * 60_000,
      async (getJson) => {
        const response = await getJson('https://platform.servitro.com/api/server', {
          headers: { Authorization: `Bearer ${env.SERVITRO_API_TOKEN}` },
        });
        if (!Array.isArray(response.data) || response.data.length === 0) throw Error();
        const server = response.data[0];
        const cpuCount = Number.parseFloat(server.cpu);
        const memoryBytes = Number.parseFloat(server.memory) * 1_000_000;
        const networkLimitGb = Number.parseFloat(server.network?.primary?.limit);
        const disks = Array.isArray(server.storage)
          ? server.storage.filter((disk) => disk.enabled === true)
          : [];
        const storageBytes = disks.reduce(
          (sum, disk) => sum + Number.parseFloat(disk.capacity) * 1_000_000_000,
          0,
        );
        if (
          !Number.isFinite(cpuCount) ||
          !Number.isFinite(memoryBytes) ||
          !Number.isFinite(storageBytes) ||
          !Number.isFinite(networkLimitGb)
        )
          throw Error();
        return {
          details: [
            { metric: 'servitroCpu', value: cpuCount, unit: 'cores' },
            { metric: 'servitroMemory', value: memoryBytes, unit: 'bytes' },
            { metric: 'servitroStorage', value: storageBytes, unit: 'bytes' },
            { metric: 'servitroNetworkLimit', value: networkLimitGb, unit: 'gigabytes' },
          ],
        };
      },
    ),
  ]);
  const r2StorageBytes =
    services
      .find((service) => service.id === 'r2')
      ?.usage?.find((metric) => metric.metric === 'r2Storage')?.used ?? null;
  return {
    generatedAt: now.toISOString(),
    ...(r2StorageBytes == null ? {} : { r2StorageBytes }),
    services: services.sort((a, b) => a.id.localeCompare(b.id)),
  };
}

async function main() {
  const envFile = process.argv[2] || 'backend/.env.production.local';
  const destination = process.argv[3] || '.tmp/service-monitoring.json';
  const env = parseEnv(await readFile(envFile, 'utf8'));
  let previousSnapshot = null;
  try {
    previousSnapshot = JSON.parse(await readFile(destination, 'utf8'));
  } catch {
    // The first collection starts without cached service usage or history.
  }
  const snapshot = await collectServices(env, fetch, new Date(), previousSnapshot);
  if (process.platform === 'linux') {
    const disk = await statfs('/');
    const diskFree = disk.bavail * disk.bsize;
    const diskTotal = disk.blocks * disk.bsize;
    const memoryFree = os.freemem();
    const memoryTotal = os.totalmem();
    const cpuLoad1 = os.loadavg()[0];
    const cpuCount = os.cpus().length;
    snapshot.services.push({
      id: 'vps',
      name: 'VPS resources',
      status:
        diskTotal <= 0 ||
        diskFree / diskTotal < 0.1 ||
        memoryTotal <= 0 ||
        memoryFree / memoryTotal < 0.05
          ? 'attention'
          : 'connected',
      checks: [
        { name: 'Disk available (GiB)', status: (diskFree / 1073741824).toFixed(1) },
        { name: 'Memory available (GiB)', status: (memoryFree / 1073741824).toFixed(1) },
        { name: 'CPU load (1 minute)', status: cpuLoad1.toFixed(2) },
      ],
    });
    snapshot.host = {
      diskFreeBytes: diskFree,
      diskTotalBytes: diskTotal,
      cpuLoad1,
      cpuCount,
      memoryFreeBytes: memoryFree,
      memoryTotalBytes: memoryTotal,
      uptimeSeconds: os.uptime(),
    };
    try {
      const backup = JSON.parse(await readFile('/var/lib/attndio-backup/status.json', 'utf8'));
      snapshot.backup = {
        ok: backup.ok === true,
        lastSuccessAt: backup.lastSuccessAt || null,
        repositoryBytes: backup.repositoryBytes ?? null,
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
  const usage = Object.fromEntries(
    snapshot.services.flatMap((service) =>
      service.usageCheckedAt === snapshot.generatedAt
        ? (service.usage ?? []).map(({ metric, used }) => [metric, used])
        : [],
    ),
  );
  snapshot.history = appendResourceHistory(
    previousSnapshot?.history,
    {
      at: snapshot.generatedAt,
      diskFreeBytes: snapshot.host?.diskFreeBytes ?? null,
      diskTotalBytes: snapshot.host?.diskTotalBytes ?? null,
      memoryFreeBytes: snapshot.host?.memoryFreeBytes ?? null,
      memoryTotalBytes: snapshot.host?.memoryTotalBytes ?? null,
      cpuLoad1: snapshot.host?.cpuLoad1 ?? null,
      repositoryBytes: snapshot.backup?.repositoryBytes ?? null,
      r2StorageBytes: snapshot.r2StorageBytes ?? null,
      usage,
    },
    Date.parse(snapshot.generatedAt),
  );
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
