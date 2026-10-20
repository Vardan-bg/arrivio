import type { TFunction } from 'i18next';
import { discoveryAnswers, type DiscoveryDocument } from '@/lib/discoverability';

/** One localization path for visible answers and their structured representation. */
export function localizedDiscoveryAnswers(
  document: Pick<DiscoveryDocument, 'locale' | 'facts'> & Partial<Pick<DiscoveryDocument, 'kind'>>,
  t: TFunction,
) {
  return discoveryAnswers(document).map((answer) => ({
    ...answer,
    question: t(`discoverability.questions.${answer.key}`),
    answer:
      answer.key === 'price' &&
      document.facts.some((fact) => fact.key === 'price' && fact.value === '0')
        ? t('discoverability.free')
        : answer.key === 'status'
          ? t('discoverability.cancelled')
          : answer.answer,
  }));
}
