-- The one-open partial index cannot support the day's closed availability intervals.
-- Measured with 25k older intervals: 212 -> 11 shared hits, 1.407 -> 0.045 ms locally.
CREATE INDEX operations_availability_shift_time
  ON public.operator_availability(shift_id,started_at,ended_at);
