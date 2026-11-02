import { lhref, pathInArea } from '@/lib/i18n/href';
import { signInHref } from '@/lib/auth-redirect';
import { Redirect, Stack, useGlobalSearchParams, usePathname } from 'expo-router';
import { Fragment } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { AttndioLogo } from '@/components/attndio-logo';
import { HeaderLeft } from '@/components/header-left';
import { HeaderLocaleAuth } from '@/components/header-locale-auth';
import { LocationChip } from '@/components/location-chip';
import { StoreBadges } from '@/components/store-badges';
import { NoIndexHead } from '@/components/no-index-head';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useAuth } from '@/contexts/auth';

/**
 * The location control belongs to the main dashboards only: it decides what the
 * browse list shows, and once the user is inside a queue or a form it is noise
 * (and can widen the bar). Exact path match, not a prefix — sub-screens keep it
 * hidden.
 */
function showsLocationChip(pathname: string): boolean {
  return pathname === '/user' || pathname === lhref('/');
}

export default function AppLayout() {
  const { t } = useTranslation();
  const pathname = usePathname();
  const { id } = useGlobalSearchParams<{ id?: string | string[] }>();
  const { user, isLoading } = useAuth();

  if (isLoading) {
    return (
      <Fragment>
        <NoIndexHead />
        <ThemedView style={{ flex: 1, justifyContent: 'center', alignItems: 'center', gap: 16 }}>
          <AttndioLogo size={72} gradient />
          <ThemedText>{t('common.loading')}</ThemedText>
        </ThemedView>
      </Fragment>
    );
  }

  if (!user) {
    const queueId = Array.isArray(id) ? id[0] : id;
    if (pathInArea(pathname, 'monitor') && queueId) {
      return (
        <Fragment>
          <NoIndexHead />
          <Redirect
            href={
              lhref(`/monitor/${queueId}/sign-in${/\/printer\/?$/.test(pathname) ? '?printer=1' : ''}`) as any
            }
          />
        </Fragment>
      );
    }
    return (
      <Fragment>
        <NoIndexHead />
        <Redirect href={signInHref(pathname) as any} />
      </Fragment>
    );
  }

  return (
    <Fragment>
      <NoIndexHead />
      <Stack
        screenOptions={{
          headerRight: () => <HeaderLocaleAuth />,
          headerLeft: () => (
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 8,
                paddingLeft: Spacing.three,
              }}
            >
              <HeaderLeft />
              {showsLocationChip(pathname) && <LocationChip />}
              {showsLocationChip(pathname) && <StoreBadges variant="compact" />}
            </View>
          ),
        }}
      >
        <Stack.Screen
          name="queues/create"
          options={{ title: t('queue.create'), headerBackTitle: t('common.back') }}
        />
        <Stack.Screen
          name="organizations/[id]"
          options={{ title: t('org.detail'), headerBackTitle: t('common.back') }}
        />
        <Stack.Screen name="owner" options={{ headerShown: false }} />
        <Stack.Screen name="operator" options={{ headerShown: false }} />
        <Stack.Screen name="monitor" options={{ headerShown: false }} />
        <Stack.Screen
          name="invitations"
          options={{ title: t('queue.manage.pendingInvites'), headerBackTitle: t('common.back') }}
        />
        <Stack.Screen
          name="admin/orgs"
          options={{ title: t('admin.title'), headerBackTitle: t('common.back') }}
        />
        <Stack.Screen
          name="admin/index"
          options={{ title: t('adminDash.title'), headerBackTitle: t('common.back') }}
        />
        <Stack.Screen
          name="my"
          options={{ title: t('places.title'), headerBackTitle: t('common.back') }}
        />
        <Stack.Screen
          name="account/index"
          options={{ title: t('nav.account'), headerBackTitle: t('common.back') }}
        />
        <Stack.Screen
          name="account/subscription"
          options={{ title: t('account.subscription'), headerBackTitle: t('common.back') }}
        />
        <Stack.Screen
          name="account/security"
          options={{ title: t('account.security.title'), headerBackTitle: t('common.back') }}
        />
        <Stack.Screen
          name="user/watches"
          options={{ title: t('freedSlots.myWatches'), headerBackTitle: t('common.back') }}
        />
        <Stack.Screen
          name="payment/callback"
          options={{ title: t('payment.title'), headerBackTitle: t('common.back') }}
        />
      </Stack>
    </Fragment>
  );
}
