import { Redirect, Stack, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { DiscoverabilityPanel } from '@/components/discoverability-panel';
import { ThemedText } from '@/components/themed-text';
import { NoIndexHead } from '@/components/no-index-head';
import { Spacing, contentColumn } from '@/constants/theme';
import type { DiscoveryKind } from '@/lib/discoverability';
import { useAuth } from '@/contexts/auth';
import { lhref } from '@/lib/i18n/href';

export default function DiscoverabilityScreen() {
  const { kind, id } = useLocalSearchParams<{ kind: string; id: string }>(),
    { t } = useTranslation();
  const { profile, isLoading } = useAuth();
  if (isLoading) return null;
  if (!profile?.is_admin) return <Redirect href={lhref('/') as never} />;
  return (
    <SafeAreaView style={{ flex: 1 }} edges={['left', 'right', 'bottom']}>
      <NoIndexHead />
      <Stack.Screen options={{ title: t('discoverability.title') }} />
      <ScrollView contentContainerStyle={{ padding: Spacing.four, ...contentColumn() }}>
        {['organization', 'queue', 'event'].includes(kind) && id ? (
          <DiscoverabilityPanel kind={kind as DiscoveryKind} id={id} />
        ) : (
          <ThemedText>{t('common.error')}</ThemedText>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
