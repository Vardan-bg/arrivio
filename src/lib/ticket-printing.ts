import AsyncStorage from '@react-native-async-storage/async-storage';

export type ReceiptPaper = { widthMm: number; heightMm: number; marginMm: number };

export const TICKET_PAPER: ReceiptPaper = { widthMm: 80, heightMm: 100, marginMm: 3 };
export const BADGE_PAPER: ReceiptPaper = { widthMm: 90, heightMm: 60, marginMm: 3 };

/** Reject corrupt settings before interpolating dimensions into print CSS. */
export function validReceiptPaper(value: unknown): value is ReceiptPaper {
  if (!value || typeof value !== 'object') return false;
  const { widthMm, heightMm, marginMm } = value as ReceiptPaper;
  return (
    [widthMm, heightMm, marginMm].every((n) => typeof n === 'number' && Number.isFinite(n)) &&
    widthMm >= 30 &&
    widthMm <= 300 &&
    heightMm >= 30 &&
    heightMm <= 1000 &&
    marginMm >= 0 &&
    marginMm <= 20 &&
    widthMm - marginMm * 2 >= 20 &&
    heightMm - marginMm * 2 >= 20
  );
}

export type QueuePrintingPreferences = {
  /** Legacy local value, ignored by printing; policy is queues.monitor_auto_print. */
  autoPrint: boolean;
  printer: { name: string; url: string } | null;
  badgeName: 'attendee' | 'blank';
  paper?: ReceiptPaper;
};

export const DEFAULT_PRINTING: QueuePrintingPreferences = {
  autoPrint: false,
  printer: null,
  badgeName: 'attendee',
};

// A printer belongs to this reception device, never to every visitor to a queue.
const storageKey = (queueId: string) => `queue-printing:v1:${queueId}`;

export async function getQueuePrinting(queueId: string): Promise<QueuePrintingPreferences> {
  const raw = await AsyncStorage.getItem(storageKey(queueId));
  if (!raw) return { ...DEFAULT_PRINTING };
  try {
    const value = JSON.parse(raw);
    return {
      autoPrint: value?.autoPrint === true,
      badgeName: value?.badgeName === 'blank' ? 'blank' : 'attendee',
      ...(validReceiptPaper(value?.paper) ? { paper: value.paper } : {}),
      printer:
        typeof value?.printer?.name === 'string' && typeof value?.printer?.url === 'string'
          ? { name: value.printer.name, url: value.printer.url }
          : null,
    };
  } catch {
    return { ...DEFAULT_PRINTING };
  }
}

export async function saveQueuePrinting(queueId: string, value: QueuePrintingPreferences) {
  await AsyncStorage.setItem(storageKey(queueId), JSON.stringify(value));
}

export type PrintableTicket = {
  queueName: string;
  number: string;
  service?: string;
  issuedAt: string;
  locale: string;
  heading: string;
  kind?: 'ticket' | 'badge';
  attendeeName?: string;
};

function escapeHtml(value: string) {
  return value.replace(
    /[&<>"']/g,
    (character) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!,
  );
}

/** Self-contained receipt: no remote assets, account details or recovery credentials. */
export function receiptPaper(
  ticket: Pick<PrintableTicket, 'kind'>,
  preferences?: Pick<QueuePrintingPreferences, 'paper'>,
): ReceiptPaper {
  return validReceiptPaper(preferences?.paper)
    ? preferences.paper
    : ticket.kind === 'badge'
      ? BADGE_PAPER
      : TICKET_PAPER;
}

export function ticketReceiptHtml(
  ticket: PrintableTicket,
  preferences?: Pick<QueuePrintingPreferences, 'paper'>,
): string {
  const paper = receiptPaper(ticket, preferences);
  // Chrome only draws its URL/page-number headers when the page margin leaves
  // room. Use a zero page margin and apply the saved inset as body padding so
  // receipts never get browser headers, on any paper size.
  const pageCss = `@page{size:${paper.widthMm}mm ${paper.heightMm}mm;margin:0}`;
  const contentWidth = paper.widthMm - paper.marginMm * 2;
  const date = new Date(ticket.issuedAt).toLocaleString(ticket.locale);
  if (ticket.kind === 'badge') {
    return `<!DOCTYPE html><html lang="${escapeHtml(ticket.locale)}"><head><meta charset="utf-8">
<title>${escapeHtml(ticket.heading)}</title><style>${pageCss}*{box-sizing:border-box}body{margin:0;padding:${paper.marginMm}mm;font:16px sans-serif;color:#000;background:#fff}.badge{width:${Math.min(90, contentWidth)}mm;min-height:${Math.min(60, paper.heightMm - paper.marginMm * 2)}mm;border:1px solid #333;border-radius:3mm;padding:4mm;overflow-wrap:anywhere}h1{font-size:18px;margin:0 0 4mm}.name{font-size:24px;font-weight:bold;min-height:18mm;display:flex;align-items:center}.blank{border-bottom:1px solid #333}small{font-size:12px}</style>
</head><body><main class="badge" dir="auto"><h1>${escapeHtml(ticket.queueName)}</h1>
<div class="name${ticket.attendeeName?.trim() ? '' : ' blank'}">${escapeHtml(ticket.attendeeName?.trim() || '')}</div>
<small>${escapeHtml(ticket.heading)}</small></main></body></html>`;
  }
  return `<!DOCTYPE html><html lang="${escapeHtml(ticket.locale)}"><head>
<meta charset="utf-8"><title>${escapeHtml(ticket.heading)}</title>
<style>${pageCss}*{box-sizing:border-box}body{margin:0;padding:${paper.marginMm}mm;color:#000;background:#fff;font:16px sans-serif;text-align:center}main{max-width:${contentWidth}mm;margin:auto;overflow-wrap:anywhere}h1{font-size:20px}strong{display:block;font-size:48px;margin:16px 0}p{margin:10px 0}small{font-size:12px}</style>
</head><body><main dir="auto"><h1>${escapeHtml(ticket.queueName)}</h1>
<p>${escapeHtml(ticket.heading)}</p><strong>${escapeHtml(ticket.number)}</strong>
${ticket.service ? `<p>${escapeHtml(ticket.service)}</p>` : ''}
<small>${escapeHtml(date)}</small></main></body></html>`;
}
