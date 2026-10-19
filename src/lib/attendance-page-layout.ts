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
