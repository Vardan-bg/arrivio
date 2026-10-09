import { describe, expect, it } from 'vitest';

import { sql } from '../src/db';

/**
 * Guards for RLS narrowing and policy shape:
 *  - 20260816140000_narrow_rls_read_leaks.sql (own-row reads)
 *  - 20260903000000_queue_insert_owner_role.sql (owner-role insert)
 *  - 20261012000000_rls_initplan_auth_calls.sql ((select auth.uid()) hoisting)
 *  - 20261013000000_merge_permissive_policies.sql (one policy per role+action)
 * These check policy/function shape directly so a re-broadening gets caught.
 */
describe('rls narrowing', () => {
  it('profiles select policy is scoped to the own row (or admin)', async () => {
    const rows = await sql`select qual from pg_policies
      where schemaname = 'public' and tablename = 'profiles' and cmd = 'SELECT'`;
    const quals = rows.map((r) => r.qual as string).join(' | ');
    // Scoped to the own row. auth.uid() is wrapped in a scalar subquery so it
    // is evaluated once per query (migration 20261012000000_rls_initplan_auth_calls).
    expect(quals).toMatch(/SELECT auth\.uid\(\)(?: AS uid)?\) = id/);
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

  it('no table has multiple permissive policies for the same role and action', async () => {
    const rows = await sql`select tablename, cmd, roles::text as roles, count(*)::int as c
      from pg_policies
      where schemaname = 'public' and permissive = 'PERMISSIVE'
      group by tablename, cmd, roles
      having count(*) > 1`;
    expect(rows).toEqual([]);
  });

  it('tickets select keeps every merged access clause', async () => {
    const rows = await sql`select qual from pg_policies
      where schemaname = 'public' and tablename = 'tickets' and cmd = 'SELECT'`;
    expect(rows.length).toBe(1);
    const qual = String(rows[0]?.qual ?? '');
    expect(qual).toContain('is_queue_staff');
    expect(qual).toContain('any_queue_access');
    expect(qual).toContain('queue_monitors');
  });

  it('queue assignments select keeps signed-in, owner and monitor access', async () => {
    const rows = await sql`select qual from pg_policies
      where schemaname = 'public' and tablename = 'queue_assignments' and cmd = 'SELECT'`;
    expect(rows.length).toBe(1);
    const qual = String(rows[0]?.qual ?? '');
    expect(qual).toContain('IS NOT NULL');
    expect(qual).toContain('is_queue_owner');
    expect(qual).toContain('queue_monitors');
  });

  it('queue monitors select keeps operator and own-email access', async () => {
    const rows = await sql`select qual from pg_policies
      where schemaname = 'public' and tablename = 'queue_monitors' and cmd = 'SELECT'`;
    expect(rows.length).toBe(1);
    const qual = String(rows[0]?.qual ?? '');
    expect(qual).toContain('queue_operators');
    expect(qual).toContain('profiles.email');
  });
});
