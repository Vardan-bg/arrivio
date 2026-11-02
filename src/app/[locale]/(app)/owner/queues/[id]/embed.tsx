import { Stack, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { AttendanceEmbedSettings } from '@/components/attendance-embed-settings';
import { ThemedText } from '@/components/themed-text';

export default function OwnerAttendanceEmbedScreen() {
  const { t } = useTranslation();
  const { occurrenceId } = useLocalSearchParams<{ id: string; occurrenceId: string }>();
  return (
    <>
      <Stack.Screen options={{ title: t('embed.title') }} />
      {occurrenceId ? (
        <AttendanceEmbedSettings occurrenceId={occurrenceId} />
      ) : (
        <ThemedText style={{ padding: 24 }}>{t('common.notFound')}</ThemedText>
      )}
    </>
  );
}
