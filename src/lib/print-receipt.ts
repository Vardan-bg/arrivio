import { Platform } from 'react-native';
import {
  ticketReceiptHtml,
  receiptPaper,
  type PrintableTicket,
  type QueuePrintingPreferences,
} from './ticket-printing';

export const canSelectPrinter = Platform.OS === 'ios';

function loadPrintModule(): typeof import('expo-print') {
  // Keep native-module initialization inside the user's print action. Old
  // development binaries can still open the console until they are rebuilt.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('expo-print');
}

export async function selectReceiptPrinter() {
  const Print = loadPrintModule();
  return Print.selectPrinterAsync();
}

export async function printReceipt(ticket: PrintableTicket, preferences: QueuePrintingPreferences) {
  // Older development builds may not contain ExpoPrint. Load on demand so the
  // console still opens and a failed print can be retried without a new ticket.
  const Print = loadPrintModule();
  const paper = receiptPaper(ticket, preferences);
  await Print.printAsync({
    html: ticketReceiptHtml(ticket, preferences),
    // expo-print's HTML page dimensions use 72 points per inch.
    width: (paper.widthMm / 25.4) * 72,
    height: (paper.heightMm / 25.4) * 72,
    ...(Platform.OS === 'ios' && preferences.printer
      ? { printerUrl: preferences.printer.url }
      : {}),
  });
}
