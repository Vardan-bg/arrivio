import { act, render, waitFor } from '@testing-library/react-native';
import { Platform } from 'react-native';
import { QueuePublicButton } from '@/components/queue-public-button';
import { attendancePublicHref } from '@/lib/attendance-public-route';

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('@/lib/attendance-public-route', () => ({ attendancePublicHref: jest.fn() }));
const originalOS = Platform.OS;
beforeEach(() => {
  Platform.OS = 'web';
});
afterEach(() => {
  Platform.OS = originalOS;
  jest.resetAllMocks();
});

it('exposes booking URLs immediately, with the requested locale', async () => {
  const ui = await render(<QueuePublicButton queue={{ id: 'q1', mode: 'booking' }} locale="es" />);
  expect(ui.getByRole('link').props.href).toBe('/es/queues/q1');
  expect(attendancePublicHref).not.toHaveBeenCalled();
});

it('resolves the event destination before enabling navigation', async () => {
  let finish!: (href: string) => void;
  jest.mocked(attendancePublicHref).mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const ui = await render(
    <QueuePublicButton queue={{ id: 'q1', mode: 'attendance' }} locale="hy" />,
  );
  expect(ui.getByText('common.open').parent?.props.href).toBeUndefined();
  await act(async () => finish('/hy/events/e1'));
  expect(ui.getByRole('link').props.href).toBe('/hy/events/e1');
  expect(ui.getByRole('link')).toBeEnabled();
});

it.each(['empty', 'error'])(
  'preserves the management fallback when event lookup is %s',
  async (result) => {
    if (result === 'empty') jest.mocked(attendancePublicHref).mockResolvedValue(null);
    else jest.mocked(attendancePublicHref).mockRejectedValue(new Error('offline'));
    const ui = await render(
      <QueuePublicButton queue={{ id: 'q1', mode: 'attendance' }} locale="es" />,
    );
    await waitFor(() => expect(ui.getByRole('link').props.href).toBe('/es/owner/queues/q1/manage'));
  },
);

it('ignores a late lookup after changing the queue or locale', async () => {
  let finishOld!: (href: string) => void;
  jest
    .mocked(attendancePublicHref)
    .mockReturnValueOnce(
      new Promise((resolve) => {
        finishOld = resolve;
      }),
    )
    .mockResolvedValueOnce('/hy/events/e2');
  const ui = await render(
    <QueuePublicButton queue={{ id: 'q1', mode: 'attendance' }} locale="es" />,
  );
  await ui.rerender(<QueuePublicButton queue={{ id: 'q2', mode: 'attendance' }} locale="hy" />);
  await waitFor(() => expect(ui.getByRole('link').props.href).toBe('/hy/events/e2'));
  await act(async () => finishOld('/es/events/e1'));
  expect(ui.getByRole('link').props.href).toBe('/hy/events/e2');
});
