import {
  effective,
  ms,
  operationsTimeCandidates,
  operationsRecordedEnd,
  queueClosingTime,
  queueOpeningTime,
  type OperationsTimeline,
} from './operations';

export type OperationsRange = { from: number; to: number };
export type OperationsTimeEntry = { text: string; occurrence: number };

/** Working-day bounds come from this day's versions, never current settings. */
export function operationsWorkingRange(model: OperationsTimeline, queueId?: string) {
  const dayStart = ms(model.dayStart),
    dayEnd = ms(model.dayEnd);
  const versions = model.config.filter(
    (c) =>
      c.kind === 'queue' &&
      (!queueId || c.entity_id === queueId) &&
      ms(c.effective_from) < dayEnd &&
      (!c.effective_to || ms(c.effective_to) > dayStart),
  );
  const spans = versions.flatMap((c) => {
    const anchor = Math.max(dayStart, Math.min(dayEnd - 1, ms(c.effective_from)));
    const data = { ...c.data, timezone: c.data.timezone ?? model.timezone };
    // Without daily hours, the configured operational boundary defines the span;
    // queueClosingTime's calendar-midnight fallback would truncate overnight days.
    if (!data.working_hours || !Object.keys(data.working_hours).length)
      return [{ from: dayStart, to: dayEnd }];
    const opening = queueOpeningTime(data, anchor),
      closing = queueClosingTime(data, anchor);
    return opening === null ? [] : [{ from: opening ?? dayStart, to: closing ?? dayEnd }];
  });
  const opening = Math.max(dayStart, Math.min(...spans.map((s) => s.from), dayEnd));
  const closing = Math.min(dayEnd, Math.max(...spans.map((s) => s.to), dayStart));
  const from = Math.max(opening, ms(model.coverageStart));
  const to = Math.max(from, Math.min(closing, operationsRecordedEnd(model)));
  return { from, to, opening, closing };
}

export function operationsClock(time: number, model: OperationsTimeline) {
  const text = new Intl.DateTimeFormat('en-GB', {
    timeZone: model.timezone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(time);
  return time === ms(model.dayEnd) && text === '00:00' ? '24:00' : text;
}
export function operationsEntryCandidates(text: string, model: OperationsTimeline) {
  if (text === '24:00' && operationsClock(ms(model.dayEnd), model) === '24:00')
    return [ms(model.dayEnd)];
  const candidates = operationsTimeCandidates(
    text,
    ms(model.dayStart),
    ms(model.dayEnd),
    model.timezone,
  );
  if (operationsClock(ms(model.dayEnd), model) === text && !candidates.includes(ms(model.dayEnd)))
    candidates.push(ms(model.dayEnd));
  return candidates;
}
export function operationsTimeEntry(time: number, model: OperationsTimeline): OperationsTimeEntry {
  const text = operationsClock(time, model);
  return { text, occurrence: Math.max(0, operationsEntryCandidates(text, model).indexOf(time)) };
}
export function operationsRangeTime(entry: OperationsTimeEntry, model: OperationsTimeline) {
  return operationsEntryCandidates(entry.text, model)[entry.occurrence] ?? NaN;
}

/** UTC elapsed-time geometry works on 23/25-hour days and overnight ranges. */
export function moveOperationsBoundary(
  range: OperationsRange,
  edge: 'from' | 'to',
  value: number,
  bounds: OperationsRange,
): OperationsRange {
  if (!Number.isFinite(value) || bounds.to <= bounds.from) return range;
  const gap = Math.min(60000, bounds.to - bounds.from),
    rounded = Math.round(value / 60000) * 60000;
  return edge === 'from'
    ? { ...range, from: Math.max(bounds.from, Math.min(range.to - gap, rounded)) }
    : { ...range, to: Math.min(bounds.to, Math.max(range.from + gap, rounded)) };
}

/** Selected entity names are resolved by effective time elsewhere. This predicate
 * only answers whether a recorded configuration exists at a scrubber position. */
export function operationsRangeAvailable(model: OperationsTimeline, at: number, queueId?: string) {
  return (
    at <= ms(model.now) &&
    model.config.some(
      (c) =>
        c.kind === 'queue' &&
        (!queueId || c.entity_id === queueId) &&
        effective(c.effective_from, c.effective_to, at),
    )
  );
}
