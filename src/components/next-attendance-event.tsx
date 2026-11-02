import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useLocale } from '@/contexts/locale';
import { useTheme } from '@/hooks/use-theme';
import { getNextAttendanceOccurrenceAfter, type AttendanceOccurrence } from '@/lib/api/attendance';
import { formatDateTime } from '@/lib/datetime';
import { lhref } from '@/lib/i18n/href';

/** The next upcoming date of the same organizer, offered on a finished event. */
export function NextAttendanceEvent({ occurrenceId }: { occurrenceId: string }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const { locale } = useLocale();
  const [next, setNext] = useState<AttendanceOccurrence | null>(null);

  useEffect(() => {
    let active = true;
    void getNextAttendanceOccurrenceAfter(occurrenceId, locale).then(
      (value) => {
        if (active) setNext(value);
      },
      () => undefined,
    );
    return () => {
      active = false;
    };
  }, [occurrenceId, locale]);

  if (!next) return null;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push(lhref(`/events/${next.id}`, locale) as never)}
    >
      <ThemedView style={[styles.card, { borderColor: theme.border }]}>
        <View style={styles.copy}>
          <ThemedText type="small" themeColor="textSecondary">
            {t('attendance.nextEvent.label')}
          </ThemedText>
          <ThemedText type="subtitle">{next.queueName}</ThemedText>
          <ThemedText type="small">{formatDateTime(next.startsAt, locale)}</ThemedText>
        </View>
        <ThemedText type="link">{t('attendance.nextEvent.view')}</ThemedText>
      </ThemedView>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderRadius: 10,
    padding: Spacing.three,
    gap: Spacing.two,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'transparent',
  },
  copy: { flex: 1, gap: 2 },
});
