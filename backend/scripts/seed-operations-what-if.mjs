/** Additive, local-only What-if fixtures. Existing queues and their history stay intact. */
import { readFileSync } from 'node:fs';
import postgres from 'postgres';
import bcrypt from 'bcryptjs';
import { whatIfFixtures, largeOperationsDefinition } from './lib/operations-what-if-data.mjs';
import { unbalancedDefinitions } from './lib/operations-unbalanced-data.mjs';
import { workloadDefinition } from './lib/operations-workload-data.mjs';

const env = readFileSync(new URL('../.env.local', import.meta.url), 'utf8');
const connection = env
  .match(/^DATABASE_URL=(.*)$/m)?.[1]
  .trim()
  .replace(/^["']|["']$/g, '');
if (
  !connection ||
  !['localhost', '127.0.0.1', '[::1]'].includes(new URL(connection).hostname) ||
  new URL(connection).port !== '54322'
)
  throw new Error(
    'What-if fixtures require backend/.env.local pointing to local Docker PostgreSQL :54322',
  );
const large = process.argv.includes('--large');
const unbalanced = process.argv.includes('--unbalanced');
const workload = process.argv.includes('--workload');
const args = process.argv
  .slice(2)
  .filter((arg) => !['--large', '--unbalanced', '--workload'].includes(arg));
const requestedDate = args[0];
if (args.length > 1 || [large, unbalanced, workload].filter(Boolean).length > 1)
  throw new Error(
    'Usage: node backend/scripts/seed-operations-what-if.mjs [YYYY-MM-DD] [--large | --unbalanced | --workload]',
  );
const db = postgres(connection, { max: 1, onnotice: () => {} });
const passwordHash = bcrypt.hashSync('testpass123', 10);

try {
  const result = await db.begin(async (tx) => {
    // Same lock as the original demo seeder; never race its org-wide reset.
    await tx`select pg_advisory_xact_lock(hashtextextended('operations-demo-seed',0))`;
    const [owner] =
      await tx`select p.id,o.id org_id from profiles p join organizations o on o.owner_id=p.id where p.email='operations-owner@seed.arrivio.test' and p.is_queue_owner`;
    if (!owner)
      throw new Error('Create the original Operations Demo owner before adding What-if fixtures');
    const [clock] =
      await tx`select clock_timestamp() now, (select started_at from operations_history_epoch) epoch,
      to_char((current_timestamp at time zone 'Asia/Yerevan')::date - case when (current_timestamp at time zone 'Asia/Yerevan')::time < time '17:00' then 1 else 0 end,'YYYY-MM-DD') date`;
    const date = requestedDate ?? clock.date;
    const fixtures = whatIfFixtures(
      date,
      owner.org_id,
      workload
        ? [workloadDefinition]
        : unbalanced
          ? unbalancedDefinitions
          : large
            ? [largeOperationsDefinition]
            : undefined,
    );
    if (Date.parse(fixtures[0].model.coverageStart) < new Date(clock.epoch).getTime())
      throw new Error(
        'Fixture day begins before local history recording; choose a later completed day',
      );
    if (Date.parse(`${date}T17:00:00+04:00`) > new Date(clock.now).getTime())
      throw new Error(
        'Choose a completed operating day; synthetic service facts must not be in the future',
      );
    const queueIds = fixtures.map((row) => row.id);
    const existing =
      await tx`select id,owner_id,organization_id from queues where id in ${tx(queueIds)}`;
    if (existing.some((row) => row.owner_id !== owner.id || row.organization_id !== owner.org_id))
      throw new Error('A reserved fixture queue ID belongs to another owner');
    if (existing.length && existing.length !== fixtures.length)
      throw new Error('Partial fixture set found; refusing to overwrite existing queues');
    if (existing.length)
      return {
        created: false,
        message: 'Requested fixtures already exist; left unchanged.',
        queues: existing.map((row) => row.id),
      };

    const fingerprint = async () =>
      (
        await tx`select
      (select md5(coalesce(jsonb_agg(to_jsonb(t) order by id)::text,'[]')) from tickets t where queue_id in (select id from queues where organization_id=${owner.org_id} and id not in ${tx(queueIds)})) tickets,
      (select md5(coalesce(jsonb_agg(to_jsonb(e) order by id)::text,'[]')) from operations_ticket_events e where queue_id in (select id from queues where organization_id=${owner.org_id} and id not in ${tx(queueIds)})) events,
      (select md5(coalesce(jsonb_agg(to_jsonb(s) order by id)::text,'[]')) from operations_service_sessions s where queue_id in (select id from queues where organization_id=${owner.org_id} and id not in ${tx(queueIds)})) sessions`
      )[0];
    const before = await fingerprint();
    async function user(id, email, name, isOperator) {
      const rows = await tx`select id,email from auth.users where id=${id} or email=${email}`;
      if (rows.some((row) => row.id !== id || row.email !== email))
        throw new Error(`Reserved fixture identity is occupied: ${email}`);
      if (rows.length) return;
      await tx`insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,
        confirmation_token,recovery_token,email_change,email_change_token_new,raw_app_meta_data,raw_user_meta_data,is_sso_user,is_anonymous,created_at,updated_at)
        values('00000000-0000-0000-0000-000000000000',${id},'authenticated','authenticated',${email},${passwordHash},now(),
        '','','','',${tx.json({ provider: 'email', providers: ['email'] })},${tx.json({ first_name: name, email_verified: true })},false,false,now(),now())`;
      await tx`update profiles set first_name=${name},last_name='',locale='en',is_operator=${isOperator} where id=${id}`;
    }

    for (const fixture of fixtures) {
      const model = fixture.model;
      const queueConfig = model.config.find((row) => row.kind === 'queue');
      for (const operator of fixture.operators)
        await user(operator.id, operator.email, operator.name, true);
      await tx`insert into queues(id,organization_id,owner_id,status,mode,visibility,timezone,slot_duration,working_hours,default_locale)
        values(${fixture.id},${owner.org_id},${owner.id},'paused','booking','unlisted','Asia/Yerevan',${fixture.minutes},${tx.json(queueConfig.data.working_hours)},'en')`;
      await tx`insert into queue_translations(queue_id,locale,name,description,updated_by)
        values(${fixture.id},'en',${fixture.name},${fixture.description},${owner.id})`;
      for (const category of fixture.categories) {
        const operatorCount = model.eligibility.filter(
          (row) => row.assignment_id === category.id,
        ).length;
        await tx`insert into queue_assignments(id,queue_id,name,operator_count) values(${category.id},${fixture.id},${category.name},${operatorCount})`;
      }
      for (const row of model.config.filter((row) => row.kind === 'membership'))
        await tx`insert into queue_operators(id,queue_id,operator_id,status) values(${row.entity_id},${fixture.id},${row.data.operator_id},'active')`;
      for (const row of model.eligibility.filter((e) => e.effective_to === null))
        await tx`insert into operator_assignments(queue_id,operator_id,assignment_id) values(${fixture.id},${row.operator_id},${row.assignment_id})`;
      // Booking activation requires a staffed leaf service, just like the real wizard.
      await tx`update queues set status='active' where id=${fixture.id}`;
      // Replace only the new fixture's trigger-generated observations with its labeled synthetic history.
      const entityIds = model.config.map((row) => row.entity_id);
      await tx`delete from operations_config where org_id=${owner.org_id} and entity_id in ${tx(entityIds)}`;
      for (const row of model.config)
        await tx`insert into operations_config(org_id,kind,entity_id,effective_from,effective_to,data)
        values(${owner.org_id},${row.kind},${row.entity_id},${row.effective_from},${row.effective_to},${tx.json(row.data)})`;
      const operatorIds = fixture.operators.map((row) => row.id);
      await tx`delete from operations_eligibility where org_id=${owner.org_id} and operator_id in ${tx(operatorIds)}`;
      for (const row of model.eligibility)
        await tx`insert into operations_eligibility(org_id,operator_id,assignment_id,effective_from,effective_to)
        values(${owner.org_id},${row.operator_id},${row.assignment_id},${row.effective_from},${row.effective_to})`;
      for (const row of model.shifts)
        await tx`insert into operator_shifts(id,org_id,operator_id,started_at,ended_at)
        values(${row.id},${owner.org_id},${row.operator_id},${row.started_at},${row.ended_at})`;
      for (const row of model.availability)
        await tx`insert into operator_availability(shift_id,started_at,ended_at)
        values(${row.shift_id},${row.started_at},${row.ended_at})`;
      for (const row of fixture.tickets) {
        await user(row.userId, row.email, `${fixture.key} customer ${row.position}`, false);
        await tx`insert into tickets(id,queue_id,user_id,assignment_id,status,ticket_number,position,slot_start,slot_end,created_at,booking_time,checked_in_at,service_start_time,completion_time)
          values(${row.id},${fixture.id},${row.userId},${row.assignment},${row.status ?? 'completed'},${row.number},${row.position},${row.slot},${row.slotEnd},${row.created},${row.created},${row.called},${row.start},${row.finish})`;
      }
      await tx`delete from operations_ticket_events where queue_id=${fixture.id}`;
      for (const row of model.events)
        await tx`insert into operations_ticket_events(org_id,queue_id,ticket_id,at,status,assignment_id,ticket_number,slot_start,slot_end,ticket_created_at,service_start,completion_time,actor_id,reason,baseline)
        values(${owner.org_id},${fixture.id},${row.ticket_id},${row.at},${row.status},${row.assignment_id},${row.ticket_number},${row.slot_start},${row.slot_end},${row.ticket_created_at},${row.service_start},${row.completion_time},${row.actor_id},${row.reason},false)`;
      for (const row of model.sessions)
        await tx`insert into operations_service_sessions(id,org_id,queue_id,ticket_id,assignment_id,operator_id,started_at,ended_at,outcome,start_known)
        values(${row.id},${owner.org_id},${fixture.id},${row.ticket_id},${row.assignment_id},${row.operator_id},${row.started_at},${row.ended_at},${row.outcome},true)`;
    }
    if (JSON.stringify(before) !== JSON.stringify(await fingerprint()))
      throw new Error('Existing demo history changed; rolling back fixture creation');
    return {
      created: true,
      date,
      originalDemoPreserved: true,
      queues: fixtures.map((row) => ({
        id: row.id,
        name: row.name,
        tickets: row.tickets.length,
        inspectAt: row.at,
        change: row.change,
        url: `http://pc.tail45dfdb.ts.net:8082/en/owner/queues/${row.id}/operations`,
      })),
    };
  });
  console.log(JSON.stringify(result, null, 2));
} finally {
  await db.end();
}
