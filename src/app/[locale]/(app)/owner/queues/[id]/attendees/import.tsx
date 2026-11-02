import { Stack, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { AttendanceImportScreen } from '@/components/attendance-import-screen';
import { ThemedText } from '@/components/themed-text';

export default function OwnerAttendanceImportScreen() {
  const { t } = useTranslation();
  const { occurrenceId } = useLocalSearchParams<{ id: string; occurrenceId: string }>();
  return (
    <>
      <Stack.Screen options={{ title: t('attendance.import.title') }} />
      {occurrenceId ? (
        <AttendanceImportScreen occurrenceId={occurrenceId} />
      ) : (
        <ThemedText style={{ padding: 24 }}>{t('common.notFound')}</ThemedText>
      )}
    </>
  );
}
