import { ACTIVE_TICKET_STATUSES, isArchivedTicket } from '@/lib/ticket-status';

const past = '2020-01-01T00:00:00.000Z';
const future = '2999-01-01T00:00:00.000Z';

describe('isArchivedTicket', () => {
  it('archives every terminal status regardless of slot', () => {
    for (const status of ['completed', 'cancelled', 'no_show'] as const) {
      expect(isArchivedTicket({ status, slot_start: future, slot_end: future })).toBe(true);
    }
  });

  it('keeps an open ticket with a future slot', () => {
    expect(isArchivedTicket({ status: 'waiting', slot_start: future, slot_end: future })).toBe(
      false,
    );
  });

  it('archives an open ticket whose slot already passed', () => {
    expect(isArchivedTicket({ status: 'waiting', slot_start: past, slot_end: past })).toBe(true);
  });

  it('falls back to slot_start when slot_end is absent', () => {
    expect(isArchivedTicket({ status: 'called', slot_start: past, slot_end: null })).toBe(true);
  });

  it('keeps an in-progress ticket even with a past slot', () => {
    expect(isArchivedTicket({ status: 'in_progress', slot_start: past, slot_end: past })).toBe(
      false,
    );
  });

  it('keeps a slotless open ticket', () => {
    expect(isArchivedTicket({ status: 'waiting', slot_start: null, slot_end: null })).toBe(false);
  });

  it('treats the three active statuses as the open set', () => {
    expect([...ACTIVE_TICKET_STATUSES]).toEqual(['waiting', 'called', 'in_progress']);
  });
});
