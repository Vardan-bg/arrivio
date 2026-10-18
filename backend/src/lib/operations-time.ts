export type DaySpan = { start?: string; end?: string; enabled?: boolean; closed?: boolean };
export type WorkingHours = Partial<
  Record<'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun', DaySpan>
> & { overrides?: Record<string, DaySpan> };
type Clock = { timezone?: string; working_hours?: WorkingHours };
const formats = new Map<string, Intl.DateTimeFormat>();
const emptyHours: WorkingHours = {};
const closingTimes = new WeakMap<WorkingHours, Map<string, number | null>>();
function parts(time: number, timezone: string) {
  if (!formats.has(timezone))
    formats.set(
      timezone,
      new Intl.DateTimeFormat('en-GB', {
        timeZone: timezone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23',
      }),
    );
  return Object.fromEntries(
    formats
      .get(timezone)!
      .formatToParts(time)
      .filter((p) => p.type !== 'literal')
      .map((p) => [p.type, Number(p.value)]),
  );
}
export function localDateKey(time: number, timezone: string) {
  const p = parts(time, timezone);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}
export function nextDate(day: string, offset: number) {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}
export function validOperationsDate(day: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day < '0001-01-01') return false;
  const value = new Date(`${day}T12:00:00Z`);
  return Number.isFinite(value.getTime()) && value.toISOString().slice(0, 10) === day;
}
export function zonedTimeInstants(day: string, time: string, timezone: string) {
  const match = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(time);
  if (!match || Number(match[1]) > 23 || Number(match[2]) > 59 || Number(match[3] ?? 0) > 59)
    return [];
  const [year, month, date] = day.split('-').map(Number);
  const nominal = Date.UTC(year, month - 1, date);
  const target =
    nominal + (Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3] ?? 0)) * 1000;
  const offsets = new Set(
    [-36, 0, 36].map((hours) => {
      const time = nominal + hours * 3600000,
        p = parts(time, timezone);
      return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - time;
    }),
  );
  return [...offsets]
    .map((offset) => target - offset)
    .filter((time) => {
      const p = parts(time, timezone);
      return (
        p.year === year &&
        p.month === month &&
        p.day === date &&
        p.hour === Number(match[1]) &&
        p.minute === Number(match[2]) &&
        p.second === Number(match[3] ?? 0)
      );
    })
    .sort((a, b) => a - b);
}
export function operationsTimeCandidates(
  text: string,
  dayStart: number,
  dayEnd: number,
  timezone: string,
) {
  if (!/^(\d{1,2}):(\d{2})$/.test(text.trim())) return [];
  const firstDate = localDateKey(dayStart, timezone),
    lastDate = localDateKey(dayEnd - 1, timezone);
  const dates = [firstDate];
  for (
    let date = nextDate(firstDate, 1);
    date <= lastDate && dates.length < 3;
    date = nextDate(date, 1)
  )
    dates.push(date);
  return dates
    .flatMap((day) => zonedTimeInstants(day, text.trim(), timezone))
    .filter((time) => time >= dayStart && time < dayEnd);
}
function spanForDate(hours: WorkingHours | undefined, day: string): DaySpan | null | undefined {
  if (!hours || !Object.keys(hours).length) return undefined;
  const override = hours.overrides?.[day];
  const weekday = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][
    new Date(day + 'T12:00:00Z').getUTCDay()
  ] as keyof Omit<WorkingHours, 'overrides'>;
  const span = override ?? hours[weekday];
  if (!span || span.closed || span.enabled === false) return null;
  return span.start && span.end ? span : undefined;
}
const minute = (time: string) => {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
};
/** Closing in a spring-forward gap uses the next valid wall minute; a repeated
 * closing uses its last occurrence. No 24-hour arithmetic is used for local days. */
function closingInstant(day: string, time: string, timezone: string): number | null {
  if (time === '24:00')
    return zonedTimeInstants(nextDate(day, 1), '00:00', timezone).at(-1) ?? null;
  const candidates = zonedTimeInstants(day, time, timezone);
  if (candidates.length) return candidates.at(-1)!;
  if (!/^\d{1,2}:\d{2}$/.test(time) || minute(time) >= 1440) return null;
  for (let n = minute(time) + 1; n < Math.min(1440, minute(time) + 181); n++) {
    const candidates = zonedTimeInstants(
      day,
      `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`,
      timezone,
    );
    if (candidates.length) return candidates.at(-1)!;
  }
  return null;
}
/** Undefined schedule is unknown; null means explicitly closed. Opening uses the
 * first occurrence on a repeated wall hour, and the next valid minute in a DST gap. */
export function queueOpeningTime(data: Clock, anchor: number): number | null | undefined {
  if (!data.timezone) return undefined;
  const day = localDateKey(anchor, data.timezone);
  const span = spanForDate(data.working_hours, day);
  if (span === undefined) return undefined;
  if (span === null) return null;
  return (
    zonedTimeInstants(day, span.start!, data.timezone)[0] ??
    closingInstant(day, span.start!, data.timezone)
  );
}
export function queueClosingTime(data: Clock, anchor: number): number | null {
  if (!data.timezone || !Number.isFinite(anchor)) return null;
  const p = parts(anchor, data.timezone);
  const day = `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
  const previous = spanForDate(data.working_hours, nextDate(day, -1));
  // After-midnight appointments can belong to the previous overnight span.
  const overnight = !!(
    previous?.start &&
    previous.end &&
    minute(previous.end) < minute(previous.start) &&
    p.hour * 60 + p.minute < minute(previous.end)
  );
  const span = overnight ? previous : spanForDate(data.working_hours, day);
  const key = `${data.timezone}:${day}:${overnight}:${span === null ? 'closed' : span === undefined ? 'unknown' : `${span.start}-${span.end}`}`;
  const hours = data.working_hours ?? emptyHours;
  if (!closingTimes.has(hours)) closingTimes.set(hours, new Map());
  const cached = closingTimes.get(hours)!;
  if (cached.has(key)) return cached.get(key)!;
  const close = overnight
    ? closingInstant(day, previous!.end!, data.timezone)
    : span === undefined
      ? closingInstant(nextDate(day, 1), '00:00', data.timezone)
      : span === null
        ? closingInstant(day, '00:00', data.timezone)
        : closingInstant(
            minute(span.end!) < minute(span.start!) ? nextDate(day, 1) : day,
            span.end!,
            data.timezone,
          );
  cached.set(key, close);
  return close;
}
export function queueIsWorking(data: Clock, at: number) {
  if (!data.timezone) return undefined;
  if (!data.working_hours || !Object.keys(data.working_hours).length) return undefined;
  const day = localDateKey(at, data.timezone),
    p = parts(at, data.timezone),
    now = p.hour * 60 + p.minute;
  const previous = spanForDate(data.working_hours, nextDate(day, -1));
  if (
    previous?.start &&
    previous.end &&
    minute(previous.end) < minute(previous.start) &&
    now < minute(previous.end)
  )
    return true;
  const span = spanForDate(data.working_hours, day);
  if (span === undefined) return undefined;
  if (span === null) return false;
  if (minute(span.end!) === minute(span.start!)) return false;
  return minute(span.end!) > minute(span.start!)
    ? now >= minute(span.start!) && now < minute(span.end!)
    : now >= minute(span.start!);
}
