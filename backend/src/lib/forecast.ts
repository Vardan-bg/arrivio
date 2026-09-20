import { sql } from '../db';

/**
 * Wait-time history for a queue (J2).
 *
 * Originally a "best time to come" forecast. That was retired: the product has
 * no walk-in mode (only scheduled booking + attendance), so a customer holds a
 * fixed slot and must not be nudged toward another time. What the route exposes
 * today is the drift estimate (`avgServiceSeconds`).
 *
 * STILL LIVE, STILL USEFUL FOR J3 (subscriber freed-slot ranges):
 *   - `buckets` — average visit time per (weekday, hour). This is the density
 *     input the range picker needs: "for these selected hours, how loaded are
 *     they?" Do NOT delete it when tidying; it is the dataset J3 builds on.
 *   - `bestWindows` — currently unused by any route. Kept because the range
 *     picker will want a ranked shortlist of low-load windows. If J3 chooses a
 *     different shape, delete this then.
 *
 * Time zones follow the three rules agreed with the product owner:
 *  1. bucket boundaries (which ticket lands in which hour/day) are computed in
 *     the QUEUE's zone, because that is where the staffing pattern lives;
 *  2. absolute moments (a ticket's own timestamp, "you are booked for 14:30")
 *     are rendered in the VIEWER's zone — so this module only ever returns UTC
 *     instants and local bucket labels;
 *  3. bucket labels (the "11:30" on the axis) are in the QUEUE's zone.
 */

export type ForecastBucket = {
  /** ISO weekday 1=Mon..7=Sun (in the queue's zone). */
  weekday: number;
  /** Local hour 0..23 in the queue's zone. */
  hour: number;
  /** Average wait in seconds for tickets that entered in this bucket. */
  avgWaitSeconds: number;
  /** Number of historical tickets behind the average. */
  samples: number;
};

export type ForecastWindow = {
  weekday: number;
  hour: number;
  avgWaitSeconds: number;
  samples: number;
};

export type Forecast = {
  queueId: string;
  timezone: string;
  /** Expected wait for someone joining now, seconds. Null when no history. */
  now: { expectedWaitSeconds: number | null; waitingAhead: number; activeOperators: number };
  /** Typical duration of one visit (the size of a slot slip). Null without history. */
  avgServiceSeconds: number | null;
  /** Best upcoming windows in the next 24h, ordered by wait asc. */
  // NOT EXPOSED by the route today. Reserved for the J3 freed-slot range
  // picker (a ranked shortlist of low-load windows). Delete if J3 uses another
  // shape — see the module comment.
  bestWindows: ForecastWindow[];
  /** All (weekday, hour) buckets with at least `MIN_SAMPLES` samples. */
  // NOT EXPOSED by the route today. This is the density dataset the J3 range
  // picker needs — keep it.
  buckets: ForecastBucket[];
  /** How many tickets the averages are based on (confidence signal). */
  samples: number;
  generatedAt: string;
};

/** Below this many samples a bucket is not trustworthy enough to show. */
export const MIN_SAMPLES = 3;
/** Wait averages are computed per weekday+hour over this trailing window. */
const HISTORY_DAYS = 90;

type Row = {
  weekday: number;
  hour: number;
  wait_seconds: number;
};

/**
 * A ticket's wait is completion_time - booking_time (walk-in/queue) or
 * completion_time - slot_start (booking mode, where the slot is the arrival).
 * Both are stored moments; the subtraction is zone-independent, so no tz math
 * is needed for the wait itself — only for the bucket the ticket belongs to.
 */
function waitExpression(): string {
  return `coalesce(
    extract(epoch from (t.completion_time - coalesce(t.booking_time, t.slot_start))),
    extract(epoch from (t.completion_time - t.slot_start))
  )`;
}

async function loadBuckets(queueId: string, timezone: string): Promise<Row[]> {
  const cutoff = new Date(Date.now() - HISTORY_DAYS * 86400000).toISOString();
  return sql<Row[]>`
    select
      extract(isodow from (coalesce(t.booking_time, t.slot_start) at time zone ${timezone}))::int as weekday,
      extract(hour   from (coalesce(t.booking_time, t.slot_start) at time zone ${timezone}))::int as hour,
      ${sql.unsafe(waitExpression())}::float8 as wait_seconds
    from tickets t
    where t.queue_id = ${queueId}
      and t.completion_time is not null
      and t.service_start_time is not null
      and coalesce(t.booking_time, t.slot_start) is not null
      and t.created_at >= ${cutoff}
      and ${sql.unsafe(waitExpression())} >= 0
      and ${sql.unsafe(waitExpression())} < 86400`;
}

