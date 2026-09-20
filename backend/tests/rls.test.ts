import { describe, expect, it } from 'vitest';

import { sql } from '../src/db';

/**
 * Guards for RLS narrowing (migration 20260816140000_narrow_rls_read_leaks.sql).
 * These check policy/function shape directly so a re-broadening gets caught.
 */
describe('rls narrowing', () => {
  it('profiles select policy is scoped to the own row (or admin)', async () => {
    const rows = await sql`select qual from pg_policies
      where schemaname = 'public' and tablename = 'profiles' and cmd = 'SELECT'`;
    const quals = rows.map((r) => r.qual as string).join(' | ');
    expect(quals).toContain('auth.uid() = id');
  });

  it('any_queue_access no longer grants ticket holders full queue reads', async () => {
    const rows = await sql`select pg_get_functiondef(oid) as def from pg_proc where proname = 'any_queue_access'`;
    const def = (rows[0]?.def as string | undefined) ?? '';
    expect(def).toContain('is_queue_owner');
    expect(def).toContain('queue_monitors');
    expect(def).not.toContain('from tickets');
    expect(def).not.toContain('user_id = auth.uid()');
  });

  it('queue insert requires the owner role, not just authentication', async () => {
    const rows = await sql`select policyname, with_check from pg_policies
      where schemaname = 'public' and tablename = 'queues' and cmd = 'INSERT'`;
    expect(rows.length).toBe(1);
    const check = String(rows[0].with_check ?? '');
    // Reverting to the G1 policy (any authenticated user) must fail this test.
    expect(String(rows[0].policyname)).toBe('queues_insert_owner_role');
    expect(check).toContain('is_queue_owner');
  });
});