import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/button';
import { PremiumLabel, PremiumLock } from '@/components/premium';
import { ThemedInput } from '@/components/themed-input';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing, contentColumn } from '@/constants/theme';
import { useLocale } from '@/contexts/locale';
import { useTheme } from '@/hooks/use-theme';
import { formatDateTime } from '@/lib/datetime';
import { copyText } from '@/lib/clipboard';
import { getAccountSubscription } from '@/lib/api/account';
import {
  createWebhook,
  deleteWebhook,
  getWebhookDeliveries,
  getWebhooks,
  rotateWebhookSecret,
  testWebhook,
  updateWebhook,
  type WebhookDelivery,
  type WebhookEndpoint,
  type WebhookEventType,
} from '@/lib/api/webhooks';

const EVENT_TYPES: { type: WebhookEventType; labelKey: string }[] = [
  { type: 'booking.created', labelKey: 'webhooks.eventBookingCreated' },
  { type: 'booking.cancelled', labelKey: 'webhooks.eventBookingCancelled' },
  { type: 'attendance.registered', labelKey: 'webhooks.eventAttendanceRegistered' },
  { type: 'attendance.checked_in', labelKey: 'webhooks.eventAttendanceCheckedIn' },
  { type: 'waitlist.slot_filled', labelKey: 'webhooks.eventWaitlistFilled' },
];

