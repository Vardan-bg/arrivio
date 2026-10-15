/** Local-only, repeatable Operations Room fixture. Never touches another owner's data.
 * History below is deliberately synthetic and labeled as demo content, not backdated
 * production evidence. Run from any directory: node backend/scripts/seed-operations-demo.mjs
 */
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import bcrypt from 'bcryptjs';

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
    const [clock] =
      await tx`select clock_timestamp() now,((current_timestamp at time zone 'Asia/Yerevan')::date::timestamp at time zone 'Asia/Yerevan') day_start,(select started_at from operations_history_epoch) epoch`;
    const end = new Date(clock.now).getTime() - 1000;
    const start = Math.max(
      new Date(clock.day_start).getTime(),
      end - 4 * 3600000,
      new Date(clock.epoch).getTime(),
    );
    if (end - start < 1000)
      throw new Error('History recording just started; retry this seed in a few seconds');
    const at = (fraction) => new Date(start + (end - start) * fraction).toISOString();
    // Only the dedicated demo organization's generated rows are replaced.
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
              [0, 0.6, { ...c.data, slot_duration: 10 }],
              [0.6, null, c.data],
            ]
          : c.entity_id === banking
            ? [
                [0, 0.5, { ...c.data, name: 'Banking desk' }],
                [0.5, null, c.data],
              ]
            : [[c.entity_id === advice ? 0.7 : 0, null, c.data]];
      for (const [from, to, data] of versions)
        await tx`insert into operations_config(org_id,kind,entity_id,effective_from,effective_to,data)
        values(${org.id},${c.kind},${c.entity_id},${at(from)},${to === null ? null : at(to)},${tx.json(data)})`;
    }
    for (const [operator, assignment, from, to] of [
      [people.alex, banking, 0, null],
      [people.maria, banking, 0, null],
      [people.maria, insurance, 0.25, null],
      [people.sam, banking, 0.4, 0.6],
      [people.sam, insurance, 0.7, null],
      [people.sam, advice, 0.7, null],
    ]) {
      await tx`insert into operations_eligibility(org_id,operator_id,assignment_id,effective_from,effective_to) values(${org.id},${operator},${assignment},${at(from)},${to === null ? null : at(to)})`;
    }
    for (const [operator, from, to] of [
      [people.alex, 0, null],
      [people.maria, 0, null],
      [people.sam, 0.4, 0.6],
      [people.sam, 0.7, null],
    ]) {
      const [shift] =
        await tx`insert into operator_shifts(org_id,operator_id,started_at,ended_at) values(${org.id},${operator},${at(from)},${to === null ? null : at(to)}) returning id`;
      const intervals =
        operator === people.maria
          ? [
              [from, 0.57],
              [0.59, to],
            ]
          : [[from, to]];
      for (const [a, b] of intervals)
        await tx`insert into operator_availability(shift_id,started_at,ended_at) values(${shift.id},${at(a)},${b === null ? null : at(b)})`;
    }
    const fixtureEvents = [];
    const fixtureSessions = [];
    for (let n = 1; n <= 36; n++) {
      const assignment = n <= 22 ? banking : n <= 32 ? insurance : advice;
      const arrival = assignment === advice ? 0.72 : 0.04 + n * 0.007;
      const status =
        n <= 6
          ? 'completed'
          : n === 7 || n === 8
            ? 'cancelled'
            : n === 9
              ? 'no_show'
              : n === 10
                ? 'in_progress'
                : 'waiting';
      const served = n <= 6 || n === 8 || n === 10;
      const begins = n === 10 ? 0.995 : 0.1 + n * 0.07;
      const finishes = begins + 0.04;
      const [ticket] =
        await tx`insert into tickets(queue_id,user_id,assignment_id,status,ticket_number,position,slot_start,slot_end,created_at,booking_time,checked_in_at,service_start_time,completion_time)
        values(${queueId},${people['customer-' + n]},${assignment},${status},${'D' + String(n).padStart(3, '0')},${n},${at(arrival)},${new Date(new Date(at(arrival)).getTime() + 720000).toISOString()},${at(arrival)},${at(arrival)},${at(arrival)},${served ? at(begins) : null},${status === 'completed' ? at(finishes) : null}) returning id`;
      const event = (fraction, state, serviceStart = null, actor = null, reason = null) =>
        fixtureEvents.push({
          fraction,
          ticketId: ticket.id,
          assignment,
          number: 'D' + String(n).padStart(3, '0'),
          status: state,
          serviceStart,
          actor,
          reason,
          slot: at(arrival),
        });
      event(arrival, 'waiting');
      if (served) {
        const operator = n === 10 ? people.alex : n % 2 ? people.alex : people.maria;
        event(begins, 'in_progress', at(begins), operator);
        fixtureSessions.push({
          ticketId: ticket.id,
          assignment,
          operator,
          start: at(begins),
          end: status === 'in_progress' ? null : at(finishes),
          outcome: status === 'in_progress' ? null : status,
        });
        if (n === 6)
          fixtureSessions.push({
            ticketId: ticket.id,
            assignment,
            operator: people.alex,
            start: at(begins + 0.02),
            end: at(finishes),
            outcome: status,
          });
      }
      if (!['waiting', 'in_progress'].includes(status))
        event(
          served ? finishes : 0.8,
          status,
          served ? at(begins) : null,
          status === 'cancelled' ? people['customer-' + n] : people.maria,
          status === 'cancelled' ? 'cancelled_by_user' : null,
        );
    }
    // Replace only this transaction's automatically observed insert baselines.
    await tx`delete from operations_ticket_events where org_id=${org.id}`;
    for (const e of fixtureEvents.sort((a, b) => a.fraction - b.fraction))
      await tx`insert into operations_ticket_events(org_id,queue_id,ticket_id,at,status,assignment_id,ticket_number,slot_start,service_start,completion_time,actor_id,reason)
      values(${org.id},${queueId},${e.ticketId},${at(e.fraction)},${e.status},${e.assignment},${e.number},${e.slot},${e.serviceStart},${e.status === 'completed' ? at(e.fraction) : null},${e.actor},${e.reason})`;
    for (const s of fixtureSessions)
      await tx`insert into operations_service_sessions(org_id,queue_id,ticket_id,assignment_id,operator_id,started_at,ended_at,outcome)
      values(${org.id},${queueId},${s.ticketId},${s.assignment},${s.operator},${s.start},${s.end},${s.outcome})`;
    return {
      queueId,
      orgId: org.id,
      email: 'operations-owner@seed.arrivio.test',
      password,
      queueName: 'Operations Demo — populated today',
      tickets: 36,
      completed: 6,
      cancelled: 2,
      noShow: 1,
      inProgress: 1,
      waiting: 26,
      coverageStart: at(0),
      endpoint: `http://localhost:8082/en/owner/queues/${queueId}/operations`,
    };
  });
  console.log(JSON.stringify(result, null, 2));
} finally {
  await db.end();
}