function aggregate(rows: Row[]): ForecastBucket[] {
  const map = new Map<string, { sum: number; samples: number }>();
  for (const r of rows) {
    const key = `${r.weekday}:${r.hour}`;
    const e = map.get(key) ?? { sum: 0, samples: 0 };
    e.sum += r.wait_seconds;
    e.samples += 1;
    map.set(key, e);
  }
  return [...map.entries()]
    .filter(([, v]) => v.samples >= MIN_SAMPLES)
    .map(([key, v]) => {
      const [weekday, hour] = key.split(':').map(Number);
      return {
        weekday,
        hour,
        avgWaitSeconds: Math.round(v.sum / v.samples),
        samples: v.samples,
      };
    })
    .sort((a, b) => a.weekday - b.weekday || a.hour - b.hour);
}

/** Next 24 hours of (weekday, hour) slots, starting from the queue-local now. */
function upcomingSlots(timezone: string): { weekday: number; hour: number }[] {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    weekday: 'short',
    hour: 'numeric',
    hour12: false,
  }).formatToParts(new Date());
  const weekdayShort = parts.find((p) => p.type === 'weekday')?.value ?? 'Mon';
  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0') % 24;
  const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const startIdx = Math.max(weekdays.indexOf(weekdayShort), 0);
  const slots: { weekday: number; hour: number }[] = [];
  for (let i = 0; i < 24; i++) {
    const total = startIdx * 24 + hour + i;
    slots.push({ weekday: (Math.floor(total / 24) % 7) + 1, hour: total % 24 });
  }
  return slots;
}

export async function getForecast(queueId: string): Promise<Forecast | null> {
  const queues = await sql<{ id: string; timezone: string }[]>`
    select id, timezone from queues where id = ${queueId}`;
  const queue = queues[0];
  if (!queue) return null;
  const timezone = queue.timezone || 'UTC';

  const [rows, waiting, operators] = await Promise.all([
    loadBuckets(queueId, timezone),
    sql<{ c: number }[]>`
      select count(*)::int as c from tickets
      where queue_id = ${queueId} and status in ('waiting', 'called', 'in_progress')`,
    sql<{ c: number }[]>`
      select greatest(get_queue_operator_count(${queueId}), 1)::int as c`,
  ]);

  const buckets = aggregate(rows);
  const bucketMap = new Map(buckets.map((b) => [`${b.weekday}:${b.hour}`, b]));
  const waitingAhead = waiting[0]?.c ?? 0;
  const activeOperators = operators[0]?.c ?? 1;

  // Expected service time: the queue-wide average, so "now" is not hostage to
  // whatever bucket the current hour happens to have too few samples in.
  const totalWait = rows.reduce((s, r) => s + r.wait_seconds, 0);
  const avgService = rows.length ? totalWait / rows.length : null;
  const expectedWaitSeconds =
    avgService == null ? null : Math.round((waitingAhead / activeOperators) * avgService);

  const bestWindows: ForecastWindow[] = upcomingSlots(timezone)
    .map(({ weekday, hour }) => {
      const b = bucketMap.get(`${weekday}:${hour}`);
      return b
        ? { weekday, hour, avgWaitSeconds: b.avgWaitSeconds, samples: b.samples }
        : null;
    })
    .filter((w): w is ForecastWindow => w !== null)
    .sort((a, b) => a.avgWaitSeconds - b.avgWaitSeconds)
    .slice(0, 3);

  return {
    queueId,
    timezone,
    now: { expectedWaitSeconds, waitingAhead, activeOperators },
    /** Typical time one visit takes — the size of a slot slip ("drift"). */
    avgServiceSeconds: avgService == null ? null : Math.round(avgService),
    bestWindows,
    buckets,
    samples: rows.length,
    generatedAt: new Date().toISOString(),
  };
}
