import { createPageBlock, defaultAttendancePage } from '@/lib/attendance-page';
import {
  attendancePageMaxWidth,
  attendancePageRows,
  setPageBlockLine,
} from '@/lib/attendance-page-layout';

const shared = (id: string) => ({
  ...createPageBlock('about', id),
  width: 'shared' as const,
});
const ids = (rows: ReturnType<typeof attendancePageRows>) =>
  rows.map((row) => row.map(({ block }) => block.id));

it('places five blocks in one logical row and wraps them in reading order as space shrinks', () => {
  const blocks = Array.from({ length: 5 }, (_, index) => shared(String(index)));
  expect(ids(attendancePageRows(blocks, 1440, 20))).toEqual([['0', '1', '2', '3', '4']]);
  expect(ids(attendancePageRows(blocks, 960, 20))).toEqual([
    ['0', '1', '2'],
    ['3', '4'],
  ]);
  expect(ids(attendancePageRows(blocks, 680, 20))).toEqual([['0', '1'], ['2', '3'], ['4']]);
  expect(ids(attendancePageRows(blocks, 390, 20))).toEqual([['0'], ['1'], ['2'], ['3'], ['4']]);
  expect(attendancePageRows(blocks, 0, 20).every((row) => row[0].width === '100%')).toBe(true);
  expect(attendancePageRows(blocks, 1440, 20, true)).toHaveLength(5);
});

it('keeps full lines and intentional new lines even when there is room alongside them', () => {
  const full = createPageBlock('about', 'full');
  const blocks = [
    shared('a'),
    shared('b'),
    full,
    shared('c'),
    { ...shared('d'), newLine: true },
    shared('e'),
  ];
  expect(ids(attendancePageRows(blocks, 1440, 20))).toEqual([
    ['a', 'b'],
    ['full'],
    ['c'],
    ['d', 'e'],
  ]);
});

it('redistributes free space by weight while keeping registration readable and every row inside its container', () => {
  const blocks = [
    shared('a'),
    { ...shared('b'), weight: 3 },
    { ...createPageBlock('rsvp', 'register'), width: 'shared' as const, size: 'large' as const },
  ];
  for (const width of [600, 680, 768, 960, 1200, 1440]) {
    const rows = attendancePageRows(blocks, width, 28);
    for (const row of rows) {
      if (row.length === 1) expect(row[0].width).toBe('100%');
      else {
        expect(
          row.reduce((sum, item) => sum + Number(item.width), 28 * (row.length - 1)),
        ).toBeCloseTo(width);
        const rsvp = row.find(({ block }) => block.type === 'rsvp');
        if (rsvp) expect(Number(rsvp.width)).toBeGreaterThanOrEqual(320);
      }
    }
  }
  const [row] = attendancePageRows(blocks, 1440, 28);
  expect(Number(row[1].width)).toBeGreaterThan(Number(row[0].width));
});

it('joins an existing full block to its previous visible block and can return it to full width', () => {
  let document = defaultAttendancePage();
  document.blocks[3].hidden = true;
  const original = structuredClone(document);
  document = setPageBlockLine(document, document.blocks[4].id, 'share');
  expect(document.blocks[2]).toMatchObject({ width: 'shared', newLine: true });
  expect(document.blocks[4]).toMatchObject({ width: 'shared', newLine: false });
  expect(original.blocks[2].width).toBe('full');
  document = setPageBlockLine(document, document.blocks[4].id, 'start');
  expect(document.blocks[4].newLine).toBe(true);
  document = setPageBlockLine(document, document.blocks[4].id, 'full');
  expect(document.blocks[4].width).toBe('full');
});

it('preserves old half-width designs and supplies a safe centered width for older or malformed documents', () => {
  const document = defaultAttendancePage();
  document.blocks[1].width = 'half';
  expect(attendancePageRows(document.blocks, 760, 20)[1][0].width).toBe(370);
  expect(attendancePageMaxWidth(document)).toBe(960);
  document.theme.maxWidth = 1200;
  expect(attendancePageMaxWidth(document)).toBe(1200);
  expect(attendancePageMaxWidth({} as typeof document)).toBe(960);
});
