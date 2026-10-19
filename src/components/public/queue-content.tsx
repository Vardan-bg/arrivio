import { View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';

const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;

/** The same authored content survives the transition from SSG to the live screen. */
export function QueueContent({
  description,
  workingHours,
}: {
  description?: string | null;
  workingHours: unknown;
}) {
  const { t } = useTranslation();
  const hours =
    workingHours && typeof workingHours === 'object'
      ? (workingHours as Record<string, { enabled?: boolean; start?: string; end?: string } | null>)
      : {};
  const days = DAYS.filter(
    (day) =>
      hours[day]?.enabled &&
      /^\d{2}:\d{2}$/.test(hours[day]?.start ?? '') &&
      /^\d{2}:\d{2}$/.test(hours[day]?.end ?? ''),
  );
  return (
    <View style={{ gap: Spacing.one }}>
      {description ? <ThemedText>{description}</ThemedText> : null}
      {days.length > 0 && <ThemedText type="smallBold">{t('queue.workingHours')}</ThemedText>}
      {days.map((day) => (
        <ThemedText key={day} type="small">
          {t(`days.${day}`)}: {hours[day]!.start} – {hours[day]!.end}
        </ThemedText>
      ))}
    </View>
  );
}
