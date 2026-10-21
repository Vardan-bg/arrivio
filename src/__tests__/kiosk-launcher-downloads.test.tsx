import { fireEvent, render } from '@testing-library/react-native';
import { Platform } from 'react-native';
import { KioskLauncherDownloads } from '@/components/kiosk-launcher-downloads';
import { kioskLauncher } from '@/lib/kiosk-launcher';

jest.mock('@/lib/i18n/href', () => ({ lhref: (value: string) => `/en${value}` }));
jest.mock('@/components/button', () => ({
  Button: ({ title, onPress }: { title: string; onPress: () => void }) => {
    const { Pressable, Text } = jest.requireActual('react-native');
    return (
      <Pressable accessibilityRole="button" onPress={onPress}>
        <Text>{title}</Text>
      </Pressable>
    );
  },
}));
jest.mock('@/components/themed-text', () => ({
  ThemedText: jest.requireActual('react-native').Text,
}));
jest.mock('@/lib/kiosk-launcher', () => ({ kioskLauncher: jest.fn() }));

const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
const previousDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
const previousCreate = Object.getOwnPropertyDescriptor(URL, 'createObjectURL');
const previousRevoke = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL');
const link = { href: '', download: '', click: jest.fn(), remove: jest.fn() };

beforeEach(() => {
  jest.clearAllMocks();
  jest.replaceProperty(Platform, 'OS', 'web');
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { location: { origin: 'https://entrance.example:8092' }, setTimeout: jest.fn() },
  });
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: { createElement: () => link, body: { appendChild: jest.fn() } },
  });
  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    value: jest.fn(() => 'blob:launcher'),
  });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: jest.fn() });
  jest.mocked(kioskLauncher).mockImplementation((platform, _url, _paper, kind) => ({
    filename:
      kind === 'setup'
        ? platform === 'windows'
          ? 'Entrance Monitor Setup.cmd'
          : 'Entrance Monitor Setup.sh'
        : platform === 'windows'
          ? 'Entrance Monitor.cmd'
          : 'Entrance Monitor.sh',
    content: 'launcher',
  }));
});
afterEach(() => {
  jest.restoreAllMocks();
  for (const [object, key, descriptor] of [
    [globalThis, 'window', previousWindow],
    [globalThis, 'document', previousDocument],
    [URL, 'createObjectURL', previousCreate],
    [URL, 'revokeObjectURL', previousRevoke],
  ] as const) {
    if (descriptor) Object.defineProperty(object, key, descriptor);
    else Reflect.deleteProperty(object, key);
  }
});

it('embeds the saved paper size when downloaded from the printer page', async () => {
  const paper = { widthMm: 50.8, heightMm: 88.9, marginMm: 3 };
  const ui = await render(<KioskLauncherDownloads queueId="queue-123" paper={paper} />);
  await fireEvent.press(ui.getAllByText('queue.printing.launcherWindows')[0]);
  expect(kioskLauncher).toHaveBeenCalledWith(
    'windows',
    'https://entrance.example:8092/en/monitor/queue-123',
    paper,
    'setup',
  );
  expect(ui.getByText(/queue.printing.launcherPaper/)).toBeTruthy();
});

it.each(['windows', 'linux'] as const)(
  'downloads setup and monitor files with the exact queue URL for %s',
  async (platform) => {
    const ui = await render(<KioskLauncherDownloads queueId="queue-123" />);
    const label =
      platform === 'windows' ? 'queue.printing.launcherWindows' : 'queue.printing.launcherLinux';
    const buttons = ui.getAllByText(label);

    await fireEvent.press(buttons[0]);
    expect(kioskLauncher).toHaveBeenLastCalledWith(
      platform,
      'https://entrance.example:8092/en/monitor/queue-123',
      undefined,
      'setup',
    );
    expect(link.download).toBe(
      platform === 'windows' ? 'Entrance Monitor Setup.cmd' : 'Entrance Monitor Setup.sh',
    );

    await fireEvent.press(buttons[1]);
    expect(kioskLauncher).toHaveBeenLastCalledWith(
      platform,
      'https://entrance.example:8092/en/monitor/queue-123',
      undefined,
      'monitor',
    );
    expect(link.download).toBe(
      platform === 'windows' ? 'Entrance Monitor.cmd' : 'Entrance Monitor.sh',
    );
    expect(link.click).toHaveBeenCalledTimes(2);
  },
);
