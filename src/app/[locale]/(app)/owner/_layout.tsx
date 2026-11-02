import { Stack, usePathname } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { BottomTabs } from '@/components/bottom-tabs';
import { HeaderLocaleAuth } from '@/components/header-locale-auth';
import { HeaderLeft } from '@/components/header-left';
import { useMobileTabs } from '@/hooks/use-mobile-tabs';
import { OWNER_TABS, tabScopeForPath } from '@/lib/app-tabs';
import { RequireRole } from '@/lib/guards';

export default function OwnerLayout() {
  const { t } = useTranslation();
  const pathname = usePathname();
  const mobileTabs = useMobileTabs();
  const showOwnerTabs = mobileTabs && tabScopeForPath(pathname) === 'owner';

  return (
    <RequireRole role="owner">
      <View style={{ flex: 1 }}>
        <Stack
          screenOptions={{
            headerRight: () => <HeaderLocaleAuth />,
            headerLeft: () => <HeaderLeft />,
          }}
        >
          <Stack.Screen name="index" options={{ title: t('role.owner') }} />
          <Stack.Screen
            name="queues"
            options={{ title: t('nav.queues'), headerBackTitle: t('common.back') }}
          />
          <Stack.Screen
            name="analytics"
            options={{ title: t('org.analytics'), headerBackTitle: t('common.back') }}
          />
          <Stack.Screen
            name="more"
            options={{ title: t('nav.more'), headerBackTitle: t('common.back') }}
          />
          <Stack.Screen name="queues/[id]" options={{ headerShown: false }} />
        </Stack>
        {showOwnerTabs ? <BottomTabs tabs={OWNER_TABS} testID="owner-tabs" /> : null}
      </View>
    </RequireRole>
  );
}
