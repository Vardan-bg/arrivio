import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { sql } from '../src/db';
import { dispatchAttendancePending } from '../src/lib/attendance-delivery';
import {
  auth,
  cleanupFixture,
  closeApp,
  createOrg,
  createQueue,
  createUser,
  getApp,
} from './helpers';

const { send } = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock('../src/lib/email', async (original) => ({
  ...(await original<typeof import('../src/lib/email')>()),
  emailConfigured: () => true,
  sendMailResult: send,
}));

const ids = { orgIds: [] as string[], queueIds: [] as string[], userIds: [] as string[] };
describe('durable attendance delivery', () => {
  let owner: Awaited<ReturnType<typeof createUser>>;
  let queueId: string;
  beforeAll(async () => {
    owner = await createUser(`delivery-owner-${Date.now()}@attndio.test`, { isOwner: true });
    ids.userIds.push(owner.id);
    const orgId = await createOrg(owner.token, 'Delivery');
    ids.orgIds.push(orgId);
    queueId = (
      await createQueue(orgId, owner.id, { mode: 'attendance', name: 'Delivery workshop' })
    ).id;
    ids.queueIds.push(queueId);
  });
  beforeEach(() => send.mockReset().mockResolvedValue({ status: 'sent' }));
  afterEach(async () => {
    await sql`delete from attendance_occurrences where queue_id = ${queueId}`;
  });
  afterAll(async () => {
    await cleanupFixture(ids);
    await closeApp();
  });

  async function occurrence(capacity = 10) {
    const app = await getApp();
    const startsAt = new Date(Date.now() + 26 * 3_600_000);
    const res = await app.inject({
      method: 'POST',
      url: `/api/attendance/queues/${queueId}/occurrences`,
      headers: auth(owner.token),
      payload: {
        startsAt: startsAt.toISOString(),
        endsAt: new Date(startsAt.getTime() + 3_600_000).toISOString(),
        timezone: 'Asia/Yerevan',
        capacity,
      },
    });
    expect(res.statusCode, res.body).toBe(200);
    return res.json().occurrence.id as string;
  }
  async function guest(id: string, email = 'guest@attndio.test', status = 'going') {
    const app = await getApp();
    const res = await app.inject({
      method: 'POST',
      url: `/api/attendance/occurrences/${id}/rsvp`,
      payload: { firstName: 'Guest', email, locale: 'es', rsvpStatus: status },
    });
    expect(res.statusCode, res.body).toBe(200);
    return res.json() as {
      registration: { id: string };
      manageToken: string;
      recoveryCode: string;
    };
  }

  it('commits guest confirmation and reminders, sends once across concurrent workers, and protects credentials', async () => {
    const id = await occurrence();
    const registration = await guest(id);
    const jobs = await sql`select * from notifications where attendance_occurrence_id = ${id}`;
    expect(jobs).toHaveLength(3);
    expect(jobs.every((j) => j.status === 'scheduled')).toBe(true);
    expect(JSON.stringify(jobs)).not.toContain(registration.manageToken);
    expect(JSON.stringify(jobs)).not.toContain(registration.recoveryCode);
    const results = await Promise.all([
      dispatchAttendancePending(new Date(), 1),
      dispatchAttendancePending(new Date(), 1),
    ]);
    expect(results.reduce((n, r) => n + r.sent, 0)).toBe(1);
    expect(send).toHaveBeenCalledTimes(1);
    const mail = send.mock.calls[0][0];
    expect(mail.subject).toContain('Registro confirmado');
    expect(mail.html).toContain(registration.recoveryCode);
    expect(mail.html).toContain(`/es/events/${id}`);
    expect(mail.html).toContain(registration.manageToken);
    expect(mail.idempotencyKey).toMatch(/^attendance\//);
    const [stored] =
      await sql`select payload_encrypted from notifications where attendance_occurrence_id = ${id} and status = 'sent'`;
    expect(stored.payload_encrypted).not.toContain(registration.manageToken);
  });

  it('retries provider failure with the same immutable request and backs off between attempts', async () => {
    const id = await occurrence();
    await guest(id);
    send.mockResolvedValueOnce({ status: 'failed', reason: 'provider_http_503' });
    const now = new Date();
    expect((await dispatchAttendancePending(now)).failed).toBe(1);
    expect((await dispatchAttendancePending(now)).sent).toBe(0);
    expect(send).toHaveBeenCalledTimes(1);
    expect((await dispatchAttendancePending(new Date(now.getTime() + 61_000))).sent).toBe(1);
    expect(send.mock.calls[0][0]).toEqual(send.mock.calls[1][0]);
  });

  it('sends the explicit import invitation without a confirmation or reminder', async () => {
    const id = await occurrence();
    const app = await getApp();
    const imported = await app.inject({
      method: 'POST',
      url: `/api/attendance/occurrences/${id}/imports`,
      headers: auth(owner.token),
      payload: { csvText: 'Name,Email\nImported Guest,import-guest@attndio.test\n' },
    });
    expect(imported.statusCode, imported.body).toBe(200);
    const batchId = imported.json().batchId as string;
    const invitations = await app.inject({
      method: 'POST',
      url: `/api/attendance/imports/${batchId}/invitations`,
      headers: auth(owner.token),
      payload: {},
    });
    expect(invitations.statusCode, invitations.body).toBe(200);
    expect(invitations.json().queued).toBe(1);
    const [confirmations] = await sql<{ count: number }[]>`
      select count(*)::int as count from notifications
      where attendance_occurrence_id = ${id} and type = 'attendance_confirmation'`;
    expect(confirmations.count).toBe(0);
    const result = await dispatchAttendancePending(new Date());
    expect(result.sent).toBe(1);
    expect(send).toHaveBeenCalledTimes(1);
    const mail = send.mock.calls[0][0];
    expect(mail.subject).toContain('Guest list invitation');
    expect(mail.html).toContain(`/en/events/${id}`);
  });

  it('renders a consent-based next-event invitation with the next event link', async () => {
    const sourceId = await occurrence();
    const registration = await guest(
      sourceId,
      `next-event-${Date.now()}@attndio.test`,
    );
    await sql`update attendance_registrations set guest_locale = 'en'
      where id = ${registration.registration.id}`;
    // The real trigger is a finished event inviting guests to the next one.
    await sql`update attendance_occurrences
      set starts_at = now() - interval '2 hours', ends_at = now() - interval '1 hour'
      where id = ${sourceId}`;
    const nextId = await occurrence();
    await sql`delete from notifications where attendance_occurrence_id in (${sourceId}, ${nextId})`;
    await sql`
      insert into notifications (
        recipient_email, recipient_locale, type, channel, dedupe_key, data,
        attendance_registration_id, attendance_occurrence_id, occurrence_version,
        registration_version, scheduled_at, status, delivery_scope
      ) values (
        ${`next-event-${Date.now()}@attndio.test`}, 'en', 'attendance_next_event_invite', 'email',
        ${`next-event-test-${Date.now()}`},
        ${JSON.stringify({ type: 'attendance_next_event_invite', nextOccurrenceId: nextId })},
        ${registration.registration.id}, ${sourceId},
        (select message_version from attendance_occurrences where id = ${sourceId}),
        (select message_version from attendance_registrations where id = ${registration.registration.id}),
        now(), 'scheduled',
        (select delivery_scope from attendance_occurrences where id = ${sourceId})
      )`;
    const result = await dispatchAttendancePending(new Date(Date.now() + 60_000));
    expect(result.sent).toBe(1);
    const mail = send.mock.calls[0][0];
    expect(mail.subject).toContain('Next event invitation');
    expect(mail.html).toContain(`/en/events/${nextId}`);
    expect(mail.html).toContain('Delivery workshop');
  });

  it('keeps suppressed mail retryable without consuming delivery attempts', async () => {
    const id = await occurrence();
    await guest(id);
    send.mockResolvedValue({ status: 'suppressed', reason: 'quiet_hours' });
    expect((await dispatchAttendancePending()).suppressed).toBe(1);
    const [job] =
      await sql`select status, attempts, sent_error, next_attempt_at, delivery_started_at from notifications
      where attendance_occurrence_id = ${id} and type = 'attendance_confirmation'`;
    expect(job.status).toBe('suppressed');
    expect(job.attempts).toBe(0);
    expect(job.sent_error).toBe('quiet_hours');
    expect(job.next_attempt_at).not.toBeNull();
    expect(job.delivery_started_at).toBeNull();
  });

  it('replaces old reminders on reschedule and preserves the guest language in the change notice', async () => {
    const id = await occurrence();
    await guest(id);
    const app = await getApp();
    const startsAt = new Date(Date.now() + 50 * 3_600_000);
    const res = await app.inject({
      method: 'PATCH',
      url: `/api/attendance/occurrences/${id}`,
      headers: auth(owner.token),
      payload: {
        startsAt: startsAt.toISOString(),
        endsAt: new Date(startsAt.getTime() + 3_600_000).toISOString(),
      },
    });
    expect(res.statusCode, res.body).toBe(200);
    const rows =
      await sql`select type, status from notifications where attendance_occurrence_id = ${id}`;
    expect(
      rows.filter((r) => r.type === 'attendance_reminder' && r.status === 'cancelled'),
    ).toHaveLength(2);
    expect(
      rows.filter((r) => r.type === 'attendance_reminder' && r.status === 'scheduled'),
    ).toHaveLength(2);
    expect((await dispatchAttendancePending()).sent).toBe(1);
    expect(send.mock.calls[0][0].subject).toContain('Los detalles del evento cambiaron');
    expect(send.mock.calls[0][0].html).toContain('Antes:');
    expect(send.mock.calls[0][0].html).toContain('Ahora:');
  });

  it('cancels stale jobs atomically and delivers only the cancellation after an occurrence is called off', async () => {
    const id = await occurrence();
    await guest(id);
    const app = await getApp();
    const res = await app.inject({
      method: 'POST',
      url: `/api/attendance/occurrences/${id}/cancel`,
      headers: auth(owner.token),
    });
    expect(res.statusCode, res.body).toBe(200);
    expect((await dispatchAttendancePending(new Date(Date.now() + 3 * 3_600_000))).sent).toBe(1);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0].subject).toContain('Evento cancelado');
    const pending =
      await sql`select id from notifications where attendance_occurrence_id = ${id} and status = 'scheduled'`;
    expect(pending).toHaveLength(0);
  });

  it('does not call a waitlisted place confirmed and durably notifies its later promotion', async () => {
    const id = await occurrence(1);
    const first = await guest(id, 'first@attndio.test');
    await guest(id, 'waitlisted@attndio.test');
    await dispatchAttendancePending();
    const waitlisted = send.mock.calls.find(([mail]) => mail.to === 'waitlisted@attndio.test')![0];
    expect(waitlisted.subject).toContain('lista de espera');
    expect(waitlisted.subject).not.toContain('Registro confirmado');
    send.mockClear();
    const app = await getApp();
    await app.inject({
      method: 'POST',
      url: `/api/attendance/registrations/${first.registration.id}/cancel`,
      payload: { manageToken: first.manageToken },
    });
    expect((await dispatchAttendancePending()).sent).toBe(1);
    expect(send.mock.calls[0][0].subject).toContain('Conseguiste un lugar');
    expect(send.mock.calls[0][0].to).toBe('waitlisted@attndio.test');
  });

  it('rolls delivery intent back together with the occurrence mutation', async () => {
    const id = await occurrence();
    await guest(id);
    await expect(
      sql.begin(async (tx) => {
        await tx`update attendance_occurrences set status = 'cancelled' where id = ${id}`;
        throw new Error('rollback');
      }),
    ).rejects.toThrow('rollback');
    const notices =
      await sql`select id from notifications where attendance_occurrence_id = ${id} and type = 'occurrence_cancelled'`;
    expect(notices).toHaveLength(0);
    expect((await dispatchAttendancePending()).sent).toBe(1);
  });

  it('authorizes owner diagnostics/settings/retry and invalidates only old reminders when settings change', async () => {
    const id = await occurrence();
    await guest(id);
    const outsider = await createUser(`delivery-outsider-${Date.now()}@attndio.test`);
    ids.userIds.push(outsider.id);
    const app = await getApp();
    const path = `/api/attendance/occurrences/${id}`;
    expect((await app.inject({ method: 'GET', url: `${path}/messages` })).statusCode).toBe(401);
    expect(
      (await app.inject({ method: 'GET', url: `${path}/messages`, headers: auth(outsider.token) }))
        .statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: `${path}/reminders`,
          headers: auth(outsider.token),
          payload: { offsetsMinutes: [] },
        })
      ).statusCode,
    ).toBe(403);
    for (const offsetsMinutes of [null, [0], [-1], [1.5], [43201], [1, 2, 3, 4, 5]]) {
      expect(
        (
          await app.inject({
            method: 'PATCH',
            url: `${path}/reminders`,
            headers: auth(owner.token),
            payload: { offsetsMinutes },
          })
        ).statusCode,
      ).toBe(400);
    }
    const saved = await app.inject({
      method: 'PATCH',
      url: `${path}/reminders`,
      headers: auth(owner.token),
      payload: { offsetsMinutes: [30] },
    });
    expect(saved.statusCode, saved.body).toBe(200);
    const settings = await app.inject({
      method: 'GET',
      url: `${path}/messages`,
      headers: auth(owner.token),
    });
    expect(settings.json().offsetsMinutes).toEqual([30]);
    expect(JSON.stringify(settings.json())).not.toContain('payload_encrypted');
    const jobs =
      await sql`select type, status from notifications where attendance_occurrence_id = ${id}`;
    expect(
      jobs.filter((j) => j.type === 'attendance_confirmation' && j.status === 'scheduled'),
    ).toHaveLength(1);
    expect(
      jobs.filter((j) => j.type === 'attendance_reminder' && j.status === 'scheduled'),
    ).toHaveLength(1);
    send.mockResolvedValueOnce({ status: 'suppressed', reason: 'daily_limit' });
    await dispatchAttendancePending();
    const [job] =
      await sql`select id from notifications where attendance_occurrence_id = ${id} and type = 'attendance_confirmation'`;
    const retry = `/api/attendance/deliveries/${job.id}/retry`;
    expect(
      (await app.inject({ method: 'POST', url: retry, headers: auth(outsider.token) })).statusCode,
    ).toBe(403);
    expect(
      (await app.inject({ method: 'POST', url: retry, headers: auth(owner.token) })).statusCode,
    ).toBe(200);
    expect((await dispatchAttendancePending()).sent).toBe(1);
    expect(
      (await app.inject({ method: 'POST', url: retry, headers: auth(owner.token) })).statusCode,
    ).toBe(409);
  });

  it('sends only due reminders, and never reminders for maybe registrations', async () => {
    const id = await occurrence();
    await guest(id);
    await guest(id, 'maybe@attndio.test', 'maybe');
    await dispatchAttendancePending();
    send.mockClear();
    const jobs = await sql`select attendance_registration_id, scheduled_at from notifications
      where attendance_occurrence_id = ${id} and type = 'attendance_reminder' order by scheduled_at`;
    expect(jobs).toHaveLength(2);
    const due = new Date(new Date(jobs[0].scheduled_at).getTime() + 1_000);
    expect((await dispatchAttendancePending(due)).sent).toBe(1);
    expect(send.mock.calls[0][0].subject).toContain('Recordatorio del evento');
    expect(send.mock.calls[0][0].to).toBe('guest@attndio.test');
    expect((await dispatchAttendancePending(due)).sent).toBe(0);
  });

  it('recovers an expired worker claim and stops retries outside the provider idempotency window', async () => {
    const id = await occurrence();
    await guest(id);
    await sql`update notifications set status = 'sending', claim_token = gen_random_uuid(), claimed_at = now() - interval '10 minutes'
      where attendance_occurrence_id = ${id} and type = 'attendance_confirmation'`;
    expect((await dispatchAttendancePending()).sent).toBe(1);
    expect(send).toHaveBeenCalledTimes(1);
    // Use one clock: Postgres now() can be a fraction of a millisecond ahead of JS Date.
    const retryAt = new Date(Date.now() + 1_000);
    const deliveryStarted = new Date(retryAt.getTime() - 24 * 60 * 60_000);
    await sql`update notifications set status = 'failed', attempts = 1, next_attempt_at = ${retryAt}, delivery_started_at = ${deliveryStarted}
      where attendance_occurrence_id = ${id} and type = 'attendance_confirmation'`;
    expect((await dispatchAttendancePending(retryAt)).failed).toBe(1);
    expect(send).toHaveBeenCalledTimes(1);
    const [job] =
      await sql`select sent_error, attempts from notifications where attendance_occurrence_id = ${id} and type = 'attendance_confirmation'`;
    expect(job.sent_error).toBe('retry_window_expired');
    expect(job.attempts).toBe(8);
  });

  it('announces a source venue change once and does not treat a description edit as a move', async () => {
    const id = await occurrence();
    await guest(id);
    await sql`update queue_translations set description = 'New description' where queue_id = ${queueId} and locale = 'en'`;
    expect(
      await sql`select id from notifications where attendance_occurrence_id = ${id} and type = 'occurrence_updated'`,
    ).toHaveLength(0);
    await sql`update queue_translations set address = 'New venue 12' where queue_id = ${queueId} and locale = 'en'`;
    const notices =
      await sql`select data from notifications where attendance_occurrence_id = ${id} and type = 'occurrence_updated' and status = 'scheduled'`;
    expect(notices).toHaveLength(1);
    expect(notices[0].data.locationChanged).toBe(true);
    expect((await dispatchAttendancePending()).sent).toBe(1);
    expect(send.mock.calls[0][0].html).toContain('New venue 12');
  });
});
