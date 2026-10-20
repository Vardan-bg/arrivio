import { fireEvent, render } from '@testing-library/react-native';
import { router } from 'expo-router';
import { DiscoverabilityLink } from '@/components/discoverability-link';
import { useAuth } from '@/contexts/auth';

jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('@/contexts/auth', () => ({ useAuth: jest.fn() }));
jest.mock('@/contexts/locale', () => ({ useLocale: () => ({ locale: 'es' }) }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));

it.each(['organization', 'queue', 'event'] as const)(
  'gates the %s action on platform admin',
  async (kind) => {
    for (const profile of [
      null,
      { is_queue_owner: true },
      { is_reviewer: true },
      { subscription: 'premium' },
    ]) {
      jest.mocked(useAuth).mockReturnValue({ profile, isLoading: false } as never);
      const view = await render(<DiscoverabilityLink kind={kind} id="page" />);
      expect(view.toJSON()).toBeNull();
      await view.unmount();
    }
    jest.mocked(useAuth).mockReturnValue({ profile: { is_admin: true }, isLoading: true } as never);
    const loading = await render(<DiscoverabilityLink kind={kind} id="page" />);
    expect(loading.toJSON()).toBeNull();
    await loading.unmount();
    jest
      .mocked(useAuth)
      .mockReturnValue({ profile: { is_admin: true }, isLoading: false } as never);
    const admin = await render(<DiscoverabilityLink kind={kind} id="page" />);
    await fireEvent.press(admin.getByText('discoverability.title'));
    expect(router.push).toHaveBeenLastCalledWith(`/es/discoverability/${kind}/page`);
  },
);
