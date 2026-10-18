import { describe, expect, it } from 'vitest';
import { sql } from '../src/db';
import { tenantContract as contract } from './fixtures/tenant-contract';

describe('tenant exposure catalog', () => {
  it('classifies every public relation and enforces RLS / invoker views', async () => {
    const rows = await sql<
      { name: string; kind: string; rls: boolean; options: string[] | null }[]
    >`
      select c.relname as name,c.relkind as kind,c.relrowsecurity as rls,c.reloptions as options
      from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='public' and c.relkind in ('r','p','v','m')`;
    const expected = [
      ...contract.backendOnly,
      ...contract.publicMetadata,
      ...contract.scoped,
      ...contract.views,
    ];
    expect(rows.map((r) => r.name).sort()).toEqual(expected.sort());
    for (const row of rows) {
      if (row.kind === 'v') expect(row.options, row.name).toContain('security_invoker=true');
      else expect(row.rls, row.name).toBe(true);
    }
  });

  it('keeps backend-only relations inaccessible to PostgREST roles, even with table grants', async () => {
    const policies = await sql`select tablename,policyname from pg_policies
      where schemaname='public' and tablename in ${sql(contract.backendOnly)}`;
    expect(policies).toEqual([]);
  });

  it('classifies every function and limits effective client EXECUTE privileges', async () => {
    const rows = await sql<
      {
        name: string;
        anon: boolean;
        authenticated: boolean;
        definer: boolean;
        settings: string[] | null;
      }[]
    >`
      select p.proname as name,p.prosecdef as definer,p.proconfig as settings,
        has_function_privilege('anon',p.oid,'EXECUTE') as anon,
        has_function_privilege('authenticated',p.oid,'EXECUTE') as authenticated
      from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prokind='f'`;
    expect(rows.map((r) => r.name).sort()).toEqual(
      [
        ...contract.clientFunctions,
        ...contract.backendFunctions,
        ...contract.triggerFunctions,
      ].sort(),
    );
    for (const row of rows) {
      const client = contract.clientFunctions.includes(row.name);
      expect(row.anon, `anon EXECUTE ${row.name}`).toBe(client);
      expect(row.authenticated, `authenticated EXECUTE ${row.name}`).toBe(client);
      if (client && row.definer)
        expect(
          row.settings?.some((s) => s.startsWith('search_path=')),
          row.name,
        ).toBe(true);
    }
  });

  it('keeps trusted booking execution and prevents default exposure of new functions', async () => {
    const [trusted] =
      await sql`select has_function_privilege('service_role','public.get_next_ticket_number(uuid)','EXECUTE') as allowed`;
    expect(trusted.allowed).toBe(true);
    // Roll back the probe regardless of assertion outcome; no new catalog object remains.
    const rollback = new Error('rollback catalog probe');
    let clients: unknown;
    await expect(
      sql.begin(async (tx) => {
        await tx`create function public.tenant_catalog_probe() returns boolean language sql as 'select true'`;
        clients =
          await tx`select has_function_privilege('anon','public.tenant_catalog_probe()','EXECUTE') as anon,
        has_function_privilege('authenticated','public.tenant_catalog_probe()','EXECUTE') as authenticated`;
        throw rollback;
      }),
    ).rejects.toThrow(rollback.message);
    expect(clients).toEqual([{ anon: false, authenticated: false }]);
  });

  it('permits Storage writes only through the classified cover-folder policies', async () => {
    const policies =
      await sql`select tablename,policyname,cmd from pg_policies where schemaname='storage' order by policyname`;
    expect(policies).toEqual([
      { tablename: 'objects', policyname: 'locales public read', cmd: 'SELECT' },
      { tablename: 'objects', policyname: 'queue covers delete own folder', cmd: 'DELETE' },
      { tablename: 'objects', policyname: 'queue covers insert own folder', cmd: 'INSERT' },
      { tablename: 'objects', policyname: 'queue covers public read', cmd: 'SELECT' },
      { tablename: 'objects', policyname: 'queue covers update own folder', cmd: 'UPDATE' },
    ]);
    expect(
      await sql`select relname from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='storage' and c.relkind in ('r','p') and not c.relrowsecurity`,
    ).toEqual([]);
  });
});
