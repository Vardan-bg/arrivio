import { apiFetch } from '@/lib/api-client';
import type { DiscoveryDocument, DiscoveryKind, DiscoveryAnswer } from '@/lib/discoverability';
import type {
  DiscoveryQuery,
  DiscoveryObservation,
  discoveryMetrics,
} from '../../../backend/src/shared/discovery-evaluation';

export type DiscoveryReport = {
  related?: { kind: DiscoveryKind; id: string; title: string }[];
  document: DiscoveryDocument;
  answers: DiscoveryAnswer[];
  publication: {
    state: 'not_configured' | 'pending' | 'building' | 'deployed' | 'failed';
    verifiedAt: string | null;
    id: string | null;
  };
  channels: {
    id: string;
    name: string;
    source: string;
    access: string;
    verifiedCrawlObserved: boolean;
    agents: { token: string; roles: string[] }[];
  }[];
  runs: { id: string; createdAt: string; publicationId: string | null }[];
};
export type DiscoveryRun = {
  id: string;
  queries: DiscoveryQuery[];
  surfaces: string[];
  reference_domains: string[];
  expected_document: DiscoveryDocument;
  publication_id: string | null;
  previous_run_id: string | null;
};
export type DiscoveryRunResult = {
  byGroup?: Record<string, ReturnType<typeof discoveryMetrics>>;
  run: DiscoveryRun;
  observations: (DiscoveryObservation & {
    queryId: string;
    answerText: string | null;
    observedAt: string;
  })[];
  metrics: ReturnType<typeof discoveryMetrics>;
  bySurface: Record<string, ReturnType<typeof discoveryMetrics>>;
};
export type ObservationInput = {
  queryId: string;
  surface: string;
  outcome: 'answer' | 'unavailable' | 'error';
  observedAt: string;
  answerText?: string;
  citations?: string[];
  brandMentioned?: boolean;
  assertedFacts?: { key: string; value: string }[];
};
export type DiscoveryAdmin = {
  checks?: { providerId: string; access: string; checkedAt: string; method: string }[];
  configured: boolean;
  queue: { pending: number; oldestAt: string | null; urgent: number };
  indexNow: { pending: number; accepted: number };
  publications: {
    id: string;
    status: string;
    createdAt: string;
    verifiedAt: string | null;
    errorCode: string | null;
  }[];
  crawlers: { checkedAt: string; providers: DiscoveryReport['channels'] };
};

export const getDiscoveryReport = (kind: DiscoveryKind, id: string, locale: string) =>
  apiFetch<DiscoveryReport>(
    `/api/discoverability/${kind}/${id}?locale=${encodeURIComponent(locale)}`,
  );
export const getDiscoveryRun = (id: string) =>
  apiFetch<DiscoveryRunResult>(`/api/discoverability/runs/${id}`);
export const createDiscoveryRun = (
  kind: DiscoveryKind,
  id: string,
  locale: string,
  previous?: DiscoveryRun,
  discoveryTopic?: string,
) =>
  apiFetch<{ run: DiscoveryRun; source: string }>(`/api/discoverability/${kind}/${id}/runs`, {
    method: 'POST',
    body: {
      locale,
      ...(!previous && discoveryTopic?.trim() ? { discoveryTopic: discoveryTopic.trim() } : {}),
      ...(previous
        ? {
            previousRunId: previous.id,
            surfaces: previous.surfaces,
            referenceDomains: previous.reference_domains,
          }
        : {}),
    },
  });
export const recordDiscoveryObservation = (id: string, body: ObservationInput) =>
  apiFetch<Omit<DiscoveryRunResult, 'run'> & { id: string }>(
    `/api/discoverability/runs/${id}/observations`,
    { method: 'POST', body },
  );
export const getDiscoveryAdmin = () => apiFetch<DiscoveryAdmin>('/api/admin/discoverability');

export const probeDiscoveryChannels = () =>
  apiFetch('/api/admin/discoverability/probe', { method: 'POST' });
