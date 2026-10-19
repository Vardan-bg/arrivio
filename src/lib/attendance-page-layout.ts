import type { AttendancePageDocument, PageBlock } from '@/lib/attendance-page';

export const DEFAULT_PAGE_MAX_WIDTH = 960;
export const PAGE_MAX_WIDTHS = [720, 960, 1200, 1440] as const;

export function attendancePageMaxWidth(document: AttendancePageDocument): number {
  const width = document?.theme?.maxWidth;
  return typeof width === 'number' && Number.isInteger(width) && width >= 640 && width <= 1440
    ? width
    : DEFAULT_PAGE_MAX_WIDTH;
}

export type PositionedPageBlock = { block: PageBlock; width: number | '100%' };

/** Intentional rows, before the renderer wraps them to fit the available space. */
export function pageBlockGroups(blocks: PageBlock[]): PageBlock[][] {
  const groups: PageBlock[][] = [];
  for (const block of blocks) {
    const last = groups[groups.length - 1];
    const previous = last?.[last.length - 1];
    if (
      (block.width === 'shared' && !block.newLine && previous?.width === 'shared') ||
      (block.width === 'half' && previous?.width === 'half' && last.length < 2)
    )
      last.push(block);
    else groups.push([block]);
  }
  return groups;
}

function withPageBlockGroups(
  document: AttendancePageDocument,
  groups: PageBlock[][],
): AttendancePageDocument {
  const visible = groups.flatMap((row) =>
    row.map((block, index) => ({
      ...block,
      width: row.length === 1 ? ('full' as const) : ('shared' as const),
      newLine: row.length > 1 && index === 0,
    })),
  );
  let index = 0;
  return {
    ...document,
    // Hidden fields keep their saved slots and bindings; moving a visible field never
    // accidentally reveals one. A row operation is one immutable, undoable change.
    blocks: document.blocks.map((block) => (block.hidden ? block : visible[index++])),
  };
}

export type PageBlockPlacement = 'before' | 'after' | 'row-before' | 'row-after';

/** Drop beside a field to join its row, or between rows to make a standalone row. */
export function placePageBlock(
  document: AttendancePageDocument,
  id: string,
  targetId: string,
  placement: PageBlockPlacement,
): AttendancePageDocument {
  const groups = pageBlockGroups(document.blocks.filter((block) => !block.hidden));
  const block = groups.flat().find((item) => item.id === id);
  if (!block || !groups.flat().some((item) => item.id === targetId)) return document;
  const sourceRow = groups.findIndex((row) => row.some((item) => item.id === id));
  if (id === targetId) {
    if (placement === 'before' || placement === 'after' || groups[sourceRow].length === 1)
      return document;
    const remaining = groups[sourceRow].filter((item) => item.id !== id);
    groups.splice(
      sourceRow,
      1,
      ...(placement === 'row-before' ? [[block], remaining] : [remaining, [block]]),
    );
  } else {
    const remaining = groups[sourceRow].filter((item) => item.id !== id);
    groups.splice(sourceRow, 1, ...(remaining.length ? [remaining] : []));
    const targetRow = groups.findIndex((row) => row.some((item) => item.id === targetId));
    if (placement === 'row-before' || placement === 'row-after')
      groups.splice(targetRow + (placement === 'row-after' ? 1 : 0), 0, [block]);
    else {
      const targetIndex = groups[targetRow].findIndex((item) => item.id === targetId);
      groups[targetRow].splice(targetIndex + (placement === 'after' ? 1 : 0), 0, block);
    }
  }
  const next = withPageBlockGroups(document, groups);
  return JSON.stringify(next) === JSON.stringify(document) ? document : next;
}

export function movePageBlockRow(
  document: AttendancePageDocument,
  id: string,
  offset: -1 | 1,
): AttendancePageDocument {
  const groups = pageBlockGroups(document.blocks.filter((block) => !block.hidden));
  const index = groups.findIndex((row) => row.some((block) => block.id === id));
  const to = index + offset;
  if (index < 0 || to < 0 || to >= groups.length) return document;
  const [row] = groups.splice(index, 1);
  groups.splice(to, 0, row);
  return withPageBlockGroups(document, groups);
}

const minimumWidth = (block: PageBlock) =>
  block.type === 'rsvp'
    ? 320
    : block.type === 'cover'
      ? 280
      : block.type === 'event-details'
        ? 260
        : 240;

export function setPageBlockLine(
  document: AttendancePageDocument,
  id: string,
  mode: 'full' | 'start' | 'share',
): AttendancePageDocument {
  const index = document.blocks.findIndex((block) => block.id === id);
  if (index < 0) return document;
  const previous = document.blocks.slice(0, index).findLast((block) => !block.hidden);
  return {
    ...document,
    blocks: document.blocks.map((block) => {
      if (block.id === id)
        return { ...block, width: mode === 'full' ? 'full' : 'shared', newLine: mode === 'start' };
      if (mode === 'share' && block.id === previous?.id && block.width !== 'shared')
        return { ...block, width: 'shared', newLine: true };
      return block;
    }),
  };
}

/** Logical rows may contain any number of blocks. Wrap without changing reading order. */
export function attendancePageRows(
  blocks: PageBlock[],
  width: number,
  gap: number,
  forceSingleColumn = false,
): PositionedPageBlock[][] {
  if (forceSingleColumn || width < 600) return blocks.map((block) => [{ block, width: '100%' }]);
  const groups = pageBlockGroups(blocks);
  const rows: PositionedPageBlock[][] = [];
  for (const group of groups) {
    // Preserve published v1 half-width layouts, including an unpaired half block.
    if (group[0].width === 'half') {
      if (width >= 680) rows.push(group.map((block) => ({ block, width: (width - gap) / 2 })));
      else rows.push(...group.map((block) => [{ block, width: '100%' as const }]));
      continue;
    }
    let line: PageBlock[] = [];
    let minimum = 0;
    function flush() {
      if (!line.length) return;
      const free = Math.max(0, width - minimum);
      const totalWeight = line.reduce((sum, block) => sum + (block.weight ?? 1), 0);
      rows.push(
        line.map((block) => ({
          block,
          width:
            line.length === 1
              ? '100%'
              : minimumWidth(block) + (free * (block.weight ?? 1)) / totalWeight,
        })),
      );
      line = [];
      minimum = 0;
    }
    for (const block of group) {
      const required = minimumWidth(block) + (line.length ? gap : 0);
      if (line.length && minimum + required > width) flush();
      minimum += minimumWidth(block) + (line.length ? gap : 0);
      line.push(block);
    }
    flush();
  }
  return rows;
}
