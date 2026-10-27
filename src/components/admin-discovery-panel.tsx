import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from './button';
import { ThemedText } from './themed-text';
import {
  getDiscoveryAdmin,
  probeDiscoveryChannels,
  type DiscoveryAdmin,
} from '@/lib/api/discoverability';
export function AdminDiscoveryPanel() {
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
