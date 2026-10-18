import { getQueueModeConfig } from '@/lib/queue-modes';

describe('queue mode flags', () => {
  it('offers the page builder only for attendance events', () => {
    expect(getQueueModeConfig('attendance').pageBuilder).toBe(true);
    expect(getQueueModeConfig('booking').pageBuilder).toBe(false);
    expect(getQueueModeConfig('queue').pageBuilder).toBe(false);
  });
  it('gates the Operations Room to ticket-flow modes (attendance is roster-only)', () => {
    expect(getQueueModeConfig('booking').operationsRoom).toBe(true);
    // Legacy walk-in queues keep rendering the way they always did.
    expect(getQueueModeConfig('queue').operationsRoom).toBe(true);
    expect(getQueueModeConfig('attendance').operationsRoom).toBe(false);
  });

  it('defaults an unknown mode to booking', () => {
    expect(getQueueModeConfig(null).operationsRoom).toBe(true);
  });

  it('routes attendance queues to the RSVP flow, never the ticket flow', () => {
    // The queue detail branches on this: rsvp opens the event page (or says
    // there is no upcoming date); everything else books a ticket.
    expect(getQueueModeConfig('attendance').customerFlow).toBe('rsvp');
    expect(getQueueModeConfig('attendance').assignments).toBe(false);
    expect(getQueueModeConfig('booking').customerFlow).toBe('booking');
    expect(getQueueModeConfig('queue').customerFlow).toBe('booking');
    expect(getQueueModeConfig(null).customerFlow).toBe('booking');
  });
});
