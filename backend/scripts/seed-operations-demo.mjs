/** Local-only, repeatable Operations Room fixture. Never touches another owner's data.
 * History below is deliberately synthetic and labeled as demo content, not backdated
 * production evidence. Run from any directory: node backend/scripts/seed-operations-demo.mjs
 */
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import bcrypt from 'bcryptjs';
import { operationsDemoData } from './lib/operations-demo-data.mjs';

const env = readFileSync(new URL('../.env.local', import.meta.url), 'utf8');
const connection = env
  .match(/^DATABASE_URL=(.*)$/m)?.[1]
  .trim()
  .replace(/^["']|["']$/g, '');
if (
  !connection ||
  !['localhost', '127.0.0.1', '::1'].includes(new URL(connection).hostname) ||
  new URL(connection).port !== '54322'
) {
  throw new Error(
    'Operations demo requires backend/.env.local pointing to local Docker PostgreSQL :54322',
  );
}
const db = postgres(connection, { max: 1, onnotice: () => {} });
const queueId = '4cdaedc0-40a9-4edb-a9cb-d0e0c1000001';
const banking = '4cdaedc0-40a9-4edb-a9cb-d0e0c1000010';
const insurance = '4cdaedc0-40a9-4edb-a9cb-d0e0c1000011';
const advice = '4cdaedc0-40a9-4edb-a9cb-d0e0c1000012';
const password = 'testpass123';
const requestedDate = process.argv[2];
if (process.argv.length > 3 || (requestedDate && !/^\d{4}-\d{2}-\d{2}$/.test(requestedDate)))
  throw new Error('Usage: node backend/scripts/seed-operations-demo.mjs [YYYY-MM-DD]');
const workingHours = Object.fromEntries(
  ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((day) => [
    day,
    { enabled: true, start: '09:00', end: '17:00' },
  ]),
);
const passwordHash = bcrypt.hashSync(password, 10);

try {
  const result = await db.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtextextended('operations-demo-seed',0))`;
    const people = {};
    for (const [key, first, role] of [
      ['owner', 'Olivia', 'owner'],
      ['alex', 'Alex', 'operator'],
      ['maria', 'Maria', 'operator'],
      ['sam', 'Sam', 'operator'],
      ...Array.from({ length: 36 }, (_, i) => [
        'customer-' + (i + 1),
        'Customer ' + (i + 1),
        'customer',
      ]),
    ]) {
      const email = `operations-${key}@seed.arrivio.test`;
      let [user] = await tx`select id from auth.users where email=${email}`;
      const hash = passwordHash;
      if (!user) {
        [user] =
          await tx`insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,
          confirmation_token,recovery_token,email_change,email_change_token_new,raw_app_meta_data,raw_user_meta_data,is_sso_user,is_anonymous,created_at,updated_at)
          values('00000000-0000-0000-0000-000000000000',${randomUUID()},'authenticated','authenticated',${email},${hash},now(),
          '','','','',${tx.json({ provider: 'email', providers: ['email'] })},${tx.json({ first_name: first, last_name: 'Demo', email_verified: true })},false,false,now(),now()) returning id`;
      } else
        await tx`update auth.users set encrypted_password=${hash},email_confirmed_at=coalesce(email_confirmed_at,now()) where id=${user.id}`;
      await tx`update profiles set first_name=${first},last_name='Demo',locale='en',is_queue_owner=${role === 'owner'},is_operator=${role === 'operator'} where id=${user.id}`;
      people[key] = user.id;
    }
    const [org] = await tx`select id from organizations where owner_id=${people.owner}`;
    if (!org) throw new Error('Demo organization was not created by the owner trigger');
    if ((await tx`select 1 from queues where organization_id=${org.id} and id<>${queueId}`).length)
      throw new Error('Demo organization has extra queues; refusing to replace its history');
    await tx`update organizations set status='confirmed' where id=${org.id}`;
    await tx`insert into organization_translations(organization_id,locale,name,description,updated_by)
      values(${org.id},'en','Operations Demo Organization','Local seeded data for Operations Room development.',${people.owner})
      on conflict(organization_id,locale) do update set name=excluded.name,description=excluded.description`;
    await tx`update account_subscriptions set plan_id='premium',expires_at=clock_timestamp()+interval '1 year' where owner_id=${people.owner} and kind='owner'`;
    const [existing] = await tx`select owner_id from queues where id=${queueId}`;
    if (existing && existing.owner_id !== people.owner)
      throw new Error('Demo queue ID is occupied by another owner');
    await tx`insert into queues(id,organization_id,owner_id,status,mode,visibility,timezone,slot_duration,working_hours)
      values(${queueId},${org.id},${people.owner},'active','queue','unlisted','Asia/Yerevan',12,${tx.json(workingHours)})
      on conflict(id) do update set slot_duration=12,status='active',timezone='Asia/Yerevan',working_hours=excluded.working_hours`;
    await tx`insert into queue_translations(queue_id,locale,name,description,updated_by)
      values(${queueId},'en','Operations Demo — populated today','Synthetic local data: queues, shifts, cancellations and service history.',${people.owner})
      on conflict(queue_id,locale) do update set name=excluded.name,description=excluded.description`;
    for (const [id, name] of [
      [banking, 'Banking'],
      [insurance, 'Insurance'],
      [advice, 'Advice'],
    ]) {
      await tx`insert into queue_assignments(id,queue_id,name) values(${id},${queueId},${name}) on conflict(id) do update set name=excluded.name`;
    }
    for (const operator of [people.alex, people.maria, people.sam]) {
      await tx`insert into queue_operators(queue_id,operator_id,status) values(${queueId},${operator},'active') on conflict(queue_id,operator_id) do update set status='active'`;
    }
    await tx`delete from operator_assignments where queue_id=${queueId}`;
    for (const [operator, assignment] of [
      [people.alex, banking],
      [people.maria, banking],
      [people.maria, insurance],
      [people.sam, insurance],
      [people.sam, advice],
    ]) {
      await tx`insert into operator_assignments(queue_id,operator_id,assignment_id) values(${queueId},${operator},${assignment})`;
    }
    const config =
      await tx`select kind,entity_id,data from operations_config where org_id=${org.id} and effective_to is null`;
    const [clock] = await tx`select clock_timestamp() now,
      ((current_timestamp at time zone 'Asia/Yerevan')::date::timestamp at time zone 'Asia/Yerevan') day_start,
      (select started_at from operations_history_epoch) epoch`;
    const dayStart = requestedDate
      ? Date.parse(`${requestedDate}T00:00:00+04:00`)
      : new Date(clock.day_start).getTime();
    const observedAt = requestedDate
      ? dayStart + 17 * 3600000
      : new Date(clock.now).getTime() - 1000;
    if (observedAt > new Date(clock.now).getTime())
      throw new Error('Choose a completed demo day');
    const coverageStart = Math.max(dayStart + 8 * 3600000, new Date(clock.epoch).getTime());
    if (observedAt <= coverageStart)
      throw new Error('Run this daytime demo after 08:00 and after history recording starts');
    const at = (h, m = 0) => new Date(dayStart + (h * 60 + m) * 60000).toISOString();
    const beginning = new Date(coverageStart).toISOString();
    const rows = operationsDemoData(dayStart, observedAt).filter(
      (row) => row.createdAt >= coverageStart,
    );
    // Replace only the dedicated synthetic organization's records, never production history.
    await tx`delete from tickets where queue_id=${queueId}`;
    await tx`delete from operations_service_sessions where org_id=${org.id}`;
    await tx`delete from operations_ticket_events where org_id=${org.id}`;
    await tx`delete from operator_availability where shift_id in(select id from operator_shifts where org_id=${org.id})`;
    await tx`delete from operator_shifts where org_id=${org.id}`;
    await tx`delete from operations_eligibility where org_id=${org.id}`;
    await tx`delete from operations_config where org_id=${org.id}`;
    for (const c of config) {
      const versions =
        c.kind === 'queue'
          ? [
              [beginning, at(13), { ...c.data, slot_duration: 10 }],
              [at(13), null, c.data],
            ]
          : c.entity_id === banking
            ? [
                [beginning, at(12), { ...c.data, name: 'Banking desk' }],
                [at(12), null, c.data],
              ]
            : [[c.entity_id === advice ? at(13) : beginning, null, c.data]];
      for (const [from, to, data] of versions)
        await tx`
        insert into operations_config(org_id,kind,entity_id,effective_from,effective_to,data)
        values(${org.id},${c.kind},${c.entity_id},${from},${to},${tx.json(data)})`;
    }
    for (const [operator, assignment, from, to] of [
      [people.alex, banking, beginning, null],
      [people.maria, banking, beginning, null],
      [people.maria, insurance, at(10), null],
      [people.sam, insurance, beginning, at(11)],
      [people.sam, banking, at(11), at(12)],
      [people.sam, insurance, at(13), null],
      [people.sam, advice, at(13), null],
    ])
      await tx`insert into operations_eligibility(org_id,operator_id,assignment_id,effective_from,effective_to)
      values(${org.id},${operator},${assignment},${from},${to})`;
    for (const [operator, from, plannedEnd] of [
      [people.alex, at(9), null],
      [people.maria, at(9), at(17)],
      [people.sam, at(9), at(12)],
      [people.sam, at(13), at(17)],
    ]) {
      if (new Date(from).getTime() > observedAt) continue;
      const to = plannedEnd && new Date(plannedEnd).getTime() <= observedAt ? plannedEnd : null;
      const [shift] = await tx`insert into operator_shifts(org_id,operator_id,started_at,ended_at)
        values(${org.id},${operator},${from},${to}) returning id`;
      const intervals =
        operator === people.maria
          ? [
              [from, at(12)],
              [at(12, 20), to],
            ]
          : [[from, to]];
      for (const [a, b] of intervals) {
        if (new Date(a).getTime() > observedAt) continue;
        const ending = b && new Date(b).getTime() <= observedAt ? b : null;
        await tx`insert into operator_availability(shift_id,started_at,ended_at) values(${shift.id},${a},${ending})`;
      }
    }
    const assignments = { banking, insurance, advice };
    const fixtureEvents = [];
    for (const row of rows) {
      const assignment = assignments[row.assignment];
      const iso = (value) => (value === null ? null : new Date(value).toISOString());
      const [ticket] = await tx`
        insert into tickets(queue_id,user_id,assignment_id,status,ticket_number,position,
          slot_start,slot_end,created_at,booking_time,checked_in_at,service_start_time,completion_time)
        values(${queueId},${people['customer-' + row.n]},${assignment},${row.status},${row.number},${row.n},
          ${iso(row.slotStart)},${iso(row.slotEnd)},${iso(row.createdAt)},${iso(row.createdAt)},
          ${iso(row.calledAt)},${iso(row.serviceStart)},${iso(row.completedAt)}) returning id`;
      for (const event of row.events)
        fixtureEvents.push({
          ...event,
          ticketId: ticket.id,
          assignment,
          number: row.number,
          slot: iso(row.slotStart),
          slotEnd: iso(row.slotEnd),
          createdAt: iso(row.createdAt),
          actorId:
            event.actor === 'customer'
              ? people['customer-' + row.n]
              : (people[event.actor] ?? null),
        });
      for (const session of row.sessions)
        await tx`
        insert into operations_service_sessions(org_id,queue_id,ticket_id,assignment_id,operator_id,started_at,ended_at,outcome)
        values(${org.id},${queueId},${ticket.id},${assignment},${people[session.operator]},
          ${iso(session.start)},${iso(session.end)},${session.outcome})`;
    }
    await tx`delete from operations_ticket_events where org_id=${org.id}`;
    for (const event of fixtureEvents.sort((a, b) => a.at - b.at))
      await tx`
      insert into operations_ticket_events(org_id,queue_id,ticket_id,at,status,assignment_id,ticket_number,
        slot_start,slot_end,ticket_created_at,service_start,completion_time,actor_id,reason)
      values(${org.id},${queueId},${event.ticketId},${new Date(event.at).toISOString()},${event.status},${event.assignment},${event.number},
        ${event.slot},${event.slotEnd},${event.createdAt},${event.serviceStart ? new Date(event.serviceStart).toISOString() : null},
        ${event.status === 'completed' ? new Date(event.at).toISOString() : null},${event.actorId},${event.reason ?? null})`;

    return {
      queueId,
      orgId: org.id,
      email: 'operations-owner@seed.arrivio.test',
      password,
      queueName: 'Operations Demo — populated today',
      tickets: rows.length,
      completed: rows.filter((row) => row.status === 'completed').length,
      cancelled: rows.filter((row) => row.status === 'cancelled').length,
      noShow: rows.filter((row) => row.status === 'no_show').length,
      inProgress: rows.filter((row) => row.status === 'in_progress').length,
      waiting: rows.filter((row) => row.status === 'waiting').length,
      called: rows.filter((row) => row.status === 'called').length,
      coverageStart: beginning,
      endpoint: `http://localhost:8082/en/owner/queues/${queueId}/operations`,
    };
  });
  console.log(JSON.stringify(result, null, 2));
} finally {
  await db.end();
}
