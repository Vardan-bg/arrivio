import { fireEvent, render, waitFor } from '@testing-library/react-native';
import SignInScreen from '@/app/[locale]/(auth)/sign-in';

const mockSignIn = jest.fn();
let mockParams: { redirect?: string; error?: string } = {};

jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn() },
  useLocalSearchParams: () => mockParams,
}));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: 'View' }));
jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('@/contexts/auth', () => ({ useAuth: () => ({ signIn: mockSignIn }) }));
jest.mock('@/lib/i18n/href', () => ({ lhref: (path: string) => `/en${path}` }));
jest.mock('lucide-react-native', () => ({ Eye: () => null, EyeOff: () => null }));

beforeEach(() => {
  jest.clearAllMocks();
  mockParams = {};
});

it('identifies saved credentials and preserves email when the password changes', async () => {
  const screen = await render(<SignInScreen />);
  const email = screen.getByPlaceholderText('auth.email');
  const password = screen.getByPlaceholderText('auth.password');
  expect(email.props.autoComplete).toBe('username');
  expect(password.props.autoComplete).toBe('current-password');
  await fireEvent.changeText(email, 'autofill@example.com');
  await fireEvent.changeText(password, 'saved-password');
  expect(screen.getByPlaceholderText('auth.email').props.value).toBe('autofill@example.com');
});

it('sends a monitor account to the requested monitor page, not home', async () => {
  mockParams = { redirect: '/ru/monitor/26f9f585-0953-4ed8-b41a-6a13068245ec' };
  mockSignIn.mockResolvedValue({
    error: null,
    profile: { email: 'qm-26f9f585@attnd.io' },
    monitorQueueId: '26f9f585-0953-4ed8-b41a-6a13068245ec',
  });
  const screen = await render(<SignInScreen />);
  await fireEvent.changeText(screen.getByPlaceholderText('auth.email'), 'qm-26f9f585@attnd.io');
  await fireEvent.changeText(screen.getByPlaceholderText('auth.password'), 'testpass123');
  await fireEvent.press(screen.getAllByText('auth.signIn')[1]);
  await waitFor(() =>
    expect(jest.requireMock('expo-router').router.replace).toHaveBeenCalledWith(
      '/ru/monitor/26f9f585-0953-4ed8-b41a-6a13068245ec',
    ),
  );
});
