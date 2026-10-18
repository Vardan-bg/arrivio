// Read-only local schema inventory. Contains schema metadata, never customer rows.
import postgres from 'postgres';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

const url = process.env.DATABASE_URL || 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
if (!['127.0.0.1', 'localhost', '[::1]'].includes(new URL(url).hostname)) {
  throw new Error('Tenant audit inventory requires local Postgres');
}
const db = postgres(url, { max: 1 });
try {
  const relations = await db`
    select n.nspname as schema, c.relname as name, c.relkind as kind,
      c.relrowsecurity as rls, c.relforcerowsecurity as force_rls,
      c.reloptions as options, pg_get_userbyid(c.relowner) as owner,
      c.relacl::text as grants,
      case when c.relkind='v' then pg_get_viewdef(c.oid,true) end as view_definition,
      (select json_agg(json_build_object('role',r.rolname,
        'select',has_table_privilege(r.oid,c.oid,'SELECT'),
        'insert',has_table_privilege(r.oid,c.oid,'INSERT'),
        'update',has_table_privilege(r.oid,c.oid,'UPDATE'),
        'delete',has_table_privilege(r.oid,c.oid,'DELETE')))
        from pg_roles r where r.rolname in ('anon','authenticated','service_role')) as effective_grants,
      (select json_agg(json_build_object('name', a.attname, 'type',
        format_type(a.atttypid,a.atttypmod), 'grants', a.attacl::text) order by a.attnum)
        from pg_attribute a where a.attrelid=c.oid and a.attnum>0 and not a.attisdropped) as columns
    from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname in ('public','storage') and c.relkind in ('r','p','v','m')
    order by n.nspname,c.relname`;
  const policies = await db`
    select schemaname,tablename,policyname,permissive,roles,cmd,qual,with_check
    from pg_policies where schemaname in ('public','storage')
    order by schemaname,tablename,policyname`;
  const functions = await db`
    select p.proname as name, pg_get_function_identity_arguments(p.oid) as arguments,
      p.prosecdef as security_definer, p.proconfig as settings, p.proacl::text as grants,
      has_function_privilege('anon',p.oid,'EXECUTE') as anon_execute,
      has_function_privilege('authenticated',p.oid,'EXECUTE') as authenticated_execute,
      pg_get_functiondef(p.oid) as definition
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.prokind='f' order by p.proname,p.oid`;
  const defaults = await db`
    select defaclrole::regrole::text as owner, defaclnamespace::regnamespace::text as schema,
      defaclobjtype as kind, defaclacl::text as grants from pg_default_acl`;
  const roles = await db`
    select rolname,rolsuper,rolbypassrls,rolinherit from pg_roles
    where rolname in ('anon','authenticated','service_role','postgres')`;
  const memberships = await db`
    select roleid::regrole::text as role,member::regrole::text as member,admin_option
    from pg_auth_members order by roleid::regrole::text,member::regrole::text`;
  const constraints = await db`
    select conrelid::regclass::text as relation,conname,pg_get_constraintdef(oid) as definition
    from pg_constraint where connamespace='public'::regnamespace order by conrelid::regclass::text,conname`;
  const output = resolve(process.argv[2] || '../.tmp/tenant-audit-inventory.json');
  await mkdir(dirname(output), { recursive: true });
  await writeFile(
    output,
    JSON.stringify(
      { relations, policies, functions, defaults, roles, memberships, constraints },
      null,
      2,
    ) + '\n',
  );
  console.log(
    `Inventoried ${relations.length} relations, ${policies.length} policies, ${functions.length} functions: ${output}`,
  );
} finally {
  await db.end();
}
