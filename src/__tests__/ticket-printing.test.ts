import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  DEFAULT_PRINTING,
  getQueuePrinting,
  saveQueuePrinting,
  ticketReceiptHtml,
  receiptPaper,
} from '@/lib/ticket-printing';

beforeEach(async () => {
  await AsyncStorage.clear();
  jest.clearAllMocks();
});

it('starts with automatic printing off and keeps each queue independent', async () => {
  expect(await getQueuePrinting('q1')).toEqual(DEFAULT_PRINTING);
  const settings = {
    autoPrint: true,
    printer: { name: 'Reception', url: 'ipp://desk' },
    badgeName: 'blank' as const,
  };
  await saveQueuePrinting('q1', settings);
  expect(await getQueuePrinting('q1')).toEqual(settings);
  expect(await getQueuePrinting('q2')).toEqual(DEFAULT_PRINTING);
});

it('recovers from invalid data without accidentally enabling automatic printing', async () => {
  await AsyncStorage.setItem('queue-printing:v1:q', 'broken');
  expect(await getQueuePrinting('q')).toEqual(DEFAULT_PRINTING);
  await AsyncStorage.setItem(
    'queue-printing:v1:q',
    JSON.stringify({ autoPrint: 'true', printer: { url: 12 }, badgeName: 'unknown' }),
  );
  expect(await getQueuePrinting('q')).toEqual(DEFAULT_PRINTING);
});

it('escapes every printed field and uses a self-contained receipt', () => {
  const html = ticketReceiptHtml({
    queueName: '<script>alert(1)</script>',
    number: 'A&3',
    service: '<img src=x>',
    issuedAt: '2026-10-21T10:00:00Z',
    locale: 'en',
    heading: 'Your ticket',
  });
  expect(html).toContain('&lt;script&gt;');
  expect(html).toContain('A&amp;3');
  expect(html).toContain('&lt;img src=x&gt;');
  expect(html).not.toContain('<script>');
  expect(html).not.toContain('<img');
});

it('prints a named badge or a writing line, with no ticket number on badges', () => {
  const badge = {
    queueName: 'Conference',
    number: 'SHOULD-NOT-PRINT',
    kind: 'badge' as const,
    issuedAt: '2026-10-21T10:00:00Z',
    locale: 'en',
    heading: 'Attendee',
  };
  const named = ticketReceiptHtml({ ...badge, attendeeName: 'Alice <Admin>' });
  expect(named).toContain('Alice &lt;Admin&gt;');
  expect(named).not.toContain('SHOULD-NOT-PRINT');
  expect(ticketReceiptHtml(badge)).toContain('class="name blank"');
});

const ticket = {
  queueName: 'Clinic',
  number: 'A1',
  issuedAt: '2026-10-21T10:00:00Z',
  locale: 'en',
  heading: 'Ticket',
};
it('requests ticket-sized paper by default and adapts the layout to saved dimensions', () => {
  expect(ticketReceiptHtml(ticket)).toContain('@page{size:80mm 100mm;margin:0}');
  expect(ticketReceiptHtml(ticket)).toContain('body{margin:0;padding:3mm;');
  expect(ticketReceiptHtml({ ...ticket, kind: 'badge' })).toContain(
    '@page{size:90mm 60mm;margin:0}',
  );
  const html = ticketReceiptHtml(ticket, { paper: { widthMm: 58, heightMm: 120, marginMm: 2 } });
  expect(html).toContain('@page{size:58mm 120mm;margin:0}');
  expect(html).toContain('body{margin:0;padding:2mm;');
  expect(html).toContain('max-width:54mm');
});

it('persists paper size independently on each queue device configuration', async () => {
  const paper = { widthMm: 58, heightMm: 100, marginMm: 2 };
  await saveQueuePrinting('q1', { ...DEFAULT_PRINTING, paper });
  expect((await getQueuePrinting('q1')).paper).toEqual(paper);
  expect((await getQueuePrinting('q2')).paper).toBeUndefined();
});

it.each([
  { widthMm: '58; color:red', heightMm: 100, marginMm: 2 },
  { widthMm: 58, heightMm: 100, marginMm: -1 },
  { widthMm: 30, heightMm: 30, marginMm: 20 },
  { widthMm: 0, heightMm: 100, marginMm: 2 },
])('ignores unsafe or unusable saved paper settings: %j', async (paper) => {
  await AsyncStorage.setItem('queue-printing:v1:q', JSON.stringify({ ...DEFAULT_PRINTING, paper }));
  expect((await getQueuePrinting('q')).paper).toBeUndefined();
  expect(receiptPaper({ kind: 'ticket' }, { paper: paper as never })).toEqual({
    widthMm: 80,
    heightMm: 100,
    marginMm: 3,
  });
});
