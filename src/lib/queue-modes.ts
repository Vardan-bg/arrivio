/**
 * Queue mode descriptor — the single source of truth for how the two
 * user-facing modes differ.
 *
 * The product has one flexible primitive with three modes: scheduled
 * **booking**, **attendance/check-in**, and the legacy walk-in **queue**
 * (kept in the DB enum but no longer offered).
 *
 * ────────────────────────────────────────────────────────────────────────────
 * AI / DEV: when you add behaviour that differs between modes, add a flag here
 * and branch on the flag — do NOT hard-code `mode === 'attendance'` in a
 * screen. That keeps every mode-specific decision discoverable in one place.
 * If a new column/field is only meaningful for some modes, document it here.
 * ────────────────────────────────────────────────────────────────────────────
 */
export type QueueMode = 'queue' | 'booking' | 'attendance';

export interface QueueModeConfig {
  /** Offered as a choice in the create wizard. */
  selectable: boolean;
  /** i18n keys for the wizard card. */
  labelKey: string;
  descKey: string;

  /** Service tree (`queue_assignments` + `operator_assignments`) and the
   *  per-service capacity it drives. Booking-only. */
  assignments: boolean;
  /** Fixed-length bookable slots: `slot_duration`, `calendar_horizon`. */
  slots: boolean;
  /** Planned service duration for booking and retained walk-in queues. */
  serviceDuration: boolean;
  /** Weekly working-hours schedule; booking derives its slots from it. */
  workingHours: boolean;
  /** Ticket price fields: `is_paid`, `ticket_price`, `currency`. */
  paidTickets: boolean;
  /** Recurring event occurrences + RSVP roster (`attendance_occurrences`). */
  occurrences: boolean;
  /** Owner block editor and published RSVP page designs. */
  pageBuilder: boolean;
  /** Subscriber freed-slot alerts (watch / offers / density). */
  freedSlots: boolean;
  /** Operations Room (live workload/pressure console). Needs the ticket flow
   *  with services and operators — attendance is roster-only, no room. */
  operationsRoom: boolean;

  /** Status a freshly created queue starts in. */
  initialStatus: 'active' | 'paused';
  /** Must own a staffed service before it may switch to `active`
   *  (mirrors the DB `enforce_queue_activation` trigger). */
  requiresStaffedServiceToActivate: boolean;
  /** Which entrance console the staff route renders. */
  staffConsole: 'tickets' | 'attendance';
  /** Which customer entry flow the queue detail opens. */
  customerFlow: 'booking' | 'rsvp';
}

export const QUEUE_MODES: Record<QueueMode, QueueModeConfig> = {
  booking: {
    selectable: true,
    labelKey: 'queue.modeBooking',
    descKey: 'queue.modeBookingDesc',
    assignments: true,
    slots: true,
    serviceDuration: true,
    workingHours: true,
    paidTickets: true,
    occurrences: false,
    pageBuilder: false,
    freedSlots: true,
    operationsRoom: true,
    initialStatus: 'paused',
    requiresStaffedServiceToActivate: true,
    staffConsole: 'tickets',
    customerFlow: 'booking',
  },
  attendance: {
    selectable: true,
    labelKey: 'queue.modeAttendance',
    descKey: 'queue.modeAttendanceDesc',
    // Attendance is roster/RSVP + QR check-in: no services, no slots, no
    // ticket price, no freed-slot alerts. Capacity lives on each occurrence,
    // and the only staffing it needs is operators at the entrance
    // (queue_operators) — assignments are irrelevant.
    assignments: false,
    slots: false,
    serviceDuration: false,
    workingHours: false,
    paidTickets: false,
    occurrences: true,
    pageBuilder: true,
    freedSlots: false,
    operationsRoom: false,
    initialStatus: 'active',
    requiresStaffedServiceToActivate: false,
    staffConsole: 'attendance',
    customerFlow: 'rsvp',
  },
  queue: {
    // Legacy walk-in FIFO — not offered. Flags are conservative so any old row
    // keeps rendering the way it always did.
    selectable: false,
    labelKey: 'queue.modeName.queue',
    descKey: 'queue.modeQueueDesc',
    assignments: true,
    slots: false,
    serviceDuration: true,
    workingHours: true,
    paidTickets: true,
    occurrences: false,
    pageBuilder: false,
    freedSlots: false,
    operationsRoom: true,
    initialStatus: 'active',
    requiresStaffedServiceToActivate: false,
    staffConsole: 'tickets',
    customerFlow: 'booking',
  },
};

/** Look up a mode's config, defaulting to booking for unknown/null values. */
export function getQueueModeConfig(mode: string | null | undefined): QueueModeConfig {
  return QUEUE_MODES[(mode as QueueMode) ?? 'booking'] ?? QUEUE_MODES.booking;
}
