import { useEffect, useRef, useState } from 'react';

import { apiFetch } from '@/lib/api-client';
import { getAiJob, type AiJob } from '@/lib/api/ai';

export type LocaleTranslatorStatus = {
  provider: string;
  model: string | null;
  locale?: string;
  chunk?: number;
};

/** PG owns job state; reloads and transport failures must never unlock a running job. */
export function useLocaleTranslationJob(enabled: boolean) {
  const [job, setJob] = useState<AiJob | null>(null);
  const [checking, setChecking] = useState(true);
  const [error, setError] = useState(false);
  const starting = useRef(false);
  const mounted = useRef(false);
  const jobRef = useRef<AiJob | null>(null);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    mounted.current = true;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const current = jobRef.current;
        const next =
          current && ['queued', 'running'].includes(current.status)
            ? await getAiJob(current.id)
            : (await apiFetch<{ job: AiJob | null }>('/api/ai/jobs?purpose=translate.locales')).job;
        if (stopped) return;
        if (starting.current) {
          timer = setTimeout(() => void poll(), 2500);
          return;
        }
        jobRef.current = next;
        setJob(next);
        setChecking(false);
        setError(false);
        if (!next || ['done', 'failed', 'cancelled'].includes(next.status)) return;
      } catch {
        if (stopped) return;
        setError(true);
        // Unknown server state is not proof that the active job has finished.
      }
      if (!stopped) timer = setTimeout(() => void poll(), 2500);
    };
    void poll();
    return () => {
      stopped = true;
      mounted.current = false;
      clearTimeout(timer);
    };
  }, [enabled, revision]);

  const busy = checking || (!!job && ['queued', 'running'].includes(job.status));
  const start = async (request: () => Promise<string>) => {
    if (starting.current || busy) return;
    starting.current = true;
    setChecking(true);
    try {
      const id = await request();
      const next = await getAiJob(id);
      if (mounted.current) {
        jobRef.current = next;
        setJob(next);
        setRevision((v) => v + 1);
      }
    } finally {
      starting.current = false;
      // A lost POST response can still mean the job was accepted. Reconcile first.
      if (mounted.current) setRevision((v) => v + 1);
    }
  };
  const progress = job?.result?.progress as
    | {
        completed?: string[];
        currentLocale?: string;
        chunksDone?: number;
        chunksTotal?: number;
        stringsDone?: number;
        stringsTotal?: number;
        currentTranslator?: LocaleTranslatorStatus | null;
        lastTranslator?: LocaleTranslatorStatus | null;
        deferredChunks?: number[];
        deferredStrings?: number;
        phase?: 'translating' | 'retrying' | 'incomplete';
      }
    | undefined;
  return {
    job,
    busy,
    error,
    start,
    completed: progress?.completed ?? [],
    currentLocale: progress?.currentLocale,
    chunkProgress: progress?.chunksTotal ? progress : null,
    currentTranslator: progress?.currentTranslator ?? null,
    deferredChunks: progress?.deferredChunks ?? [],
    deferredStrings: progress?.deferredStrings ?? 0,
    retryingParts: progress?.phase === 'retrying',
    lastTranslator:
      progress?.lastTranslator ??
      (job?.provider ? { provider: job.provider, model: job.model } : null),
  };
}
