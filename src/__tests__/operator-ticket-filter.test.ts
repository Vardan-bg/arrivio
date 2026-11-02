import { isOperatorVisibleTicket } from '@/lib/operator-ticket-filter';

const now = new Date(2026, 10, 2, 12, 0, 0);
const iso = (date: Date) => date.toISOString();
const at = (day: Date, hours: number, minutes = 0) =>
  new Date(day.getFullYear(), day.getMonth(), day.getDate(), hours, minutes);
const today = at(now, 0, 0);
const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);

const ticket = (overrides: Partial<Parameters<typeof isOperatorVisibleTicket>[0]> = {}) => ({
  status: 'waiting',
  slot_start: null,
  checked_in_at: null,
  created_at: iso(now),
  ...overrides,
});

describe('isOperatorVisibleTicket', () => {
  it('shows a checked-in walk-in ticket that has no slot', () => {
    expect(
      isOperatorVisibleTicket(
        ticket({ created_at: iso(now), checked_in_at: iso(now) }),
        { showHistory: false, now },
      ),
    ).toBe(true);
  });

  it('shows today’s future booking and hides tomorrow’s outside history', () => {
    expect(
      isOperatorVisibleTicket(
        ticket({ slot_start: iso(at(today, 18)), created_at: iso(now) }),
        { showHistory: false, now },
      ),
    ).toBe(true);
    expect(
      isOperatorVisibleTicket(
        ticket({ slot_start: iso(at(tomorrow, 10)), created_at: iso(now) }),
        { showHistory: false, now },
      ),
    ).toBe(false);
  });

  it('hides an unchecked booking whose slot already passed', () => {
    expect(
      isOperatorVisibleTicket(
        ticket({ slot_start: iso(at(today, 10)), created_at: iso(now) }),
        { showHistory: false, now },
      ),
    ).toBe(false);
  });

  it('hides yesterday’s unserved walk-in and keeps active service visible', () => {
    expect(
      isOperatorVisibleTicket(ticket({ created_at: iso(yesterday) }), {
        showHistory: false,
        now,
      }),
    ).toBe(false);
    for (const status of ['called', 'in_progress']) {
      expect(
        isOperatorVisibleTicket(ticket({ status, created_at: iso(yesterday) }), {
          showHistory: false,
          now,
        }),
      ).toBe(true);
    }
  });

  it('rejects invalid dates instead of exposing an unsortable row', () => {
    expect(
      isOperatorVisibleTicket(ticket({ created_at: 'not-a-date' }), {
        showHistory: false,
        now,
      }),
    ).toBe(false);
  });
});
