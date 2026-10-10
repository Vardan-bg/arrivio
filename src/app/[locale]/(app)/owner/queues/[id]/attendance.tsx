import { Stack, useLocalSearchParams } from 'expo-router';

import { AttendanceStaffConsole } from '@/components/attendance-staff-console';
import { useTranslation } from 'react-i18next';

export default function OwnerAttendanceScreen() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <>
      <Stack.Screen options={{ title: t('attendance.staffTitle') }} />
      <AttendanceStaffConsole queueId={id!} />
    </>
  );
}
