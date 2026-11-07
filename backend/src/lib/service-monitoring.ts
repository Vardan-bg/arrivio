import { readFile } from 'node:fs/promises';

export type ServiceMonitoring = {
  generatedAt: string | null;
  stale: boolean;
  services: {
    id: string;
    name: string;
    status: string;
    code?: string;
    checks: { name: string; status: string }[];
    unresolvedReturned?: number;
    expiresAt?: string;
  }[];
};
const statuses = ['connected', 'attention', 'error', 'unconfigured'];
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
    return {
      generatedAt: new Date(stamp).toISOString(),
      stale: now - stamp > 10 * 60_000,
      services: value.services.slice(0, 50).map((row: Record<string, unknown>) => ({
        id: String(row.id).slice(0, 80),
        name: String(row.name).slice(0, 100),
        status: statuses.includes(String(row.status)) ? String(row.status) : 'error',
        ...(typeof row.code === 'string' && /^(http_\d{3}|request_failed)$/.test(row.code)
          ? { code: row.code }
          : {}),
        checks: Array.isArray(row.checks)
          ? row.checks
              .slice(0, 100)
              .map((check: Record<string, unknown>) => ({
                name: String(check.name).slice(0, 100),
                status: String(check.status).slice(0, 40),
              }))
          : [],
        ...(typeof row.unresolvedReturned === 'number'
          ? { unresolvedReturned: row.unresolvedReturned }
          : {}),
        ...(typeof row.expiresAt === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(row.expiresAt)
          ? { expiresAt: row.expiresAt }
          : {}),
      })),
    };
  } catch {
    return { generatedAt: null, stale: true, services: [] };
  }
}
