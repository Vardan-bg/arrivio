import { NoIndexHead } from '@/components/no-index-head';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { useTranslation } from 'react-i18next';
import { DiscoveryQuestions, publicDiscoveryContent } from './discovery-questions';
import { faqJsonLd } from '@/lib/seo/jsonld';
import type { DiscoveryAnswer } from '@/lib/discoverability';

import { SeoData, SeoHead } from '@/components/seo-head';
import {
  getPublicEvent,
  getPublicOrganization,
  getPublicQueue,
  readInitial,
  type PublicEvent,
  type PublicOrganization,
  type PublicQueue,
} from '@/lib/public/entities';
import { availableLocales } from '@/lib/seo/available-locales';
import { generateSeo, type SeoEntity } from '@/lib/seo/generator';

type Kind = 'queue' | 'organization' | 'event';

function keyOf(kind: Kind, id: string) {
  return `${kind}:${id}`;
}

function fetchEntity(kind: Kind, id: string) {
  if (kind === 'queue') return getPublicQueue(id);
  if (kind === 'event') return getPublicEvent(id);
  return getPublicOrganization(id);
}

/**
 * Renders `<SeoHead>` for a dynamic entity page. Uses the build-time cache /
 * serialized data on first render (so static export embeds the metadata), then
 * revalidates on the client. Missing or inaccessible data stays noindex.
 */
export function EntitySeo({
  kind,
  id,
  locale,
  showAnswers = false,
  answers,
}: {
  kind: Kind;
  id: string | undefined;
  locale: string;
  showAnswers?: boolean;
  /** Answers already displayed by a page-builder block; emit only their metadata. */
  answers?: DiscoveryAnswer[];
}) {
  const { t } = useTranslation();
  const cacheKey = keyOf(kind, id ?? '');
  const [loaded, setLoaded] = useState<{
    key: string;
    data: PublicQueue | PublicOrganization | PublicEvent | null;
  } | null>(null);
  const entity =
    loaded?.key === cacheKey
      ? loaded.data
      : id
        ? readInitial<PublicQueue | PublicOrganization | PublicEvent>(cacheKey)
        : null;

  useEffect(() => {
    // Nothing to emit off the web (the head is a no-op on native) — skip the fetch.
    if (Platform.OS !== 'web') return;
    if (!id) return;
    let active = true;
    void fetchEntity(kind, id)
      .then((data) => {
        if (active) setLoaded({ key: cacheKey, data });
      })
      .catch(() => {
        // A transport failure says nothing about eligibility. Keep known SSG
        // metadata; only an authoritative null/ineligible response may replace
        // it with noindex. With no known entity we already render NoIndexHead.
      });
    return () => {
      active = false;
    };
  }, [cacheKey, id, kind]);

  if (Platform.OS !== 'web') return null;
  if (!entity) return <NoIndexHead />;

  const seoEntity: SeoEntity =
    kind === 'queue'
      ? { kind: 'queue', queue: entity as PublicQueue }
      : kind === 'event'
        ? { kind: 'event', event: entity as PublicEvent }
        : { kind: 'organization', org: entity as PublicOrganization };

  const meta = generateSeo({ entity: seoEntity, locale, availableLocales: availableLocales() });
  const content =
    showAnswers || answers
      ? publicDiscoveryContent(
          kind === 'organization'
            ? { kind, organization: entity as PublicOrganization }
            : kind === 'queue'
              ? { kind, queue: entity as PublicQueue }
              : { kind, event: entity as PublicEvent },
          locale,
          t,
        )
      : null;
  const faqAnswers = answers ?? content?.answers;
  if (content?.document.eligible && faqAnswers?.length)
    meta.jsonLd.push(faqJsonLd(faqAnswers, locale));
  return (
    <>
      <SeoHead meta={meta} />
      {id ? <SeoData cacheKey={keyOf(kind, id)} data={entity} /> : null}
      {showAnswers && content ? <DiscoveryQuestions {...content} /> : null}
      {!showAnswers && content?.document.eligible ? (
        <SeoData cacheKey={`discovery:${kind}:${id}`} data={content.document} />
      ) : null}
    </>
  );
}
