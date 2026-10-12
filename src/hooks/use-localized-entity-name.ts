import { useEffect, useState } from 'react';

import { useLocale } from '@/contexts/locale';
import { getOrgTranslations, getQueueTranslations } from '@/lib/api/translations';
import { localizeByName } from '@/lib/public/entities';

/**
 * The entity name in the current UI language, falling back to the source
 * (default-locale) value. Owner screens show one title — the one for the
 * language the page is in — so an English page never renders the name in a
 * different language beside English fields. `refreshKey` re-reads after the
 * content editor saves.
 */
export function useLocalizedEntityName(
  kind: 'org' | 'queue',
  id: string | undefined,
  canonical: string,
  refreshKey = 0,
): string {
  const { locale } = useLocale();
  // The resolved name is keyed by its inputs: when the locale, source text or
  // refresh key changes, the stored value no longer matches and the source name
  // is shown until the new one arrives (never the previous language's).
  const key = `${kind}:${id ?? ''}:${locale}:${refreshKey}:${canonical}`;
  const [resolved, setResolved] = useState<{ key: string; name: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (!id) return;
    const load = kind === 'org' ? getOrgTranslations : getQueueTranslations;
    load(id)
      .then((bundle) => {
        if (cancelled) return;
        const localized = localizeByName(
          bundle.canonical,
          bundle.translations,
          locale,
          bundle.defaultLocale,
        );
        setResolved({ key, name: localized.name });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
    // `key` covers kind, id, locale, refreshKey and the source text.
  }, [key, id, kind, locale]);

  return resolved?.key === key && resolved.name ? resolved.name : canonical;
}
