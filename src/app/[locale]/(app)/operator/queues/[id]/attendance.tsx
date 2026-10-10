import { Stack, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { AttendanceStaffConsole } from '@/components/attendance-staff-console';

export default function OperatorAttendanceScreen() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <>
      <Stack.Screen options={{ title: t('attendance.staffTitle') }} />
      <AttendanceStaffConsole queueId={id!} />
    </>
  );
}
