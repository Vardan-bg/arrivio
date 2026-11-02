import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { sql } from '../src/db';
import { auth, cleanupFixture, closeApp, createQueue, createUser, getApp } from './helpers';

const ids = { orgIds: [] as string[], queueIds: [] as string[], userIds: [] as string[] };

type ImportPreviewBody = {
  counts: {
    total: number;
    created: number;
    updated: number;
    skipped: number;
    invalid: number;
    duplicates: number;
    waitlisted: number;
    recipients: number;
  };
  sample: { line: number; status: string; warnings: string[]; updateFields: string[] }[];
  mapping: Record<string, string>;
  goingCount: number;
  projectedGoingCount: number;
};

describe('attendance CSV import', () => {
  let ownerToken = '';
  let otherToken = '';
  let queueId = '';
  let occurrenceId = '';
  let firstBatchId = '';
  let pastOccurrenceId = '';

  const post = async (path: string, token: string, body: Record<string, unknown>) => {
    const response = await (await getApp()).inject({
      method: 'POST',
      url: path,
      headers: auth(token),
      payload: body,
    });
    return response;
  };

  const preview = async (csvText: string, extra: Record<string, unknown> = {}) => {
    const response = await post(`/api/attendance/occurrences/${occurrenceId}/imports/preview`, ownerToken, {
      csvText,
      ...extra,
    });
    expect(response.statusCode, response.body).toBe(200);
    return response.json() as ImportPreviewBody;
  };

  beforeAll(async () => {
    const suffix = Date.now();
    const owner = await createUser(`attendance-import-${suffix}@attndio.test`, { isOwner: true });
    const other = await createUser(`attendance-import-other-${suffix}@attndio.test`, { isOwner: true });
    ids.userIds.push(owner.id, other.id);
    ownerToken = owner.token;
    otherToken = other.token;
    const queue = await createQueue(null, owner.id, {
      mode: 'attendance',
      name: 'Import workshop',
    });
    queueId = queue.id;
    ids.queueIds.push(queue.id);
    const now = Date.now();
    const [occurrence] = await sql<{ id: string }[]>`
      insert into attendance_occurrences (queue_id, starts_at, ends_at, status, capacity)
      values (${queueId}, ${new Date(now + 86400000).toISOString()},
        ${new Date(now + 90000000).toISOString()}, 'active', 2)
      returning id`;
    occurrenceId = occurrence.id;
    const [past] = await sql<{ id: string }[]>`
      insert into attendance_occurrences (queue_id, starts_at, ends_at, status, capacity)
      values (${queueId}, ${new Date(now - 2 * 86400000).toISOString()},
        ${new Date(now - 86400000).toISOString()}, 'active', null)
      returning id`;
    pastOccurrenceId = past.id;
  });

  afterAll(async () => {
    await cleanupFixture(ids);
    await closeApp();
  });

  it('previews mapping, invalid rows, in-file duplicates and capacity', async () => {
    const result = await preview(
      [
        'Full Name,Email,Phone,Language,RSVP',
        'Alice,alice@import.test,+1 555 0100,es,going',
        'Bob,bob@import.test,,en,maybe',
        'Alice Duplicate,alice@import.test,,en,going',
        'Bad,bad-email,,en,going',
      ].join('\n'),
    );
    expect(result.mapping).toEqual({
      full_name: 'Full Name',
      email: 'Email',
      phone: 'Phone',
      locale: 'Language',
      rsvp_status: 'RSVP',
    });
    expect(result.counts).toMatchObject({
      total: 4,
      created: 2,
      updated: 0,
      skipped: 1,
      invalid: 1,
      duplicates: 1,
      waitlisted: 0,
      recipients: 2,
    });
    expect(result.goingCount).toBe(0);
    expect(result.projectedGoingCount).toBe(1);
    expect(result.sample.map((row) => row.line)).toEqual([2, 3, 4, 5]);
  });

  it('commits the import without sending anything', async () => {
    const response = await post(`/api/attendance/occurrences/${occurrenceId}/imports`, ownerToken, {
      csvText: [
        'Full Name,Email,Phone,Language,RSVP',
        'Alice,alice@import.test,+1 555 0100,es,going',
        'Bob,bob@import.test,,en,maybe',
        'Alice Duplicate,alice@import.test,,en,going',
        'Bad,bad-email,,en,going',
      ].join('\n'),
      sourceName: 'guests.csv',
    });
    expect(response.statusCode, response.body).toBe(200);
    const result = response.json() as {
      batchId: string;
      counts: ImportPreviewBody['counts'];
      recipients: number;
    };
    firstBatchId = result.batchId;
    expect(result.counts).toMatchObject({ created: 2, invalid: 1, skipped: 1, recipients: 2 });

    const rosterResponse = await (await getApp()).inject({
      method: 'GET',
      url: `/api/attendance/occurrences/${occurrenceId}/roster`,
      headers: auth(ownerToken),
    });
    expect(rosterResponse.statusCode, rosterResponse.body).toBe(200);
    const roster = rosterResponse.json() as {
      registrations: { guestEmail: string; rsvpStatus: string; guestPhone: string | null }[];
      counts: { going: number; maybe: number };
    };
    expect(roster.counts).toMatchObject({ going: 1, maybe: 1 });
    expect(roster.registrations.map((entry) => entry.guestEmail).sort()).toEqual([
      'alice@import.test',
      'bob@import.test',
    ]);

    const [stored] = await sql<
      { suppress_delivery: boolean; import_batch_id: string; guestLocale: string }[]
    >`
      select suppress_delivery, import_batch_id, guest_locale as "guestLocale"
      from attendance_registrations where occurrence_id = ${occurrenceId} and guest_email = ${'alice@import.test'}`;
    expect(stored.suppress_delivery).toBe(true);
    expect(stored.import_batch_id).toBe(firstBatchId);
    expect(stored.guestLocale).toBe('es');

    const [notificationCount] = await sql<{ count: number }[]>`
      select count(*)::int as count from notifications where attendance_occurrence_id = ${occurrenceId}`;
    expect(notificationCount.count).toBe(0);

    const [batch] = await sql<{ counts: string; source_name: string }[]>`
      select counts, source_name from attendance_import_batches where id = ${firstBatchId}`;
    expect(batch.source_name).toBe('guests.csv');
    expect(JSON.parse(batch.counts)).toMatchObject({ created: 2, invalid: 1, skipped: 1 });
  });

  it('turns going over capacity into waitlisted rows', async () => {
    const csv = [
      'Name,Email,RSVP',
      'Cara,cara@import.test,going',
      'Dan,dan@import.test,going',
      'Eve,eve@import.test,maybe',
    ].join('\n');
    const dryRun = await preview(csv, { defaultRsvpStatus: 'maybe' });
    expect(dryRun.counts).toMatchObject({ created: 3, waitlisted: 1 });
    const response = await post(`/api/attendance/occurrences/${occurrenceId}/imports`, ownerToken, {
      csvText: csv,
    });
    expect(response.statusCode, response.body).toBe(200);
    const result = response.json() as { counts: ImportPreviewBody['counts'] };
    expect(result.counts).toMatchObject({ created: 3, waitlisted: 1 });

    const rows = await sql<{ guest_email: string; rsvp_status: string }[]>`
      select guest_email, rsvp_status from attendance_registrations
      where occurrence_id = ${occurrenceId} order by guest_email`;
    expect(rows.map((row) => [row.guest_email, row.rsvp_status])).toEqual([
      ['alice@import.test', 'going'],
      ['bob@import.test', 'maybe'],
      ['cara@import.test', 'going'],
      ['dan@import.test', 'waitlisted'],
      ['eve@import.test', 'maybe'],
    ]);
  });

  it('only fills empty duplicate fields and never overwrites or re-rosters', async () => {
    const csv = [
      'Name,Email,Phone,City,RSVP',
      'Alice Renamed,alice@import.test,+1 555 0199,Yerevan,waitlisted',
    ].join('\n');
    const dryRun = await preview(csv, { duplicatePolicy: 'update' });
    expect(dryRun.counts).toMatchObject({ duplicates: 1, updated: 1, created: 0 });
    expect(dryRun.sample[0].updateFields).toEqual(['city']);

    const response = await post(`/api/attendance/occurrences/${occurrenceId}/imports`, ownerToken, {
      csvText: csv,
      duplicatePolicy: 'update',
    });
    expect(response.statusCode, response.body).toBe(200);
    const result = response.json() as { counts: ImportPreviewBody['counts'] };
    expect(result.counts).toMatchObject({ updated: 1, created: 0 });

    const [stored] = await sql<
      {
        guest_name: string;
        guest_phone: string;
        city: string;
        rsvp_status: string;
        attendance_status: string;
      }[]
    >`select guest_name, guest_phone, city, rsvp_status, attendance_status
      from attendance_registrations where occurrence_id = ${occurrenceId}
        and guest_email = ${'alice@import.test'}`;
    expect(stored).toMatchObject({
      guest_name: 'Alice',
      guest_phone: '+1 555 0100',
      city: 'Yerevan',
      rsvp_status: 'going',
      attendance_status: 'not_checked_in',
    });
  });

  it('sends explicit invitations once and keeps the batch audit', async () => {
    const first = await post(`/api/attendance/imports/${firstBatchId}/invitations`, ownerToken, {});
    expect(first.statusCode, first.body).toBe(200);
    expect(first.json()).toMatchObject({ queued: 2, eligible: 2, alreadyInvited: 0 });

    const invitations = await sql<{ recipient_email: string; type: string; status: string }[]>`
      select recipient_email, type, status from notifications
      where attendance_occurrence_id = ${occurrenceId} and type = 'attendance_import_invite'
      order by recipient_email`;
    expect(invitations.map((row) => row.recipient_email)).toEqual([
      'alice@import.test',
      'bob@import.test',
    ]);
    expect(invitations.every((row) => row.status === 'scheduled')).toBe(true);

    const second = await post(`/api/attendance/imports/${firstBatchId}/invitations`, ownerToken, {});
    expect(second.statusCode, second.body).toBe(200);
    expect(second.json()).toMatchObject({ queued: 0, alreadyInvited: 2 });

    const [batch] = await sql<{ invitation_count: number; invited_at: string | null }[]>`
      select invitation_count, invited_at from attendance_import_batches where id = ${firstBatchId}`;
    expect(batch.invitation_count).toBe(2);
    expect(batch.invited_at).not.toBeNull();
  });

  it('refuses another account and an ended date', async () => {
    const csv = 'Name,Email\nAlice,alice@import.test\n';
    const forbidden = await post(
      `/api/attendance/occurrences/${occurrenceId}/imports/preview`,
      otherToken,
      { csvText: csv },
    );
    expect(forbidden.statusCode).toBe(403);

    const closed = await post(
      `/api/attendance/occurrences/${pastOccurrenceId}/imports/preview`,
      ownerToken,
      { csvText: csv },
    );
    expect(closed.statusCode).toBe(409);
  });
});
