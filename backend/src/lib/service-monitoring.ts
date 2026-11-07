import { readFile } from 'node:fs/promises';

export type ServiceMonitoring = {
  generatedAt: string | null;
  stale: boolean;
  host?: {
    diskFreeBytes: number;
    diskTotalBytes: number;
    memoryFreeBytes: number;
    memoryTotalBytes: number;
    cpuLoad1: number;
    cpuCount: number;
    uptimeSeconds: number;
  };
  backup?: {
    ok: boolean;
    lastSuccessAt: string | null;
    repositoryBytes: number | null;
  };
  r2StorageBytes?: number;
  history: {
    at: string;
    diskFreeBytes: number | null;
    diskTotalBytes: number | null;
    memoryFreeBytes: number | null;
    memoryTotalBytes: number | null;
    cpuLoad1: number | null;
    repositoryBytes: number | null;
    r2StorageBytes: number | null;
    usage?: Partial<Record<UsageMetric, number>>;
  }[];
  services: {
    id: string;
    name: string;
    status: string;
    code?: string;
    checks: {
      name: string;
      status: string;
      lastPing?: string | null;
      lastCheckAt?: string | null;
      updatedAt?: string | null;
    }[];
    unresolvedReturned?: number;
    unresolvedLimitReached?: boolean;
    expiresAt?: string;
    domainStatus?: string;
    projectStatus?: string;
    latestDeploymentStatus?: string;
    latestDeploymentAt?: string | null;
    usageCheckedAt?: string | null;
    usage?: {
      metric: UsageMetric;
      used: number;
      limit: number;
      unit: string;
      period: string;
      estimated: boolean;
    }[];
    details?: { metric: string; value: number; unit: string }[];
  }[];
};
const statuses = ['connected', 'attention', 'error', 'unconfigured'];
const usageMetrics = [
  'r2Storage',
  'r2ClassA',
  'r2ClassB',
  'pagesBuilds',
  'resendMonthlyEmails',
  'resendDailyEmails',
  'sentryLogBytes',
  'healthchecksChecks',
  'uptimeRobotMonitors',
] as const;
type UsageMetric = (typeof usageMetrics)[number];
const isUsageMetric = (value: string): value is UsageMetric =>
  usageMetrics.some((metric) => metric === value);
const detailMetrics = [
  'r2Objects',
  'r2UnclassifiedRequests',
  'sentryErrors',
  'sentrySpans',
  'sentryLogItems',
  'servitroCpu',
  'servitroMemory',
  'servitroStorage',
  'servitroNetworkLimit',
];
const usageUnits = ['bytes', 'requests', 'builds', 'emails', 'checks', 'monitors'];
const detailUnits = ['bytes', 'requests', 'objects', 'events', 'cores', 'gigabytes'];
const usagePeriods = ['current', 'monthToDate', 'today', 'rolling30d', 'observedPeak'];
const finiteNonNegative = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0;
const sanitizedHost = (value: unknown): ServiceMonitoring['host'] => {
  if (!value || typeof value !== 'object') return undefined;
  const row = value as Record<string, unknown>;
  const {
    diskFreeBytes,
    diskTotalBytes,
    memoryFreeBytes,
    memoryTotalBytes,
    cpuLoad1,
    cpuCount,
    uptimeSeconds,
  } = row;
  if (
    !finiteNonNegative(diskFreeBytes) ||
    !finiteNonNegative(diskTotalBytes) ||
    diskTotalBytes === 0 ||
    diskFreeBytes > diskTotalBytes ||
    !finiteNonNegative(memoryFreeBytes) ||
    !finiteNonNegative(memoryTotalBytes) ||
    memoryTotalBytes === 0 ||
    memoryFreeBytes > memoryTotalBytes ||
    !finiteNonNegative(cpuLoad1) ||
    !finiteNonNegative(cpuCount) ||
    cpuCount === 0 ||
    !finiteNonNegative(uptimeSeconds)
  )
    return undefined;
  return {
    diskFreeBytes,
    diskTotalBytes,
    memoryFreeBytes,
    memoryTotalBytes,
    cpuLoad1,
    cpuCount,
    uptimeSeconds,
  };
};
const timestamp = (value: unknown): string | null => {
  if (typeof value !== 'string') return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
};

