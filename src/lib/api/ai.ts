import { apiFetch } from '@/lib/api-client';

export type AiJobStatus = 'queued' | 'running' | 'done' | 'failed';

export type AiJob = {
  id: string;
  purpose: string;
  status: AiJobStatus;
  result: Record<string, unknown> | null;
  error: string | null;
  provider: string | null;
  model: string | null;
  attempts: number;
  /** Target language count (0 when the job carries no locale list). */
  locales: number;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
};

async function readJob<T>(path: string): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  try {
    return await apiFetch<T>(path, { signal: controller.signal });
  } finally {
    clearTimeout(timeout);
  }
}

export async function getAiJob(jobId: string, opts?: { details?: boolean }): Promise<AiJob> {
  const suffix = opts?.details ? '?details=1' : '';
  const { job } = await readJob<{ job: AiJob }>(`/api/ai/jobs/${jobId}${suffix}`);
  return job;
}

/**
 * Newest translation job for an org/queue, or null. This is the "generating"
 * marker an entity page reads on mount: the job row survives a refresh, so
 * the status banner reappears after reloading the page mid-generation.
 */
export async function getLatestEntityJob(
  entity: 'org' | 'queue',
  id: string,
): Promise<AiJob | null> {
  const { job } = await apiFetch<{ job: AiJob | null }>(`/api/ai/jobs?entity=${entity}&id=${id}`);
  return job;
}

/**
 * Poll a queued AI job until it finishes; throws with the job error on failure.
 * `stopped` is checked every iteration so an unmounted screen cancels its poll
 * instead of stacking another request loop on the same job. `details` is
 * re-evaluated every iteration: the heavy per-key failure records are only
 * requested while the admin diagnostics panel is open, so a closed panel never
 * pulls them (defense against future payload regressions).
 */
export async function waitForAiJob(
  jobId: string,
  opts: {
    intervalMs?: number;
    timeoutMs?: number;
    stopped?: () => boolean;
    details?: () => boolean;
    onUpdate?: (job: AiJob) => void;
  } = {},
): Promise<AiJob> {
  const intervalMs = opts.intervalMs ?? 10_000;
  const timeoutMs = opts.timeoutMs ?? 10 * 60 * 1000;
  const startedAt = Date.now();
  for (;;) {
    if (opts.stopped?.()) throw new Error('cancelled');
    const job = await getAiJob(jobId, { details: opts.details?.() === true });
    opts.onUpdate?.(job);
    if (job.status === 'done') return job;
    if (job.status === 'failed') throw new Error(job.error ?? 'ai job failed');
    if (Date.now() - startedAt > timeoutMs) throw new Error('ai job timed out');
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
}

export async function getLatestLocaleJob(opts?: { details?: boolean }): Promise<AiJob | null> {
  const suffix = opts?.details ? '?purpose=translate.locales&details=1' : '?purpose=translate.locales';
  const { job } = await readJob<{ job: AiJob | null }>(`/api/ai/jobs${suffix}`);
  return job;
}
export async function stopLocaleJob(id: string): Promise<void> {
  await apiFetch(`/api/ai/jobs/${id}/stop`, { method: 'POST' });
}
