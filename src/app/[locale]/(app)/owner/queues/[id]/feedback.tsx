import { Stack, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { AttendanceFeedbackReport } from '@/components/attendance-feedback-report';
import { ThemedText } from '@/components/themed-text';

export default function OwnerAttendanceFeedbackScreen() {
  const { t } = useTranslation();
  const { occurrenceId } = useLocalSearchParams<{ id: string; occurrenceId: string }>();
  return (
    <>
      <Stack.Screen options={{ title: t('attendance.feedbackOwner.title') }} />
      {occurrenceId ? (
        <AttendanceFeedbackReport occurrenceId={occurrenceId} />
      ) : (
        <ThemedText style={{ padding: 24 }}>{t('common.notFound')}</ThemedText>
      )}
    </>
  );
}
