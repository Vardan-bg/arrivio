import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { Button } from '@/components/button';
import { useReceiptPrinter } from '@/hooks/use-receipt-printer';
import { DEFAULT_PRINTING, getQueuePrinting, type PrintableTicket } from '@/lib/ticket-printing';
import { printReceipt } from '@/lib/print-receipt';
import { getQueueById } from '@/lib/api/queues';

jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('@/lib/api/queues', () => ({ getQueueById: jest.fn() }));
jest.mock('@/lib/print-receipt', () => ({ printReceipt: jest.fn() }));
jest.mock('@/lib/ticket-printing', () => ({
  ...jest.requireActual('@/lib/ticket-printing'),
  getQueuePrinting: jest.fn(),
}));

const document: PrintableTicket = {
  queueName: 'Event',
  kind: 'badge',
  number: '',
  attendeeName: 'Alice',
  issuedAt: '2026-10-21T10:00:00Z',
  locale: 'en',
  heading: 'Attendee',
};
function Harness() {
  const { print, printError } = useReceiptPrinter('q');
  return (
    <>
      <Button title="Auto" onPress={() => print(document, true)} />
      <Button title="Manual" onPress={() => print(document)} />
      {printError && <Button title={printError} />}
    </>
  );
}
beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(getQueueById).mockResolvedValue({ monitor_auto_print: true } as never);
  jest.mocked(getQueuePrinting).mockResolvedValue(DEFAULT_PRINTING);
  jest.mocked(printReceipt).mockResolvedValue();
});

it('skips automatic printing by default but allows manual printing', async () => {
  jest.mocked(getQueueById).mockResolvedValueOnce({ monitor_auto_print: false } as never);
  const ui = await render(<Harness />);
  await fireEvent.press(ui.getByText('Auto'));
  await waitFor(() => expect(getQueueById).toHaveBeenCalled());
  expect(printReceipt).not.toHaveBeenCalled();
  await fireEvent.press(ui.getByText('Manual'));
  await waitFor(() => expect(printReceipt).toHaveBeenCalledTimes(1));
});

it('prints a blank name field when configured and keeps named printing available', async () => {
  jest
    .mocked(getQueuePrinting)
    .mockResolvedValue({ ...DEFAULT_PRINTING, autoPrint: true, badgeName: 'blank' });
  const ui = await render(<Harness />);
  await fireEvent.press(ui.getByText('Auto'));
  await waitFor(() =>
    expect(printReceipt).toHaveBeenCalledWith(
      expect.objectContaining({ attendeeName: '' }),
      expect.anything(),
    ),
  );
});

it('reports print failure and permits retry without repeating any admission', async () => {
  jest.mocked(printReceipt).mockRejectedValueOnce(new Error('Offline'));
  const ui = await render(<Harness />);
  await fireEvent.press(ui.getByText('Manual'));
  await ui.findByText('queue.printing.printError');
  await fireEvent.press(ui.getByText('Manual'));
  await waitFor(() => expect(printReceipt).toHaveBeenCalledTimes(2));
});

it('uses the latest queue policy instead of the legacy local toggle', async () => {
  jest.mocked(getQueuePrinting).mockResolvedValue({ ...DEFAULT_PRINTING, autoPrint: true });
  jest
    .mocked(getQueueById)
    .mockResolvedValueOnce({ monitor_auto_print: false } as never)
    .mockResolvedValueOnce({ monitor_auto_print: true } as never);
  const ui = await render(<Harness />);
  await fireEvent.press(ui.getByText('Auto'));
  expect(printReceipt).not.toHaveBeenCalled();
  jest.mocked(getQueuePrinting).mockResolvedValue({ ...DEFAULT_PRINTING, autoPrint: false });
  await fireEvent.press(ui.getByText('Auto'));
  await waitFor(() => expect(printReceipt).toHaveBeenCalledTimes(1));
});
