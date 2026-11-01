import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { TransactionSql } from 'postgres';
import { sql } from '../src/db';
import {
  cleanupFixture,
  closeApp,
  createQueue,
  createUser,
  login,
} from './helpers';

const ids = { orgIds: [] as string[], queueIds: [] as string[], userIds: [] as string[] };

/**
 * G8: `unlisted` means "not listed", not "private". A direct-link queue stays
 * readable by its link while active; only browse/search/SEO filters hide it.
 * G9: the short `public_code` is an alias for the same page, not a permission.
 *
 * These tests switch the DB session to `anon` so they exercise the actual RLS
 * policy rather than a service-role query that bypasses it.
 */
describe('queue visibility and short public alias', () => {
  let activeQueue = '';
  let pausedQueue = '';
  let publicCode = '';

  beforeAll(async () => {
    const owner = await createUser(`visibility-${Date.now()}@attndio.test`, { isOwner: true });
    ids.userIds.push(owner.id);
    await login(owner.email);
    activeQueue = (await createQueue(null, owner.id, { name: 'Direct link active' })).id;
    pausedQueue = (
      await createQueue(null, owner.id, { name: 'Direct link paused', status: 'paused' })
    ).id;
    ids.queueIds.push(activeQueue, pausedQueue);
    const [row] = await sql`select public_code from queues where id = ${activeQueue}`;
    publicCode = row.public_code as string;
  });

  afterAll(async () => {
    await cleanupFixture(ids);
    await closeApp();
  });

  async function asAnon<T>(query: (tx: TransactionSql) => Promise<T>): Promise<T> {
    return sql.begin(async (tx) => {
      await tx`set local role anon`;
      return query(tx);
    }) as Promise<T>;
  }

  it('generates a stable short alias on insert', async () => {
    expect(publicCode).toMatch(/^q-[0-9a-f]{12}$/);
    const [row] = await sql`select public_code from queues where id = ${activeQueue}`;
    expect(row.public_code).toBe(publicCode);

    // The alias is part of the content view, so the client can resolve it.
    const [viewRow] = await sql`
      select public_code from queues_with_content where id = ${activeQueue}`;
    expect(viewRow.public_code).toBe(publicCode);
  });

  it('keeps an unlisted active queue readable by id and by alias for anonymous visitors', async () => {
    const byId = await asAnon((tx) => tx`
      select id from queues_with_content where id = ${activeQueue}`);
    expect(byId.length).toBe(1);

    const byCode = await asAnon((tx) => tx`
      select id from queues_with_content where public_code = ${publicCode}`);
    expect(byCode).toEqual([{ id: activeQueue }]);
  });

  it('does not expose a non-active queue to anonymous visitors', async () => {
    const byId = await asAnon((tx) => tx`
      select id from queues_with_content where id = ${pausedQueue}`);
    expect(byId).toEqual([]);
  });

  it('refuses to change an alias once created', async () => {
    await expect(
      sql`update queues set public_code = 'q-000000000000' where id = ${activeQueue}`,
    ).rejects.toThrow(/queue_public_code_immutable/);
  });
});
