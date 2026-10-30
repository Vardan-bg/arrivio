import { useTranslation } from 'react-i18next';
import { ThemedText } from './themed-text';

export function EditorialProcessingTimes({
  timings,
}: {
  timings?: { search_ms: number; generation_ms: number; search_shared: boolean } | null;
}) {
  const { t } = useTranslation();
  return (
    <ThemedText type="small" themeColor="textSecondary">
      {timings
        ? t('editorial.timing.values', {
            search: (timings.search_ms / 1000).toFixed(1),
            generation: (timings.generation_ms / 1000).toFixed(1),
          })
        : t('editorial.timing.unrecorded')}
      {timings?.search_shared ? ` · ${t('editorial.timing.shared')}` : ''}
    </ThemedText>
  );
}
