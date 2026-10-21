import { fireEvent, render } from '@testing-library/react-native';
import SignInScreen from '@/app/[locale]/(auth)/sign-in';

jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn() },
  useLocalSearchParams: () => ({}),
}));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: 'View' }));
jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('@/contexts/auth', () => ({ useAuth: () => ({ signIn: jest.fn() }) }));
jest.mock('@/lib/i18n/href', () => ({ lhref: (path: string) => `/en${path}` }));
jest.mock('lucide-react-native', () => ({ Eye: () => null, EyeOff: () => null }));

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
