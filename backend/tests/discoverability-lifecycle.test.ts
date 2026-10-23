import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from '../src/db';
import {
  auth,
  cleanupFixture,
  closeApp,
  createOrg,
  createQueue,
  createUser,
  getApp,
} from './helpers';

const ids = { userIds: [] as string[], orgIds: [] as string[], queueIds: [] as string[] };
let queueId = '',
  occurrenceId = '',
  ownerToken = '';
const start = new Date(Date.now() + 7 * 86_400_000).toISOString();
const moved = new Date(Date.now() + 8 * 86_400_000).toISOString();

beforeAll(async () => {
  const owner = await createUser(`geo-lifecycle-${Date.now()}@attndio.test`, { isOwner: true });
  ids.userIds.push(owner.id);
  ownerToken = owner.token;
  const org = await createOrg(ownerToken, 'Discoverability lifecycle');
  ids.orgIds.push(org);
  await sql`update organizations set status='confirmed' where id=${org}`;
  const queue = await createQueue(org, owner.id, { mode: 'attendance', name: 'Public workshop' });
  queueId = queue.id;
  ids.queueIds.push(queueId);
  await sql`update queues set visibility='listed' where id=${queueId}`;
  await sql`update queue_translations set address='Original venue', city='Yerevan' where queue_id=${queueId} and locale='en'`;
  const [row] =
    await sql`insert into attendance_occurrences(queue_id,starts_at,ends_at,timezone) values (${queueId},${start},${new Date(Date.parse(start) + 3_600_000).toISOString()},'Asia/Yerevan') returning id`;
  occurrenceId = row.id;
});
afterAll(async () => {
  await cleanupFixture(ids);
  await closeApp();
});

describe('public event lifecycle', () => {
  it('captures the previous date in the same transaction as a reschedule', async () => {
    const app = await getApp();
    const response = await app.inject({
      method: 'PATCH',
      url: `/api/attendance/occurrences/${occurrenceId}`,
      headers: auth(ownerToken),
      payload: { startsAt: moved, endsAt: new Date(Date.parse(moved) + 3_600_000).toISOString() },
    });
    expect(response.statusCode, response.body).toBe(200);
    const [row] =
      await sql`select previous_starts_at from attendance_occurrences where id=${occurrenceId}`;
    expect(new Date(row.previous_starts_at).toISOString()).toBe(start);
  });

  it('freezes the public venue on cancellation, and a later edit cannot rewrite it', async () => {
    const app = await getApp();
    const response = await app.inject({
      method: 'POST',
      url: `/api/attendance/occurrences/${occurrenceId}/cancel`,
      headers: auth(ownerToken),
    });
    expect(response.statusCode, response.body).toBe(200);
    await sql`update queue_translations set address='New venue' where queue_id=${queueId} and locale='en'`;
    const [row] =
      await sql`select cancelled_at,cancelled_venue from attendance_occurrences where id=${occurrenceId}`;
    expect(row.cancelled_at).toBeTruthy();
    expect(
      row.cancelled_venue.translations.find((text: { locale: string }) => text.locale === 'en')
        .address,
    ).toBe('Original venue');
    expect(JSON.stringify(row.cancelled_venue)).not.toMatch(/owner_id|email|token|registrations/);
    const publicPage = await app.inject({
      method: 'GET',
      url: `/api/attendance/occurrences/${occurrenceId}?locale=en`,
    });
    expect(publicPage.statusCode).toBe(200);
    expect(publicPage.json().occurrence.address).toBe('Original venue');
  });

  it('lets anonymous readers see public cancellation, but hides it when the parent becomes unlisted', async () => {
    const read = () =>
      sql.begin(async (tx) => {
        await tx`set local role anon`;
        return tx`select id from attendance_occurrences where id=${occurrenceId}`;
      });
    expect(await read()).toHaveLength(1);
    await sql`update queues set visibility='unlisted' where id=${queueId}`;
    expect(await read()).toHaveLength(0);
  });
});
