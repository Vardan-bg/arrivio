import { Stack } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { HeaderLocaleAuth } from '@/components/header-locale-auth';
import { HeaderLeft } from '@/components/header-left';
import { RequireRole } from '@/lib/guards';

export default function OperatorLayout() {
  const { t } = useTranslation();
  return (
    <RequireRole role="operator">
      <Stack
        screenOptions={{
          headerRight: () => <HeaderLocaleAuth />,
          headerLeft: () => <HeaderLeft />,
        }}
      >
        <Stack.Screen name="index" options={{ title: t('role.operator') }} />
        <Stack.Screen name="queues/[id]" options={{ headerShown: false }} />
      </Stack>
    </RequireRole>
  );
}
