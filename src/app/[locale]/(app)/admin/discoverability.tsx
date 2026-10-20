import { useCallback, useEffect, useState } from 'react';
import { ScrollView } from 'react-native';
import { Redirect, Stack } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@/contexts/auth';
import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { NoIndexHead } from '@/components/no-index-head';
import { Spacing, contentColumn } from '@/constants/theme';
import { lhref } from '@/lib/i18n/href';
import {
  getDiscoveryAdmin,
  probeDiscoveryChannels,
  type DiscoveryAdmin,
} from '@/lib/api/discoverability';

function AdminDiscoveryPanel() {
  const { t } = useTranslation(),
    [data, setData] = useState<DiscoveryAdmin | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(false);
  const load = useCallback(() => {
    return getDiscoveryAdmin().then(
      (value) => {
        setData(value);
        setError(false);
      },
      () => setError(true),
    );
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const probe = async () => {
    setBusy(true);
    setError(false);
    try {
      await probeDiscoveryChannels();
      await load();
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      {!data ? (
        <ThemedText>{t('common.loading')}</ThemedText>
      ) : (
        <>
          {!data.configured && <ThemedText>{t('discoverability.notConfigured')}</ThemedText>}
          <ThemedText>{t('discoverability.queueCount', { count: data.queue.pending })}</ThemedText>
          <ThemedText>{t('discoverability.urgentCount', { count: data.queue.urgent })}</ThemedText>
          <ThemedText>
            {t('discoverability.indexNowPending', { count: data.indexNow.pending })}
          </ThemedText>
          <ThemedText>
            {t('discoverability.indexNowAccepted', { count: data.indexNow.accepted })}
          </ThemedText>
          <ThemedText type="subtitle">{t('discoverability.channels')}</ThemedText>
          <ThemedText type="small">
            {t('discoverability.registryChecked', { date: data.crawlers.checkedAt })}
          </ThemedText>
          <ThemedText type="small">{t('discoverability.simulatedProbeNote')}</ThemedText>
          {data.crawlers.providers.map((provider) => {
            const check = data.checks?.find((item) => item.providerId === provider.id);
            return (
              <ThemedText key={provider.id}>
                {provider.name} ·{' '}
                {t(
                  check?.access === 'sample_ok'
                    ? 'discoverability.accessSampleOk'
                    : check?.access === 'sample_failed'
                      ? 'discoverability.accessSampleFailed'
                      : 'discoverability.accessUnverified',
                )}
              </ThemedText>
            );
          })}
          <Button
            title={busy ? t('common.loading') : t('discoverability.probe')}
            disabled={busy || !data.configured}
            variant="secondary"
            onPress={() => void probe()}
          />
          <ThemedText type="subtitle">{t('discoverability.publicationHistory')}</ThemedText>
          {data.publications.map((publication) => (
            <ThemedText key={publication.id}>
              {new Date(publication.createdAt).toLocaleString()} ·{' '}
              {t(`discoverability.${publication.status}`)}
            </ThemedText>
          ))}
        </>
      )}
      {error && (
        <>
          <ThemedText accessibilityRole="alert">{t('common.error')}</ThemedText>
          <Button title={t('common.retry')} onPress={() => void load()} />
        </>
      )}
    </>
  );
}
export default function AdminDiscoverabilityScreen() {
  const { profile, isLoading } = useAuth(),
    { t } = useTranslation();
  if (!isLoading && !profile?.is_admin) return <Redirect href={lhref('/') as never} />;
  return (
    <SafeAreaView style={{ flex: 1 }} edges={['left', 'right', 'bottom']}>
      <NoIndexHead />
      <Stack.Screen options={{ title: t('discoverability.adminTitle') }} />
      <ScrollView
        contentContainerStyle={{ padding: Spacing.four, gap: Spacing.three, ...contentColumn() }}
      >
        {isLoading ? <ThemedText>{t('common.loading')}</ThemedText> : <AdminDiscoveryPanel />}
      </ScrollView>
    </SafeAreaView>
  );
}
