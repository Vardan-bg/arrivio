import { Platform } from 'react-native';
import * as Print from 'expo-print';
import { printReceipt, selectReceiptPrinter } from '@/lib/print-receipt';
import { DEFAULT_PRINTING } from '@/lib/ticket-printing';

jest.mock('expo-print', () => ({
  printAsync: jest.fn().mockResolvedValue(undefined),
  selectPrinterAsync: jest.fn(),
}));

afterEach(() => {
  jest.restoreAllMocks();
  jest.clearAllMocks();
});
const ticket = {
  queueName: 'Clinic',
  number: 'A001',
  issuedAt: '2026-10-21T10:00:00Z',
  locale: 'en',
  heading: 'Your ticket',
};

it('uses a selected AirPrint printer on iOS', async () => {
  jest.replaceProperty(Platform, 'OS', 'ios');
  await printReceipt(ticket, { ...DEFAULT_PRINTING, printer: { name: 'Desk', url: 'ipp://desk' } });
  expect(Print.printAsync).toHaveBeenCalledWith(
    expect.objectContaining({ printerUrl: 'ipp://desk', html: expect.stringContaining('A001') }),
  );
  await selectReceiptPrinter();
  expect(Print.selectPrinterAsync).toHaveBeenCalledTimes(1);
});

it('uses the Android system dialog without forwarding an iOS printer URL', async () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  await printReceipt(ticket, {
    ...DEFAULT_PRINTING,
    printer: { name: 'Old iOS printer', url: 'ipp://desk' },
  });
  expect(Print.printAsync).toHaveBeenCalledWith({
    html: expect.stringContaining('size:80mm 100mm'),
    width: (80 / 25.4) * 72,
    height: (100 / 25.4) * 72,
  });
});

it('passes the configured paper dimensions to native printing', async () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  await printReceipt(ticket, {
    ...DEFAULT_PRINTING,
    paper: { widthMm: 58, heightMm: 120, marginMm: 2 },
  });
  expect(Print.printAsync).toHaveBeenCalledWith({
    html: expect.stringContaining('@page{size:58mm 120mm;margin:0}'),
    width: (58 / 25.4) * 72,
    height: (120 / 25.4) * 72,
  });
});
