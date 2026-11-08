import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react-native';
import { Platform } from 'react-native';
import { router } from 'expo-router';
import { FirstVisitDialog } from '@/components/first-visit-dialog';

let mockAuth = { user: null as null | { id: string }, isLoading: false };
jest.mock('@/contexts/auth', () => ({ useAuth: () => mockAuth }));
jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (value: string) => value }) }));

const key = 'attnd:first-visit:v1';
beforeEach(async () => {
  mockAuth = { user: null, isLoading: false };
  await AsyncStorage.clear();
  jest.clearAllMocks();
});
const originalOS = Platform.OS;
afterEach(async () => {
  await cleanup();
  Platform.OS = originalOS;
});

it('remembers the first display before dismissal and stays hidden after remount', async () => {
  const ui = await render(<FirstVisitDialog locale="en" eligible />);
  await waitFor(() => expect(ui.getByText('firstVisit.title')).toBeTruthy());
  expect(await AsyncStorage.getItem(key)).toBe('1');
  await ui.unmount();
  const next = await render(<FirstVisitDialog locale="en" eligible />);
  await act(async () => {});
  expect(next.queryByText('firstVisit.title')).toBeNull();
});

it('does not show for an existing visit marker', async () => {
  await AsyncStorage.setItem(key, '1');
  const ui = await render(<FirstVisitDialog locale="en" eligible />);
  await act(async () => {});
  expect(ui.queryByText('firstVisit.title')).toBeNull();
});

it.each(['loading', 'signed-in', 'other-route'])(
  'does not show or consume the first visit when %s',
  async (state) => {
    mockAuth = {
      user: state === 'signed-in' ? { id: 'user' } : null,
      isLoading: state === 'loading',
    };
    const ui = await render(<FirstVisitDialog locale="en" eligible={state !== 'other-route'} />);
    expect(ui.queryByText('firstVisit.title')).toBeNull();
    expect(AsyncStorage.getItem).not.toHaveBeenCalled();
    expect(await AsyncStorage.getItem(key)).toBeNull();
  },
);

it('stays dismissed when navigating away and back', async () => {
  const ui = await render(<FirstVisitDialog locale="en" eligible />);
  await waitFor(() => expect(ui.getByText('firstVisit.title')).toBeTruthy());
  await fireEvent.press(ui.getByText('firstVisit.later'));
  await ui.rerender(<FirstVisitDialog locale="en" eligible={false} />);
  await ui.rerender(<FirstVisitDialog locale="en" eligible />);
  expect(ui.queryByText('firstVisit.title')).toBeNull();
});

it.each([
  ['firstVisit.organize', '/hy/owner/register'],
  ['firstVisit.participate', '/hy/sign-up'],
])('links %s to its localized registration and closes on navigation', async (label, href) => {
  Platform.OS = 'web';
  const ui = await render(<FirstVisitDialog locale="hy" eligible />);
  const link = await ui.findByRole('link', { name: label });
  expect(link.props.href).toBe(href);
  await fireEvent.press(link, { ctrlKey: true });
  expect(router.push).not.toHaveBeenCalled();
  expect(ui.getByText('firstVisit.title')).toBeTruthy();
  await fireEvent.press(link, { preventDefault: jest.fn() });
  expect(router.push).toHaveBeenCalledWith(href);
  expect(ui.queryByText('firstVisit.title')).toBeNull();
});

it('ignores a pending storage read if the visitor signs in', async () => {
  let resolveRead!: (value: string | null) => void;
  jest.mocked(AsyncStorage.getItem).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        resolveRead = resolve;
      }),
  );
  const ui = await render(<FirstVisitDialog locale="en" eligible />);
  mockAuth = { user: { id: 'user' }, isLoading: false };
  await ui.rerender(<FirstVisitDialog locale="en" eligible />);
  await act(async () => resolveRead(null));
  expect(ui.queryByText('firstVisit.title')).toBeNull();
  expect(AsyncStorage.setItem).not.toHaveBeenCalled();
});
