import { usePathname } from 'expo-router';
import { act, render } from '@testing-library/react-native';
import { SupportProvider } from '@/contexts/support';
import { useAuth } from '@/contexts/auth';
import { createSupportSession } from '@/lib/support-session';
import { useTranslation } from 'react-i18next';

jest.mock('expo-router', () => ({ usePathname: jest.fn(() => '/en') }));

jest.mock('@/contexts/auth', () => ({ useAuth: jest.fn() }));
jest.mock('react-i18next', () => ({ useTranslation: jest.fn() }));
jest.mock('@/lib/support-chat', () => ({ supportChat: {} }));
jest.mock('@/lib/storage', () => ({ storage: {} }));
jest.mock('@/lib/support-session', () => ({
  createSupportSession: jest.fn(() => ({ show: jest.fn(), open: jest.fn(), hide: jest.fn() })),
}));

const show = jest.mocked(jest.mocked(createSupportSession).mock.results[0].value.show);
function account(id = 'account-a', isLoading = false) {
  jest.mocked(useAuth).mockReturnValue({ user: { id }, isLoading } as ReturnType<typeof useAuth>);
}
function locale(code = 'en') {
  jest.mocked(useTranslation).mockReturnValue({
    i18n: { resolvedLanguage: code, language: code },
  } as unknown as ReturnType<typeof useTranslation>);
}
function timed(run: () => Promise<void>) {
  return async () => {
    jest.useFakeTimers();
    try {
      await run();
    } finally {
      // The shared afterEach drains pending work with a real setTimeout.
      jest.useRealTimers();
    }
  };
}
async function advance(ms: number) {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
}
beforeEach(() => {
  show.mockReset().mockResolvedValue(undefined);
  account();
  locale();
  jest.mocked(usePathname).mockReturnValue('/en');
});

it(
  'shows healthy support once after authentication resolves',
  timed(async () => {
    account('account-a', true);
    const ui = await render(<SupportProvider />);
    expect(show).not.toHaveBeenCalled();
    account();
    await ui.rerender(<SupportProvider />);
    expect(show).toHaveBeenCalledWith('account-a', 'en');
    await advance(10_000);
    expect(show).toHaveBeenCalledTimes(1);
  }),
);

it(
  'recovers from one transient identity failure without starting another account history',
  timed(async () => {
    show.mockRejectedValueOnce(Error('offline'));
    await render(<SupportProvider />);
    expect(show).toHaveBeenCalledTimes(1);
    await advance(1000);
    expect(show.mock.calls).toEqual([
      ['account-a', 'en'],
      ['account-a', 'en'],
    ]);
    await advance(10_000);
    expect(show).toHaveBeenCalledTimes(2);
  }),
);

it(
  'stops after three failed attempts',
  timed(async () => {
    show.mockRejectedValue(Error('offline'));
    await render(<SupportProvider />);
    await advance(1000);
    expect(show).toHaveBeenCalledTimes(2);
    await advance(2000);
    expect(show).toHaveBeenCalledTimes(3);
    await advance(60_000);
    expect(show).toHaveBeenCalledTimes(3);
  }),
);

it(
  'cancels the previous account retry when another account signs in',
  timed(async () => {
    show.mockRejectedValueOnce(Error('offline'));
    const ui = await render(<SupportProvider />);
    account('account-b');
    await ui.rerender(<SupportProvider />);
    await advance(10_000);
    expect(show.mock.calls).toEqual([
      ['account-a', 'en'],
      ['account-b', 'en'],
    ]);
  }),
);

it(
  'cancels the previous locale retry when the selected language changes',
  timed(async () => {
    show.mockRejectedValueOnce(Error('offline'));
    const ui = await render(<SupportProvider />);
    locale('fr');
    await ui.rerender(<SupportProvider />);
    await advance(10_000);
    expect(show.mock.calls).toEqual([
      ['account-a', 'en'],
      ['account-a', 'fr'],
    ]);
  }),
);

it(
  'does not schedule a retry for a request that rejects after unmount',
  timed(async () => {
    let reject!: (error: Error) => void;
    show.mockReturnValueOnce(
      new Promise<void>((_resolve, fail) => {
        reject = fail;
      }),
    );
    const ui = await render(<SupportProvider />);
    await ui.unmount();
    await act(async () => {
      reject(Error('offline'));
    });
    await advance(10_000);
    expect(show).toHaveBeenCalledTimes(1);
  }),
);

it('hides support on operator routes and restores it after leaving', async () => {
  jest.mocked(usePathname).mockReturnValue('/en/operator/queues/id');
  const ui = await render(<SupportProvider />);
  const hide = jest.mocked(createSupportSession).mock.results[0].value.hide;
  expect(hide).toHaveBeenCalled();
  expect(show).not.toHaveBeenCalled();
  jest.mocked(usePathname).mockReturnValue('/en/owner');
  await ui.rerender(<SupportProvider />);
  expect(show).toHaveBeenCalledWith('account-a', 'en');
});
