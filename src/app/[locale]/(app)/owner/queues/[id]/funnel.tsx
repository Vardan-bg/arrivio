import { Stack, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { AttendanceFunnelReport } from '@/components/attendance-funnel-report';
import { ThemedText } from '@/components/themed-text';

export default function OwnerAttendanceFunnelScreen() {
  const { t } = useTranslation();
  const { occurrenceId } = useLocalSearchParams<{ id: string; occurrenceId: string }>();
  return (
    <>
      <Stack.Screen options={{ title: t('funnel.title') }} />
      {occurrenceId ? (
        <AttendanceFunnelReport occurrenceId={occurrenceId} />
      ) : (
        <ThemedText style={{ padding: 24 }}>{t('common.notFound')}</ThemedText>
      )}
    </>
  );
}
