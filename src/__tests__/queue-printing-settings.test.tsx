import { fireEvent, render, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { QueuePrintingSettings } from '@/components/queue-printing-settings';
import { getQueuePrinting } from '@/lib/ticket-printing';
import { printReceipt, selectReceiptPrinter } from '@/lib/print-receipt';

jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('@/lib/print-receipt', () => ({
  canSelectPrinter: true,
  printReceipt: jest.fn(),
  selectReceiptPrinter: jest.fn(),
}));

beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
  jest.mocked(selectReceiptPrinter).mockResolvedValue({ name: 'Reception', url: 'ipp://desk' });
});

it('configures and tests only device preferences, without an automatic-print policy control', async () => {
  const ui = await render(<QueuePrintingSettings queueId="q1" queueName="Conference" badges />);
  await ui.findByText('queue.printing.selectPrinter');
  expect(ui.queryByRole('checkbox')).toBeNull();
  await fireEvent.press(ui.getByText('queue.printing.selectPrinter'));
  await ui.findByText('Reception');
  await fireEvent.press(ui.getByText('queue.printing.nameOption.blank'));
  await waitFor(async () => expect((await getQueuePrinting('q1')).badgeName).toBe('blank'));
  await fireEvent.press(ui.getByText('queue.printing.test'));
  await waitFor(() =>
    expect(printReceipt).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'badge', attendeeName: '' }),
      expect.objectContaining({ printer: { name: 'Reception', url: 'ipp://desk' } }),
    ),
  );
});

it('does not show a preference as enabled when storage rejects the change', async () => {
  const ui = await render(<QueuePrintingSettings queueId="q1" queueName="Queue" />);
  await ui.findByText('queue.printing.selectPrinter');
  jest.mocked(AsyncStorage.setItem).mockRejectedValueOnce(new Error('Quota'));
  await fireEvent.press(ui.getByText('queue.printing.selectPrinter'));
  await ui.findByText('queue.printing.setupError');
  expect(ui.queryByText('Reception')).toBeNull();
});

it('saves a ticket preset and passes it to the test print', async () => {
  const ui = await render(<QueuePrintingSettings queueId="q1" queueName="Queue" />);
  await ui.findByText('queue.printing.paperPreset.ticket58');
  await fireEvent.press(ui.getByText('queue.printing.paperPreset.ticket58'));
  await waitFor(async () =>
    expect((await getQueuePrinting('q1')).paper).toEqual({
      widthMm: 58,
      heightMm: 100,
      marginMm: 3,
    }),
  );
  await fireEvent.press(ui.getByText('queue.printing.test'));
  expect(printReceipt).toHaveBeenCalledWith(
    expect.anything(),
    expect.objectContaining({ paper: { widthMm: 58, heightMm: 100, marginMm: 3 } }),
  );
});

it('saves the business-card preset for badges', async () => {
  const ui = await render(<QueuePrintingSettings queueId="q1" queueName="Queue" badges />);
  await ui.findByText('queue.printing.paperPreset.businessCard');
  await fireEvent.press(ui.getByText('queue.printing.paperPreset.businessCard'));
  await waitFor(async () =>
    expect((await getQueuePrinting('q1')).paper).toEqual({
      widthMm: 50.8,
      heightMm: 88.9,
      marginMm: 3,
    }),
  );
});

it('validates custom dimensions and requires saving them before printing', async () => {
  const ui = await render(<QueuePrintingSettings queueId="q1" queueName="Queue" />);
  await ui.findByLabelText('queue.printing.paperField.widthMm');
  await fireEvent.changeText(ui.getByLabelText('queue.printing.paperField.widthMm'), '0');
  expect(ui.getByText('queue.printing.invalidPaper')).toBeTruthy();
  expect(ui.getByText('queue.printing.savePaper')).toBeDisabled();
  expect(ui.getByText('queue.printing.test')).toBeDisabled();
  await fireEvent.changeText(ui.getByLabelText('queue.printing.paperField.widthMm'), '58');
  await fireEvent.changeText(ui.getByLabelText('queue.printing.paperField.heightMm'), '120');
  await fireEvent.press(ui.getByText('queue.printing.savePaper'));
  await waitFor(async () =>
    expect((await getQueuePrinting('q1')).paper).toEqual({
      widthMm: 58,
      heightMm: 120,
      marginMm: 3,
    }),
  );
  expect(ui.getByText('queue.printing.test')).not.toBeDisabled();
});
