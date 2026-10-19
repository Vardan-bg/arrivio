import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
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
describe('operational attendance announcements', () => {
  let owner: Awaited<ReturnType<typeof createUser>>, other: Awaited<ReturnType<typeof createUser>>;
  let queue: string, occurrence: string;
  beforeAll(async () => {
    owner = await createUser(`announcement-${randomUUID()}@arrivio.test`, { isOwner: true });
    other = await createUser(`announcement-other-${randomUUID()}@arrivio.test`);
    ids.userIds.push(owner.id, other.id);
    const org = await createOrg(owner.token, 'Announcements');
    ids.orgIds.push(org);
    queue = (await createQueue(org, owner.id, { mode: 'attendance', name: 'Workshop' })).id;
    ids.queueIds.push(queue);
  });
  beforeEach(async () => {
    send.mockReset().mockResolvedValue({ status: 'sent' });
    const start = new Date(Date.now() + 2 * 86400_000);
    const response = await (
      await getApp()
    ).inject({
      method: 'POST',
      url: `/api/attendance/queues/${queue}/occurrences`,
      headers: auth(owner.token),
      payload: {
        startsAt: start.toISOString(),
        endsAt: new Date(start.getTime() + 3600_000).toISOString(),
        timezone: 'Asia/Yerevan',
        capacity: 1,
      },
    });
    expect(response.statusCode).toBe(200);
    occurrence = response.json().occurrence.id;
    await guest('going');
    await guest('going');
    await guest('maybe');
    await sql`update notifications set status = 'sent' where attendance_occurrence_id = ${occurrence}`;
  });
  afterEach(async () => {
    await sql`delete from attendance_occurrences where queue_id = ${queue}`;
  });
  afterAll(async () => {
    await cleanupFixture(ids);
    await closeApp();
  });
  async function guest(status: string) {
    return (await getApp()).inject({
      method: 'POST',
      url: `/api/attendance/occurrences/${occurrence}/rsvp`,
      payload: {
        firstName: 'Guest',
        email: `${randomUUID()}@arrivio.test`,
        locale: 'es',
        rsvpStatus: status,
      },
    });
  }
  async function request(action: string, payload?: object, token: string | null = owner.token) {
    return (await getApp()).inject({
      method: 'POST',
      url: `/api/attendance/occurrences/${occurrence}/announcements/${action}`,
      headers: token ? auth(token) : {},
      ...(payload ? { payload } : {}),
    });
  }
  async function preview(audience = ['going', 'waitlisted']) {
    const result = await request('preview', {
      subject: 'Entrance changed',
      message: 'Use the side door.\n<script>not executable</script>',
      locale: 'en',
      audience,
    });
    expect(result.statusCode, result.body).toBe(200);
    return result.json().preview;
  }
  it('previews without sending, snapshots the audience, and queues once under concurrent repeated sends', async () => {
    const draft = await preview();
    expect(draft.recipientCount).toBe(2);
    expect(
      await sql`select id from notifications where attendance_occurrence_id = ${occurrence} and type = 'attendance_announcement'`,
    ).toHaveLength(0);
    await guest('going'); // Registered after preview: deliberately not in its reviewed snapshot.
    const sent = await Promise.all([request(`${draft.id}/send`), request(`${draft.id}/send`)]);
    expect(sent.map((res) => res.statusCode)).toEqual([200, 200]);
    expect(sent.map((res) => res.json().duplicate).sort()).toEqual([false, true]);
    expect(
      await sql`select id from notifications where attendance_occurrence_id = ${occurrence} and type = 'attendance_announcement'`,
    ).toHaveLength(2);
    await sql`update notifications set status = 'sent' where attendance_occurrence_id = ${occurrence} and type <> 'attendance_announcement'`;
    expect((await dispatchAttendancePending()).sent).toBe(2);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[0][0].html).toContain('Use the side door.<br>&lt;script&gt;');
    expect(send.mock.calls[0][0].subject).toBe('Entrance changed');
    expect((await dispatchAttendancePending()).sent).toBe(0);
  });
  it('sends an idempotent test only to the owner without registering them or exposing a pass', async () => {
    const draft = await preview();
    const tests = await Promise.all([
      request(`${draft.id}/test`, { email: other.email }),
      request(`${draft.id}/test`),
    ]);
    expect(tests[0].json().testRecipient).toBe(owner.email);
    expect((await dispatchAttendancePending()).sent).toBe(1);
    expect(send).toHaveBeenCalledTimes(1);
    const mail = send.mock.calls[0][0];
    expect(mail.to).toBe(owner.email);
    expect(mail.subject).toBe('[Test] Entrance changed');
    expect(mail.html).not.toContain('manageToken=');
    expect(mail.html).not.toContain('registrationId=');
    expect(
      await sql`select id from attendance_registrations where occurrence_id = ${occurrence} and user_id = ${owner.id}`,
    ).toEqual([]);
    const [row] = await sql`select queued_at from attendance_announcements where id = ${draft.id}`;
    expect(row.queued_at).toBeNull();
  });
  it('restricts previews, test sends, history and actual sends to the owner', async () => {
    const draft = await preview();
    expect(
      (
        await request(
          'preview',
          { subject: 'x', message: 'x', locale: 'en', audience: ['going'] },
          null,
        )
      ).statusCode,
    ).toBe(401);
    for (const action of ['preview', `${draft.id}/test`, `${draft.id}/send`])
      expect(
        (
          await request(
            action,
            { subject: 'x', message: 'x', locale: 'en', audience: ['going'] },
            other.token,
          )
        ).statusCode,
      ).toBe(403);
    const result = await (
      await getApp()
    ).inject({
      method: 'GET',
      url: `/api/attendance/occurrences/${occurrence}/announcements`,
      headers: auth(other.token),
    });
    expect(result.statusCode).toBe(403);
    for (const role of ['anon', 'authenticated']) {
      const [privilege] =
        await sql`select has_table_privilege(${role}, 'public.attendance_announcements', 'SELECT') as allowed`;
      expect(privilege.allowed).toBe(false);
    }
  });
  it('rejects malformed messages and previews that are old, rescheduled or cancelled', async () => {
    for (const body of [
      { subject: '', message: 'x', locale: 'en', audience: ['going'] },
      { subject: 'x', message: 'x', locale: 'en', audience: ['cancelled'] },
    ])
      expect((await request('preview', body)).statusCode).toBe(400);
    const old = await preview();
    await sql`update attendance_announcements set created_at = now() - interval '16 minutes' where id = ${old.id}`;
    expect((await request(`${old.id}/send`)).statusCode).toBe(409);
    const stale = await preview();
    await sql`update attendance_occurrences set starts_at = starts_at + interval '1 hour', ends_at = ends_at + interval '1 hour' where id = ${occurrence}`;
    expect((await request(`${stale.id}/send`)).statusCode).toBe(409);
    const cancelled = await preview();
    await sql`update attendance_occurrences set status = 'cancelled' where id = ${occurrence}`;
    expect((await request(`${cancelled.id}/send`)).statusCode).toBe(409);
    expect(
      await sql`select id from notifications where attendance_occurrence_id = ${occurrence} and type = 'attendance_announcement'`,
    ).toHaveLength(0);
  });
  it('excludes cancelled recipients at send time and invalidates queued messages on event changes', async () => {
    const draft = await preview(['maybe']);
    await sql`update attendance_registrations set rsvp_status = 'cancelled' where occurrence_id = ${occurrence} and rsvp_status = 'maybe'`;
    expect((await request(`${draft.id}/send`)).json().recipientCount).toBe(0);
    const next = await preview(['going']);
    await request(`${next.id}/send`);
    await sql`update attendance_occurrences set starts_at = starts_at + interval '1 hour', ends_at = ends_at + interval '1 hour' where id = ${occurrence}`;
    expect(
      await sql`select id from notifications where attendance_occurrence_id = ${occurrence} and type = 'attendance_announcement' and status = 'scheduled'`,
    ).toHaveLength(0);
  });
  it('caps operational broadcasts per event while permitting idempotent retries', async () => {
    let first = '';
    for (let i = 0; i < 5; i++) {
      const draft = await preview();
      if (!i) first = draft.id;
      expect((await request(`${draft.id}/send`)).statusCode).toBe(200);
    }
    const extra = await preview();
    expect((await request(`${extra.id}/send`)).statusCode).toBe(429);
    expect((await request(`${first}/send`)).json().duplicate).toBe(true);
  });
});
