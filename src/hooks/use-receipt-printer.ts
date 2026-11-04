import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { printReceipt } from '@/lib/print-receipt';
import { getQueueById } from '@/lib/api/queues';
import { getQueuePrinting, type PrintableTicket } from '@/lib/ticket-printing';

export function useReceiptPrinter(queueId: string, canAutoPrint?: () => Promise<boolean>) {
  const { t } = useTranslation();
  const busy = useRef(false);
  const [printing, setPrinting] = useState(false);
  const [printError, setPrintError] = useState<string | null>(null);
  const [lastDocument, setLastDocument] = useState<PrintableTicket | null>(null);

  // Printing is a separate side effect. It must never undo or repeat admission.
  async function print(document: PrintableTicket, automatic = false) {
    if (busy.current) return 'busy' as const;
    busy.current = true;
    setPrinting(true);
    setPrintError(null);
    try {
      // The owner controls the queue policy. Old device-local autoPrint values
      // cannot enable it, and every automatic action checks the latest setting.
      if (
        automatic &&
        !(canAutoPrint ? await canAutoPrint() : (await getQueueById(queueId))?.monitor_auto_print)
      )
        return 'disabled' as const;
      const preferences = await getQueuePrinting(queueId);
      setLastDocument(document);
      await printReceipt(
        {
          ...document,
          attendeeName:
            document.kind === 'badge' && preferences.badgeName === 'blank'
              ? ''
              : document.attendeeName,
        },
        preferences,
      );
      return 'sent' as const;
    } catch {
      setLastDocument(document);
      setPrintError(t('queue.printing.printError'));
      return 'failed' as const;
    } finally {
      busy.current = false;
      setPrinting(false);
    }
  }

  return { print, printing, printError, lastDocument };
}
