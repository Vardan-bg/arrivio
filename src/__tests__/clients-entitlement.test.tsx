import { act, render } from '@testing-library/react-native';
import ClientsScreen from '@/app/[locale]/(app)/user/clients';
import { getAccountSubscription } from '@/lib/api/account';
import { listClients } from '@/lib/api/clients';
jest.mock('react-i18next', () => {
  const t = (key: string) => key;
  return { useTranslation: () => ({ t, i18n: { language: 'en' } }) };
});

let mockUser: { id: string } | null = { id: 'u1' };
jest.mock('expo-router', () => ({
  Stack: { Screen: () => null },
  router: {},
  useFocusEffect: (callback: () => void) => {
    const React = jest.requireActual('react');
    React.useEffect(callback, [callback]);
  },
}));
jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('@/contexts/auth', () => ({ useAuth: () => ({ user: mockUser }) }));
jest.mock('@/lib/api/account', () => ({ getAccountSubscription: jest.fn() }));
jest.mock('@/lib/api/clients', () => ({
  listClients: jest.fn(),
  createClient: jest.fn(),
  exportClientsCsv: jest.fn(),
}));
jest.mock('@/lib/export', () => ({ shareCsv: jest.fn() }));
jest.mock('@/components/premium', () => ({ PremiumButton: () => null }));
jest.mock('@/components/refreshable', () => ({ RefreshableFlatList: () => null }));
jest.mock('@/lib/api-client', () => ({
  ApiError: class extends Error {
    status = 403;
  },
}));
const subscription = (clients: boolean) =>
  ({ subscription: null, features: { clients } }) as Awaited<
    ReturnType<typeof getAccountSubscription>
  >;
beforeEach(() => {
  jest.clearAllMocks();
  mockUser = { id: 'u1' };
  jest.mocked(listClients).mockResolvedValue([]);
});
it('does not request clients for a free account', async () => {
  jest.mocked(getAccountSubscription).mockResolvedValue(subscription(false));
  const screen = await render(<ClientsScreen />);
  expect(screen.getByText('clients.locked')).toBeTruthy();
  expect(listClients).not.toHaveBeenCalled();
});
it('waits for entitlement resolution before requesting clients', async () => {
  let resolve!: (value: ReturnType<typeof subscription>) => void;
  jest.mocked(getAccountSubscription).mockReturnValue(
    new Promise((done) => {
      resolve = done;
    }),
  );
  const screen = await render(<ClientsScreen />);
  expect(listClients).not.toHaveBeenCalled();
  expect(screen.getByText('common.loading')).toBeTruthy();
  await act(async () => resolve(subscription(true)));
  expect(listClients).toHaveBeenCalledTimes(1);
});
it('ignores entitlement responses from the previous account', async () => {
  let resolve!: (value: ReturnType<typeof subscription>) => void;
  jest.mocked(getAccountSubscription).mockReturnValueOnce(
    new Promise((done) => {
      resolve = done;
    }),
  );
  const screen = await render(<ClientsScreen />);
  mockUser = { id: 'u2' };
  jest.mocked(getAccountSubscription).mockResolvedValue(subscription(false));
  await screen.rerender(<ClientsScreen />);
  await act(async () => resolve(subscription(true)));
  expect(listClients).not.toHaveBeenCalled();
  expect(screen.getByText('clients.locked')).toBeTruthy();
});
it('handles stale client permissions rejected by the backend', async () => {
  jest.mocked(getAccountSubscription).mockResolvedValue(subscription(true));
  const { ApiError } = jest.requireMock('@/lib/api-client');
  jest.mocked(listClients).mockRejectedValue(new ApiError('Denied'));
  const screen = await render(<ClientsScreen />);
  expect(screen.getByText('clients.locked')).toBeTruthy();
});
it('rechecks access after account transitions', async () => {
  jest.mocked(getAccountSubscription).mockResolvedValue(subscription(false));
  const screen = await render(<ClientsScreen />);
  mockUser = { id: 'u2' };
  jest.mocked(getAccountSubscription).mockResolvedValue(subscription(true));
  await screen.rerender(<ClientsScreen />);
  expect(listClients).toHaveBeenCalledTimes(1);
  mockUser = null;
  await screen.rerender(<ClientsScreen />);
  expect(listClients).toHaveBeenCalledTimes(1);
});

it('shows entitlement load failures without querying gated client data', async () => {
  jest.mocked(getAccountSubscription).mockRejectedValue(new Error('Subscription unavailable'));
  const screen = await render(<ClientsScreen />);
  expect(screen.getByText('Subscription unavailable')).toBeTruthy();
  expect(screen.getByText('common.retry')).toBeTruthy();
  expect(listClients).not.toHaveBeenCalled();
});
