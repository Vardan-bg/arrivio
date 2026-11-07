import { render, screen } from '@testing-library/react-native';
import { AdminServiceMonitoring } from '@/components/admin-service-monitoring';
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('@/hooks/use-theme', () => ({ useTheme: () => ({ border: '#888' }) }));
jest.mock('@/components/themed-text', () => ({ ThemedText: require('react-native').Text }));
jest.mock('@/components/themed-view', () => ({ ThemedView: require('react-native').View }));
it('shows stale evidence and worker failures without treating connectivity as health', async () => {
  await render(
    <AdminServiceMonitoring
      data={{
        generatedAt: null,
        stale: true,
        services: [
          {
            id: 'healthchecks',
            name: 'Healthchecks',
            status: 'attention',
            checks: [{ name: 'Reminders', status: 'down' }],
          },
        ],
      }}
    />,
  );
  expect(screen.getByText('adminMonitoring.stale')).toBeTruthy();
  expect(screen.getByText('Healthchecks · adminMonitoring.status.attention')).toBeTruthy();
  expect(screen.getByText('Reminders · adminMonitoring.check.down')).toBeTruthy();
});
