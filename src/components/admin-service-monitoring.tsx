import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import Svg, { Circle, Line, Polyline } from 'react-native-svg';
import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { RefreshCw } from '@/components/icons';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { type AdminHealthReport, type AdminHealthService } from '@/lib/api/admin';
import { formatBytes, lineChartPoints, percentOf, relativeTime } from '@/lib/admin-health';

type Props = {
  data: AdminHealthReport | null;
  loading: boolean;
  error: boolean;
  onRefresh: () => void;
};

type Tone = 'good' | 'warning' | 'danger' | 'neutral';

const ACTIONABLE_SERVICES = [
  'healthchecks',
  'uptimerobot',
  'sentry',
  'sentry-usage',
  'cloudflare-pages',
  'cloudflare-pages-usage',
  'supabase',
  'resend',
  'resend-usage',
  'r2',
  'servitro',
  'github',
];

export function AdminServiceMonitoring({ data, loading, error, onRefresh }: Props) {
  const { t } = useTranslation();
  const theme = useTheme();
  const [now, setNow] = useState(0);
  const [showAllChecks, setShowAllChecks] = useState(false);

  useEffect(() => {
    const update = () => setNow(Date.now());
    update();
    const timer = setInterval(update, 60_000);
    return () => clearInterval(timer);
  }, []);

  const services: Record<string, AdminHealthService | undefined> = useMemo(
    () =>
      Object.fromEntries(
        (data?.services ?? [])
          .filter((service) => service.status !== 'unconfigured')
          .map((service) => [service.id, service]),
      ),
    [data?.services],
  );
  const history = data?.history ?? [];
  const configuredServices = ACTIONABLE_SERVICES.map((id) => services[id]).filter(
    (service): service is AdminHealthService =>
      Boolean(service && service.status !== 'unconfigured'),
  );
  const usageTrendMetrics = configuredServices.flatMap((service) => service.usage ?? []);
  const failedChecks = configuredServices.reduce(
    (count, service) =>
      count +
      service.checks.filter((check) =>
        ['down', 'failure', 'failed', 'timed_out', 'startup_failure', 'action_required'].includes(
          check.status,
        ),
      ).length,
    0,
  );
  const pendingChecks = configuredServices.some((service) =>
    service.checks.some((check) =>
      [
        'grace',
        'new',
        'queued',
        'in_progress',
        'waiting',
        'requested',
        'pending',
        'cancelled',
        'canceled',
      ].includes(check.status),
    ),
  );
  const backupAge =
    data?.backup?.lastSuccessAt && now > 0
      ? now - Date.parse(data.backup.lastSuccessAt)
      : Number.POSITIVE_INFINITY;
  const backupTone: Tone = !data?.backup
    ? 'neutral'
    : data.backup.ok && backupAge <= 30 * 60 * 60_000
      ? backupAge > 26 * 60 * 60_000
        ? 'warning'
        : 'good'
      : 'danger';
  const hostUnavailable = Boolean(data && !data.host);
  const backupUnavailable = Boolean(data && !data.backup);
  const diskUsedPercent = data?.host
    ? percentOf(data.host.diskTotalBytes - data.host.diskFreeBytes, data.host.diskTotalBytes)
    : 0;
  const memoryUsedPercent = data?.host
    ? percentOf(data.host.memoryTotalBytes - data.host.memoryFreeBytes, data.host.memoryTotalBytes)
    : 0;
  const loadPerCorePercent = data?.host?.cpuCount
    ? (data.host.cpuLoad1 / data.host.cpuCount) * 100
    : 0;
  const diskTone = resourceTone(diskUsedPercent, 80, 90);
  const memoryTone = resourceTone(memoryUsedPercent, 85, 95);
  const loadTone = data?.host?.cpuCount ? resourceTone(loadPerCorePercent, 100, 200) : 'neutral';
  const hostTone = [diskTone, memoryTone, loadTone].includes('danger')
    ? 'danger'
    : [diskTone, memoryTone, loadTone].includes('warning')
      ? 'warning'
      : 'good';
  const r2StorageUsage = services.r2?.usage?.find((usage) => usage.metric === 'r2Storage');
  const storageTone =
    r2StorageUsage == null
      ? 'neutral'
      : resourceTone(percentOf(r2StorageUsage.used, r2StorageUsage.limit), 80, 100);
  const storageAttention = storageTone === 'danger';
  const sourceUnavailable = configuredServices.some((service) => service.status === 'error');
  const hardAttention =
    Boolean(failedChecks) ||
    configuredServices.some((service) => service.status === 'attention') ||
    backupTone === 'danger' ||
    hostTone === 'danger' ||
    storageAttention;
  const reviewAttention =
    Boolean(
      error ||
      data?.stale ||
      sourceUnavailable ||
      pendingChecks ||
      hostUnavailable ||
      backupUnavailable,
    ) ||
    backupTone === 'warning' ||
    hostTone === 'warning' ||
    storageTone === 'warning';
  const hasAttention = hardAttention || reviewAttention;
  const hasSignals = Boolean(
    data?.host ||
    data?.backup ||
    configuredServices.some(
      (service) =>
        service.checks.length ||
        service.unresolvedReturned != null ||
        service.domainStatus ||
        service.projectStatus ||
        service.latestDeploymentStatus ||
        service.usage?.length ||
        service.details?.length,
    ),
  );
  const summaryTone: Tone = hardAttention
    ? 'danger'
    : reviewAttention
      ? 'warning'
      : hasSignals
        ? 'good'
        : 'neutral';
  const toneColor = (tone: Tone) =>
    ({
      good: theme.success,
      warning: theme.warning,
      danger: theme.danger,
      neutral: theme.textSecondary,
    })[tone];
  const trendSeries = [
    ...(data?.host
      ? [
          {
            key: 'disk',
            title: t('adminMonitoring.diskTrend'),
            color: theme.primary,
            values: history.flatMap((point) =>
              point.diskTotalBytes && point.diskFreeBytes != null
                ? [percentOf(point.diskFreeBytes, point.diskTotalBytes)]
                : [],
            ),
            valueLabel: t('adminMonitoring.availablePercent'),
          },
          {
            key: 'memory',
            title: t('adminMonitoring.memoryTrend'),
            color: theme.brand,
            values: history.flatMap((point) =>
              point.memoryTotalBytes && point.memoryFreeBytes != null
                ? [percentOf(point.memoryFreeBytes, point.memoryTotalBytes)]
                : [],
            ),
            valueLabel: t('adminMonitoring.availablePercent'),
          },
          {
            key: 'load',
            title: t('adminMonitoring.loadTrend'),
            color: theme.premium,
            values: history.flatMap((point) => (point.cpuLoad1 == null ? [] : [point.cpuLoad1])),
            valueLabel: t('adminMonitoring.loadAverage'),
          },
        ]
      : []),
    ...usageTrendMetrics.map((metric) => ({
      key: metric.metric,
      title: t(`adminMonitoring.usage.${metric.metric}`),
      color: toneColor(resourceTone(percentOf(metric.used, metric.limit), 80, 100)),
      values: history.flatMap((point) => {
        const used = point.usage?.[metric.metric];
        return used == null ? [] : [percentOf(used, metric.limit)];
      }),
      valueLabel: t('adminMonitoring.quotaPercent', {
        value: percentOf(metric.used, metric.limit).toFixed(1),
      }),
    })),
  ];
  const availableTrends = trendSeries.filter((series) => series.values.length >= 2);
  const relative = (timestamp?: string | null) => {
    if (!now) return t('adminMonitoring.unknownTime');
    const value = relativeTime(timestamp, now);
    if (!value) return t('adminMonitoring.unknownTime');
    return t(`adminMonitoring.relative.${value.direction}.${value.unit}`, {
      count: value.count,
    });
  };
  const serviceTone = (service?: AdminHealthService): Tone => {
    if (!service) return 'neutral';
    if (service.status === 'error') return 'danger';
    if (service.status === 'attention') return 'warning';
    return service.status === 'connected' ? 'good' : 'neutral';
  };
  const deploymentTone = (service?: AdminHealthService): Tone => {
    if (service?.status === 'error') return 'danger';
    const status = service?.latestDeploymentStatus;
    if (status === 'success') return 'good';
    if (status === 'failure' || status === 'canceled') return 'danger';
    if (status === 'in_progress' || status === 'queued') return 'warning';
    return 'neutral';
  };
  const stateLabel = (tone: Tone) => t(`adminMonitoring.state.${tone}`);
  const statusLabel = (status: string) =>
    t(`adminMonitoring.check.${status}`, { defaultValue: t('adminMonitoring.check.unknown') });
  const checkTone = (status: string): Tone => {
    if (
      ['down', 'failure', 'failed', 'timed_out', 'startup_failure', 'action_required'].includes(
        status,
      )
    )
      return 'danger';
    if (
      [
        'grace',
        'new',
        'queued',
        'in_progress',
        'waiting',
        'requested',
        'pending',
        'cancelled',
        'canceled',
      ].includes(status)
    )
      return 'warning';
    if (['up', 'success', 'completed'].includes(status)) return 'good';
    return 'neutral';
  };

  const updateText = data?.generatedAt
    ? t('adminMonitoring.updatedAgo', { age: relative(data.generatedAt) })
    : null;

  return (
    <View style={styles.page}>
      <ThemedView style={[styles.summary, { borderColor: toneColor(summaryTone) }]}>
        <View style={styles.summaryText}>
          <View style={styles.summaryTitle}>
            <View style={[styles.dot, { backgroundColor: toneColor(summaryTone) }]} />
            <ThemedText type="smallBold" style={{ color: toneColor(summaryTone) }}>
              {error
                ? t('adminMonitoring.loadFailed')
                : data?.stale
                  ? t('adminMonitoring.stale')
                  : hasAttention
                    ? t('adminMonitoring.summaryAttention')
                    : hasSignals
                      ? t('adminMonitoring.summaryHealthy')
                      : t('adminMonitoring.summaryEmpty')}
            </ThemedText>
          </View>
          <ThemedText type="small" themeColor="textSecondary">
            {updateText ?? t('adminMonitoring.notCollected')}
          </ThemedText>
        </View>
        <Button
          variant="secondary"
          icon={RefreshCw}
          title={t('adminMonitoring.refresh')}
          onPress={onRefresh}
          disabled={loading}
        />
      </ThemedView>

      {error && (
        <ThemedText type="small" style={{ color: theme.danger }}>
          {t('adminMonitoring.loadFailedHint')}
        </ThemedText>
      )}
      {data?.stale && (
        <ThemedText type="small" style={{ color: theme.warning }}>
          {t('adminMonitoring.staleHint')}
        </ThemedText>
      )}
      {(services.healthchecks || services.uptimerobot) && (
        <ThemedView style={[styles.card, styles.compactCard, { borderColor: theme.border }]}>
          <View style={styles.rowBetween}>
            <ThemedText type="smallBold">{t('adminMonitoring.availabilityTitle')}</ThemedText>
            <Button
              variant="ghost"
              title={t(
                showAllChecks ? 'adminMonitoring.showFewerChecks' : 'adminMonitoring.showAllChecks',
              )}
              onPress={() => setShowAllChecks((value) => !value)}
            />
          </View>
          {services.healthchecks && (
            <CheckList
              service={services.healthchecks}
              toneColor={toneColor}
              labelFor={statusLabel}
              toneFor={checkTone}
              relative={relative}
              collapsed={!showAllChecks}
            />
          )}
          {services.uptimerobot && (
            <CheckList
              service={services.uptimerobot}
              toneColor={toneColor}
              labelFor={statusLabel}
              toneFor={checkTone}
              relative={relative}
              timeKey="lastCheckAt"
              collapsed={!showAllChecks}
            />
          )}
        </ThemedView>
      )}

      {configuredServices.some((service) => service.status === 'error') && (
        <ThemedView style={[styles.card, styles.compactCard, { borderColor: theme.warning }]}>
          <ThemedText type="smallBold">{t('adminMonitoring.sourcesTitle')}</ThemedText>
          {configuredServices
            .filter((service) => service.status === 'error')
            .map((service) => (
              <View key={service.id} style={styles.rowBetween}>
                <ThemedText type="small">{service.name}</ThemedText>
                <ThemedText type="small" style={{ color: theme.warning }}>
                  {service.code
                    ? t(`adminMonitoring.sourceError.${service.code}`, {
                        defaultValue: t('adminMonitoring.sourceError.request_failed'),
                      })
                    : t('adminMonitoring.sourceError.request_failed')}
                </ThemedText>
              </View>
            ))}
        </ThemedView>
      )}

      {(hostUnavailable || backupUnavailable) && (
        <ThemedView style={[styles.unavailable, { borderColor: theme.warning }]}>
          <View style={[styles.dot, { backgroundColor: theme.warning }]} />
          <ThemedText type="small" style={{ color: theme.warning }}>
            {[
              hostUnavailable ? t('adminMonitoring.hostUnavailable') : null,
              backupUnavailable ? t('adminMonitoring.backupUnavailable') : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </ThemedText>
        </ThemedView>
      )}

      {loading && !data ? (
        <ActivityIndicator color={theme.primary} />
      ) : (
        <>
          {data?.host && (
            <View style={styles.grid}>
              <ThemedView style={[styles.card, styles.wideCard, { borderColor: theme.border }]}>
                <ThemedText type="smallBold">{t('adminMonitoring.serverTitle')}</ThemedText>
                <View style={styles.metrics}>
                  <ResourceGauge
                    label={t('adminMonitoring.diskUsed')}
                    used={data.host.diskTotalBytes - data.host.diskFreeBytes}
                    total={data.host.diskTotalBytes}
                    tone={diskTone}
                    format={formatBytes}
                  />
                  <ResourceGauge
                    label={t('adminMonitoring.memoryUsed')}
                    used={data.host.memoryTotalBytes - data.host.memoryFreeBytes}
                    total={data.host.memoryTotalBytes}
                    tone={memoryTone}
                    format={formatBytes}
                  />
                  <View style={styles.stat}>
                    <ThemedText type="small" themeColor="textSecondary">
                      {t('adminMonitoring.systemLoad')}
                    </ThemedText>
                    <ThemedText type="subtitle" style={{ color: toneColor(loadTone) }}>
                      {data.host.cpuLoad1.toFixed(2)} / {data.host.cpuCount}
                    </ThemedText>
                    <ThemedText type="small" themeColor="textSecondary">
                      {t('adminMonitoring.loadPerCore')}
                    </ThemedText>
                  </View>
                </View>
                <ThemedText type="small" themeColor="textSecondary">
                  {t('adminMonitoring.serverUptime', {
                    age: relative(new Date(now - data.host.uptimeSeconds * 1000).toISOString()),
                  })}
                </ThemedText>
              </ThemedView>
            </View>
          )}

          {data?.backup && (
            <ThemedView
              style={[
                styles.card,
                styles.compactCard,
                {
                  borderColor: toneColor(backupTone),
                },
              ]}
            >
              <View style={styles.rowBetween}>
                <ThemedText type="smallBold">{t('adminMonitoring.backupTitle')}</ThemedText>
                <StatusPill label={stateLabel(backupTone)} color={toneColor(backupTone)} />
              </View>
              <View style={styles.rowBetween}>
                <ThemedText type="small" themeColor="textSecondary">
                  {t('adminMonitoring.lastBackup')}
                </ThemedText>
                <ThemedText type="smallBold">{relative(data.backup.lastSuccessAt)}</ThemedText>
              </View>
              {data.backup.repositoryBytes != null && (
                <View style={styles.rowBetween}>
                  <ThemedText type="small" themeColor="textSecondary">
                    {t('adminMonitoring.backupRepoSize')}
                  </ThemedText>
                  <ThemedText type="smallBold">
                    {formatBytes(data.backup.repositoryBytes)}
                  </ThemedText>
                </View>
              )}
            </ThemedView>
          )}

          <View style={styles.grid}>
            {services.sentry && (
              <SignalCard
                title={t('adminMonitoring.sentryTitle')}
                tone={
                  services.sentry.unresolvedReturned == null
                    ? serviceTone(services.sentry)
                    : services.sentry.unresolvedReturned
                      ? 'warning'
                      : 'good'
                }
                label={
                  services.sentry.unresolvedReturned == null
                    ? t('adminMonitoring.sourceUnavailable')
                    : services.sentry.unresolvedLimitReached
                      ? t('adminMonitoring.openIssuesAtLeast', {
                          count: services.sentry.unresolvedReturned,
                        })
                      : t('adminMonitoring.openIssues', {
                          count: services.sentry.unresolvedReturned,
                        })
                }
                detail={
                  services.sentry.unresolvedReturned == null
                    ? t('adminMonitoring.sourceUnavailable')
                    : t('adminMonitoring.sentryScope')
                }
                color={toneColor(
                  services.sentry.unresolvedReturned == null
                    ? serviceTone(services.sentry)
                    : services.sentry.unresolvedReturned
                      ? 'warning'
                      : 'good',
                )}
              />
            )}
            {services['cloudflare-pages'] && (
              <SignalCard
                title={t('adminMonitoring.pagesTitle')}
                tone={deploymentTone(services['cloudflare-pages'])}
                label={statusLabel(
                  services['cloudflare-pages'].latestDeploymentStatus ?? 'unknown',
                )}
                detail={
                  services['cloudflare-pages'].latestDeploymentAt
                    ? t('adminMonitoring.deployedAgo', {
                        age: relative(services['cloudflare-pages'].latestDeploymentAt),
                      })
                    : t('adminMonitoring.deploymentTimeUnknown')
                }
                color={toneColor(deploymentTone(services['cloudflare-pages']))}
              />
            )}
            {services.supabase && (
              <SignalCard
                title={t('adminMonitoring.databaseTitle')}
                tone={
                  services.supabase.projectStatus
                    ? services.supabase.projectStatus === 'ACTIVE_HEALTHY'
                      ? 'good'
                      : 'warning'
                    : serviceTone(services.supabase)
                }
                label={t(
                  !services.supabase.projectStatus
                    ? 'adminMonitoring.sourceUnavailable'
                    : services.supabase.projectStatus === 'ACTIVE_HEALTHY'
                      ? 'adminMonitoring.databaseHealthy'
                      : 'adminMonitoring.databaseAttention',
                )}
                detail={services.supabase.projectStatus ?? t('adminMonitoring.statusUnavailable')}
                color={toneColor(
                  services.supabase.projectStatus === 'ACTIVE_HEALTHY' ? 'good' : 'warning',
                )}
              />
            )}
            {services.resend && (
              <SignalCard
                title={t('adminMonitoring.emailTitle')}
                tone={
                  services.resend.domainStatus
                    ? services.resend.domainStatus === 'verified'
                      ? 'good'
                      : 'warning'
                    : serviceTone(services.resend)
                }
                label={t(
                  !services.resend.domainStatus
                    ? 'adminMonitoring.sourceUnavailable'
                    : services.resend.domainStatus === 'verified'
                      ? 'adminMonitoring.domainVerified'
                      : 'adminMonitoring.domainAttention',
                )}
                detail={services.resend.domainStatus ?? t('adminMonitoring.statusUnavailable')}
                color={toneColor(services.resend.domainStatus === 'verified' ? 'good' : 'warning')}
              />
            )}
          </View>

          {services.github && (
            <ThemedView style={[styles.card, styles.compactCard, { borderColor: theme.border }]}>
              <View style={styles.rowBetween}>
                <ThemedText type="smallBold">{t('adminMonitoring.githubTitle')}</ThemedText>
                {services.github.expiresAt && (
                  <ThemedText
                    type="small"
                    style={{
                      color: relativeTime(services.github.expiresAt, now)
                        ? theme.warning
                        : theme.textSecondary,
                    }}
                  >
                    {t('adminMonitoring.tokenExpiry', {
                      age: relative(services.github.expiresAt),
                    })}
                  </ThemedText>
                )}
              </View>
              <CheckList
                service={services.github}
                toneColor={toneColor}
                labelFor={statusLabel}
                toneFor={checkTone}
                relative={relative}
                timeKey="updatedAt"
              />
            </ThemedView>
          )}

          {configuredServices.some(
            (service) => service.usage?.length || service.details?.length,
          ) && (
            <View style={styles.usageSection}>
              <View style={styles.usageHeading}>
                <ThemedText type="smallBold">{t('adminMonitoring.usageTitle')}</ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  {t('adminMonitoring.usageDisclaimer')}
                </ThemedText>
              </View>
              <View style={styles.grid}>
                {configuredServices
                  .filter((service) => service.usage?.length || service.details?.length)
                  .map((service) => (
                    <UsageCard
                      key={service.id}
                      service={service}
                      relative={relative}
                      toneColor={toneColor}
                    />
                  ))}
              </View>
            </View>
          )}

          {trendSeries.length > 0 && (
            <View style={styles.usageSection}>
              <View style={styles.usageHeading}>
                <ThemedText type="smallBold">{t('adminMonitoring.usageTrendsTitle')}</ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  {t('adminMonitoring.usageTrendsWindow')}
                </ThemedText>
              </View>
              {availableTrends.length > 0 && (
                <View style={styles.trendGrid}>
                  {availableTrends.map((series) => (
                    <TrendCard
                      key={series.key}
                      title={series.title}
                      color={series.color}
                      values={series.values}
                      valueLabel={series.valueLabel}
                    />
                  ))}
                </View>
              )}
              {availableTrends.length < trendSeries.length && (
                <ThemedText type="small" themeColor="textSecondary">
                  {t('adminMonitoring.collectingTrend')}
                </ThemedText>
              )}
            </View>
          )}
        </>
      )}
    </View>
  );
}

function UsageCard({
  service,
  relative,
  toneColor,
}: {
  service: AdminHealthService;
  relative: (timestamp?: string | null) => string;
  toneColor: (tone: Tone) => string;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const usageLabel = (metric: string) => t(`adminMonitoring.usage.${metric}`);
  const detailsLabel = (metric: string) => t(`adminMonitoring.detail.${metric}`);
  const formatValue = (value: number, unit: string) => {
    if (unit === 'bytes') return formatBytes(value);
    if (unit === 'gigabytes') return `${value.toLocaleString()} GB`;
    if (unit === 'cores') return `${value.toLocaleString()} ${t('adminMonitoring.coreUnit')}`;
    return Math.round(value).toLocaleString();
  };
  return (
    <ThemedView
      style={[
        styles.card,
        { borderColor: service.status === 'error' ? theme.warning : theme.border },
      ]}
    >
      <View style={styles.rowBetween}>
        <ThemedText type="smallBold">{t(`adminMonitoring.service.${service.id}`)}</ThemedText>
        {service.status === 'error' && (
          <StatusPill label={t('adminMonitoring.sourceUnavailable')} color={theme.warning} />
        )}
      </View>
      {service.usage?.map((metric) => {
        const tone = resourceTone(percentOf(metric.used, metric.limit), 80, 100);
        const remaining = Math.max(0, metric.limit - metric.used);
        return (
          <View key={metric.metric} style={styles.usageMetric}>
            <View style={styles.rowBetween}>
              <ThemedText type="small">{usageLabel(metric.metric)}</ThemedText>
              <ThemedText type="smallBold" style={{ color: toneColor(tone) }}>
                {formatValue(metric.used, metric.unit)} / {formatValue(metric.limit, metric.unit)}
              </ThemedText>
            </View>
            <View style={[styles.track, { backgroundColor: theme.backgroundElement }]}>
              <View
                style={[
                  styles.fill,
                  {
                    width: `${percentOf(metric.used, metric.limit)}%`,
                    backgroundColor: toneColor(tone),
                  },
                ]}
              />
            </View>
            <View style={styles.rowBetween}>
              <ThemedText type="small" themeColor="textSecondary">
                {t('adminMonitoring.remaining', {
                  value: formatValue(remaining, metric.unit),
                  period: t(`adminMonitoring.period.${metric.period}`),
                })}
              </ThemedText>
              {metric.estimated && (
                <ThemedText type="small" themeColor="textSecondary">
                  {t('adminMonitoring.estimate')}
                </ThemedText>
              )}
            </View>
          </View>
        );
      })}
      {service.details?.map((detail) => (
        <View key={detail.metric} style={styles.rowBetween}>
          <ThemedText type="small" themeColor="textSecondary">
            {detailsLabel(detail.metric)}
          </ThemedText>
          <ThemedText type="smallBold">{formatValue(detail.value, detail.unit)}</ThemedText>
        </View>
      ))}
      {service.usageCheckedAt && (
        <ThemedText type="small" themeColor="textSecondary">
          {t('adminMonitoring.sourceUpdatedAgo', { age: relative(service.usageCheckedAt) })}
        </ThemedText>
      )}
      {service.id === 'r2' && (
        <ThemedText type="small" themeColor="textSecondary">
          {t('adminMonitoring.r2MetricsNote')}
        </ThemedText>
      )}
      {service.id === 'servitro' && (
        <ThemedText type="small" themeColor="textSecondary">
          {t('adminMonitoring.servitroUsageUnavailable')}
        </ThemedText>
      )}
    </ThemedView>
  );
}

function resourceTone(value: number, warningAt: number, dangerAt: number): Tone {
  if (value >= dangerAt) return 'danger';
  if (value >= warningAt) return 'warning';
  return 'good';
}

function ResourceGauge({
  label,
  used,
  total,
  tone,
  format,
}: {
  label: string;
  used: number;
  total: number;
  tone: Tone;
  format: (value: number) => string;
}) {
  const theme = useTheme();
  const percentage = percentOf(used, total);
  const color =
    tone === 'danger' ? theme.danger : tone === 'warning' ? theme.warning : theme.success;
  return (
    <View style={styles.stat}>
      <ThemedText type="small" themeColor="textSecondary">
        {label}
      </ThemedText>
      <ThemedText type="subtitle">{percentage.toFixed(0)}%</ThemedText>
      <View style={[styles.track, { backgroundColor: theme.backgroundElement }]}>
        <View style={[styles.fill, { width: `${percentage}%`, backgroundColor: color }]} />
      </View>
      <ThemedText type="small" themeColor="textSecondary">
        {format(used)} / {format(total)}
      </ThemedText>
    </View>
  );
}

function SignalCard({
  title,
  tone,
  label,
  detail,
  color,
}: {
  title: string;
  tone: Tone;
  label: string;
  detail: string;
  color: string;
}) {
  const theme = useTheme();
  return (
    <ThemedView
      style={[
        styles.card,
        styles.signalCard,
        { borderColor: tone === 'good' || tone === 'neutral' ? theme.border : color },
      ]}
    >
      <ThemedText type="small" themeColor="textSecondary">
        {title}
      </ThemedText>
      <StatusPill label={label} color={color} />
      <ThemedText type="small">{detail}</ThemedText>
    </ThemedView>
  );
}

function CheckList({
  service,
  toneColor,
  labelFor,
  toneFor,
  relative,
  timeKey = 'lastPing',
  collapsed = false,
}: {
  service: AdminHealthService;
  toneColor: (tone: Tone) => string;
  labelFor: (status: string) => string;
  toneFor: (status: string) => Tone;
  relative: (timestamp?: string | null) => string;
  timeKey?: 'lastPing' | 'lastCheckAt' | 'updatedAt';
  collapsed?: boolean;
}) {
  const { t } = useTranslation();
  const checks = collapsed
    ? service.checks.filter((check) => !['up', 'success', 'completed'].includes(check.status))
    : service.checks;
  return (
    <View style={styles.checkGroup}>
      {service.checks.length === 0 ? (
        <ThemedText type="small" themeColor="textSecondary">
          {t('adminMonitoring.noChecks')}
        </ThemedText>
      ) : checks.length === 0 ? (
        <ThemedText type="small" themeColor="textSecondary">
          {t('adminMonitoring.allChecksPassing', { count: service.checks.length })}
        </ThemedText>
      ) : (
        checks.map((check, index) => {
          const tone = toneFor(check.status);
          const time =
            timeKey === 'updatedAt'
              ? check.updatedAt
              : timeKey === 'lastCheckAt'
                ? check.lastCheckAt
                : check.lastPing;
          return (
            <View key={`${service.id}-${index}`} style={styles.checkRow}>
              <View style={styles.checkName}>
                <View style={[styles.dot, { backgroundColor: toneColor(tone) }]} />
                <ThemedText type="small" numberOfLines={1}>
                  {check.name}
                </ThemedText>
              </View>
              <ThemedText type="small" style={{ color: toneColor(tone) }}>
                {labelFor(check.status)}
              </ThemedText>
              {time ? (
                <ThemedText type="small" themeColor="textSecondary">
                  {t('adminMonitoring.checkedAgo', { age: relative(time) })}
                </ThemedText>
              ) : null}
            </View>
          );
        })
      )}
    </View>
  );
}

function StatusPill({ label, color }: { label: string; color: string }) {
  return (
    <View style={[styles.pill, { borderColor: color }]}>
      <View style={[styles.dot, { backgroundColor: color }]} />
      <ThemedText type="smallBold" style={{ color }}>
        {label}
      </ThemedText>
    </View>
  );
}

function TrendCard({
  title,
  color,
  values,
  valueLabel,
}: {
  title: string;
  color: string;
  values: number[];
  valueLabel: string;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const points = lineChartPoints(values);
  const hasTrend = values.length >= 2 && Boolean(points);
  const lastPointY = Number(points.split(' ').at(-1)?.split(',')[1]);
  return (
    <ThemedView style={[styles.card, styles.trendCard, { borderColor: theme.border }]}>
      <ThemedText type="smallBold">{title}</ThemedText>
      {hasTrend ? (
        <Svg
          accessibilityRole="image"
          accessibilityLabel={t('adminMonitoring.chartAccessibility', {
            metric: title,
            samples: values.length,
          })}
          width="100%"
          height={64}
          viewBox="0 0 320 64"
          preserveAspectRatio="none"
        >
          <Line x1="0" y1="60" x2="320" y2="60" stroke={theme.border} strokeWidth="1" />
          <Polyline
            points={points}
            fill="none"
            stroke={color}
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Circle cx="320" cy={Number.isFinite(lastPointY) ? lastPointY : 32} r="3" fill={color} />
        </Svg>
      ) : (
        <View style={styles.emptyChart}>
          <ThemedText type="small" themeColor="textSecondary">
            {t('adminMonitoring.collectingTrend')}
          </ThemedText>
        </View>
      )}
      {valueLabel ? (
        <ThemedText type="small" themeColor="textSecondary">
          {valueLabel}
        </ThemedText>
      ) : null}
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  page: { gap: Spacing.three },
  summary: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.three,
    padding: Spacing.three,
    borderRadius: 12,
    borderWidth: 1,
  },
  summaryText: { flex: 1, gap: Spacing.one },
  summaryTitle: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.three },
  card: {
    flexGrow: 1,
    flexBasis: 300,
    padding: Spacing.three,
    borderRadius: 12,
    borderWidth: 1,
    gap: Spacing.two,
  },
  compactCard: { flexGrow: 0, flexBasis: 'auto', padding: Spacing.two },
  unavailable: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    borderWidth: 1,
    borderRadius: 12,
    padding: Spacing.two,
  },
  wideCard: { flexBasis: '100%' },
  metrics: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.three },
  stat: { flex: 1, minWidth: 150, gap: Spacing.one },
  track: { height: 8, overflow: 'hidden', borderRadius: 999 },
  fill: { height: '100%', borderRadius: 999 },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  usageMetric: { gap: Spacing.one, marginTop: Spacing.two },
  signalCard: { alignItems: 'flex-start' },
  trendGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two, width: '100%' },
  usageSection: { gap: Spacing.two },
  usageHeading: { gap: Spacing.one },
  trendCard: { flexBasis: 220, gap: Spacing.two },
  emptyChart: { height: 64, justifyContent: 'center' },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.one,
  },
  dot: { width: 8, height: 8, borderRadius: 4 },
  checkGroup: { gap: Spacing.two, marginTop: Spacing.two },
  checkRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: Spacing.two },
  checkName: {
    flex: 1,
    minWidth: 120,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
});
