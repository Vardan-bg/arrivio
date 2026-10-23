import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { SupportButton } from '@/components/support-button';
import { useSupport } from '@/contexts/support';
import { useAuth } from '@/contexts/auth';
import { Colors } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

jest.mock('@/contexts/support', () => ({ useSupport: jest.fn() }));
jest.mock('@/contexts/auth', () => ({ useAuth: jest.fn() }));
jest.mock('@/hooks/use-theme', () => ({ useTheme: jest.fn() }));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { resolvedLanguage: 'es' } }),
}));

it('opens chat in the app language and shows a retryable failure', async () => {
  jest.mocked(useTheme).mockReturnValue(Colors.light);
  const open = jest
    .fn()
    .mockRejectedValueOnce(new Error('missing native module'))
    .mockResolvedValue(undefined);
  jest.mocked(useSupport).mockReturnValue(open);
  jest.mocked(useAuth).mockReturnValue({ isLoading: false } as ReturnType<typeof useAuth>);
  const ui = await render(<SupportButton />);
  fireEvent.press(ui.getByRole('button', { name: 'support.contact' }));
  await waitFor(() => expect(ui.getByRole('alert')).toBeTruthy());
  expect(open).toHaveBeenCalledWith('es');
  fireEvent.press(ui.getByRole('button', { name: 'support.close' }));
  fireEvent.press(ui.getByRole('button', { name: 'support.contact' }));
  await waitFor(() => expect(ui.queryByRole('alert')).toBeNull());
});
