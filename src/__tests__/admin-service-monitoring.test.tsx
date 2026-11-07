import { fireEvent, render, screen } from '@testing-library/react-native';
import { AdminServiceMonitoring } from '@/components/admin-service-monitoring';

jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('@/components/themed-text', () => ({ ThemedText: require('react-native').Text }));
jest.mock('@/components/themed-view', () => ({ ThemedView: require('react-native').View }));
jest.mock('@/components/button', () => ({
  Button: ({ title, onPress }: { title: string; onPress?: () => void }) => {
    const { Pressable, Text } = require('react-native');
    return (
      <Pressable onPress={onPress}>
        <Text>{title}</Text>
      </Pressable>
    );
  },
}));
jest.mock('react-native-svg', () => ({
  __esModule: true,
  default: () => null,
  Circle: () => null,
  Line: () => null,
  Polyline: () => null,
}));

it('shows stale evidence and failed worker checks', async () => {
  await render(
    <AdminServiceMonitoring
      data={{
        generatedAt: null,
        stale: true,
        history: [],
        services: [
          {
            id: 'healthchecks',
            name: 'Healthchecks',
            status: 'attention',
            checks: [
              { name: 'Reminders', status: 'down', lastPing: null },
              { name: 'Database poll', status: 'up', lastPing: null },
            ],
          },
        ],
      }}
      loading={false}
      error={false}
      onRefresh={jest.fn()}
    />,
  );
  expect(screen.getByText('adminMonitoring.stale')).toBeTruthy();
  expect(screen.getByText('adminMonitoring.check.down')).toBeTruthy();
  expect(screen.queryByText('adminMonitoring.check.up')).toBeNull();
  await fireEvent.press(screen.getByText('adminMonitoring.showAllChecks'));
  expect(screen.getByText('Database poll')).toBeTruthy();
});

