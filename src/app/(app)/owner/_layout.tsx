import { Stack } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { HeaderRight } from '@/components/header-right';
import { HeaderLeft } from '@/components/header-left';
import { RequireRole } from '@/lib/guards';

export default function OwnerLayout() {
  const { t } = useTranslation();
  return (
    <RequireRole role="owner">
      <Stack screenOptions={{ headerRight: () => <HeaderRight />, headerLeft: () => <HeaderLeft /> }}>
        <Stack.Screen name="index" options={{ title: t('role.owner'), headerShown: false }} />
        <Stack.Screen name="queues/[id]" options={{ headerShown: false }} />
      </Stack>
    </RequireRole>
  );
}