/** Read only the collector's sanitized fields. Never expose environment or raw replies. */
export async function readServiceMonitoring(
  path = process.env.SERVICE_MONITORING_STATUS_FILE || '/var/lib/attndio-monitoring/status.json',
  now = Date.now(),
): Promise<ServiceMonitoring> {
  try {
    const value = JSON.parse(await readFile(path, 'utf8'));
    const stamp = Date.parse(value.generatedAt);
    if (!Number.isFinite(stamp) || stamp > now + 60_000 || !Array.isArray(value.services))
      throw new Error();
    const host = sanitizedHost(value.host);
    return {
      generatedAt: new Date(stamp).toISOString(),
      stale: now - stamp > 10 * 60_000,
      ...(host ? { host } : {}),
      ...(value.backup && typeof value.backup === 'object'
        ? {
            backup: {
              ok: value.backup.ok === true,
              lastSuccessAt: timestamp(value.backup.lastSuccessAt),
              repositoryBytes: finiteNonNegative(value.backup.repositoryBytes)
                ? value.backup.repositoryBytes
                : null,
            },
          }
        : {}),
      ...(finiteNonNegative(value.r2StorageBytes) ? { r2StorageBytes: value.r2StorageBytes } : {}),
      history: Array.isArray(value.history)
        ? value.history.slice(-720).flatMap((point: Record<string, unknown>) => {
            const at = timestamp(point.at);
            if (!at || Date.parse(at) > now + 60_000 || Date.parse(at) < now - 24 * 60 * 60_000)
              return [];
            return [
              {
                at,
                diskFreeBytes: finiteNonNegative(point.diskFreeBytes) ? point.diskFreeBytes : null,
                diskTotalBytes: finiteNonNegative(point.diskTotalBytes)
                  ? point.diskTotalBytes
                  : null,
                memoryFreeBytes: finiteNonNegative(point.memoryFreeBytes)
                  ? point.memoryFreeBytes
                  : null,
                memoryTotalBytes: finiteNonNegative(point.memoryTotalBytes)
                  ? point.memoryTotalBytes
                  : null,
                cpuLoad1: finiteNonNegative(point.cpuLoad1) ? point.cpuLoad1 : null,
                repositoryBytes: finiteNonNegative(point.repositoryBytes)
                  ? point.repositoryBytes
                  : null,
                r2StorageBytes: finiteNonNegative(point.r2StorageBytes)
                  ? point.r2StorageBytes
                  : null,
                usage:
                  point.usage && typeof point.usage === 'object' && !Array.isArray(point.usage)
                    ? Object.fromEntries(
                        usageMetrics.flatMap((metric) =>
                          finiteNonNegative((point.usage as Record<string, unknown>)[metric])
                            ? [[metric, (point.usage as Record<string, number>)[metric]]]
                            : [],
                        ),
                      )
                    : {},
              },
            ];
          })
        : [],
      services: value.services.slice(0, 50).map((row: Record<string, unknown>) => ({
        id: String(row.id).slice(0, 80),
        name: String(row.name).slice(0, 100),
        status: statuses.includes(String(row.status)) ? String(row.status) : 'error',
        ...(typeof row.code === 'string' && /^(http_\d{3}|request_failed)$/.test(row.code)
          ? { code: row.code }
          : {}),
        checks: Array.isArray(row.checks)
          ? row.checks.slice(0, 100).map((check: Record<string, unknown>) => ({
              name: String(check.name).slice(0, 100),
              status: String(check.status).slice(0, 40),
              ...(typeof check.lastPing === 'string' || check.lastPing === null
                ? { lastPing: timestamp(check.lastPing) }
                : {}),
              ...(typeof check.lastCheckAt === 'string' || check.lastCheckAt === null
                ? { lastCheckAt: timestamp(check.lastCheckAt) }
                : {}),
              ...(typeof check.updatedAt === 'string' || check.updatedAt === null
                ? { updatedAt: timestamp(check.updatedAt) }
                : {}),
            }))
          : [],
        ...(typeof row.unresolvedReturned === 'number'
          ? { unresolvedReturned: row.unresolvedReturned }
          : {}),
        ...(typeof row.unresolvedLimitReached === 'boolean'
          ? { unresolvedLimitReached: row.unresolvedLimitReached }
          : {}),
        ...(typeof row.expiresAt === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(row.expiresAt)
          ? { expiresAt: row.expiresAt }
          : {}),
        ...(typeof row.domainStatus === 'string'
          ? { domainStatus: row.domainStatus.slice(0, 40) }
          : {}),
        ...(typeof row.projectStatus === 'string'
          ? { projectStatus: row.projectStatus.slice(0, 40) }
          : {}),
        ...(typeof row.latestDeploymentStatus === 'string'
          ? { latestDeploymentStatus: row.latestDeploymentStatus.slice(0, 40) }
          : {}),
        ...(row.latestDeploymentAt === null || typeof row.latestDeploymentAt === 'string'
          ? { latestDeploymentAt: timestamp(row.latestDeploymentAt) }
          : {}),
        ...(row.usageCheckedAt === null || typeof row.usageCheckedAt === 'string'
          ? { usageCheckedAt: timestamp(row.usageCheckedAt) }
          : {}),
        ...(Array.isArray(row.usage)
          ? {
              usage: row.usage.slice(0, 20).flatMap((usage: Record<string, unknown>) => {
                if (
                  typeof usage.metric !== 'string' ||
                  !isUsageMetric(usage.metric) ||
                  !finiteNonNegative(usage.used) ||
                  !finiteNonNegative(usage.limit) ||
                  usage.limit === 0 ||
                  typeof usage.unit !== 'string' ||
                  !usageUnits.includes(usage.unit) ||
                  typeof usage.period !== 'string' ||
                  !usagePeriods.includes(usage.period)
                )
                  return [];
                return [
                  {
                    metric: usage.metric,
                    used: usage.used,
                    limit: usage.limit,
                    unit: usage.unit,
                    period: usage.period,
                    estimated: usage.estimated === true,
                  },
                ];
              }),
            }
          : {}),
        ...(Array.isArray(row.details)
          ? {
              details: row.details.slice(0, 20).flatMap((detail: Record<string, unknown>) => {
                if (
                  typeof detail.metric !== 'string' ||
                  !detailMetrics.includes(detail.metric) ||
                  !finiteNonNegative(detail.value) ||
                  typeof detail.unit !== 'string' ||
                  !detailUnits.includes(detail.unit)
                )
                  return [];
                return [{ metric: detail.metric, value: detail.value, unit: detail.unit }];
              }),
            }
          : {}),
      })),
    };
  } catch {
    return { generatedAt: null, stale: true, history: [], services: [] };
  }
}