it('shows useful service data while hiding API-access-only integrations', async () => {
  const generatedAt = new Date().toISOString();
  await render(
    <AdminServiceMonitoring
      data={{
        generatedAt,
        stale: false,
        host: {
          diskFreeBytes: 4_000_000_000,
          diskTotalBytes: 10_000_000_000,
          memoryFreeBytes: 2_000_000_000,
          memoryTotalBytes: 8_000_000_000,
          cpuLoad1: 0.4,
          cpuCount: 2,
          uptimeSeconds: 86400,
        },
        backup: {
          ok: true,
          lastSuccessAt: new Date(Date.now() - 3 * 60 * 60_000).toISOString(),
          repositoryBytes: 2_500_000_000,
        },
        history: [
          {
            at: new Date(Date.now() - 120_000).toISOString(),
            diskFreeBytes: 4_100_000_000,
            diskTotalBytes: 10_000_000_000,
            memoryFreeBytes: 2_100_000_000,
            memoryTotalBytes: 8_000_000_000,
            cpuLoad1: 0.3,
            repositoryBytes: 2_400_000_000,
            r2StorageBytes: 2_200_000_000,
            usage: { r2Storage: 800_000, resendMonthlyEmails: 22, sentryLogBytes: 28_000 },
          },
          {
            at: generatedAt,
            diskFreeBytes: 4_000_000_000,
            diskTotalBytes: 10_000_000_000,
            memoryFreeBytes: 2_000_000_000,
            memoryTotalBytes: 8_000_000_000,
            cpuLoad1: 0.4,
            repositoryBytes: 2_500_000_000,
            r2StorageBytes: 2_300_000_000,
            usage: { r2Storage: 826_435, resendMonthlyEmails: 24, sentryLogBytes: 29_214 },
          },
        ],
        services: [
          {
            id: 'expo',
            name: 'Expo / EAS',
            status: 'connected',
            checks: [],
          },
          {
            id: 'crisp',
            name: 'Crisp',
            status: 'connected',
            checks: [],
          },
          {
            id: 'cloudflare-pages',
            name: 'Cloudflare Pages',
            status: 'connected',
            latestDeploymentStatus: 'success',
            latestDeploymentAt: generatedAt,
            checks: [],
          },
          {
            id: 'supabase',
            name: 'Supabase production',
            status: 'connected',
            projectStatus: 'ACTIVE_HEALTHY',
            checks: [],
          },
          {
            id: 'resend',
            name: 'Resend',
            status: 'connected',
            domainStatus: 'verified',
            checks: [],
          },
          {
            id: 'sentry',
            name: 'Sentry',
            status: 'connected',
            unresolvedReturned: 0,
            checks: [],
          },
          {
            id: 'r2',
            name: 'Cloudflare R2',
            status: 'connected',
            checks: [],
            usage: [
              {
                metric: 'r2Storage',
                used: 826_435,
                limit: 10_000_000_000,
                unit: 'bytes',
                period: 'observedPeak',
                estimated: true,
              },
            ],
            details: [{ metric: 'r2Objects', value: 14, unit: 'objects' }],
          },
          {
            id: 'resend-usage',
            name: 'Resend usage',
            status: 'connected',
            checks: [],
            usage: [
              {
                metric: 'resendMonthlyEmails',
                used: 24,
                limit: 3000,
                unit: 'emails',
                period: 'monthToDate',
                estimated: true,
              },
            ],
          },
          {
            id: 'sentry-usage',
            name: 'Sentry usage',
            status: 'connected',
            checks: [],
            usage: [
              {
                metric: 'sentryLogBytes',
                used: 29_214,
                limit: 5_000_000_000,
                unit: 'bytes',
                period: 'rolling30d',
                estimated: true,
              },
            ],
          },
        ],
      }}
      loading={false}
      error={false}
      onRefresh={jest.fn()}
    />,
  );
  expect(screen.getByText('adminMonitoring.backupTitle')).toBeTruthy();
  expect(screen.getByText('adminMonitoring.usageTitle')).toBeTruthy();
  expect(screen.getAllByText('adminMonitoring.usage.r2Storage')).toHaveLength(2);
  expect(screen.getAllByText('adminMonitoring.usage.resendMonthlyEmails')).toHaveLength(2);
  expect(screen.getByText('adminMonitoring.usageTrendsTitle')).toBeTruthy();
  expect(screen.getByText('826 KB / 10 GB')).toBeTruthy();
  expect(screen.getByText('29.2 KB / 5 GB')).toBeTruthy();
  expect(screen.getByText('adminMonitoring.backupRepoSize')).toBeTruthy();
  expect(screen.getByText('adminMonitoring.diskTrend')).toBeTruthy();
  expect(screen.getByText('adminMonitoring.memoryTrend')).toBeTruthy();
  expect(screen.getByText('adminMonitoring.loadTrend')).toBeTruthy();
  expect(screen.getByText('adminMonitoring.databaseHealthy')).toBeTruthy();
  expect(screen.getByText('adminMonitoring.domainVerified')).toBeTruthy();
  expect(screen.queryByText('Expo / EAS')).toBeNull();
  expect(screen.queryByText('Crisp')).toBeNull();
  expect(screen.queryByText('adminMonitoring.status.connected')).toBeNull();
});

it('does not render unconfigured provider checks as health information', async () => {
  await render(
    <AdminServiceMonitoring
      data={{
        generatedAt: new Date().toISOString(),
        stale: false,
        history: [],
        services: [
          {
            id: 'supabase',
            name: 'Supabase production',
            status: 'unconfigured',
            checks: [],
          },
        ],
      }}
      loading={false}
      error={false}
      onRefresh={jest.fn()}
    />,
  );
  expect(screen.queryByText('adminMonitoring.databaseTitle')).toBeNull();
  expect(screen.getByText('adminMonitoring.summaryAttention')).toBeTruthy();
  expect(
    screen.getByText('adminMonitoring.hostUnavailable · adminMonitoring.backupUnavailable'),
  ).toBeTruthy();
});
