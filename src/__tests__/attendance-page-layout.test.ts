import {
  createPageBlock,
  defaultAttendancePage,
  validateAttendancePage,
} from '@/lib/attendance-page';
import {
  attendancePageMaxWidth,
  attendancePageRows,
  movePageBlockRow,
  pageBlockGroups,
  placePageBlock,
  setPageBlockLine,
} from '@/lib/attendance-page-layout';

const shared = (id: string) => ({
  ...createPageBlock('about', id),
  width: 'shared' as const,
});

const groups = (document: ReturnType<typeof defaultAttendancePage>) =>
  pageBlockGroups(document.blocks.filter((block) => !block.hidden)).map((row) =>
    row.map((block) => block.type),
  );

it('joins on either side of a target, splits a middle block out and keeps its neighbours together', () => {
  let document = defaultAttendancePage();
  const [cover, title, details, location] = document.blocks;
  document = placePageBlock(document, title.id, cover.id, 'after');
  document = placePageBlock(document, details.id, title.id, 'after');
  document = placePageBlock(document, location.id, details.id, 'before');
  expect(groups(document)[0]).toEqual(['cover', 'title', 'location', 'event-details']);
  document = placePageBlock(document, title.id, title.id, 'row-after');
  expect(groups(document).slice(0, 2)).toEqual([['cover', 'location', 'event-details'], ['title']]);
  expect(document.blocks.find((block) => block.id === title.id)?.width).toBe('full');
  expect(validateAttendancePage(document).ok).toBe(true);
});

it('preserves the source row when its first or last block moves to another row', () => {
  let document = defaultAttendancePage();
  const [cover, title, details, location] = document.blocks;
  document = placePageBlock(document, title.id, cover.id, 'after');
  document = placePageBlock(document, details.id, title.id, 'after');
  document = placePageBlock(document, cover.id, location.id, 'after');
  expect(groups(document).slice(0, 2)).toEqual([
    ['title', 'event-details'],
    ['location', 'cover'],
  ]);
  document = placePageBlock(document, details.id, cover.id, 'after');
  expect(groups(document).slice(0, 2)).toEqual([['title'], ['location', 'cover', 'event-details']]);
  expect(document.blocks[0].width).toBe('full');
});

it('moves whole rows without changing their internal order or relative widths', () => {
  let document = defaultAttendancePage();
  const [cover, title, details] = document.blocks;
  document.blocks[1].weight = 3;
  document = placePageBlock(document, title.id, details.id, 'before');
  document = movePageBlockRow(document, title.id, -1);
  expect(groups(document).slice(0, 2)).toEqual([['title', 'event-details'], ['cover']]);
  expect(document.blocks[0].weight).toBe(3);
  document = movePageBlockRow(document, details.id, 1);
  expect(groups(document).slice(0, 2)).toEqual([['cover'], ['title', 'event-details']]);
  expect(movePageBlockRow(document, cover.id, -1)).toBe(document);
});

it('keeps hidden fields, identity, bindings and content settings intact for every drop direction', () => {
  const original = defaultAttendancePage();
  original.blocks[3].hidden = true;
  const snapshot = structuredClone(original);
  for (const source of original.blocks.filter((block) => !block.hidden)) {
    for (const target of original.blocks.filter((block) => !block.hidden)) {
      for (const edge of ['before', 'after', 'row-before', 'row-after'] as const) {
        const next = placePageBlock(original, source.id, target.id, edge);
        expect(validateAttendancePage(next).ok).toBe(true);
        expect(next.blocks).toHaveLength(original.blocks.length);
        expect(new Set(next.blocks.map((block) => block.id)).size).toBe(original.blocks.length);
        for (const block of original.blocks) {
          expect(next.blocks.find((item) => item.id === block.id)).toMatchObject({
            type: block.type,
            bindings: block.bindings,
            size: block.size,
          });
        }
        expect(next.blocks[3]).toEqual(original.blocks[3]);
      }
    }
  }
  expect(original).toEqual(snapshot);
  expect(placePageBlock(original, 'missing', original.blocks[0].id, 'after')).toBe(original);
  expect(placePageBlock(original, original.blocks[0].id, original.blocks[3].id, 'after')).toBe(
    original,
  );
  expect(placePageBlock(original, original.blocks[0].id, original.blocks[0].id, 'before')).toBe(
    original,
  );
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