export function WebhookSettings() {
  const { t } = useTranslation();
  const theme = useTheme();
  const { locale } = useLocale();
  const [endpoints, setEndpoints] = useState<WebhookEndpoint[]>([]);
  const [url, setUrl] = useState('');
  const [description, setDescription] = useState('');
  const [selected, setSelected] = useState<Set<WebhookEventType>>(
    new Set(['attendance.registered', 'attendance.checked_in']),
  );
  const [secret, setSecret] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [deliveries, setDeliveries] = useState<Record<string, WebhookDelivery[]>>({});
  const [openDeliveries, setOpenDeliveries] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [premiumLocked, setPremiumLocked] = useState<boolean | null>(null);

  useEffect(() => {
    let active = true;
    void getAccountSubscription('owner').then(
      (value) => {
        if (active) setPremiumLocked(value.features.webhooks !== true);
      },
      () => {
        // Fail open; the API still enforces the plan.
        if (active) setPremiumLocked(false);
      },
    );
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (premiumLocked !== false) return;
    let active = true;
    void getWebhooks().then(
      (value) => {
        if (active) setEndpoints(value.endpoints);
      },
      (reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : t('webhooks.error'));
      },
    );
    return () => {
      active = false;
    };
  }, [premiumLocked, t]);

  function toggleEvent(type: WebhookEventType) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(type)) next.delete(type);
      else next.add(type);
      return next;
    });
  }

  async function handleCreate() {
    if (!url.trim()) {
      setError(t('webhooks.urlRequired'));
      return;
    }
    if (selected.size === 0) {
      setError(t('webhooks.eventsRequired'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await createWebhook({
        url: url.trim(),
        description: description.trim() || null,
        events: [...selected],
      });
      setEndpoints((current) => [result.endpoint, ...current]);
      setSecret(result.secret);
      setCopied(false);
      setUrl('');
      setDescription('');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('webhooks.error'));
    } finally {
      setBusy(false);
    }
  }

  async function updateStatus(endpoint: WebhookEndpoint) {
    setBusy(true);
    setError(null);
    try {
      const result = await updateWebhook(endpoint.id, {
        status: endpoint.status === 'active' ? 'paused' : 'active',
      });
      setEndpoints((current) =>
        current.map((item) => (item.id === result.endpoint.id ? result.endpoint : item)),
      );
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('webhooks.error'));
    } finally {
      setBusy(false);
    }
  }

  async function handleRotate(endpoint: WebhookEndpoint) {
    setBusy(true);
    setError(null);
    try {
      const result = await rotateWebhookSecret(endpoint.id);
      setEndpoints((current) =>
        current.map((item) => (item.id === result.endpoint.id ? result.endpoint : item)),
      );
      setSecret(result.secret);
      setCopied(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('webhooks.error'));
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(endpoint: WebhookEndpoint) {
    if (confirmDelete !== endpoint.id) {
      setConfirmDelete(endpoint.id);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await deleteWebhook(endpoint.id);
      setEndpoints((current) => current.filter((item) => item.id !== endpoint.id));
      setConfirmDelete(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('webhooks.error'));
    } finally {
      setBusy(false);
    }
  }

  async function handleTest(endpoint: WebhookEndpoint) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await testWebhook(endpoint.id);
      setNotice(t('webhooks.testQueued'));
      if (openDeliveries === endpoint.id) await loadDeliveries(endpoint.id);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('webhooks.error'));
    } finally {
      setBusy(false);
    }
  }

  async function loadDeliveries(endpointId: string) {
    try {
      const rows = await getWebhookDeliveries(endpointId);
      setDeliveries((current) => ({ ...current, [endpointId]: rows }));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('webhooks.error'));
    }
  }

  async function toggleDeliveries(endpoint: WebhookEndpoint) {
    if (openDeliveries === endpoint.id) {
      setOpenDeliveries(null);
      return;
    }
    setOpenDeliveries(endpoint.id);
    await loadDeliveries(endpoint.id);
  }

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <ThemedText type="title">{t('webhooks.title')}</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {t('webhooks.intro')}
        </ThemedText>
        {premiumLocked !== false && (
          <PremiumLabel locked>{t('premium.webhooksTitle')}</PremiumLabel>
        )}
        <PremiumLock locked={premiumLocked !== false}>
          <View style={styles.lockedBody}>
            {error && <ThemedText style={{ color: theme.danger }}>{error}</ThemedText>}
        {notice && (
          <ThemedText type="small" themeColor="textSecondary">
            {notice}
          </ThemedText>
        )}

        {secret && (
          <ThemedView style={[styles.section, { borderColor: theme.success }]}>
            <ThemedText type="smallBold">{t('webhooks.secretTitle')}</ThemedText>
            <ThemedText selectable style={styles.secret}>
              {secret}
            </ThemedText>
            <Button
              title={copied ? t('webhooks.copied') : t('webhooks.copy')}
              variant="secondary"
              onPress={() => {
                void copyText(secret);
                setCopied(true);
              }}
            />
            <ThemedText type="small" themeColor="textSecondary">
              {t('webhooks.secretHelp')}
            </ThemedText>
          </ThemedView>
        )}

        <ThemedView style={[styles.section, { borderColor: theme.border }]}>
          <ThemedText type="subtitle">{t('webhooks.createTitle')}</ThemedText>
          <ThemedInput
            value={url}
            onChangeText={setUrl}
            label={t('webhooks.url')}
            placeholder={t('webhooks.urlPlaceholder')}
            autoCapitalize="none"
            keyboardType="url"
          />
          <ThemedInput
            value={description}
            onChangeText={setDescription}
            label={t('webhooks.description')}
          />
          <ThemedText type="smallBold">{t('webhooks.events')}</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {t('webhooks.eventsHelp')}
          </ThemedText>
          {EVENT_TYPES.map((event) => {
            const checked = selected.has(event.type);
            return (
              <Pressable
                key={event.type}
                accessibilityRole="checkbox"
                accessibilityState={{ checked }}
                onPress={() => toggleEvent(event.type)}
                style={styles.eventRow}
              >
                <ThemedText type="smallBold">{checked ? '✓' : '○'}</ThemedText>
                <ThemedText type="small">{t(event.labelKey)}</ThemedText>
              </Pressable>
            );
          })}
          <Button
            title={busy ? t('webhooks.creating') : t('webhooks.create')}
            loading={busy}
            disabled={busy}
            onPress={handleCreate}
          />
        </ThemedView>

        <ThemedText type="subtitle">{t('webhooks.endpoints')}</ThemedText>
        {endpoints.length === 0 && (
          <ThemedText type="small" themeColor="textSecondary">
            {t('webhooks.empty')}
          </ThemedText>
        )}
        {endpoints.map((endpoint) => (
          <ThemedView key={endpoint.id} style={[styles.section, { borderColor: theme.border }]}>
            <View style={styles.endpointHeader}>
              <ThemedText type="smallBold" style={styles.endpointUrl} selectable>
                {endpoint.url}
              </ThemedText>
              <ThemedText type="small">
                {t(endpoint.status === 'active' ? 'webhooks.active' : 'webhooks.paused')}
              </ThemedText>
            </View>
            {endpoint.description && (
              <ThemedText type="small" themeColor="textSecondary">
                {endpoint.description}
              </ThemedText>
            )}
            <ThemedText type="small" themeColor="textSecondary">
              {endpoint.events.map((type) => t(EVENT_TYPES.find((item) => item.type === type)?.labelKey ?? '')).join(' · ')}
            </ThemedText>
            {endpoint.lastSuccessAt && (
              <ThemedText type="small" themeColor="textSecondary">
                {t('webhooks.lastSuccess', {
                  time: formatDateTime(endpoint.lastSuccessAt, locale),
                })}
              </ThemedText>
            )}
            {endpoint.lastFailureAt && (
              <ThemedText type="small" style={{ color: theme.danger }}>
                {t('webhooks.lastFailure', {
                  time: formatDateTime(endpoint.lastFailureAt, locale),
                })}
              </ThemedText>
            )}
            <View style={styles.actionsRow}>
              <Button
                title={t(endpoint.status === 'active' ? 'webhooks.pause' : 'webhooks.activate')}
                variant="secondary"
                disabled={busy}
                onPress={() => updateStatus(endpoint)}
              />
              <Button
                title={t('webhooks.test')}
                variant="secondary"
                disabled={busy}
                onPress={() => handleTest(endpoint)}
              />
              <Button
                title={t('webhooks.rotate')}
                variant="secondary"
                disabled={busy}
                onPress={() => handleRotate(endpoint)}
              />
              <Button
                title={t('webhooks.deliveries')}
                variant="secondary"
                onPress={() => toggleDeliveries(endpoint)}
              />
            </View>
            {confirmDelete === endpoint.id ? (
              <View style={styles.actionsRow}>
                <ThemedText type="small">{t('webhooks.confirmDelete')}</ThemedText>
                <Button
                  title={t('webhooks.confirm')}
                  variant="danger"
                  loading={busy}
                  onPress={() => handleDelete(endpoint)}
                />
                <Button
                  title={t('webhooks.cancel')}
                  variant="secondary"
                  onPress={() => setConfirmDelete(null)}
                />
              </View>
            ) : (
              <Button
                title={t('webhooks.delete')}
                variant="ghost"
                disabled={busy}
                onPress={() => handleDelete(endpoint)}
              />
            )}
            {openDeliveries === endpoint.id && (
              <View style={styles.deliveries}>
                {(deliveries[endpoint.id] ?? []).length === 0 ? (
                  <ThemedText type="small" themeColor="textSecondary">
                    {t('webhooks.deliveriesEmpty')}
                  </ThemedText>
                ) : (
                  (deliveries[endpoint.id] ?? []).map((delivery) => (
                    <View key={delivery.id} style={styles.delivery}>
                      <ThemedText type="small">
                        {t('webhooks.deliveryLine', {
                          type: delivery.eventType,
                          status: delivery.status,
                          attempts: delivery.attempts,
                        })}
                      </ThemedText>
                      <ThemedText type="small" themeColor="textSecondary">
                        {formatDateTime(delivery.createdAt, locale)}
                        {delivery.responseStatus ? ` · HTTP ${delivery.responseStatus}` : ''}
                      </ThemedText>
                      {delivery.lastError && (
                        <ThemedText type="small" style={{ color: theme.danger }}>
                          {delivery.lastError}
                        </ThemedText>
                      )}
                    </View>
                  ))
                )}
              </View>
            )}
          </ThemedView>
        ))}
          </View>
        </PremiumLock>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { padding: Spacing.four, gap: Spacing.two, ...contentColumn() },
  lockedBody: { gap: Spacing.two },
  section: {
    borderWidth: 1,
    borderRadius: 10,
    padding: Spacing.three,
    gap: Spacing.two,
    backgroundColor: 'transparent',
  },
  secret: { fontSize: 13, fontFamily: 'monospace' },
  eventRow: { flexDirection: 'row', gap: Spacing.two, alignItems: 'center' },
  endpointHeader: { flexDirection: 'row', gap: Spacing.two, alignItems: 'center' },
  endpointUrl: { flex: 1 },
  actionsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two, alignItems: 'center' },
  deliveries: { gap: Spacing.two },
  delivery: { gap: 2, paddingTop: Spacing.one },
});
