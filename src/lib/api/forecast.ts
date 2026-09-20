import { apiFetch } from '@/lib/api-client';

/**
 * Queue drift estimate. Answers one question: how much is the queue expected to
 * shift around the user's slot? Shown only to consumer subscribers (`unlocked`);
 * there is no "best time to come" any more because the product has no walk-in
 * mode.
 */
export type QueueForecast = {
  queueId: string;
  timezone: string;
  /** How long one visit typically takes — the size of a slot slip. */
  driftSeconds: number | null;
  waitingAhead: number;
  activeOperators: number;
  samples: number;
  unlocked: boolean;
};

export async function getQueueForecast(queueId: string): Promise<QueueForecast | null> {
  try {
    return await apiFetch<QueueForecast>(`/api/queues/${queueId}/forecast`);
  } catch {
    return null;
  }
}
