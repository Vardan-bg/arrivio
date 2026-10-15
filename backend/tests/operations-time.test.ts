import { describe, expect, it } from 'vitest';
import {
  operationsTimeCandidates,
  queueClosingTime,
  queueIsWorking,
  type WorkingHours,
} from '../src/lib/operations-time';
import { effectiveTicketState, type TicketEvent } from '../src/lib/operations';
const time = (clock: string) => Date.parse(`2026-10-14T${clock}:00Z`);
describe('queue-local daily span and wall-clock timeline', () => {
  it('uses the configured closing minute and preserves an explicit outcome', () => {
    const hours: WorkingHours = { wed: { start: '09:00', end: '17:00' } };
    expect(queueClosingTime({ timezone: 'UTC', working_hours: hours }, time('10:00'))).toBe(
      time('17:00'),
    );
    const ticket = {
      status: 'waiting',
      slot_start: new Date(time('10:00')).toISOString(),
    } as TicketEvent;
    expect(effectiveTicketState(ticket, time('16:59'), 'UTC', hours).status).toBe('waiting');
    expect(effectiveTicketState(ticket, time('17:00'), 'UTC', hours)).toMatchObject({
      status: 'closed',
      derived_closed: true,
      derived_close_at: new Date(time('17:00')).toISOString(),
    });
    expect(
      effectiveTicketState({ ...ticket, status: 'completed' }, time('17:30'), 'UTC', hours).status,
    ).toBe('completed');
    // Updating an in-memory schedule must not be hidden by calendar memoization.
    hours.wed!.end = '18:00';
    expect(queueClosingTime({ timezone: 'UTC', working_hours: hours }, time('10:00'))).toBe(
      time('18:00'),
    );
  });
  it('honors date overrides and disabled days in closing and capacity', () => {
    const hours: WorkingHours = {
      wed: { start: '09:00', end: '17:00' },
      overrides: { '2026-10-14': { start: '10:00', end: '15:00' } },
    };
    expect(queueClosingTime({ timezone: 'UTC', working_hours: hours }, time('12:00'))).toBe(
      time('15:00'),
    );
    expect(queueIsWorking({ timezone: 'UTC', working_hours: hours }, time('15:00'))).toBe(false);
    hours.overrides!['2026-10-14'] = { closed: true };
    expect(queueIsWorking({ timezone: 'UTC', working_hours: hours }, time('12:00'))).toBe(false);
    expect(queueClosingTime({ timezone: 'UTC', working_hours: hours }, time('12:00'))).toBe(
      time('00:00'),
    );
  });
  it('keeps an overnight span open until the following morning', () => {
    const clock = { timezone: 'UTC', working_hours: { tue: { start: '22:00', end: '02:00' } } };
    expect(queueIsWorking(clock, time('01:30'))).toBe(true);
    expect(queueIsWorking(clock, time('02:00'))).toBe(false);
    expect(queueClosingTime(clock, Date.parse('2026-10-13T23:00:00Z'))).toBe(time('02:00'));
    expect(queueClosingTime(clock, time('01:30'))).toBe(time('02:00'));
  });
  it('parses HH:mm in the queue timezone and rejects invalid or missing DST times', () => {
    const start = Date.parse('2026-10-14T20:00:00Z'),
      end = Date.parse('2026-10-15T20:00:00Z');
    expect(operationsTimeCandidates('13:32', start, end, 'Asia/Yerevan')).toEqual([
      Date.parse('2026-10-15T09:32:00Z'),
    ]);
    expect(operationsTimeCandidates('793', start, end, 'Asia/Yerevan')).toEqual([]);
    expect(operationsTimeCandidates('24:01', start, end, 'Asia/Yerevan')).toEqual([]);
    expect(
      operationsTimeCandidates(
        '02:30',
        Date.parse('2026-03-08T05:00:00Z'),
        Date.parse('2026-03-09T04:00:00Z'),
        'America/New_York',
      ),
    ).toEqual([]);
    expect(
      operationsTimeCandidates(
        '01:30',
        Date.parse('2026-11-01T04:00:00Z'),
        Date.parse('2026-11-02T05:00:00Z'),
        'America/New_York',
      ),
    ).toEqual([Date.parse('2026-11-01T05:30:00Z'), Date.parse('2026-11-01T06:30:00Z')]);
  });
  it('uses the last repeated closing and the next valid spring-forward closing', () => {
    expect(
      queueClosingTime(
        { timezone: 'America/New_York', working_hours: { sun: { start: '00:00', end: '01:30' } } },
        Date.parse('2026-11-01T04:30:00Z'),
      ),
    ).toBe(Date.parse('2026-11-01T06:30:00Z'));
    expect(
      queueClosingTime(
        { timezone: 'America/New_York', working_hours: { sun: { start: '00:00', end: '02:30' } } },
        Date.parse('2026-03-08T06:00:00Z'),
      ),
    ).toBe(Date.parse('2026-03-08T07:00:00Z'));
  });
});
