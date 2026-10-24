import { fireEvent, render, waitFor } from '@testing-library/react-native';
import MonitorSignIn from '@/app/[locale]/(auth)/monitor/[id]/sign-in';
import { useAuth } from '@/contexts/auth';

let mockParams: { id: string; printer?: string };
jest.mock('expo-router', () => ({
  router: { replace: jest.fn() },
  Redirect: ({ href }: { href: string }) => {
    const { Text } = jest.requireActual('react-native');
    return <Text testID="redirect">{href}</Text>;
  },
  useLocalSearchParams: () => mockParams,
  useFocusEffect: (cb: () => void) => jest.requireActual('react').useEffect(cb, [cb]),
}));
jest.mock('@/contexts/auth', () => ({ useAuth: jest.fn() }));
jest.mock('@/lib/api/queues', () => ({
  getQueueById: jest.fn().mockResolvedValue({ name: 'Clinic' }),
}));
jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: 'View' }));
jest.mock('@/lib/i18n/href', () => ({ lhref: (path: string) => `/en${path}` }));

beforeEach(() => {
  jest.clearAllMocks();
  mockParams = { id: 'queue123-abc', printer: '1' };
});

it.each(['1', undefined, 'https://other.example'])(
  'uses only the bounded printer destination: %s',
  async (printer) => {
    mockParams.printer = printer;
    jest
      .mocked(useAuth)
      .mockReturnValue({ user: { id: 'monitor-user' }, monitorQueueId: mockParams.id } as never);
    const ui = await render(<MonitorSignIn />);
    expect(ui.getByTestId('redirect').props.children).toBe(
      `/en/monitor/${mockParams.id}${printer === '1' ? '/printer' : ''}`,
    );
  },
);

it.each(['attnd.io', 'arrivio.app'])(
  'returns to printer setup after manual monitor sign-in (%s)',
  async (domain) => {
    const signIn = jest.fn().mockResolvedValue({ monitorQueueId: mockParams.id });
    jest
      .mocked(useAuth)
      .mockReturnValue({ signIn, refreshProfile: jest.fn().mockResolvedValue(undefined) } as never);
    const ui = await render(<MonitorSignIn />);
    await ui.findByText('“Clinic”');
    await fireEvent.changeText(ui.getByLabelText('auth.email'), `qm-queue123@${domain}`);
    await fireEvent.changeText(ui.getByLabelText('auth.password'), 'monitor-password');
    await fireEvent.press(ui.getByText('auth.signIn'));
    expect(signIn).toHaveBeenCalledWith(`qm-queue123@${domain}`, 'monitor-password');
    await waitFor(() =>
      expect(jest.requireMock('expo-router').router.replace).toHaveBeenCalledWith(
        '/en/monitor/queue123-abc/printer',
      ),
    );
  },
);
