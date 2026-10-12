import { Stack } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { HeaderLocaleAuth } from '@/components/header-locale-auth';
import { HeaderLeft } from '@/components/header-left';
import { RequireRole } from '@/lib/guards';

export default function OwnerLayout() {
  const { t } = useTranslation();
  return (
    <RequireRole role="owner">
      <Stack
        screenOptions={{
          headerRight: () => <HeaderLocaleAuth />,
          headerLeft: () => <HeaderLeft />,
        }}
      >
        <Stack.Screen name="index" options={{ title: t('role.owner') }} />
        <Stack.Screen name="queues/[id]" options={{ headerShown: false }} />
      </Stack>
    </RequireRole>
  );
}
