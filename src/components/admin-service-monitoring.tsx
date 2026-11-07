import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { useTheme } from '@/hooks/use-theme';
import type { AdminDashboard } from '@/lib/api/admin';

export function AdminServiceMonitoring({ data }: { data?: AdminDashboard['serviceMonitoring'] }) {
  const { t } = useTranslation();
  const theme = useTheme();
  return (
    <ThemedView
      style={{ borderWidth: 1, borderColor: theme.border, borderRadius: 12, padding: 16, gap: 12 }}
    >
      <ThemedText type="smallBold">{t('adminMonitoring.title')}</ThemedText>
      <ThemedText type="small" themeColor="textSecondary">
        {t('adminMonitoring.hint')}
      </ThemedText>
      {(!data || data.stale) && <ThemedText>{t('adminMonitoring.stale')}</ThemedText>}
      {data?.generatedAt && (
        <ThemedText type="small">
          {t('adminMonitoring.updated', { date: new Date(data.generatedAt).toLocaleString() })}
        </ThemedText>
      )}
      {(data?.services ?? []).map((service) => (
        <View
          key={service.id}
          style={{ borderTopWidth: 1, borderColor: theme.border, paddingTop: 10, gap: 4 }}
        >
          <ThemedText type="smallBold">
            {service.name} · {t(`adminMonitoring.status.${service.status}`)}
          </ThemedText>
          {service.code && <ThemedText type="small">{service.code}</ThemedText>}
          {service.unresolvedReturned !== undefined && (
            <ThemedText type="small">
              {t('adminMonitoring.issues', { count: service.unresolvedReturned })}
            </ThemedText>
          )}
          {service.expiresAt && (
            <ThemedText type="small">
              {t('adminMonitoring.expires', { date: service.expiresAt })}
            </ThemedText>
          )}
          {service.checks.map((check, index) => (
            <ThemedText type="small" key={`${index}-${check.name}`}>
              {check.name} ·{' '}
              {t(`adminMonitoring.check.${check.status}`, { defaultValue: check.status })}
            </ThemedText>
          ))}
        </View>
      ))}
    </ThemedView>
  );
}
