import {
  ticketReceiptHtml,
  type PrintableTicket,
  type QueuePrintingPreferences,
} from './ticket-printing';

// Browsers expose printer selection only in their print dialog.
export const canSelectPrinter = false;
export async function selectReceiptPrinter(): Promise<{ name: string; url: string }> {
  throw new Error('Use the browser print dialog');
}

export async function printReceipt(ticket: PrintableTicket, preferences: QueuePrintingPreferences) {
  const frame = document.createElement('iframe');
  frame.title = ticket.heading;
  frame.setAttribute('sandbox', 'allow-same-origin allow-modals allow-scripts');
  frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:300px;height:500px;border:0';
  const cleanup = () => frame.remove();
  await new Promise<void>((resolve, reject) => {
    frame.onload = () => {
      const target = frame.contentWindow;
      if (!target) {
        cleanup();
        reject(new Error('Print unavailable'));
        return;
      }
      target.addEventListener('afterprint', cleanup, { once: true });
      // Some mobile browsers omit afterprint. Keep the document alive while the dialog opens.
      const timeout = window.setTimeout(cleanup, 300000);
      target.addEventListener('afterprint', () => window.clearTimeout(timeout), { once: true });
      try {
        target.focus();
        target.print();
        resolve();
      } catch (error) {
        window.clearTimeout(timeout);
        cleanup();
        reject(error);
      }
    };
    frame.srcdoc = ticketReceiptHtml(ticket, preferences);
    document.body.appendChild(frame);
  });
}
